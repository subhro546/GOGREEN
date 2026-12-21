import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "../../../../lib/prisma";
import { verifyGuestActivationToken } from "../../../../lib/guestAuth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { activationToken, email, password, name } = body || {};

    const payload = verifyGuestActivationToken(activationToken);
    if (!payload) {
      return NextResponse.json(
        { message: "Your account activation link has expired. Please log in or register normally." },
        { status: 401 }
      );
    }

    if (typeof email !== "string" || typeof password !== "string") {
      return NextResponse.json({ message: "Email and password are required." }, { status: 400 });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail) || normalizedEmail.endsWith("@guest.gogreen.local")) {
      return NextResponse.json({ message: "Please provide a valid email address." }, { status: 400 });
    }

    if (password.length < 8) {
      return NextResponse.json(
        { message: "Password must be at least 8 characters long." },
        { status: 400 }
      );
    }

    if (password.length > 128) {
      return NextResponse.json(
        { message: "Password exceeds maximum permitted length." },
        { status: 400 }
      );
    }

    const guestUser = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, phone: true, isGuest: true, name: true },
    });

    if (!guestUser || guestUser.phone !== payload.phone) {
      return NextResponse.json({ message: "Guest record not found." }, { status: 404 });
    }

    if (!guestUser.isGuest) {
      return NextResponse.json(
        { message: "An account already exists for this phone number. Please log in." },
        { status: 400 }
      );
    }

    const existingEmailUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingEmailUser && existingEmailUser.id !== guestUser.id) {
      return NextResponse.json(
        { message: "An account with this email already exists. Please use a different email or log in." },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const cleanName =
      typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : guestUser.name;

    await prisma.user.update({
      where: { id: guestUser.id },
      data: {
        email: normalizedEmail,
        password: hashedPassword,
        name: cleanName,
        isGuest: false,
      },
    });

    return NextResponse.json(
      {
        message: "Account created successfully! You can now track all your orders anytime.",
        email: normalizedEmail,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Activate guest account error:", error instanceof Error ? error.message : "Internal error");
    return NextResponse.json(
      { message: "Could not create account. Please try again." },
      { status: 500 }
    );
  }
}
