"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  FaCheckCircle,
  FaEye,
  FaEyeSlash,
  FaLeaf,
  FaSpinner,
  FaUserPlus,
} from "react-icons/fa";

export interface GuestCompletedOrderSummary {
  orderId: string;
  paymentMethod: "cod" | "prepaid";
  totalAmount: number;
  shippingAddress: string;
  customerName: string;
  phone: string;
  canActivateAccount: boolean;
  activationToken?: string;
}

export default function GuestOrderConfirmation({
  order,
}: {
  order: GuestCompletedOrderSummary;
}) {
  const router = useRouter();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountCreated, setAccountCreated] = useState(false);

  const displayOrderId = order.orderId.toUpperCase().startsWith("GGN")
    ? order.orderId.toUpperCase()
    : order.orderId.slice(-8).toUpperCase();

  const handleActivateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/guest/activate-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activationToken: order.activationToken,
          email: email.trim(),
          password,
          name: order.customerName,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.message || "Could not create account.");
        return;
      }

      // Automatically sign the customer in so they can jump straight to Order History
      const loginRes = await signIn("credentials", {
        redirect: false,
        email: data.email || email.trim(),
        password,
      });

      setAccountCreated(true);
      if (!loginRes?.error) {
        router.refresh();
      }
    } catch {
      setError("Network error while creating account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto bg-white dark:bg-[#121c16] rounded-3xl shadow-xl border border-brand/10 overflow-hidden animate-fade-in">
      <div className="bg-gradient-to-r from-brand-topbar to-brand-secondary text-white px-6 py-8 text-center">
        <FaCheckCircle className="w-12 h-12 mx-auto mb-3 text-emerald-200" />
        <h2 className="text-2xl sm:text-3xl font-heading font-bold">
          Order Placed Successfully!
        </h2>
        <p className="text-sm text-emerald-100 mt-1.5">
          Thank you, {order.customerName}. Your plants are being prepared with care.
        </p>
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {/* Order Summary Box */}
        <div className="bg-brand-hero/40 rounded-2xl p-5 border border-brand/10 space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-brand/10">
            <div>
              <p className="text-xs text-text-dark/50 font-semibold uppercase">Order Number</p>
              <p className="font-mono font-bold text-lg text-text-dark">#{displayOrderId}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-text-dark/50 font-semibold uppercase">
                {order.paymentMethod === "cod" ? "Pay on Delivery" : "Amount Paid"}
              </p>
              <p className="font-bold text-xl text-brand-secondary">
                ₹{order.totalAmount.toFixed(2)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-text-dark/75">
            <div>
              <p className="font-bold text-text-dark/50 uppercase mb-1">Payment Method</p>
              <p className="font-semibold">
                {order.paymentMethod === "cod"
                  ? "Cash on Delivery (COD)"
                  : "Prepaid Online (Verified)"}
              </p>
            </div>
            <div>
              <p className="font-bold text-text-dark/50 uppercase mb-1">Mobile Number</p>
              <p className="font-mono font-semibold">+91 {order.phone}</p>
            </div>
          </div>

          <div className="pt-2 border-t border-brand/10">
            <p className="text-xs font-bold text-text-dark/50 uppercase mb-1">Delivery Address</p>
            <p className="text-xs text-text-dark/80 whitespace-pre-wrap leading-relaxed">
              {order.shippingAddress}
            </p>
          </div>
        </div>

        {/* Optional Post-Purchase Account Creation */}
        {accountCreated ? (
          <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-3">
            <p className="font-bold text-sm flex items-center gap-2">
              <FaCheckCircle className="text-emerald-600" />
              <span>Your GOGREEN account is active!</span>
            </p>
            <p className="text-xs leading-relaxed">
              You can now view your order details, live shipment tracking, and saved delivery address anytime.
            </p>
            <Link
              href="/orders"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-bold transition-colors shadow-sm"
            >
              View Order History →
            </Link>
          </div>
        ) : order.canActivateAccount && order.activationToken ? (
          <div className="p-5 rounded-2xl bg-brand-hero/30 border border-brand/15 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-heading font-bold text-brand-secondary flex items-center gap-2">
                  <FaUserPlus className="w-4 h-4" />
                  <span>Track Your Orders &amp; Checkout Faster Next Time</span>
                </h3>
                <p className="text-xs text-text-dark/70 mt-1 leading-relaxed">
                  Your order has been placed successfully! Want to track your orders and enjoy a faster checkout next time? Create your account (optional).
                </p>
              </div>
              {!showCreateForm && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="px-4 py-2.5 rounded-xl bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-bold transition-colors shadow-sm shrink-0"
                >
                  Create Account
                </button>
              )}
            </div>

            {showCreateForm && (
              <form onSubmit={handleActivateAccount} className="space-y-3 pt-2 border-t border-brand/10">
                {error && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="activate-email" className="block text-xs font-bold text-text-dark/70 mb-1">
                      Email Address *
                    </label>
                    <input
                      id="activate-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
                    />
                  </div>

                  <div>
                    <label htmlFor="activate-password" className="block text-xs font-bold text-text-dark/70 mb-1">
                      Create Password *
                    </label>
                    <div className="relative">
                      <input
                        id="activate-password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-text-dark/50 hover:text-brand-secondary"
                      >
                        {showPassword ? <FaEyeSlash className="w-3.5 h-3.5" /> : <FaEye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-bold transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <FaSpinner className="animate-spin w-3.5 h-3.5" />
                        <span>Creating Account...</span>
                      </>
                    ) : (
                      <span>Save &amp; Create Account</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    disabled={submitting}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold text-text-dark/60 hover:text-text-dark"
                  >
                    Maybe Later
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-brand-hero/30 border border-brand/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <p className="text-text-dark/75">
              Want to track your shipment live? Log in with your registered email anytime.
            </p>
            <Link
              href="/login?callbackUrl=/orders"
              className="px-4 py-2 rounded-xl bg-white border border-brand/20 text-brand-secondary font-bold hover:bg-brand-hero transition-colors shrink-0 text-center"
            >
              Log In to Track Order
            </Link>
          </div>
        )}

        <div className="flex justify-center pt-2">
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-hero hover:bg-brand-light text-brand-secondary font-bold text-sm transition-colors border border-brand/10"
          >
            <FaLeaf className="w-4 h-4" />
            <span>Continue Shopping</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
