#!/bin/sh
# =============================================================================
# 25-runtime-config.sh — generate runtime-config.js untuk frontend
# -----------------------------------------------------------------------------
# Vite membake VITE_* saat build, jadi prefix API yang di-bake tidak bisa
# diubah tanpa rebuild image. Script ini menulis ulang
# /usr/share/nginx/html/runtime-config.js dari env container, sehingga
# API_PREFIX (satu sumber kebenaran) berlaku untuk FE, nginx, dan backend
# sekaligus — termasuk saat image yang sama dipakai untuk prefix berbeda.
#
# Nilai kosong → FE pakai nilai build-time (import.meta.env).
# =============================================================================

set -e

TEMPLATE=/etc/nginx/runtime-config.js.template
OUTPUT=/usr/share/nginx/html/runtime-config.js

[ -f "$TEMPLATE" ] || exit 0

API_PREFIX="${API_PREFIX:-}"
API_ORIGIN="${API_ORIGIN:-}"

export API_PREFIX API_ORIGIN

envsubst '${API_PREFIX} ${API_ORIGIN}' < "$TEMPLATE" > "$OUTPUT"

echo "25-runtime-config.sh: runtime-config.js ditulis (apiPrefix=${API_PREFIX:-<build-time>})"
