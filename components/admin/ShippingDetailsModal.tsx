"use client";

import { useState, useEffect } from "react";
import { FaTimes, FaTruck, FaSpinner } from "react-icons/fa";
import {
  formatDisplayOrderId,
  SUGGESTED_SHIPPING_PROVIDERS,
  validateShippingDetails,
} from "../../src/lib/orderWorkflow";

interface ShippingDetailsModalProps {
  isOpen: boolean;
  orderId: string;
  customerName?: string | null;
  currentStatus: string;
  paymentMethod?: string | null;
  advancePaidAmount?: number | null;
  codBalanceAmount?: number | null;
  initialProvider?: string | null;
  initialAwb?: string | null;
  onClose: () => void;
  onSuccess: (updatedOrder: Record<string, unknown>, message: string) => void;
}

const KNOWN_PROVIDERS = SUGGESTED_SHIPPING_PROVIDERS.filter((p) => p !== "Other");

export default function ShippingDetailsModal({
  isOpen,
  orderId,
  customerName,
  currentStatus,
  paymentMethod,
  advancePaidAmount,
  codBalanceAmount,
  initialProvider,
  initialAwb,
  onClose,
  onSuccess,
}: ShippingDetailsModalProps) {
  const [selectedOption, setSelectedOption] = useState<string>("Delhivery");
  const [customProvider, setCustomProvider] = useState<string>("");
  const [awbNumber, setAwbNumber] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSubmitting(false);

    const trimmedInitial = (initialProvider || "").trim();
    if (!trimmedInitial) {
      setSelectedOption("Delhivery");
      setCustomProvider("");
    } else if ((KNOWN_PROVIDERS as readonly string[]).includes(trimmedInitial)) {
      setSelectedOption(trimmedInitial);
      setCustomProvider("");
    } else {
      setSelectedOption("Other");
      setCustomProvider(trimmedInitial);
    }

    setAwbNumber(initialAwb || "");
  }, [isOpen, orderId, initialProvider, initialAwb]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const isEditing = currentStatus.toUpperCase() === "SHIPPED";
  const effectiveProvider = selectedOption === "Other" ? customProvider : selectedOption;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validation = validateShippingDetails(effectiveProvider, awbNumber);
    if (!validation.valid) {
      setError(validation.error || "Please enter valid courier and AWB details");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "SHIPPED",
          shippingProvider: validation.shippingProvider,
          awbNumber: validation.awbNumber,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Failed to save shipping details");
        setSubmitting(false);
        return;
      }

      onSuccess(
        data.order,
        isEditing
          ? `Shipping details updated for #${formatDisplayOrderId(orderId)}`
          : `Order #${formatDisplayOrderId(orderId)} marked as SHIPPED`
      );
      onClose();
    } catch {
      setError("Network error while updating shipment details. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shipping-modal-title"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#121c16] rounded-3xl shadow-2xl border border-brand/15 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-brand-hero/60 border-b border-brand/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-blue-100 text-blue-700">
              <FaTruck className="w-4 h-4" />
            </span>
            <div>
              <h3 id="shipping-modal-title" className="text-base font-heading font-bold text-brand-secondary">
                {isEditing ? "Edit Shipping Details" : "Confirm Shipment Details"}
              </h3>
              <p className="text-xs text-text-dark/60 font-mono">
                Order #{formatDisplayOrderId(orderId)}
                {customerName ? ` • ${customerName}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close shipping modal"
            className="p-2 rounded-full text-text-dark/50 hover:text-text-dark hover:bg-black/5 transition-colors disabled:opacity-50"
          >
            <FaTimes className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {(paymentMethod || "").toUpperCase() === "SPLIT" && (
            <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-purple-950 text-xs space-y-1">
              <p className="font-bold text-purple-900">
                Split Payment Order — Collect Remaining Balance via COD
              </p>
              <p>
                Paid Online (20%): <strong>₹{(advancePaidAmount || 0).toFixed(2)}</strong> ·{" "}
                Courier COD Collectable Amount:{" "}
                <strong className="text-purple-900 underline">
                  ₹{(codBalanceAmount || 0).toFixed(2)}
                </strong>
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-text-dark/70 uppercase tracking-wider mb-1.5">
              Shipping Provider / Courier Partner <span className="text-red-500">*</span>
            </label>
            <select
              value={selectedOption}
              onChange={(e) => {
                setSelectedOption(e.target.value);
                setError(null);
              }}
              disabled={submitting}
              className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
            >
              {SUGGESTED_SHIPPING_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </div>

          {selectedOption === "Other" && (
            <div>
              <label className="block text-xs font-bold text-text-dark/70 uppercase tracking-wider mb-1.5">
                Custom Courier Partner Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={customProvider}
                onChange={(e) => {
                  setCustomProvider(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. Shadowfax, Ecom Express"
                disabled={submitting}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-text-dark/70 uppercase tracking-wider mb-1.5">
              AWB / Tracking Number <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={awbNumber}
              onChange={(e) => {
                setAwbNumber(e.target.value);
                setError(null);
              }}
              placeholder="e.g. DLV1234567890"
              disabled={submitting}
              required
              className="w-full px-3.5 py-2.5 rounded-xl border border-text-dark/20 text-sm font-mono bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
            />
            <p className="text-[11px] text-text-dark/50 mt-1">
              Both courier partner and AWB number are required before marking an order as shipped.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-brand/10">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-text-dark/70 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-brand-secondary text-white hover:bg-brand-topbar transition-colors shadow-md flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <FaSpinner className="animate-spin w-3.5 h-3.5" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{isEditing ? "Update Shipping Details" : "Confirm Shipment"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
