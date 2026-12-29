import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  createStokOpnameDraft,
  createStokOpnameSchema,
  listStokOpnameSessions,
  StokOpnameError,
} from "@/lib/stok-opname";
import {
  STOK_OPNAME_STATUSES,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

export async function GET(req: Request) {
  try {
    await requirePermission("stok_opname:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const rawGudangId = url.searchParams.get("gudangId");
    const rawStatus = url.searchParams.get("status")?.toUpperCase();
    const rawPage = url.searchParams.get("page");
    const rawPageSize = url.searchParams.get("pageSize");

    const gudangId = rawGudangId
      ? parsePositiveIntId(rawGudangId) ?? undefined
      : undefined;
    const status =
      rawStatus &&
      STOK_OPNAME_STATUSES.includes(rawStatus as StokOpnameStatus)
        ? (rawStatus as StokOpnameStatus)
        : undefined;
    const page = rawPage ? parsePositiveIntId(rawPage) ?? 1 : 1;
    const pageSize = rawPageSize ? parsePositiveIntId(rawPageSize) ?? 20 : 20;

    const result = await listStokOpnameSessions({
      q,
      gudangId,
      status,
      page,
      pageSize,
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

export async function POST(req: Request) {
  try {
    const session = await requirePermission("stok_opname:create", req);
    const body = await req.json().catch(() => null);
    const parsed = createStokOpnameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
        { status: 400 }
      );
    }

    const item = await createStokOpnameDraft(parsed.data, {
      id: session.id,
      username: session.username,
    });

    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
