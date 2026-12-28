"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ORDER_STATUSES, validateStatusTransition } from "../../src/lib/orderWorkflow";
import ShippingDetailsModal from "./ShippingDetailsModal";
import CancelOrderModal from "./CancelOrderModal";

interface UpdateOrderStatusProps {
  orderId: string;
  currentStatus: string;
  customerName?: string | null;
  shippingProvider?: string | null;
  awbNumber?: string | null;
  onRequestShipmentModal?: (orderId: string) => void;
  onRequestCancelModal?: (orderId: string) => void;
  onOrderUpdated?: (updatedOrder: Record<string, unknown>, message: string) => void;
  onError?: (message: string) => void;
}

export default function UpdateOrderStatus({
  orderId,
  currentStatus,
  customerName,
  shippingProvider,
  awbNumber,
  onRequestShipmentModal,
  onRequestCancelModal,
  onOrderUpdated,
  onError,
}: UpdateOrderStatusProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [fallbackShipmentOpen, setFallbackShipmentOpen] = useState(false);
  const [fallbackCancelOpen, setFallbackCancelOpen] = useState(false);

  const normalizedCurrent = currentStatus.toUpperCase();
  const isTerminal = normalizedCurrent === "DELIVERED" || normalizedCurrent === "CANCELLED";

  const handleUpdate = async (newStatus: string) => {
    if (newStatus === normalizedCurrent) return;

    const transition = validateStatusTransition(normalizedCurrent, newStatus, {
      allowTerminalOverride: true,
    });
    if (!transition.valid) {
      const msg = transition.reason || "Invalid status transition";
      if (onError) onError(msg);
      else alert(msg);
      return;
    }

    if (isTerminal) {
      const confirmed = window.confirm(
        `This order is currently marked as ${normalizedCurrent}. Change status to ${newStatus}?`
      );
      if (!confirmed) return;
    }

    if (newStatus === "SHIPPED") {
      if (onRequestShipmentModal) {
        onRequestShipmentModal(orderId);
      } else {
        setFallbackShipmentOpen(true);
      }
      return;
    }

    if (newStatus === "CANCELLED") {
      if (onRequestCancelModal) {
        onRequestCancelModal(orderId);
      } else {
        setFallbackCancelOpen(true);
      }
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      const data = await res.json();
      if (res.ok) {
        if (onOrderUpdated && data.order) {
          onOrderUpdated(data.order, `Order status updated to ${newStatus}`);
        } else {
          router.refresh();
        }
      } else {
        const msg = data.message || "Failed to update order status.";
        if (onError) onError(msg);
        else alert(msg);
      }
    } catch {
      const msg = "Network error while updating order status.";
      if (onError) onError(msg);
      else alert(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <select
        value={normalizedCurrent}
        onChange={(e) => handleUpdate(e.target.value)}
        disabled={loading}
        title={isTerminal ? `Order is ${normalizedCurrent} — select another status to revert` : "Update order status"}
        aria-label={`Order status for ${orderId}`}
        className="text-sm border border-foreground/20 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand bg-white disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {ORDER_STATUSES.map((s) => {
          const isCurrent = s === normalizedCurrent;
          const allowed =
            isCurrent ||
            validateStatusTransition(normalizedCurrent, s, { allowTerminalOverride: true }).valid;
          return (
            <option key={s} value={s} disabled={!allowed}>
              {s}
            </option>
          );
        })}
      </select>

      {!onRequestShipmentModal && (
        <ShippingDetailsModal
          isOpen={fallbackShipmentOpen}
          orderId={orderId}
          customerName={customerName}
          currentStatus={normalizedCurrent}
          initialProvider={shippingProvider}
          initialAwb={awbNumber}
          onClose={() => setFallbackShipmentOpen(false)}
          onSuccess={(updatedOrder, msg) => {
            if (onOrderUpdated) onOrderUpdated(updatedOrder, msg);
            else router.refresh();
          }}
        />
      )}

      {!onRequestCancelModal && (
        <CancelOrderModal
          isOpen={fallbackCancelOpen}
          orderId={orderId}
          customerName={customerName}
          onClose={() => setFallbackCancelOpen(false)}
          onSuccess={(updatedOrder, msg) => {
            if (onOrderUpdated) onOrderUpdated(updatedOrder, msg);
            else router.refresh();
          }}
        />
      )}
    </>
  );
}
