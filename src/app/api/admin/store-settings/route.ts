import { eq, isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  buildSettingsDiffMetadata,
  formatSettingsDiff,
} from "@/lib/system-settings";
import {
  InvalidLogoError,
  removeUploadedFile,
  saveStoreLogo,
} from "@/lib/uploads";

const optionalTrimmedString = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} maksimal ${max} karakter.`)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalEmailUsahaSchema = z
  .string()
  .trim()
  .max(120, "Email usaha maksimal 120 karakter.")
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v.toLowerCase() : null))
  .refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    "Format email usaha tidak valid."
  );

const updateSettingsSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Nama usaha wajib diisi (minimal 2 karakter).")
    .max(120, "Nama usaha maksimal 120 karakter."),
  addressContact: optionalTrimmedString(500, "Alamat & kontak"),
  npwp: optionalTrimmedString(30, "NPWP"),
  telepon: optionalTrimmedString(40, "Nomor telepon"),
  emailUsaha: optionalEmailUsahaSchema,
  website: optionalTrimmedString(200, "Website"),
});

const PROFIL_USAHA_LABELS = {
  businessName: "Nama usaha",
  addressContact: "Alamat & kontak",
  npwp: "NPWP",
  telepon: "Telepon",
  emailUsaha: "Email usaha",
  website: "Website",
  logoPath: "Logo",
};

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
        npwp: storeSettings.npwp,
        telepon: storeSettings.telepon,
        emailUsaha: storeSettings.emailUsaha,
        website: storeSettings.website,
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
    let rawAddressContact: string | null = current.addressContact;
    let rawNpwp: string | null = current.npwp;
    let rawTelepon: string | null = current.telepon;
    let rawEmailUsaha: string | null = current.emailUsaha;
    let rawWebsite: string | null = current.website;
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
      const record = body as Record<string, unknown>;
      rawBusinessName = String(record.businessName ?? "");
      if ("addressContact" in record) {
        rawAddressContact =
          typeof record.addressContact === "string"
            ? record.addressContact
            : null;
      }
      if ("npwp" in record) {
        rawNpwp = typeof record.npwp === "string" ? record.npwp : null;
      }
      if ("telepon" in record) {
        rawTelepon = typeof record.telepon === "string" ? record.telepon : null;
      }
      if ("emailUsaha" in record) {
        rawEmailUsaha =
          typeof record.emailUsaha === "string" ? record.emailUsaha : null;
      }
      if ("website" in record) {
        rawWebsite = typeof record.website === "string" ? record.website : null;
      }
      removeLogo = record.removeLogo === true;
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
      if (formData.has("addressContact")) {
        const addrEntry = formData.get("addressContact");
        rawAddressContact = typeof addrEntry === "string" ? addrEntry : null;
      }
      if (formData.has("npwp")) {
        const val = formData.get("npwp");
        rawNpwp = typeof val === "string" ? val : null;
      }
      if (formData.has("telepon")) {
        const val = formData.get("telepon");
        rawTelepon = typeof val === "string" ? val : null;
      }
      if (formData.has("emailUsaha")) {
        const val = formData.get("emailUsaha");
        rawEmailUsaha = typeof val === "string" ? val : null;
      }
      if (formData.has("website")) {
        const val = formData.get("website");
        rawWebsite = typeof val === "string" ? val : null;
      }
      removeLogo = formData.get("removeLogo") === "true";
      const logoEntry = formData.get("logo");
      if (logoEntry instanceof File && logoEntry.size > 0) {
        logoFile = logoEntry;
      }
    }

    const parsed = updateSettingsSchema.safeParse({
      businessName: rawBusinessName,
      addressContact: rawAddressContact,
      npwp: rawNpwp,
      telepon: rawTelepon,
      emailUsaha: rawEmailUsaha,
      website: rawWebsite,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data pengaturan tidak valid.",
        },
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
            npwp: parsed.data.npwp,
            telepon: parsed.data.telepon,
            emailUsaha: parsed.data.emailUsaha,
            website: parsed.data.website,
            logoPath: nextLogoPath,
          })
          .where(eq(storeSettings.id, current.id))
          .returning({
            id: storeSettings.id,
            businessName: storeSettings.businessName,
            logoPath: storeSettings.logoPath,
            addressContact: storeSettings.addressContact,
            npwp: storeSettings.npwp,
            telepon: storeSettings.telepon,
            emailUsaha: storeSettings.emailUsaha,
            website: storeSettings.website,
            setupCompletedAt: storeSettings.setupCompletedAt,
          });

        const beforeProfile = {
          businessName: current.businessName,
          addressContact: current.addressContact,
          npwp: current.npwp,
          telepon: current.telepon,
          emailUsaha: current.emailUsaha,
          website: current.website,
          logoPath: current.logoPath,
        };
        const afterProfile = {
          businessName: row.businessName,
          addressContact: row.addressContact,
          npwp: row.npwp,
          telepon: row.telepon,
          emailUsaha: row.emailUsaha,
          website: row.website,
          logoPath: row.logoPath,
        };
        const diffText = formatSettingsDiff(
          "Profil Usaha",
          beforeProfile,
          afterProfile,
          PROFIL_USAHA_LABELS
        );

        await recordAuditLog(
          {
            actorUserId: admin.id,
            actorUsername: admin.username,
            action: "SETTINGS_UPDATE",
            entityType: "SETTINGS",
            entityId: "profil-usaha",
            metadata: buildSettingsDiffMetadata(
              "profil-usaha",
              beforeProfile,
              afterProfile
            ),
            details: diffText,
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
