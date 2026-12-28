export const FREE_DELIVERY_THRESHOLD = 399;
export const FREE_PLANT_THRESHOLD = 999;
export const AUTO_DISCOUNT_THRESHOLD = 1500;
export const AUTO_DISCOUNT_RATE = 0.15;
export const FRIENDS_FAMILY_DISCOUNT_RATE = 0.15;
export const SPLIT_ADVANCE_RATE = 0.20;
export const SPLIT_COD_DISCOUNT_RATE = 0.05;
export const COD_FEE_AMOUNT = 49;
export const MAX_COD_ORDER_AMOUNT = 999;

export type CheckoutPaymentMode = "prepaid" | "cod" | "split";

export interface CouponEvaluation {
  valid: boolean;
  code: string | null;
  discount: number;
  error?: string;
}

export interface CartPricingBreakdown {
  subtotalAmount: number;
  freeDeliveryEligible: boolean;
  shippingAmount: number;
  shippingDiscount: number;
  netShipping: number;
  freePlantEligible: boolean;
  autoDiscountEligible: boolean;
  autoDiscountAmount: number;
  splitDiscountAmount: number;
  onlinePayableNow: number;
  rawCodPortion: number;
  codBalanceDue: number;
  promoDiscount: number;
  couponDiscount: number;
  appliedCouponCode: string | null;
  couponSupersededMessage: string | null;
  couponError: string | null;
  totalDiscount: number;
  codFee: number;
  finalTotal: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Evaluates manual coupon codes against eligible merchandise subtotal.
 * Never includes free promotional gifts in the subtotal.
 */
export function evaluateCouponCode(
  couponCode: string | null | undefined,
  merchandiseSubtotal: number
): CouponEvaluation {
  const cleanCode = (couponCode || "").trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, code: null, discount: 0 };
  }

  if (cleanCode === "WELCOME100") {
    if (merchandiseSubtotal < 499) {
      return {
        valid: false,
        code: null,
        discount: 0,
        error: "WELCOME100 requires a minimum subtotal of ₹499.",
      };
    }
    return {
      valid: true,
      code: "WELCOME100",
      discount: 100,
    };
  }

  // Secret coupon code: 15% discount on eligible merchandise subtotal
  if (cleanCode === "FRIENDSNFAMILY") {
    if (merchandiseSubtotal <= 0) {
      return {
        valid: false,
        code: null,
        discount: 0,
        error: "Add items to your cart before applying a coupon.",
      };
    }
    return {
      valid: true,
      code: "FRIENDSNFAMILY",
      discount: round2(merchandiseSubtotal * FRIENDS_FAMILY_DISCOUNT_RATE),
    };
  }

  return {
    valid: false,
    code: null,
    discount: 0,
    error: "Invalid coupon code.",
  };
}

/**
 * Single source of truth for cart & server-side checkout promotional pricing.
 *
 * - Shipping is always based on each product's configured shippingCharge (Prepaid does NOT waive shipping).
 * - Full Prepaid ("prepaid"): Eligible for Free Plant >= ₹999, Auto 15% OFF >= ₹1,500, and promo coupons.
 * - Split Payment ("split"): 20% paid online + 80% COD, with a 5% discount applied directly on the COD amount,
 *   zero COD handling fee, and NO maximum order cap.
 * - Pure COD ("cod"): Capped at ₹999, +₹49 COD handling fee, zero promotional discounts.
 */
