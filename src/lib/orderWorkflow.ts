export const ORDER_STATUSES = [
  "PENDING",
  "APPROVED",
  "PAID",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SUGGESTED_SHIPPING_PROVIDERS = [
  "Delhivery",
  "Blue Dart",
  "DTDC",
  "India Post",
  "Xpressbees",
  "Ekart",
  "Other",
] as const;

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ["APPROVED", "PAID", "SHIPPED", "CANCELLED"],
  PAID: ["APPROVED", "SHIPPED", "CANCELLED"],
  APPROVED: ["PAID", "SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function isValidOrderStatus(status: unknown): status is OrderStatus {
  return typeof status === "string" && (ORDER_STATUSES as readonly string[]).includes(status.trim().toUpperCase());
}

export function formatDisplayOrderId(orderId: string): string {
  if (!orderId) return "";
  const upper = orderId.toUpperCase();
  return upper.startsWith("GGN") ? upper : upper.slice(-8);
}

/**
 * Validates whether an order can transition from currentStatus to targetStatus.
 * - By default (used for bulk updates), prevents overwriting terminal states (DELIVERED, CANCELLED).
 * - With `allowTerminalOverride: true` (used for single-order admin edits), allows an admin
 *   to correct an accidental DELIVERED or CANCELLED status to any other valid status.
 */
export function validateStatusTransition(
  currentStatus: string,
  targetStatus: string,
  options?: { allowTerminalOverride?: boolean }
): { valid: boolean; reason?: string } {
  const current = currentStatus?.trim().toUpperCase();
  const target = targetStatus?.trim().toUpperCase();

  if (!isValidOrderStatus(current)) {
    return { valid: false, reason: `Unknown current order status: ${currentStatus}` };
  }

  if (!isValidOrderStatus(target)) {
    return { valid: false, reason: `Invalid target order status: ${targetStatus}` };
  }

  if (current === target) {
    return { valid: false, reason: `Order is already ${current}` };
  }

  if (current === "DELIVERED" || current === "CANCELLED") {
    if (options?.allowTerminalOverride) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: `Order is already ${current} and cannot be modified`,
    };
  }

  const allowedTargets = ORDER_STATUS_TRANSITIONS[current];
  if (!allowedTargets.includes(target)) {
    return {
      valid: false,
      reason: `Invalid status transition from ${current} to ${target}`,
    };
  }

  return { valid: true };
}

/**
 * Validates whether an order is eligible for Bulk Approve (PENDING -> APPROVED).
 */
export function validateOrderForBulkApprove(currentStatus: string): {
  valid: boolean;
  reason?: string;
} {
  const current = currentStatus?.trim().toUpperCase();

  if (current === "PENDING") {
    return { valid: true };
  }

  if (current === "APPROVED") {
    return { valid: false, reason: "Order is already APPROVED" };
  }

  if (current === "DELIVERED" || current === "CANCELLED") {
    return {
      valid: false,
      reason: `Order is already ${current} and cannot be approved`,
    };
  }

  return {
    valid: false,
    reason: `Only PENDING orders can be bulk approved (current status: ${current})`,
  };
}

/**
 * Validates shipping provider name and AWB tracking number.
 */
export function validateShippingDetails(
  shippingProvider: unknown,
  awbNumber: unknown
): {
  valid: boolean;
  shippingProvider?: string;
  awbNumber?: string;
  error?: string;
} {
  if (typeof shippingProvider !== "string" || !shippingProvider.trim()) {
    return { valid: false, error: "Shipping provider / courier partner is required" };
  }

  const cleanProvider = shippingProvider.trim();
  if (cleanProvider.toLowerCase() === "other") {
    return { valid: false, error: "Please specify the courier partner name" };
  }

  if (cleanProvider.length < 2 || cleanProvider.length > 80) {
    return {
      valid: false,
      error: "Shipping provider name must be between 2 and 80 characters",
    };
  }

  if (typeof awbNumber !== "string" || !awbNumber.trim()) {
    return { valid: false, error: "AWB / tracking number is required" };
  }

  const cleanAwb = awbNumber.trim();
  if (cleanAwb.length < 4 || cleanAwb.length > 50) {
    return {
      valid: false,
      error: "AWB / tracking number must be between 4 and 50 characters",
    };
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9\-_ ]*[A-Za-z0-9]$/.test(cleanAwb)) {
    return {
      valid: false,
      error: "AWB / tracking number may only contain letters, numbers, hyphens, underscores, or spaces",
    };
  }

  return {
    valid: true,
    shippingProvider: cleanProvider,
    awbNumber: cleanAwb,
  };
}

/**
 * Generates a direct courier tracking URL where supported.
 * Returns null when automatic URL generation is unsupported (e.g. India Post or custom providers),
 * so the UI can display a clearly labelled copyable AWB number instead.
 */
export function getCourierTrackingUrl(
  shippingProvider?: string | null,
  awbNumber?: string | null
): string | null {
  if (!shippingProvider || !awbNumber) return null;

  const provider = shippingProvider.trim().toLowerCase();
  const awb = awbNumber.trim();
  if (!awb) return null;

  const encodedAwb = encodeURIComponent(awb);

  if (provider === "delhivery") {
    return `https://www.delhivery.com/track/package/${encodedAwb}`;
  }
  if (provider === "blue dart" || provider === "bluedart") {
    return `https://www.bluedart.com/tracking?handler=tnt&action=awbquery&awb=awb&numbers=${encodedAwb}`;
  }
  if (provider === "dtdc") {
    return `https://www.dtdc.in/tracking/tracking_results.asp?Ttype=awb&strCnno=${encodedAwb}`;
  }
  if (provider === "xpressbees") {
    return `https://www.xpressbees.com/track?awb=${encodedAwb}`;
  }
  if (provider === "ekart" || provider === "ekart logistics") {
    return `https://ekartlogistics.com/ekartlogistics-web/shipmenttrack/${encodedAwb}`;
  }

  return null;
}
