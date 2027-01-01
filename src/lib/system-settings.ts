import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import { systemSettings } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  DEFAULT_NOTIFIKASI_SETTINGS,
  type NotifikasiSettings,
} from "@/lib/notifications-constants";
import {
  AUDIT_RETENTION_VALUES,
  AUDIT_RETENTION_LABELS,
  DEFAULT_INVENTARIS_APPROVAL_SETTINGS,
  DEFAULT_PEMBELIAN_SETTINGS,
  SUPPORTED_CURRENCIES,
  SUPPORTED_DATE_FORMATS,
  SUPPORTED_TIMEZONES,
  type AuditRetention,
  type InventarisApprovalSettings,
  type PembelianSettings,
  type UmumSettings,
} from "@/lib/system-settings-constants";

export {
  AUDIT_RETENTION_VALUES,
  AUDIT_RETENTION_LABELS,
  DEFAULT_INVENTARIS_APPROVAL_SETTINGS,
  DEFAULT_PEMBELIAN_SETTINGS,
  SUPPORTED_CURRENCIES,
  SUPPORTED_DATE_FORMATS,
  SUPPORTED_TIMEZONES,
  type AuditRetention,
  type InventarisApprovalSettings,
  type PembelianSettings,
  type UmumSettings,
};

export const umumSettingsSchema = z.object({
  currency: z.enum(SUPPORTED_CURRENCIES, {
    errorMap: () => ({ message: "Mata uang tidak didukung." }),
  }),
  timezone: z.enum(SUPPORTED_TIMEZONES, {
    errorMap: () => ({ message: "Zona waktu tidak didukung." }),
  }),
  dateFormat: z.enum(SUPPORTED_DATE_FORMATS, {
    errorMap: () => ({ message: "Format tanggal tidak didukung." }),
  }),
  supportContact: z
    .string()
    .trim()
    .max(300, "Kontak bantuan maksimal 300 karakter.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const DEFAULT_UMUM_SETTINGS: UmumSettings = {
  currency: "IDR",
  timezone: "Asia/Jakarta",
  dateFormat: "DD/MM/YYYY",
  supportContact: null,
};

export const keamananSettingsSchema = z.object({
  passwordMinLength: z
    .number({ invalid_type_error: "Panjang minimal kata sandi harus angka." })
    .int("Panjang minimal kata sandi harus bilangan bulat.")
    .min(8, "Panjang minimal kata sandi minimal 8 karakter.")
    .max(16, "Panjang minimal kata sandi maksimal 16 karakter."),
  passwordRequireAlphanumeric: z.boolean(),
  passwordRequireSymbols: z.boolean(),
  lockoutMaxAttempts: z
    .number({ invalid_type_error: "Maksimal percobaan gagal harus angka." })
    .int("Maksimal percobaan gagal harus bilangan bulat.")
    .min(3, "Maksimal percobaan gagal minimal 3 kali.")
    .max(20, "Maksimal percobaan gagal maksimal 20 kali."),
  lockoutWindowMinutes: z
    .number({ invalid_type_error: "Jendela waktu percobaan gagal harus angka." })
    .int("Jendela waktu percobaan gagal harus bilangan bulat.")
    .min(1, "Jendela waktu minimal 1 menit.")
    .max(120, "Jendela waktu maksimal 120 menit."),
  lockoutDurationMinutes: z
    .number({ invalid_type_error: "Durasi kunci akun harus angka." })
    .int("Durasi kunci akun harus bilangan bulat.")
    .min(1, "Durasi kunci akun minimal 1 menit.")
    .max(1440, "Durasi kunci akun maksimal 1440 menit."),
  sessionTtlDays: z
    .number({ invalid_type_error: "Masa berlaku sesi harus angka." })
    .int("Masa berlaku sesi harus bilangan bulat.")
    .min(1, "Masa berlaku sesi minimal 1 hari.")
    .max(30, "Masa berlaku sesi maksimal 30 hari."),
  idleTimeoutMinutes: z
    .number({ invalid_type_error: "Batas waktu diam harus angka." })
    .int("Batas waktu diam harus bilangan bulat.")
    .min(5, "Batas waktu diam minimal 5 menit.")
    .max(1440, "Batas waktu diam maksimal 1440 menit."),
  auditRetention: z
    .enum(AUDIT_RETENTION_VALUES, {
      errorMap: () => ({ message: "Kebijakan retensi log aktivitas tidak valid." }),
    })
    .default("PERMANENT"),
});

export type KeamananSettings = z.infer<typeof keamananSettingsSchema>;

export const DEFAULT_KEAMANAN_SETTINGS: KeamananSettings = {
  passwordMinLength: 8,
  passwordRequireAlphanumeric: true,
  passwordRequireSymbols: false,
  lockoutMaxAttempts: 5,
  lockoutWindowMinutes: 15,
  lockoutDurationMinutes: 15,
  sessionTtlDays: 7,
  idleTimeoutMinutes: 480,
  auditRetention: "PERMANENT",
};

const SECRET_KEY_PATTERN =
  /^(password|passwordHash|password_hash|secret|apiKey|api_key|token|privateKey|private_key)$/i;

function stringifyDiffValue(val: unknown): string {
  if (val === null || val === undefined || val === "") {
    return "-";
  }
  if (typeof val === "boolean") {
    return val ? "Aktif" : "Nonaktif";
  }
  return String(val);
}

export function formatSettingsDiff(
  sectionLabel: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fieldLabels?: Record<string, string>
): string {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const diffs: string[] = [];

  for (const key of keys) {
    if (SECRET_KEY_PATTERN.test(key)) {
      continue;
    }
    const prevVal = before[key] ?? null;
    const nextVal = after[key] ?? null;
    if (prevVal !== nextVal) {
      const label = fieldLabels?.[key] ?? key;
      diffs.push(
        `${label}: ${stringifyDiffValue(prevVal)} -> ${stringifyDiffValue(nextVal)}`
      );
    }
  }

  if (diffs.length === 0) {
    return `${sectionLabel}: tidak ada perubahan`;
  }
  return `${sectionLabel}: ${diffs.join("; ")}`;
}

export function buildSettingsDiffMetadata(
  sectionKey: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>
): Record<string, unknown> {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const beforeSafe: Record<string, unknown> = {};
  const afterSafe: Record<string, unknown> = {};
  const changedFields: string[] = [];

  for (const key of keys) {
    if (SECRET_KEY_PATTERN.test(key)) continue;
    const prevVal = before[key] ?? null;
    const nextVal = after[key] ?? null;
    if (prevVal !== nextVal) {
      beforeSafe[key] = prevVal;
      afterSafe[key] = nextVal;
      changedFields.push(key);
    }
  }

  return {
    section: sectionKey,
    changedFields,
    before: beforeSafe,
    after: afterSafe,
  };
}

const UMUM_FIELD_LABELS: Record<keyof UmumSettings, string> = {
  currency: "Mata uang",
  timezone: "Zona waktu",
  dateFormat: "Format tanggal",
  supportContact: "Kontak bantuan",
};

const KEAMANAN_FIELD_LABELS: Record<keyof KeamananSettings, string> = {
  passwordMinLength: "Min. panjang kata sandi",
  passwordRequireAlphanumeric: "Wajib huruf & angka",
  passwordRequireSymbols: "Wajib simbol",
  lockoutMaxAttempts: "Maks. gagal login",
  lockoutWindowMinutes: "Jendela gagal login (menit)",
  lockoutDurationMinutes: "Durasi kunci akun (menit)",
  sessionTtlDays: "Masa berlaku sesi (hari)",
  idleTimeoutMinutes: "Batas diam sesi (menit)",
  auditRetention: "Retensi log aktivitas",
};

export async function getUmumSettings(
  db: Pick<AppDatabase, "select"> = getDb()
): Promise<UmumSettings> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "umum"))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_UMUM_SETTINGS };
  }

  const parsed = umumSettingsSchema.safeParse({
    ...DEFAULT_UMUM_SETTINGS,
    ...(typeof row.value === "object" && row.value !== null ? row.value : {}),
  });

  return parsed.success ? parsed.data : { ...DEFAULT_UMUM_SETTINGS };
}

