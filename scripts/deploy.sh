#!/usr/bin/env bash
# =============================================================================
# scripts/deploy.sh — deploy SINF One Gate Auth Node dari image GHCR
# -----------------------------------------------------------------------------
# Build image dilakukan oleh GitHub Actions (`.github/workflows/build.yml`).
# Script ini hanya menarik image yang sudah jadi lalu menjalankan stack.
#
# Pakai:
#   ./scripts/deploy.sh                     # tag default (latest)
#   ./scripts/deploy.sh sha-<commit>        # tag immutable (disarankan)
#   IMAGE_TAG=dev ./scripts/deploy.sh       # tag lain
#
# Konfigurasi backend diambil dari file di server (tidak di-commit):
#   backend/.env.production  → default produksi
#   backend/.env             → override/secret lokal
# File tersebut diekspor jadi environment variables, lalu dibaca
# `docker-compose.yml` (compose yang sama dipakai di Portainer).
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="docker-compose.yml"
IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
IMAGE_NAMESPACE="${IMAGE_NAMESPACE:-researchlaboratory-sinf-fst-uinsa}"

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "ERROR: $COMPOSE_FILE tidak ditemukan (jalankan dari root repo)" >&2
  exit 1
fi

# --- env yang wajib ada di server (tidak di-commit) --------------------------
for f in backend/.env.production backend/.env .env; do
  if [ ! -f "$f" ]; then
    echo "ERROR: file env '$f' belum ada di server" >&2
    exit 1
  fi
done

# --- muat env file ke shell (file terakhir menimpa) --------------------------
# Hanya baris KEY=VALUE; komentar dan baris kosong diabaikan.
load_env_file() {
  local file="$1"
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"   # trim kiri
    [ -z "$line" ] && continue
    case "$line" in \#*) continue ;; esac
    case "$line" in *=*) ;; *) continue ;; esac
    local key="${line%%=*}"
    local value="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"       # trim kanan key
    value="${value#"${value%%[![:space:]]*}"}"  # trim kiri value
    value="${value%"${value##*[![:space:]]}"}"  # trim kanan value
    # buang komentar inline & tanda kutip pembungkus
    value="${value%% #*}"
    value="${value%\"}"; value="${value#\"}"
    value="${value%\'}"; value="${value#\'}"
    export "$key=$value"
  done < "$file"
}

load_env_file backend/.env.production
load_env_file backend/.env
load_env_file .env

export IMAGE_TAG IMAGE_NAMESPACE

# --- login GHCR -------------------------------------------------------------
if [ -n "${GHCR_TOKEN:-}" ]; then
  echo "==> Login ke ghcr.io sebagai ${GHCR_USER:-labsifst}"
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "${GHCR_USER:-labsifst}" --password-stdin
else
  echo "==> Lewati login GHCR (GHCR_TOKEN tidak diset)"
fi

echo "==> Pull image tag ${IMAGE_TAG}"
docker compose -f "$COMPOSE_FILE" pull

echo "==> Migrasi database (alembic upgrade head)"
docker compose -f "$COMPOSE_FILE" run --rm backend alembic upgrade head

echo "==> Start / recreate container"
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

echo "==> Status container"
docker compose -f "$COMPOSE_FILE" ps

# --- health check -----------------------------------------------------------
# Port & prefix diambil dari env yang sama dengan compose (sudah di-export di
# atas). Prefix API wajib, tanpa default — kalau lupa, compose sudah menolak
# lebih dulu.
FE_PORT="${FE_PORT:?FE_PORT wajib diisi}"
BE_PORT="${BE_PORT:?BE_PORT wajib diisi}"
API_PREFIX="${API_PREFIX:?API_PREFIX wajib diisi}"

echo "==> Health check (FE ${FE_PORT}, BE ${BE_PORT}, prefix ${API_PREFIX})"
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${FE_PORT}/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

curl -fsS "http://127.0.0.1:${FE_PORT}/healthz" && echo " <- FE ok"
curl -fsS "http://127.0.0.1:${FE_PORT}${API_PREFIX}/settings/public" && echo " <- API via FE ok"
curl -fsS "http://127.0.0.1:${BE_PORT}/health" && echo " <- API direct ok"
