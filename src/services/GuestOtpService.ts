import { prisma } from "../lib/prisma";
import { verifyGuestCheckoutToken } from "../lib/guestAuth";

export class GuestOtpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public extras?: Record<string, unknown>
  ) {
    super(message);
    this.name = "GuestOtpError";
  }
}

/**
 * Lightweight guest checkout ownership token helper.
 * Retained for compatibility with payment verification & cancellation routes without any SMS/OTP dependency.
 */
export class GuestOtpService {
  async assertValidGuestToken(token: unknown, expectedPhone?: string | null) {
    const payload = verifyGuestCheckoutToken(token);
    if (!payload) {
      throw new GuestOtpError(
        401,
        "Guest checkout session has expired or is invalid. Please retry checkout."
      );
    }

    if (expectedPhone && payload.phone !== expectedPhone) {
      throw new GuestOtpError(
        403,
        "Checkout session does not match the delivery phone number."
      );
    }

    const challenge = await prisma.otpVerification.findUnique({
      where: { id: payload.challengeId },
    });
    if (!challenge || challenge.phone !== payload.phone || !challenge.verifiedAt) {
      throw new GuestOtpError(
        401,
        "Guest checkout session is invalid. Please retry checkout."
      );
    }

    if (challenge.consumedAt) {
      throw new GuestOtpError(
        409,
        "This checkout session has already been completed."
      );
    }

    return payload;
  }

  async markTokenConsumed(challengeId: string) {
    try {
      await prisma.otpVerification.update({
        where: { id: challengeId },
        data: { consumedAt: new Date() },
      });
    } catch (err) {
      console.error("Failed to mark guest checkout session consumed:", err);
    }
  }
}
