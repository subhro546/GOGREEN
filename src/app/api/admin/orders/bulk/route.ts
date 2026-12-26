import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../../../lib/authOptions";
import { AdminOrderError, AdminOrderService } from "../../../../../services/AdminOrderService";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== "ADMIN") {
      return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const service = new AdminOrderService();
    const result = await service.processBulkAction({
      action: body.action,
      targetStatus: body.targetStatus,
      orderIds: body.orderIds,
      shipments: body.shipments,
      cancellationReason: body.cancellationReason,
      idempotencyKey: body.idempotencyKey,
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AdminOrderError) {
      return NextResponse.json(
        { message: error.message },
        { status: error.statusCode }
      );
    }

    console.error("Bulk order action error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { message: "Failed to process bulk order action" },
      { status: 500 }
    );
  }
}
