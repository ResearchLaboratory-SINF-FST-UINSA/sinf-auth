import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios"
import { API_BASE_URL } from "./config"
import { AUTH_COOKIE, clearCookie, readCookie, writeCookie } from "@/lib/cookies"
import { apiService } from "./endpoints/api.service"

type SessionExpiredHandler = () => void

let sessionExpiredHandler: SessionExpiredHandler | null = null
let explicitLogout = false
let isSessionExpiredFlag = false 

export function setSessionExpiredHandler(handler: SessionExpiredHandler): void {
  sessionExpiredHandler = handler
}

export function markExplicitLogout(): void {
  explicitLogout = true
}

export function resetExplicitLogout(): void {
  explicitLogout = false
}

export function resetSessionExpiredFlag(): void {
  isSessionExpiredFlag = false
}

function triggerSessionExpired() {
  if (sessionExpiredHandler) sessionExpiredHandler()
}

let refreshingPromise: Promise<string | null> | null = null

async function doRefresh(): Promise<string | null> {
  const refreshToken = readCookie(AUTH_COOKIE.refreshToken)
  if (!refreshToken) return null
  try {
    const res = await apiService.refresh(refreshToken)
    if (res?.access_token) {
      writeCookie(AUTH_COOKIE.accessToken, res.access_token, {
        maxAgeSec: res.expires_in ?? 900,
      })
      if (res.refresh_token) {
        writeCookie(AUTH_COOKIE.refreshToken, res.refresh_token, {
          maxAgeSec: 7 * 24 * 60 * 60,
        })
      }
      return res.access_token
    }
    return null
  } catch {
    return null
  }
}

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  timeout: 15_000,
})

api.interceptors.request.use((cfg: InternalAxiosRequestConfig) => {
  const token = readCookie(AUTH_COOKIE.accessToken)
  if (token) {
    cfg.headers.set("Authorization", `Bearer ${token}`)
  }
  return cfg
})

api.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const original = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !explicitLogout
    ) {
      // 1. Ambil token yang gagal dikirim di request ini
      let authHeader = "";
      if (original.headers) {
        authHeader = (typeof original.headers.get === 'function' 
          ? original.headers.get("Authorization") 
          : original.headers["Authorization"])?.toString() || "";
      }
      const failedToken = authHeader.replace("Bearer ", "").trim();

      // 2. Ambil token aktual di browser saat ini
      const currentToken = readCookie(AUTH_COOKIE.accessToken) || "";

      // 3. GUARD 1: Jika token di browser sudah beda (Tab lain login), selamatkan request!
      if (currentToken && currentToken !== failedToken) {
        original._retry = true; 
        if (typeof original.headers.set === 'function') {
          original.headers.set("Authorization", `Bearer ${currentToken}`);
        } else {
          original.headers["Authorization"] = `Bearer ${currentToken}`;
        }
        return api.request(original);
      }

      if (isSessionExpiredFlag) {
        return Promise.reject(error)
      }

      const hasRefresh = !!readCookie(AUTH_COOKIE.refreshToken)
      
      if (!hasRefresh) {
        // GUARD 2: Double check sebelum menghapus cookie!
        const tokenBeforeClear = readCookie(AUTH_COOKIE.accessToken) || "";
        if (tokenBeforeClear && tokenBeforeClear !== failedToken) {
            original._retry = true;
            if (typeof original.headers.set === 'function') {
              original.headers.set("Authorization", `Bearer ${tokenBeforeClear}`);
            } else {
              original.headers["Authorization"] = `Bearer ${tokenBeforeClear}`;
            }
            return api.request(original);
        }

        if (!isSessionExpiredFlag) {
          isSessionExpiredFlag = true
          clearCookie(AUTH_COOKIE.accessToken)
          clearCookie(AUTH_COOKIE.refreshToken)
          triggerSessionExpired()
        }
        return Promise.reject(error)
      }

      original._retry = true
      
      if (!refreshingPromise) {
        refreshingPromise = doRefresh().finally(() => {
          refreshingPromise = null
        })
      }
      
      const newToken = await refreshingPromise
      
      if (newToken && original.headers) {
        if (typeof original.headers.set === 'function') {
          original.headers.set("Authorization", `Bearer ${newToken}`);
        } else {
          original.headers["Authorization"] = `Bearer ${newToken}`;
        }
        return api.request(original)
      }
      
      // GUARD 3: Jika Refresh gagal, cek sekali lagi! Jangan hapus token jika Tab lain login saat kita refreshing.
      const finalTokenCheck = readCookie(AUTH_COOKIE.accessToken) || "";
      if (finalTokenCheck && finalTokenCheck !== failedToken) {
        if (typeof original.headers.set === 'function') {
          original.headers.set("Authorization", `Bearer ${finalTokenCheck}`);
        } else {
          original.headers["Authorization"] = `Bearer ${finalTokenCheck}`;
        }
        return api.request(original)
      }

      if (!isSessionExpiredFlag) {
        isSessionExpiredFlag = true
        clearCookie(AUTH_COOKIE.accessToken)
        clearCookie(AUTH_COOKIE.refreshToken)
        triggerSessionExpired()
      }
      
    } else if (error.response?.status === 401 && explicitLogout) {
      clearCookie(AUTH_COOKIE.accessToken)
      clearCookie(AUTH_COOKIE.refreshToken)
    }

    return Promise.reject(error)
  },
)