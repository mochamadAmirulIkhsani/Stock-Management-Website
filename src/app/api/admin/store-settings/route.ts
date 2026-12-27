import { eq, isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  InvalidLogoError,
  removeUploadedFile,
  saveStoreLogo,
} from "@/lib/uploads";

const updateSettingsSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Nama usaha wajib diisi (minimal 2 karakter).")
    .max(120, "Nama usaha maksimal 120 karakter."),
  addressContact: z
    .string()
    .trim()
    .max(500, "Alamat & kontak maksimal 500 karakter.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const db = getDb();
    const [settings] = await db
      .select({
        id: storeSettings.id,
        businessName: storeSettings.businessName,
        logoPath: storeSettings.logoPath,
        addressContact: storeSettings.addressContact,
        setupCompletedAt: storeSettings.setupCompletedAt,
      })
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1);

    if (!settings) {
      return NextResponse.json(
        { error: "Pengaturan toko belum diinisialisasi." },
        { status: 404 }
      );
    }

    return NextResponse.json(settings, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requirePermission("pengaturan:manage", req);
    const db = getDb();

    const [current] = await db
      .select()
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1);

    if (!current) {
      return NextResponse.json(
        { error: "Pengaturan toko belum diinisialisasi." },
        { status: 404 }
      );
    }

    const contentType = req.headers.get("content-type") ?? "";
    let rawBusinessName = "";
    let rawAddressContact: string | null = null;
    let logoFile: File | null = null;
    let removeLogo = false;

    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json(
          { error: "Format data JSON tidak valid." },
          { status: 400 }
        );
      }
      rawBusinessName = String((body as Record<string, unknown>).businessName ?? "");
      const addr = (body as Record<string, unknown>).addressContact;
      rawAddressContact = typeof addr === "string" ? addr : null;
      removeLogo = (body as Record<string, unknown>).removeLogo === true;
    } else {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        return NextResponse.json(
          { error: "Format data formulir tidak valid." },
          { status: 400 }
        );
      }
      rawBusinessName = String(formData.get("businessName") ?? "");
      const addrEntry = formData.get("addressContact");
      rawAddressContact = typeof addrEntry === "string" ? addrEntry : null;
      removeLogo = formData.get("removeLogo") === "true";
      const logoEntry = formData.get("logo");
      if (logoEntry instanceof File && logoEntry.size > 0) {
        logoFile = logoEntry;
      }
    }

    const parsed = updateSettingsSchema.safeParse({
      businessName: rawBusinessName,
      addressContact: rawAddressContact,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data pengaturan tidak valid." },
        { status: 400 }
      );
    }

    let nextLogoPath = current.logoPath;
    let newlyUploadedPath: string | null = null;

    if (logoFile) {
      try {
        newlyUploadedPath = await saveStoreLogo(logoFile);
        nextLogoPath = newlyUploadedPath;
      } catch (err) {
        if (err instanceof InvalidLogoError) {
          return NextResponse.json({ error: err.message }, { status: 400 });
        }
        throw err;
      }
    } else if (removeLogo) {
      nextLogoPath = null;
    }

    let updated;
    try {
      updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(storeSettings)
          .set({
            businessName: parsed.data.businessName,
            addressContact: parsed.data.addressContact,
            logoPath: nextLogoPath,
          })
          .where(eq(storeSettings.id, current.id))
          .returning({
            id: storeSettings.id,
            businessName: storeSettings.businessName,
            logoPath: storeSettings.logoPath,
            addressContact: storeSettings.addressContact,
            setupCompletedAt: storeSettings.setupCompletedAt,
          });

        const detailParts = [`Nama usaha: ${parsed.data.businessName}`];
        if (parsed.data.addressContact) {
          detailParts.push(`Alamat/kontak diperbarui`);
        }
        if (newlyUploadedPath) {
          detailParts.push("Logo diperbarui");
        } else if (removeLogo && current.logoPath) {
          detailParts.push("Logo dihapus");
        }

        await recordAuditLog(
          {
            actorUserId: admin.id,
            actorUsername: admin.username,
            action: "SETTINGS_UPDATE",
            details: detailParts.join("; "),
          },
          tx
        );

        return row;
      });
    } catch (err) {
      if (newlyUploadedPath) {
        await removeUploadedFile(newlyUploadedPath);
      }
      throw err;
    }

    if (
      current.logoPath &&
      (newlyUploadedPath || (removeLogo && nextLogoPath === null))
    ) {
      await removeUploadedFile(current.logoPath);
    }

    return NextResponse.json(updated, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
