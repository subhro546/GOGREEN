/* eslint-disable @next/next/no-img-element */
"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import {
  FaCheckCircle,
  FaExclamationCircle,
  FaPrint,
  FaSearch,
  FaSpinner,
  FaTimes,
  FaTruck,
  FaExternalLinkAlt,
  FaEdit,
  FaSearchPlus,
  FaSearchMinus,
  FaChevronLeft,
  FaChevronRight,
} from "react-icons/fa";
import UpdateOrderStatus from "./UpdateOrderStatus";
import ShippingDetailsModal from "./ShippingDetailsModal";
import CancelOrderModal from "./CancelOrderModal";
import { BulkConfirmModal, BulkShipmentModal } from "./BulkOrderModals";
import CopyTrackingButton from "../CopyTrackingButton";
import {
  formatDisplayOrderId,
  getCourierTrackingUrl,
  ORDER_STATUSES,
  OrderStatus,
} from "../../src/lib/orderWorkflow";
import {
  buildPrintInvoicesDocument,
  validateOrderForInvoice,
} from "../../src/lib/invoiceGenerator";
import type { BulkOrderActionResult } from "../../src/services/AdminOrderService";

interface OrderItem {
  id: string;
  price: number;
  quantity: number;
  isFreeGift?: boolean;
  product: {
    name: string;
    description: string;
    images: string;
    sku?: string | null;
    weight?: number | null;
    plantHeight?: number | null;
    plantAge?: number | null;
    potIncluded?: string;
    isIndoor: boolean;
    mrp?: number | null;
    shippingCharge?: number | null;
    returnable: boolean;
    sellWithCod: boolean;
    plantType?: string | null;
    maintenance: string;
    length?: number | null;
    width?: number | null;
    height?: number | null;
    isSeed: boolean;
  };
}

interface Order {
  id: string;
  userId: string;
  user: {
    name: string | null;
    email: string;
  };
  totalAmount: number;
  discount: number;
  subtotalAmount?: number | null;
  promoDiscount?: number;
  couponDiscount?: number;
  couponCode?: string | null;
  shippingAmount?: number;
  shippingDiscount?: number;
  codFee?: number;
  advancePaidAmount?: number;
  codBalanceAmount?: number;
  freePlantProductId?: string | null;
  freePlantName?: string | null;
  paymentMethod?: string;
  paymentStatus?: string;
  guestPhone?: string | null;
  customerName?: string | null;
  status: string;
  shippingAddress: string;
  razorpayOrderId: string | null;
  razorpayPaymentId?: string | null;
  shippingProvider?: string | null;
  awbNumber?: string | null;
  shippedAt?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
}

interface ToastMessage {
  type: "success" | "error";
  text: string;
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  PENDING: "bg-yellow-100 text-yellow-800 border border-yellow-200",
  APPROVED: "bg-indigo-100 text-indigo-700 border border-indigo-200",
  PAID: "bg-emerald-100 text-emerald-800 border border-emerald-200",
  SHIPPED: "bg-blue-100 text-blue-800 border border-blue-200",
  DELIVERED: "bg-brand-secondary text-white",
  CANCELLED: "bg-red-100 text-red-700 border border-red-200",
};

function printHtmlDocument(html: string): boolean {
  const printWindow = window.open("", "_blank");
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    return true;
  }

  // Fallback to hidden iframe if browser popup blocker prevented window.open
  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return false;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 60_000);
    return true;
  } catch {
    return false;
  }
}

