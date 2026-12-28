/* eslint-disable @next/next/no-img-element */
"use client";

import { useCart } from "../../context/CartContext";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import Link from "next/link";
import Script from "next/script";
import { useState, useEffect, useRef } from "react";
import { trackInitiateCheckout } from "../../lib/metaPixel";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { saveOrderConfirmationContext } from "../../lib/orderConfirmationSession";
import {
  AUTO_DISCOUNT_THRESHOLD,
  calculateCartPricing,
  CheckoutPaymentMode,
  COD_FEE_AMOUNT,
  FREE_PLANT_THRESHOLD,
  MAX_COD_ORDER_AMOUNT,
} from "../../lib/promotions";

const MIN_PREPAID_ORDER = 449;
const MIN_COD_ORDER = 349;
const MIN_SPLIT_ORDER = 349;
const CHECKOUT_DRAFT_STORAGE_KEY = "gogreen_checkout_draft";

function normalizePhoneDigits(value: string): string {
  let digits = value.replace(/[^\d]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

interface AddressForm {
  fullName: string;
  phone: string;
  email: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
}

const emptyForm: AddressForm = {
  fullName: "", phone: "", email: "", line1: "", line2: "", city: "", state: "", pincode: "",
};

function buildAddressString(f: AddressForm): string {
  return [
    f.fullName,
    f.phone ? `Ph: ${f.phone}` : "",
    f.line1,
    f.line2,
    `${f.city}${f.state ? ", " + f.state : ""}${f.pincode ? " - " + f.pincode : ""}`,
  ].filter(Boolean).join("\n");
}

export default function CartPage() {
  const { items, updateQuantity, removeItem, totalPrice } = useCart();
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<{ id: string; address: string }[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [addressForm, setAddressForm] = useState<AddressForm>(emptyForm);
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMode>("prepaid");
  const { data: session } = useSession();
  const router = useRouter();

  // Coupon & free promotional plant states
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [freePlantInfo, setFreePlantInfo] = useState<{
    configured: boolean;
    available: boolean;
    product: { id: string; name: string; category: string; image: string | null; stock: number } | null;
  }>({ configured: false, available: false, product: null });

  // Guest checkout states (direct checkout, no OTP required)
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const isSubmittingOrderRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const checkoutPanelRef = useRef<HTMLDivElement | null>(null);

  const nonCodItems = items.filter((item) => item.sellWithCod === false);
  const hasNonCodItems = nonCodItems.length > 0;
  const isWithinCodCap = totalPrice <= MAX_COD_ORDER_AMOUNT;
  const isCODEligible = isWithinCodCap && !hasNonCodItems;
  const isSplitEligible = !hasNonCodItems; // No maximum cap for Split Payment
  const isNewAddress = selectedAddressId === "new" || savedAddresses.length === 0;
  const rawTotalShipping = items.reduce((sum, item) => sum + (item.shippingCharge ?? 0) * item.quantity, 0);

  const pricing = calculateCartPricing({
    merchandiseSubtotal: totalPrice,
    rawShipping: rawTotalShipping,
    paymentMethod,
    couponCode: appliedCoupon,
  });

  // Always compute what the customer gets if they choose Prepaid or Split so we can show accurate previews
  const prepaidPreview = calculateCartPricing({
    merchandiseSubtotal: totalPrice,
    rawShipping: rawTotalShipping,
    paymentMethod: "prepaid",
    couponCode: appliedCoupon,
  });

  const splitPreview = calculateCartPricing({
    merchandiseSubtotal: totalPrice,
    rawShipping: rawTotalShipping,
    paymentMethod: "split",
  });

  const discount = pricing.totalDiscount;
  const totalShipping = pricing.netShipping;
  const finalTotal = pricing.finalTotal;
  const prepaidSavings = Math.max(0, finalTotal - prepaidPreview.finalTotal);
  const minPurchaseLimit =
    paymentMethod === "cod"
      ? MIN_COD_ORDER
      : paymentMethod === "split"
      ? MIN_SPLIT_ORDER
      : MIN_PREPAID_ORDER;
  const isMinLimitSatisfied = totalPrice >= minPurchaseLimit;

  const freePlantProduct = freePlantInfo.product;
  const reservedPaidQtyForGift = freePlantProduct
    ? items.filter((i) => i.id === freePlantProduct.id).reduce((s, i) => s + i.quantity, 0)
    : 0;
  const showAwardedFreePlant =
    pricing.freePlantEligible &&
    freePlantInfo.available &&
    freePlantProduct !== null &&
    freePlantProduct.stock - reservedPaidQtyForGift >= 1;

  const handleApplyCoupon = () => {
    setCouponError(null);
    const code = couponCode.trim().toUpperCase();
    if (!code) return;

    const preview = calculateCartPricing({
      merchandiseSubtotal: totalPrice,
      rawShipping: rawTotalShipping,
      paymentMethod: "prepaid",
      couponCode: code,
    });

    if (preview.couponError) {
      setCouponError(preview.couponError);
      return;
    }

    setAppliedCoupon(code);
  };

  const handleRemoveCoupon = () => {
    setCouponCode("");
    setAppliedCoupon(null);
    setCouponError(null);
  };

  // Build the final shipping address string
  const shippingAddress = isNewAddress
    ? buildAddressString(addressForm)
    : savedAddresses.find((a) => a.id === selectedAddressId)?.address ?? "";

  useEffect(() => {
    setMounted(true);

    // Restore preserved checkout form on page load / refresh
    try {
      const savedDraft = localStorage.getItem(CHECKOUT_DRAFT_STORAGE_KEY);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed.addressForm && typeof parsed.addressForm === "object") {
          setAddressForm((prev) => ({ ...prev, ...parsed.addressForm }));
        }
        if (
          parsed.paymentMethod === "cod" ||
          parsed.paymentMethod === "prepaid" ||
          parsed.paymentMethod === "split"
        ) {
          setPaymentMethod(parsed.paymentMethod);
        }
        if (typeof parsed.appliedCoupon === "string" && parsed.appliedCoupon) {
          setAppliedCoupon(parsed.appliedCoupon);
          setCouponCode(parsed.appliedCoupon);
        }
      }
    } catch {
      // Ignore storage read errors
    }

    // Fetch configured free promotional plant info (read-only)
    fetch("/api/promotions/free-plant")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === "object") {
          setFreePlantInfo({
            configured: Boolean(data.configured),
            available: Boolean(data.available),
            product: data.product || null,
          });
        }
      })
      .catch(() => {});

    // If arriving via "Buy Now", smoothly focus the checkout summary / delivery form
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("buyNow") === "1") {
        setTimeout(() => {
          checkoutPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          const firstEmptyInput = checkoutPanelRef.current?.querySelector<HTMLInputElement>(
            'input[required]:not([type="radio"])'
          );
          if (firstEmptyInput && !firstEmptyInput.value) {
            firstEmptyInput.focus({ preventScroll: true });
          }
        }, 180);
      }
    }
  }, []);

  // Reset checkout idempotency key when cart items, payment method, or coupon change
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [items, paymentMethod, appliedCoupon, shippingAddress]);

  // Persist customer checkout form inputs across refreshes / steps
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem(
        CHECKOUT_DRAFT_STORAGE_KEY,
        JSON.stringify({
          addressForm,
          paymentMethod,
          appliedCoupon,
        })
      );
    } catch {
      // Ignore storage write errors
    }
  }, [mounted, addressForm, paymentMethod, appliedCoupon]);

  useEffect(() => {
    if (hasNonCodItems && paymentMethod !== "prepaid") {
      setPaymentMethod("prepaid");
    } else if (!isCODEligible && paymentMethod === "cod") {
      setPaymentMethod("prepaid");
    }
  }, [hasNonCodItems, isCODEligible, paymentMethod]);

  useEffect(() => {
    if (session) {
      fetch("/api/profile/address")
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data) && data.length > 0) {
            setSavedAddresses(data);
            setSelectedAddressId(data[0].id);
          } else {
            setSelectedAddressId("new");
          }
        })
        .catch(() => setSelectedAddressId("new"));
    } else {
      setSelectedAddressId("new");
    }
  }, [session]);

  if (!mounted) return null;

  const field = (
    key: keyof AddressForm,
    label: string,
    placeholder: string,
    required = false,
    type = "text",
    half = false
  ) => (
    <div className={half ? "col-span-1" : "col-span-2"}>
      <label className="block text-xs font-bold text-text-dark/70 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <input
        type={type}
        required={required}
        value={addressForm[key]}
        onChange={(e) => setAddressForm((prev) => ({ ...prev, [key]: e.target.value }))}
        placeholder={placeholder}
        className="w-full px-3 py-2.5 rounded-xl border border-text-dark/15 focus:outline-none focus:ring-2 focus:ring-brand-secondary text-sm bg-white transition-all"
      />
    </div>
  );

  const executeOrderPlacement = async () => {
    if (isSubmittingOrderRef.current) return;
    isSubmittingOrderRef.current = true;
    setCheckoutNotice(null);

    const activePhone = normalizePhoneDigits(addressForm.phone);
    const activeEmail = addressForm.email.trim() || undefined;

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    }
    const idempotencyKey = idempotencyKeyRef.current;

    const checkoutItemsSnapshot = items.map((i) => ({
      id: i.id,
      price: i.price,
      quantity: i.quantity,
    }));
    const checkoutTotalSnapshot = finalTotal;
    trackInitiateCheckout({
      items: checkoutItemsSnapshot,
      totalValue: checkoutTotalSnapshot,
    });

    setLoading(true);
    try {
      if (paymentMethod === "cod") {
        const res = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items,
            shippingAddress,
            paymentMethod: "cod",
            couponCode: appliedCoupon || undefined,
            phone: activePhone || undefined,
            customerName: addressForm.fullName.trim() || undefined,
            email: activeEmail,
            idempotencyKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 400 || res.status === 409) {
            idempotencyKeyRef.current = null;
          }
          setCheckoutNotice(data.message || "Failed to create order");
          return;
        }

        idempotencyKeyRef.current = null;
        saveOrderConfirmationContext({
          orderId: data.orderDbId,
          paymentMethod: "cod",
          viewToken: data.viewToken,
          canActivateAccount: Boolean(data.canActivateAccount),
          activationToken: data.activationToken,
          createdAt: Date.now(),
        });

        router.push(
          `/order-confirmation/${encodeURIComponent(data.orderDbId)}?mode=cod`,
          { scroll: true }
        );
        return;
      }

      const onlineMode: "prepaid" | "split" = paymentMethod === "split" ? "split" : "prepaid";
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          shippingAddress,
          paymentMethod: onlineMode,
          couponCode: onlineMode === "prepaid" ? appliedCoupon || undefined : undefined,
          discount,
          phone: activePhone || undefined,
          customerName: addressForm.fullName.trim() || undefined,
          email: activeEmail,
          idempotencyKey,
        }),
      });
      const orderData = await res.json();
      if (!res.ok) {
        if (res.status === 400 || res.status === 409) {
          idempotencyKeyRef.current = null;
        }
        setCheckoutNotice(orderData.message || "Failed to initiate checkout");
        return;
      }

      const guestTokenToUse = session?.user?.id ? undefined : orderData.guestToken;
      const attemptQuery = new URLSearchParams();
      if (orderData.attemptId) attemptQuery.set("attemptId", orderData.attemptId);
      if (orderData.id) attemptQuery.set("ref", orderData.id);
      attemptQuery.set("mode", onlineMode);

      saveOrderConfirmationContext({
        attemptId: orderData.attemptId,
        razorpayOrderId: orderData.id,
        paymentMethod: onlineMode,
        viewToken: orderData.viewToken,
        guestToken: guestTokenToUse,
        createdAt: Date.now(),
      });

      if (orderData.isMock) {
        idempotencyKeyRef.current = null;
        saveOrderConfirmationContext({
          attemptId: orderData.attemptId,
          razorpayOrderId: orderData.id,
          paymentMethod: onlineMode,
          viewToken: orderData.viewToken,
          guestToken: guestTokenToUse,
          pendingVerify: {
            razorpay_payment_id: "pay_mock_" + Math.random().toString(36).substring(2, 9),
            razorpay_order_id: orderData.id,
            razorpay_signature: "mock_signature",
            guestToken: guestTokenToUse,
            isMock: true,
          },
          createdAt: Date.now(),
        });
        router.push(`/order-confirmation?${attemptQuery.toString()}`, { scroll: true });
        return;
      }

      const reportPaymentAttemptStatus = async (
        status: "FAILED" | "CANCELLED",
        reason?: string
      ) => {
        try {
          await fetch("/api/checkout/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpayOrderId: orderData.id,
              status,
              reason,
              guestToken: guestTokenToUse,
            }),
          });
        } catch {
          // Non-fatal cleanup
        }
      };

      let paymentHandled = false;

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "GoGreen Nursery",
        description:
          onlineMode === "split"
            ? "Split Payment (20% Online Advance)"
            : "Plant Purchase",
        order_id: orderData.id,
        handler: (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          paymentHandled = true;
          idempotencyKeyRef.current = null;
          saveOrderConfirmationContext({
            attemptId: orderData.attemptId,
            razorpayOrderId: orderData.id,
            paymentMethod: onlineMode,
            viewToken: orderData.viewToken,
            guestToken: guestTokenToUse,
            pendingVerify: {
              ...response,
              guestToken: guestTokenToUse,
            },
            createdAt: Date.now(),
          });
          router.push(`/order-confirmation?${attemptQuery.toString()}`, { scroll: true });
        },
        modal: {
          ondismiss: () => {
            if (paymentHandled) return;
            idempotencyKeyRef.current = null;
            reportPaymentAttemptStatus("CANCELLED", "Customer closed payment window");
            setCheckoutNotice("Payment was cancelled. No order has been placed.");
          },
        },
        prefill: {
          name: session?.user?.name || addressForm.fullName || "Customer",
          email: session?.user?.email || addressForm.email.trim() || "",
          contact: activePhone || "",
        },
        theme: { color: "#2e7d32" },
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rzp1 = new (window as { Razorpay?: any }).Razorpay(options);
      rzp1.on("payment.failed", (r: { error?: { description?: string } }) => {
        paymentHandled = true;
        idempotencyKeyRef.current = null;
        const reason = r?.error?.description || "Payment was declined by your bank or gateway.";
        saveOrderConfirmationContext({
          attemptId: orderData.attemptId,
          razorpayOrderId: orderData.id,
          paymentMethod: onlineMode,
          viewToken: orderData.viewToken,
          guestToken: guestTokenToUse,
          failureReason: reason,
          createdAt: Date.now(),
        });
        reportPaymentAttemptStatus("FAILED", reason);
        try {
          rzp1.close();
        } catch {
          // Ignore close error
        }
        const failQuery = new URLSearchParams(attemptQuery);
        failQuery.set("payment", "failed");
        router.push(`/order-confirmation?${failQuery.toString()}`, { scroll: true });
      });
      rzp1.open();
    } catch (error) {
      console.error("Checkout error", error);
      setCheckoutNotice("An unexpected error occurred during checkout. Please try again.");
    } finally {
      setLoading(false);
      isSubmittingOrderRef.current = false;
    }
  };

  const handleCheckout = async () => {
    setCheckoutNotice(null);

    // Validate address form if using new address (for guests and logged-in users choosing new address)
    if (isNewAddress) {
      const { fullName, phone, line1, city, state, pincode } = addressForm;
      if (!fullName.trim() || !phone.trim() || !line1.trim() || !city.trim() || !state.trim() || !pincode.trim()) {
        setCheckoutNotice("Please fill in all required delivery fields (Name, Phone, Address, City, State, Pincode).");
        return;
      }
      const cleanPhone = normalizePhoneDigits(phone);
      if (!cleanPhone) {
        setCheckoutNotice("Please enter a valid 10-digit mobile number.");
        return;
      }
      if (!/^\d{6}$/.test(pincode.trim())) {
        setCheckoutNotice("Please enter a valid 6-digit pincode.");
        return;
      }
    }

    if (!shippingAddress.trim()) {
      setCheckoutNotice("Please provide a shipping address.");
      return;
    }

    if (!session?.user?.id && addressForm.email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(addressForm.email.trim())) {
        setCheckoutNotice("Please enter a valid email address or leave it blank.");
        return;
      }
    }

    await executeOrderPlacement();
  };

  return (
    <>
      <Script
        id="razorpay-checkout-js"
        src="https://checkout.razorpay.com/v1/checkout.js"
        strategy="lazyOnload"
      />
      <Navbar />
      <main className="flex-1 pt-24 pb-16 bg-transparent min-h-screen">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl font-heading font-bold text-brand-secondary italic mb-8">
            Your Cart
          </h1>

          {items.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl shadow-sm border border-brand/5">
              <div className="text-6xl mb-6">🛒</div>
              <h2 className="text-2xl font-bold text-brand-secondary mb-2">Your cart is empty</h2>
              <p className="text-text-dark/60 mb-8">Looks like you haven&apos;t added any plants yet.</p>
              <Link href="/shop" className="inline-block bg-brand-secondary text-white px-8 py-4 rounded-xl font-bold hover:bg-brand-topbar transition-colors shadow-lg">
                Start Shopping
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">

              {/* ── Cart Items ── */}
              <div className="lg:col-span-2 space-y-3">
                {items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 bg-white p-3 sm:p-5 rounded-2xl shadow-sm border border-brand/5">
                    {/* Image */}
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-brand-hero rounded-xl overflow-hidden shrink-0">
                      {item.image
                        ? <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                        : <span className="flex h-full items-center justify-center text-2xl">🪴</span>}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-bold text-text-dark truncate">{item.name}</h3>
                      <p className="text-[10px] text-text-dark/50 uppercase tracking-wider mb-1">{item.category}</p>
                      <p className="text-sm font-bold text-brand-secondary">₹{(item.price * item.quantity).toFixed(2)}</p>
                    </div>

                    {/* Quantity + Remove */}
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="flex items-center border border-text-dark/15 rounded-lg overflow-hidden">
                        <button onClick={() => updateQuantity(item.id, item.quantity - 1)} className="px-2.5 py-1.5 bg-brand-hero hover:bg-brand-light transition-colors text-sm font-bold">-</button>
                        <span className="px-2.5 py-1.5 text-sm font-semibold min-w-[2rem] text-center">{item.quantity}</span>
                        <button onClick={() => updateQuantity(item.id, item.quantity + 1)} className="px-2.5 py-1.5 bg-brand-hero hover:bg-brand-light transition-colors text-sm font-bold">+</button>
                      </div>
                      <button onClick={() => removeItem(item.id)} className="text-red-400 text-xs font-semibold hover:underline">Remove</button>
                    </div>
                  </div>
                ))}

                {/* Free Promotional Plant Row (Locked at ₹0, qty 1) */}
                {showAwardedFreePlant && freePlantProduct && (
                  <div className="flex items-center gap-3 bg-emerald-50 dark:bg-emerald-950/50 p-3 sm:p-5 rounded-2xl shadow-sm border-2 border-emerald-200 dark:border-emerald-800">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white dark:bg-[#0b130e] rounded-xl overflow-hidden shrink-0 border border-emerald-200 dark:border-emerald-800">
                      {freePlantProduct.image ? (
                        <img
                          src={freePlantProduct.image}
                          alt={freePlantProduct.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full items-center justify-center text-2xl">🎁</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="inline-block px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-600 text-white uppercase tracking-wider mb-1">
                        FREE GIFT • Orders ≥ ₹{FREE_PLANT_THRESHOLD}
                      </span>
                      <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-100 truncate">
                        {freePlantProduct.name}
                      </h3>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                        Promotional free plant (1 per qualifying order)
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">₹0.00</span>
                      <p className="text-[10px] text-emerald-700/70 dark:text-emerald-300/80 font-semibold">Qty: 1</p>
                    </div>
                  </div>
                )}

                {paymentMethod === "cod" && prepaidPreview.freePlantEligible && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-xs text-emerald-950 dark:text-emerald-100 flex items-center justify-between gap-3">
                    <span>
                      Switch to <strong>Pay Online</strong> to include a complimentary promotional plant
                      {freePlantProduct ? ` (${freePlantProduct.name})` : ""} on orders of ₹{FREE_PLANT_THRESHOLD}+.
                    </span>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("prepaid")}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-brand-secondary text-white font-semibold hover:bg-brand-topbar transition-colors"
                    >
                      Pay Online
                    </button>
                  </div>
                )}

                {pricing.freePlantEligible && !showAwardedFreePlant && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 font-medium">
                    Your prepaid order qualifies for the complimentary plant offer (₹{FREE_PLANT_THRESHOLD}+), though the promotional gift plant is currently{" "}
                    {freePlantInfo.configured ? "out of stock" : "being assigned by our nursery team"}. No extra charge has been added.
                  </div>
                )}
              </div>

              {/* ── Order Summary Panel ── */}
              <div className="lg:col-span-1" ref={checkoutPanelRef}>
                <div className="bg-white dark:bg-[#0b130e] p-6 rounded-3xl shadow-xl border border-brand/5 dark:border-emerald-900/50 sticky top-28 space-y-6">
                  <h3 className="text-xl font-bold text-brand-secondary dark:text-emerald-300">Order Summary</h3>

                  {/* Price breakdown */}
                  <div className="space-y-2 text-sm text-text-dark/80 dark:text-gray-200">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="font-semibold text-text-dark dark:text-white">₹{totalPrice.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Shipping</span>
                      <span className={`font-semibold ${totalShipping === 0 ? "text-green-600 dark:text-emerald-400" : "text-text-dark dark:text-white"}`}>
                        {totalShipping > 0 ? `₹${totalShipping.toFixed(2)}` : "Free"}
                      </span>
                    </div>
                  </div>

                  {/* ── Shipping Address ── */}
                  <div className="border-t border-brand/10 pt-5">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <p className="text-sm font-bold text-text-dark">
                        {session ? "Shipping Address" : "Guest Checkout & Delivery Details"}
                      </p>
                      {!session && (
                        <Link
                          href="/login?callbackUrl=/cart"
                          className="text-[11px] font-bold text-brand-secondary hover:underline"
                        >
                          Have an account? Log in
                        </Link>
                      )}
                    </div>

                    {/* Saved addresses */}
                    {savedAddresses.length > 0 && (
                      <div className="space-y-2 mb-3">
                        {savedAddresses.map((addr) => (
                          <label key={addr.id} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all text-sm ${selectedAddressId === addr.id ? "border-brand-secondary bg-brand-hero/20" : "border-text-dark/10 hover:bg-brand-hero/10"}`}>
                            <input type="radio" name="addr" checked={selectedAddressId === addr.id} onChange={() => setSelectedAddressId(addr.id)} className="mt-0.5 w-4 h-4 cursor-pointer shrink-0" />
                            <span className="text-text-dark/80 whitespace-pre-wrap leading-snug">{addr.address}</span>
                          </label>
                        ))}
                        <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-sm ${selectedAddressId === "new" ? "border-brand-secondary bg-brand-hero/20" : "border-text-dark/10 hover:bg-brand-hero/10"}`}>
                          <input type="radio" name="addr" checked={selectedAddressId === "new"} onChange={() => setSelectedAddressId("new")} className="w-4 h-4 cursor-pointer" />
                          <span className="font-semibold text-text-dark">+ Deliver to a new address</span>
                        </label>
                      </div>
                    )}

                    {/* Address form */}
                    {isNewAddress && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        {field("fullName", "Full Name", "", true, "text", false)}
                        {field("phone", "Phone Number", "", true, "tel", false)}
                        {!session && field("email", "Email Address (optional)", "", false, "email", false)}
                        {field("line1", "Address Line 1", "House / Flat / Building no.", true, "text", false)}
                        {field("line2", "Address Line 2", "Street, Area, Landmark (optional)", false, "text", false)}
                        {field("city", "City","",true, "text", true)}
                        {field("state", "State", "", true, "text", true)}
                        {field("pincode", "Pincode", "", true, "text", true)}
                      </div>
                    )}
                  </div>

                  {/* ── Payment Method ── */}
                  <div className="border-t border-brand/10 dark:border-emerald-900/40 pt-5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-sm font-bold text-text-dark dark:text-white">Payment Method</p>
                      <span className="text-[11px] font-medium text-text-dark/50 dark:text-gray-400">
                        Offers apply on Prepaid
                      </span>
                    </div>

                    {isSplitEligible ? (
                      <div className="space-y-2.5">
                        {/* Option 1: 100% Pay Online */}
                        <label
                          className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all text-sm ${
                            paymentMethod === "prepaid"
                              ? "border-brand-secondary bg-emerald-50/50 dark:bg-emerald-950/35 ring-1 ring-brand-secondary/30"
                              : "border-gray-200 dark:border-gray-800 hover:border-brand-secondary/40"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={paymentMethod === "prepaid"}
                            onChange={() => setPaymentMethod("prepaid")}
                            className="mt-0.5 w-4 h-4 accent-brand-secondary"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-text-dark dark:text-white">Pay Online</p>
                              <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded-md bg-emerald-100/90 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200">
                                Offers Eligible
                              </span>
                            </div>
                            <p className="text-xs text-text-dark/55 dark:text-gray-400 mt-0.5">
                              UPI, Cards &amp; Net Banking · Min. order ₹{MIN_PREPAID_ORDER}
                            </p>
                          </div>
                        </label>

                        {/* Option 2: Split Payment (20% Online + Remaining COD with 5% discount on COD, No Max Cap) */}
                        <label
                          className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all text-sm ${
                            paymentMethod === "split"
                              ? "border-purple-600 bg-purple-50/50 dark:bg-purple-950/30 ring-1 ring-purple-500/30"
                              : "border-gray-200 dark:border-gray-800 hover:border-purple-400/50"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={paymentMethod === "split"}
                            onChange={() => setPaymentMethod("split")}
                            className="mt-0.5 w-4 h-4 accent-purple-600"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-text-dark dark:text-white">
                                Split Payment (20% Online + COD)
                              </p>
                              <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded-md bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-200 shrink-0">
                                5% Off COD
                              </span>
                            </div>
                            <p className="text-xs text-text-dark/55 dark:text-gray-400 mt-0.5">
                              Pay ₹{splitPreview.onlinePayableNow.toFixed(2)} now · ₹{splitPreview.codBalanceDue.toFixed(2)} on delivery · No max limit
                            </p>
                          </div>
                        </label>

                        {/* Option 3: 100% Cash on Delivery (only up to ₹999) */}
                        {isCODEligible ? (
                          <label
                            className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all text-sm ${
                              paymentMethod === "cod"
                                ? "border-brand-secondary bg-emerald-50/50 dark:bg-emerald-950/35 ring-1 ring-brand-secondary/30"
                                : "border-gray-200 dark:border-gray-800 hover:border-brand-secondary/40"
                            }`}
                          >
                            <input
                              type="radio"
                              name="payment"
                              checked={paymentMethod === "cod"}
                              onChange={() => setPaymentMethod("cod")}
                              className="w-4 h-4 accent-brand-secondary"
                            />
                            <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                              <p className="font-semibold text-text-dark dark:text-white">Cash on Delivery</p>
                              <span className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
                                ₹{MIN_COD_ORDER}–₹{MAX_COD_ORDER_AMOUNT}
                              </span>
                            </div>
                          </label>
                        ) : (
                          <p className="text-[11px] text-text-dark/55 dark:text-gray-400 px-1">
                            100% Cash on Delivery is available up to ₹{MAX_COD_ORDER_AMOUNT}. For larger orders, use Split Payment (20% online, rest on delivery) or Pay Online.
                          </p>
                        )}

                        {/* ── Prepaid Benefits Comparison when COD is selected ── */}
                        {paymentMethod === "cod" && (
                          <div className="p-4 rounded-2xl bg-emerald-50/55 dark:bg-[#0f1d15] border border-emerald-200/80 dark:border-emerald-800/60 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200 tracking-wide">
                                Prepaid Benefits Available
                              </p>
                              {totalPrice >= MIN_PREPAID_ORDER && prepaidSavings > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                                  Save ₹{prepaidSavings.toFixed(2)}
                                </span>
                              )}
                            </div>

                            <ul className="space-y-1.5 text-xs text-text-dark/80 dark:text-gray-200">
                              <li className="flex items-start gap-2">
                                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                                <span>
                                  Save the <strong className="font-semibold text-text-dark dark:text-white">₹{COD_FEE_AMOUNT} COD handling fee</strong>
                                </span>
                              </li>
                              <li className="flex items-start gap-2">
                                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                                <span>
                                  {prepaidPreview.freePlantEligible ? (
                                    <>
                                      <strong className="font-semibold text-emerald-800 dark:text-emerald-300">
                                        Complimentary gift plant unlocked
                                      </strong>
                                      {freePlantProduct ? ` (${freePlantProduct.name})` : ""}
                                    </>
                                  ) : (
                                    <>
                                      Add <strong className="font-semibold text-text-dark dark:text-white">₹{(FREE_PLANT_THRESHOLD - totalPrice).toFixed(2)}</strong> more on Prepaid for a complimentary plant (₹{FREE_PLANT_THRESHOLD}+)
                                    </>
                                  )}
                                </span>
                              </li>
                              <li className="flex items-start gap-2">
                                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                                <span>
                                  Automatic <strong className="font-semibold text-text-dark dark:text-white">15% discount</strong> on Prepaid orders of ₹{AUTO_DISCOUNT_THRESHOLD}+
                                </span>
                              </li>
                              {prepaidPreview.couponDiscount > 0 && prepaidPreview.appliedCouponCode && (
                                <li className="flex items-start gap-2">
                                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                                  <span>
                                    Redeem <strong className="font-semibold text-emerald-800 dark:text-emerald-300">₹{prepaidPreview.couponDiscount.toFixed(2)} off</strong> with code {prepaidPreview.appliedCouponCode}
                                  </span>
                                </li>
                              )}
                            </ul>

                            {totalPrice >= MIN_PREPAID_ORDER ? (
                              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setPaymentMethod("prepaid")}
                                  className="flex-1 py-2.5 px-3 rounded-xl bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-semibold transition-colors"
                                >
                                  Switch to Pay Online{prepaidSavings > 0 ? ` · Save ₹${prepaidSavings.toFixed(2)}` : ""}
                                </button>
                                {(!prepaidPreview.freePlantEligible || !prepaidPreview.autoDiscountEligible) && (
                                  <Link
                                    href="/shop"
                                    className="py-2.5 px-3.5 rounded-xl bg-white dark:bg-[#14261b] border border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 text-xs font-semibold text-center transition-colors shrink-0"
                                  >
                                    + Add More
                                  </Link>
                                )}
                              </div>
                            ) : (
                              <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-800/50 flex items-center justify-between gap-3">
                                <p className="text-[11px] text-text-dark/70 dark:text-gray-300">
                                  Add <strong className="font-semibold text-text-dark dark:text-white">₹{(MIN_PREPAID_ORDER - totalPrice).toFixed(2)}</strong> more to pay online (min. ₹{MIN_PREPAID_ORDER}).
                                </p>
                                <Link
                                  href="/shop"
                                  className="py-1.5 px-3 rounded-lg bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-semibold transition-colors shrink-0"
                                >
                                  + Add More
                                </Link>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-[#0f1d15] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-text-dark dark:text-white">Pay Online</p>
                            <p className="text-xs text-text-dark/55 dark:text-gray-400 mt-0.5">
                              UPI, Cards &amp; Net Banking via Razorpay
                            </p>
                          </div>
                          <span className="px-2.5 py-1 text-[10px] font-semibold tracking-wide rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 shrink-0">
                            Prepaid Only
                          </span>
                        </div>
                        <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-800/50 text-xs text-text-dark/65 dark:text-gray-300">
                          {hasNonCodItems ? (
                            <p>
                              Cash on Delivery is unavailable for{" "}
                              <span className="font-medium text-text-dark dark:text-white">
                                {nonCodItems.map((i) => i.name).join(", ")}
                              </span>
                              .
                            </p>
                          ) : (
                            <p>
                              Cash on Delivery is available on orders up to ₹{MAX_COD_ORDER_AMOUNT}. All prepaid discounts and gift offers are active on this order.
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ── Promo Code Card ── */}
                  <div className="bg-brand-hero/40 dark:bg-[#121c16] p-4 rounded-2xl border border-brand/5 dark:border-emerald-900/50 space-y-2 mb-4">
                    <label className="block text-xs font-bold text-brand-secondary dark:text-emerald-300 uppercase tracking-wider">
                      Promo / Coupon Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Enter coupon code"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value)}
                        disabled={!!appliedCoupon}
                        className="flex-1 px-3 py-2 rounded-xl border border-text-dark/15 dark:border-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-secondary text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white uppercase disabled:bg-gray-100 dark:disabled:bg-gray-900 disabled:cursor-not-allowed"
                      />
                      {appliedCoupon ? (
                        <button
                          onClick={handleRemoveCoupon}
                          className="px-4 py-2 bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-900/60 text-xs font-bold rounded-xl transition-colors"
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          onClick={handleApplyCoupon}
                          className="px-4 py-2 bg-brand-secondary text-white hover:bg-brand-topbar text-xs font-bold rounded-xl transition-colors"
                        >
                          Apply
                        </button>
                      )}
                    </div>
                    {couponError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">{couponError}</p>
                    )}
                    {appliedCoupon && pricing.couponSupersededMessage && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                        {pricing.couponSupersededMessage}
                      </p>
                    )}
                    {appliedCoupon && !pricing.couponSupersededMessage && pricing.appliedCouponCode && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                        Coupon {pricing.appliedCouponCode} applied (-₹{pricing.couponDiscount.toFixed(2)})
                      </p>
                    )}
                  </div>

                  {/* ── Total + CTA ── */}
                  <div className="border-t border-brand/10 dark:border-emerald-900/40 pt-5 space-y-2">
                    {/* Prepaid offer milestones (minimal, no emojis, with Add More CTA) */}
                    {paymentMethod === "prepaid" &&
                      (!pricing.freePlantEligible || !pricing.autoDiscountEligible) && (
                      <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-[#0f1d15] border border-emerald-200/70 dark:border-emerald-800/50 text-xs text-emerald-950 dark:text-emerald-100 space-y-2 mb-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-emerald-900 dark:text-emerald-300 text-[11px] uppercase tracking-wider">
                            Prepaid Milestones
                          </p>
                          <Link
                            href="/shop"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-secondary hover:bg-brand-topbar text-white text-[11px] font-semibold transition-colors shrink-0"
                          >
                            + Add More
                          </Link>
                        </div>
                        <div className="space-y-1.5">
                          {!pricing.freePlantEligible && (
                            <p className="flex items-start gap-2">
                              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                              <span>
                                Add <strong className="font-semibold text-emerald-800 dark:text-emerald-300">₹{(FREE_PLANT_THRESHOLD - totalPrice).toFixed(2)}</strong> more for a complimentary plant (₹{FREE_PLANT_THRESHOLD}+)
                              </span>
                            </p>
                          )}
                          {!pricing.autoDiscountEligible && (
                            <p className="flex items-start gap-2">
                              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                              <span>
                                Add <strong className="font-semibold text-emerald-800 dark:text-emerald-300">₹{(AUTO_DISCOUNT_THRESHOLD - totalPrice).toFixed(2)}</strong> more for an automatic 15% discount (₹{AUTO_DISCOUNT_THRESHOLD}+)
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-between items-center text-sm text-text-dark/70 dark:text-gray-200">
                      <span>Subtotal</span>
                      <span>₹{pricing.subtotalAmount.toFixed(2)}</span>
                    </div>
                    {pricing.promoDiscount > 0 && (
                      <div
                        className={`flex justify-between items-center text-sm font-semibold px-3 py-1.5 rounded-lg border ${
                          paymentMethod === "split"
                            ? "text-purple-900 dark:text-purple-200 bg-purple-50 dark:bg-purple-950/45 border-purple-200/70 dark:border-purple-800/60"
                            : "text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/60 dark:border-emerald-800/60"
                        }`}
                      >
                        <span>
                          {paymentMethod === "split"
                            ? "Split Discount (5% on COD)"
                            : "Prepaid Offer (15% off)"}
                        </span>
                        <span>- ₹{pricing.promoDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {pricing.couponDiscount > 0 && pricing.appliedCouponCode && (
                      <div className="flex justify-between items-center text-sm text-emerald-800 dark:text-emerald-200 font-semibold bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 rounded-lg border border-emerald-200/60 dark:border-emerald-800/60">
                        <span>Coupon ({pricing.appliedCouponCode})</span>
                        <span>- ₹{pricing.couponDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center text-sm text-text-dark/70 dark:text-gray-200">
                      <span>Shipping Charges</span>
                      <span>{totalShipping > 0 ? `₹${totalShipping.toFixed(2)}` : "Free"}</span>
                    </div>
                    {showAwardedFreePlant && freePlantProduct && (
                      <div className="flex justify-between items-center text-xs text-emerald-800 dark:text-emerald-200 font-semibold bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 rounded-lg border border-emerald-200/60 dark:border-emerald-800/60">
                        <span className="truncate pr-2">Complimentary Plant: {freePlantProduct.name}</span>
                        <span className="shrink-0">FREE</span>
                      </div>
                    )}
                    {paymentMethod === "cod" && (
                      <div className="flex justify-between items-center text-xs text-amber-800 dark:text-amber-200 font-semibold bg-amber-50 dark:bg-amber-950/45 px-3 py-1.5 rounded-lg border border-amber-200/60 dark:border-amber-800/60">
                        <span>Cash on Delivery Fee</span>
                        <span>+ ₹{COD_FEE_AMOUNT}.00</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center mb-3 pt-2 border-t border-brand/5">
                      <span className="text-lg font-bold text-text-dark dark:text-white">Total Amount</span>
                      <span className="text-2xl font-bold text-brand-secondary dark:text-emerald-400">₹{finalTotal.toFixed(2)}</span>
                    </div>

                    {paymentMethod === "split" && (
                      <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-[#161021] border border-purple-200/80 dark:border-purple-800/60 space-y-1.5 text-xs mb-4">
                        <div className="flex justify-between items-center font-semibold text-purple-950 dark:text-purple-200">
                          <span>Pay Online Now (20%)</span>
                          <span className="text-sm font-bold">₹{pricing.onlinePayableNow.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between items-center text-text-dark/65 dark:text-gray-300">
                          <span>Remaining COD (80% − 5% discount)</span>
                          <span className="font-semibold text-text-dark dark:text-white">
                            ₹{pricing.codBalanceDue.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )}

                    {!isMinLimitSatisfied && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-900/60 rounded-xl text-xs text-red-700 dark:text-red-300 font-medium space-y-2 mb-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold">
                            Minimum{" "}
                            {paymentMethod === "cod"
                              ? "COD"
                              : paymentMethod === "split"
                              ? "Split Payment"
                              : "prepaid"}{" "}
                            order amount is ₹{minPurchaseLimit}
                          </p>
                          <Link
                            href="/shop"
                            className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors shrink-0"
                          >
                            + Add More
                          </Link>
                        </div>
                        <p>
                          Add ₹{(minPurchaseLimit - totalPrice).toFixed(2)} more to place a{" "}
                          {paymentMethod === "cod"
                            ? "COD"
                            : paymentMethod === "split"
                            ? "Split Payment"
                            : "prepaid"}{" "}
                          order
                          {paymentMethod === "prepaid" && isSplitEligible && totalPrice >= MIN_SPLIT_ORDER
                            ? ` (or choose Split Payment / Cash on Delivery, min. ₹${MIN_SPLIT_ORDER}).`
                            : "."}
                        </p>
                      </div>
                    )}

                    {checkoutNotice && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl text-xs text-red-700 dark:text-red-300 font-semibold mb-3">
                        {checkoutNotice}
                      </div>
                    )}

                    {!session && (
                      <div className="p-3 bg-brand-hero/50 dark:bg-[#121c16] border border-brand/10 dark:border-emerald-900/50 rounded-xl text-xs text-text-dark/80 dark:text-gray-200 mb-3">
                        No account needed — place your order directly using your delivery details above.
                      </div>
                    )}

                    <button
                      onClick={handleCheckout}
                      disabled={loading || !isMinLimitSatisfied}
                      className="w-full bg-brand-secondary text-white py-4 rounded-xl font-bold hover:bg-brand-topbar transition-colors shadow-lg flex justify-center items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading
                        ? "Processing..."
                        : paymentMethod === "cod"
                        ? "Place Order (COD)"
                        : paymentMethod === "split"
                        ? `Pay 20% Now (₹${pricing.onlinePayableNow.toFixed(2)})`
                        : "Pay Now"}
                      {!loading && (
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 8.25L21 12m0 0l-3.75 3.75M21 12H3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </div>

            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
