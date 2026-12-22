import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "../../../../../lib/authOptions";
import { prisma } from "../../../../../lib/prisma";
import { verifyReviewPurchaseEligibility } from "../../../../../services/VerifiedReviewService";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await params;
    const productId = (resolvedParams.id || "").trim();

    if (!productId) {
      return NextResponse.json({ error: "Product ID is required" }, { status: 400 });
    }

    const url = new URL(request.url);
    const includeEligibility = url.searchParams.get("includeEligibility") === "1";
    const orderIdParam = url.searchParams.get("orderId") || undefined;
    const phoneParam = url.searchParams.get("phone") || undefined;
    const viewToken = request.headers.get("x-order-view-token") || undefined;

    const reviews = await prisma.review.findMany({
      where: { productId },
      include: {
        user: {
          select: { name: true },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!includeEligibility) {
      return NextResponse.json(reviews);
    }

    const session = await getServerSession(authOptions);
    const eligibility = await verifyReviewPurchaseEligibility({
      productId,
      sessionUserId: session?.user?.id || null,
      orderIdInput: orderIdParam,
      phoneInput: phoneParam,
      viewToken,
    });

    return NextResponse.json({
      reviews,
      eligibility: eligibility.eligible
        ? {
            eligible: true,
            alreadyReviewed: false,
            displayOrderId: eligibility.displayOrderId,
            reviewerName: eligibility.reviewerName,
          }
        : {
            eligible: false,
            alreadyReviewed: eligibility.alreadyReviewed,
            reason: eligibility.reason,
          },
    });
  } catch (error) {
    console.error("Error fetching product reviews:", error);
    return NextResponse.json({ error: "Failed to fetch reviews" }, { status: 500 });
  }
}
