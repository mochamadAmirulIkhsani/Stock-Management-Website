#!/usr/bin/env bash
set -euo pipefail

_ENV_DATABASE_URL="${DATABASE_URL:-}"
_ENV_BACKUP_DIR="${BACKUP_DIR:-}"
_ENV_UPLOADS_DIR="${UPLOADS_DIR:-}"
_ENV_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-}"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

[ -n "$_ENV_DATABASE_URL" ] && DATABASE_URL="$_ENV_DATABASE_URL"
[ -n "$_ENV_BACKUP_DIR" ] && BACKUP_DIR="$_ENV_BACKUP_DIR"
[ -n "$_ENV_UPLOADS_DIR" ] && UPLOADS_DIR="$_ENV_UPLOADS_DIR"
[ -n "$_ENV_RETENTION_DAYS" ] && BACKUP_RETENTION_DAYS="$_ENV_RETENTION_DAYS"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
UPLOADS_DIR="${UPLOADS_DIR:-./uploads}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE_NAME="backup-${TIMESTAMP}.tar.gz"

mkdir -p "$BACKUP_DIR"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[backup] Membuat dump database PostgreSQL..."
USE_DIRECT_PG_URL=false
if [ -n "$_ENV_DATABASE_URL" ]; then
  USE_DIRECT_PG_URL=true
elif [ -n "${DATABASE_URL:-}" ] && { [ -f "/.dockerenv" ] || ! printf '%s' "$DATABASE_URL" | grep -qE '@db(:[0-9]+)?(/|$)'; }; then
  USE_DIRECT_PG_URL=true
fi

if [ "$USE_DIRECT_PG_URL" = true ]; then
  pg_dump --no-owner --no-privileges --clean --if-exists "$DATABASE_URL" | gzip > "$TMP_DIR/db.sql.gz"
elif [ -n "${PGHOST:-}" ]; then
  pg_dump --no-owner --no-privileges --clean --if-exists | gzip > "$TMP_DIR/db.sql.gz"
else
  docker compose exec -T db pg_dump \
    --no-owner --no-privileges --clean --if-exists \
    -U "${POSTGRES_USER:-stok_app}" "${POSTGRES_DB:-stok_db}" \
    | gzip > "$TMP_DIR/db.sql.gz"
fi

echo "[backup] Mengarsipkan folder uploads..."
if [ -d "$UPLOADS_DIR" ]; then
  tar -czf "$TMP_DIR/uploads.tar.gz" -C "$UPLOADS_DIR" .
else
  mkdir -p "$TMP_DIR/empty_uploads"
  tar -czf "$TMP_DIR/uploads.tar.gz" -C "$TMP_DIR/empty_uploads" .
fi

tar -czf "$BACKUP_DIR/$ARCHIVE_NAME" -C "$TMP_DIR" db.sql.gz uploads.tar.gz
echo "[backup] Arsip tersimpan di: $BACKUP_DIR/$ARCHIVE_NAME"

echo "[backup] Menghapus cadangan lebih lama dari ${RETENTION_DAYS} hari..."
find "$BACKUP_DIR" -maxdepth 1 -name 'backup-*.tar.gz' -type f -mtime "+${RETENTION_DAYS}" -delete

echo "[backup] Selesai."
