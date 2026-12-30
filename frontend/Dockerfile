# =============================================================================
# SINF One Gate Auth Node — Frontend Dockerfile
# -----------------------------------------------------------------------------
# Multi-stage:
#   Stage 1 (build): node:22-alpine → install deps, build Vite → dist/
#   Stage 2 (serve): nginx:alpine  → serve dist/, reverse-proxy /api → backend
#
# Alasan pakai nginx (bukan vite preview):
#   - Image runtime kecil (~40MB), tidak ada Node di production
#   - Reverse-proxy /api ke backend dalam 1 hostname (menghindari CORS + port
#     terbuka kedua service ke publik)
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: Build
# -----------------------------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

# Install deps dulu (cache-friendly). `npm ci` butuh package-lock.json.
# Destinasi wajib berakhir dengan "./" — tanpa itu `package.json` tidak ikut
# ter-copy dan `npm ci` gagal dengan ENOENT.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Source code (build arg bisa override env yang dipakai saat build Vite).
# Vite membake VITE_* ke dalam bundle, jadi perlu di-set saat docker build
# (atau gunakan docker-compose --build-arg). Contoh:
#   docker build --build-arg VITE_SINF_AUTH_API_URL=/api .
#
# Default: origin KOSONG (same-origin) + prefix "/api" → baseURL "/api".
# FE dilayani nginx yang mem-proxy /api → backend, jadi path relatif cukup.
# Penting: jangan isi URL dengan prefix yang sama ("/api" + "/api") — itu
# menghasilkan "/api/api" dan request-nya 404.
ARG VITE_SINF_AUTH_API_URL=
ARG VITE_SINF_AUTH_API_PREFIX=/api
ENV VITE_SINF_AUTH_API_URL=${VITE_SINF_AUTH_API_URL} \
    VITE_SINF_AUTH_API_PREFIX=${VITE_SINF_AUTH_API_PREFIX}

COPY . .

RUN npm run build


# -----------------------------------------------------------------------------
# Stage 2: Serve via nginx
# -----------------------------------------------------------------------------
FROM nginx:1.27-alpine AS serve

# Hapus default config & static site, ganti dengan milik kita.
RUN rm -rf /etc/nginx/conf.d/default.conf /usr/share/nginx/html/*

# Static assets hasil Vite build.
COPY --from=build /app/dist /usr/share/nginx/html

# Konfigurasi nginx:
#  - listen di ${FE_LISTEN_PORT} (default 80) di dalam container
#  - serve SPA (try_files → index.html untuk client-side routing)
#  - reverse-proxy ${API_PREFIX} → backend:${BACKEND_PORT} (service name = docker
#    compose service name; tidak perlu expose port backend ke host)
#
# `nginx.conf.template` diproses oleh entrypoint nginx (envsubst) saat container
# start → hanya variabel di bawah yang diganti, variable nginx ($host, $uri)
# tetap utuh.
ARG FE_LISTEN_PORT=80
ARG BACKEND_PORT=8001
ARG API_PREFIX=/api
ENV FE_LISTEN_PORT=${FE_LISTEN_PORT} \
    BACKEND_PORT=${BACKEND_PORT} \
    API_PREFIX=${API_PREFIX} \
    NGINX_ENVSUBST_FILTER="FE_LISTEN_PORT|BACKEND_PORT|API_PREFIX"
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

# Runtime config untuk FE: prefix API diambil dari env container saat start
# (bukan di-bake saat build), sehingga satu env API_PREFIX berlaku untuk
# backend + nginx + FE sekaligus.
COPY runtime-config.js.template /etc/nginx/runtime-config.js.template
COPY docker-entrypoint.d/25-runtime-config.sh /docker-entrypoint.d/25-runtime-config.sh
RUN chmod +x /docker-entrypoint.d/25-runtime-config.sh

EXPOSE ${FE_LISTEN_PORT}

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:${FE_LISTEN_PORT}/healthz >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
