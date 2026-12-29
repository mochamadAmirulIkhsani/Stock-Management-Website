import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  adjustmentReasonUpdateSchema,
  deleteAdjustmentReason,
  GudangDomainError,
  updateAdjustmentReason,
} from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("pengaturan:manage", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID alasan penyesuaian tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = adjustmentReasonUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data alasan penyesuaian stok tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const updated = await updateAdjustmentReason(id, parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ item: updated }, { status: 200 });
    } catch (err) {
      if (err instanceof GudangDomainError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: "Nama alasan penyesuaian sudah digunakan." },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("pengaturan:manage", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID alasan penyesuaian tidak valid." },
        { status: 400 }
      );
    }

    try {
      const deleted = await deleteAdjustmentReason(id, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
    } catch (err) {
      if (err instanceof GudangDomainError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
