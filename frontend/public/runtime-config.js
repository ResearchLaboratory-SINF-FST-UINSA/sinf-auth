// Placeholder — di-override saat container start oleh
// /docker-entrypoint.d/25-runtime-config.sh (isi dari env API_PREFIX).
//
// apiPrefix kosong = "belum diset runtime" → frontend pakai nilai build-time
// (import.meta.env.VITE_SINF_AUTH_API_PREFIX).
window.__SINF_CONFIG__ = {
  apiPrefix: "",
  apiOrigin: "",
};
