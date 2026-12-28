import { getServerSession } from "next-auth/next";
import { authOptions } from "../../lib/authOptions";
import { prisma } from "../../lib/prisma";
import { redirect } from "next/navigation";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import CopyTrackingButton from "../../../components/CopyTrackingButton";
import { getCourierTrackingUrl, formatDisplayOrderId } from "../../lib/orderWorkflow";
import Link from "next/link";
import Image from "next/image";
import { FaTruck, FaExternalLinkAlt } from "react-icons/fa";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/login?callbackUrl=/orders");
  }

  const orders = await prisma.order.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        include: { product: { select: { id: true, name: true, price: true, images: true } } },
      },
    },
  });

  const statusColors: Record<string, string> = {
    PENDING: "bg-yellow-100 text-yellow-700",
    APPROVED: "bg-indigo-100 text-indigo-700 border border-indigo-200/50",
    PAID: "bg-green-100 text-green-700",
    SHIPPED: "bg-blue-100 text-blue-700",
    DELIVERED: "bg-brand-secondary text-white",
    CANCELLED: "bg-red-100 text-red-700",
  };

  return (
    <>
      <Navbar />
      <main className="flex-1 pt-28 pb-16 bg-transparent min-h-screen">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-4xl font-heading font-bold text-brand-secondary italic mb-8">Order History</h1>

          {orders.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl shadow-sm border border-brand/5">
              <div className="text-6xl mb-6">📦</div>
              <h2 className="text-2xl font-bold text-brand-secondary mb-2">No orders yet</h2>
              <p className="text-text-dark/60 mb-8">
                You haven&apos;t placed any orders yet. Start shopping to see your orders here!
              </p>
              <Link
                href="/shop"
                className="inline-block bg-brand-secondary text-white px-8 py-4 rounded-xl font-bold hover:bg-brand-topbar transition-colors shadow-lg"
              >
                Browse Plants
              </Link>
            </div>
          ) : (
            <div className="space-y-6">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl shadow-sm border border-brand/5 overflow-hidden"
                >
                  {/* Order Header */}
                  <div className="px-6 py-4 bg-brand-hero/50 border-b border-brand/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-6">
                      <div>
                        <p className="text-xs text-text-dark/50 font-medium">ORDER NUMBER</p>
                        <p className="font-mono text-sm font-bold text-text-dark">{formatDisplayOrderId(order.id)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-text-dark/50 font-medium">PAYMENT</p>
                        <span className={`inline-block mt-0.5 text-xs font-black px-2 py-0.5 rounded ${
                          order.paymentMethod === "SPLIT"
                            ? "bg-purple-100 text-purple-800 border border-purple-200"
                            : order.paymentMethod === "COD" || order.razorpayOrderId?.startsWith("cod_")
                            ? "bg-amber-100 text-amber-800 border border-amber-200"
                            : "bg-blue-100 text-blue-800 border border-blue-200"
                        }`}>
                          {order.paymentMethod === "SPLIT"
                            ? "SPLIT (20% PAID)"
                            : order.paymentMethod === "COD" || order.razorpayOrderId?.startsWith("cod_")
                            ? "COD"
                            : "PREPAID"}
                        </span>
                      </div>
                      <div>
                        <p className="text-xs text-text-dark/50 font-medium">PLACED ON</p>
                        <p className="text-sm font-semibold text-text-dark">
                          {new Date(order.createdAt).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                        statusColors[order.status] || "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>

                  {/* Order Items */}
                  <div className="p-6 space-y-4">
                    {order.items.map((item) => {
                      const imageUrl = (() => {
                        if (!item.product?.images) return null;
                        try {
                          const parsed = JSON.parse(item.product.images);
                          if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "string") {
                            return parsed[0];
                          }
                          if (typeof parsed === "string") return parsed;
                        } catch {
                          if (typeof item.product.images === "string" && item.product.images.startsWith("http")) {
                            return item.product.images;
                          }
                        }
                        return null;
                      })();

                      return (
                        <div key={item.id} className="flex items-center gap-4">
                          <Link
                            href={`/product/${item.product?.id || item.productId}`}
                            className="w-16 h-16 sm:w-20 sm:h-20 bg-brand-hero/40 rounded-2xl overflow-hidden shrink-0 border border-brand/10 relative flex items-center justify-center hover:opacity-90 transition-opacity"
                          >
                            {imageUrl ? (
                              <Image
                                src={imageUrl}
                                alt={item.product?.name || "Plant"}
                                fill
                                sizes="(max-width: 640px) 64px, 80px"
                                className="object-cover"
                                unoptimized
                              />
                            ) : (
                              <span className="text-3xl">🪴</span>
                            )}
                          </Link>
                          <div className="flex-1 min-w-0">
                            <Link
                              href={`/product/${item.product?.id || item.productId}`}
                              className="font-bold text-text-dark hover:text-brand-secondary transition-colors line-clamp-1 block text-sm sm:text-base"
                            >
                              {item.product?.name}
                            </Link>
                            <div className="flex items-center gap-2 mt-1 text-xs text-text-dark/55 font-medium">
                              <span>Qty: {item.quantity}</span>
                              <span>•</span>
                              <span>₹{item.price.toFixed(2)} each</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-bold text-brand-secondary text-base sm:text-lg">
                              ₹{(item.price * item.quantity).toFixed(2)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Shipment Tracking Info */}
                  {(order.shippingProvider || order.awbNumber) && (
                    <div className="px-6 py-4 bg-blue-50/70 dark:bg-blue-950/25 border-t border-blue-100 dark:border-blue-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-blue-800 dark:text-blue-300 flex items-center gap-1.5 uppercase tracking-wider">
                          <FaTruck className="w-3.5 h-3.5" />
                          <span>Shipment Tracking</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-dark">
                          <span>
                            Courier: <strong>{order.shippingProvider || "Assigned Partner"}</strong>
                          </span>
                          {order.shippedAt && (
                            <span className="text-xs text-text-dark/60">
                              Shipped on{" "}
                              {new Date(order.shippedAt).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })}
                            </span>
                          )}
                        </div>
                        {order.awbNumber && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <span className="text-xs text-text-dark/70 font-medium">
                              Tracking / AWB Number:
                            </span>
                            <code className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0b130e] border border-blue-200 dark:border-blue-800 font-mono text-xs font-bold text-text-dark select-all">
                              {order.awbNumber}
                            </code>
                            <CopyTrackingButton awbNumber={order.awbNumber} />
                          </div>
                        )}
                      </div>

                      {(() => {
                        const trackingUrl = getCourierTrackingUrl(order.shippingProvider, order.awbNumber);
                        if (trackingUrl) {
                          return (
                            <a
                              href={trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-sm shrink-0 self-start sm:self-center"
                            >
                              <span>Track on {order.shippingProvider}</span>
                              <FaExternalLinkAlt className="w-3 h-3" />
                            </a>
                          );
                        }
                        return (
                          <p className="text-xs text-text-dark/60 sm:text-right max-w-xs">
                            Copy your AWB number above to check live status on the courier&apos;s tracking portal.
                          </p>
                        );
                      })()}
                    </div>
                  )}

                  {/* Shipping Address */}
                  {order.shippingAddress && order.shippingAddress !== "To be filled" && (
                    <div className="px-6 py-3 bg-brand-hero/30 border-t border-brand/5">
                      <p className="text-xs text-text-dark/50 font-medium mb-1">SHIPPING TO:</p>
                      <p className="text-sm text-text-dark/80 whitespace-pre-wrap">{order.shippingAddress}</p>
                    </div>
                  )}

                  {/* Order Footer */}
                  <div className="px-6 py-4 border-t border-brand/5 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm text-text-dark/60">
                        {order.items.length} item{order.items.length > 1 ? "s" : ""}
                      </p>
                      {order.paymentMethod === "SPLIT" && (
                        <p className="text-xs font-semibold text-purple-800">
                          Paid Online (20%): ₹{(order.advancePaidAmount || 0).toFixed(2)} · Balance on Delivery: ₹{(order.codBalanceAmount || 0).toFixed(2)}
                        </p>
                      )}
                    </div>
                    <p className="text-xl font-bold text-brand-secondary">
                      Total: ₹{order.totalAmount.toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
