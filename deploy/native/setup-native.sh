#!/usr/bin/env bash
# =============================================================================
# setup-native.sh — pasang SINF One Gate (sinf-auth) sebagai service systemd
# -----------------------------------------------------------------------------
# Mengganti deployment Docker (stack Portainer) dengan service native:
#   - sinf-auth-wol-agent  → 127.0.0.1:9100  (broadcast LAN + remote shutdown)
#   - sinf-auth-backend    → 127.0.0.1:8001  (API)
#   - sinf-auth-frontend   → 127.0.0.1:3009  (nginx statis + proxy /api)
#
# Semua service hanya listen di loopback; akses publik lewat cloudflared.
#
# Jalankan:  sudo bash deploy/native/setup-native.sh
# Rollback:  sudo bash deploy/native/setup-native.sh --rollback
# =============================================================================
set -euo pipefail

REPO=/home/sinf10/deploy/prod/sinf-auth
SRC_ENV="$REPO/backend/.env"
ETC=/etc/sinf-auth
UNITS=(sinf-auth-wol-agent.service sinf-auth-backend.service sinf-auth-frontend.service)

if [[ "${1:-}" == "--rollback" ]]; then
    echo "== rollback: matikan service native =="
    for u in "${UNITS[@]}"; do
        systemctl disable --now "$u" 2>/dev/null || true
        rm -f "/etc/systemd/system/$u"
    done
    systemctl daemon-reload
    echo "rollback selesai. Stack Docker tidak disentuh."
    exit 0
fi

[[ $EUID -eq 0 ]] || { echo "jalankan dengan sudo"; exit 1; }
[[ -f "$SRC_ENV" ]] || { echo "env sumber tidak ada: $SRC_ENV"; exit 1; }
[[ -x "$REPO/backend/venv/bin/uvicorn" ]] || { echo "venv backend belum ada"; exit 1; }

echo "== 1. env file (rahasia, 0600 root) =="
install -d -m 0750 -o root -g root "$ETC"

python3 - "$SRC_ENV" "$ETC/backend.env" <<'PY'
import sys

src, dst = sys.argv[1], sys.argv[2]

# Nilai yang ditimpa untuk deployment native. Selain tiga baris di bawah,
# env disalin apa adanya dari backend/.env (APP_ENV/DEBUG dkk ikut
# development, sesuai permintaan pemilik).
overrides = {
    # cloudflared (systemd, host yang sama) meneruskan
    # api.sinflab.my.id ke http://75.75.75.200:8001 — jadi backend HARUS
    # listen di IP LAN, bukan 127.0.0.1 ( kalau tidak: 502 ).
    # Nginx FE tetapvia 127.0.0.1:8001.
    "HOST": "0.0.0.0",
    "PORT": "8001",
    # Agent WOL jalan lokal (bukan lewat host.docker.internal).
    "WOL_AGENT_URL": "http://127.0.0.1:9100",
}

def strip_inline_comment(value):
    """Systemd EnvironmentFile tidak memakai komentar inline.

    `SMTP_SECURE=false # catatan` jadi literal "false # catatan" dan gagal
    diparse pydantic. Komentar dibuang hanya kalau sisa nilai sebelum '#'-nya
    boolean/angka — password yang mengandung " #" tetap utuh.
    """
    if " #" not in value:
        return value
    head = value.split(" #", 1)[0].strip()
    if head.lower() in ("true", "false") or head.isdigit():
        return head
    return value


lines, seen = [], set()
for raw in open(src, encoding="utf-8").read().splitlines():
    stripped = raw.strip()
    if not stripped or stripped.startswith("#") or "=" not in stripped:
        lines.append(raw)
        continue
    key, value = stripped.split("=", 1)
    key = key.strip()
    value = strip_inline_comment(value.strip())
    if key in overrides:
        lines.append(f"{key}={overrides[key]}")
        seen.add(key)
    else:
        lines.append(f"{key}={value}")

for key, value in overrides.items():
    if key not in seen:
        lines.append(f"{key}={value}")

open(dst, "w", encoding="utf-8").write("\n".join(lines) + "\n")
print("backend.env ditulis")
PY

# Token agent: harus sama dengan yang dipakai backend.
TOKEN=$(grep -E '^WOL_AGENT_TOKEN=' "$ETC/backend.env" | head -1 | cut -d= -f2-)
[[ -n "$TOKEN" ]] || { echo "WOL_AGENT_TOKEN kosong di $ETC/backend.env"; exit 1; }
umask 077
printf 'WOL_AGENT_TOKEN=%s\n' "$TOKEN" > "$ETC/wol-agent.env"

# Agent dipublikasikan ke LAN — alamat diambil dari backend/.env
# (WOL_AGENT_BIND / WOL_AGENT_PORT), default 0.0.0.0:9100. Tetap wajib
# token X-WOL-Token untuk semua request.
AGENT_BIND="$(grep -E '^WOL_AGENT_BIND=' "$ETC/backend.env" | head -1 | cut -d= -f2- || true)"
AGENT_PORT="$(grep -E '^WOL_AGENT_PORT=' "$ETC/backend.env" | head -1 | cut -d= -f2- || true)"
AGENT_BIND="${AGENT_BIND:-0.0.0.0}"
AGENT_PORT="${AGENT_PORT:-9100}"
printf 'WOL_AGENT_BIND=%s\nWOL_AGENT_PORT=%s\n' "$AGENT_BIND" "$AGENT_PORT" >> "$ETC/wol-agent.env"

chown root:root "$ETC/backend.env" "$ETC/wol-agent.env"
chmod 0600 "$ETC/backend.env" "$ETC/wol-agent.env"
echo "   token agent & kunci kredensial diambil dari backend/.env (tidak changed)"

echo "== 2. unit systemd =="
for u in "${UNITS[@]}"; do
    install -m 0644 -o root -g root "$REPO/deploy/native/$u" "/etc/systemd/system/$u"
    echo "   /etc/systemd/system/$u"
done

echo "== 3. direktori runtime nginx =="
install -d -m 0750 -o sinf10 -g sinf10 "$REPO/deploy/native/nginx/tmp"

# mime.types: nginx di host ini milik BT Panel (/www/server/nginx), bukan
# paket distro — jadi disalin ke folder config kita sendiri.
for src in /www/server/nginx/conf/mime.types /etc/nginx/mime.types; do
    if [[ -f "$src" ]]; then
        install -m 0644 -o sinf10 -g sinf10 "$src" "$REPO/deploy/native/nginx/mime.types"
        echo "   mime.types dari $src"
        break
    fi
done

echo "== 4. enable + start =="
systemctl daemon-reload
for u in "${UNITS[@]}"; do
    systemctl enable "$u" >/dev/null
    systemctl restart "$u"   # restart, bukan start: unit lama masih jalan
    sleep 1
    systemctl --no-pager --lines=0 status "$u" | head -3 || true
done

echo
echo "== cek =="
sleep 2
curl -fsS http://127.0.0.1:8001/health && echo " backend OK" || echo " backend GAGAL"
curl -fsS http://127.0.0.1:9100/health && echo " agent OK" || echo " agent GAGAL"
curl -fsS http://127.0.0.1:3009/healthz && echo " frontend OK" || echo " frontend GAGAL"
