/**
 * @pages/gateways/connection-hint
 *
 * Ringkasan perintah koneksi per tipe gateway — dipakai tombol "Copy" di
 * kartu. Dipisah dari komponen supaya file komponen tetap hanya mengekspor
 * komponen (aturan react-refresh).
 */

import type { Gateway } from "@/api/endpoints/gateway.service"

export function buildConnectionHint(gw: Gateway): string {
  const host = gw.host
  const port = gw.port ? `:${gw.port}` : ""
  const user = gw.login_username ? `${gw.login_username}@` : ""
  switch (gw.gateway_type) {
    case "ssh":
      return `ssh -J ${user}gw.sinflab.my.id ${user}${host}${port ? ` -p ${gw.port}` : ""}`
    case "rdp":
      return `xfreerdp /v:${host}${port} /u:${gw.login_username ?? "user"}`
    case "db":
      return gw.connection_uri ?? `${host}${port}`
    case "compute":
      return gw.connection_uri ?? `https://${host}${port}`
    case "containers":
      return `docker logs -f ${host}`
    case "storage":
      return gw.connection_uri ?? `https://${host}`
    case "tunnel":
      return `sinf-tunnel http ${gw.port ?? 8000} --host ${host}`
    default:
      return `${user}${host}${port}`
  }
}
