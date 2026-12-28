import { prisma } from "../../../lib/prisma";
import Link from "next/link";
import { formatDisplayOrderId } from "../../../lib/orderWorkflow";
import { cleanupExpiredPaymentAttempts } from "../../../services/PaymentConfirmationService";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  await cleanupExpiredPaymentAttempts().catch(() => {});

  const confirmedOrdersWhere = {
    OR: [
      { paymentMethod: "COD" },
      { paymentMethod: "PREPAID", paymentStatus: { in: ["PAID", "CANCELLED"] } },
      { paymentMethod: "SPLIT", paymentStatus: { in: ["PARTIALLY_PAID", "PAID", "CANCELLED"] } },
    ],
  };

  // Revenue only counts active confirmed COD orders, verified Split orders, and paid prepaid orders (never cancelled, unpaid, or free gifts)
  const revenueOrdersWhere = {
    status: { not: "CANCELLED" },
    OR: [
      { paymentMethod: "COD" },
      { paymentMethod: "PREPAID", paymentStatus: "PAID" },
      { paymentMethod: "SPLIT", paymentStatus: { in: ["PARTIALLY_PAID", "PAID"] } },
    ],
  };

  const [totalProducts, totalOrders, totalUsers, revenueRaw, splitSummaryRaw] = await Promise.all([
    prisma.product.count(),
    prisma.order.count({ where: confirmedOrdersWhere }),
    prisma.user.count({ where: { isGuest: false } }),
    prisma.order.aggregate({
      _sum: { totalAmount: true },
      where: revenueOrdersWhere,
    }),
    prisma.order.aggregate({
      _count: { id: true },
      _sum: { advancePaidAmount: true, codBalanceAmount: true },
      where: {
        paymentMethod: "SPLIT",
        status: { notIn: ["CANCELLED", "DELIVERED"] },
        paymentStatus: "PARTIALLY_PAID",
      },
    }),
  ]);

  const [recentOrders, failedAttempts] = await Promise.all([
    prisma.order.findMany({
      where: confirmedOrdersWhere,
      take: 5,
      orderBy: { createdAt: "desc" },
      include: { user: { select: { name: true, email: true } } },
    }),
    prisma.paymentAttempt.findMany({
      where: { status: "FAILED" },
      take: 10,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        razorpayOrderId: true,
        amount: true,
        customerName: true,
        guestPhone: true,
        failureReason: true,
        errorReason: true,
        errorSource: true,
        errorStep: true,
        updatedAt: true,
      },
    }),
  ]);

  const totalRevenue = revenueRaw._sum.totalAmount || 0;
  const activeSplitOrdersCount = splitSummaryRaw._count.id || 0;
  const activeSplitCodDue = splitSummaryRaw._sum.codBalanceAmount || 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-brand-secondary">Dashboard</h1>
        <p className="text-text-dark/60 mt-1">Welcome back, Admin.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-brand/5">
          <p className="text-sm font-medium text-text-dark/60 mb-1">Total Revenue</p>
          <p className="text-3xl font-bold text-brand-secondary">₹{totalRevenue.toFixed(2)}</p>
          {activeSplitCodDue > 0 && (
            <p className="text-[11px] font-semibold text-purple-700 mt-1.5">
              Includes ₹{activeSplitCodDue.toFixed(2)} Split COD due on delivery
            </p>
          )}
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-brand/5">
          <p className="text-sm font-medium text-text-dark/60 mb-1">Confirmed Orders</p>
          <p className="text-3xl font-bold text-brand-secondary">{totalOrders}</p>
          {activeSplitOrdersCount > 0 && (
            <p className="text-[11px] font-semibold text-purple-700 mt-1.5">
              {activeSplitOrdersCount} active Split (20% paid · COD pending)
            </p>
          )}
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-brand/5">
          <p className="text-sm font-medium text-text-dark/60 mb-1">Products</p>
          <p className="text-3xl font-bold text-brand-secondary">{totalProducts}</p>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-brand/5">
          <p className="text-sm font-medium text-text-dark/60 mb-1">Registered Users</p>
          <p className="text-3xl font-bold text-brand-secondary">{totalUsers}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-brand/5 overflow-hidden">
        <div className="p-6 border-b border-brand/5 flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold text-brand-secondary">Recent Orders</h2>
          <Link
            href="/admin/orders"
            className="text-xs font-bold text-brand-secondary hover:text-brand-topbar bg-brand-hero px-3.5 py-2 rounded-xl transition-colors"
          >
            Manage Orders &amp; Invoices →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-brand-hero/50 text-text-dark/60 text-sm">
                <th className="p-4 font-medium">Order ID</th>
                <th className="p-4 font-medium">Customer</th>
                <th className="p-4 font-medium hidden sm:table-cell">Payment</th>
                <th className="p-4 font-medium hidden md:table-cell">Date</th>
                <th className="p-4 font-medium">Status</th>
                <th className="p-4 font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-text-dark/50">
                    No orders yet.
                  </td>
                </tr>
              ) : (
                recentOrders.map((order) => {
                  const isGuestEmail = order.user.email.endsWith("@guest.gogreen.local");
                  return (
                    <tr key={order.id} className="hover:bg-brand-hero/50 transition-colors border-t border-brand/5">
                      <td className="p-4 font-mono text-sm font-bold">
                        {formatDisplayOrderId(order.id)}
                        {order.shippingProvider && order.awbNumber && (
                          <p className="text-[10px] font-normal text-blue-700 mt-0.5">
                            {order.shippingProvider} • {order.awbNumber}
                          </p>
                        )}
                      </td>
                      <td className="p-4">
                        <p className="font-medium">{order.customerName || order.user.name || "Guest"}</p>
                        <p className="text-xs text-text-dark/50">
                          {isGuestEmail ? `Guest • ${order.guestPhone || "Verified Phone"}` : order.user.email}
                        </p>
                      </td>
                      <td className="p-4 hidden sm:table-cell">
                        <div className="flex flex-col gap-1 items-start">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                            order.paymentMethod === "SPLIT"
                              ? "bg-purple-100 text-purple-800 border border-purple-200"
                              : order.paymentMethod === "COD"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-blue-100 text-blue-800"
                          }`}>
                            {order.paymentMethod === "SPLIT" ? "SPLIT (20% + COD)" : order.paymentMethod}
                          </span>
                          <span className={`text-[10px] font-bold ${
                            order.paymentStatus === "PAID"
                              ? "text-emerald-700"
                              : order.paymentStatus === "PARTIALLY_PAID"
                              ? "text-purple-700"
                              : order.paymentStatus === "CANCELLED"
                              ? "text-red-600"
                              : "text-amber-700"
                          }`}>
                            {order.paymentMethod === "SPLIT" && order.paymentStatus === "PARTIALLY_PAID"
                              ? `Paid ₹${order.advancePaidAmount.toFixed(0)} • Collect ₹${order.codBalanceAmount.toFixed(0)}`
                              : order.paymentStatus}
                          </span>
                        </div>
                      </td>
                      <td className="p-4 text-sm hidden md:table-cell">
                        {new Date(order.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-4">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                          order.status === "DELIVERED" ? "bg-brand-secondary text-white" :
                          order.status === "CANCELLED" ? "bg-red-100 text-red-700" :
                          order.status === "SHIPPED" ? "bg-blue-100 text-blue-700" :
                          order.status === "APPROVED" ? "bg-indigo-100 text-indigo-700" :
                          order.status === "PAID" ? "bg-emerald-100 text-emerald-700" :
                          "bg-yellow-100 text-yellow-700"
                        }`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="p-4 font-bold">
                        ₹{order.totalAmount.toFixed(2)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Failed Payment Attempts Telemetry (kept separate from confirmed orders & revenue) */}
      <div className="bg-white rounded-2xl shadow-sm border border-brand/5 overflow-hidden">
        <div className="p-6 border-b border-brand/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-brand-secondary">
              Recent Failed Payment Attempts
            </h2>
            <p className="text-xs text-text-dark/55 mt-0.5">
              Diagnostic log from Razorpay webhooks (excluded from confirmed orders and revenue).
            </p>
          </div>
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-red-50 text-red-700 border border-red-100 self-start sm:self-center">
            {failedAttempts.length} Recent
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-brand-hero/50 text-text-dark/60 text-sm">
                <th className="p-4 font-medium">Razorpay Ref</th>
                <th className="p-4 font-medium">Customer</th>
                <th className="p-4 font-medium">Amount</th>
                <th className="p-4 font-medium">Gateway Telemetry</th>
                <th className="p-4 font-medium hidden md:table-cell">Time</th>
              </tr>
            </thead>
            <tbody>
              {failedAttempts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-text-dark/50 text-sm">
                    No failed payment attempts recorded.
                  </td>
                </tr>
              ) : (
                failedAttempts.map((attempt) => (
                  <tr
                    key={attempt.id}
                    className="hover:bg-brand-hero/30 transition-colors border-t border-brand/5 text-sm"
                  >
                    <td className="p-4 font-mono text-xs font-bold text-text-dark">
                      {attempt.razorpayOrderId}
                    </td>
                    <td className="p-4">
                      <p className="font-medium text-text-dark">
                        {attempt.customerName || "Customer"}
                      </p>
                      {attempt.guestPhone && (
                        <p className="text-xs text-text-dark/50 font-mono">
                          +91 {attempt.guestPhone}
                        </p>
                      )}
                    </td>
                    <td className="p-4 font-bold text-text-dark">
                      ₹{attempt.amount.toFixed(2)}
                    </td>
                    <td className="p-4">
                      <div className="flex flex-wrap gap-1.5 mb-1">
                        {attempt.errorReason && (
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                            reason: {attempt.errorReason}
                          </span>
                        )}
                        {attempt.errorSource && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            source: {attempt.errorSource}
                          </span>
                        )}
                        {attempt.errorStep && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            step: {attempt.errorStep}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-text-dark/70">
                        {attempt.failureReason || "Payment failed"}
                      </p>
                    </td>
                    <td className="p-4 text-xs text-text-dark/60 hidden md:table-cell">
                      {new Date(attempt.updatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
