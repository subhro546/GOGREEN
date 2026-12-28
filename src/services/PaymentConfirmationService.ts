import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { generateNextOrderId } from "../repositories/PrismaOrderRepository";
import { notifyOrderPlacement } from "../lib/notifications";
import { signGuestActivationToken } from "../lib/guestAuth";
import { GuestOtpService } from "./GuestOtpService";

export interface AttemptLineItem {
  productId: string;
  quantity: number;
  price: number;
  isFreeGift?: boolean;
}

export class PaymentConfirmationError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "PaymentConfirmationError";
  }
}

async function saveShippingAddress(userId: string, address: string) {
  try {
    if (!address || address.trim() === "" || address === "To be filled") return;
    const existing = await prisma.address.findFirst({
      where: { userId, address: address.trim() },
    });
    if (!existing) {
      await prisma.address.create({
        data: { userId, address: address.trim() },
      });
    }
  } catch (err) {
    console.error("Failed to save shipping address:", err instanceof Error ? err.message : "Unknown error");
  }
}

/**
 * Atomically promotes a verified PaymentAttempt into a confirmed PAID Order.
 * Safe under concurrent frontend /api/verify and Razorpay webhook calls.
 */
export async function confirmPaymentAttempt(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  paidAmountPaise?: number;
  deferPostConfirm?: boolean;
}) {
  const { razorpayOrderId, razorpayPaymentId, paidAmountPaise, deferPostConfirm = false } = params;

  const result = await prisma.$transaction(async (tx) => {
    const attempt = await tx.paymentAttempt.findUnique({
      where: { razorpayOrderId },
    });

    if (!attempt) {
      throw new PaymentConfirmationError(404, "Payment attempt not found");
    }

    // Idempotency: return existing confirmed order if already processed
    if (attempt.status === "PAID" && attempt.orderId) {
      const existingOrder = await tx.order.findUnique({
        where: { id: attempt.orderId },
        include: {
          user: { select: { id: true, name: true, email: true, isGuest: true, phone: true } },
          items: { include: { product: true } },
        },
      });
      if (existingOrder) {
        return {
          order: existingOrder,
          attempt,
          alreadyConfirmed: true,
        };
      }
    }

    // Also guard by unique razorpayPaymentId
    const existingByPayment = await tx.order.findFirst({
      where: { razorpayPaymentId },
      include: {
        user: { select: { id: true, name: true, email: true, isGuest: true, phone: true } },
        items: { include: { product: true } },
      },
    });
    if (existingByPayment) {
      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: "PAID",
          razorpayPaymentId,
          orderId: existingByPayment.id,
        },
      });
      return {
        order: existingByPayment,
        attempt,
        alreadyConfirmed: true,
      };
    }

    // Verify captured/paid amount matches attempt amount (tolerance 1 paisa for rounding)
    if (typeof paidAmountPaise === "number") {
      const expectedPaise = Math.round(attempt.amount * 100);
      if (Math.abs(paidAmountPaise - expectedPaise) > 1) {
        throw new PaymentConfirmationError(
          400,
          `Payment amount mismatch. Expected ${expectedPaise} paise, received ${paidAmountPaise} paise.`
        );
      }
    }

    let snapshotItems: AttemptLineItem[] = [];
    try {
      const parsed = JSON.parse(attempt.itemsJson);
      if (Array.isArray(parsed)) {
        snapshotItems = parsed;
      }
    } catch {
      throw new PaymentConfirmationError(500, "Corrupted checkout item snapshot");
    }

    const orderItemsToCreate: Array<{
      productId: string;
      quantity: number;
      price: number;
      isFreeGift: boolean;
    }> = [];

    let freePlantIdFinal: string | null = attempt.freePlantId;
    let freePlantNameFinal: string | null = attempt.freePlantName;

    // Atomically decrement inventory for all paid items in ONE single SQL round-trip
    // (critical for serverless cross-region latency so multi-item Razorpay webhooks finish in <1s)
    const paidItems = snapshotItems.filter((item) => !item.isFreeGift);
    if (paidItems.length > 0) {
      const tuples = paidItems.map(
        (item) => Prisma.sql`(${item.productId}, ${item.quantity}::integer)`
      );
      await tx.$executeRaw`
        UPDATE "Product" AS p
        SET "stock" = p."stock" - v."qty", "updatedAt" = NOW()
        FROM (VALUES ${Prisma.join(tuples)}) AS v("id", "qty")
        WHERE p."id" = v."id"
      `;
    }
    for (const item of paidItems) {
      orderItemsToCreate.push({
        productId: item.productId,
        quantity: item.quantity,
        price: item.price,
        isFreeGift: false,
      });
    }

    for (const item of snapshotItems) {
      if (!item.isFreeGift) continue;
      const giftProduct = await tx.product.findUnique({
        where: { id: item.productId },
        select: { id: true, stock: true, name: true },
      });
      if (giftProduct && giftProduct.stock >= 1) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { decrement: 1 } },
        });
        orderItemsToCreate.push({
          productId: item.productId,
          quantity: 1,
          price: 0,
          isFreeGift: true,
        });
      } else {
        // Free plant ran out of stock before payment completed — skip gracefully
        freePlantIdFinal = null;
        freePlantNameFinal = null;
      }
    }

    const isSplit = (attempt.paymentMethod || "").toUpperCase() === "SPLIT";
    const codBalanceAmount = isSplit ? Math.max(0, attempt.codBalanceAmount || 0) : 0;
    const totalOrderAmount = isSplit
      ? typeof attempt.totalOrderAmount === "number" && attempt.totalOrderAmount > 0
        ? attempt.totalOrderAmount
        : Math.round((attempt.amount + codBalanceAmount + Number.EPSILON) * 100) / 100
      : attempt.amount;

    const nextOrderId = await generateNextOrderId(tx);
    const createdOrder = await tx.order.create({
      data: {
        id: nextOrderId,
        userId: attempt.userId,
        totalAmount: totalOrderAmount,
        discount: attempt.promoDiscount + attempt.couponDiscount,
        subtotalAmount: attempt.subtotalAmount,
        promoDiscount: attempt.promoDiscount,
        couponDiscount: attempt.couponDiscount,
        couponCode: attempt.couponCode,
        shippingAmount: attempt.shippingAmount,
        shippingDiscount: attempt.shippingDiscount,
        codFee: 0,
        advancePaidAmount: attempt.amount,
        codBalanceAmount,
        freePlantProductId: freePlantIdFinal,
        freePlantName: freePlantNameFinal,
        paymentMethod: isSplit ? "SPLIT" : "PREPAID",
        paymentStatus: isSplit ? "PARTIALLY_PAID" : "PAID",
        status: isSplit ? "PENDING" : "PAID",
        shippingAddress: attempt.shippingAddress,
        guestPhone: attempt.guestPhone,
        customerName: attempt.customerName,
        razorpayOrderId: attempt.razorpayOrderId,
        razorpayPaymentId,
        items: {
          create: orderItemsToCreate,
        },
      },
      include: {
        user: { select: { id: true, name: true, email: true, isGuest: true, phone: true } },
        items: { include: { product: true } },
      },
    });

    await tx.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        status: "PAID",
        razorpayPaymentId,
        orderId: createdOrder.id,
        failureReason: null,
      },
    });

    return {
      order: createdOrder,
      attempt,
      alreadyConfirmed: false,
    };
  }, { maxWait: 10000, timeout: 30000 });

  const runPostConfirm = !result.alreadyConfirmed
    ? async () => {
        await saveShippingAddress(result.order.userId, result.order.shippingAddress);
        if (result.attempt.otpChallengeId) {
          const otpService = new GuestOtpService();
          await otpService.markTokenConsumed(result.attempt.otpChallengeId);
        }
        try {
          await notifyOrderPlacement(result.order);
        } catch (notifErr) {
          console.error("Order notification error during confirmation (non-fatal):", notifErr);
        }
      }
    : undefined;

  if (runPostConfirm && !deferPostConfirm) {
    await runPostConfirm();
  }

  const activationToken =
    result.attempt.guestPhone && result.order.user?.isGuest
      ? signGuestActivationToken({
          userId: result.order.userId,
          phone: result.attempt.guestPhone,
          orderId: result.order.id,
        })
      : undefined;

  return {
    order: result.order,
    alreadyConfirmed: result.alreadyConfirmed,
    canActivateAccount: Boolean(activationToken),
    activationToken,
    runPostConfirm: deferPostConfirm ? runPostConfirm : undefined,
  };
}

