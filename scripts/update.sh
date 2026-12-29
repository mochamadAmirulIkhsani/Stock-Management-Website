#!/usr/bin/env bash
set -euo pipefail

TAG="${1:-}"
SEMVER_REGEX='^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'

if [ -z "$TAG" ] || [ "$TAG" = "latest" ] || ! [[ "$TAG" =~ $SEMVER_REGEX ]]; then
  echo "Error: Wajib menyertakan tag SemVer eksplisit (contoh: v1.2.0). Tag 'latest' tidak diperbolehkan." >&2
  echo "Penggunaan: $0 <semver-tag>" >&2
  exit 1
fi

BACKUP_SCRIPT="${BACKUP_SCRIPT:-./scripts/backup.sh}"

echo "[update] 1/4 Membuat cadangan pra-pembaruan..."
bash "$BACKUP_SCRIPT"

if [ -f ".env" ]; then
  if grep -q '^APP_VERSION=' .env; then
    sed -i.bak "s|^APP_VERSION=.*|APP_VERSION=${TAG}|" .env && rm -f .env.bak
  else
    echo "APP_VERSION=${TAG}" >> .env
  fi
fi

export APP_VERSION="$TAG"

echo "[update] 2/4 Mengunduh image aplikasi versi ${TAG}..."
docker compose pull app

echo "[update] 3/4 Menjalankan migrasi database Drizzle (idempoten)..."
docker compose run --rm app npm run db:migrate

echo "[update] 4/4 Memulai ulang layanan aplikasi..."
docker compose up -d app

echo "[update] Pembaruan ke versi ${TAG} selesai."
