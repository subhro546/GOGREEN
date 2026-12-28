import { Prisma } from "@prisma/client";
import { IProductRepository } from "../interfaces/IProductRepository";
import { IOrderRepository } from "../interfaces/IOrderRepository";
import { prisma } from "../lib/prisma";
import { notifyOrderPlacement } from "../lib/notifications";
import { generateNextOrderId } from "../repositories/PrismaOrderRepository";
import { normalizeIndianPhone, signGuestActivationToken } from "../lib/guestAuth";
import {
  calculateCartPricing,
  getConfiguredFreePlantProductId,
  MAX_COD_ORDER_AMOUNT,
} from "../lib/promotions";
import Razorpay from "razorpay";

export const MIN_PREPAID_ORDER_AMOUNT = 449;
export const MIN_COD_ORDER_AMOUNT = 349;
export const MIN_SPLIT_ORDER_AMOUNT = 349;
export { MAX_COD_ORDER_AMOUNT };
export const MAX_ACTIVE_COD_ORDERS_PER_PHONE = 2;
const PAYMENT_ATTEMPT_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface CartCheckoutItem {
  id: string;
  quantity: number;
}

export interface GuestCheckoutContext {
  guestPhone: string;
  customerName?: string;
  customerEmail?: string;
  otpChallengeId?: string;
  isGuestRecord: boolean;
}

export interface PaymentAttemptCreateData {
  userId: string;
  razorpayOrderId: string;
  status: string;
  paymentMethod?: string;
  amount: number;
  totalOrderAmount?: number | null;
  codBalanceAmount?: number;
  currency: string;
  subtotalAmount: number;
  promoDiscount: number;
  couponDiscount: number;
  couponCode: string | null;
  shippingAmount: number;
  shippingDiscount: number;
  freePlantId: string | null;
  freePlantName: string | null;
  shippingAddress: string;
  guestPhone: string | null;
  customerName: string | null;
  otpChallengeId: string | null;
  itemsJson: string;
  idempotencyKey: string | null;
  expiresAt: Date;
}

export interface IPaymentAttemptRepository {
  create(data: PaymentAttemptCreateData): Promise<{ id: string; razorpayOrderId: string }>;
}

const defaultPaymentAttemptRepository: IPaymentAttemptRepository = {
  async create(data) {
    return prisma.paymentAttempt.create({
      data,
      select: { id: true, razorpayOrderId: true },
    });
  },
};

export type ActiveCodOrderCounter = (phone: string) => Promise<number>;

const defaultActiveCodOrderCounter: ActiveCodOrderCounter = async (phone: string) => {
  return prisma.order.count({
    where: {
      paymentMethod: "COD",
      status: { in: ["PENDING", "APPROVED"] },
      OR: [
        { guestPhone: phone },
        { user: { phone } },
      ],
    },
  });
};

export class CheckoutService {
  constructor(
    private productRepository: IProductRepository,
    private orderRepository: IOrderRepository,
    private paymentAttemptRepository: IPaymentAttemptRepository = defaultPaymentAttemptRepository,
    private activeCodOrderCounter: ActiveCodOrderCounter = defaultActiveCodOrderCounter
  ) {}

  async processCheckout(
    userId: string,
    items: CartCheckoutItem[],
    shippingAddress: string,
    paymentMethod: string,
    couponCode?: string,
    guestContext?: GuestCheckoutContext,
    idempotencyKey?: string
  ) {
    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new Error("Cart is empty");
    }

    if (items.length > 50) {
      throw new Error("Too many unique items in cart");
    }

    if (!shippingAddress || typeof shippingAddress !== "string" || !shippingAddress.trim()) {
      throw new Error("A valid shipping address is required");
    }

    const cleanAddress = shippingAddress.trim().slice(0, 1000);

