import { Suspense } from "react";
import type { Metadata } from "next";
import OrderConfirmationClient from "../../../components/OrderConfirmationClient";

export const metadata: Metadata = {
  title: "Order Status | GOGREEN Nursery",
  robots: { index: false, follow: false },
};

export default function OrderConfirmationQueryPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm font-semibold text-brand-secondary">
          Confirming your order...
        </div>
      }
    >
      <OrderConfirmationClient />
    </Suspense>
  );
}
