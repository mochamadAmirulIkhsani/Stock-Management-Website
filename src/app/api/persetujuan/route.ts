import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { listPersetujuan, PersetujuanError } from "@/lib/persetujuan";
import type { ApprovalTab } from "@/lib/persetujuan-constants";

export async function GET(req: Request) {
  try {
    const actor = await requirePermission("persetujuan:view", req);
    const url = new URL(req.url);
    const sp = url.searchParams;

    const rawPage = sp.get("page");
    const rawPageSize = sp.get("pageSize");
    const rawActorId = sp.get("actorId");
    const rawSubmittedBy = sp.get("submittedBy");
    const rawDecidedBy = sp.get("decidedBy");

    const result = await listPersetujuan(
      {
        tab: (sp.get("tab") as ApprovalTab | null) ?? "menunggu",
        q: sp.get("q") ?? undefined,
        documentType: sp.get("documentType") ?? undefined,
        domain: sp.get("domain") ?? undefined,
        action: sp.get("action") ?? undefined,
        actorId:
          rawActorId && /^[1-9]\d*$/.test(rawActorId)
            ? Number(rawActorId)
            : undefined,
        submittedBy:
          rawSubmittedBy && /^[1-9]\d*$/.test(rawSubmittedBy)
            ? Number(rawSubmittedBy)
            : undefined,
        decidedBy:
          rawDecidedBy && /^[1-9]\d*$/.test(rawDecidedBy)
            ? Number(rawDecidedBy)
            : undefined,
        from: sp.get("from") ?? undefined,
        to: sp.get("to") ?? undefined,
        page: rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : undefined,
        pageSize:
          rawPageSize && /^\d+$/.test(rawPageSize)
            ? Number(rawPageSize)
            : undefined,
      },
      actor
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof PersetujuanError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
