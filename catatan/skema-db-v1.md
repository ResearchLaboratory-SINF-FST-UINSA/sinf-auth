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