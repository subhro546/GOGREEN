/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import {
  FaBoxOpen,
  FaCheck,
  FaCheckCircle,
  FaCopy,
  FaExclamationTriangle,
  FaExternalLinkAlt,
  FaEye,
  FaEyeSlash,
  FaFileInvoice,
  FaGift,
  FaHome,
  FaLeaf,
  FaLock,
  FaMapMarkerAlt,
  FaRedoAlt,
  FaSeedling,
  FaShoppingBag,
  FaSpinner,
  FaTag,
  FaTruck,
  FaUserPlus,
} from "react-icons/fa";
import { useCart } from "../src/context/CartContext";
import { trackPurchase } from "../src/lib/metaPixel";
import {
  AUTO_DISCOUNT_THRESHOLD,
  FREE_DELIVERY_THRESHOLD,
  FREE_PLANT_THRESHOLD,
} from "../src/lib/promotions";
import { buildPrintInvoicesDocument, InvoiceOrderData } from "../src/lib/invoiceGenerator";
import { getCourierTrackingUrl } from "../src/lib/orderWorkflow";
import {
  clearPendingVerifyFromContext,
  clearSavedCheckoutDraft,
  hasPurchasePixelFired,
  loadOrderConfirmationContext,
  markPurchasePixelFired,
  saveOrderConfirmationContext,
} from "../src/lib/orderConfirmationSession";

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 24000;
const COD_MIN_TRANSITION_MS = 1350;
const PREPAID_MIN_TRANSITION_MS = 1200;

export interface ConfirmedOrderItem {
  id: string;
  productId: string;
  name: string;
  category: string;
  image: string | null;
  quantity: number;
  price: number;
  isFreeGift: boolean;
}

export interface ConfirmedOrderPayload {
  id: string;
  displayId: string;
  status: string;
  paymentMethod: "COD" | "PREPAID" | "SPLIT";
  paymentStatus: string;
  totalAmount: number;
  advancePaidAmount?: number;
  codBalanceAmount?: number;
  subtotalAmount: number;
  discount: number;
  promoDiscount: number;
  couponDiscount: number;
  couponCode: string | null;
  shippingAmount: number;
  shippingDiscount: number;
  codFee: number;
  freePlantProductId: string | null;
  freePlantName: string | null;
  shippingAddress: string;
  customerName: string;
  phone: string | null;
  email: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  shippingProvider: string | null;
  awbNumber: string | null;
  shippedAt: string | null;
  createdAt: string;
  items: ConfirmedOrderItem[];
}

type ConfirmationPhase =
  | "verifying"
  | "confirmed"
  | "failed"
  | "timeout"
  | "unauthorized"
  | "not_found";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function forceInstantScrollToTop() {
  if (typeof window === "undefined") return;
  const html = document.documentElement;
  const prevBehavior = html.style.scrollBehavior;
  html.style.scrollBehavior = "auto";
  window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  html.scrollTop = 0;
  document.body.scrollTop = 0;
  requestAnimationFrame(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    html.style.scrollBehavior = prevBehavior;
  });
}

function getActiveStepIndex(status: string): number {
  const s = (status || "").toUpperCase();
  if (s === "DELIVERED") return 3;
  if (s === "SHIPPED") return 2;
  if (s === "APPROVED") return 1;
  // Freshly placed COD (PENDING) or Prepaid (PAID) order starts at Step 1 active (index 0)
  return 0;
}

