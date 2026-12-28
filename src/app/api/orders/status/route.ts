import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../../lib/authOptions";
import { prisma } from "../../../../lib/prisma";
import { formatDisplayOrderId } from "../../../../lib/orderWorkflow";
import {
  signGuestActivationToken,
  verifyGuestActivationToken,
  verifyGuestCheckoutToken,
  verifyOrderViewToken,
} from "../../../../lib/guestAuth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

function extractPrimaryImage(imagesRaw: string | null | undefined): string | null {
  if (!imagesRaw) return null;
  try {
    const parsed = JSON.parse(imagesRaw);
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "string") {
      return parsed[0];
    }
    if (typeof parsed === "string" && parsed.trim()) {
      return parsed.trim();
    }
  } catch {
    if (imagesRaw.startsWith("http") || imagesRaw.startsWith("/")) {
      return imagesRaw;
    }
  }
  return null;
}

interface OrderWithRelations {
  id: string;
  userId: string;
  totalAmount: number;
  discount: number;
  subtotalAmount: number | null;
  promoDiscount: number;
  couponDiscount: number;
  couponCode: string | null;
  shippingAmount: number;
  shippingDiscount: number;
  codFee: number;
  advancePaidAmount: number;
  codBalanceAmount: number;
  freePlantProductId: string | null;
  freePlantName: string | null;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  shippingAddress: string;
  guestPhone: string | null;
  customerName: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  shippingProvider: string | null;
  awbNumber: string | null;
  shippedAt: Date | null;
  createdAt: Date;
  user: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
    isGuest: boolean;
  } | null;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    price: number;
    isFreeGift: boolean;
    product: {
      id: string;
      name: string;
      category: string;
      images: string;
      price: number;
    } | null;
  }>;
}

