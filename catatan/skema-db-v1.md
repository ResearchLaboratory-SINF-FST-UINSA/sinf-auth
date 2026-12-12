Project SINF_OneGate_AuthNode_Final {
  database_type: 'PostgreSQL'
  Note: 'Node Autentikasi Terpusat, Profil Sivitas, Delegated Role Approval & Portal Launcher'
}

////////////////////////////////////////////////////////
// 1. MASTER PENGGUNA & IDENTITAS
////////////////////////////////////////////////////////

Table users {
  id uuid [pk, default: `gen_random_uuid()`]
  keycloak_id varchar(64) [unique, not null, note: 'UUID sub dari Keycloak JWT']
  username varchar(100) [not null, unique]
  email varchar(100) [not null, unique]
  full_name varchar(150) [not null]
  phone varchar(30)
  avatar_url varchar(255)
  user_type varchar(30) [default: 'Internal', note: 'Internal | External']
  status varchar(30) [default: 'ACTIVE', note: 'ACTIVE | INACTIVE | SUSPENDED']
  created_at bigint [default: `now()`]
  updated_at bigint [default: `now()`]
  deleted_at bigint
}

Table student_profiles {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null, unique]
  nim varchar(50) [not null, unique]
  study_program varchar(100) [not null, default: 'Sistem Informasi']
  batch_year int [not null]
  created_at bigint [default: `now()`]
}

Table employee_profiles {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null, unique]
  nip varchar(50) [unique]
  nidn varchar(50) [unique]
  type varchar(30) [not null, note: 'Dosen | Laboran | Staf']
  department varchar(100) [default: 'Sistem Informasi']
  created_at bigint [default: `now()`]
}

////////////////////////////////////////////////////////
// 2. MANAJEMEN ROLE & DELEGATED APPROVAL
////////////////////////////////////////////////////////

Table roles {
  id uuid [pk, default: `gen_random_uuid()`]
  code varchar(60) [not null, unique, note: 'SINF_Role_AsistenLaboratorium, dsb.']
  name varchar(100) [not null]
  description text
  keycloak_group_id varchar(64) [note: 'UUID Group di Keycloak']
  approver_role_id uuid [note: 'Role yang berhak approve role ini (Self-reference)']
  is_self_claimable boolean [default: true, note: 'Bisa diajukan sendiri oleh user via portal']
  created_at bigint [default: `now()`]
}

Table user_roles {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  role_id uuid [not null]
  assigned_by uuid [note: 'User yang approve / assign']
  assigned_at bigint [default: `now()`]
  revoked_at bigint
  is_active boolean [default: true]

  Note: 'Daftar 1-2 role aktif yang sedang dimiliki user'
}

Table role_requests {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null, note: 'Pemohon']
  role_id uuid [not null, note: 'Role yang diajukan']
  status varchar(30) [default: 'pending', note: 'pending | approved | rejected']
  supporting_doc_url varchar(255) [note: 'URL bukti SK / Surat Tugas']
  reason text [note: 'Alasan pengajuan']
  reviewed_by uuid [note: 'Admin/Dosen/Kalab yang mereview']
  reviewed_at bigint
  rejection_note text
  created_at bigint [default: `now()`]
}

////////////////////////////////////////////////////////
// 3. ONE GATE PORTAL LAUNCHER
////////////////////////////////////////////////////////

Table external_applications {
  id uuid [pk, default: `gen_random_uuid()`]
  name varchar(100) [not null]
  slug varchar(100) [not null, unique, note: 'lab-system | skripsi-portal | inventory']
  app_url varchar(255) [not null]
  icon_url varchar(255)
  display_order int [default: 0]
  is_active boolean [default: true]
}

Table application_allowed_roles {
  id uuid [pk, default: `gen_random_uuid()`]
  application_id uuid [not null]
  role_id uuid [not null]
}

////////////////////////////////////////////////////////
// 4. AUDIT TRAIL
////////////////////////////////////////////////////////

Table login_history {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  ip_address varchar(45)
  device varchar(100)
  login_at bigint [default: `now()`]
}

////////////////////////////////////////////////////////
// 5. REMOTE GATEWAY (koneksi milik user, bisa dibagikan)
////////////////////////////////////////////////////////

Table gateways {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null, note: 'Pemilik gateway']
  name varchar(120) [not null]
  gateway_type varchar(30) [not null, note: 'ssh | rdp | db | compute | containers | storage | tunnel']
  subtype varchar(60) [note: 'Varian/OS/engine']
  description text
  host varchar(255) [not null]
  port int
  login_username varchar(100) [note: 'User login di target, bukan user SINF']
  credential_type varchar(20) [note: 'password | private_key | token | none']
  credential_secret text [note: 'Ciphertext Fernet; hanya owner yang boleh dekripsi']
  credential_version int [not null, default: 1, note: 'Naik tiap rotasi → sesi lama invalid']
  credential_updated_at bigint
  credential_reset_at bigint [note: 'Terisi saat admin reset → owner lihat banner']
  credential_reset_by uuid [note: 'Admin yang mereset']
  connection_uri text [note: 'Template koneksi tanpa secret']
  meta jsonb
  status varchar(20) [not null, default: 'active']
  is_active boolean [not null, default: true]
  created_at bigint [not null, default: `now()`]
  updated_at bigint [not null, default: `now()`]
}

Table gateway_shares {
  id uuid [pk, default: `gen_random_uuid()`]
  gateway_id uuid [not null]
  shared_with_id uuid [not null, note: 'Penerima;=share by username']
  permission varchar(20) [not null, default: 'use', note: 'use = pakai saja, tak boleh edit/hapus/reveal']
  created_by uuid [not null]
  created_at bigint [not null, default: `now()`]

  Note: 'Satu gateway bisa dibagikan ke banyak user; unik per (gateway_id, shared_with_id)'
}

Table gateway_audit_logs {
  id uuid [pk, default: `gen_random_uuid()`]
  gateway_id uuid [note: 'SET NULL saat gateway dihapus — jejak audit tetap hidup']
  actor_id uuid [note: 'SET NULL saat user dihapus']
  action varchar(40) [not null, note: 'create | update | delete | share | unshare | reveal | rotate | reset_by_admin | session_issued | session_exchange | revoke_sessions']
  detail text
  created_at bigint [not null, default: `now()`]
}

////////////////////////////////////////////////////////
// RELASI
////////////////////////////////////////////////////////

Ref: student_profiles.user_id > users.id
Ref: employee_profiles.user_id > users.id

Ref: roles.approver_role_id > roles.id
Ref: user_roles.user_id > users.id
Ref: user_roles.role_id > roles.id
Ref: user_roles.assigned_by > users.id

Ref: role_requests.user_id > users.id
Ref: role_requests.role_id > roles.id
Ref: role_requests.reviewed_by > users.id

Ref: application_allowed_roles.application_id > external_applications.id
Ref: application_allowed_roles.role_id > roles.id

Ref: login_history.user_id > users.id

Ref: gateways.owner_id > users.id
Ref: gateways.credential_reset_by > users.id
Ref: gateway_shares.gateway_id > gateways.id
Ref: gateway_shares.shared_with_id > users.id
Ref: gateway_shares.created_by > users.id
Ref: gateway_audit_logs.gateway_id > gateways.id
Ref: gateway_audit_logs.actor_id > users.id
