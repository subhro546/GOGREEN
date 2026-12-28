import { after, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../lib/authOptions";
import { prisma } from "../../../lib/prisma";
import crypto from "crypto";
import Razorpay from "razorpay";
import { GuestOtpError, GuestOtpService } from "../../../services/GuestOtpService";
import {
  confirmPaymentAttempt,
  PaymentConfirmationError,
} from "../../../services/PaymentConfirmationService";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const body = await req.json();
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      guestToken,
    } = body || {};

    let guestPayload: { challengeId: string; phone: string } | null = null;
    if (!session || !session.user?.id) {
      if (!guestToken) {
        return NextResponse.json(
          { message: "Authentication or phone verification required to verify payment" },
          { status: 401 }
        );
      }
      const otpService = new GuestOtpService();
      guestPayload = await otpService.assertValidGuestToken(guestToken);
    }

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { message: "Missing required payment verification fields" },
        { status: 400 }
      );
    }

    // Look up the pending PaymentAttempt (NOT a confirmed Order!)
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { razorpayOrderId: razorpay_order_id },
      select: {
        id: true,
        userId: true,
        razorpayOrderId: true,
        amount: true,
        status: true,
        guestPhone: true,
        orderId: true,
      },
    });

    if (!attempt) {
      return NextResponse.json(
        { message: "Payment attempt not found" },
        { status: 404 }
      );
    }

    // Verify ownership (logged-in user, admin, or OTP-verified guest phone)
    if (session?.user?.id) {
      if (attempt.userId !== session.user.id && session.user.role !== "ADMIN") {
        return NextResponse.json(
          { message: "Unauthorized: You do not own this payment attempt" },
          { status: 403 }
        );
      }
    } else if (guestPayload && attempt.guestPhone !== guestPayload.phone) {
      return NextResponse.json(
        { message: "Unauthorized: Phone verification does not match this payment" },
        { status: 403 }
      );
    }

    // Verify Razorpay HMAC signature using server-side secret
    const secret = process.env.RAZORPAY_KEY_SECRET || "";
    const keyId = process.env.RAZORPAY_KEY_ID || "";
    const isProd = process.env.NODE_ENV === "production";
    let paidAmountPaise: number | undefined;

    if (!secret || secret.startsWith("PASTE_")) {
      if (isProd) {
        return NextResponse.json(
          { message: "Payment service configuration error" },
          { status: 500 }
        );
      }

      if (
        razorpay_signature !== "mock_signature" &&
        razorpay_signature !== "test_mock_signature"
      ) {
        return NextResponse.json({ message: "Invalid payment signature" }, { status: 400 });
      }
    } else {
      const generatedSignature = crypto
        .createHmac("sha256", secret)
        .update(`${attempt.razorpayOrderId}|${razorpay_payment_id}`)
        .digest("hex");

      const expectedBuffer = Buffer.from(generatedSignature, "utf-8");
      const receivedBuffer = Buffer.from(String(razorpay_signature), "utf-8");

      if (
        expectedBuffer.length !== receivedBuffer.length ||
        !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
      ) {
        return NextResponse.json({ message: "Invalid payment signature" }, { status: 400 });
      }

      // Fetch authoritative payment state directly from Razorpay
      if (keyId && !keyId.startsWith("PASTE_")) {
        const razorpay = new Razorpay({ key_id: keyId, key_secret: secret });
        const payment = await razorpay.payments.fetch(razorpay_payment_id);

        if (payment.order_id !== attempt.razorpayOrderId) {
          return NextResponse.json(
            { message: "Payment does not belong to this checkout attempt" },
            { status: 400 }
          );
        }

        if (payment.status !== "captured" && payment.status !== "authorized") {
          return NextResponse.json(
            { message: `Payment is not completed (status: ${payment.status})` },
            { status: 400 }
          );
        }

        paidAmountPaise = Number(payment.amount);
      }
    }

    const confirmed = await confirmPaymentAttempt({
      razorpayOrderId: attempt.razorpayOrderId,
      razorpayPaymentId: razorpay_payment_id,
      paidAmountPaise,
      deferPostConfirm: true,
    });

    if (confirmed.runPostConfirm) {
      after(confirmed.runPostConfirm);
    }

    return NextResponse.json({
      message: confirmed.alreadyConfirmed
        ? "Order is already confirmed and paid"
        : "Payment verified successfully",
      orderId: confirmed.order.id,
      totalAmount: confirmed.order.totalAmount,
      alreadyConfirmed: confirmed.alreadyConfirmed,
      canActivateAccount: confirmed.canActivateAccount,
      activationToken: confirmed.activationToken,
    });
  } catch (error) {
    if (error instanceof GuestOtpError || error instanceof PaymentConfirmationError) {
      return NextResponse.json(
        { message: error.message },
        { status: error.statusCode }
      );
    }
    console.error("Verification Error:", error instanceof Error ? error.message : "Internal error");
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
