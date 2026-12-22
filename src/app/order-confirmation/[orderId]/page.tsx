import { Suspense } from "react";
import type { Metadata } from "next";
import OrderConfirmationClient from "../../../../components/OrderConfirmationClient";

export const metadata: Metadata = {
  title: "Order Confirmed | GOGREEN Nursery",
  robots: { index: false, follow: false },
};

export default async function OrderConfirmationByIdPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;

  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm font-semibold text-brand-secondary">
          Confirming your order...
        </div>
      }
    >
      <OrderConfirmationClient initialOrderId={decodeURIComponent(orderId)} />
    </Suspense>
  );
}
