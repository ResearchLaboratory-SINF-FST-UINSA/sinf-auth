# 1. Buat direktori (menggunakan mkdir -p agar otomatis membuat folder induk)
mkdir -p \
  backend/alembic/versions \
  backend/app/core \
  backend/app/common \
  backend/app/modules/auth \
  backend/app/modules/users \
  backend/app/modules/lab \
  backend/policies

# 2. Buat file-file kosong (menggunakan touch)
touch \
  backend/requirements.txt \
  backend/.env \
  backend/alembic.ini \
  backend/policies/authz.rego \
  backend/app/modules/lab/schemas.py\py \ \


alembic init -t async alembic

# sesuaikan env py
# Generate File Migrasi (Deteksi Model Otomatis):
alembic revision --autogenerate -m "create_full_auth_schema"

# Terapkan Migrasi ke Database PostgreSQL:
alembic upgrade head

# Cek status
alembic current

# rollback 1 langkah
alembic downgrade -1

# alembic downgrade base

sudo apt install python3.14-venv

python3 -m venv venv


source venv/bin/activate
pip install -r requirements.txt

pip freeze > requirements.txt

uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

# --- WOL (Wake-on-LAN) ---
# Backend tidak mengirim broadcast sendiri; ia memanggil service agent
# terpisah yang satu-satunya pemegang akses broadcast LAN.
# 1) Jalankan agent (terminal terpisah, dari folder backend/):
WOL_AGENT_TOKEN=327e328f36bfc8a5b401f7abea395433318c6de713537b717571cb3199984af7 \
  uvicorn app.modules.wol.agent:app --host 0.0.0.0 --port 9100
# 2) Cek agent:
curl http://127.0.0.1:9100/health
# 3) Uji kirim magic packet (butuh header token):
curl -X POST http://127.0.0.1:9100/wake \
  -H "Content-Type: application/json" \
  -H "X-WOL-Token: 327e328f36bfc8a5b401f7abea395433318c6de713537b717571cb3199984af7" \
  -d '{"mac":"F4:6B:8C:05:0D:D1"}'
# Backend membaca WOL_AGENT_URL / WOL_AGENT_TOKEN dari backend/.env
# (lihat blok "WOL" di file itu). Token WAJIB sama antara backend & agent.
#
# --- Cek status hidup (probe TCP, bukan ICMP) ---
# Agent tidak bisa membuat raw socket (unprivileged), jadi "ping" diimplementasi
# sebagai koneksi TCP ke port 3389/22/445/80/443. Batch supaya polling periodik
# tidak menambah request:
curl -X POST http://127.0.0.1:9100/check \
  -H "Content-Type: application/json" \
  -H "X-WOL-Token: 327e328f36bfc8a5b401f7abea395433318c6de713537b717571cb3199984af7" \
  -d '{"items":[{"mac":"F4:6B:8C:05:0D:D1","ip":"75.75.75.55"}]}'
#
# --- Matikan mesin remote (Windows / Linux-Ubuntu / Proxmox) ---
# Kredensial disimpan di tabel wol_devices (password terenkripsi Fernet dengan
# WOL_CREDENTIALS_KEY). Kata "target" untuk Windows dipakai sebagai DOMAIN.
curl -X POST http://127.0.0.1:9100/shutdown \
  -H "Content-Type: application/json" \
  -H "X-WOL-Token: 327e328f36bfc8a5b401f7abea395433318c6de713537b717571cb3199984af7" \
  -d '{"ip":"75.75.75.55","platform":"windows","username":"RSC-01","password":"rahasia","target":"LAB"}'
#   platform = windows  -> DCOM/WMI dulu (butuh port 135+445, akun admin),
#                           lalu fallback ke service via SCM over SMB (port 445)
#                           bila DCOM timeout/ditolak. Akun WAJIB admin di target.
#                           Timeout sendiri: WOL_SHUTDOWN_TIMEOUT (default 60s).
#   platform = linux    -> SSH, `shutdown -h now` (sudo -S bila non-root)
#   platform = proxmox  -> SSH ke host Proxmox, `qm shutdown <vmid>`
#                            (target = VMID, mis. "101" atau "lxc:101")
#
# Env yang WAJIB ada di backend (docker-compose & .env):
#   WOL_AGENT_URL, WOL_AGENT_TOKEN, WOL_AGENT_TIMEOUT, WOL_CREDENTIALS_KEY


