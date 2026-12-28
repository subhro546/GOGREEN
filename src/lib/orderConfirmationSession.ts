"use client";

export interface PendingRazorpayVerifyPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  guestToken?: string;
  isMock?: boolean;
}

export interface OrderConfirmationSessionContext {
  orderId?: string;
  attemptId?: string;
  razorpayOrderId?: string;
  paymentMethod?: "cod" | "prepaid" | "split";
  viewToken?: string;
  guestToken?: string;
  activationToken?: string;
  canActivateAccount?: boolean;
  pendingVerify?: PendingRazorpayVerifyPayload;
  failureReason?: string;
  createdAt: number;
}

const STORAGE_PREFIX = "gogreen_order_ctx_";
const PURCHASE_TRACKED_PREFIX = "gogreen_pixel_purchased_";
const CHECKOUT_DRAFT_STORAGE_KEY = "gogreen_checkout_draft";

export function saveOrderConfirmationContext(ctx: OrderConfirmationSessionContext): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(ctx);
    const keys = [ctx.orderId, ctx.attemptId, ctx.razorpayOrderId].filter(
      (k): k is string => Boolean(k && k.trim())
    );
    for (const key of keys) {
      sessionStorage.setItem(`${STORAGE_PREFIX}${key.trim()}`, serialized);
    }
  } catch {
    // Ignore storage quota / private-browsing errors
  }
}

export function loadOrderConfirmationContext(
  ...keys: Array<string | null | undefined>
): OrderConfirmationSessionContext | null {
  if (typeof window === "undefined") return null;
  try {
    for (const key of keys) {
      if (!key || !key.trim()) continue;
      const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key.trim()}`);
      if (raw) {
        return JSON.parse(raw) as OrderConfirmationSessionContext;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

export function clearPendingVerifyFromContext(...keys: Array<string | null | undefined>): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of keys) {
      if (!key || !key.trim()) continue;
      const storageKey = `${STORAGE_PREFIX}${key.trim()}`;
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as OrderConfirmationSessionContext;
      if (parsed.pendingVerify) {
        delete parsed.pendingVerify;
        sessionStorage.setItem(storageKey, JSON.stringify(parsed));
      }
    }
  } catch {
    // Ignore
  }
}

export function hasPurchasePixelFired(orderId: string): boolean {
  if (typeof window === "undefined" || !orderId) return false;
  try {
    return sessionStorage.getItem(`${PURCHASE_TRACKED_PREFIX}${orderId}`) === "1";
  } catch {
    return false;
  }
}

export function markPurchasePixelFired(orderId: string): void {
  if (typeof window === "undefined" || !orderId) return;
  try {
    sessionStorage.setItem(`${PURCHASE_TRACKED_PREFIX}${orderId}`, "1");
  } catch {
    // Ignore
  }
}

export function clearSavedCheckoutDraft(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(CHECKOUT_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
