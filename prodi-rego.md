package prodi.authz

import rego.v1

default allow := false

# --- 1. MAPPING ROLE KE PERMISSION ---
role_permissions := {
	"SINF_Role_KetuaProdi": {
		"read:dashboard_prodi", "manage:sk", "approve:dokumen_akreditasi",
		"approve:pengajuan_cuti", "approve:keuangan_prodi", "read:keuangan_prodi",
		"read:laporan_audit", "read:data_alumni", "manage:user_management_prodi",
		"read:nilai", "read:krs", "approve:skripsi_ta",
		"read:role_request", "approve:role_request",
	},
	"SINF_Role_SekretarisProdi": {
		"manage:surat", "manage:dokumen_prodi", "manage:agenda_rapat",
		"update:dokumen_akreditasi", "read:data_alumni", "create:pengumuman", "read:krs",
	},
	"SINF_Role_Dosen": {
		"read:jadwal_kuliah", "manage:bimbingan_akademik", "read:krs",
		"create:surat", "read:data_alumni", "read:transkrip",
	},
	"SINF_Role_AsistenDosen": {
		"read:jadwal_kuliah", "create:presensi_kuliah", "read:nilai", "create:nilai_tugas",
	},
	"SINF_Role_DosenMatakuliah": {
		"create:nilai", "update:nilai", "manage:presensi_kuliah",
		"manage:rps", "create:jurnal_lab",
	},
	"SINF_Role_KetuaLaboratorium": {
		"manage:jadwal_lab", "approve:permintaan_lab", "manage:alat_lab",
		"manage:bahan_lab", "approve:laporan_lab", "manage:user_management_lab",
		"read:role_request", "approve:role_request",
	},
	"SINF_Role_StaffLaboratorium": {
		"manage:jadwal_lab", "manage:alat_lab", "manage:bahan_lab",
		"create:presensi_lab", "create:laporan_lab",
	},
	"SINF_Role_AsistenLaboratorium": {
		"read:jadwal_lab", "create:presensi_lab", "create:jurnal_lab",
		"create:nilai_tugas", "read:alat_lab",
	},
	"SINF_Role_LaboranEksternal": {
		"read:jadwal_lab", "create:permintaan_lab", "read:alat_lab",
	},
	"SINF_Role_Laboran": {
		"read:jadwal_lab", "update:presensi_lab", "create:laporan_lab", "update:alat_lab",
	},
	"SINF_Role_Mahasiswa": {
		"read:jadwal_kuliah", "read:nilai_sendiri", "manage:krs", "read:khs",
		"create:pengajuan_cuti", "create:permintaan_lab", "read:pengumuman", "create:skripsi_ta",
	},
	"SINF_Role_SysAdmin": {
		"manage:user_management", "manage:role_management",
		"read:log_sistem", "manage:konfigurasi_sistem",
		"read:role_request", "approve:role_request",
	},
	"SINF_Role_Asesor": {
		"read:dokumen_akreditasi", "read:borang", "read:evaluasi_diri", "create:catatan_asesmen",
	},
	"SINF_Role_Auditor": {
		"read:laporan_audit", "create:laporan_audit", "create:temuan_audit",
		"read:keuangan_prodi", "read:dokumen_prodi",
	},
	"SINF_Role_Alumni": {
		"read:profil_prodi", "update:data_alumni_sendiri", "create:tracer_study",
		"read:lowongan_kerja", "create:lowongan_kerja",
	},
	"SINF_Role_TamuUmum": {
		"read:profil_prodi", "read:pengumuman", "read:kontak",
	},
	"SINF_Role_PesertaEksternal": {
		"read:jadwal_kuliah", "create:krs_non_reguler", "read:nilai_sendiri",
	},
}

scoped_roles := {"SINF_Role_DosenMatakuliah", "SINF_Role_AsistenLaboratorium", "SINF_Role_LaboranEksternal"}

# --- 2. KUMPULKAN ROLE DARI INPUT (GROUPS & TOKEN) ---
user_roles contains role if {
	some role in object.get(input, "groups", [])
}

user_roles contains role if {
	some role in object.get(object.get(object.get(input, "user", {}), "realm_access", {}), "roles", [])
}

# --- 3. ATURAN IZIN (ALLOW RULES) ---

# Rule 0: SysAdmin / SuperAdmin bypass semua pengecekan
allow if {
	some role in user_roles
	role in ["SINF_Role_SysAdmin", "admin", "sinf-admin"]
}

# Rule 1: Portal Launcher & Info Dasar (Semua user aktif yang terverifikasi)
allow if {
	input.path in ["/api/portal/apps", "/api/users/me"]
	object.get(object.get(input, "user", {}), "email_verified", false) == true
}

# Rule 2: Non-scoped roles dengan action_permission
allow if {
	some role in user_roles
	not scoped_roles[role]
	input.action_permission in object.get(role_permissions, role, set())
}

# Rule 3: Scoped roles (harus cocok role, permission, dan terdaftar di assigned_resources)
allow if {
	some role in user_roles
	scoped_roles[role]
	input.action_permission in object.get(role_permissions, role, set())
	
	assigned := object.get(input, "assigned_resources", [])
	input.resource_id in assigned
}