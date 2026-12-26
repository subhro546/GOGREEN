"use client";

import { useEffect, useState } from "react";
import { FaBan, FaSpinner, FaTimes } from "react-icons/fa";
import { formatDisplayOrderId } from "../../src/lib/orderWorkflow";

export const PRESET_CANCELLATION_REASONS = [
  "Out of stock / plant did not pass nursery quality check",
  "Delivery location / pincode currently unserviceable",
  "Cancelled at customer's request",
  "Payment or delivery address verification issue",
  "Other (custom reason)",
  "No specific reason (send standard cancellation notice)",
] as const;

interface CancelOrderModalProps {
  isOpen: boolean;
  orderId: string;
  customerName?: string | null;
  onClose: () => void;
  onSuccess: (updatedOrder: Record<string, unknown>, message: string) => void;
}

export default function CancelOrderModal({
  isOpen,
  orderId,
  customerName,
  onClose,
  onSuccess,
}: CancelOrderModalProps) {
  const [selectedReason, setSelectedReason] = useState<string>(
    PRESET_CANCELLATION_REASONS[0]
  );
  const [customNote, setCustomNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedReason(PRESET_CANCELLATION_REASONS[0]);
    setCustomNote("");
    setError(null);
  }, [isOpen, orderId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen || !orderId) return null;

  const isCustomOnly = selectedReason === "Other (custom reason)";
  const isNoReason = selectedReason === "No specific reason (send standard cancellation notice)";
  const displayId = formatDisplayOrderId(orderId);

  const buildFinalReason = (): string | null => {
    const trimmedCustom = customNote.trim();
    if (isNoReason) return trimmedCustom || null;
    if (isCustomOnly) return trimmedCustom || null;
    if (trimmedCustom) return `${selectedReason} — ${trimmedCustom}`;
    return selectedReason;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isCustomOnly && !customNote.trim()) {
      setError("Please type a custom cancellation reason or choose a preset option.");
      return;
    }

    setSubmitting(true);
    try {
      const finalReason = buildFinalReason();
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "CANCELLED",
          cancellationReason: finalReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Failed to cancel order.");
        return;
      }

      onSuccess(data.order, `Order #${displayId} cancelled and customer notified.`);
      onClose();
    } catch {
      setError("Network error while cancelling order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-modal-title"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#121c16] rounded-3xl shadow-2xl border border-red-200/80 dark:border-red-900/50 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-red-50/80 dark:bg-red-950/40 border-b border-red-100 dark:border-red-900/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300">
              <FaBan className="w-4 h-4" />
            </span>
            <div>
              <h3
                id="cancel-order-modal-title"
                className="text-base font-heading font-bold text-red-800 dark:text-red-300"
              >
                Cancel Order #{displayId}
              </h3>
              {customerName && (
                <p className="text-xs text-text-dark/60 dark:text-gray-400">
                  Customer: {customerName}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close cancellation dialog"
            className="p-2 rounded-full text-text-dark/50 hover:text-text-dark hover:bg-black/5 transition-colors"
          >
            <FaTimes className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="cancel-reason-preset"
              className="block text-xs font-bold text-text-dark/75 dark:text-gray-200 mb-1.5"
            >
              Reason for Cancellation (sent in customer email)
            </label>
            <select
              id="cancel-reason-preset"
              value={selectedReason}
              onChange={(e) => {
                setSelectedReason(e.target.value);
                setError(null);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 dark:border-gray-700 text-xs sm:text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              {PRESET_CANCELLATION_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="cancel-custom-note"
              className="block text-xs font-bold text-text-dark/75 dark:text-gray-200 mb-1.5"
            >
              {isCustomOnly ? "Custom Cancellation Reason *" : "Additional Note (Optional)"}
            </label>
            <textarea
              id="cancel-custom-note"
              rows={3}
              maxLength={400}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder={
                isCustomOnly
                  ? "Explain why this order is being cancelled..."
                  : "Optional note included for the customer (e.g., refund timeline or alternative plant)..."
              }
              required={isCustomOnly}
              className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 dark:border-gray-700 text-xs sm:text-sm bg-white dark:bg-[#0b130e] text-text-dark dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
            />
          </div>

          <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/50 rounded-xl px-3 py-2">
            Cancelled orders cannot be reopened. The customer will receive a cancellation email with this reason.
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-text-dark/70 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
            >
              Keep Order
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors shadow flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <FaSpinner className="animate-spin w-3.5 h-3.5" />
                  <span>Cancelling...</span>
                </>
              ) : (
                <span>Confirm Cancellation</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
