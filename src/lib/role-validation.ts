import { z } from "zod";
import { getPgErrorCode } from "@/lib/master-data";
import { ALL_PERMISSION_CODES, type PermissionCode } from "@/lib/rbac";

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSION_CODES);

export function slugifyRoleName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export const roleNameSchema = z
  .string()
  .trim()
  .min(2, "Nama peran minimal 2 karakter.")
  .max(80, "Nama peran maksimal 80 karakter.");

export const roleSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug peran minimal 2 karakter.")
  .max(60, "Slug peran maksimal 60 karakter.")
  .regex(
    /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/,
    "Slug peran hanya boleh huruf kecil, angka, garis bawah, atau tanda hubung."
  );

export const roleDescriptionSchema = z
  .string()
  .trim()
  .max(300, "Deskripsi peran maksimal 300 karakter.")
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const permissionCodesSchema = z
  .array(z.string().trim().min(1))
  .superRefine((codes, ctx) => {
    for (const code of codes) {
      if (!VALID_PERMISSION_SET.has(code)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Hak akses '${code}' tidak dikenal.`,
        });
        return;
      }
    }
  })
  .transform((codes) => Array.from(new Set(codes)) as PermissionCode[]);

export const createRoleSchema = z.object({
  name: roleNameSchema,
  slug: z.string().trim().optional(),
  description: roleDescriptionSchema,
  permissions: permissionCodesSchema.optional().default([]),
});

export const updateRoleSchema = z
  .object({
    name: roleNameSchema.optional(),
    description: roleDescriptionSchema,
    permissions: permissionCodesSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.permissions !== undefined,
    { message: "Tidak ada perubahan yang dikirim." }
  );

export function isPgForeignKeyViolation(err: unknown): boolean {
  return getPgErrorCode(err) === "23503";
}