/**
 * Transitions an unconfirmed PaymentAttempt to FAILED or CANCELLED.
 * Never alters PAID attempts or confirmed Order records.
 */
export async function markPaymentAttemptTerminal(params: {
  razorpayOrderId: string;
  status: "FAILED" | "CANCELLED";
  reason?: string;
  errorReason?: string | null;
  errorSource?: string | null;
  errorStep?: string | null;
}) {
  const { razorpayOrderId, status, reason, errorReason, errorSource, errorStep } = params;
  const attempt = await prisma.paymentAttempt.findUnique({
    where: { razorpayOrderId },
    select: { id: true, status: true },
  });

  if (!attempt || attempt.status === "PAID") {
    return null;
  }

  return prisma.paymentAttempt.update({
    where: { id: attempt.id },
    data: {
      status,
      failureReason: reason ? String(reason).slice(0, 300) : null,
      ...(errorReason !== undefined
        ? { errorReason: errorReason ? String(errorReason).slice(0, 120) : null }
        : {}),
      ...(errorSource !== undefined
        ? { errorSource: errorSource ? String(errorSource).slice(0, 120) : null }
        : {}),
      ...(errorStep !== undefined
        ? { errorStep: errorStep ? String(errorStep).slice(0, 120) : null }
        : {}),
    },
  });
}

/**
 * Marks abandoned CREATED/PENDING payment attempts older than expiry as EXPIRED.
 */
export async function cleanupExpiredPaymentAttempts(): Promise<number> {
  const res = await prisma.paymentAttempt.updateMany({
    where: {
      status: { in: ["CREATED", "PENDING"] },
      expiresAt: { lt: new Date() },
    },
    data: {
      status: "EXPIRED",
      failureReason: "Payment session expired without completion",
    },
  });
  return res.count;
}
