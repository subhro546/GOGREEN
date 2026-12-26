import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../../../lib/authOptions";
import { AdminOrderError, AdminOrderService } from "../../../../../services/AdminOrderService";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== "ADMIN") {
      return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    const body = await req.json();
    const { status, shippingProvider, awbNumber, cancellationReason } = body;

    const service = new AdminOrderService();
    const result = await service.updateSingleOrder({
      orderId: id,
      status,
      shippingProvider,
      awbNumber,
      cancellationReason,
    });

    return NextResponse.json({
      message: result.message,
      order: result.order,
    });
  } catch (error) {
    if (error instanceof AdminOrderError) {
      return NextResponse.json(
        { message: error.message },
        { status: error.statusCode }
      );
    }

    console.error("Update order error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { message: "Failed to update order" },
      { status: 500 }
    );
  }
}
