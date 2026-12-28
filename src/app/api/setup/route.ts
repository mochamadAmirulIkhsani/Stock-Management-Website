import { NextResponse } from "next/server";
import { z } from "zod";
import { setSessionCookie } from "@/lib/auth";
import {
  completeInitialSetup,
  isSetupComplete,
  SetupAlreadyCompletedError,
} from "@/lib/setup";
import { validatePasswordWithCurrentPolicy } from "@/lib/system-settings";
import {
  InvalidLogoError,
  removeUploadedFile,
  saveStoreLogo,
} from "@/lib/uploads";

const setupSchema = z.object({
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
    .transform((v) => (v && v.length > 0 ? v : null)),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter.")
    .max(50, "Username maksimal 50 karakter.")
    .regex(/^[a-zA-Z0-9_.-]+$/, "Username hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung."),
  email: z.string().trim().email("Format email tidak valid."),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter.")
    .max(128, "Kata sandi maksimal 128 karakter."),
});

export async function POST(req: Request) {
  if (await isSetupComplete()) {
    return NextResponse.json(
      { error: "Pengaturan awal sudah selesai." },
      { status: 404 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Format data formulir tidak valid." },
      { status: 400 }
    );
  }

  const parsed = setupSchema.safeParse({
    businessName: String(formData.get("businessName") ?? ""),
    addressContact: formData.get("addressContact")
      ? String(formData.get("addressContact"))
      : undefined,
    username: String(formData.get("username") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      { error: firstIssue?.message ?? "Data pengaturan tidak valid." },
      { status: 400 }
    );
  }

  const policyCheck = await validatePasswordWithCurrentPolicy(
    parsed.data.password
  );
  if (!policyCheck.valid) {
    return NextResponse.json({ error: policyCheck.message }, { status: 400 });
  }

  let logoPath: string | null = null;
  const logoEntry = formData.get("logo");
  if (logoEntry instanceof File && logoEntry.size > 0) {
    try {
      logoPath = await saveStoreLogo(logoEntry);
    } catch (err) {
      if (err instanceof InvalidLogoError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
  }

  let adminUserId: number;
  let sessionVersion: number;
  try {
    const result = await completeInitialSetup({
      businessName: parsed.data.businessName,
      addressContact: parsed.data.addressContact,
      logoPath,
      username: parsed.data.username,
      email: parsed.data.email,
      password: parsed.data.password,
    });
    adminUserId = result.adminUserId;
    sessionVersion = result.sessionVersion;
  } catch (err) {
    await removeUploadedFile(logoPath);
    if (err instanceof SetupAlreadyCompletedError) {
      return NextResponse.json(
        { error: "Pengaturan awal sudah selesai." },
        { status: 404 }
      );
    }
    throw err;
  }

  const res = NextResponse.json(
    { ok: true, businessName: parsed.data.businessName },
    { status: 201 }
  );
  setSessionCookie(res, adminUserId, sessionVersion, req);
  return res;
}
