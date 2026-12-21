import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../../lib/authOptions";
import { prisma } from "../../../../lib/prisma";
import { markPaymentAttemptTerminal } from "../../../../services/PaymentConfirmationService";
import { verifyGuestCheckoutToken } from "../../../../lib/guestAuth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { razorpayOrderId, status, reason, guestToken } = body || {};

    if (typeof razorpayOrderId !== "string" || !razorpayOrderId.trim()) {
      return NextResponse.json({ message: "Missing payment reference" }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { razorpayOrderId: razorpayOrderId.trim() },
      select: { id: true, userId: true, guestPhone: true, status: true },
    });

    if (!attempt) {
      return NextResponse.json({ message: "Payment attempt not found" }, { status: 404 });
    }

    // Verify ownership (logged-in user, admin, or OTP-verified guest phone)
    if (session?.user?.id) {
      if (attempt.userId !== session.user.id && session.user.role !== "ADMIN") {
        return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
      }
    } else {
      const payload = verifyGuestCheckoutToken(guestToken);
      if (!payload || attempt.guestPhone !== payload.phone) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
      }
    }

    const targetStatus = status === "FAILED" ? "FAILED" : "CANCELLED";
    await markPaymentAttemptTerminal({
      razorpayOrderId: razorpayOrderId.trim(),
      status: targetStatus,
      reason: typeof reason === "string" ? reason : undefined,
    });

    return NextResponse.json({ updated: true, status: targetStatus });
  } catch (error) {
    console.error("Cancel payment attempt error:", error instanceof Error ? error.message : "Internal error");
    return NextResponse.json({ message: "Failed to update payment attempt" }, { status: 500 });
  }
}