function serializeConfirmedOrder(order: OrderWithRelations) {
  const computedMerchSubtotal = order.items
    .filter((i) => !i.isFreeGift)
    .reduce((sum, i) => sum + i.price * i.quantity, 0);

  const subtotalAmount =
    typeof order.subtotalAmount === "number" && order.subtotalAmount > 0
      ? order.subtotalAmount
      : computedMerchSubtotal;

  const methodUpper = (order.paymentMethod || "").toUpperCase();
  const isSplit = methodUpper === "SPLIT";
  const isCod =
    !isSplit &&
    (methodUpper === "COD" || Boolean(order.razorpayOrderId?.startsWith("cod_")));

  const rawEmail = order.user?.email || null;
  const cleanEmail =
    rawEmail && !rawEmail.toLowerCase().endsWith("@guest.gogreen.local") ? rawEmail : null;

  return {
    id: order.id,
    displayId: formatDisplayOrderId(order.id),
    status: order.status,
    paymentMethod: isSplit ? "SPLIT" : isCod ? "COD" : "PREPAID",
    paymentStatus: order.paymentStatus,
    totalAmount: order.totalAmount,
    advancePaidAmount:
      typeof order.advancePaidAmount === "number" && order.advancePaidAmount > 0
        ? order.advancePaidAmount
        : isCod
        ? 0
        : order.totalAmount,
    codBalanceAmount:
      typeof order.codBalanceAmount === "number" && order.codBalanceAmount > 0
        ? order.codBalanceAmount
        : isCod
        ? order.totalAmount
        : 0,
    subtotalAmount,
    discount: order.discount,
    promoDiscount: order.promoDiscount,
    couponDiscount: order.couponDiscount,
    couponCode: order.couponCode,
    shippingAmount: order.shippingAmount,
    shippingDiscount: order.shippingDiscount,
    codFee: order.codFee,
    freePlantProductId: order.freePlantProductId,
    freePlantName: order.freePlantName,
    shippingAddress: order.shippingAddress,
    customerName: order.customerName || order.user?.name || "Valued Customer",
    phone: order.guestPhone || order.user?.phone || null,
    email: cleanEmail,
    razorpayOrderId: order.razorpayOrderId,
    razorpayPaymentId: order.razorpayPaymentId,
    shippingProvider: order.shippingProvider,
    awbNumber: order.awbNumber,
    shippedAt: order.shippedAt ? order.shippedAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.product?.name || (item.isFreeGift ? order.freePlantName || "Free Gift Plant" : "Plant"),
      category: item.product?.category || "Plants",
      image: extractPrimaryImage(item.product?.images),
      quantity: item.quantity,
      price: item.price,
      isFreeGift: item.isFreeGift,
    })),
  };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const ref = (url.searchParams.get("ref") || "").trim();
    const orderIdParam = (url.searchParams.get("orderId") || "").trim();
    const attemptIdParam = (url.searchParams.get("attemptId") || "").trim();

    if (!ref && !orderIdParam && !attemptIdParam) {
      return NextResponse.json(
        { state: "BAD_REQUEST", message: "Missing order or payment reference." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const session = await getServerSession(authOptions);
    const viewTokenRaw =
      req.headers.get("x-order-view-token") || url.searchParams.get("viewToken") || "";
    const guestTokenRaw =
      req.headers.get("x-guest-token") || url.searchParams.get("guestToken") || "";
    const activationTokenRaw =
      req.headers.get("x-activation-token") || url.searchParams.get("activationToken") || "";

    const viewPayload = viewTokenRaw ? verifyOrderViewToken(viewTokenRaw) : null;
    const guestPayload = guestTokenRaw ? verifyGuestCheckoutToken(guestTokenRaw) : null;
    const activationPayload = activationTokenRaw
      ? verifyGuestActivationToken(activationTokenRaw)
      : null;

    const isAuthorizedForOrder = (order: OrderWithRelations): boolean => {
      if (session?.user?.id) {
        if (session.user.role === "ADMIN" || session.user.id === order.userId) {
          return true;
        }
      }
      if (viewPayload) {
        if (
          (viewPayload.orderId && viewPayload.orderId === order.id) ||
          (viewPayload.razorpayOrderId &&
            order.razorpayOrderId &&
            viewPayload.razorpayOrderId === order.razorpayOrderId) ||
          (viewPayload.userId && viewPayload.userId === order.userId)
        ) {
          return true;
        }
      }
      if (guestPayload && order.guestPhone && guestPayload.phone === order.guestPhone) {
        return true;
      }
      if (
        activationPayload &&
        (activationPayload.orderId === order.id || activationPayload.userId === order.userId)
      ) {
        return true;
      }
      return false;
    };

    const isAuthorizedForAttempt = (attempt: {
      id: string;
      userId: string;
      razorpayOrderId: string;
      guestPhone: string | null;
      orderId: string | null;
    }): boolean => {
      if (session?.user?.id) {
        if (session.user.role === "ADMIN" || session.user.id === attempt.userId) {
          return true;
        }
      }
      if (viewPayload) {
        if (
          (viewPayload.attemptId && viewPayload.attemptId === attempt.id) ||
          (viewPayload.razorpayOrderId &&
            viewPayload.razorpayOrderId === attempt.razorpayOrderId) ||
          (viewPayload.orderId && attempt.orderId && viewPayload.orderId === attempt.orderId) ||
          (viewPayload.userId && viewPayload.userId === attempt.userId)
        ) {
          return true;
        }
      }
      if (guestPayload && attempt.guestPhone && guestPayload.phone === attempt.guestPhone) {
        return true;
      }
      if (
        activationPayload &&
        ((attempt.orderId && activationPayload.orderId === attempt.orderId) ||
          activationPayload.userId === attempt.userId)
      ) {
        return true;
      }
      return false;
    };

    const orderInclude = {
      user: { select: { id: true, name: true, email: true, phone: true, isGuest: true } },
      items: {
        include: {
          product: { select: { id: true, name: true, category: true, images: true, price: true } },
        },
      },
    } as const;

    const respondWithConfirmedOrder = (order: OrderWithRelations, referenceId?: string) => {
      if (!isAuthorizedForOrder(order)) {
        return NextResponse.json(
          {
            state: "UNAUTHORIZED",
            orderId: order.id,
            displayId: formatDisplayOrderId(order.id),
            message: "Please sign in to view full details for this order.",
          },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }

      const phoneForActivation = order.guestPhone || order.user?.phone || null;
      const activationToken =
        order.user?.isGuest && phoneForActivation
          ? signGuestActivationToken({
              userId: order.userId,
              phone: phoneForActivation,
              orderId: order.id,
            })
          : undefined;

      return NextResponse.json(
        {
          state: "CONFIRMED",
          attemptStatus: "PAID",
          referenceId: referenceId || order.razorpayOrderId || order.id,
          order: serializeConfirmedOrder(order),
          canActivateAccount: Boolean(activationToken),
          activationToken,
        },
        { headers: NO_STORE_HEADERS }
      );
    };

    // 1. Direct Order lookup (by explicit orderId, or ref matching Order.id / Order.razorpayOrderId)
    const candidateOrderId = orderIdParam || (!attemptIdParam ? ref : "");
    if (candidateOrderId) {
      const directOrder = await prisma.order.findFirst({
        where: {
          OR: [{ id: candidateOrderId }, { razorpayOrderId: candidateOrderId }],
        },
        include: orderInclude,
      });

      if (directOrder) {
        return respondWithConfirmedOrder(directOrder, ref || directOrder.razorpayOrderId || directOrder.id);
      }
    }

    // 2. PaymentAttempt lookup (for live Razorpay webhook / verification polling)
    const attemptConditions: Array<{ id?: string; razorpayOrderId?: string }> = [];
    if (attemptIdParam) attemptConditions.push({ id: attemptIdParam });
    if (ref) {
      attemptConditions.push({ razorpayOrderId: ref });
      attemptConditions.push({ id: ref });
    }

    const attempt =
      attemptConditions.length > 0
        ? await prisma.paymentAttempt.findFirst({
            where: { OR: attemptConditions },
          })
        : null;

    if (!attempt) {
      return NextResponse.json(
        { state: "NOT_FOUND", message: "Order or payment reference not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (!isAuthorizedForAttempt(attempt)) {
      return NextResponse.json(
        {
          state: "UNAUTHORIZED",
          referenceId: attempt.razorpayOrderId,
          message: "Unauthorized to access this payment attempt.",
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    // Check if the attempt has already been promoted to a confirmed Order
    if (attempt.orderId || attempt.status === "PAID") {
      const linkedOrder = await prisma.order.findFirst({
        where: {
          OR: [
            ...(attempt.orderId ? [{ id: attempt.orderId }] : []),
            { razorpayOrderId: attempt.razorpayOrderId },
          ],
        },
        include: orderInclude,
      });

      if (linkedOrder) {
        return respondWithConfirmedOrder(linkedOrder, attempt.razorpayOrderId);
      }
    }

    if (
      attempt.status === "FAILED" ||
      attempt.status === "CANCELLED" ||
      attempt.status === "EXPIRED"
    ) {
      const defaultMessage =
        attempt.status === "CANCELLED"
          ? "Payment was cancelled before completion."
          : attempt.status === "EXPIRED"
          ? "Payment session expired without completion."
          : "Your payment could not be completed by the payment gateway.";

      return NextResponse.json(
        {
          state: "FAILED",
          attemptStatus: attempt.status,
          attemptId: attempt.id,
          referenceId: attempt.razorpayOrderId,
          amount: attempt.amount,
          failureReason: attempt.failureReason || defaultMessage,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Still CREATED or PENDING — waiting for Razorpay webhook / verification
    return NextResponse.json(
      {
        state: "PENDING",
        attemptStatus: attempt.status,
        attemptId: attempt.id,
        referenceId: attempt.razorpayOrderId,
        amount: attempt.amount,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error(
      "Order status polling error:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      { state: "ERROR", message: "Unable to check order status right now." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
