/* eslint-disable @next/next/no-img-element */
"use client";

import { useCart } from "../../context/CartContext";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { trackInitiateCheckout, trackPurchase } from "../../lib/metaPixel";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import GuestOrderConfirmation, {
  GuestCompletedOrderSummary,
} from "../../../components/GuestOrderConfirmation";
import {
  AUTO_DISCOUNT_THRESHOLD,
  calculateCartPricing,
  FREE_DELIVERY_THRESHOLD,
  FREE_PLANT_THRESHOLD,
} from "../../lib/promotions";

const COD_THRESHOLD = 1000;
const MIN_PREPAID_ORDER = 449;
const MIN_COD_ORDER = 349;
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
  const { items, updateQuantity, removeItem, totalPrice, clearCart } = useCart();
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<{ id: string; address: string }[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [addressForm, setAddressForm] = useState<AddressForm>(emptyForm);
  const [paymentMethod, setPaymentMethod] = useState<"prepaid" | "cod">("prepaid");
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
  const [completedGuestOrder, setCompletedGuestOrder] =
    useState<GuestCompletedOrderSummary | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const isSubmittingOrderRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const nonCodItems = items.filter((item) => item.sellWithCod === false);
  const hasNonCodItems = nonCodItems.length > 0;
  const isUnderCodThreshold = totalPrice < COD_THRESHOLD;
  const isCODEligible = isUnderCodThreshold && !hasNonCodItems;
  const isNewAddress = selectedAddressId === "new" || savedAddresses.length === 0;
  const rawTotalShipping = items.reduce((sum, item) => sum + (item.shippingCharge ?? 0) * item.quantity, 0);

  const pricing = calculateCartPricing({
    merchandiseSubtotal: totalPrice,
    rawShipping: rawTotalShipping,
    paymentMethod,
    couponCode: appliedCoupon,
  });

  const discount = pricing.totalDiscount;
  const totalShipping = pricing.netShipping;
  const finalTotal = pricing.finalTotal;
  const minPurchaseLimit = paymentMethod === "cod" ? MIN_COD_ORDER : MIN_PREPAID_ORDER;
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
      paymentMethod,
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
        if (parsed.paymentMethod === "cod" || parsed.paymentMethod === "prepaid") {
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

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    document.body.appendChild(script);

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
    if (!isCODEligible) setPaymentMethod("prepaid");
  }, [isCODEligible]);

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

  const clearGuestCheckoutDraft = () => {
    try {
      localStorage.removeItem(CHECKOUT_DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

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

        trackPurchase({
          orderId: data.orderDbId,
          items: checkoutItemsSnapshot,
          totalValue: typeof data.totalAmount === "number" ? data.totalAmount : checkoutTotalSnapshot,
        });
        idempotencyKeyRef.current = null;
        clearCart();

        if (!session?.user?.id) {
          clearGuestCheckoutDraft();
          setCompletedGuestOrder({
            orderId: data.orderDbId,
            paymentMethod: "cod",
            totalAmount: typeof data.totalAmount === "number" ? data.totalAmount : checkoutTotalSnapshot,
            shippingAddress,
            customerName: addressForm.fullName.trim() || "Valued Customer",
            phone: activePhone,
            canActivateAccount: Boolean(data.canActivateAccount),
            activationToken: data.activationToken,
          });
        } else {
          alert(
            "Order placed! You will pay ₹" +
              finalTotal.toFixed(2) +
              " on delivery (includes shipping and ₹49 COD fee)."
          );
          router.push("/orders");
        }
        return;
      }

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          shippingAddress,
          paymentMethod: "prepaid",
          couponCode: appliedCoupon || undefined,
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

      if (orderData.isMock) {
        const verifyRes = await fetch("/api/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_payment_id: "pay_mock_" + Math.random().toString(36).substring(2, 9),
            razorpay_order_id: orderData.id,
            razorpay_signature: "mock_signature",
            guestToken: guestTokenToUse,
            isMock: true,
          }),
        });
        const verifyData = await verifyRes.json();
        if (verifyRes.ok) {
          trackPurchase({
            orderId: verifyData.orderId || orderData.id,
            items: checkoutItemsSnapshot,
            totalValue: checkoutTotalSnapshot,
          });
          idempotencyKeyRef.current = null;
          clearCart();

          if (!session?.user?.id) {
            clearGuestCheckoutDraft();
            setCompletedGuestOrder({
              orderId: verifyData.orderId,
              paymentMethod: "prepaid",
              totalAmount:
                typeof verifyData.totalAmount === "number"
                  ? verifyData.totalAmount
                  : checkoutTotalSnapshot,
              shippingAddress,
              customerName: addressForm.fullName.trim() || "Valued Customer",
              phone: activePhone,
              canActivateAccount: Boolean(verifyData.canActivateAccount),
              activationToken: verifyData.activationToken,
            });
          } else {
            alert("Order placed successfully!");
            router.push("/orders");
          }
        } else {
          setCheckoutNotice(verifyData.message || "Failed to verify order payment.");
        }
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

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "GoGreen Nursery",
        description: "Plant Purchase",
        order_id: orderData.id,
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          const verifyRes = await fetch("/api/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...response,
              guestToken: guestTokenToUse,
            }),
          });
          const verifyData = await verifyRes.json();
          if (verifyRes.ok) {
            trackPurchase({
              orderId: verifyData.orderId || orderData.id,
              items: checkoutItemsSnapshot,
              totalValue: checkoutTotalSnapshot,
            });
            idempotencyKeyRef.current = null;
            clearCart();

            if (!session?.user?.id) {
              clearGuestCheckoutDraft();
              setCompletedGuestOrder({
                orderId: verifyData.orderId,
                paymentMethod: "prepaid",
                totalAmount:
                  typeof verifyData.totalAmount === "number"
                    ? verifyData.totalAmount
                    : checkoutTotalSnapshot,
                shippingAddress,
                customerName: addressForm.fullName.trim() || "Valued Customer",
                phone: activePhone,
                canActivateAccount: Boolean(verifyData.canActivateAccount),
                activationToken: verifyData.activationToken,
              });
            } else {
              alert("Payment successful! Order placed.");
              router.push("/orders");
            }
          } else {
            setCheckoutNotice(verifyData.message || "Payment verification failed.");
          }
        },
        modal: {
          ondismiss: () => {
            idempotencyKeyRef.current = null;
            reportPaymentAttemptStatus("CANCELLED", "Customer closed payment window");
            setCheckoutNotice("Payment was cancelled. No order has been placed.");
          },
        },
        prefill: {
          name: session?.user?.name || addressForm.fullName || "Customer",
          email: session?.user?.email || "",
          contact: activePhone || "",
        },
        theme: { color: "#2e7d32" },
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rzp1 = new (window as { Razorpay?: any }).Razorpay(options);
      rzp1.on("payment.failed", (r: { error: { description: string } }) => {
        idempotencyKeyRef.current = null;
        reportPaymentAttemptStatus("FAILED", r.error.description);
        setCheckoutNotice("Payment failed: " + r.error.description + ". No order has been placed.");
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
      <Navbar />
      <main className="flex-1 pt-24 pb-16 bg-transparent min-h-screen">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl font-heading font-bold text-brand-secondary italic mb-8">
            {completedGuestOrder ? "Order Confirmation" : "Your Cart"}
          </h1>

          {completedGuestOrder ? (
            <GuestOrderConfirmation order={completedGuestOrder} />
          ) : items.length === 0 ? (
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
                  <div className="flex items-center gap-3 bg-emerald-50 p-3 sm:p-5 rounded-2xl shadow-sm border-2 border-emerald-200">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white rounded-xl overflow-hidden shrink-0 border border-emerald-200">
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
                      <h3 className="text-sm font-bold text-emerald-900 truncate">
                        {freePlantProduct.name}
                      </h3>
                      <p className="text-[11px] text-emerald-700 font-semibold">
                        Promotional free plant (1 per qualifying order)
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-black text-emerald-700">₹0.00</span>
                      <p className="text-[10px] text-emerald-700/70 font-semibold">Qty: 1</p>
                    </div>
                  </div>
                )}

                {pricing.freePlantEligible && !showAwardedFreePlant && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                    🎁 Your order qualifies for the free plant offer (≥ ₹{FREE_PLANT_THRESHOLD}), but the promotional gift plant is currently{" "}
                    {freePlantInfo.configured ? "out of stock" : "being assigned by our nursery team"}. No extra charge has been added.
                  </div>
                )}
              </div>

              {/* ── Order Summary Panel ── */}
              <div className="lg:col-span-1">
                <div className="bg-white p-6 rounded-3xl shadow-xl border border-brand/5 sticky top-28 space-y-6">
                  <h3 className="text-xl font-bold text-brand-secondary">Order Summary</h3>

                  {/* Price breakdown */}
                  <div className="space-y-2 text-sm text-text-dark/80">
                    <div className="flex justify-between"><span>Subtotal</span><span className="font-semibold text-text-dark">₹{totalPrice.toFixed(2)}</span></div>
                    <div className="flex justify-between"><span>Shipping</span><span className="font-semibold text-green-600">Free</span></div>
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
                        {field("city", "City", "Kolkata", true, "text", true)}
                        {field("state", "State", "West Bengal", true, "text", true)}
                        {field("pincode", "Pincode", "700066", true, "text", true)}
                      </div>
                    )}
                  </div>

                  {/* ── Payment Method ── */}
                  <div className="border-t border-brand/10 pt-5">
                    <p className="text-sm font-bold text-text-dark mb-3">Payment Method</p>
                    {isCODEligible ? (
                      <div className="space-y-2">
                        <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-sm ${paymentMethod === "prepaid" ? "border-brand-secondary bg-brand-hero/20" : "border-text-dark/10 hover:bg-brand-hero/10"}`}>
                          <input type="radio" name="payment" checked={paymentMethod === "prepaid"} onChange={() => setPaymentMethod("prepaid")} className="w-4 h-4" />
                          <div>
                            <p className="font-bold text-text-dark">Pay Online</p>
                            <p className="text-xs text-text-dark/50">UPI, Cards, Net Banking (Min. order ₹{MIN_PREPAID_ORDER})</p>
                          </div>
                        </label>
                        <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-sm ${paymentMethod === "cod" ? "border-brand-secondary bg-brand-hero/20" : "border-text-dark/10 hover:bg-brand-hero/10"}`}>
                          <input type="radio" name="payment" checked={paymentMethod === "cod"} onChange={() => setPaymentMethod("cod")} className="w-4 h-4" />
                          <div>
                            <p className="font-bold text-text-dark">Cash on Delivery</p>
                            <p className="text-xs text-text-dark/50">Pay ₹{finalTotal.toFixed(2)} at your door (includes shipping and ₹49.00 fee • Min. order ₹{MIN_COD_ORDER})</p>
                          </div>
                        </label>
                        <p className="text-xs text-amber-600 bg-amber-50 px-3 py-2 rounded-lg">💡 Min. order ₹{MIN_COD_ORDER} for COD (under ₹{COD_THRESHOLD}) | ₹{MIN_PREPAID_ORDER} for Prepaid</p>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl border border-brand-secondary bg-brand-hero/20 text-sm">
                        <p className="font-bold text-text-dark">Pay Online (Prepaid Only)</p>
                        <p className="text-xs text-text-dark/50 mt-0.5">UPI, Cards, Net Banking via Razorpay (Min. order ₹{MIN_PREPAID_ORDER})</p>
                        {hasNonCodItems ? (
                          <p className="text-xs text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200 mt-2 font-medium">
                            ⚠️ Cash on Delivery is disabled because {nonCodItems.map((i) => `"${i.name}"`).join(", ")} {nonCodItems.length > 1 ? "are" : "is"} marked as Prepaid Only.
                          </p>
                        ) : (
                          <p className="text-xs text-text-dark/50 mt-1">
                            💡 COD is available only for orders under ₹{COD_THRESHOLD}.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ── Promo Code Card ── */}
                  <div className="bg-brand-hero/40 p-4 rounded-2xl border border-brand/5 space-y-2 mb-4">
                    <label className="block text-xs font-bold text-brand-secondary uppercase tracking-wider">
                      Promo / Coupon Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="e.g. GOGREEN10"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value)}
                        disabled={!!appliedCoupon}
                        className="flex-1 px-3 py-2 rounded-xl border border-text-dark/15 focus:outline-none focus:ring-2 focus:ring-brand-secondary text-sm bg-white uppercase disabled:bg-gray-100 disabled:cursor-not-allowed"
                      />
                      {appliedCoupon ? (
                        <button
                          onClick={handleRemoveCoupon}
                          className="px-4 py-2 bg-red-100 text-red-700 hover:bg-red-200 text-xs font-bold rounded-xl transition-colors"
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
                      <p className="text-[11px] text-red-600 font-semibold">{couponError}</p>
                    )}
                    {appliedCoupon && pricing.couponSupersededMessage && (
                      <p className="text-[11px] text-amber-700 font-semibold">
                        ℹ️ {pricing.couponSupersededMessage}
                      </p>
                    )}
                    {appliedCoupon && !pricing.couponSupersededMessage && pricing.appliedCouponCode && (
                      <p className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                        <span>🎉</span> Coupon {pricing.appliedCouponCode} applied successfully!
                      </p>
                    )}
                  </div>

                  {/* ── Total + CTA ── */}
                  <div className="border-t border-brand/10 pt-5 space-y-2">
                    {/* Offer progress hints */}
                    {(!pricing.freeDeliveryEligible ||
                      !pricing.freePlantEligible ||
                      !pricing.autoDiscountEligible) && (
                      <div className="p-3 rounded-xl bg-brand-hero/50 border border-brand/10 text-[11px] text-text-dark/75 space-y-1 mb-2">
                        {!pricing.freeDeliveryEligible && (
                          <p>
                            🚚 Add <strong>₹{(FREE_DELIVERY_THRESHOLD - totalPrice).toFixed(2)}</strong> more for <strong>Free Delivery</strong>
                          </p>
                        )}
                        {!pricing.freePlantEligible && (
                          <p>
                            🪴 Add <strong>₹{(FREE_PLANT_THRESHOLD - totalPrice).toFixed(2)}</strong> more for <strong>One Free Plant</strong>
                          </p>
                        )}
                        {!pricing.autoDiscountEligible && (
                          <p>
                            🌿 Add <strong>₹{(AUTO_DISCOUNT_THRESHOLD - totalPrice).toFixed(2)}</strong> more for <strong>15% OFF automatically</strong>
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex justify-between items-center text-sm text-text-dark/70">
                      <span>Subtotal</span>
                      <span>₹{pricing.subtotalAmount.toFixed(2)}</span>
                    </div>
                    {pricing.promoDiscount > 0 && (
                      <div className="flex justify-between items-center text-sm text-emerald-700 font-semibold bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100/50">
                        <span>Auto Promo (15% OFF ≥ ₹{AUTO_DISCOUNT_THRESHOLD})</span>
                        <span>- ₹{pricing.promoDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {pricing.couponDiscount > 0 && pricing.appliedCouponCode && (
                      <div className="flex justify-between items-center text-sm text-emerald-700 font-semibold bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100/50">
                        <span>Coupon Discount ({pricing.appliedCouponCode})</span>
                        <span>- ₹{pricing.couponDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center text-sm text-text-dark/70">
                      <span>Shipping Charges</span>
                      <span>
                        {pricing.freeDeliveryEligible && pricing.shippingAmount > 0 ? (
                          <span className="flex items-center gap-1.5">
                            <span className="line-through text-text-dark/40">₹{pricing.shippingAmount.toFixed(2)}</span>
                            <span className="font-bold text-emerald-700">Free</span>
                          </span>
                        ) : totalShipping > 0 ? (
                          `₹${totalShipping.toFixed(2)}`
                        ) : (
                          "Free"
                        )}
                      </span>
                    </div>
                    {pricing.shippingDiscount > 0 && (
                      <div className="flex justify-between items-center text-xs text-emerald-700 font-semibold bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-100/50">
                        <span>Shipping Discount (Free ≥ ₹{FREE_DELIVERY_THRESHOLD})</span>
                        <span>- ₹{pricing.shippingDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    {showAwardedFreePlant && freePlantProduct && (
                      <div className="flex justify-between items-center text-xs text-emerald-700 font-bold bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-100/50">
                        <span className="truncate pr-2">Free Plant: {freePlantProduct.name}</span>
                        <span className="shrink-0">FREE</span>
                      </div>
                    )}
                    {paymentMethod === "cod" && (
                      <div className="flex justify-between items-center text-xs text-amber-700 font-bold bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-100/50">
                        <span>Cash on Delivery Fee</span>
                        <span>+ ₹49.00</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center mb-5 pt-2 border-t border-brand/5">
                      <span className="text-lg font-bold text-text-dark">Total Amount</span>
                      <span className="text-2xl font-bold text-brand-secondary">₹{finalTotal.toFixed(2)}</span>
                    </div>

                    {!isMinLimitSatisfied && (
                      <div className="p-3 bg-red-50 border border-red-100 rounded-xl text-xs text-red-600 font-medium space-y-1 mb-3">
                        <p className="flex items-center gap-1.5 font-bold">
                          <span>⚠️</span> Minimum {paymentMethod === "cod" ? "COD" : "prepaid"} order amount is ₹{minPurchaseLimit}
                        </p>
                        <p>
                          Please add items worth ₹{(minPurchaseLimit - totalPrice).toFixed(2)} more to place your {paymentMethod === "cod" ? "COD" : "prepaid"} order
                          {paymentMethod === "prepaid" && isCODEligible && totalPrice >= MIN_COD_ORDER
                            ? ` (or switch to Cash on Delivery, min. ₹${MIN_COD_ORDER}).`
                            : "."}
                        </p>
                      </div>
                    )}

                    {checkoutNotice && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold mb-3">
                        {checkoutNotice}
                      </div>
                    )}

                    {!session && (
                      <div className="p-3 bg-brand-hero/50 border border-brand/10 rounded-xl text-xs text-text-dark/75 mb-3">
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
