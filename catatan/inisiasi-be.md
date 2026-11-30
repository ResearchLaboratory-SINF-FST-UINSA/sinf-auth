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


