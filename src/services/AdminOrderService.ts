/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "../lib/prisma";
import { notifyOrderStatusUpdate } from "../lib/notifications";
import {
  formatDisplayOrderId,
  isValidOrderStatus,
  OrderStatus,
  validateOrderForBulkApprove,
  validateShippingDetails,
  validateStatusTransition,
} from "../lib/orderWorkflow";

export class AdminOrderError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "AdminOrderError";
  }
}

export interface ShipmentInput {
  shippingProvider: string;
  awbNumber: string;
}

export interface BulkOrderResultItem {
  orderId: string;
  displayOrderId: string;
  previousStatus?: string;
  newStatus?: string;
  shippingProvider?: string;
  awbNumber?: string;
  reason?: string;
}

export interface BulkOrderActionResult {
  action: "APPROVE" | "STATUS_UPDATE";
  targetStatus: OrderStatus;
  updatedCount: number;
  failedCount: number;
  succeeded: BulkOrderResultItem[];
  failed: BulkOrderResultItem[];
  updatedOrders: any[];
  deduplicated?: boolean;
}

export interface AdminOrderStore {
  findOrderById(id: string): Promise<any | null>;
  findOrdersByIds(ids: string[]): Promise<any[]>;
  findOrderByAwbExcluding(awbNumber: string, excludeOrderId?: string): Promise<{ id: string } | null>;
  updateOrder(id: string, data: any): Promise<any>;
  runInTransaction<T>(fn: (txStore: AdminOrderStore) => Promise<T>): Promise<T>;
}

const defaultInclude = {
  user: { select: { name: true, email: true } },
  items: { include: { product: true } },
};

function createPrismaOrderStore(client: any): AdminOrderStore {
  return {
    async findOrderById(id: string) {
      return client.order.findUnique({
        where: { id },
        include: defaultInclude,
      });
    },
    async findOrdersByIds(ids: string[]) {
      return client.order.findMany({
        where: { id: { in: ids } },
        include: defaultInclude,
      });
    },
    async findOrderByAwbExcluding(awbNumber: string, excludeOrderId?: string) {
      return client.order.findFirst({
        where: {
          awbNumber: {
            equals: awbNumber,
            mode: "insensitive",
          },
          status: { not: "CANCELLED" },
          ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
        },
        select: { id: true },
      });
    },
    async updateOrder(id: string, data: any) {
      return client.order.update({
        where: { id },
        data,
        include: defaultInclude,
      });
    },
    async runInTransaction<T>(fn: (txStore: AdminOrderStore) => Promise<T>): Promise<T> {
      if (typeof client.$transaction === "function") {
        return client.$transaction(async (tx: any) => fn(createPrismaOrderStore(tx)));
      }
      return fn(this);
    },
  };
}

// In-memory idempotency guard for bulk actions (TTL 60s)
const BULK_IDEMPOTENCY_TTL_MS = 60_000;
const bulkIdempotencyCache = new Map<
  string,
  { state: "IN_FLIGHT"; timestamp: number } | { state: "DONE"; timestamp: number; result: BulkOrderActionResult }
>();

export function clearBulkIdempotencyCacheForTests() {
  bulkIdempotencyCache.clear();
}

export function sanitizeCancellationReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().slice(0, 500);
  return cleaned.length > 0 ? cleaned : null;
}

function pruneIdempotencyCache() {
  const now = Date.now();
  for (const [key, entry] of bulkIdempotencyCache.entries()) {
    if (now - entry.timestamp > BULK_IDEMPOTENCY_TTL_MS) {
      bulkIdempotencyCache.delete(key);
    }
  }
}

export class AdminOrderService {
  private store: AdminOrderStore;

  constructor(store?: AdminOrderStore) {
    this.store = store || createPrismaOrderStore(prisma);
  }