export async function updateUmumSettings(
  input: UmumSettings,
  actor: { id: number; username: string }
): Promise<UmumSettings> {
  const db = getDb();
  const previous = await getUmumSettings();

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({
        key: "umum",
        value: input,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: input,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "umum",
        metadata: buildSettingsDiffMetadata("umum", previous, input),
        details: formatSettingsDiff(
          "Pengaturan Umum",
          previous,
          input,
          UMUM_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return input;
}

export async function getKeamananSettings(): Promise<KeamananSettings> {
  const db = getDb();
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "keamanan"))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_KEAMANAN_SETTINGS };
  }

  const parsed = keamananSettingsSchema.safeParse({
    ...DEFAULT_KEAMANAN_SETTINGS,
    ...(typeof row.value === "object" && row.value !== null ? row.value : {}),
  });

  return parsed.success ? parsed.data : { ...DEFAULT_KEAMANAN_SETTINGS };
}

export async function updateKeamananSettings(
  input: KeamananSettings,
  actor: { id: number; username: string }
): Promise<KeamananSettings> {
  const db = getDb();
  const previous = await getKeamananSettings();

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({
        key: "keamanan",
        value: input,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: input,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "keamanan",
        metadata: buildSettingsDiffMetadata("keamanan", previous, input),
        details: formatSettingsDiff(
          "Pengaturan Keamanan",
          previous,
          input,
          KEAMANAN_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return input;
}

export function validatePasswordAgainstPolicy(
  password: string,
  policy: Pick<
    KeamananSettings,
    | "passwordMinLength"
    | "passwordRequireAlphanumeric"
    | "passwordRequireSymbols"
  >
): { valid: true } | { valid: false; message: string } {
  if (password.length > 128) {
    return { valid: false, message: "Kata sandi maksimal 128 karakter." };
  }
  if (password.length < policy.passwordMinLength) {
    return {
      valid: false,
      message: `Kata sandi minimal ${policy.passwordMinLength} karakter.`,
    };
  }
  if (policy.passwordRequireAlphanumeric) {
    const hasLetter = /[a-zA-Z]/.test(password);
    const hasDigit = /[0-9]/.test(password);
    if (!hasLetter || !hasDigit) {
      return {
        valid: false,
        message: "Kata sandi harus mengandung kombinasi huruf dan angka.",
      };
    }
  }
  if (policy.passwordRequireSymbols) {
    const hasSymbol = /[^a-zA-Z0-9]/.test(password);
    if (!hasSymbol) {
      return {
        valid: false,
        message:
          "Kata sandi harus mengandung minimal satu simbol (contoh: !@#$%^&*).",
      };
    }
  }
  return { valid: true };
}

export async function validatePasswordWithCurrentPolicy(
  password: string
): Promise<{ valid: true } | { valid: false; message: string }> {
  const policy = await getKeamananSettings();
  return validatePasswordAgainstPolicy(password, policy);
}

const MAX_APPROVAL_THRESHOLD_IDR = 1_000_000_000_000;

export const pembelianSettingsSchema = z.object({
  defaultPpnPercent: z
    .number({ invalid_type_error: "PPN bawaan harus berupa angka." })
    .min(0, "PPN bawaan minimal 0%.")
    .max(100, "PPN bawaan maksimal 100%.")
    .transform((v) => Math.round(v * 100) / 100),
  defaultPaymentTermsDays: z
    .number({ invalid_type_error: "Termin pembayaran bawaan harus berupa angka." })
    .int("Termin pembayaran bawaan harus bilangan bulat.")
    .min(0, "Termin pembayaran minimal 0 hari.")
    .max(365, "Termin pembayaran maksimal 365 hari."),
  requirePrApproval: z.boolean(),
  requirePoApproval: z.boolean(),
  poApprovalThresholdIdr: z
    .number({ invalid_type_error: "Ambang batas persetujuan PO harus berupa angka." })
    .min(0, "Ambang batas persetujuan PO tidak boleh negatif.")
    .max(
      MAX_APPROVAL_THRESHOLD_IDR,
      "Ambang batas persetujuan PO melebihi batas maksimum."
    )
    .transform((v) => Math.round(v * 100) / 100),
  overduePoGraceDays: z
    .number({ invalid_type_error: "Masa tenggang keterlambatan PO harus berupa angka." })
    .int("Masa tenggang keterlambatan PO harus bilangan bulat.")
    .min(0, "Masa tenggang minimal 0 hari.")
    .max(90, "Masa tenggang maksimal 90 hari."),
});

export const inventarisApprovalSettingsSchema = z.object({
  requireAdjApproval: z.boolean(),
  requireOpnameApproval: z.boolean(),
  requireTransferApproval: z.boolean(),
  requireOutboundApproval: z.boolean(),
  outboundApprovalThresholdIdr: z
    .number({
      invalid_type_error:
        "Ambang batas persetujuan Barang Keluar harus berupa angka.",
    })
    .min(0, "Ambang batas persetujuan Barang Keluar tidak boleh negatif.")
    .max(
      MAX_APPROVAL_THRESHOLD_IDR,
      "Ambang batas persetujuan Barang Keluar melebihi batas maksimum."
    )
    .transform((v) => Math.round(v * 100) / 100),
});

const PEMBELIAN_FIELD_LABELS: Record<keyof PembelianSettings, string> = {
  defaultPpnPercent: "PPN bawaan (%)",
  defaultPaymentTermsDays: "Termin pembayaran bawaan (hari)",
  requirePrApproval: "Persetujuan Permintaan Pembelian (PR)",
  requirePoApproval: "Persetujuan Pesanan Pembelian (PO)",
  poApprovalThresholdIdr: "Ambang batas persetujuan PO (IDR)",
  overduePoGraceDays: "Masa tenggang PO terlambat (hari)",
};

const INVENTARIS_APPROVAL_FIELD_LABELS: Record<
  keyof InventarisApprovalSettings,
  string
> = {
  requireAdjApproval: "Persetujuan Penyesuaian Stok (ADJ)",
  requireOpnameApproval: "Persetujuan Stok Opname (OPN)",
  requireTransferApproval: "Persetujuan Transfer Stok (TRF)",
  requireOutboundApproval: "Persetujuan Barang Keluar (OUT)",
  outboundApprovalThresholdIdr: "Ambang batas persetujuan Barang Keluar (IDR)",
};

export async function getPembelianSettings(
  db: Pick<AppDatabase, "select"> = getDb()
): Promise<PembelianSettings> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "pembelian"))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_PEMBELIAN_SETTINGS };
  }

  const parsed = pembelianSettingsSchema.safeParse({
    ...DEFAULT_PEMBELIAN_SETTINGS,
    ...(typeof row.value === "object" && row.value !== null ? row.value : {}),
  });

  return parsed.success ? parsed.data : { ...DEFAULT_PEMBELIAN_SETTINGS };
}

