import { NextResponse } from "next/server";
import {
  authErrorResponse,
  hasPermission,
  requireAnyPermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { finalizeStokOpnameSession, StokOpnameError } from "@/lib/stok-opname";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAnyPermission(
      ["stok_opname:create", "stok_opname:finalize"],
      req
    );
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID sesi stok opname tidak valid." },
        { status: 400 }
      );
    }

    const result = await finalizeStokOpnameSession(id, {
      id: session.id,
      username: session.username,
      canFinalizeDirect: hasPermission(session, "stok_opname:finalize"),
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.conflicts ? { conflicts: err.conflicts } : {}),
        },
        { status: err.status }
      );
    }
    throw err;
  }
}