    // Lightweight server-side validation for guest checkout (no OTP required)
    let normalizedGuestPhone: string | null = null;
    if (guestContext) {
      normalizedGuestPhone = normalizeIndianPhone(guestContext.guestPhone);
      if (!normalizedGuestPhone) {
        throw new Error("Invalid phone number. Please enter a valid 10-digit mobile number.");
      }

      const cleanGuestName = (guestContext.customerName || "").trim();
      if (!cleanGuestName) {
        throw new Error("A valid customer name is required");
      }

      if (!/\b\d{6}\b/.test(cleanAddress)) {
        throw new Error("A valid 6-digit pincode is required in the shipping address");
      }

      if (guestContext.customerEmail) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(guestContext.customerEmail.trim())) {
          throw new Error("Invalid email address");
        }
      }
    }

    const cleanMethod = paymentMethod?.toLowerCase()?.trim();
    if (cleanMethod !== "prepaid" && cleanMethod !== "cod" && cleanMethod !== "split") {
      throw new Error("Invalid payment method selected");
    }

    // Validate quantities and consolidate duplicate product IDs
    const qtyByProductId = new Map<string, number>();
    for (const item of items) {
      if (!item || typeof item.id !== "string" || !item.id.trim()) {
        throw new Error("Invalid item in cart");
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        throw new Error("Quantity must be a positive integer between 1 and 50");
      }
      const pid = item.id.trim();
      qtyByProductId.set(pid, (qtyByProductId.get(pid) || 0) + qty);
    }

    // Verify products exist, check stock, and calculate authoritative pricing from DB
    let totalItemsSubtotal = 0;
    let totalShipping = 0;
    const verifiedProducts: Array<{
      id: string;
      name: string;
      price: number;
      stock: number;
      quantity: number;
      shippingCharge: number;
    }> = [];

    for (const [productId, quantity] of qtyByProductId.entries()) {
      const product = await this.productRepository.findById(productId);
      if (!product) {
        throw new Error("Product not found");
      }

      if ((cleanMethod === "cod" || cleanMethod === "split") && product.sellWithCod === false) {
        const label = cleanMethod === "split" ? "Split Payment" : "Cash on Delivery";
        throw new Error(
          `${label} is not available for "${product.name}". Please pay 100% online via UPI/Cards.`
        );
      }

      if (product.stock < quantity) {
        throw new Error(
          `Insufficient stock for "${product.name}". Only ${product.stock} available.`
        );
      }

      const itemShipping = (product.shippingCharge || 0) * quantity;
      totalItemsSubtotal += product.price * quantity;
      totalShipping += itemShipping;

      verifiedProducts.push({
        id: product.id,
        name: product.name,
        price: product.price,
        stock: product.stock,
        quantity,
        shippingCharge: itemShipping,
      });
    }

    if (totalItemsSubtotal <= 0) {
      throw new Error("Invalid order total.");
    }

    if (cleanMethod === "prepaid" && totalItemsSubtotal < MIN_PREPAID_ORDER_AMOUNT) {
      throw new Error(`Minimum purchase amount for prepaid orders is ₹${MIN_PREPAID_ORDER_AMOUNT}.`);
    }

    if (cleanMethod === "cod" && totalItemsSubtotal < MIN_COD_ORDER_AMOUNT) {
      throw new Error(`Minimum purchase amount for Cash on Delivery orders is ₹${MIN_COD_ORDER_AMOUNT}.`);
    }

    if (cleanMethod === "split" && totalItemsSubtotal < MIN_SPLIT_ORDER_AMOUNT) {
      throw new Error(`Minimum purchase amount for Split Payment orders is ₹${MIN_SPLIT_ORDER_AMOUNT}.`);
    }

    // Single source of truth for promotional pricing (prepaid offers, split 20%/80% + 5% COD discount, COD fee)
    const pricing = calculateCartPricing({
      merchandiseSubtotal: totalItemsSubtotal,
      rawShipping: totalShipping,
      paymentMethod: cleanMethod,
      couponCode,
    });

    // Note: Only pure 100% COD has a ₹999 maximum cap; Split Payment has NO maximum cap.
    if (cleanMethod === "cod" && totalItemsSubtotal > MAX_COD_ORDER_AMOUNT) {
      throw new Error(`Cash on Delivery is only available for orders up to ₹${MAX_COD_ORDER_AMOUNT}.`);
    }

    // Lightweight COD abuse protection: max 2 active (PENDING / APPROVED) COD orders per guest phone
    if (cleanMethod === "cod" && normalizedGuestPhone) {
      const activeCodCount = await this.activeCodOrderCounter(normalizedGuestPhone);
      if (activeCodCount >= MAX_ACTIVE_COD_ORDERS_PER_PHONE) {
        throw new Error(
          `You already have ${MAX_ACTIVE_COD_ORDERS_PER_PHONE} pending COD orders. Please wait for them to be processed or choose Prepaid checkout.`
        );
      }
    }

    // Offer 2: Check designated FREE_PLANT_PRODUCT_ID eligibility & real inventory
    let awardedFreePlant: { id: string; name: string } | null = null;
    if (pricing.freePlantEligible) {
      const configuredFreePlantId = getConfiguredFreePlantProductId();
      if (configuredFreePlantId) {
        const freeProduct = await this.productRepository.findById(configuredFreePlantId);
        const reservedPaidQty = qtyByProductId.get(configuredFreePlantId) || 0;
        if (freeProduct && freeProduct.stock - reservedPaidQty >= 1) {
          awardedFreePlant = {
            id: freeProduct.id,
            name: freeProduct.name,
          };
        }
      }
    }

    const totalAmount = pricing.finalTotal;

    // ── COD FLOW: Creates a confirmed Order immediately (paymentMethod=COD, paymentStatus=UNPAID) ──
    if (cleanMethod === "cod") {
      const order = await prisma.$transaction(async (tx) => {
        const currentProducts = await tx.product.findMany({
          where: { id: { in: verifiedProducts.map((vp) => vp.id) } },
          select: { id: true, stock: true, name: true },
        });
        const stockById = new Map(currentProducts.map((p) => [p.id, p]));
        for (const vp of verifiedProducts) {
          const current = stockById.get(vp.id);
          if (!current || current.stock < vp.quantity) {
            throw new Error(`Insufficient stock for "${vp.name}". Please update your cart.`);
          }
        }

        if (verifiedProducts.length > 0) {
          const tuples = verifiedProducts.map(
            (vp) => Prisma.sql`(${vp.id}, ${vp.quantity}::integer)`
          );
          await tx.$executeRaw`
            UPDATE "Product" AS p
            SET "stock" = p."stock" - v."qty", "updatedAt" = NOW()
            FROM (VALUES ${Prisma.join(tuples)}) AS v("id", "qty")
            WHERE p."id" = v."id"
          `;
        }

        let finalFreePlant = awardedFreePlant;
        if (finalFreePlant) {
          const freshGift = await tx.product.findUnique({
            where: { id: finalFreePlant.id },
            select: { stock: true, name: true },
          });
          if (freshGift && freshGift.stock >= 1) {
            await tx.product.update({
              where: { id: finalFreePlant.id },
              data: { stock: { decrement: 1 } },
            });
          } else {
            finalFreePlant = null;
          }
        }

        const orderItemsCreate = [
          ...verifiedProducts.map((p) => ({
            productId: p.id,
            quantity: p.quantity,
            price: p.price,
            isFreeGift: false,
          })),
          ...(finalFreePlant
            ? [
                {
                  productId: finalFreePlant.id,
                  quantity: 1,
                  price: 0,
                  isFreeGift: true,
                },
              ]
            : []),
        ];

        const nextOrderId = await generateNextOrderId(tx);
        const createdOrder = await tx.order.create({
          data: {
            id: nextOrderId,
            userId,
            totalAmount,
            discount: pricing.totalDiscount,
            subtotalAmount: pricing.subtotalAmount,
            promoDiscount: pricing.promoDiscount,
            couponDiscount: pricing.couponDiscount,
            couponCode: pricing.appliedCouponCode,
            shippingAmount: pricing.shippingAmount,
            shippingDiscount: pricing.shippingDiscount,
            codFee: pricing.codFee,
            advancePaidAmount: 0,
            codBalanceAmount: totalAmount,
            freePlantProductId: finalFreePlant?.id || null,
            freePlantName: finalFreePlant?.name || null,
            paymentMethod: "COD",
            paymentStatus: "UNPAID",
            status: "PENDING",
            shippingAddress: cleanAddress,
            guestPhone: normalizedGuestPhone,
            customerName: guestContext?.customerName?.trim() || null,
            razorpayOrderId: `cod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            items: {
              create: orderItemsCreate,
            },
          },
          include: {
            user: { select: { name: true, email: true } },
            items: { include: { product: true } },
          },
        });

        return createdOrder;
      }, { maxWait: 10000, timeout: 30000 });

      try {
        const existingAddress = await prisma.address.findFirst({
          where: { userId, address: cleanAddress },
        });
        if (!existingAddress) {
          await prisma.address.create({
            data: { userId, address: cleanAddress },
          });
        }
      } catch (addrErr) {
        console.error("Failed to save COD shipping address:", addrErr);
      }

      try {
        await notifyOrderPlacement(order);
      } catch (notifErr) {
        console.error("Order notification error (non-fatal):", notifErr);
      }

      const activationToken =
        guestContext?.isGuestRecord && normalizedGuestPhone
          ? signGuestActivationToken({
              userId,
              phone: normalizedGuestPhone,
              orderId: order.id,
            })
          : undefined;

      return {
        id: order.razorpayOrderId,
        orderDbId: order.id,
        paymentMethod: "cod",
        totalAmount: order.totalAmount,
        currency: "INR",
        success: true,
        pricing,
        freePlant: awardedFreePlant,
        isGuestCheckout: Boolean(guestContext),
        canActivateAccount: Boolean(activationToken),
        activationToken,
      };
    }

    // ── PREPAID & SPLIT FLOW: Create Razorpay order & PaymentAttempt ONLY (NO confirmed Order yet!) ──
    const isSplit = cleanMethod === "split";
    const onlineChargeAmount = isSplit ? pricing.onlinePayableNow : totalAmount;
    const codBalanceAmount = isSplit ? pricing.codBalanceDue : 0;

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isMock = !keyId || !keySecret || keySecret.startsWith("PASTE_");
    const isProd = process.env.NODE_ENV === "production";

    const amount = Math.round(onlineChargeAmount * 100);
    const currency = "INR";
    const receiptRef = `${isSplit ? "spl" : "att"}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let razorpayOrderId = "";

    if (!isMock) {
      const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const razorpayOrder = await razorpay.orders.create({
        amount,
        currency,
        receipt: receiptRef,
      });
      razorpayOrderId = razorpayOrder.id;
    } else {
      if (isProd) {
        throw new Error("Payment gateway is not properly configured for production.");
      }
      razorpayOrderId = `order_mock_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }

    const itemsSnapshot = [
      ...verifiedProducts.map((p) => ({
        productId: p.id,
        quantity: p.quantity,
        price: p.price,
        isFreeGift: false,
      })),
      ...(awardedFreePlant
        ? [
            {
              productId: awardedFreePlant.id,
              quantity: 1,
              price: 0,
              isFreeGift: true,
            },
          ]
        : []),
    ];

    const attempt = await this.paymentAttemptRepository.create({
      userId,
      razorpayOrderId,
      status: "CREATED",
      paymentMethod: isSplit ? "SPLIT" : "PREPAID",
      amount: onlineChargeAmount,
      totalOrderAmount: totalAmount,
      codBalanceAmount,
      currency,
      subtotalAmount: pricing.subtotalAmount,
      promoDiscount: pricing.promoDiscount,
      couponDiscount: pricing.couponDiscount,
      couponCode: pricing.appliedCouponCode,
      shippingAmount: pricing.shippingAmount,
      shippingDiscount: pricing.shippingDiscount,
      freePlantId: awardedFreePlant?.id || null,
      freePlantName: awardedFreePlant?.name || null,
      shippingAddress: cleanAddress,
      guestPhone: normalizedGuestPhone,
      customerName: guestContext?.customerName?.trim() || null,
      otpChallengeId: guestContext?.otpChallengeId || null,
      itemsJson: JSON.stringify(itemsSnapshot),
      idempotencyKey: idempotencyKey || null,
      expiresAt: new Date(Date.now() + PAYMENT_ATTEMPT_TTL_MS),
    });

    return {
      id: razorpayOrderId,
      attemptId: attempt.id,
      currency,
      amount,
      onlinePayableNow: onlineChargeAmount,
      codBalanceDue: codBalanceAmount,
      totalAmount,
      pricing,
      freePlant: awardedFreePlant,
      isMock,
      paymentMethod: cleanMethod,
    };
  }
}
