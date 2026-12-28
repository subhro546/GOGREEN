import { prisma } from "../lib/prisma";
import {
  normalizeIndianPhone,
  phoneMatchesBoundary,
  verifyOrderViewToken,
} from "../lib/guestAuth";
import { formatDisplayOrderId } from "../lib/orderWorkflow";

export interface PurchaseOrderCandidate {
  id: string;
  userId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  razorpayOrderId: string | null;
  guestPhone: string | null;
  customerName: string | null;
  shippingAddress: string;
  user?: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
  } | null;
  items: Array<{ productId: string }>;
}

export interface ExistingReviewCandidate {
  id: string;
  userId: string;
  orderId: string | null;
}

export interface ReviewEligibilityStore {
  findUserById(
    userId: string
  ): Promise<{ id: string; name: string | null; email: string; phone: string | null } | null>;
  findOrderByDisplayOrDbId(orderIdInput: string): Promise<PurchaseOrderCandidate | null>;
  findOrdersForProductByUser(params: {
    productId: string;
    userId: string;
    email?: string | null;
    phone?: string | null;
  }): Promise<PurchaseOrderCandidate[]>;
  findExistingReview(params: {
    productId: string;
    userIds: string[];
    orderId?: string | null;
  }): Promise<ExistingReviewCandidate | null>;
}

export type ReviewEligibilityResult =
  | {
      eligible: true;
      alreadyReviewed: false;
      orderId: string;
      displayOrderId: string;
      reviewerUserId: string;
      reviewerName: string;
    }
  | {
      eligible: false;
      alreadyReviewed: boolean;
      statusCode: 400 | 403 | 409;
      reason: string;
    };

export function normalizeOrderIdInput(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^#+/, "").trim();
}

/**
 * Strictly validates that an Order record represents a real, confirmed/paid/delivered
 * customer purchase containing `productId` — never a cancelled order or unpaid prepaid record.
 */
export function isOrderConfirmedForProduct(
  order: PurchaseOrderCandidate,
  productId: string
): boolean {
  const status = (order.status || "").toUpperCase();
  const paymentStatus = (order.paymentStatus || "").toUpperCase();
  const paymentMethod = (order.paymentMethod || "").toUpperCase();

  if (status === "CANCELLED" || paymentStatus === "CANCELLED") {
    return false;
  }

  const isCod = paymentMethod === "COD" || Boolean(order.razorpayOrderId?.startsWith("cod_"));
  const isSplit = paymentMethod === "SPLIT";
  if (isSplit) {
    if (paymentStatus !== "PARTIALLY_PAID" && paymentStatus !== "PAID") {
      return false;
    }
    const validSplitStatuses = new Set(["PENDING", "APPROVED", "PAID", "SHIPPED", "DELIVERED"]);
    if (!validSplitStatuses.has(status)) {
      return false;
    }
  } else if (!isCod) {
    // Prepaid order MUST have verified PAID status
    if (paymentStatus !== "PAID" && status !== "PAID" && status !== "SHIPPED" && status !== "DELIVERED" && status !== "APPROVED") {
      return false;
    }
    if (paymentStatus !== "PAID") {
      return false;
    }
  } else {
    const validCodStatuses = new Set(["PENDING", "APPROVED", "PAID", "SHIPPED", "DELIVERED"]);
    if (!validCodStatuses.has(status)) {
      return false;
    }
  }

  return order.items.some((item) => item.productId === productId);
}

export function doesOrderMatchPhone(order: PurchaseOrderCandidate, normalizedPhone: string): boolean {
  if (!normalizedPhone) return false;
  const orderGuestPhone = normalizeIndianPhone(order.guestPhone);
  if (orderGuestPhone && orderGuestPhone === normalizedPhone) return true;

  const userPhone = normalizeIndianPhone(order.user?.phone);
  if (userPhone && userPhone === normalizedPhone) return true;

  if (phoneMatchesBoundary(order.shippingAddress || "", normalizedPhone)) return true;
  return false;
}

const defaultPrismaStore: ReviewEligibilityStore = {
  async findUserById(userId) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true },
    });
  },

  async findOrderByDisplayOrDbId(orderIdInput) {
    const clean = normalizeOrderIdInput(orderIdInput);
    if (!clean) return null;
    return prisma.order.findFirst({
      where: {
        id: { equals: clean, mode: "insensitive" },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        razorpayOrderId: true,
        guestPhone: true,
        customerName: true,
        shippingAddress: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { select: { productId: true } },
      },
    });
  },

  async findOrdersForProductByUser({ productId, userId, email, phone }) {
    const normalizedPhone = phone ? normalizeIndianPhone(phone) : null;
    const cleanEmail =
      email && !email.toLowerCase().endsWith("@guest.gogreen.local")
        ? email.trim().toLowerCase()
        : null;

    const ownershipOr: Array<Record<string, unknown>> = [{ userId }];
    if (normalizedPhone) {
      ownershipOr.push({ guestPhone: normalizedPhone });
      ownershipOr.push({ user: { phone: normalizedPhone } });
    }
    if (cleanEmail) {
      ownershipOr.push({ user: { email: { equals: cleanEmail, mode: "insensitive" } } });
    }

    return prisma.order.findMany({
      where: {
        status: { not: "CANCELLED" },
        paymentStatus: { not: "CANCELLED" },
        items: { some: { productId } },
        OR: ownershipOr,
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        userId: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        razorpayOrderId: true,
        guestPhone: true,
        customerName: true,
        shippingAddress: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { select: { productId: true } },
      },
    });
  },

  async findExistingReview({ productId, userIds, orderId }) {
    const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
    const orFilters: Array<Record<string, unknown>> = [];
    if (uniqueUserIds.length > 0) {
      orFilters.push({ userId: { in: uniqueUserIds } });
    }
    if (orderId) {
      orFilters.push({ orderId });
    }
    if (orFilters.length === 0) return null;

    return prisma.review.findFirst({
      where: {
        productId,
        OR: orFilters,
      },
      select: { id: true, userId: true, orderId: true },
    });
  },
};