  async updateSingleOrder(params: {
    orderId: string;
    status?: unknown;
    shippingProvider?: unknown;
    awbNumber?: unknown;
    cancellationReason?: unknown;
  }) {
    const { orderId, status, shippingProvider, awbNumber, cancellationReason } = params;

    if (!orderId || typeof orderId !== "string") {
      throw new AdminOrderError(400, "Order ID is required");
    }

    if (!isValidOrderStatus(status)) {
      throw new AdminOrderError(400, "Invalid order status");
    }

    const targetStatus = status.trim().toUpperCase() as OrderStatus;

    const order = await this.store.findOrderById(orderId);
    if (!order) {
      throw new AdminOrderError(404, "Order not found");
    }

    const oldStatus = String(order.status || "").trim().toUpperCase();

    // Case 1: Editing shipping details while order remains SHIPPED
    if (oldStatus === targetStatus) {
      if (oldStatus === "SHIPPED" && (shippingProvider !== undefined || awbNumber !== undefined)) {
        const shippingValidation = validateShippingDetails(shippingProvider, awbNumber);
        if (!shippingValidation.valid) {
          throw new AdminOrderError(400, shippingValidation.error || "Invalid shipping details");
        }

        const conflict = await this.store.findOrderByAwbExcluding(
          shippingValidation.awbNumber!,
          order.id
        );
        if (conflict) {
          throw new AdminOrderError(
            400,
            `AWB number "${shippingValidation.awbNumber}" is already assigned to order #${formatDisplayOrderId(conflict.id)}`
          );
        }

        const updatedOrder = await this.store.updateOrder(order.id, {
          shippingProvider: shippingValidation.shippingProvider,
          awbNumber: shippingValidation.awbNumber,
        });

        return {
          message: "Shipping details updated",
          order: updatedOrder,
          statusChanged: false,
          oldStatus,
        };
      }

      return {
        message: `Order status is already ${targetStatus}`,
        order,
        statusChanged: false,
        oldStatus,
      };
    }

    // Case 2: Status transition validation (single-order admin edits may revert accidental DELIVERED / CANCELLED)
    const transition = validateStatusTransition(oldStatus, targetStatus, {
      allowTerminalOverride: true,
    });
    if (!transition.valid) {
      throw new AdminOrderError(400, transition.reason || "Invalid status transition");
    }

    const updateData: Record<string, any> = {
      status: targetStatus,
    };

    if (targetStatus === "SHIPPED") {
      const shippingValidation = validateShippingDetails(shippingProvider, awbNumber);
      if (!shippingValidation.valid) {
        throw new AdminOrderError(
          400,
          shippingValidation.error || "Shipping provider and AWB number are required to mark an order as SHIPPED"
        );
      }

      const conflict = await this.store.findOrderByAwbExcluding(
        shippingValidation.awbNumber!,
        order.id
      );
      if (conflict) {
        throw new AdminOrderError(
          400,
          `AWB number "${shippingValidation.awbNumber}" is already assigned to order #${formatDisplayOrderId(conflict.id)}`
        );
      }

      updateData.shippingProvider = shippingValidation.shippingProvider;
      updateData.awbNumber = shippingValidation.awbNumber;
      updateData.shippedAt = order.shippedAt || new Date();
    }

    const pm = String(order.paymentMethod || "").toUpperCase();
    const isCodOrder = pm === "COD" || Boolean(order.razorpayOrderId?.startsWith("cod_"));
    const isSplitOrder = pm === "SPLIT";

    if (targetStatus === "DELIVERED") {
      if (isCodOrder || isSplitOrder) {
        updateData.paymentStatus = "PAID";
      }
    }

    if (targetStatus === "CANCELLED") {
      updateData.cancellationReason = sanitizeCancellationReason(cancellationReason);
      updateData.paymentStatus = "CANCELLED";
    } else if (oldStatus === "CANCELLED" || oldStatus === "DELIVERED") {
      // Restoring an order from an accidental CANCELLED or DELIVERED state
      if (oldStatus === "CANCELLED") {
        updateData.cancellationReason = null;
      }
      if (isSplitOrder) {
        updateData.paymentStatus = targetStatus === "DELIVERED" ? "PAID" : "PARTIALLY_PAID";
      } else if (isCodOrder) {
        updateData.paymentStatus = targetStatus === "DELIVERED" ? "PAID" : "UNPAID";
      } else {
        updateData.paymentStatus = "PAID";
      }
    }

    const updatedOrder = await this.store.updateOrder(order.id, updateData);

    try {
      await notifyOrderStatusUpdate(updatedOrder, oldStatus, targetStatus);
    } catch (notifErr) {
      console.error("Order status update notification error (non-fatal):", notifErr);
    }

    return {
      message: "Order status updated",
      order: updatedOrder,
      statusChanged: true,
      oldStatus,
    };
  }