export function calculateCartPricing(params: {
  merchandiseSubtotal: number;
  rawShipping: number;
  paymentMethod: CheckoutPaymentMode;
  couponCode?: string | null;
}): CartPricingBreakdown {
  const subtotalAmount = round2(Math.max(0, params.merchandiseSubtotal));
  const shippingAmount = round2(Math.max(0, params.rawShipping));
  const isPrepaid = params.paymentMethod === "prepaid";
  const isSplit = params.paymentMethod === "split";

  // Prepaid does NOT automatically waive product shipping charges
  const freeDeliveryEligible = false;
  const shippingDiscount = 0;
  const netShipping = shippingAmount;

  // Offer 1: Free promotional plant on 100% Prepaid orders >= ₹999
  const freePlantEligible = isPrepaid && subtotalAmount >= FREE_PLANT_THRESHOLD;

  // Offer 2: Automatic 15% discount on 100% Prepaid orders >= ₹1,500
  const autoDiscountEligible = isPrepaid && subtotalAmount >= AUTO_DISCOUNT_THRESHOLD;
  const autoDiscountAmount = autoDiscountEligible
    ? round2(subtotalAmount * AUTO_DISCOUNT_RATE)
    : 0;

  // Evaluate manual coupon compatibility (100% Prepaid-only; better discount only — never stack)
  const couponEval = evaluateCouponCode(params.couponCode, subtotalAmount);
  let promoDiscount = 0;
  let couponDiscount = 0;
  let appliedCouponCode: string | null = null;
  let couponSupersededMessage: string | null = null;
  const couponError = couponEval.error || null;

  let splitDiscountAmount = 0;
  let onlinePayableNow = 0;
  let rawCodPortion = 0;
  let codBalanceDue = 0;

  if (isSplit) {
    const grossBeforeSplit = round2(subtotalAmount + netShipping);
    onlinePayableNow = round2(grossBeforeSplit * SPLIT_ADVANCE_RATE);
    rawCodPortion = round2(Math.max(0, grossBeforeSplit - onlinePayableNow));
    splitDiscountAmount = round2(rawCodPortion * SPLIT_COD_DISCOUNT_RATE);
    codBalanceDue = round2(Math.max(0, rawCodPortion - splitDiscountAmount));
    promoDiscount = splitDiscountAmount;

    if (couponEval.valid && couponEval.code) {
      couponSupersededMessage =
        `Coupon ${couponEval.code} applies to 100% Pay Online orders only. Split Payment automatically applies a 5% discount on your COD balance.`;
    }
  } else if (!isPrepaid) {
    if (couponEval.valid && couponEval.code) {
      couponSupersededMessage =
        `Coupon ${couponEval.code} (₹${couponEval.discount.toFixed(2)} off) applies to 100% Pay Online (Prepaid orders only).`;
    }
  } else if (autoDiscountAmount > 0 && couponEval.valid) {
    if (autoDiscountAmount >= couponEval.discount) {
      promoDiscount = autoDiscountAmount;
      couponDiscount = 0;
      appliedCouponCode = null;
      couponSupersededMessage =
        "Automatic 15% discount is already active on this order and cannot be combined with coupon codes.";
    } else {
      promoDiscount = 0;
      couponDiscount = couponEval.discount;
      appliedCouponCode = couponEval.code;
    }
  } else if (autoDiscountAmount > 0) {
    promoDiscount = autoDiscountAmount;
  } else if (couponEval.valid) {
    couponDiscount = couponEval.discount;
    appliedCouponCode = couponEval.code;
  }

  const totalDiscount = round2(promoDiscount + couponDiscount);
  const codFee = params.paymentMethod === "cod" ? COD_FEE_AMOUNT : 0;
  const finalTotal = isSplit
    ? round2(onlinePayableNow + codBalanceDue)
    : round2(Math.max(0, subtotalAmount - totalDiscount + netShipping) + codFee);

  if (isPrepaid) {
    onlinePayableNow = finalTotal;
    rawCodPortion = 0;
    codBalanceDue = 0;
  } else if (params.paymentMethod === "cod") {
    onlinePayableNow = 0;
    rawCodPortion = finalTotal;
    codBalanceDue = finalTotal;
  }

  return {
    subtotalAmount,
    freeDeliveryEligible,
    shippingAmount,
    shippingDiscount,
    netShipping,
    freePlantEligible,
    autoDiscountEligible,
    autoDiscountAmount,
    splitDiscountAmount,
    onlinePayableNow,
    rawCodPortion,
    codBalanceDue,
    promoDiscount,
    couponDiscount,
    appliedCouponCode,
    couponSupersededMessage,
    couponError,
    totalDiscount,
    codFee,
    finalTotal,
  };
}

/**
 * Returns the configured promotional free plant product ID, if any.
 */
export function getConfiguredFreePlantProductId(): string | null {
  const id = (process.env.FREE_PLANT_PRODUCT_ID || "").trim();
  return id.length > 0 ? id : null;
}
