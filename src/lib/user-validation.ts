import { z } from "zod";
import { getPgErrorCode } from "@/lib/master-data";

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Username minimal 3 karakter.")
  .max(50, "Username maksimal 50 karakter.")
  .regex(
    /^[a-zA-Z0-9_.-]+$/,
    "Username hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung."
  );

export const emailSchema = z
  .string()
  .trim()
  .email("Format email tidak valid.")
  .transform((v) => v.toLowerCase());

export const namaLengkapSchema = z
  .string()
  .trim()
  .max(120, "Nama lengkap maksimal 120 karakter.")
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const passwordSchema = z
  .string()
  .min(8, "Kata sandi minimal 8 karakter.")
  .max(128, "Kata sandi maksimal 128 karakter.");

export const roleIdSchema = z
  .number({ invalid_type_error: "Peran tidak valid." })
  .int("Peran tidak valid.")
  .positive("Peran tidak valid.");

export const roleSlugSchema = z
  .string()
  .trim()
  .min(1, "Slug peran tidak valid.");

export const createUserSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  namaLengkap: namaLengkapSchema,
  password: passwordSchema,
  roleId: roleIdSchema.optional(),
  roleSlug: roleSlugSchema.optional(),
});

export const updateUserSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    namaLengkap: namaLengkapSchema,
    roleId: roleIdSchema.optional(),
    roleSlug: roleSlugSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.username !== undefined ||
      data.email !== undefined ||
      data.namaLengkap !== undefined ||
      data.roleId !== undefined ||
      data.roleSlug !== undefined ||
      data.isActive !== undefined,
    { message: "Tidak ada perubahan yang dikirim." }
  );

export const resetPasswordSchema = z.object({
  password: passwordSchema,
});

export const updateProfileSchema = z
  .object({
    namaLengkap: namaLengkapSchema,
    email: emailSchema.optional(),
  })
  .refine(
    (data) => data.namaLengkap !== undefined || data.email !== undefined,
    { message: "Tidak ada perubahan yang dikirim." }
  );

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Kata sandi saat ini wajib diisi."),
  newPassword: passwordSchema,
});

export function isPgUniqueViolation(err: unknown): boolean {
  return getPgErrorCode(err) === "23505";
}