  async processBulkAction(params: {
    action: unknown;
    targetStatus?: unknown;
    orderIds: unknown;
    shipments?: Record<string, Partial<ShipmentInput>>;
    cancellationReason?: unknown;
    idempotencyKey?: unknown;
  }): Promise<BulkOrderActionResult> {
    pruneIdempotencyCache();

    const rawIdempotencyKey =
      typeof params.idempotencyKey === "string" && params.idempotencyKey.trim()
        ? params.idempotencyKey.trim()
        : null;

    if (rawIdempotencyKey) {
      const existing = bulkIdempotencyCache.get(rawIdempotencyKey);
      if (existing) {
        if (existing.state === "IN_FLIGHT") {
          throw new AdminOrderError(
            409,
            "This bulk operation is already being processed. Please wait."
          );
        }
        return {
          ...existing.result,
          deduplicated: true,
        };
      }
      bulkIdempotencyCache.set(rawIdempotencyKey, {
        state: "IN_FLIGHT",
        timestamp: Date.now(),
      });
    }

    try {
      if (params.action !== "APPROVE" && params.action !== "STATUS_UPDATE") {
        throw new AdminOrderError(400, "Invalid bulk action. Expected APPROVE or STATUS_UPDATE");
      }

      if (!Array.isArray(params.orderIds) || params.orderIds.length === 0) {
        throw new AdminOrderError(400, "At least one order must be selected");
      }

      const uniqueOrderIds = Array.from(
        new Set(
          params.orderIds
            .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
            .map((id) => id.trim())
        )
      );

      if (uniqueOrderIds.length === 0) {
        throw new AdminOrderError(400, "No valid order IDs provided");
      }

      if (uniqueOrderIds.length > 200) {
        throw new AdminOrderError(400, "Cannot process more than 200 orders in a single bulk request");
      }

      let resolvedTargetStatus: OrderStatus;
      if (params.action === "APPROVE") {
        resolvedTargetStatus = "APPROVED";
      } else {
        if (!isValidOrderStatus(params.targetStatus)) {
          throw new AdminOrderError(400, "Please select a valid target order status");
        }
        resolvedTargetStatus = params.targetStatus.trim().toUpperCase() as OrderStatus;
      }

      const existingOrders = await this.store.findOrdersByIds(uniqueOrderIds);
      const orderMap = new Map<string, any>();
      for (const order of existingOrders) {
        orderMap.set(order.id, order);
      }

      const failed: BulkOrderResultItem[] = [];
      const validOperations: Array<{
        order: any;
        oldStatus: string;
        updateData: Record<string, any>;
        shippingProvider?: string;
        awbNumber?: string;
      }> = [];

      // Track AWBs inside this batch to strictly prevent reusing one AWB across multiple orders
      const batchAwbOwners = new Map<string, string>();

      for (const orderId of uniqueOrderIds) {
        const displayOrderId = formatDisplayOrderId(orderId);
        const order = orderMap.get(orderId);

        if (!order) {
          failed.push({
            orderId,
            displayOrderId,
            reason: "Order not found",
          });
          continue;
        }

        const oldStatus = String(order.status || "").trim().toUpperCase();

        // Validate eligibility & transitions
        const check =
          params.action === "APPROVE"
            ? validateOrderForBulkApprove(oldStatus)
            : validateStatusTransition(oldStatus, resolvedTargetStatus);

        if (!check.valid) {
          failed.push({
            orderId: order.id,
            displayOrderId,
            previousStatus: oldStatus,
            reason: check.reason || "Order is ineligible for this status update",
          });
          continue;
        }

        const updateData: Record<string, any> = {
          status: resolvedTargetStatus,
        };

        if (resolvedTargetStatus === "DELIVERED") {
          const pm = String(order.paymentMethod || "").toUpperCase();
          if (pm === "COD" || pm === "SPLIT" || order.razorpayOrderId?.startsWith("cod_")) {
            updateData.paymentStatus = "PAID";
          }
        }

        if (resolvedTargetStatus === "CANCELLED") {
          updateData.cancellationReason = sanitizeCancellationReason(params.cancellationReason);
          updateData.paymentStatus = "CANCELLED";
        }

        let validatedProvider: string | undefined;
        let validatedAwb: string | undefined;

        if (resolvedTargetStatus === "SHIPPED") {
          const shipmentEntry = params.shipments?.[order.id];
          const shippingValidation = validateShippingDetails(
            shipmentEntry?.shippingProvider,
            shipmentEntry?.awbNumber
          );

          if (!shippingValidation.valid) {
            failed.push({
              orderId: order.id,
              displayOrderId,
              previousStatus: oldStatus,
              reason: shippingValidation.error || "Missing courier or AWB number",
            });
            continue;
          }

          validatedProvider = shippingValidation.shippingProvider!;
          validatedAwb = shippingValidation.awbNumber!;
          const normalizedAwbKey = validatedAwb.toLowerCase();

          const batchOwner = batchAwbOwners.get(normalizedAwbKey);
          if (batchOwner) {
            failed.push({
              orderId: order.id,
              displayOrderId,
              previousStatus: oldStatus,
              reason: `Duplicate AWB "${validatedAwb}": already entered for order #${batchOwner}. Each order requires a unique AWB.`,
            });
            continue;
          }

          const dbConflict = await this.store.findOrderByAwbExcluding(validatedAwb, order.id);
          if (dbConflict) {
            failed.push({
              orderId: order.id,
              displayOrderId,
              previousStatus: oldStatus,
              reason: `AWB "${validatedAwb}" is already assigned to existing order #${formatDisplayOrderId(dbConflict.id)}`,
            });
            continue;
          }

          batchAwbOwners.set(normalizedAwbKey, displayOrderId);
          updateData.shippingProvider = validatedProvider;
          updateData.awbNumber = validatedAwb;
          updateData.shippedAt = order.shippedAt || new Date();
        }

        validOperations.push({
          order,
          oldStatus,
          updateData,
          shippingProvider: validatedProvider,
          awbNumber: validatedAwb,
        });
      }

      const succeeded: BulkOrderResultItem[] = [];
      const updatedOrders: any[] = [];

      if (validOperations.length > 0) {
        await this.store.runInTransaction(async (txStore) => {
          for (const op of validOperations) {
            // Re-verify inside transaction to guard against concurrent status overwrites
            const fresh = await txStore.findOrderById(op.order.id);
            if (!fresh) {
              throw new AdminOrderError(
                409,
                `Order #${formatDisplayOrderId(op.order.id)} no longer exists`
              );
            }
            const freshStatus = String(fresh.status || "").trim().toUpperCase();
            if (freshStatus !== op.oldStatus) {
              throw new AdminOrderError(
                409,
                `Order #${formatDisplayOrderId(op.order.id)} changed concurrently from ${op.oldStatus} to ${freshStatus}. Please refresh and retry.`
              );
            }

            const updated = await txStore.updateOrder(op.order.id, op.updateData);
            updatedOrders.push(updated);
            succeeded.push({
              orderId: updated.id,
              displayOrderId: formatDisplayOrderId(updated.id),
              previousStatus: op.oldStatus,
              newStatus: resolvedTargetStatus,
              shippingProvider: op.shippingProvider,
              awbNumber: op.awbNumber,
            });
          }
        });

        // Dispatch notifications non-fatally after transaction commit
        for (let i = 0; i < updatedOrders.length; i++) {
          const updated = updatedOrders[i];
          const oldStatus = validOperations[i].oldStatus;
          try {
            await notifyOrderStatusUpdate(updated, oldStatus, resolvedTargetStatus);
          } catch (notifErr) {
            console.error(
              `Notification error for order ${updated.id} (non-fatal):`,
              notifErr
            );
          }
        }
      }

      const result: BulkOrderActionResult = {
        action: params.action,
        targetStatus: resolvedTargetStatus,
        updatedCount: succeeded.length,
        failedCount: failed.length,
        succeeded,
        failed,
        updatedOrders,
      };

      if (rawIdempotencyKey) {
        bulkIdempotencyCache.set(rawIdempotencyKey, {
          state: "DONE",
          timestamp: Date.now(),
          result,
        });
      }

      return result;
    } catch (error) {
      if (rawIdempotencyKey) {
        const entry = bulkIdempotencyCache.get(rawIdempotencyKey);
        if (entry?.state === "IN_FLIGHT") {
          bulkIdempotencyCache.delete(rawIdempotencyKey);
        }
      }
      throw error;
    }
  }
}
