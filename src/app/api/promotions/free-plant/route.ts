import { NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getConfiguredFreePlantProductId } from "../../../../lib/promotions";

export const dynamic = "force-dynamic";

export async function GET() {
  const productId = getConfiguredFreePlantProductId();
  if (!productId) {
    return NextResponse.json({ configured: false, available: false, product: null });
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        images: true,
        category: true,
        stock: true,
      },
    });

    if (!product) {
      return NextResponse.json({ configured: true, available: false, product: null });
    }

    let imageUrl: string | null = null;
    try {
      const parsed = JSON.parse(product.images);
      if (Array.isArray(parsed) && typeof parsed[0] === "string") {
        imageUrl = parsed[0];
      }
    } catch {
      imageUrl = null;
    }

    return NextResponse.json({
      configured: true,
      available: product.stock > 0,
      product: {
        id: product.id,
        name: product.name,
        category: product.category,
        image: imageUrl,
        stock: product.stock,
      },
    });
  } catch (error) {
    console.error("Failed to fetch free promotional plant:", error);
    return NextResponse.json({ configured: true, available: false, product: null });
  }
}
