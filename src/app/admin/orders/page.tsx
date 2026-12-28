import { prisma } from "../../../lib/prisma";
import OrdersTable from "../../../../components/admin/OrdersTable";
import { cleanupExpiredPaymentAttempts } from "../../../services/PaymentConfirmationService";

export const dynamic = "force-dynamic";

export default async function AdminOrders() {
  // Opportunistically mark abandoned expired payment attempts (never touches confirmed orders)
  await cleanupExpiredPaymentAttempts().catch(() => {});

  // Only show confirmed COD orders, verified Split orders (20% online paid), and paid/historical prepaid orders; never unpaid attempts
  const orders = await prisma.order.findMany({
    where: {
      OR: [
        { paymentMethod: "COD" },
        { paymentMethod: "PREPAID", paymentStatus: { in: ["PAID", "CANCELLED"] } },
        { paymentMethod: "SPLIT", paymentStatus: { in: ["PARTIALLY_PAID", "PAID", "CANCELLED"] } },
      ],
    },
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { name: true, email: true } },
      items: {
        include: { product: true },
      },
    },
  });

  // Serialize Date objects to strings to pass them safely from Server to Client component
  const serializedOrders = orders.map((order) => ({
    ...order,
    shippedAt: order.shippedAt ? order.shippedAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    items: order.items.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
  }));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-brand-secondary">Orders</h1>
        <p className="text-text-dark/60 mt-1">
          Manage confirmed Prepaid, Split Payment (20% Online + COD), and Cash on Delivery orders.
        </p>
      </div>

      <OrdersTable initialOrders={serializedOrders} />
    </div>
  );
}
