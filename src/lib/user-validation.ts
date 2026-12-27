import { z } from "zod";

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

export const passwordSchema = z
  .string()
  .min(8, "Kata sandi minimal 8 karakter.")
  .max(128, "Kata sandi maksimal 128 karakter.");

export const roleSchema = z.enum(["ADMIN", "STAF"], {
  errorMap: () => ({ message: "Peran harus ADMIN atau STAF." }),
});

export const createUserSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: roleSchema.default("STAF"),
});

export const updateUserSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.username !== undefined ||
      data.email !== undefined ||
      data.role !== undefined ||
      data.isActive !== undefined,
    { message: "Tidak ada perubahan yang dikirim." }
  );

export const resetPasswordSchema = z.object({
  password: passwordSchema,
});

export function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown; cause?: { code?: unknown } }).code ??
    (err as { cause?: { code?: unknown } }).cause?.code;
  return code === "23505";
}
