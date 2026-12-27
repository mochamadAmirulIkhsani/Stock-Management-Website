#!/usr/bin/env bash
set -euo pipefail

_ENV_DATABASE_URL="${DATABASE_URL:-}"
_ENV_UPLOADS_DIR="${UPLOADS_DIR:-}"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

[ -n "$_ENV_DATABASE_URL" ] && DATABASE_URL="$_ENV_DATABASE_URL"
[ -n "$_ENV_UPLOADS_DIR" ] && UPLOADS_DIR="$_ENV_UPLOADS_DIR"

ARCHIVE_PATH="${1:-}"
AUTO_YES="${2:-}"

if [ -z "$ARCHIVE_PATH" ] || [ ! -f "$ARCHIVE_PATH" ]; then
  echo "Penggunaan: $0 <path-ke-backup-YYYYMMDD-HHMMSS.tar.gz> [--yes]" >&2
  exit 1
fi

if [ "$AUTO_YES" != "--yes" ]; then
  printf "PERINGATAN: Restore akan menimpa database dan file uploads saat ini. Lanjutkan? [y/N] "
  read -r CONFIRM
  case "$CONFIRM" in
    y|Y|yes|YES) ;;
    *)
      echo "Restore dibatalkan."
      exit 1
      ;;
  esac
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

tar -xzf "$ARCHIVE_PATH" -C "$TMP_DIR"

if [ ! -f "$TMP_DIR/db.sql.gz" ]; then
  echo "Error: db.sql.gz tidak ditemukan dalam arsip backup." >&2
  exit 1
fi

echo "[restore] Menghentikan layanan aplikasi (app)..."
docker compose stop app

echo "[restore] Memulihkan database PostgreSQL..."
USE_DIRECT_PG_URL=false
if [ -n "$_ENV_DATABASE_URL" ]; then
  USE_DIRECT_PG_URL=true
elif [ -n "${DATABASE_URL:-}" ] && { [ -f "/.dockerenv" ] || ! printf '%s' "$DATABASE_URL" | grep -qE '@db(:[0-9]+)?(/|$)'; }; then
  USE_DIRECT_PG_URL=true
fi

if [ "$USE_DIRECT_PG_URL" = true ]; then
  gzip -dc "$TMP_DIR/db.sql.gz" | psql -v ON_ERROR_STOP=1 "$DATABASE_URL" >/dev/null
elif [ -f "/.dockerenv" ] && [ -n "${PGHOST:-}" ]; then
  gzip -dc "$TMP_DIR/db.sql.gz" | psql -v ON_ERROR_STOP=1 >/dev/null
else
  gzip -dc "$TMP_DIR/db.sql.gz" | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-stok_app}" -d "${POSTGRES_DB:-stok_db}" >/dev/null
fi

if [ -f "$TMP_DIR/uploads.tar.gz" ]; then
  echo "[restore] Memulihkan folder uploads..."
  if [ -n "${UPLOADS_DIR:-}" ]; then
    mkdir -p "$UPLOADS_DIR"
    tar -xzf "$TMP_DIR/uploads.tar.gz" -C "$UPLOADS_DIR"
  else
    docker compose run --rm -T -v "$TMP_DIR:/restore_src:ro" --entrypoint sh app -c "mkdir -p /app/uploads && tar -xzf /restore_src/uploads.tar.gz -C /app/uploads"
  fi
fi

echo "[restore] Menjalankan kembali layanan aplikasi (app)..."
docker compose start app

echo "[restore] Pemulihan selesai."
