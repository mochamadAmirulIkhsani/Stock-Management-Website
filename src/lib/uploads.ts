import fs from "node:fs/promises";
import path from "node:path";

const ALLOWED_LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
};

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB

export class InvalidLogoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLogoError";
  }
}

export function getUploadsDir(): string {
  return process.env.UPLOADS_DIR ?? path.resolve(process.cwd(), "uploads");
}

export async function saveStoreLogo(file: File): Promise<string> {
  const ext = ALLOWED_LOGO_TYPES[file.type];
  if (!ext) {
    throw new InvalidLogoError("Format logo harus PNG, JPG, atau WebP.");
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new InvalidLogoError("Ukuran logo maksimal 2 MB.");
  }

  const uploadsDir = getUploadsDir();
  await fs.mkdir(uploadsDir, { recursive: true });

  const filename = `store-logo-${Date.now()}.${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(fullPath, buffer);

  return `/api/uploads/${filename}`;
}

export async function removeUploadedFile(logoPath: string | null): Promise<void> {
  if (!logoPath) return;
  const filename = path.basename(logoPath);
  const fullPath = path.join(getUploadsDir(), filename);
  await fs.rm(fullPath, { force: true }).catch(() => undefined);
}
