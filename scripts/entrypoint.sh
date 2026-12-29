#!/usr/bin/env sh
set -eu

mkdir -p "${UPLOADS_DIR:-/app/uploads}"

echo "[entrypoint] Menjalankan migrasi database Drizzle (idempoten)..."
npm run db:migrate

echo "[entrypoint] Menjalankan server Next.js..."
exec "$@"
