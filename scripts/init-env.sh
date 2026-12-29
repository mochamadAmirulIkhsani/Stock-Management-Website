#!/usr/bin/env bash
set -euo pipefail

FORCE=false
for arg in "$@"; do
  case "$arg" in
    --force|-f) FORCE=true ;;
  esac
done

if [ -f ".env" ] && [ "$FORCE" = false ]; then
  echo "Error: File .env sudah ada. Gunakan --force untuk menimpa." >&2
  exit 1
fi

if [ ! -f ".env.example" ]; then
  echo "Error: File .env.example tidak ditemukan di direktori saat ini." >&2
  exit 1
fi

generate_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    head -c "$bytes" /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

AUTH_SECRET="$(generate_hex 32)"
POSTGRES_PASSWORD="$(generate_hex 16)"

sed \
  -e "s|CHANGE_ME_AUTH_SECRET|${AUTH_SECRET}|g" \
  -e "s|CHANGE_ME_POSTGRES_PASSWORD|${POSTGRES_PASSWORD}|g" \
  .env.example > .env

chmod 600 .env 2>/dev/null || true

echo "Berhasil membuat .env dengan AUTH_SECRET dan POSTGRES_PASSWORD acak yang unik."
