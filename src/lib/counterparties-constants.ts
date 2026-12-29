import { z } from "zod";

export const TIPE_PELANGGAN_VALUES = [
  "RETAIL",
  "GROSIR",
  "DISTRIBUTOR",
  "LAINNYA",
] as const;

export type TipePelanggan = (typeof TIPE_PELANGGAN_VALUES)[number];

export const TIPE_PELANGGAN_LABELS: Record<TipePelanggan, string> = {
  RETAIL: "Retail",
  GROSIR: "Grosir",
  DISTRIBUTOR: "Distributor",
  LAINNYA: "Lainnya",
};

const optionalNullableText = (maxLen: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLen, {
      message: `${label} maksimal ${maxLen} karakter.`,
    });

const optionalNullableEmail = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine(
    (val) =>
      val === undefined ||
      val === null ||
      (val.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)),
    {
      message: "Format email tidak valid.",
    }
  );

const optionalAutoCode = (label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return undefined;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .refine((val) => val === undefined || val.length <= 100, {
      message: `${label} maksimal 100 karakter.`,
    });

const optionalPaymentTermsDays = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed === "") return null;
      if (!/^-?\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Termin pembayaran harus berupa bilangan bulat non-negatif.",
        });
        return z.NEVER;
      }
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Termin pembayaran tidak boleh bernilai negatif.",
        });
        return z.NEVER;
      }
      return parsed;
    }
    if (!Number.isInteger(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Termin pembayaran harus berupa bilangan bulat non-negatif.",
      });
      return z.NEVER;
    }
    if (val < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Termin pembayaran tidak boleh bernilai negatif.",
      });
      return z.NEVER;
    }
    return val;
  });

const optionalTipePelanggan = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim().toUpperCase();
    if (trimmed === "") return null;
    if (!(TIPE_PELANGGAN_VALUES as readonly string[]).includes(trimmed)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Tipe pelanggan harus salah satu dari RETAIL, GROSIR, DISTRIBUTOR, atau LAINNYA.",
      });
      return z.NEVER;
    }
    return trimmed as TipePelanggan;
  });

export const pemasokCreateSchema = z.object({
  kodePemasok: optionalAutoCode("Kode pemasok"),
  namaPemasok: z
    .string({ required_error: "Nama pemasok wajib diisi." })
    .trim()
    .min(1, "Nama pemasok tidak boleh kosong.")
    .max(200, "Nama pemasok maksimal 200 karakter."),
  contactPerson: optionalNullableText(150, "Nama kontak"),
  phone: optionalNullableText(50, "Nomor telepon"),
  email: optionalNullableEmail,
  address: optionalNullableText(500, "Alamat"),
  npwp: optionalNullableText(50, "NPWP"),
  paymentTermsDays: optionalPaymentTermsDays,
  notes: optionalNullableText(1000, "Catatan"),
});

export const pemasokUpdateSchema = z
  .object({
    kodePemasok: z
      .string()
      .trim()
      .min(1, "Kode pemasok tidak boleh kosong.")
      .max(100, "Kode pemasok maksimal 100 karakter.")
      .optional(),
    namaPemasok: z
      .string()
      .trim()
      .min(1, "Nama pemasok tidak boleh kosong.")
      .max(200, "Nama pemasok maksimal 200 karakter.")
      .optional(),
    contactPerson: optionalNullableText(150, "Nama kontak"),
    phone: optionalNullableText(50, "Nomor telepon"),
    email: optionalNullableEmail,
    address: optionalNullableText(500, "Alamat"),
    npwp: optionalNullableText(50, "NPWP"),
    paymentTermsDays: optionalPaymentTermsDays,
    notes: optionalNullableText(1000, "Catatan"),
    isArchived: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export const pelangganCreateSchema = z.object({
  kodePelanggan: optionalAutoCode("Kode pelanggan"),
  namaPelanggan: z
    .string({ required_error: "Nama pelanggan wajib diisi." })
    .trim()
    .min(1, "Nama pelanggan tidak boleh kosong.")
    .max(200, "Nama pelanggan maksimal 200 karakter."),
  tipePelanggan: optionalTipePelanggan,
  contactPerson: optionalNullableText(150, "Nama kontak"),
  phone: optionalNullableText(50, "Nomor telepon"),
  email: optionalNullableEmail,
  address: optionalNullableText(500, "Alamat"),
  npwp: optionalNullableText(50, "NPWP"),
  notes: optionalNullableText(1000, "Catatan"),
});

export const pelangganUpdateSchema = z
  .object({
    kodePelanggan: z
      .string()
      .trim()
      .min(1, "Kode pelanggan tidak boleh kosong.")
      .max(100, "Kode pelanggan maksimal 100 karakter.")
      .optional(),
    namaPelanggan: z
      .string()
      .trim()
      .min(1, "Nama pelanggan tidak boleh kosong.")
      .max(200, "Nama pelanggan maksimal 200 karakter.")
      .optional(),
    tipePelanggan: optionalTipePelanggan,
    contactPerson: optionalNullableText(150, "Nama kontak"),
    phone: optionalNullableText(50, "Nomor telepon"),
    email: optionalNullableEmail,
    address: optionalNullableText(500, "Alamat"),
    npwp: optionalNullableText(50, "NPWP"),
    notes: optionalNullableText(1000, "Catatan"),
    isArchived: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export interface PemasokItem {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  npwp: string | null;
  paymentTermsDays: number | null;
  notes: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PelangganItem {
  id: number;
  kodePelanggan: string;
  namaPelanggan: string;
  tipePelanggan: TipePelanggan | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  npwp: string | null;
  notes: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}
