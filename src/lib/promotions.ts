export const FREE_DELIVERY_THRESHOLD = 399;
export const FREE_PLANT_THRESHOLD = 999;
export const AUTO_DISCOUNT_THRESHOLD = 1500;
export const AUTO_DISCOUNT_RATE = 0.15;
export const FRIENDS_FAMILY_DISCOUNT_RATE = 0.15;
export const COD_FEE_AMOUNT = 49;
export const MAX_COD_ORDER_AMOUNT = 999;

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
 * - Promotional offers (Free Plant >= ₹999, Auto 15% OFF >= ₹1,500, and promo coupons)
 *   apply EXCLUSIVELY to Prepaid ("prepaid") orders.
 * - Manual coupons DO NOT stack with the automatic 15% discount — only the better discount applies.
 */
export function calculateCartPricing(params: {
  merchandiseSubtotal: number;
  rawShipping: number;
  paymentMethod: "prepaid" | "cod";
  couponCode?: string | null;
}): CartPricingBreakdown {
  const subtotalAmount = round2(Math.max(0, params.merchandiseSubtotal));
  const shippingAmount = round2(Math.max(0, params.rawShipping));
  const isPrepaid = params.paymentMethod === "prepaid";

  // Prepaid does NOT automatically waive product shipping charges
  const freeDeliveryEligible = false;
  const shippingDiscount = 0;
  const netShipping = shippingAmount;

  // Offer 1: Free promotional plant on Prepaid orders >= ₹999
  const freePlantEligible = isPrepaid && subtotalAmount >= FREE_PLANT_THRESHOLD;

  // Offer 2: Automatic 15% discount on Prepaid orders >= ₹1,500
  const autoDiscountEligible = isPrepaid && subtotalAmount >= AUTO_DISCOUNT_THRESHOLD;
  const autoDiscountAmount = autoDiscountEligible
    ? round2(subtotalAmount * AUTO_DISCOUNT_RATE)
    : 0;

  // Evaluate manual coupon compatibility (Prepaid-only; better discount only — never stack)
  const couponEval = evaluateCouponCode(params.couponCode, subtotalAmount);
  let promoDiscount = 0;
  let couponDiscount = 0;
  let appliedCouponCode: string | null = null;
  let couponSupersededMessage: string | null = null;
  const couponError = couponEval.error || null;

  if (!isPrepaid) {
    if (couponEval.valid && couponEval.code) {
      couponSupersededMessage =
        `Coupon ${couponEval.code} (₹${couponEval.discount.toFixed(2)} off) applies to Prepaid orders only. Switch to Pay Online to redeem it.`;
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
  const finalTotal = round2(
    Math.max(0, subtotalAmount - totalDiscount + netShipping) + codFee
  );

  return {
    subtotalAmount,
    freeDeliveryEligible,
    shippingAmount,
    shippingDiscount,
    netShipping,
    freePlantEligible,
    autoDiscountEligible,
    autoDiscountAmount,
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
