import crypto from "crypto";

export const OTP_LENGTH = 6;
export const OTP_EXPIRY_SECONDS = 300; // 5 minutes
export const OTP_RESEND_COOLDOWN_SECONDS = 45;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RATE_LIMIT_MAX_SENDS = 5;
export const OTP_RATE_LIMIT_WINDOW_MINUTES = 15;
export const GUEST_CHECKOUT_TOKEN_TTL_SECONDS = 20 * 60; // 20 minutes
export const ACTIVATION_TOKEN_TTL_SECONDS = 30 * 60; // 30 minutes
export const ORDER_VIEW_TOKEN_TTL_SECONDS = 2 * 60 * 60; // 2 hours

function getSigningSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim()) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXTAUTH_SECRET is required in production");
  }
  return "dev-fallback-secret-for-local-otp-only";
}

export function normalizeIndianPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let digits = input.replace(/[^\d]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (!/^\d{10}$/.test(digits)) {
    return null;
  }
  return digits;
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(challengeId: string, phone: string, otp: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(`otp:${challengeId}:${phone}:${otp.trim()}`)
    .digest("hex");
}

export function verifyOtpHash(
  expectedHash: string,
  challengeId: string,
  phone: string,
  candidateOtp: string
): boolean {
  const actualHash = hashOtp(challengeId, phone, candidateOtp);
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  const actualBuf = Buffer.from(actualHash, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

interface SignedPayload {
  exp: number;
  [key: string]: unknown;
}

function signPayload(payload: SignedPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T extends SignedPayload>(token: unknown): T | null {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(encoded)
      .digest("base64url");

    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface GuestTokenPayload extends SignedPayload {
  typ: "guest_checkout";
  challengeId: string;
  phone: string;
}

export function signGuestCheckoutToken(challengeId: string, phone: string): string {
  return signPayload({
    typ: "guest_checkout",
    challengeId,
    phone,
    exp: Date.now() + GUEST_CHECKOUT_TOKEN_TTL_SECONDS * 1000,
  });
}

export function verifyGuestCheckoutToken(token: unknown): GuestTokenPayload | null {
  const parsed = verifySignedPayload<GuestTokenPayload>(token);
  if (!parsed || parsed.typ !== "guest_checkout" || !parsed.challengeId || !parsed.phone) {
    return null;
  }
  return parsed;
}

export interface ActivationTokenPayload extends SignedPayload {
  typ: "guest_activate";
  userId: string;
  phone: string;
  orderId: string;
}

export function signGuestActivationToken(params: {
  userId: string;
  phone: string;
  orderId: string;
}): string {
  return signPayload({
    typ: "guest_activate",
    userId: params.userId,
    phone: params.phone,
    orderId: params.orderId,
    exp: Date.now() + ACTIVATION_TOKEN_TTL_SECONDS * 1000,
  });
}

export function verifyGuestActivationToken(token: unknown): ActivationTokenPayload | null {
  const parsed = verifySignedPayload<ActivationTokenPayload>(token);
  if (
    !parsed ||
    parsed.typ !== "guest_activate" ||
    !parsed.userId ||
    !parsed.phone ||
    !parsed.orderId
  ) {
    return null;
  }
  return parsed;
}

export interface OrderViewTokenPayload extends SignedPayload {
  typ: "order_view";
  userId: string;
  orderId?: string;
  attemptId?: string;
  razorpayOrderId?: string;
}

export function signOrderViewToken(params: {
  userId: string;
  orderId?: string;
  attemptId?: string;
  razorpayOrderId?: string;
}): string {
  return signPayload({
    typ: "order_view",
    userId: params.userId,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.attemptId ? { attemptId: params.attemptId } : {}),
    ...(params.razorpayOrderId ? { razorpayOrderId: params.razorpayOrderId } : {}),
    exp: Date.now() + ORDER_VIEW_TOKEN_TTL_SECONDS * 1000,
  });
}

export function verifyOrderViewToken(token: unknown): OrderViewTokenPayload | null {
  const parsed = verifySignedPayload<OrderViewTokenPayload>(token);
  if (!parsed || parsed.typ !== "order_view" || !parsed.userId) {
    return null;
  }
  return parsed;
}

export function maskPhoneNumber(phone: string): string {
  if (!phone || phone.length < 4) return "******";
  return `${"•".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`;
}

export function phoneMatchesBoundary(text: string, phone: string): boolean {
  if (!text || !phone) return false;
  const regex = new RegExp(`(?:^|\\D)${phone}(?:\\D|$)`);
  return regex.test(text);
}
