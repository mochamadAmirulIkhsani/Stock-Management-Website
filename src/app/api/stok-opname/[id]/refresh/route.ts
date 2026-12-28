import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { refreshStokOpnameDraft, StokOpnameError } from "@/lib/stok-opname";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAnyPermission(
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

    const body = await req.json().catch(() => ({}));
    const resetCountedForConflicts = Boolean(
      body &&
        typeof body === "object" &&
        "resetCountedForConflicts" in body &&
        (body as { resetCountedForConflicts?: unknown })
          .resetCountedForConflicts
    );

    const result = await refreshStokOpnameDraft(id, {
      resetCountedForConflicts,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
