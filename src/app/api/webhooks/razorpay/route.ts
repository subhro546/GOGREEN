import { after, NextResponse } from "next/server";
import crypto from "crypto";
import {
  confirmPaymentAttempt,
  markPaymentAttemptTerminal,
  PaymentConfirmationError,
} from "../../../../services/PaymentConfirmationService";

export async function POST(req: Request) {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
    if (!webhookSecret || webhookSecret.startsWith("PASTE_")) {
      console.error("[RAZORPAY WEBHOOK] RAZORPAY_WEBHOOK_SECRET is not configured");
      return NextResponse.json(
        { message: "Webhook secret is not configured" },
        { status: 500 }
      );
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature") || "";

    if (!signature) {
      return NextResponse.json({ message: "Missing webhook signature" }, { status: 400 });
    }

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const expectedBuf = Buffer.from(expectedSignature, "utf-8");
    const receivedBuf = Buffer.from(signature, "utf-8");

    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      return NextResponse.json({ message: "Invalid webhook signature" }, { status: 400 });
    }

    const event = JSON.parse(rawBody);
    const eventType = event?.event;
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;

    if (eventType === "payment.captured" || eventType === "order.paid") {
      const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
      const razorpayPaymentId = paymentEntity?.id;
      const paidAmountPaise =
        typeof paymentEntity?.amount === "number"
          ? paymentEntity.amount
          : typeof orderEntity?.amount_paid === "number"
          ? orderEntity.amount_paid
          : undefined;

      if (!razorpayOrderId || !razorpayPaymentId) {
        return NextResponse.json({ received: true, ignored: "Missing IDs" });
      }

      const confirmed = await confirmPaymentAttempt({
        razorpayOrderId,
        razorpayPaymentId,
        paidAmountPaise,
        deferPostConfirm: true,
      });

      if (confirmed.runPostConfirm) {
        after(confirmed.runPostConfirm);
      }

      return NextResponse.json({
        received: true,
        orderId: confirmed.order.id,
        alreadyConfirmed: confirmed.alreadyConfirmed,
      });
    }

    if (eventType === "payment.failed") {
      const razorpayOrderId = paymentEntity?.order_id;
      if (razorpayOrderId) {
        await markPaymentAttemptTerminal({
          razorpayOrderId,
          status: "FAILED",
          reason:
            paymentEntity?.error_description ||
            paymentEntity?.error_reason ||
            "Payment failed",
          errorReason: paymentEntity?.error_reason ?? null,
          errorSource: paymentEntity?.error_source ?? null,
          errorStep: paymentEntity?.error_step ?? null,
        });
      }
      return NextResponse.json({ received: true, status: "FAILED" });
    }

    return NextResponse.json({ received: true, ignored: eventType });
  } catch (error) {
    if (error instanceof PaymentConfirmationError) {
      if (error.statusCode === 404) {
        // Acknowledge unknown order references so Razorpay doesn't infinitely retry unrelated webhooks
        return NextResponse.json({ received: true, ignored: "Payment attempt not found" });
      }
      return NextResponse.json({ message: error.message }, { status: error.statusCode });
    }

    console.error("Razorpay webhook error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ message: "Webhook processing failed" }, { status: 500 });
  }
}
