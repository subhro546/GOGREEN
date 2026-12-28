import crypto from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../lib/authOptions";
import { prisma } from "../../../lib/prisma";
import { PrismaProductRepository } from "../../../repositories/PrismaProductRepository";
import { PrismaOrderRepository } from "../../../repositories/PrismaOrderRepository";
import { CheckoutService, GuestCheckoutContext } from "../../../services/CheckoutService";
import {
  normalizeIndianPhone,
  signGuestCheckoutToken,
  signOrderViewToken,
} from "../../../lib/guestAuth";
import { resolveOrCreateGuestCustomer } from "../../../services/GuestCustomerService";

// Short-lived idempotency store to prevent duplicate orders from repeated checkout clicks
const CHECKOUT_IDEMPOTENCY_TTL_MS = 30_000;
const checkoutIdempotencyMap = new Map<
  string,
  { state: "IN_FLIGHT"; timestamp: number } | { state: "DONE"; timestamp: number; result: unknown }
>();

function pruneCheckoutIdempotency() {
  const now = Date.now();
  for (const [key, entry] of checkoutIdempotencyMap.entries()) {
    if (now - entry.timestamp > CHECKOUT_IDEMPOTENCY_TTL_MS) {
      checkoutIdempotencyMap.delete(key);
    }
  }
}

export async function POST(req: Request) {
  let activeIdempotencyKey: string | null = null;

  try {
    pruneCheckoutIdempotency();

    const session = await getServerSession(authOptions);
    const body = await req.json();
    const {
      items,
      shippingAddress,
      paymentMethod,
      couponCode,
      phone,
      customerName,
      email,
      idempotencyKey,
    } = body;

    let targetUserId = session?.user?.id || "";
    let guestContext: GuestCheckoutContext | undefined;
    let issuedGuestToken: string | undefined;

    if (!targetUserId) {
      const normalizedPhone = normalizeIndianPhone(phone);
      if (!normalizedPhone) {
        return NextResponse.json(
          { message: "Please enter a valid 10-digit mobile number." },
          { status: 400 }
        );
      }

      const cleanName =
        typeof customerName === "string" ? customerName.trim().slice(0, 100) : "";
      if (!cleanName) {
        return NextResponse.json(
          { message: "Please enter your full name." },
          { status: 400 }
        );
      }

      if (typeof shippingAddress !== "string" || !shippingAddress.trim()) {
        return NextResponse.json(
          { message: "A valid shipping address is required." },
          { status: 400 }
        );
      }

      if (!/\b\d{6}\b/.test(shippingAddress)) {
        return NextResponse.json(
          { message: "Please include a valid 6-digit pincode in your shipping address." },
          { status: 400 }
        );
      }

      const cleanEmail =
        typeof email === "string" && email.trim() ? email.trim().toLowerCase() : undefined;
      if (cleanEmail) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(cleanEmail) || cleanEmail.endsWith("@guest.gogreen.local")) {
          return NextResponse.json(
            { message: "Please enter a valid email address or leave it blank." },
            { status: 400 }
          );
        }
      }

      const resolvedCustomer = await resolveOrCreateGuestCustomer({
        phone: normalizedPhone,
        name: cleanName,
        email: cleanEmail,
      });

      targetUserId = resolvedCustomer.userId;

      // For prepaid or split guest checkout, issue a lightweight non-OTP ownership session token
      // so /api/verify and /api/checkout/cancel can authenticate ownership without SMS/OTP.
      let sessionRef: string | undefined;
      const requestedMethod = String(paymentMethod || "").toLowerCase().trim();
      if (requestedMethod === "prepaid" || requestedMethod === "split") {
        sessionRef = `gsess_${crypto.randomUUID()}`;
        const now = new Date();
        await prisma.otpVerification.create({
          data: {
            id: sessionRef,
            phone: normalizedPhone,
            otpHash: "DIRECT_GUEST_SESSION",
            attempts: 0,
            maxAttempts: 0,
            expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
            resendAfter: now,
            verifiedAt: now,
          },
        });
        issuedGuestToken = signGuestCheckoutToken(sessionRef, normalizedPhone);
      }

      guestContext = {
        guestPhone: normalizedPhone,
        customerName: cleanName,
        customerEmail: cleanEmail,
        otpChallengeId: sessionRef,
        isGuestRecord: resolvedCustomer.isGuestRecord,
      };
    }

    if (typeof idempotencyKey === "string" && idempotencyKey.trim()) {
      const scopedKey = `${targetUserId}:${idempotencyKey.trim()}`;
      const existing = checkoutIdempotencyMap.get(scopedKey);
      if (existing) {
        if (existing.state === "IN_FLIGHT") {
          return NextResponse.json(
            { message: "Your order is already being processed. Please wait." },
            { status: 409 }
          );
        }
        return NextResponse.json(existing.result);
      }
      activeIdempotencyKey = scopedKey;
      checkoutIdempotencyMap.set(scopedKey, { state: "IN_FLIGHT", timestamp: Date.now() });
    }

    const productRepo = new PrismaProductRepository();
    const orderRepo = new PrismaOrderRepository();
    const checkoutService = new CheckoutService(productRepo, orderRepo);

    const result = await checkoutService.processCheckout(
      targetUserId,
      items,
      shippingAddress,
      paymentMethod,
      couponCode,
      guestContext,
      typeof idempotencyKey === "string" && idempotencyKey.trim()
        ? idempotencyKey.trim()
        : undefined
    );

    const resultRecord = result as {
      id?: string;
      orderDbId?: string;
      attemptId?: string;
    };

    const viewToken = signOrderViewToken({
      userId: targetUserId,
      orderId: resultRecord.orderDbId,
      attemptId: resultRecord.attemptId,
      razorpayOrderId: resultRecord.id,
    });

    const responsePayload = {
      ...result,
      viewToken,
      ...(issuedGuestToken ? { guestToken: issuedGuestToken } : {}),
    };

    if (activeIdempotencyKey) {
      checkoutIdempotencyMap.set(activeIdempotencyKey, {
        state: "DONE",
        timestamp: Date.now(),
        result: responsePayload,
      });
    }

    return NextResponse.json(responsePayload);
  } catch (error) {
    if (activeIdempotencyKey) {
      const entry = checkoutIdempotencyMap.get(activeIdempotencyKey);
      if (entry?.state === "IN_FLIGHT") {
        checkoutIdempotencyMap.delete(activeIdempotencyKey);
      }
    }

    const errorMsg = error instanceof Error ? error.message : "Something went wrong during checkout.";
    const isClientError = error instanceof Error && (
      errorMsg.includes("Cart is empty") ||
      errorMsg.includes("Invalid") ||
      errorMsg.includes("Insufficient stock") ||
      errorMsg.includes("Minimum purchase") ||
      errorMsg.includes("shipping address") ||
      errorMsg.includes("customer name") ||
      errorMsg.includes("pincode") ||
      errorMsg.includes("pending COD orders") ||
      errorMsg.includes("Too many") ||
      errorMsg.includes("Cash on Delivery") ||
      errorMsg.includes("Split Payment")
    );
    return NextResponse.json(
      { message: errorMsg },
      { status: isClientError ? 400 : 500 }
    );
  }
}