export async function updatePembelianSettings(
  input: PembelianSettings,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PembelianSettings> {
  const previous = await getPembelianSettings(db);

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({
        key: "pembelian",
        value: input,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: input,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "pembelian",
        metadata: buildSettingsDiffMetadata("pembelian", previous, input),
        details: formatSettingsDiff(
          "Pengaturan Pembelian",
          previous,
          input,
          PEMBELIAN_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return input;
}

export async function getInventarisApprovalSettings(
  db: Pick<AppDatabase, "select"> = getDb()
): Promise<InventarisApprovalSettings> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "inventaris"))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_INVENTARIS_APPROVAL_SETTINGS };
  }

  const parsed = inventarisApprovalSettingsSchema.safeParse({
    ...DEFAULT_INVENTARIS_APPROVAL_SETTINGS,
    ...(typeof row.value === "object" && row.value !== null ? row.value : {}),
  });

  return parsed.success
    ? parsed.data
    : { ...DEFAULT_INVENTARIS_APPROVAL_SETTINGS };
}

export async function updateInventarisApprovalSettings(
  input: InventarisApprovalSettings,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<InventarisApprovalSettings> {
  const previous = await getInventarisApprovalSettings(db);

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({
        key: "inventaris",
        value: input,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: input,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "inventaris",
        metadata: buildSettingsDiffMetadata("inventaris", previous, input),
        details: formatSettingsDiff(
          "Pengaturan Persetujuan Inventaris",
          previous,
          input,
          INVENTARIS_APPROVAL_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return input;
}

export const notifikasiSettingsSchema = z.object({
  lowStock: z.boolean(),
  approval: z.boolean(),
  operational: z.boolean(),
  security: z.boolean(),
});

const NOTIFIKASI_FIELD_LABELS: Record<keyof NotifikasiSettings, string> = {
  lowStock: "Stok Menipis & Habis",
  approval: "Siklus Persetujuan",
  operational: "Tonggak Operasional",
  security: "Keamanan Akun Pribadi",
};

export async function getNotifikasiSettings(
  db: Pick<AppDatabase, "select"> = getDb()
): Promise<NotifikasiSettings> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "notifikasi"))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_NOTIFIKASI_SETTINGS };
  }

  const parsed = notifikasiSettingsSchema.safeParse({
    ...DEFAULT_NOTIFIKASI_SETTINGS,
    ...(typeof row.value === "object" && row.value !== null ? row.value : {}),
  });

  return parsed.success ? parsed.data : { ...DEFAULT_NOTIFIKASI_SETTINGS };
}

export async function updateNotifikasiSettings(
  input: NotifikasiSettings,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<NotifikasiSettings> {
  const previous = await getNotifikasiSettings(db);

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({
        key: "notifikasi",
        value: input,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: input,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "notifikasi",
        metadata: buildSettingsDiffMetadata("notifikasi", previous, input),
        details: formatSettingsDiff(
          "Pengaturan Notifikasi",
          previous,
          input,
          NOTIFIKASI_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return input;
}
