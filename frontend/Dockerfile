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
# Default aman: /api (relatif) → FE bicara lewat reverse-proxy nginx.
ARG VITE_SINF_AUTH_API_URL=/api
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
#  - listen 80 di dalam container (compose expose ke host port 3008)
#  - serve SPA (try_files → index.html untuk client-side routing)
#  - reverse-proxy /api → backend:8001 (service name = docker compose
#    service name; tidak perlu expose port backend ke host)
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