export async function verifyReviewPurchaseEligibility(
  params: {
    productId: string;
    sessionUserId?: string | null;
    orderIdInput?: unknown;
    phoneInput?: unknown;
    viewToken?: unknown;
  },
  store: ReviewEligibilityStore = defaultPrismaStore
): Promise<ReviewEligibilityResult> {
  const cleanProductId = (params.productId || "").trim();
  if (!cleanProductId) {
    return {
      eligible: false,
      alreadyReviewed: false,
      statusCode: 400,
      reason: "Product ID is required.",
    };
  }

  const hasOrderCredentials =
    (typeof params.orderIdInput === "string" && params.orderIdInput.trim().length > 0) ||
    (typeof params.phoneInput === "string" && params.phoneInput.trim().length > 0);

  // 1. Explicit Order ID + Phone verification (works for OTP-free guest buyers and logged-in users alike)
  if (hasOrderCredentials) {
    const cleanOrderId = normalizeOrderIdInput(params.orderIdInput);
    const normalizedPhone = normalizeIndianPhone(params.phoneInput);

    if (!cleanOrderId || !normalizedPhone) {
      return {
        eligible: false,
        alreadyReviewed: false,
        statusCode: 400,
        reason: "Please enter both a valid Order ID (e.g. GGN001) and your 10-digit mobile number.",
      };
    }

    const order = await store.findOrderByDisplayOrDbId(cleanOrderId);
    if (
      !order ||
      !doesOrderMatchPhone(order, normalizedPhone) ||
      !isOrderConfirmedForProduct(order, cleanProductId)
    ) {
      return {
        eligible: false,
        alreadyReviewed: false,
        statusCode: 403,
        reason:
          "Only verified buyers can write a review. No confirmed purchase of this plant matched that Order ID and phone number.",
      };
    }

    const userIdsToCheck = [order.userId, ...(params.sessionUserId ? [params.sessionUserId] : [])];
    const duplicate = await store.findExistingReview({
      productId: cleanProductId,
      userIds: userIdsToCheck,
      orderId: order.id,
    });

    if (duplicate) {
      return {
        eligible: false,
        alreadyReviewed: true,
        statusCode: 409,
        reason: "A review has already been submitted for this purchase.",
      };
    }

    return {
      eligible: true,
      alreadyReviewed: false,
      orderId: order.id,
      displayOrderId: formatDisplayOrderId(order.id),
      reviewerUserId: params.sessionUserId || order.userId,
      reviewerName: order.customerName || order.user?.name || "Verified Buyer",
    };
  }

  // 2. Signed OrderViewToken verification (if present from same-session order confirmation)
  if (typeof params.viewToken === "string" && params.viewToken.trim()) {
    const viewPayload = verifyOrderViewToken(params.viewToken.trim());
    if (viewPayload?.orderId) {
      const order = await store.findOrderByDisplayOrDbId(viewPayload.orderId);
      if (
        order &&
        order.userId === viewPayload.userId &&
        isOrderConfirmedForProduct(order, cleanProductId)
      ) {
        const duplicate = await store.findExistingReview({
          productId: cleanProductId,
          userIds: [order.userId, ...(params.sessionUserId ? [params.sessionUserId] : [])],
          orderId: order.id,
        });
        if (duplicate) {
          return {
            eligible: false,
            alreadyReviewed: true,
            statusCode: 409,
            reason: "A review has already been submitted for this purchase.",
          };
        }
        return {
          eligible: true,
          alreadyReviewed: false,
          orderId: order.id,
          displayOrderId: formatDisplayOrderId(order.id),
          reviewerUserId: params.sessionUserId || order.userId,
          reviewerName: order.customerName || order.user?.name || "Verified Buyer",
        };
      }
    }
  }

  // 3. Authenticated user lookup against confirmed orders in Neon PostgreSQL
  if (params.sessionUserId) {
    const user = await store.findUserById(params.sessionUserId);
    const candidateOrders = await store.findOrdersForProductByUser({
      productId: cleanProductId,
      userId: params.sessionUserId,
      email: user?.email,
      phone: user?.phone,
    });

    const confirmedOrder = candidateOrders.find((o) =>
      isOrderConfirmedForProduct(o, cleanProductId)
    );

    if (!confirmedOrder) {
      return {
        eligible: false,
        alreadyReviewed: false,
        statusCode: 403,
        reason: "Only verified buyers who purchased this plant can submit a review.",
      };
    }

    const duplicate = await store.findExistingReview({
      productId: cleanProductId,
      userIds: [params.sessionUserId, confirmedOrder.userId],
      orderId: confirmedOrder.id,
    });

    if (duplicate) {
      return {
        eligible: false,
        alreadyReviewed: true,
        statusCode: 409,
        reason: "You have already submitted a review for this plant.",
      };
    }

    return {
      eligible: true,
      alreadyReviewed: false,
      orderId: confirmedOrder.id,
      displayOrderId: formatDisplayOrderId(confirmedOrder.id),
      reviewerUserId: params.sessionUserId,
      reviewerName: user?.name || confirmedOrder.customerName || "Verified Buyer",
    };
  }

  // 4. Unverified visitor
  return {
    eligible: false,
    alreadyReviewed: false,
    statusCode: 403,
    reason:
      "Only verified buyers can write a review. Verify your purchase using your Order ID and phone number.",
  };
}
