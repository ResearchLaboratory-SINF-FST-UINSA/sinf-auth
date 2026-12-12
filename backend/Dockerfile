# =============================================================================
# SINF One Gate Auth Node — Backend Dockerfile
# -----------------------------------------------------------------------------
# Image ini menjalankan FastAPI + uvicorn di dalam container.
# - Stage 1 (deps): install requirements ke virtualenv di /opt/venv
# - Stage 2 (runtime): copy venv + kode aplikasi, run sebagai user non-root
#
# Environment yang didukung (lihat `app/core/config.py`):
#   APP_ENV=development  (default) — DEBUG, LOG_LEVEL=DEBUG
#   APP_ENV=staging                  — INFO
#   APP_ENV=production               — WARNING + JSON
#
# Port TIDAK dikunci di file ini — 8001 hanya fallback:
#   saat build : `--build-arg APP_PORT=9000`
#   saat run   : `-e PORT=9000` (mengtookbir ENV PORT dari image)
# =============================================================================

FROM python:3.12-slim AS deps

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Install build deps untuk paket yang punya ekstensi C (asyncpg, psycopg2,
# cryptography). libpq-dev dibutuhkan psycopg2-binary versi source; gcc untuk
# fallback kalau ada wheel yang missing di platform ini.
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy hanya requirements dulu agar layer cache efektif (deps di-cache
# selama requirements.txt tidak berubah).
COPY requirements.txt ./

# Buat venv terpisah agar mudah di-copy ke runtime stage.
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install -r requirements.txt


# -----------------------------------------------------------------------------
# Runtime stage
# -----------------------------------------------------------------------------
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    # Default env. Compose/runtime bisa override per-environment.
    APP_ENV=production \
    HOST=0.0.0.0

# Port default aplikasi (fallback). Override saat build lewat --build-arg,
# saat run lewat environment variable PORT.
ARG APP_PORT=8001
ENV PORT=${APP_PORT}

# Hanya butuh libpq runtime (untuk psycopg2-binary & asyncpg). Tidak butuh
# gcc/build-essential di runtime image.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# User non-root untuk keamanan (uuids/static files/etc. tidak butuh root).
RUN groupadd --system --gid 1001 sinf && \
    useradd --system --uid 1001 --gid sinf --home /app sinf

WORKDIR /app

# Copy venv + app code.
COPY --from=deps /opt/venv /opt/venv
COPY --chown=sinf:sinf . /app

# Policies (Rego) dipakai OPA sidecar/remote — tetap dicopy supaya app bisa
# load saat debug.
COPY --chown=sinf:sinf policies /app/policies

USER sinf

EXPOSE ${APP_PORT}

# Healthcheck: panggil /health yang sudah ada di FastAPI. Backend akan
# return 503 kalau DB / Keycloak tidak reachable, jadi cocok untuk
# docker compose healthcheck + k8s readinessProbe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT}/health || exit 1

# uvicorn single-worker OK untuk beban One Gate Auth Node (latency-bound,
# bukan CPU-bound). Jika traffic naik, scale dengan uvicorn --workers N.
# --proxy-headers agar X-Forwarded-For / X-Forwarded-Proto diteruskan ke
# FastAPI (dipakai untuk catat IP login & CORS).
CMD ["sh", "-c", "uvicorn app.main:app --host ${HOST} --port ${PORT} --proxy-headers"]