export default function OrdersTable({ initialOrders }: { initialOrders: Order[] }) {
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});
  const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({});
  const [zoomedProductMedia, setZoomedProductMedia] = useState<{
    productName: string;
    sku?: string | null;
    images: string[];
    activeIndex: number;
    deepZoom: boolean;
  } | null>(null);
  const [mounted, setMounted] = useState(false);

  const openImageZoom = (
    images: string[],
    index: number,
    productName: string,
    sku?: string | null
  ) => {
    const validImages = images.length > 0 ? images : [];
    if (validImages.length === 0) return;
    setZoomedProductMedia({
      productName,
      sku,
      images: validImages,
      activeIndex: Math.min(Math.max(0, index), validImages.length - 1),
      deepZoom: false,
    });
  };

  useEffect(() => {
    if (!zoomedProductMedia) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setZoomedProductMedia(null);
      } else if (e.key === "ArrowRight" && zoomedProductMedia.images.length > 1) {
        setZoomedProductMedia((prev) =>
          prev
            ? {
                ...prev,
                activeIndex: (prev.activeIndex + 1) % prev.images.length,
                deepZoom: false,
              }
            : null
        );
      } else if (e.key === "ArrowLeft" && zoomedProductMedia.images.length > 1) {
        setZoomedProductMedia((prev) =>
          prev
            ? {
                ...prev,
                activeIndex:
                  (prev.activeIndex - 1 + prev.images.length) % prev.images.length,
                deepZoom: false,
              }
            : null
        );
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [zoomedProductMedia]);

  // Filter & Pagination states
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Selection & Bulk Actions states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStatusTarget, setBulkStatusTarget] = useState<OrderStatus>("APPROVED");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [generatingInvoices, setGeneratingInvoices] = useState(false);
  const [bulkConfirmState, setBulkConfirmState] = useState<{
    isOpen: boolean;
    action: "APPROVE" | "STATUS_UPDATE";
    targetStatus: OrderStatus;
  }>({ isOpen: false, action: "APPROVE", targetStatus: "APPROVED" });
  const [bulkShipmentOpen, setBulkShipmentOpen] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkOrderActionResult | null>(null);
  const [invoiceErrors, setInvoiceErrors] = useState<{ orderId: string; reason: string }[]>([]);

  // Single Shipment & Cancel Modal states
  const [shipmentModalOrder, setShipmentModalOrder] = useState<Order | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const masterCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOrders(initialOrders);
  }, [initialOrders]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = (type: "success" | "error", text: string) => {
    setToast({ type, text });
  };

  // Filtered & paginated orders
  const filteredOrders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "ALL" && order.status.toUpperCase() !== statusFilter) {
        return false;
      }
      if (paymentFilter !== "ALL") {
        const pm =
          order.paymentMethod?.toUpperCase() === "SPLIT"
            ? "SPLIT"
            : order.paymentMethod?.toUpperCase() === "COD" ||
              order.razorpayOrderId?.startsWith("cod_")
            ? "COD"
            : "PREPAID";
        if (pm !== paymentFilter) {
          return false;
        }
      }
      if (!query) return true;
      const displayId = formatDisplayOrderId(order.id).toLowerCase();
      return (
        displayId.includes(query) ||
        order.id.toLowerCase().includes(query) ||
        (order.customerName || "").toLowerCase().includes(query) ||
        (order.user.name || "").toLowerCase().includes(query) ||
        order.user.email.toLowerCase().includes(query) ||
        (order.guestPhone || "").toLowerCase().includes(query) ||
        (order.paymentMethod || "").toLowerCase().includes(query) ||
        (order.awbNumber || "").toLowerCase().includes(query) ||
        (order.shippingProvider || "").toLowerCase().includes(query)
      );
    });
  }, [orders, searchQuery, statusFilter, paymentFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const currentPageOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, safePage, pageSize]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedSet.has(o.id)),
    [orders, selectedSet]
  );

  const pageOrderIds = useMemo(() => currentPageOrders.map((o) => o.id), [currentPageOrders]);
  const allOnPageSelected =
    pageOrderIds.length > 0 && pageOrderIds.every((id) => selectedSet.has(id));
  const someOnPageSelected =
    pageOrderIds.some((id) => selectedSet.has(id)) && !allOnPageSelected;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someOnPageSelected;
    }
  }, [someOnPageSelected]);

  const toggleSelectOrder = (orderId: string) => {
    setSelectedIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageSet = new Set(pageOrderIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageOrderIds])));
    }
  };

  const toggleExpand = (orderId: string) => {
    setExpandedOrders((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  };

  const toggleProductExpand = (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedProducts((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const mergeUpdatedOrder = (updated: Record<string, unknown>) => {
    const updatedId = String(updated.id || "");
    if (!updatedId) return;
    setOrders((prev) =>
      prev.map((order) =>
        order.id === updatedId
          ? {
              ...order,
              status: typeof updated.status === "string" ? updated.status : order.status,
              shippingProvider:
                updated.shippingProvider !== undefined
                  ? (updated.shippingProvider as string | null)
                  : order.shippingProvider,
              awbNumber:
                updated.awbNumber !== undefined
                  ? (updated.awbNumber as string | null)
                  : order.awbNumber,
              shippedAt:
                updated.shippedAt !== undefined
                  ? (updated.shippedAt as string | null)
                  : order.shippedAt,
              cancellationReason:
                updated.cancellationReason !== undefined
                  ? (updated.cancellationReason as string | null)
                  : order.cancellationReason,
              updatedAt:
                typeof updated.updatedAt === "string" ? updated.updatedAt : new Date().toISOString(),
            }
          : order
      )
    );
  };

  const executeBulkAction = async (params: {
    action: "APPROVE" | "STATUS_UPDATE";
    targetStatus: OrderStatus;
    shipments?: Record<string, { shippingProvider: string; awbNumber: string }>;
    cancellationReason?: string | null;
  }) => {
    if (bulkSubmitting || selectedIds.length === 0) return;

    setBulkSubmitting(true);
    setBulkResult(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `bulk_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    try {
      const res = await fetch("/api/admin/orders/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: params.action,
          targetStatus: params.targetStatus,
          orderIds: selectedIds,
          shipments: params.shipments,
          cancellationReason: params.cancellationReason,
          idempotencyKey,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.message || "Bulk update failed");
        return;
      }

      const result = data as BulkOrderActionResult;
      if (Array.isArray(result.updatedOrders)) {
        for (const updated of result.updatedOrders) {
          mergeUpdatedOrder(updated);
        }
      }

      setBulkResult(result);
      setBulkConfirmState((prev) => ({ ...prev, isOpen: false }));
      setBulkShipmentOpen(false);
      setSelectedIds([]);

      if (result.updatedCount > 0 && result.failedCount === 0) {
        showToast(
          "success",
          `Successfully updated ${result.updatedCount} order${result.updatedCount === 1 ? "" : "s"} to ${result.targetStatus}`
        );
      } else if (result.updatedCount > 0 && result.failedCount > 0) {
        showToast(
          "success",
          `Updated ${result.updatedCount} order${result.updatedCount === 1 ? "" : "s"}; ${result.failedCount} skipped/failed.`
        );
      } else {
        showToast(
          "error",
          `No orders were updated (${result.failedCount} ineligible). See details below.`
        );
      }
    } catch {
      showToast("error", "Network error while performing bulk update.");
    } finally {
      setBulkSubmitting(false);
    }
  };

  const printReceipt = (order: Order) => {
    const check = validateOrderForInvoice(order);
    if (!check.valid) {
      showToast(
        "error",
        `Cannot generate invoice for #${formatDisplayOrderId(order.id)}: ${check.reason}`
      );
      return;
    }
    const { html } = buildPrintInvoicesDocument([order], window.location.origin);
    const printed = printHtmlDocument(html);
    if (!printed) {
      showToast("error", "Please allow popups to print invoices.");
    }
  };

  const handleBulkPrintInvoices = async () => {
    if (generatingInvoices || selectedOrders.length === 0) return;

    setGeneratingInvoices(true);
    setInvoiceErrors([]);

    try {
      const validOrders: Order[] = [];
      const errors: { orderId: string; reason: string }[] = [];

      // Validate in chunks so large batches do not freeze the browser main thread
      for (let i = 0; i < selectedOrders.length; i++) {
        const order = selectedOrders[i];
        const validation = validateOrderForInvoice(order);
        if (validation.valid) {
          validOrders.push(order);
        } else {
          errors.push({
            orderId: order.id,
            reason: validation.reason || "Order data incomplete",
          });
        }

        if ((i + 1) % 20 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      setInvoiceErrors(errors);

      if (validOrders.length === 0) {
        showToast("error", "None of the selected orders have valid data to generate invoices.");
        return;
      }

      // Yield once more before building combined multi-page HTML document
      await new Promise((resolve) => setTimeout(resolve, 0));
      const { html } = buildPrintInvoicesDocument(validOrders, window.location.origin);
      const printed = printHtmlDocument(html);

      if (!printed) {
        showToast("error", "Could not open print preview. Please allow popups in your browser.");
        return;
      }

      showToast(
        errors.length > 0 ? "error" : "success",
        errors.length > 0
          ? `Prepared ${validOrders.length} invoice(s); ${errors.length} failed validation.`
          : `Prepared ${validOrders.length} invoice${validOrders.length === 1 ? "" : "s"} for A4 printing.`
      );
    } catch {
      showToast("error", "Failed to generate bulk invoices.");
    } finally {
      setGeneratingInvoices(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed top-5 right-5 z-50 max-w-md px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-3 animate-fade-in ${
            toast.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          {toast.type === "success" ? (
            <FaCheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <FaExclamationCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span className="text-xs font-semibold flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-current opacity-60 hover:opacity-100"
          >
            <FaTimes className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search, Filter & Master Selection Controls */}
      <div className="bg-white rounded-3xl border border-brand/10 shadow-sm p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <FaSearch className="w-3.5 h-3.5 text-text-dark/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search by Order ID, customer, email, courier or AWB..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-text-dark/15 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-secondary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter orders by status"
              className="px-3 py-2 rounded-xl border border-text-dark/15 text-xs font-semibold bg-white"
            >
              <option value="ALL">All Statuses ({orders.length})</option>
              {ORDER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st} ({orders.filter((o) => o.status.toUpperCase() === st).length})
                </option>
              ))}
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter orders by payment method"
              className="px-3 py-2 rounded-xl border border-text-dark/15 text-xs font-semibold bg-white"
            >
              <option value="ALL">All Payments ({orders.length})</option>
              <option value="PREPAID">
                Prepaid ({orders.filter((o) => o.paymentMethod?.toUpperCase() === "PREPAID" && !o.razorpayOrderId?.startsWith("cod_")).length})
              </option>
              <option value="SPLIT">
                Split 20% + COD ({orders.filter((o) => o.paymentMethod?.toUpperCase() === "SPLIT").length})
              </option>
              <option value="COD">
                COD ({orders.filter((o) => o.paymentMethod?.toUpperCase() === "COD" || o.razorpayOrderId?.startsWith("cod_")).length})
              </option>
            </select>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="Orders per page"
              className="px-3 py-2 rounded-xl border border-text-dark/15 text-xs font-semibold bg-white"
            >
              <option value={10}>10 / page</option>
              <option value={20}>20 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>

        {/* Master Checkbox Row */}
        {currentPageOrders.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-brand/5 text-xs">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-semibold text-text-dark/80">
              <input
                ref={masterCheckboxRef}
                type="checkbox"
                checked={allOnPageSelected}
                onChange={toggleSelectAllOnPage}
                aria-label="Select all orders on current page"
                className="w-4 h-4 rounded border-gray-300 text-brand-secondary focus:ring-brand-secondary cursor-pointer"
              />
              <span>Select all on this page ({currentPageOrders.length})</span>
            </label>

            <div className="flex items-center gap-3 text-text-dark/60">
              {selectedIds.length > 0 && (
                <span className="font-bold text-brand-secondary">
                  {selectedIds.length} order{selectedIds.length === 1 ? "" : "s"} selected
                </span>
              )}
              <span>
                Showing {(safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filteredOrders.length)} of {filteredOrders.length}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bulk-Actions Toolbar (visible when 1+ orders selected) */}
      {selectedIds.length > 0 && (
        <div className="sticky top-3 z-30 bg-white/95 backdrop-blur-md rounded-2xl border-2 border-brand-secondary/30 shadow-lg p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-3">
            <span className="px-3 py-1 rounded-full bg-brand-secondary text-white text-xs font-bold">
              {selectedIds.length} Selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-semibold text-text-dark/60 hover:text-text-dark underline"
            >
              Clear selection
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Bulk Approve */}
            <button
              type="button"
              onClick={() =>
                setBulkConfirmState({
                  isOpen: true,
                  action: "APPROVE",
                  targetStatus: "APPROVED",
                })
              }
              disabled={bulkSubmitting || generatingInvoices}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-sm disabled:opacity-50"
            >
              Bulk Approve
            </button>

            {/* Bulk Status Update */}
            <div className="flex items-center gap-1.5 bg-brand-hero/60 p-1 rounded-xl border border-brand/10">
              <select
                value={bulkStatusTarget}
                onChange={(e) => setBulkStatusTarget(e.target.value as OrderStatus)}
                aria-label="Bulk status target"
                disabled={bulkSubmitting}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white border border-brand/10"
              >
                {ORDER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (bulkStatusTarget === "SHIPPED") {
                    setBulkShipmentOpen(true);
                  } else {
                    setBulkConfirmState({
                      isOpen: true,
                      action: "STATUS_UPDATE",
                      targetStatus: bulkStatusTarget,
                    });
                  }
                }}
                disabled={bulkSubmitting || generatingInvoices}
                className="px-3 py-1.5 rounded-lg bg-brand-secondary hover:bg-brand-topbar text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                Apply Status
              </button>
            </div>

            {/* Print Invoices */}
            <button
              type="button"
              onClick={handleBulkPrintInvoices}
              disabled={generatingInvoices || bulkSubmitting}
              className="px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
            >
              {generatingInvoices ? (
                <>
                  <FaSpinner className="animate-spin w-3.5 h-3.5" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <FaPrint className="w-3.5 h-3.5" />
                  <span>Print Invoices ({selectedIds.length})</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Bulk Update Feedback Panel */}
      {bulkResult && (
        <div className="bg-white rounded-2xl border border-brand/15 shadow-sm p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-text-dark">
              Bulk Operation Summary ({bulkResult.updatedCount} updated, {bulkResult.failedCount} failed)
            </h4>
            <button
              type="button"
              onClick={() => setBulkResult(null)}
              aria-label="Close summary"
              className="p-1 text-text-dark/50 hover:text-text-dark"
            >
              <FaTimes className="w-4 h-4" />
            </button>
          </div>

          {bulkResult.succeeded.length > 0 && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <strong>Updated ({bulkResult.succeeded.length}):</strong>{" "}
              {bulkResult.succeeded.map((s) => `#${s.displayOrderId}`).join(", ")} →{" "}
              <span className="font-bold">{bulkResult.targetStatus}</span>
            </div>
          )}

          {bulkResult.failed.length > 0 && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-1.5">
              <p className="font-bold">Failed / Skipped ({bulkResult.failed.length}):</p>
              <ul className="space-y-1">
                {bulkResult.failed.map((f) => (
                  <li key={f.orderId} className="flex flex-wrap gap-1.5">
                    <span className="font-mono font-bold">#{f.displayOrderId}:</span>
                    <span>{f.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Invoice Generation Error Panel */}
      {invoiceErrors.length > 0 && (
        <div className="bg-red-50 rounded-2xl border border-red-200 p-4 space-y-2 text-xs text-red-900">
          <div className="flex items-center justify-between">
            <p className="font-bold">
              Some invoices could not be generated ({invoiceErrors.length}):
            </p>
            <button
              type="button"
              onClick={() => setInvoiceErrors([])}
              aria-label="Dismiss invoice errors"
              className="text-red-700 hover:text-red-900"
            >
              <FaTimes className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="space-y-1">
            {invoiceErrors.map((err) => (
              <li key={err.orderId}>
                <span className="font-mono font-bold">#{formatDisplayOrderId(err.orderId)}:</span>{" "}
                {err.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Order Cards */}
      {currentPageOrders.length === 0 ? (
        <div className="p-12 text-center text-text-dark/50 bg-white rounded-3xl border border-brand/5 shadow-sm">
          <span className="text-4xl mb-3 block">📦</span>
          <h3 className="text-lg font-bold text-brand-secondary">No customer orders found</h3>
          <p className="text-xs text-text-dark/40 mt-1">
            {orders.length > 0
              ? "Try adjusting your search query or status filter."
              : "Orders will appear here as customers complete checkout."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {currentPageOrders.map((order) => {
            const isExpanded = !!expandedOrders[order.id];
            const isSelected = selectedSet.has(order.id);
            const trackingUrl = getCourierTrackingUrl(order.shippingProvider, order.awbNumber);
            const displayId = formatDisplayOrderId(order.id);

            return (
              <div
                key={order.id}
                className={`bg-white rounded-3xl border transition-all duration-300 overflow-hidden shadow-sm hover:shadow-md ${
                  isSelected
                    ? "border-brand-secondary ring-2 ring-brand-secondary/20"
                    : isExpanded
                    ? "border-brand/15 ring-2 ring-brand-secondary/15"
                    : "border-brand/10"
                }`}
              >
                {/* Card Header Info */}
                <div
                  onClick={() => toggleExpand(order.id)}
                  className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer hover:bg-brand-hero/20 transition-all select-none"
                >
                  <div className="flex items-center gap-3">
                    {/* Row Checkbox */}
                    <div onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOrder(order.id)}
                        aria-label={`Select order #${displayId}`}
                        className="w-4 h-4 rounded border-gray-300 text-brand-secondary focus:ring-brand-secondary cursor-pointer"
                      />
                    </div>

                    <span className="text-text-dark/50 shrink-0">
                      {isExpanded ? (
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-brand-secondary" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z" clipRule="evenodd" />
                        </svg>
                      ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-text-dark/40" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      )}
                    </span>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-mono font-bold text-sm text-text-dark">
                          ORDER: #{displayId}
                        </h4>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-black rounded ${
                            order.paymentMethod === "SPLIT"
                              ? "bg-purple-100 text-purple-800 border border-purple-200"
                              : order.paymentMethod === "COD" || order.razorpayOrderId?.startsWith("cod_")
                              ? "bg-amber-100 text-amber-800 border border-amber-200"
                              : "bg-blue-100 text-blue-800 border border-blue-200"
                          }`}
                        >
                          {order.paymentMethod === "SPLIT"
                            ? "SPLIT (20% + COD)"
                            : order.paymentMethod === "COD" || order.razorpayOrderId?.startsWith("cod_")
                            ? "COD"
                            : "PREPAID"}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-black rounded ${
                            (order.paymentStatus || "").toUpperCase() === "PAID"
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                              : (order.paymentStatus || "").toUpperCase() === "PARTIALLY_PAID"
                              ? "bg-purple-50 text-purple-800 border border-purple-200"
                              : (order.paymentStatus || "").toUpperCase() === "CANCELLED"
                              ? "bg-red-100 text-red-700 border border-red-200"
                              : "bg-yellow-100 text-yellow-800 border border-yellow-200"
                          }`}
                        >
                          {order.paymentMethod === "SPLIT" &&
                          (order.paymentStatus || "").toUpperCase() === "PARTIALLY_PAID"
                            ? "20% PAID • COD DUE"
                            : order.paymentStatus ||
                              (order.razorpayOrderId?.startsWith("cod_") ? "UNPAID" : "PAID")}
                        </span>
                        {order.shippingProvider && order.awbNumber && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                            {order.shippingProvider} • {order.awbNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-text-dark/50 mt-0.5">
                        {mounted ? new Date(order.createdAt).toLocaleString() : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-x-6 gap-y-3">
                    {/* Customer details info */}
                    <div className="min-w-[150px]">
                      <p className="font-bold text-xs sm:text-sm text-text-dark">
                        {order.customerName || order.user.name || "Guest"}
                      </p>
                      <p className="text-[10px] sm:text-xs text-text-dark/50">
                        {order.user.email.endsWith("@guest.gogreen.local")
                          ? `Guest • ${order.guestPhone || "Verified Phone"}`
                          : order.user.email}
                      </p>
                    </div>

                    {/* Status Badge */}
                    <span
                      className={`px-3 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase shrink-0 ${
                        STATUS_BADGE_CLASSES[order.status.toUpperCase()] || "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {order.status}
                    </span>

                    {/* Total amount (+ Split breakdown badge if Split Payment) */}
                    <div className="min-w-[95px] text-right">
                      <span className="font-bold text-sm sm:text-base text-brand-secondary block">
                        ₹{order.totalAmount.toFixed(2)}
                      </span>
                      {order.paymentMethod === "SPLIT" && (
                        <span className="text-[10px] font-bold text-purple-800 block leading-tight">
                          Collect COD: ₹{(order.codBalanceAmount || 0).toFixed(2)}
                        </span>
                      )}
                    </div>

                    {/* Inline update action dropdown */}
                    <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                      <UpdateOrderStatus
                        orderId={order.id}
                        currentStatus={order.status}
                        customerName={order.customerName || order.user.name}
                        shippingProvider={order.shippingProvider}
                        awbNumber={order.awbNumber}
                        onRequestShipmentModal={() => setShipmentModalOrder(order)}
                        onRequestCancelModal={() => setCancelModalOrder(order)}
                        onOrderUpdated={(updatedOrder, message) => {
                          mergeUpdatedOrder(updatedOrder);
                          showToast("success", message);
                        }}
                        onError={(msg) => showToast("error", msg)}
                      />
                    </div>
                  </div>
                </div>

                {/* Vertically Stacked Order details */}
                {isExpanded && (
                  <div className="p-6 bg-brand-hero/10 border-t border-brand/5 space-y-6 text-sm">
                    {/* Cancellation Reason Banner (shown on cancelled orders) */}
                    {order.status.toUpperCase() === "CANCELLED" && (
                      <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/50 space-y-1">
                        <p className="text-xs font-extrabold uppercase tracking-wider text-red-800 dark:text-red-300">
                          Order Cancelled — Reason Recorded
                        </p>
                        <p className="text-xs sm:text-sm text-red-900 dark:text-red-200 leading-relaxed">
                          {order.cancellationReason || "No specific cancellation reason was recorded."}
                        </p>
                      </div>
                    )}

                    {/* Shipment & Tracking Info Section */}
                    {(order.shippingProvider || order.awbNumber || order.status.toUpperCase() === "SHIPPED") && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand/5 pb-2">
                          <h5 className="font-heading font-bold text-brand-secondary text-base flex items-center gap-2">
                            <FaTruck className="h-4 w-4 text-blue-600" />
                            Shipment &amp; Courier Tracking Details
                          </h5>
                          {order.status.toUpperCase() === "SHIPPED" && (
                            <button
                              type="button"
                              onClick={() => setShipmentModalOrder(order)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-colors"
                            >
                              <FaEdit className="w-3 h-3" />
                              <span>Edit Shipping Details</span>
                            </button>
                          )}
                        </div>

                        <div className="bg-white p-4 rounded-2xl border border-blue-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1 text-xs">
                            <p>
                              <strong className="text-text-dark/70">Courier Partner:</strong>{" "}
                              <span className="font-bold text-text-dark">
                                {order.shippingProvider || "Not specified"}
                              </span>
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-text-dark/70">AWB / Tracking No:</strong>
                              <span className="font-mono font-bold text-text-dark bg-brand-hero/50 px-2 py-0.5 rounded border border-brand/10">
                                {order.awbNumber || "Not specified"}
                              </span>
                              {order.awbNumber && <CopyTrackingButton awbNumber={order.awbNumber} />}
                            </div>
                            {order.shippedAt && mounted && (
                              <p className="text-text-dark/50">
                                <strong>Shipped At:</strong>{" "}
                                {new Date(order.shippedAt).toLocaleString()}
                              </p>
                            )}
                          </div>

                          {trackingUrl && (
                            <a
                              href={trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-sm shrink-0 self-start sm:self-center"
                            >
                              <span>Track Shipment</span>
                              <FaExternalLinkAlt className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Stacked Row 1: Shipping & Customer Details */}
                    <div className="space-y-3">
                      <h5 className="font-heading font-bold text-brand-secondary text-base flex items-center gap-2 border-b border-brand/5 pb-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                        Shipping &amp; Customer Address details
                      </h5>
                      <div className="space-y-2 text-text-dark/80 bg-white p-4 rounded-2xl border border-brand/5 shadow-sm">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <p><strong>Customer Name:</strong> {order.user.name || "Guest"}</p>
                          <p><strong>Email Address:</strong> {order.user.email}</p>
                        </div>
                        <div className="pt-2 border-t border-brand/5">
                          <p className="text-xs font-bold text-text-dark/50">Full Shipping Address:</p>
                          <p className="mt-1 bg-brand-hero/30 p-3.5 rounded-xl font-sans text-xs whitespace-pre-wrap leading-relaxed select-text border border-brand/5 text-text-dark/80">
                            {order.shippingAddress || "Not provided"}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Stacked Row 2: Ordered Items List & Product Details Accordion */}
                    <div className="space-y-3">
                      <h5 className="font-heading font-bold text-brand-secondary text-base flex items-center gap-2 border-b border-brand/5 pb-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                        </svg>
                        Order Items Summary (Click product row to toggle full details)
                      </h5>

                      <div className="space-y-3">
                        {order.items.map((item) => {
                          const parsedImages = (() => {
                            try {
                              const parsed = JSON.parse(item.product.images);
                              return Array.isArray(parsed) ? parsed : [];
                            } catch {
                              return [];
                            }
                          })();
                          const firstImg =
                            parsedImages[0] ||
                            "https://images.unsplash.com/photo-1502082553048-f009c37129b9?auto=format&fit=crop&w=500&q=80";
                          const galleryImages = parsedImages.length > 0 ? parsedImages : [firstImg];
                          const isProductExpanded = !!expandedProducts[item.id];

                          return (
                            <div
                              key={item.id}
                              className={`border rounded-2xl overflow-hidden bg-white shadow-sm transition-all duration-300 ${
                                isProductExpanded
                                  ? "ring-2 ring-brand-secondary/10 border-brand-secondary/25"
                                  : "border-brand/5"
                              }`}
                            >
                              {/* Expandable Product Header Row */}
                              <div
                                onClick={(e) => toggleProductExpand(item.id, e)}
                                className="flex gap-4 p-4 items-center cursor-pointer hover:bg-brand-hero/25 transition-all select-none"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openImageZoom(galleryImages, 0, item.product.name, item.product.sku);
                                  }}
                                  aria-label={`Zoom image of ${item.product.name}`}
                                  title="Click to view zoomed product photo"
                                  className="group relative w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-brand/15 bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary cursor-zoom-in"
                                >
                                  <img
                                    src={firstImg}
                                    alt={item.product.name}
                                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-110"
                                  />
                                  <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                                    <FaSearchPlus className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                                  </span>
                                </button>

                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <h6 className="font-bold text-text-dark text-xs sm:text-sm truncate">{item.product.name}</h6>
                                    {item.isFreeGift && (
                                      <span className="px-1.5 py-0.5 text-[9px] font-black rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        FREE GIFT
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-text-dark/50 mt-1 font-mono">
                                    {item.product.sku ? `SKU: ${item.product.sku}` : "No SKU"} |{" "}
                                    {item.product.weight ? `Weight: ${item.product.weight} kg` : "No Weight"}
                                  </p>
                                </div>

                                <div className="text-right shrink-0 mr-2">
                                  <p className="font-bold text-brand-secondary text-xs sm:text-sm">
                                    {item.isFreeGift ? "FREE" : `₹${(item.quantity * item.price).toFixed(2)}`}
                                  </p>
                                  <p className="text-[9px] text-text-dark/50">
                                    {item.quantity} × ₹{item.isFreeGift ? "0.00" : item.price.toFixed(2)}
                                  </p>
                                </div>

                                <span className="text-text-dark/40 shrink-0">
                                  {isProductExpanded ? (
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                      <path fillRule="evenodd" d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z" clipRule="evenodd" />
                                    </svg>
                                  ) : (
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                      <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
                                    </svg>
                                  )}
                                </span>
                              </div>

                              {isProductExpanded && (
                                <div className="p-5 border-t border-brand/5 bg-brand-hero/10 space-y-4 text-xs animate-fade-in">
                                  <div>
                                    <h6 className="font-bold text-text-dark mb-1">Product Description</h6>
                                    <p className="text-text-dark/70 leading-relaxed font-sans">{item.product.description}</p>
                                  </div>

                                  {parsedImages.length > 0 && (
                                    <div>
                                      <h6 className="font-bold text-text-dark mb-1.5">
                                        Product Photos ({parsedImages.length}) — Click any photo to zoom
                                      </h6>
                                      <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin">
                                        {parsedImages.map((imgUrl, i) => (
                                          <button
                                            key={i}
                                            type="button"
                                            onClick={() =>
                                              openImageZoom(
                                                parsedImages,
                                                i,
                                                item.product.name,
                                                item.product.sku
                                              )
                                            }
                                            aria-label={`Zoom ${item.product.name} photo ${i + 1}`}
                                            className="group relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-brand/15 hover:border-brand-secondary bg-white cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary"
                                          >
                                            <img
                                              src={imgUrl}
                                              alt={`${item.product.name} photo ${i + 1}`}
                                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-110"
                                            />
                                            <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                                              <FaSearchPlus className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  <div>
                                    <h6 className="font-bold text-text-dark mb-2">Technical Specifications</h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 bg-white p-4 rounded-xl border border-brand/5">
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">SKU</span>
                                        <span className="font-mono font-bold text-text-dark/80">{item.product.sku || "N/A"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Weight</span>
                                        <span className="font-bold text-text-dark/80">{item.product.weight ? `${item.product.weight} kg` : "N/A"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">MRP</span>
                                        <span className="font-bold text-text-dark/80">
                                          {item.product.mrp !== null && item.product.mrp !== undefined ? `₹${item.product.mrp.toFixed(2)}` : "N/A"}
                                        </span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Shipping Charge</span>
                                        <span className="font-bold text-text-dark/80">
                                          {item.product.shippingCharge !== null && item.product.shippingCharge !== undefined ? `₹${item.product.shippingCharge.toFixed(2)}` : "N/A"}
                                        </span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Plant Height</span>
                                        <span className="font-bold text-text-dark/80">{item.product.plantHeight ? `${item.product.plantHeight} inches` : "N/A"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Plant Age</span>
                                        <span className="font-bold text-text-dark/80">{item.product.plantAge ? `${item.product.plantAge} years` : "N/A"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Plant Type</span>
                                        <span className="font-bold text-text-dark/80">{item.product.plantType || "N/A"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Maintenance Level</span>
                                        <span className="font-bold text-text-dark/80">{item.product.maintenance}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Pot Option</span>
                                        <span className="font-bold text-text-dark/80">{item.product.potIncluded}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Return Policy</span>
                                        <span className="font-bold text-text-dark/80">{item.product.returnable ? "Returnable" : "Non-Returnable"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">COD Supported</span>
                                        <span className="font-bold text-text-dark/80">{item.product.sellWithCod ? "Yes" : "No"}</span>
                                      </div>
                                      <div className="flex justify-between border-b border-brand/5 pb-1">
                                        <span className="text-text-dark/50">Display</span>
                                        <span className="font-bold text-text-dark/80">{item.product.isIndoor ? "Indoor" : "Outdoor"}</span>
                                      </div>
                                      {(item.product.length || item.product.width || item.product.height) && (
                                        <div className="flex justify-between border-b border-brand/5 pb-1 sm:col-span-2">
                                          <span className="text-text-dark/50">Package Dimensions</span>
                                          <span className="font-bold text-text-dark/80">
                                            {item.product.length || 0} × {item.product.width || 0} × {item.product.height || 0} cm
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Order summary calculations */}
                      <div className="mt-4 bg-white p-5 rounded-2xl border border-brand/5 shadow-sm space-y-3">
                        <div className="flex flex-wrap justify-between gap-2 text-xs text-text-dark/60 pb-2 border-b border-brand/5">
                          <p>
                            <strong>Payment Info:</strong>{" "}
                            {order.paymentMethod === "SPLIT"
                              ? `Split Payment — 20% Online Verified${
                                  order.razorpayPaymentId ? ` (${order.razorpayPaymentId})` : ""
                                }`
                              : order.paymentMethod === "COD" || order.razorpayOrderId?.startsWith("cod_")
                              ? `COD (${order.paymentStatus || "UNPAID"})`
                              : order.razorpayPaymentId
                              ? `Razorpay ${order.paymentStatus || "PAID"} (${order.razorpayPaymentId})`
                              : order.razorpayOrderId
                              ? `Razorpay (${order.razorpayOrderId})`
                              : "Prepaid"}
                          </p>
                          <p><strong>Date Placed:</strong> {mounted ? new Date(order.createdAt).toLocaleString() : ""}</p>
                        </div>

                        {/* Detailed Promotional & Charge Breakdown */}
                        <div className="space-y-1.5 text-xs text-text-dark/75 pb-2 border-b border-brand/5">
                          <div className="flex justify-between">
                            <span>Merchandise Subtotal</span>
                            <span className="font-semibold">
                              ₹{(
                                typeof order.subtotalAmount === "number" && order.subtotalAmount > 0
                                  ? order.subtotalAmount
                                  : order.items
                                      .filter((i) => !i.isFreeGift)
                                      .reduce((s, i) => s + i.price * i.quantity, 0)
                              ).toFixed(2)}
                            </span>
                          </div>
                          {(order.promoDiscount || 0) > 0 && (
                            <div
                              className={`flex justify-between font-semibold ${
                                order.paymentMethod === "SPLIT" ? "text-purple-700" : "text-emerald-700"
                              }`}
                            >
                              <span>
                                {order.paymentMethod === "SPLIT"
                                  ? "Split Payment Discount (5% on COD portion)"
                                  : "Promotional Discount (Auto 15%)"}
                              </span>
                              <span>- ₹{(order.promoDiscount || 0).toFixed(2)}</span>
                            </div>
                          )}
                          {(order.couponDiscount || 0) > 0 && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>Coupon Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span>
                              <span>- ₹{(order.couponDiscount || 0).toFixed(2)}</span>
                            </div>
                          )}
                          {!(order.promoDiscount || 0) && !(order.couponDiscount || 0) && order.discount > 0 && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>Discount</span>
                              <span>- ₹{order.discount.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>Shipping Charges</span>
                            <span>₹{(order.shippingAmount || 0).toFixed(2)}</span>
                          </div>
                          {(order.shippingDiscount || 0) > 0 && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>Shipping Discount (Free Delivery)</span>
                              <span>- ₹{(order.shippingDiscount || 0).toFixed(2)}</span>
                            </div>
                          )}
                          {(order.codFee || 0) > 0 && (
                            <div className="flex justify-between text-amber-700 font-semibold">
                              <span>COD Handling Fee</span>
                              <span>+ ₹{(order.codFee || 0).toFixed(2)}</span>
                            </div>
                          )}
                          {order.freePlantName && (
                            <div className="flex justify-between text-emerald-800 font-bold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-100">
                              <span>Free Promotional Plant</span>
                              <span>{order.freePlantName} (₹0.00)</span>
                            </div>
                          )}
                        </div>

                        <div className="flex justify-between font-bold text-text-dark text-base pt-1">
                          <span>Final Order Value ({order.paymentStatus || "PAID"}):</span>
                          <span className="text-brand-secondary">₹{order.totalAmount.toFixed(2)}</span>
                        </div>

                        {order.paymentMethod === "SPLIT" && (
                          <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 space-y-1.5 text-xs">
                            <div className="flex justify-between items-center text-emerald-800 font-bold">
                              <span>20% Advance Paid Online (Razorpay Verified)</span>
                              <span>₹{(order.advancePaidAmount || 0).toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between items-center text-purple-950 font-extrabold text-sm pt-1 border-t border-purple-200/70">
                              <span>
                                {order.status.toUpperCase() === "DELIVERED"
                                  ? "COD Balance Collected on Delivery"
                                  : "Balance to Collect on Delivery (COD)"}
                              </span>
                              <span>₹{(order.codBalanceAmount || 0).toFixed(2)}</span>
                            </div>
                          </div>
                        )}
                        <div className="pt-3 border-t border-brand/10 flex justify-end">
                          <button
                            type="button"
                            onClick={() => printReceipt(order)}
                            className="bg-brand-secondary hover:bg-brand-topbar text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow active:scale-95 duration-200"
                          >
                            <FaPrint className="h-3.5 w-3.5" />
                            Print Invoice Receipt
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="bg-white rounded-2xl border border-brand/10 shadow-sm px-5 py-3 flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            className="px-3.5 py-1.5 rounded-xl border border-brand/15 font-bold text-brand-secondary hover:bg-brand-hero disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Previous
          </button>
          <span className="font-semibold text-text-dark/70">
            Page {safePage} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            className="px-3.5 py-1.5 rounded-xl border border-brand/15 font-bold text-brand-secondary hover:bg-brand-hero disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        </div>
      )}

      {/* Single Order Shipment Modal */}
      <ShippingDetailsModal
        isOpen={!!shipmentModalOrder}
        orderId={shipmentModalOrder?.id || ""}
        customerName={shipmentModalOrder?.customerName || shipmentModalOrder?.user?.name}
        currentStatus={shipmentModalOrder?.status || "PENDING"}
        paymentMethod={shipmentModalOrder?.paymentMethod}
        advancePaidAmount={shipmentModalOrder?.advancePaidAmount}
        codBalanceAmount={shipmentModalOrder?.codBalanceAmount}
        initialProvider={shipmentModalOrder?.shippingProvider}
        initialAwb={shipmentModalOrder?.awbNumber}
        onClose={() => setShipmentModalOrder(null)}
        onSuccess={(updatedOrder, message) => {
          mergeUpdatedOrder(updatedOrder);
          showToast("success", message);
        }}
      />

      {/* Single Order Cancellation Modal */}
      <CancelOrderModal
        isOpen={!!cancelModalOrder}
        orderId={cancelModalOrder?.id || ""}
        customerName={cancelModalOrder?.customerName || cancelModalOrder?.user?.name}
        onClose={() => setCancelModalOrder(null)}
        onSuccess={(updatedOrder, message) => {
          mergeUpdatedOrder(updatedOrder);
          showToast("success", message);
        }}
      />

      {/* Bulk Approve / Status Update Confirmation Modal */}
      <BulkConfirmModal
        isOpen={bulkConfirmState.isOpen}
        action={bulkConfirmState.action}
        targetStatus={bulkConfirmState.targetStatus}
        selectedOrders={selectedOrders}
        submitting={bulkSubmitting}
        onCancel={() => setBulkConfirmState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={(cancellationReason) =>
          executeBulkAction({
            action: bulkConfirmState.action,
            targetStatus: bulkConfirmState.targetStatus,
            cancellationReason,
          })
        }
      />

      {/* Bulk Shipment Details Modal */}
      <BulkShipmentModal
        isOpen={bulkShipmentOpen}
        selectedOrders={selectedOrders}
        submitting={bulkSubmitting}
        onCancel={() => setBulkShipmentOpen(false)}
        onConfirm={(shipments) =>
          executeBulkAction({
            action: "STATUS_UPDATE",
            targetStatus: "SHIPPED",
            shipments,
          })
        }
      />

      {/* Ordered Plant Photo Zoom Lightbox Modal */}
      {zoomedProductMedia && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Zoomed view of ${zoomedProductMedia.productName}`}
          className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomedProductMedia(null);
          }}
        >
          {/* Top Header Bar */}
          <div className="w-full max-w-4xl flex items-center justify-between gap-3 mb-3 text-white">
            <div className="min-w-0">
              <h4 className="font-bold text-sm sm:text-base truncate">
                {zoomedProductMedia.productName}
              </h4>
              <p className="text-xs text-white/70 font-mono">
                {zoomedProductMedia.sku ? `SKU: ${zoomedProductMedia.sku}` : "Ordered Product"}
                {zoomedProductMedia.images.length > 1
                  ? ` · Photo ${zoomedProductMedia.activeIndex + 1} of ${zoomedProductMedia.images.length}`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setZoomedProductMedia((prev) =>
                    prev ? { ...prev, deepZoom: !prev.deepZoom } : null
                  )
                }
                aria-label={zoomedProductMedia.deepZoom ? "Zoom out" : "Zoom in closer"}
                className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                {zoomedProductMedia.deepZoom ? (
                  <>
                    <FaSearchMinus className="w-3.5 h-3.5" />
                    <span>Fit</span>
                  </>
                ) : (
                  <>
                    <FaSearchPlus className="w-3.5 h-3.5" />
                    <span>2× Zoom</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setZoomedProductMedia(null)}
                aria-label="Close zoomed image"
                className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
              >
                <FaTimes className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main Zoomed Image Viewport */}
          <div
            className="relative w-full max-w-4xl max-h-[75vh] bg-black/40 border border-white/15 rounded-2xl overflow-auto flex items-center justify-center p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={zoomedProductMedia.images[zoomedProductMedia.activeIndex]}
              alt={zoomedProductMedia.productName}
              onClick={() =>
                setZoomedProductMedia((prev) =>
                  prev ? { ...prev, deepZoom: !prev.deepZoom } : null
                )
              }
              className={`transition-transform duration-200 rounded-xl select-none ${
                zoomedProductMedia.deepZoom
                  ? "scale-150 sm:scale-[1.85] origin-center cursor-zoom-out my-20"
                  : "max-h-[70vh] w-auto max-w-full object-contain cursor-zoom-in"
              }`}
            />

            {zoomedProductMedia.images.length > 1 && !zoomedProductMedia.deepZoom && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setZoomedProductMedia((prev) =>
                      prev
                        ? {
                            ...prev,
                            activeIndex:
                              (prev.activeIndex - 1 + prev.images.length) % prev.images.length,
                            deepZoom: false,
                          }
                        : null
                    )
                  }
                  aria-label="Previous product photo"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/20 transition-colors"
                >
                  <FaChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setZoomedProductMedia((prev) =>
                      prev
                        ? {
                            ...prev,
                            activeIndex: (prev.activeIndex + 1) % prev.images.length,
                            deepZoom: false,
                          }
                        : null
                    )
                  }
                  aria-label="Next product photo"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/20 transition-colors"
                >
                  <FaChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Thumbnail Strip for Multi-Image Plants */}
          {zoomedProductMedia.images.length > 1 && (
            <div className="mt-3 flex items-center gap-2 overflow-x-auto max-w-4xl py-1 px-2">
              {zoomedProductMedia.images.map((thumbUrl, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    setZoomedProductMedia((prev) =>
                      prev ? { ...prev, activeIndex: idx, deepZoom: false } : null
                    )
                  }
                  aria-label={`View photo ${idx + 1}`}
                  className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                    idx === zoomedProductMedia.activeIndex
                      ? "border-emerald-400 scale-105"
                      : "border-white/20 opacity-65 hover:opacity-100"
                  }`}
                >
                  <img
                    src={thumbUrl}
                    alt={`${zoomedProductMedia.productName} thumbnail ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
