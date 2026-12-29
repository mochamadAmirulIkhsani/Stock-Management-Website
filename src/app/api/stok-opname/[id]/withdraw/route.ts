import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { withdrawBodySchema } from "@/lib/persetujuan";
import { StokOpnameError, withdrawStokOpnameSession } from "@/lib/stok-opname";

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

    let body: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim().length > 0) body = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }
    const parsed = withdrawBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
        { status: 400 }
      );
    }

    const item = await withdrawStokOpnameSession(
      id,
      {
        id: session.id,
        username: session.username,
        isSuperAdmin: session.isSuperAdmin,
      },
      parsed.data?.note ?? null
    );
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
