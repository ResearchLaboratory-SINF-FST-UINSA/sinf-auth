import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"
import { lazy, Suspense } from "react"

import { SettingsProvider, useBrandHead, useDocumentTitle } from "@/components/providers/SettingsProvider"
import { GlobalSearchPalette } from "@/components/command/GlobalSearchPalette"

import LoginPage from "@/pages/auth/LoginPage"
import RegisterPage from "@/pages/auth/RegisterPage"
import ResetPasswordPage from "@/pages/auth/ResetPasswordPage"
import ActivationHelpPage from "@/pages/auth/ActivationHelpPage"
import SsoCallbackPage from "@/pages/auth/SsoCallbackPage"
import SsoLogoutCallbackPage from "@/pages/auth/SsoLogoutCallbackPage"
import AppsPage from "@/pages/AppsPage"
import RolePage from "@/pages/RolePage"
import AuthLayoutRoute from "@/components/layouts/AuthLayoutRoute"
import ProtectedRoute from "@/components/auth/ProtectedRoute"
import { AuthSessionBridge } from "@/components/auth/AuthSessionBridge"
import MainLayout from "@/components/layouts/MainLayout"
import UserPage from "@/pages/user-mgmt/UserPage"
import GeneralSettingsPage from "@/pages/GeneralSettingsPage"
import AdminLayout from "@/pages/admin/AdminLayout"
import AdminRolePage from "@/pages/admin/AdminRolePage"
import AdminAppPage from "@/pages/admin/AdminAppPage"
import AdminSettingsPage from "@/pages/admin/AdminSettingsPage"
import ApprovalsPage from "@/pages/admin/ApprovalsPage"
import ManagementUsersPage from "@/pages/management/ManagementUsersPage"
import PortalPage from "@/pages/PortalAppsPage"
import GatewayListPage from "@/pages/gateways/GatewayListPage"
import AdminGatewayPage from "@/pages/admin/AdminGatewayPage"
import AdminWolPage from "@/pages/admin/AdminWolPage"
import WolDevicesPage from "@/pages/wol/WolDevicesPage"
import NotFoundPage from "@/pages/NotFoundPage"
import AppDeploymentListPage from "@/pages/forms/AppDeploymentListPage"
import AppDeploymentFormPage from "@/pages/forms/AppDeploymentFormPage"
import AppDeploymentDetailPage from "@/pages/forms/AppDeploymentDetailPage"
import AdminDeploymentPage from "@/pages/admin/AdminDeploymentPage"
import "./sidebar.css"

const DashboardPage = lazy(() => import("@/pages/DashboardPage"))

function RouteLoadingFallback() {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-canvas">
      <div className="h-9 w-9 rounded-2xl bg-ink animate-pulse" />
    </div>
  )
}

/** Komponen kecil yang menyinkronkan document.title dengan app name
 * (bisa berubah live kalau admin update di DB). Tanpa render apapun. */
function DocumentTitleSync() {
  useDocumentTitle()
  return null
}

/** Komponen kecil yang menyinkronkan meta tag brand (favicon, og:*,
 * twitter:*) ke <head>. Idempotent. */
function BrandHeadSync() {
  useBrandHead()
  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <SettingsProvider>
        <DocumentTitleSync />
        <BrandHeadSync />
        <AuthSessionBridge />
        {/* Global Ctrl+K / Cmd+K command palette. Berfungsi independen
            dari state sidebar (tidak auto-expand saat collapsed). */}
        <GlobalSearchPalette />
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/Portal" element={<PortalPage/>}/>

          <Route element={<AuthLayoutRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/help/activate" element={<ActivationHelpPage />} />
          </Route>

          {/* /sso/callback menerima redirect dari BE setelah Keycloak login
              berhasil (lihat backend/app/modules/auth/router.py:/sso/callback).
              Di luar AuthLayoutRoute karena user BELUM login — render
              spinner selama proses penulisan token & getMe(). */}
          <Route path="/sso/callback" element={<SsoCallbackPage />} />

          {/* /sso/logout-callback menerima redirect dari Keycloak setelah
              end-session selesai (lihat backend /auth/logout → front-channel).
              Tugasnya: clear auth store + cookie, lalu navigate ke `next`. */}
          <Route path="/sso/logout-callback" element={<SsoLogoutCallbackPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<MainLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/profile" element={<UserPage />} />
              <Route path="/apps" element={<AppsPage />} />
              <Route path="/role" element={<RolePage />} />
              <Route path="/settings" element={<GeneralSettingsPage/>} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={null} />
                <Route path="roles" element={<AdminRolePage />} />
                <Route path="apps" element={<AdminAppPage />} />
                <Route path="settings" element={<AdminSettingsPage />} />
                <Route path="users" element={<ManagementUsersPage />} />
                <Route path="gateways" element={<AdminGatewayPage />} />
                <Route path="gateways/:type" element={<AdminGatewayPage />} />
                <Route path="wol" element={<AdminWolPage />} />
                <Route path="deployments" element={<AdminDeploymentPage />} />
              </Route>
              <Route path="/manage/users" element={<ManagementUsersPage />} />
              <Route path="/approvals" element={<ApprovalsPage />} />
              {/* WOL — user biasa: daftar device aktif + tombol wake.
                  Manajemen device (CRUD) ada di /admin/wol, khusus SysAdmin. */}
              <Route path="/wol" element={<WolDevicesPage />} />
              {/* Remote Gateway — submenu per tipe + "Dibagikan dengan Saya" */}
              <Route path="/gateways/shared" element={<GatewayListPage scope="shared" />} />
              <Route path="/gateways/:type" element={<GatewayListPage scope="mine" />} />
              {/* Modul Service Form — App Deployment (PRD app-deployment-final) */}
              <Route path="/forms/app-deployment" element={<AppDeploymentListPage />} />
              <Route path="/forms/app-deployment/new" element={<AppDeploymentFormPage />} />
              <Route path="/forms/app-deployment/:id" element={<AppDeploymentDetailPage />} />
              <Route path="/forms/app-deployment/:id/edit" element={<AppDeploymentFormPage />} />
            </Route>
          </Route>

          {/* Tangkap semua path yang tidak cocok dengan rute manapun di atas */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      </SettingsProvider>
    </BrowserRouter>
  )
}