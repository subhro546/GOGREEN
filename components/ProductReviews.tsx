"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { FaCheckCircle, FaLock, FaStar, FaUserCircle } from "react-icons/fa";

interface Review {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  orderId?: string | null;
  reviewerName?: string | null;
  verifiedPurchase?: boolean;
  user: {
    name: string | null;
  };
}

interface EligibilityState {
  checked: boolean;
  eligible: boolean;
  alreadyReviewed: boolean;
  displayOrderId?: string;
  reviewerName?: string;
  reason?: string;
}

export default function ProductReviews({ productId }: { productId: string }) {
  const { data: session } = useSession();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);

  const [eligibility, setEligibility] = useState<EligibilityState>({
    checked: false,
    eligible: false,
    alreadyReviewed: false,
  });

  // Inline guest / order verification inputs
  const [verifyOrderId, setVerifyOrderId] = useState("");
  const [verifyPhone, setVerifyPhone] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const [verifiedCredentials, setVerifiedCredentials] = useState<{
    orderId: string;
    phone: string;
  } | null>(null);

  // Review submission inputs
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const loadReviewsAndEligibility = useCallback(
    async (creds?: { orderId: string; phone: string } | null) => {
      const params = new URLSearchParams({ includeEligibility: "1" });
      if (creds?.orderId && creds?.phone) {
        params.set("orderId", creds.orderId);
        params.set("phone", creds.phone);
      }

      const res = await fetch(`/api/products/${productId}/reviews?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return null;

      const data = await res.json();
      if (Array.isArray(data)) {
        setReviews(data);
        return null;
      }

      if (Array.isArray(data.reviews)) {
        setReviews(data.reviews);
      }
      if (data.eligibility) {
        const nextEligibility: EligibilityState = {
          checked: true,
          eligible: Boolean(data.eligibility.eligible),
          alreadyReviewed: Boolean(data.eligibility.alreadyReviewed),
          displayOrderId: data.eligibility.displayOrderId,
          reviewerName: data.eligibility.reviewerName,
          reason: data.eligibility.reason,
        };
        setEligibility(nextEligibility);
        return nextEligibility;
      }
      return null;
    },
    [productId]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadReviewsAndEligibility(verifiedCredentials)
      .catch((err) => {
        if (!cancelled) console.error("Failed to fetch reviews", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadReviewsAndEligibility, session?.user?.id, verifiedCredentials]);

  const handleVerifyPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError("");
    const cleanOrder = verifyOrderId.trim();
    const cleanPhone = verifyPhone.trim();

    if (!cleanOrder || !cleanPhone) {
      setVerifyError("Please enter both your Order ID and 10-digit mobile number.");
      return;
    }

    setIsVerifying(true);
    try {
      const result = await loadReviewsAndEligibility({
        orderId: cleanOrder,
        phone: cleanPhone,
      });

      if (result?.eligible) {
        setVerifiedCredentials({ orderId: cleanOrder, phone: cleanPhone });
        setVerifyError("");
      } else if (result?.alreadyReviewed) {
        setVerifyError("A review has already been submitted for this purchase.");
      } else {
        setVerifyError(
          result?.reason ||
            "No confirmed purchase of this plant matched that Order ID and phone number."
        );
      }
    } catch {
      setVerifyError("Unable to verify purchase right now. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) {
      setSubmitError("Please provide a comment.");
      return;
    }

    setIsSubmitting(true);
    setSubmitError("");

    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          rating,
          comment,
          ...(verifiedCredentials
            ? {
                orderId: verifiedCredentials.orderId,
                phone: verifiedCredentials.phone,
              }
            : {}),
        }),
      });

      if (res.ok) {
        setComment("");
        setRating(5);
        setSubmitSuccess(true);
        await loadReviewsAndEligibility(verifiedCredentials);
      } else {
        const data = await res.json().catch(() => ({}));
        setSubmitError(data.error || "Failed to submit review");
      }
    } catch (err) {
      console.error(err);
      setSubmitError("An error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStars = (ratingValue: number) => {
    return Array.from({ length: 5 }).map((_, i) => (
      <FaStar
        key={i}
        aria-hidden="true"
        className={`w-4 h-4 ${i < ratingValue ? "text-yellow-400" : "text-gray-200 dark:text-gray-700"}`}
      />
    ));
  };

  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((acc, review) => acc + review.rating, 0) / reviews.length).toFixed(1)
      : 0;

  return (
    <div className="mt-16 border-t border-gray-100 dark:border-gray-800 pt-10">
      <h2 className="text-2xl font-heading font-bold text-brand-secondary italic mb-8">
        Customer Reviews
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
        {/* Left Column: Summary & Verified-Buyer Form */}
        <div className="md:col-span-1 space-y-6">
          {/* Summary */}
          <div className="bg-brand-hero/50 dark:bg-emerald-950/30 p-6 rounded-2xl border border-brand/5 text-center">
            <div className="text-4xl font-bold text-brand-dark dark:text-emerald-300 mb-2">
              {averageRating}
            </div>
            <div className="flex justify-center gap-1 mb-2">
              {renderStars(Math.round(Number(averageRating)))}
            </div>
            <div className="text-sm text-text-dark/60 dark:text-gray-400 font-medium">
              Based on {reviews.length} review{reviews.length !== 1 ? "s" : ""}
            </div>
          </div>

          {/* Verified Review States */}
          {submitSuccess || eligibility.alreadyReviewed ? (
            <div className="bg-emerald-50/80 dark:bg-emerald-950/35 p-6 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-2.5 py-1 rounded-full">
                <FaCheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Verified Buyer</span>
              </div>
              <h3 className="font-bold text-brand-dark dark:text-white text-sm">
                {submitSuccess
                  ? "Thank you for your verified review!"
                  : "You've already reviewed this plant"}
              </h3>
              <p className="text-xs text-text-dark/70 dark:text-gray-300 leading-relaxed">
                {submitSuccess
                  ? "Your review is now live with a Verified Purchase badge."
                  : "Each verified order can submit one review per purchased plant."}
              </p>
            </div>
          ) : eligibility.eligible ? (
            <form
              onSubmit={handleSubmit}
              className="bg-white dark:bg-[#121c16] p-6 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-brand-dark dark:text-white">Write a Review</h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full">
                  <FaCheckCircle className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Verified{eligibility.displayOrderId ? ` • #${eligibility.displayOrderId}` : ""}
                  </span>
                </span>
              </div>

              {submitError && (
                <p className="text-red-600 dark:text-red-400 text-xs font-semibold">
                  {submitError}
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-text-dark/70 dark:text-gray-300 mb-2">
                  Rating
                </label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      type="button"
                      key={star}
                      aria-label={`Rate ${star} out of 5 stars`}
                      onClick={() => setRating(star)}
                      className="focus:outline-none transition-transform hover:scale-110"
                    >
                      <FaStar
                        className={`w-6 h-6 ${
                          star <= rating ? "text-yellow-400" : "text-gray-200 dark:text-gray-700"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="comment"
                  className="block text-xs font-semibold text-text-dark/70 dark:text-gray-300 mb-2"
                >
                  Your Review
                </label>
                <textarea
                  id="comment"
                  rows={4}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Tell us how your plant arrived and how it's thriving..."
                  className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:border-brand-topbar text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white resize-none"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-brand-secondary text-white font-bold py-2.5 rounded-xl hover:bg-brand-topbar transition-colors disabled:opacity-50 text-sm"
              >
                {isSubmitting ? "Submitting..." : "Submit Verified Review"}
              </button>
            </form>
          ) : (
            <div className="bg-white dark:bg-[#121c16] p-6 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm space-y-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-secondary dark:text-emerald-400">
                  <FaLock className="w-3 h-3" />
                  <span>Verified Reviews Only</span>
                </div>
                <p className="text-sm font-semibold text-text-dark dark:text-white">
                  Only verified buyers can write a review.
                </p>
                <p className="text-xs text-text-dark/65 dark:text-gray-400 leading-relaxed">
                  {session
                    ? "Checked out as a guest? Enter your Order ID and mobile number below to verify your purchase."
                    : "Bought this plant via guest checkout? Enter your Order ID and mobile number to write a review."}
                </p>
              </div>

              <form onSubmit={handleVerifyPurchase} className="space-y-3">
                {verifyError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200/70 dark:border-red-900/50 rounded-xl px-3 py-2">
                    {verifyError}
                  </p>
                )}

                <div>
                  <label
                    htmlFor="verify-review-order-id"
                    className="block text-xs font-bold text-text-dark/70 dark:text-gray-300 mb-1"
                  >
                    Order ID
                  </label>
                  <input
                    id="verify-review-order-id"
                    type="text"
                    value={verifyOrderId}
                    onChange={(e) => setVerifyOrderId(e.target.value)}
                    placeholder="e.g. GGN001"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-secondary uppercase"
                  />
                </div>

                <div>
                  <label
                    htmlFor="verify-review-phone"
                    className="block text-xs font-bold text-text-dark/70 dark:text-gray-300 mb-1"
                  >
                    Phone Number
                  </label>
                  <input
                    id="verify-review-phone"
                    type="tel"
                    value={verifyPhone}
                    onChange={(e) => setVerifyPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full bg-brand-secondary hover:bg-brand-topbar text-white font-bold py-2.5 rounded-xl transition-colors text-xs sm:text-sm disabled:opacity-50"
                >
                  {isVerifying ? "Verifying Purchase..." : "Verify Purchase"}
                </button>
              </form>

              {!session && (
                <div className="pt-3 border-t border-gray-100 dark:border-gray-800 text-center">
                  <p className="text-xs text-text-dark/60 dark:text-gray-400">
                    Ordered with an account?{" "}
                    <Link
                      href={`/login?callbackUrl=${encodeURIComponent(`/product/${productId}#reviews-section`)}`}
                      className="font-bold text-brand-secondary dark:text-emerald-400 hover:underline"
                    >
                      Log In
                    </Link>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Review List */}
        <div className="md:col-span-2 space-y-6">
          {loading ? (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-brand-hero border-t-brand-secondary rounded-full animate-spin" />
            </div>
          ) : reviews.length > 0 ? (
            reviews.map((review) => {
              const displayName =
                review.reviewerName || review.user?.name || "Verified Customer";
              const isVerified = review.verifiedPurchase !== false;

              return (
                <div
                  key={review.id}
                  className="bg-white dark:bg-[#121c16] p-6 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm transition-all hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <FaUserCircle
                        aria-hidden="true"
                        className="w-10 h-10 text-gray-300 dark:text-gray-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-text-dark dark:text-white text-sm truncate">
                            {displayName}
                          </p>
                          {isVerified && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              <FaCheckCircle className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Verified Purchase</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-text-dark/50 dark:text-gray-400 font-medium mt-0.5">
                          {new Date(review.createdAt).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "long",
                            day: "numeric",
                          })}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-0.5 shrink-0">{renderStars(review.rating)}</div>
                  </div>
                  <p className="text-text-dark/80 dark:text-gray-200 text-sm leading-relaxed">
                    {review.comment}
                  </p>
                </div>
              );
            })
          ) : (
            <div className="bg-gray-50 dark:bg-[#121c16] rounded-2xl p-12 text-center border border-gray-100 dark:border-gray-800">
              <span className="text-4xl block mb-3">🌱</span>
              <h3 className="font-bold text-brand-dark dark:text-white mb-1">No reviews yet</h3>
              <p className="text-sm text-text-dark/60 dark:text-gray-400">
                Verified buyers who purchase this plant can share the first review!
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
