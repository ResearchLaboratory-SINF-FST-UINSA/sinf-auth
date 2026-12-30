import path from "path"
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import packageJson from './package.json' with { type: 'json' }

// FE dilayani dari dua domain lewat tunnel ke host yang sama, jadi dev
// server harus menerima Host header keduanya (Vite memblokir host di luar
// daftar ini dengan 403 "Blocked request").
const BASE_ALLOWED_HOSTS = [
  'localhost',
  '127.0.0.1',
  'sinflab.my.id',
  'sinflab.my.id',
]

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  const extraHosts = (env.VITE_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean)

  return {
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      ...(mode === 'production' && {
        'console.log': '() => {}',
      }),
    },

    plugins: [react(), tailwindcss()],
    server : {
      port: parseInt(env.PORT_FE) || 5173,
      host: true,
      strictPort:true,
      allowedHosts: [...BASE_ALLOWED_HOSTS, ...extraHosts],

      // WSL2 (/mnt/*) tidak support inotify — pakai polling agar HMR detect perubahan.
      // di macOS / native Linux, tidak perlu ini (default fs.watch sudah jalan).
      watch: {
        usePolling: true,
        interval: 300,
        ignored: ['**/node_modules/**', '**/dist/**', '**/.git/**'],
      },

      proxy: {
        // Key = prefix route API (mis. "/api" atau "/api/v1"). Match by prefix,
        // jadi "/api" juga mencakup "/api/v1/..." — path diteruskan utuh
        // ke backend (tanpa rewrite).
        [env.VITE_SINF_AUTH_API_PREFIX || '/api']: {
          // Default backend dev = port 8001 (backend/.env PORT). Jangan pakai
          // 8080 — port itu dipakai Coolify proxy di host ini.
          target: env.VITE_API_TARGET || 'http://localhost:8001',
          changeOrigin: true,
          secure: false,
        },
      },
    },

    preview: {
      port: parseInt(env.PORT_PREVIEW) || 4173,
      host: true,
      strictPort: true,
      allowedHosts: true,
    },

    build: {
      target: 'esnext',
      sourcemap: mode !== 'production',
      minify: 'esbuild',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('react-dom') || id.includes('react-router')) {
                return 'vendor-react';
              }
              if (id.includes('lodash') || id.includes('axios') || id.includes('date-fns')) {
                return 'vendor-libs';
              }
              return 'vendor-misc';
            }
          },
        },
      },
      chunkSizeWarningLimit: 1000,
    },

    resolve : {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      }
    },

    envPrefix: ['VITE_', 'APP_'],
  }
})