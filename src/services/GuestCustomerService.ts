import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { phoneMatchesBoundary } from "../lib/guestAuth";

export interface ResolvedCustomer {
  userId: string;
  isGuestRecord: boolean;
  existingAccountMatched: boolean;
}

export async function resolveOrCreateGuestCustomer(params: {
  phone: string;
  name?: string;
  email?: string;
}): Promise<ResolvedCustomer> {
  const cleanPhone = params.phone;
  const cleanName = params.name?.trim().slice(0, 100) || "Guest Customer";
  const normalizedInputEmail =
    typeof params.email === "string" && params.email.trim()
      ? params.email.trim().toLowerCase()
      : null;

  // 1. Direct match by phone number
  const byPhone = await prisma.user.findUnique({
    where: { phone: cleanPhone },
    select: { id: true, isGuest: true, email: true },
  });

  if (byPhone) {
    return {
      userId: byPhone.id,
      isGuestRecord: byPhone.isGuest,
      existingAccountMatched: !byPhone.isGuest,
    };
  }

  // 2. Match legacy existing customers whose saved addresses contain this exact phone number
  const candidateAddresses = await prisma.address.findMany({
    where: { address: { contains: cleanPhone } },
    orderBy: { createdAt: "desc" },
    take: 5,
    include: {
      user: { select: { id: true, phone: true, isGuest: true } },
    },
  });

  for (const addr of candidateAddresses) {
    if (addr.user && phoneMatchesBoundary(addr.address, cleanPhone)) {
      if (!addr.user.phone) {
        try {
          await prisma.user.update({
            where: { id: addr.user.id },
            data: { phone: cleanPhone },
          });
        } catch {
          // Ignore race if phone was linked concurrently
        }
      }
      return {
        userId: addr.user.id,
        isGuestRecord: addr.user.isGuest,
        existingAccountMatched: !addr.user.isGuest,
      };
    }
  }

  // 3. Create new guest customer record (no password login until optionally activated)
  let emailToUse = `guest_${cleanPhone}@guest.gogreen.local`;
  if (normalizedInputEmail && !normalizedInputEmail.endsWith("@guest.gogreen.local")) {
    const emailTaken = await prisma.user.findUnique({
      where: { email: normalizedInputEmail },
      select: { id: true },
    });
    if (!emailTaken) {
      emailToUse = normalizedInputEmail;
    }
  }

  const existingInternalEmail = await prisma.user.findUnique({
    where: { email: emailToUse },
    select: { id: true, isGuest: true },
  });

  if (existingInternalEmail) {
    return {
      userId: existingInternalEmail.id,
      isGuestRecord: existingInternalEmail.isGuest,
      existingAccountMatched: !existingInternalEmail.isGuest,
    };
  }

  const randomUnusablePassword = await bcrypt.hash(
    crypto.randomBytes(32).toString("hex"),
    10
  );

  const created = await prisma.user.create({
    data: {
      name: cleanName,
      phone: cleanPhone,
      email: emailToUse,
      password: randomUnusablePassword,
      role: "USER",
      isGuest: true,
    },
    select: { id: true, isGuest: true },
  });

  return {
    userId: created.id,
    isGuestRecord: created.isGuest,
    existingAccountMatched: false,
  };
}
