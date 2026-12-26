"use client";

import { useState, useEffect } from "react";
import { FaTimes, FaCheckCircle, FaExclamationTriangle, FaSpinner, FaTruck } from "react-icons/fa";
import {
  formatDisplayOrderId,
  OrderStatus,
  SUGGESTED_SHIPPING_PROVIDERS,
  validateOrderForBulkApprove,
  validateShippingDetails,
  validateStatusTransition,
} from "../../src/lib/orderWorkflow";
import { PRESET_CANCELLATION_REASONS } from "./CancelOrderModal";

export interface BulkOrderSummary {
  id: string;
  status: string;
  user: {
    name: string | null;
    email: string;
  };
  totalAmount: number;
}

interface BulkConfirmModalProps {
  isOpen: boolean;
  action: "APPROVE" | "STATUS_UPDATE";
  targetStatus: OrderStatus;
  selectedOrders: BulkOrderSummary[];
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (cancellationReason?: string | null) => void;
}

export function BulkConfirmModal({
  isOpen,
  action,
  targetStatus,
  selectedOrders,
  submitting,
  onCancel,
  onConfirm,
}: BulkConfirmModalProps) {
  const [cancelPreset, setCancelPreset] = useState<string>(PRESET_CANCELLATION_REASONS[0]);
  const [cancelNote, setCancelNote] = useState<string>("");

  useEffect(() => {
    if (!isOpen) return;
    setCancelPreset(PRESET_CANCELLATION_REASONS[0]);
    setCancelNote("");
  }, [isOpen, targetStatus]);
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onCancel();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const evaluations = selectedOrders.map((order) => {
    const check =
      action === "APPROVE"
        ? validateOrderForBulkApprove(order.status)
        : validateStatusTransition(order.status, targetStatus);
    return { order, valid: check.valid, reason: check.reason };
  });

  const eligible = evaluations.filter((e) => e.valid);
  const ineligible = evaluations.filter((e) => !e.valid);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-confirm-title"
      onClick={() => !submitting && onCancel()}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#121c16] rounded-3xl shadow-2xl border border-brand/15 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-brand-hero/60 border-b border-brand/10 flex items-center justify-between">
          <div>
            <h3 id="bulk-confirm-title" className="text-base font-heading font-bold text-brand-secondary">
              {action === "APPROVE" ? "Confirm Bulk Approval" : `Confirm Bulk Update to ${targetStatus}`}
            </h3>
            <p className="text-xs text-text-dark/60 mt-0.5">
              {selectedOrders.length} order{selectedOrders.length === 1 ? "" : "s"} selected
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Close confirmation dialog"
            className="p-2 rounded-full text-text-dark/50 hover:text-text-dark hover:bg-black/5 transition-colors"
          >
            <FaTimes className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                <FaCheckCircle /> Eligible
              </div>
              <p className="text-2xl font-bold mt-1">{eligible.length}</p>
              <p className="text-[11px] opacity-80">Will transition to {targetStatus}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                <FaExclamationTriangle /> Ineligible
              </div>
              <p className="text-2xl font-bold mt-1">{ineligible.length}</p>
              <p className="text-[11px] opacity-80">Will be skipped safely</p>
            </div>
          </div>

          {ineligible.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-900">
                Ineligible orders (will not be modified):
              </p>
              <ul className="space-y-1 max-h-36 overflow-y-auto text-xs text-amber-800">
                {ineligible.map(({ order, reason }) => (
                  <li key={order.id} className="flex items-start justify-between gap-2">
                    <span className="font-mono font-bold shrink-0">#{formatDisplayOrderId(order.id)}</span>
                    <span className="text-right">{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {eligible.length === 0 ? (
            <p className="text-xs text-red-600 font-semibold bg-red-50 border border-red-200 rounded-xl p-3">
              None of the selected orders are eligible for this action.
            </p>
          ) : (
            <p className="text-xs text-text-dark/70 leading-relaxed">
              This will update {eligible.length} eligible order{eligible.length === 1 ? "" : "s"} to{" "}
              <strong className="text-brand-secondary">{targetStatus}</strong> inside a database transaction.
              {targetStatus === "CANCELLED" ? " Cancelled orders cannot be reopened later." : ""}
            </p>
          )}

          {targetStatus === "CANCELLED" && eligible.length > 0 && (
            <div className="p-4 rounded-2xl bg-red-50/70 dark:bg-red-950/30 border border-red-200/80 dark:border-red-900/50 space-y-3">
              <div>
                <label
                  htmlFor="bulk-cancel-preset"
                  className="block text-xs font-bold text-red-900 dark:text-red-300 mb-1"
                >
                  Cancellation Reason (included in customer emails)
                </label>
                <select
                  id="bulk-cancel-preset"
                  value={cancelPreset}
                  onChange={(e) => setCancelPreset(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-xs bg-white dark:bg-[#0b130e] text-text-dark dark:text-white"
                >
                  {PRESET_CANCELLATION_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <input
                  type="text"
                  maxLength={350}
                  value={cancelNote}
                  onChange={(e) => setCancelNote(e.target.value)}
                  placeholder={
                    cancelPreset === "Other (custom reason)"
                      ? "Enter custom cancellation reason..."
                      : "Optional additional note..."
                  }
                  className="w-full px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-xs bg-white dark:bg-[#0b130e] text-text-dark dark:text-white"
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-gray-50/60 border-t border-brand/10 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="px-4 py-2 rounded-xl text-xs font-bold text-text-dark/70 hover:bg-gray-200/70 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (targetStatus !== "CANCELLED") {
                onConfirm();
                return;
              }
              const trimmed = cancelNote.trim();
              const isNoReason =
                cancelPreset === "No specific reason (send standard cancellation notice)";
              const isCustom = cancelPreset === "Other (custom reason)";
              const resolved = isNoReason || isCustom
                ? trimmed || null
                : trimmed
                ? `${cancelPreset} — ${trimmed}`
                : cancelPreset;
              onConfirm(resolved);
            }}
            disabled={
              submitting ||
              eligible.length === 0 ||
              (targetStatus === "CANCELLED" &&
                cancelPreset === "Other (custom reason)" &&
                !cancelNote.trim())
            }
            className="px-5 py-2 rounded-xl text-xs font-bold bg-brand-secondary text-white hover:bg-brand-topbar transition-colors shadow flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <FaSpinner className="animate-spin w-3.5 h-3.5" />
                <span>Updating...</span>
              </>
            ) : (
              <span>Confirm ({eligible.length})</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

interface BulkShipmentModalProps {
  isOpen: boolean;
  selectedOrders: BulkOrderSummary[];
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (shipments: Record<string, { shippingProvider: string; awbNumber: string }>) => void;
}

interface RowShipmentState {
  selectedOption: string;
  customProvider: string;
  awbNumber: string;
}

const KNOWN_PROVIDERS = SUGGESTED_SHIPPING_PROVIDERS.filter((p) => p !== "Other");

export function BulkShipmentModal({
  isOpen,
  selectedOrders,
  submitting,
  onCancel,
  onConfirm,
}: BulkShipmentModalProps) {
  const [rows, setRows] = useState<Record<string, RowShipmentState>>({});
  const [bulkProviderOption, setBulkProviderOption] = useState<string>("Delhivery");
  const [bulkCustomProvider, setBulkCustomProvider] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const evaluations = selectedOrders.map((order) => ({
    order,
    ...validateStatusTransition(order.status, "SHIPPED"),
  }));
  const eligible = evaluations.filter((e) => e.valid);
  const ineligible = evaluations.filter((e) => !e.valid);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const initialRows: Record<string, RowShipmentState> = {};
    for (const order of selectedOrders) {
      initialRows[order.id] = {
        selectedOption: "Delhivery",
        customProvider: "",
        awbNumber: "",
      };
    }
    setRows(initialRows);
  }, [isOpen, selectedOrders]);

  if (!isOpen) return null;

  const applyCourierToAll = () => {
    setRows((prev) => {
      const next = { ...prev };
      for (const { order } of eligible) {
        next[order.id] = {
          ...(next[order.id] || { awbNumber: "" }),
          selectedOption: bulkProviderOption,
          customProvider: bulkCustomProvider,
        };
      }
      return next;
    });
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (eligible.length === 0) {
      setError("No eligible orders selected for shipment.");
      return;
    }

    const payload: Record<string, { shippingProvider: string; awbNumber: string }> = {};
    const seenAwbs = new Map<string, string>();

    for (const { order } of eligible) {
      const row = rows[order.id] || { selectedOption: "Delhivery", customProvider: "", awbNumber: "" };
      const provider = row.selectedOption === "Other" ? row.customProvider : row.selectedOption;
      const check = validateShippingDetails(provider, row.awbNumber);
      const displayId = formatDisplayOrderId(order.id);

      if (!check.valid) {
        setError(`Order #${displayId}: ${check.error}`);
        return;
      }

      const normalizedAwb = check.awbNumber!.toLowerCase();
      const existingOwner = seenAwbs.get(normalizedAwb);
      if (existingOwner) {
        setError(
          `Duplicate AWB "${check.awbNumber}" used on #${existingOwner} and #${displayId}. Each order must have a unique AWB number.`
        );
        return;
      }

      seenAwbs.set(normalizedAwb, displayId);
      payload[order.id] = {
        shippingProvider: check.shippingProvider!,
        awbNumber: check.awbNumber!,
      };
    }

    onConfirm(payload);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-shipment-title"
      onClick={() => !submitting && onCancel()}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#121c16] rounded-3xl shadow-2xl border border-brand/15 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-brand-hero/60 border-b border-brand/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-blue-100 text-blue-700">
              <FaTruck className="w-4 h-4" />
            </span>
            <div>
              <h3 id="bulk-shipment-title" className="text-base font-heading font-bold text-brand-secondary">
                Bulk Shipment Details ({eligible.length} Eligible)
              </h3>
              <p className="text-xs text-text-dark/60">
                Enter courier partner and a unique AWB number for each order.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Close bulk shipment modal"
            className="p-2 rounded-full text-text-dark/50 hover:text-text-dark hover:bg-black/5 transition-colors"
          >
            <FaTimes className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}

            {eligible.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-brand-hero/40 border border-brand/10 flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-bold text-text-dark/70">Set courier for all:</span>
                <select
                  value={bulkProviderOption}
                  onChange={(e) => setBulkProviderOption(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-text-dark/20 text-xs bg-white"
                >
                  {SUGGESTED_SHIPPING_PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {bulkProviderOption === "Other" && (
                  <input
                    type="text"
                    placeholder="Courier name"
                    value={bulkCustomProvider}
                    onChange={(e) => setBulkCustomProvider(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-text-dark/20 text-xs bg-white w-36"
                  />
                )}
                <button
                  type="button"
                  onClick={applyCourierToAll}
                  className="px-3 py-1.5 rounded-lg bg-brand-secondary text-white text-xs font-bold hover:bg-brand-topbar transition-colors"
                >
                  Apply to All
                </button>
              </div>
            )}

            <div className="space-y-3">
              {eligible.map(({ order }) => {
                const row = rows[order.id] || {
                  selectedOption: "Delhivery",
                  customProvider: "",
                  awbNumber: "",
                };
                return (
                  <div
                    key={order.id}
                    className="p-4 rounded-2xl border border-brand/10 bg-white dark:bg-[#0b130e]/40 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-xs text-text-dark">
                          #{formatDisplayOrderId(order.id)}
                        </span>
                        <span className="text-xs text-text-dark/60 ml-2">
                          {order.user.name || order.user.email}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800">
                        {order.status} → SHIPPED
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-text-dark/60 mb-1">
                          Courier Partner *
                        </label>
                        <select
                          value={
                            (KNOWN_PROVIDERS as readonly string[]).includes(row.selectedOption)
                              ? row.selectedOption
                              : "Other"
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) => ({
                              ...prev,
                              [order.id]: { ...row, selectedOption: val },
                            }));
                            setError(null);
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-text-dark/20 text-xs bg-white"
                        >
                          {SUGGESTED_SHIPPING_PROVIDERS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        {row.selectedOption === "Other" && (
                          <input
                            type="text"
                            placeholder="Enter courier name"
                            value={row.customProvider}
                            onChange={(e) =>
                              setRows((prev) => ({
                                ...prev,
                                [order.id]: { ...row, customProvider: e.target.value },
                              }))
                            }
                            className="mt-2 w-full px-3 py-2 rounded-xl border border-text-dark/20 text-xs bg-white"
                            required
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-text-dark/60 mb-1">
                          Unique AWB Number *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. DLV987654321"
                          value={row.awbNumber}
                          onChange={(e) => {
                            setRows((prev) => ({
                              ...prev,
                              [order.id]: { ...row, awbNumber: e.target.value },
                            }));
                            setError(null);
                          }}
                          required
                          className="w-full px-3 py-2 rounded-xl border border-text-dark/20 text-xs font-mono bg-white"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {ineligible.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-1.5">
                <p className="text-xs font-bold text-amber-900">
                  Skipped ({ineligible.length} ineligible order{ineligible.length === 1 ? "" : "s"}):
                </p>
                {ineligible.map(({ order, reason }) => (
                  <div key={order.id} className="flex justify-between text-xs text-amber-800 gap-2">
                    <span className="font-mono font-bold">#{formatDisplayOrderId(order.id)}</span>
                    <span className="text-right">{reason}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-gray-50/60 border-t border-brand/10 flex justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-text-dark/70 hover:bg-gray-200/70 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || eligible.length === 0}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-brand-secondary text-white hover:bg-brand-topbar transition-colors shadow flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <FaSpinner className="animate-spin w-3.5 h-3.5" />
                  <span>Confirming Shipments...</span>
                </>
              ) : (
                <span>Ship {eligible.length} Order{eligible.length === 1 ? "" : "s"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