export default function OrderConfirmationClient({
  initialOrderId,
}: {
  initialOrderId?: string;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { data: session } = useSession();
  const { clearCart } = useCart();

  const queryOrderId = (searchParams.get("orderId") || "").trim();
  const attemptId = (searchParams.get("attemptId") || "").trim();
  const refParam = (searchParams.get("ref") || "").trim();
  const modeParam = (searchParams.get("mode") || "").trim().toLowerCase();
  const paymentParam = (searchParams.get("payment") || "").trim().toLowerCase();

  const targetOrderId = (initialOrderId || queryOrderId).trim();
  const effectiveRef = refParam || targetOrderId || attemptId;
  const isPrepaidPollingFlow =
    modeParam === "prepaid" ||
    Boolean(attemptId) ||
    (Boolean(refParam) && !refParam.toUpperCase().startsWith("GGN"));

  const [phase, setPhase] = useState<ConfirmationPhase>(
    paymentParam === "failed" ? "failed" : "verifying"
  );
  const [order, setOrder] = useState<ConfirmedOrderPayload | null>(null);
  const [referenceId, setReferenceId] = useState<string>(
    refParam || targetOrderId || attemptId || ""
  );
  const [failureReason, setFailureReason] = useState<string>(
    "Your payment could not be completed. No order was placed."
  );
  const [canActivateAccount, setCanActivateAccount] = useState(false);
  const [activationToken, setActivationToken] = useState<string | undefined>(undefined);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pollRunId, setPollRunId] = useState(0);

  // Guest post-purchase account activation state
  const [showActivateForm, setShowActivateForm] = useState(false);
  const [activateEmail, setActivateEmail] = useState("");
  const [activatePassword, setActivatePassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [activating, setActivating] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [accountCreated, setAccountCreated] = useState(false);

  const activateSectionRef = useRef<HTMLDivElement | null>(null);
  const verifyDispatchedRef = useRef(false);
  const confirmedLockedRef = useRef(false);

  // Force immediate scroll reset on mount and whenever phase changes
  useIsomorphicLayoutEffect(() => {
    forceInstantScrollToTop();
  }, [phase]);

  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      const prev = window.history.scrollRestoration;
      window.history.scrollRestoration = "manual";
      forceInstantScrollToTop();
      return () => {
        window.history.scrollRestoration = prev;
      };
    }
    forceInstantScrollToTop();
  }, []);

  const handleCopy = (value: string, key: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    });
  };

  const finalizeConfirmedOrder = useCallback(
    (
      confirmedOrder: ConfirmedOrderPayload,
      opts: {
        canActivate?: boolean;
        actToken?: string;
        viewToken?: string;
        guestToken?: string;
      }
    ) => {
      confirmedLockedRef.current = true;
      setOrder(confirmedOrder);
      setCanActivateAccount(Boolean(opts.canActivate));
      setActivationToken(opts.actToken);
      if (confirmedOrder.email) {
        setActivateEmail((prev) => prev || confirmedOrder.email || "");
      }

      // Clear cart & checkout draft ONLY once an order is confirmed
      clearCart();
      clearSavedCheckoutDraft();

      // Persist view context under confirmed orderId so page refreshes continue working for guests
      saveOrderConfirmationContext({
        orderId: confirmedOrder.id,
        attemptId: attemptId || undefined,
        razorpayOrderId: confirmedOrder.razorpayOrderId || refParam || undefined,
        paymentMethod:
          confirmedOrder.paymentMethod === "COD"
            ? "cod"
            : confirmedOrder.paymentMethod === "SPLIT"
            ? "split"
            : "prepaid",
        viewToken: opts.viewToken,
        guestToken: opts.guestToken,
        activationToken: opts.actToken,
        canActivateAccount: opts.canActivate,
        createdAt: Date.now(),
      });

      // Fire Meta Pixel Purchase event once per confirmed orderId
      if (!hasPurchasePixelFired(confirmedOrder.id)) {
        markPurchasePixelFired(confirmedOrder.id);
        trackPurchase({
          orderId: confirmedOrder.id,
          items: confirmedOrder.items
            .filter((i) => !i.isFreeGift)
            .map((i) => ({ id: i.productId, price: i.price, quantity: i.quantity })),
          totalValue: confirmedOrder.totalAmount,
        });
      }

      // Upgrade query-param URL cleanly to /order-confirmation/[orderId] without scroll jump
      if (typeof window !== "undefined") {
        const cleanPath = `/order-confirmation/${encodeURIComponent(confirmedOrder.id)}`;
        if (window.location.pathname !== cleanPath) {
          window.history.replaceState(null, "", cleanPath);
        }
      }

      setPhase("confirmed");
    },
    [attemptId, clearCart, refParam]
  );

  const finalizeRef = useRef(finalizeConfirmedOrder);
  finalizeRef.current = finalizeConfirmedOrder;

  useEffect(() => {
    // Once an order is confirmed, never re-enter verifying state (e.g. after URL cleanup or context updates)
    if (confirmedLockedRef.current) return;

    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    const mountTime = Date.now();

    const storedCtx = loadOrderConfirmationContext(targetOrderId, attemptId, refParam);
    if (storedCtx?.failureReason) {
      setFailureReason(storedCtx.failureReason);
    }

    if (!effectiveRef) {
      setPhase("not_found");
      return;
    }

    // If user landed with explicit payment=failed from Razorpay failure callback, fetch attempt details once
    const headers: Record<string, string> = {};
    if (storedCtx?.viewToken) headers["x-order-view-token"] = storedCtx.viewToken;
    if (storedCtx?.guestToken) headers["x-guest-token"] = storedCtx.guestToken;
    if (storedCtx?.activationToken) headers["x-activation-token"] = storedCtx.activationToken;

    // Background /api/verify dispatch if signed Razorpay callback payload is queued in sessionStorage.
    // Works idempotently alongside the Razorpay webhook + 2s status poller.
    if (storedCtx?.pendingVerify && !verifyDispatchedRef.current && paymentParam !== "failed") {
      verifyDispatchedRef.current = true;
      const verifyPayload = storedCtx.pendingVerify;
      fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(verifyPayload),
      })
        .then(async (res) => {
          clearPendingVerifyFromContext(targetOrderId, attemptId, refParam);
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            if (!cancelled && res.status === 400 && errJson?.message) {
              // Keep polling briefly in case webhook succeeds; store message if it ultimately fails
              setFailureReason(errJson.message);
            }
          }
        })
        .catch(() => {
          // Network hiccup — 2s status poller continues checking Neon PostgreSQL for webhook confirmation
        });
    }

    const buildStatusUrl = () => {
      const params = new URLSearchParams();
      if (effectiveRef) params.set("ref", effectiveRef);
      if (targetOrderId) params.set("orderId", targetOrderId);
      if (attemptId) params.set("attemptId", attemptId);
      return `/api/orders/status?${params.toString()}`;
    };

    const minTransitionMs = isPrepaidPollingFlow
      ? PREPAID_MIN_TRANSITION_MS
      : COD_MIN_TRANSITION_MS;

    const transitionAfterMinDelay = (fn: () => void) => {
      const elapsed = Date.now() - mountTime;
      const remaining = paymentParam === "failed" ? 0 : Math.max(0, minTransitionMs - elapsed);
      if (remaining === 0) {
        if (!cancelled) fn();
      } else {
        pollTimer = setTimeout(() => {
          if (!cancelled) fn();
        }, remaining);
      }
    };

    const checkStatus = async () => {
      try {
        const res = await fetch(buildStatusUrl(), {
          method: "GET",
          headers,
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (data?.referenceId) {
          setReferenceId(data.referenceId);
        }

        if (res.status === 401 || res.status === 403 || data?.state === "UNAUTHORIZED") {
          transitionAfterMinDelay(() => setPhase("unauthorized"));
          return;
        }

        if (res.status === 404 || data?.state === "NOT_FOUND") {
          if (paymentParam === "failed") {
            setPhase("failed");
            return;
          }
          transitionAfterMinDelay(() => setPhase("not_found"));
          return;
        }

        if (data?.state === "CONFIRMED" && data?.order) {
          transitionAfterMinDelay(() => {
            finalizeRef.current(data.order as ConfirmedOrderPayload, {
              canActivate: Boolean(data.canActivateAccount ?? storedCtx?.canActivateAccount),
              actToken: data.activationToken || storedCtx?.activationToken,
              viewToken: storedCtx?.viewToken,
              guestToken: storedCtx?.guestToken,
            });
          });
          return;
        }

        if (data?.state === "FAILED" || paymentParam === "failed") {
          if (data?.failureReason) {
            setFailureReason(data.failureReason);
          }
          setPhase("failed");
          return;
        }

        // State is PENDING (waiting for Razorpay webhook / verification)
        const elapsed = Date.now() - mountTime;
        if (elapsed >= POLL_TIMEOUT_MS) {
          setPhase("timeout");
          return;
        }

        pollTimer = setTimeout(checkStatus, POLL_INTERVAL_MS);
      } catch {
        if (cancelled) return;
        const elapsed = Date.now() - mountTime;
        if (elapsed >= POLL_TIMEOUT_MS) {
          setPhase("timeout");
          return;
        }
        pollTimer = setTimeout(checkStatus, POLL_INTERVAL_MS);
      }
    };

    if (paymentParam !== "failed") {
      setPhase("verifying");
    }
    checkStatus();

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [
    attemptId,
    effectiveRef,
    isPrepaidPollingFlow,
    paymentParam,
    pollRunId,
    refParam,
    targetOrderId,
  ]);

  const handleViewReceipt = () => {
    if (!order || typeof window === "undefined") return;
    const invoicePayload: InvoiceOrderData = {
      id: order.id,
      totalAmount: order.totalAmount,
      discount: order.discount,
      subtotalAmount: order.subtotalAmount,
      promoDiscount: order.promoDiscount,
      couponDiscount: order.couponDiscount,
      couponCode: order.couponCode,
      shippingAmount: order.shippingAmount,
      shippingDiscount: order.shippingDiscount,
      codFee: order.codFee,
      advancePaidAmount: order.advancePaidAmount,
      codBalanceAmount: order.codBalanceAmount,
      freePlantName: order.freePlantName,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      status: order.status,
      shippingAddress: order.shippingAddress,
      razorpayOrderId: order.razorpayOrderId,
      shippingProvider: order.shippingProvider,
      awbNumber: order.awbNumber,
      createdAt: order.createdAt,
      user: {
        name: order.customerName,
        email: order.email,
      },
      items: order.items.map((item) => ({
        id: item.id,
        price: item.price,
        quantity: item.quantity,
        isFreeGift: item.isFreeGift,
        product: { name: item.name },
      })),
    };

    const { html } = buildPrintInvoicesDocument([invoicePayload], window.location.origin);
    const receiptWin = window.open("", "_blank");
    if (receiptWin) {
      receiptWin.document.open();
      receiptWin.document.write(html);
      receiptWin.document.close();
      receiptWin.focus();
    }
  };

  const handleTrackOrderClick = () => {
    if (session?.user?.id || accountCreated) {
      router.push("/orders", { scroll: true });
      return;
    }
    if (canActivateAccount && activationToken) {
      setShowActivateForm(true);
      setTimeout(() => {
        activateSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return;
    }
    router.push("/login?callbackUrl=/orders", { scroll: true });
  };

  const handleActivateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !activationToken) return;
    setActivateError(null);

    if (!activateEmail.trim()) {
      setActivateError("Please enter your email address.");
      return;
    }
    if (activatePassword.length < 8) {
      setActivateError("Password must be at least 8 characters long.");
      return;
    }

    setActivating(true);
    try {
      const res = await fetch("/api/guest/activate-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activationToken,
          email: activateEmail.trim(),
          password: activatePassword,
          name: order.customerName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActivateError(data.message || "Could not create account.");
        return;
      }

      const loginRes = await signIn("credentials", {
        redirect: false,
        email: data.email || activateEmail.trim(),
        password: activatePassword,
      });

      setAccountCreated(true);
      if (!loginRes?.error) {
        router.refresh();
      }
    } catch {
      setActivateError("Network error while creating account. Please try again.");
    } finally {
      setActivating(false);
    }
  };

  const activeStep = order ? getActiveStepIndex(order.status) : 0;
  const steps = [
    { label: "Order Placed", sub: "Confirmed", Icon: FaCheck },
    { label: "Packing Your Plants", sub: "Nursery care", Icon: FaBoxOpen },
    { label: "Out for Delivery", sub: "On the way", Icon: FaTruck },
    { label: "Delivered", sub: "At your door", Icon: FaHome },
  ];

  const totalSavings = order
    ? order.promoDiscount + order.couponDiscount + order.shippingDiscount
    : 0;
  const freeDeliveryUnlocked = order ? order.shippingDiscount > 0 : false;
  const hasFreeGiftItem = order
    ? Boolean(order.freePlantName) || order.items.some((i) => i.isFreeGift)
    : false;
  const trackingUrl = order
    ? getCourierTrackingUrl(order.shippingProvider, order.awbNumber)
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      {/* Signature Top Accent Strip + Minimal Distraction-Free Header */}
      <header className="sticky top-0 z-40 bg-white/85 dark:bg-[#0b130e]/90 backdrop-blur-md border-b border-brand/10 shadow-sm">
        <div
          className="h-1 w-full"
          style={{
            background:
              "linear-gradient(90deg, #2e7d32, #66bb6a, #f9a825, #f97316, #f43f5e)",
          }}
        />
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            scroll={true}
            className="text-lg sm:text-xl font-heading font-bold text-brand-dark dark:text-brand-light flex items-center gap-2"
          >
            <img
              src="/logo.png"
              alt="GoGreen Nursery Logo"
              className="h-8 w-8 sm:h-9 sm:w-9 object-contain"
            />
            <span>GoGreen Nursery</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            <FaLock className="w-2.5 h-2.5" />
            <span>Order Status</span>
          </span>
        </div>
      </header>

      {/* Centered Viewport Body */}
      <main className="flex-1 flex items-center justify-center min-h-[85vh] px-4 py-8 sm:py-10">
        {/* ── STATE 1: LIVE VERIFICATION / LOADING ── */}
        {phase === "verifying" && (
          <div className="w-full max-w-md bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-brand/10 p-8 sm:p-10 text-center space-y-6 animate-fade-in">
            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-emerald-400/20 animate-ping" />
              <span className="absolute inset-2 rounded-full border-[3px] border-emerald-200 dark:border-emerald-900 border-t-emerald-600 dark:border-t-emerald-400 animate-spin" />
              <div className="relative w-14 h-14 rounded-full bg-gradient-to-br from-emerald-500 to-brand-secondary text-white flex items-center justify-center shadow-lg">
                <FaSeedling className="w-7 h-7 animate-pulse" />
              </div>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-heading font-bold text-brand-secondary dark:text-emerald-300">
                Confirming your order...
              </h1>
              <p className="text-sm text-text-dark/70 dark:text-gray-300 leading-relaxed">
                {isPrepaidPollingFlow
                  ? "Verifying payment & reserving your plants—please don't close this page."
                  : "Reserving your fresh plants & locking in your delivery details..."}
              </p>
            </div>

            <div className="bg-brand-hero/50 dark:bg-emerald-950/40 rounded-2xl p-3.5 border border-brand/10 space-y-2 text-xs text-left">
              <div className="flex items-center gap-2.5 text-emerald-800 dark:text-emerald-300 font-semibold">
                <FaCheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Order request received securely</span>
              </div>
              <div className="flex items-center gap-2.5 text-text-dark/75 dark:text-gray-300 font-medium">
                <FaSpinner className="w-3.5 h-3.5 text-brand-secondary animate-spin shrink-0" />
                <span>
                  {isPrepaidPollingFlow
                    ? "Syncing live payment confirmation..."
                    : "Preparing your order summary..."}
                </span>
              </div>
            </div>

            {referenceId && (
              <p className="text-[11px] font-mono text-text-dark/45 dark:text-gray-400">
                Ref: {referenceId}
              </p>
            )}
          </div>
        )}

        {/* ── STATE 2: CELEBRATORY CONFIRMATION (SWIGGY / ZOMATO STYLE) ── */}
        {phase === "confirmed" && order && (
          <div className="w-full max-w-2xl space-y-5 animate-order-pop">
            {/* Hero Success Card */}
            <div className="bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-brand/10 overflow-hidden">
              {/* Celebratory Banner */}
              <div className="relative bg-gradient-to-br from-[#1b5e20] via-[#2e7d32] to-[#15803d] text-white px-5 sm:px-8 pt-8 pb-7 text-center overflow-hidden">
                {/* Subtle decorative radial glow & leaf accents */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-emerald-300/20 blur-2xl"
                />
                <FaLeaf
                  aria-hidden="true"
                  className="pointer-events-none absolute top-5 left-6 w-5 h-5 text-emerald-200/30 -rotate-12"
                />
                <FaLeaf
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-5 right-7 w-6 h-6 text-emerald-200/25 rotate-45"
                />

                {/* Animated Checkmark */}
                <div className="relative w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-4 flex items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-white/20 animate-ping-once" />
                  <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white text-[#1b5e20] flex items-center justify-center shadow-lg animate-check-bounce">
                    <FaCheck className="w-7 h-7 sm:w-9 sm:h-9" />
                  </div>
                </div>

                <h1 className="text-2xl sm:text-3xl font-heading font-bold tracking-wide">
                  Order Confirmed!
                </h1>
                <p className="text-xs sm:text-sm text-emerald-100 mt-1.5 max-w-md mx-auto">
                  Thank you, <span className="font-semibold text-white">{order.customerName}</span>!
                  Our nursery team is hand-picking healthy plants for your order.
                </p>

                {/* Order ID + Payment Badge Pills */}
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(order.displayId, "orderId")}
                    title="Copy Order ID"
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/25 text-xs sm:text-sm font-mono font-bold text-white transition-colors"
                  >
                    <span>Order #{order.displayId}</span>
                    {copiedKey === "orderId" ? (
                      <FaCheck className="w-3 h-3 text-emerald-200" />
                    ) : (
                      <FaCopy className="w-3 h-3 opacity-80" />
                    )}
                  </button>

                  {order.paymentMethod === "COD" ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400/95 text-amber-950 text-xs font-extrabold shadow-sm">
                      <span>Cash on Delivery</span>
                    </span>
                  ) : order.paymentMethod === "SPLIT" ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-purple-200 text-purple-950 text-xs font-extrabold shadow-sm">
                      <FaCheckCircle className="w-3.5 h-3.5 text-purple-800" />
                      <span>Split Payment · 20% Paid</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-200 text-emerald-950 text-xs font-extrabold shadow-sm">
                      <FaCheckCircle className="w-3.5 h-3.5 text-emerald-800" />
                      <span>Paid via Razorpay</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Card Content */}
              <div className="p-5 sm:p-7 space-y-6">
                {/* ── Mini Order Progress Stepper ── */}
                <div className="bg-brand-hero/45 dark:bg-emerald-950/30 rounded-2xl p-4 sm:p-5 border border-brand/10">
                  <div className="flex items-center justify-between mb-4">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-brand-secondary dark:text-emerald-300 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                      <span>Live Order Progress</span>
                    </p>
                    <span className="text-[11px] font-semibold text-text-dark/55 dark:text-gray-400">
                      Step {activeStep + 1} of 4
                    </span>
                  </div>

                  {/* Responsive Stepper: Horizontal on sm+, Clean Vertical/Grid on narrow screens */}
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-2 relative">
                    {steps.map((step, idx) => {
                      const isDone = idx < activeStep;
                      const isCurrent = idx === activeStep;
                      const IconComponent = step.Icon;

                      return (
                        <div key={step.label} className="flex flex-col items-center text-center relative">
                          {/* Connector Bar */}
                          {idx < steps.length - 1 && (
                            <div
                              aria-hidden="true"
                              className={`hidden sm:block absolute top-4 left-1/2 w-full h-0.5 -z-0 ${
                                idx < activeStep
                                  ? "bg-emerald-600"
                                  : "bg-brand/15 dark:bg-emerald-900/60"
                              }`}
                            />
                          )}

                          <div
                            className={`relative z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all ${
                              isCurrent
                                ? "bg-emerald-600 text-white ring-4 ring-emerald-500/20 shadow-md"
                                : isDone
                                ? "bg-emerald-600 text-white"
                                : "bg-white dark:bg-[#14231a] text-text-dark/35 dark:text-gray-500 border border-brand/15 dark:border-emerald-900"
                            }`}
                          >
                            <IconComponent className="w-3.5 h-3.5" />
                          </div>

                          <p
                            className={`mt-2 text-[10px] sm:text-xs leading-tight font-bold ${
                              isCurrent || isDone
                                ? "text-emerald-800 dark:text-emerald-300"
                                : "text-text-dark/45 dark:text-gray-500"
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="hidden sm:block text-[10px] text-text-dark/45 dark:text-gray-500 mt-0.5">
                            {isCurrent ? "Active now" : step.sub}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Shipment Courier Banner if already shipped */}
                  {(order.shippingProvider || order.awbNumber) && (
                    <div className="mt-4 pt-3.5 border-t border-brand/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="text-text-dark/80 dark:text-gray-200">
                        <span className="font-semibold">Courier:</span>{" "}
                        {order.shippingProvider || "Assigned Partner"}
                        {order.awbNumber && (
                          <span className="ml-2 font-mono font-bold">
                            (AWB: {order.awbNumber})
                          </span>
                        )}
                      </div>
                      {trackingUrl && (
                        <a
                          href={trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 font-bold hover:underline"
                        >
                          <span>Track Shipment</span>
                          <FaExternalLinkAlt className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* ── Compact Order Summary Card ── */}
                <div className="rounded-2xl border border-brand/10 overflow-hidden bg-white dark:bg-[#0d1711]">
                  <div className="px-4 sm:px-5 py-3 bg-brand-hero/35 dark:bg-emerald-950/25 border-b border-brand/10 flex items-center justify-between">
                    <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-text-dark/80 dark:text-gray-200">
                      Order Summary ({order.items.reduce((acc, i) => acc + i.quantity, 0)}{" "}
                      {order.items.reduce((acc, i) => acc + i.quantity, 0) === 1 ? "Item" : "Items"})
                    </h2>
                    {order.razorpayPaymentId && (order.paymentMethod === "PREPAID" || order.paymentMethod === "SPLIT") && (
                      <span className="text-[11px] font-mono text-text-dark/50 dark:text-gray-400">
                        Txn: {order.razorpayPaymentId}
                      </span>
                    )}
                  </div>

                  {/* Items List */}
                  <div className="p-4 sm:p-5 divide-y divide-brand/10 space-y-3">
                    {order.items.map((item, index) => (
                      <div
                        key={item.id}
                        className={`flex items-center gap-3.5 ${index > 0 ? "pt-3" : ""}`}
                      >
                        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-brand-hero/50 border border-brand/10 shrink-0 flex items-center justify-center">
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xl">{item.isFreeGift ? "🎁" : "🪴"}</span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-text-dark dark:text-gray-100 truncate">
                              {item.name}
                            </p>
                            {item.isFreeGift && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider">
                                <FaGift className="w-2.5 h-2.5" />
                                <span>Free Gift</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-text-dark/55 dark:text-gray-400 mt-0.5">
                            Qty: {item.quantity}
                            {!item.isFreeGift && ` × ₹${item.price.toFixed(2)}`}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          {item.isFreeGift ? (
                            <span className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                              FREE
                            </span>
                          ) : (
                            <span className="text-sm font-bold text-text-dark dark:text-gray-100">
                              ₹{(item.price * item.quantity).toFixed(2)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tiered Promotions & Price Breakdown */}
                  <div className="px-4 sm:px-5 py-4 bg-brand-hero/25 dark:bg-emerald-950/20 border-t border-brand/10 space-y-2 text-xs sm:text-sm">
                    <div className="flex justify-between text-text-dark/75 dark:text-gray-300">
                      <span>Items Subtotal</span>
                      <span className="font-semibold">₹{order.subtotalAmount.toFixed(2)}</span>
                    </div>

                    {/* Tier 1: Free Delivery (Orders >= ₹399) */}
                    <div className="flex justify-between items-center text-text-dark/75 dark:text-gray-300">
                      <span className="flex items-center gap-1.5">
                        <span>Delivery Charges</span>
                        {freeDeliveryUnlocked && (
                          <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                            Free over ₹{FREE_DELIVERY_THRESHOLD}
                          </span>
                        )}
                      </span>
                      <span>
                        {freeDeliveryUnlocked ? (
                          <span className="inline-flex items-center gap-1.5">
                            {order.shippingAmount > 0 && (
                              <span className="line-through text-text-dark/40 dark:text-gray-500">
                                ₹{order.shippingAmount.toFixed(2)}
                              </span>
                            )}
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              FREE
                            </span>
                          </span>
                        ) : order.shippingAmount - order.shippingDiscount > 0 ? (
                          `₹${(order.shippingAmount - order.shippingDiscount).toFixed(2)}`
                        ) : (
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            FREE
                          </span>
                        )}
                      </span>
                    </div>

                    {order.shippingDiscount > 0 && (
                      <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-400 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <FaTruck className="w-3 h-3 shrink-0" />
                          <span>Free Delivery Savings (≥ ₹{FREE_DELIVERY_THRESHOLD})</span>
                        </span>
                        <span>- ₹{order.shippingDiscount.toFixed(2)}</span>
                      </div>
                    )}

                    {/* Tier 2: Free Gift Plant (Orders >= ₹999) */}
                    {hasFreeGiftItem && (
                      <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-400 font-semibold">
                        <span className="flex items-center gap-1.5 truncate pr-2">
                          <FaGift className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            Free Gift Plant (≥ ₹{FREE_PLANT_THRESHOLD}
                            {order.freePlantName ? ` • ${order.freePlantName}` : ""})
                          </span>
                        </span>
                        <span className="font-black shrink-0">FREE</span>
                      </div>
                    )}

                    {/* Tier 3: 15% Auto Discount (Orders >= ₹1,500) */}
                    {order.promoDiscount > 0 && (
                      <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-400 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <FaTag className="w-3 h-3 shrink-0" />
                          <span>15% Auto Discount (≥ ₹{AUTO_DISCOUNT_THRESHOLD})</span>
                        </span>
                        <span>- ₹{order.promoDiscount.toFixed(2)}</span>
                      </div>
                    )}

                    {/* Manual Coupon Discount (if applied) */}
                    {order.couponDiscount > 0 && (
                      <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-400 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <FaTag className="w-3 h-3 shrink-0" />
                          <span>
                            Coupon Discount{order.couponCode ? ` (${order.couponCode})` : ""}
                          </span>
                        </span>
                        <span>- ₹{order.couponDiscount.toFixed(2)}</span>
                      </div>
                    )}

                    {/* COD Convenience Fee */}
                    {order.paymentMethod === "COD" && order.codFee > 0 && (
                      <div className="flex justify-between items-center text-amber-800 dark:text-amber-300 font-semibold">
                        <span>Cash on Delivery Fee</span>
                        <span>+ ₹{order.codFee.toFixed(2)}</span>
                      </div>
                    )}

                    {totalSavings > 0 && (
                      <div className="pt-1">
                        <div className="px-3 py-1.5 rounded-xl bg-emerald-100/80 dark:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center justify-between">
                          <span>🎉 Total Promotional Savings</span>
                          <span>₹{totalSavings.toFixed(2)}</span>
                        </div>
                      </div>
                    )}

                    <div className="pt-2.5 mt-1 border-t border-brand/10 flex items-center justify-between">
                      <div>
                        <p className="text-sm sm:text-base font-extrabold text-text-dark dark:text-white">
                          {order.paymentMethod === "COD"
                            ? "Payable on Delivery"
                            : order.paymentMethod === "SPLIT"
                            ? "Total Order Value"
                            : "Total Paid"}
                        </p>
                        <p className="text-[11px] text-text-dark/50 dark:text-gray-400">
                          Inclusive of all taxes
                        </p>
                      </div>
                      <p className="text-xl sm:text-2xl font-extrabold text-brand-secondary dark:text-emerald-400">
                        ₹{order.totalAmount.toFixed(2)}
                      </p>
                    </div>

                    {order.paymentMethod === "SPLIT" && (
                      <div className="mt-2 p-3 rounded-xl bg-purple-50/80 dark:bg-purple-950/35 border border-purple-200/80 dark:border-purple-800/60 space-y-1.5 text-xs">
                        <div className="flex justify-between font-semibold text-emerald-800 dark:text-emerald-300">
                          <span>Paid Online (20% Advance)</span>
                          <span>₹{(order.advancePaidAmount || 0).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-purple-950 dark:text-purple-200">
                          <span>Balance Payable on Delivery (COD)</span>
                          <span>₹{(order.codBalanceAmount || 0).toFixed(2)}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Delivery Address Block */}
                  <div className="px-4 sm:px-5 py-4 border-t border-brand/10 flex items-start gap-3 text-xs">
                    <div className="w-8 h-8 rounded-xl bg-brand-hero dark:bg-emerald-950/50 text-brand-secondary dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                      <FaMapMarkerAlt className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <p className="font-extrabold uppercase tracking-wider text-text-dark/55 dark:text-gray-400">
                          Delivering To
                        </p>
                        {order.phone && (
                          <span className="font-mono font-semibold text-text-dark/70 dark:text-gray-300">
                            +91 {order.phone}
                          </span>
                        )}
                      </div>
                      <p className="text-text-dark/85 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">
                        {order.shippingAddress}
                      </p>
                    </div>
                  </div>
                </div>

                {/* ── Primary & Secondary CTAs ── */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                  <Link
                    href="/"
                    scroll={true}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-brand-secondary hover:bg-brand-topbar text-white font-bold text-sm transition-all shadow-lg shadow-emerald-900/15"
                  >
                    <FaShoppingBag className="w-4 h-4" />
                    <span>Continue Shopping</span>
                  </Link>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleTrackOrderClick}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-brand-hero hover:bg-brand-light dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-brand-secondary dark:text-emerald-300 font-bold text-xs sm:text-sm border border-brand/15 transition-colors"
                    >
                      <FaTruck className="w-3.5 h-3.5" />
                      <span>Track Order</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleViewReceipt}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-white dark:bg-[#14231a] hover:bg-gray-50 dark:hover:bg-emerald-950/60 text-text-dark dark:text-gray-200 font-bold text-xs sm:text-sm border border-text-dark/15 dark:border-emerald-800/60 transition-colors"
                    >
                      <FaFileInvoice className="w-3.5 h-3.5 text-brand-secondary dark:text-emerald-400" />
                      <span>View Receipt</span>
                    </button>
                  </div>
                </div>

                {/* ── Optional Guest Post-Purchase Account Activation ── */}
                {!session?.user?.id && (
                  <div ref={activateSectionRef}>
                    {accountCreated ? (
                      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <p className="font-bold text-sm flex items-center gap-2">
                            <FaCheckCircle className="text-emerald-600" />
                            <span>Your GoGreen account is active!</span>
                          </p>
                          <p className="text-xs opacity-80">
                            Track live courier updates and reorder faster anytime.
                          </p>
                        </div>
                        <Link
                          href="/orders"
                          scroll={true}
                          className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-brand-secondary text-white text-xs font-bold hover:bg-brand-topbar transition-colors shrink-0"
                        >
                          Go to My Orders →
                        </Link>
                      </div>
                    ) : canActivateAccount && activationToken ? (
                      <div className="p-4 sm:p-5 rounded-2xl bg-brand-hero/30 dark:bg-emerald-950/25 border border-brand/15 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <h3 className="text-xs sm:text-sm font-bold text-brand-secondary dark:text-emerald-300 flex items-center gap-2">
                              <FaUserPlus className="w-4 h-4 shrink-0" />
                              <span>Save your details &amp; track orders in one tap (Optional)</span>
                            </h3>
                            <p className="text-xs text-text-dark/65 dark:text-gray-400 mt-0.5">
                              Set a password to track live courier AWB updates for Order #{order.displayId}.
                            </p>
                          </div>
                          {!showActivateForm && (
                            <button
                              type="button"
                              onClick={() => setShowActivateForm(true)}
                              className="px-4 py-2 rounded-xl bg-white dark:bg-[#14231a] border border-brand/20 text-brand-secondary dark:text-emerald-300 text-xs font-bold hover:bg-brand-hero transition-colors shrink-0"
                            >
                              Create Account
                            </button>
                          )}
                        </div>

                        {showActivateForm && (
                          <form
                            onSubmit={handleActivateAccount}
                            className="space-y-3 pt-3 border-t border-brand/10"
                          >
                            {activateError && (
                              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                                {activateError}
                              </div>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="confirm-activate-email"
                                  className="block text-xs font-bold text-text-dark/70 dark:text-gray-300 mb-1"
                                >
                                  Email Address *
                                </label>
                                <input
                                  id="confirm-activate-email"
                                  type="email"
                                  required
                                  value={activateEmail}
                                  onChange={(e) => setActivateEmail(e.target.value)}
                                  placeholder="you@example.com"
                                  className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white text-text-dark focus:outline-none focus:ring-2 focus:ring-brand-secondary"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="confirm-activate-password"
                                  className="block text-xs font-bold text-text-dark/70 dark:text-gray-300 mb-1"
                                >
                                  Create Password *
                                </label>
                                <div className="relative">
                                  <input
                                    id="confirm-activate-password"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    minLength={8}
                                    value={activatePassword}
                                    onChange={(e) => setActivatePassword(e.target.value)}
                                    placeholder="At least 8 characters"
                                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white text-text-dark focus:outline-none focus:ring-2 focus:ring-brand-secondary"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((p) => !p)}
                                    aria-label={showPassword ? "Hide password" : "Show password"}
                                    className="absolute inset-y-0 right-0 flex items-center px-3 text-text-dark/50 hover:text-brand-secondary"
                                  >
                                    {showPassword ? (
                                      <FaEyeSlash className="w-3.5 h-3.5" />
                                    ) : (
                                      <FaEye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="submit"
                                disabled={activating}
                                className="px-5 py-2.5 rounded-xl bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-bold transition-colors flex items-center gap-2 disabled:opacity-50"
                              >
                                {activating ? (
                                  <>
                                    <FaSpinner className="animate-spin w-3.5 h-3.5" />
                                    <span>Activating...</span>
                                  </>
                                ) : (
                                  <span>Save &amp; Activate Account</span>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowActivateForm(false)}
                                disabled={activating}
                                className="px-3 py-2 text-xs font-semibold text-text-dark/60 dark:text-gray-400 hover:text-text-dark"
                              >
                                Maybe Later
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── STATE 3: PAYMENT FAILED (GRACEFUL RECOVERY WITHOUT LOSING CART) ── */}
        {phase === "failed" && (
          <div className="w-full max-w-md bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-red-200/80 dark:border-red-900/50 overflow-hidden animate-order-pop">
            <div className="bg-gradient-to-br from-red-600 to-rose-700 text-white px-6 py-7 text-center">
              <div className="w-16 h-16 rounded-full bg-white/15 border border-white/25 mx-auto mb-3.5 flex items-center justify-center">
                <FaExclamationTriangle className="w-7 h-7 text-amber-200" />
              </div>
              <h1 className="text-2xl font-heading font-bold">Payment Not Completed</h1>
              <p className="text-xs sm:text-sm text-rose-100 mt-1.5">
                {failureReason}
              </p>
            </div>

            <div className="p-6 sm:p-7 space-y-5">
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 space-y-1.5 leading-relaxed">
                <p className="font-bold">Your cart &amp; delivery details are safe</p>
                <p>
                  No order has been placed and your selected plants are still waiting in your cart.
                  If any amount was debited, your bank automatically refunds it within 5–7 business days.
                </p>
              </div>

              {referenceId && (
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-[#14231a] border border-brand/10 text-xs">
                  <span className="text-text-dark/60 dark:text-gray-400 font-semibold">
                    Payment Reference
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(referenceId, "failRef")}
                    className="inline-flex items-center gap-1.5 font-mono font-bold text-text-dark dark:text-gray-200 hover:text-brand-secondary"
                  >
                    <span>{referenceId}</span>
                    {copiedKey === "failRef" ? (
                      <FaCheck className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <FaCopy className="w-3 h-3 opacity-60" />
                    )}
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <Link
                  href="/checkout"
                  scroll={true}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-brand-secondary hover:bg-brand-topbar text-white font-bold text-sm transition-colors shadow-lg"
                >
                  <FaRedoAlt className="w-3.5 h-3.5" />
                  <span>Try Again</span>
                </Link>
                <Link
                  href="/"
                  scroll={true}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-brand-hero/60 hover:bg-brand-hero text-brand-secondary font-bold text-xs sm:text-sm transition-colors"
                >
                  <span>Continue Shopping</span>
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* ── STATE 4: POLLING TIMEOUT FALLBACK (~24s) ── */}
        {phase === "timeout" && (
          <div className="w-full max-w-md bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-amber-200/80 dark:border-amber-900/50 p-6 sm:p-8 text-center space-y-5 animate-order-pop">
            <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 mx-auto flex items-center justify-center">
              <FaSeedling className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-heading font-bold text-text-dark dark:text-white">
                Payment Is Being Processed
              </h1>
              <p className="text-xs sm:text-sm text-text-dark/70 dark:text-gray-300 leading-relaxed">
                We&apos;re still awaiting final confirmation from your bank / Razorpay. As soon as
                it clears, your order is automatically confirmed and emailed to you.
              </p>
            </div>

            {referenceId && (
              <div className="p-3.5 rounded-2xl bg-brand-hero/50 dark:bg-emerald-950/40 border border-brand/15 flex items-center justify-between text-xs">
                <span className="font-semibold text-text-dark/65 dark:text-gray-300">
                  Reference ID
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(referenceId, "timeoutRef")}
                  className="inline-flex items-center gap-1.5 font-mono font-bold text-brand-secondary dark:text-emerald-300"
                >
                  <span>{referenceId}</span>
                  {copiedKey === "timeoutRef" ? (
                    <FaCheck className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <FaCopy className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPhase("verifying");
                  setPollRunId((n) => n + 1);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-brand-secondary hover:bg-brand-topbar text-white font-bold text-sm transition-colors shadow-md"
              >
                <FaRedoAlt className="w-3.5 h-3.5" />
                <span>Check Status Again</span>
              </button>
              <Link
                href="/"
                scroll={true}
                className="w-full inline-flex items-center justify-center px-6 py-3 rounded-2xl bg-brand-hero/60 hover:bg-brand-hero text-brand-secondary font-bold text-xs sm:text-sm transition-colors"
              >
                Return to Home
              </Link>
            </div>
          </div>
        )}

        {/* ── STATE 5: UNAUTHORIZED (OPENED IN DIFFERENT BROWSER WITHOUT SESSION) ── */}
        {phase === "unauthorized" && (
          <div className="w-full max-w-md bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-brand/10 p-6 sm:p-8 text-center space-y-5 animate-order-pop">
            <div className="w-14 h-14 rounded-full bg-brand-hero text-brand-secondary mx-auto flex items-center justify-center">
              <FaLock className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-2xl font-heading font-bold text-brand-secondary">
                Sign In to View Order
              </h1>
              <p className="text-xs sm:text-sm text-text-dark/70 dark:text-gray-300 leading-relaxed">
                For your privacy, full delivery details are visible only in the checkout browser
                session or when signed in to your GoGreen account.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/login?callbackUrl=/orders"
                scroll={true}
                className="w-full inline-flex items-center justify-center px-6 py-3.5 rounded-2xl bg-brand-secondary hover:bg-brand-topbar text-white font-bold text-sm transition-colors shadow-md"
              >
                Sign In to Track Order
              </Link>
              <Link
                href="/"
                scroll={true}
                className="w-full inline-flex items-center justify-center px-6 py-3 rounded-2xl bg-brand-hero/60 hover:bg-brand-hero text-brand-secondary font-bold text-xs sm:text-sm transition-colors"
              >
                Continue Shopping
              </Link>
            </div>
          </div>
        )}

        {/* ── STATE 6: NOT FOUND ── */}
        {phase === "not_found" && (
          <div className="w-full max-w-md bg-white/95 dark:bg-[#101a14]/95 backdrop-blur-md rounded-3xl shadow-xl border border-brand/10 p-6 sm:p-8 text-center space-y-5 animate-order-pop">
            <div className="w-14 h-14 rounded-full bg-brand-hero text-brand-secondary mx-auto flex items-center justify-center">
              <FaLeaf className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-2xl font-heading font-bold text-brand-secondary">
                Order Reference Not Found
              </h1>
              <p className="text-xs sm:text-sm text-text-dark/70 dark:text-gray-300 leading-relaxed">
                We couldn&apos;t locate an active order for this link. You can check your orders
                from your account or return to the nursery store.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/"
                scroll={true}
                className="w-full inline-flex items-center justify-center px-6 py-3.5 rounded-2xl bg-brand-secondary hover:bg-brand-topbar text-white font-bold text-sm transition-colors shadow-md"
              >
                Continue Shopping
              </Link>
              <Link
                href="/orders"
                scroll={true}
                className="w-full inline-flex items-center justify-center px-6 py-3 rounded-2xl bg-brand-hero/60 hover:bg-brand-hero text-brand-secondary font-bold text-xs sm:text-sm transition-colors"
              >
                View Order History
              </Link>
            </div>
          </div>
        )}
      </main>

      <style jsx>{`
        @keyframes orderPop {
          0% {
            opacity: 0;
            transform: translateY(14px) scale(0.98);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        @keyframes checkBounce {
          0% {
            transform: scale(0.4);
            opacity: 0;
          }
          60% {
            transform: scale(1.12);
            opacity: 1;
          }
          100% {
            transform: scale(1);
            opacity: 1;
          }
        }
        @keyframes pingOnce {
          0% {
            transform: scale(0.85);
            opacity: 0.75;
          }
          100% {
            transform: scale(1.65);
            opacity: 0;
          }
        }
        .animate-order-pop {
          animation: orderPop 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .animate-check-bounce {
          animation: checkBounce 0.52s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
        .animate-ping-once {
          animation: pingOnce 1.1s cubic-bezier(0, 0, 0.2, 1) 1 forwards;
        }
      `}</style>
    </div>
  );
}
