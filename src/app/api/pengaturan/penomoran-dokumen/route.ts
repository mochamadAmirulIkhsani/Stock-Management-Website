import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  DocumentNumberingError,
  getDocumentNumberingConfigs,
  updateDocumentNumberingConfigs,
  updateNumberingConfigSchema,
} from "@/lib/document-numbering";

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const data = await getDocumentNumberingConfigs();
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("pengaturan:manage", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = updateNumberingConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data konfigurasi penomoran dokumen tidak valid.",
        },
        { status: 400 }
      );
    }

    const saved = await updateDocumentNumberingConfigs(parsed.data.items, {
      id: actor.id,
      username: actor.username,
    });

    return NextResponse.json(saved, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof DocumentNumberingError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
