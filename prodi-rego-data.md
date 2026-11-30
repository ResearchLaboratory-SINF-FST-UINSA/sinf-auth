{
  "decision_id": "b1204bef-a967-40ef-8c0e-bc64d17d39d3",
  "result": {
    "main": {
      "authz": {
        "allow": true
      }
    },
    "prodi": {
      "authz": {
        "allow": false,
        "role_permissions": {
          "SINF_Role_Alumni": [
            "create:lowongan_kerja",
            "create:tracer_study",
            "read:lowongan_kerja",
            "read:profil_prodi",
            "update:data_alumni_sendiri"
          ],
          "SINF_Role_Asesor": [
            "create:catatan_asesmen",
            "read:borang",
            "read:dokumen_akreditasi",
            "read:evaluasi_diri"
          ],
          "SINF_Role_AsistenDosen": [
            "create:nilai_tugas",
            "create:presensi_kuliah",
            "read:jadwal_kuliah",
            "read:nilai"
          ],
          "SINF_Role_AsistenLaboratorium": [
            "create:jurnal_lab",
            "create:nilai_tugas",
            "create:presensi_lab",
            "read:alat_lab",
            "read:jadwal_lab"
          ],
          "SINF_Role_Auditor": [
            "create:laporan_audit",
            "create:temuan_audit",
            "read:dokumen_prodi",
            "read:keuangan_prodi",
            "read:laporan_audit"
          ],
          "SINF_Role_Dosen": [
            "create:surat",
            "manage:bimbingan_akademik",
            "read:data_alumni",
            "read:jadwal_kuliah",
            "read:krs",
            "read:transkrip"
          ],
          "SINF_Role_DosenMatakuliah": [
            "create:jurnal_lab",
            "create:nilai",
            "manage:presensi_kuliah",
            "manage:rps",
            "update:nilai"
          ],
          "SINF_Role_KetuaLaboratorium": [
            "approve:laporan_lab",
            "approve:permintaan_lab",
            "manage:alat_lab",
            "manage:bahan_lab",
            "manage:jadwal_lab",
            "manage:user_management_lab"
          ],
          "SINF_Role_KetuaProdi": [
            "approve:dokumen_akreditasi",
            "approve:keuangan_prodi",
            "approve:pengajuan_cuti",
            "approve:skripsi_ta",
            "manage:sk",
            "manage:user_management_prodi",
            "read:dashboard_prodi",
            "read:data_alumni",
            "read:keuangan_prodi",
            "read:krs",
            "read:laporan_audit",
            "read:nilai"
          ],
          "SINF_Role_Laboran": [
            "create:laporan_lab",
            "read:jadwal_lab",
            "update:alat_lab",
            "update:presensi_lab"
          ],
          "SINF_Role_LaboranEksternal": [
            "create:permintaan_lab",
            "read:alat_lab",
            "read:jadwal_lab"
          ],
          "SINF_Role_Mahasiswa": [
            "create:pengajuan_cuti",
            "create:permintaan_lab",
            "create:skripsi_ta",
            "manage:krs",
            "read:jadwal_kuliah",
            "read:khs",
            "read:nilai_sendiri",
            "read:pengumuman"
          ],
          "SINF_Role_PesertaEksternal": [
            "create:krs_non_reguler",
            "read:jadwal_kuliah",
            "read:nilai_sendiri"
          ],
          "SINF_Role_SekretarisProdi": [
            "create:pengumuman",
            "manage:agenda_rapat",
            "manage:dokumen_prodi",
            "manage:surat",
            "read:data_alumni",
            "read:krs",
            "update:dokumen_akreditasi"
          ],
          "SINF_Role_StaffLaboratorium": [
            "create:laporan_lab",
            "create:presensi_lab",
            "manage:alat_lab",
            "manage:bahan_lab",
            "manage:jadwal_lab"
          ],
          "SINF_Role_SysAdmin": [
            "manage:konfigurasi_sistem",
            "manage:role_management",
            "manage:user_management",
            "read:log_sistem"
          ],
          "SINF_Role_TamuUmum": [
            "read:kontak",
            "read:pengumuman",
            "read:profil_prodi"
          ]
        },
        "scoped_roles": [
          "SINF_Role_AsistenLaboratorium",
          "SINF_Role_DosenMatakuliah",
          "SINF_Role_LaboranEksternal"
        ],
        "test_dosen_matakuliah_boleh_input_nilai_matkul_diampu": true,
        "test_dosen_matakuliah_tidak_boleh_input_nilai_matkul_lain": true,
        "test_ketua_prodi_boleh_approve_akreditasi": true,
        "test_mahasiswa_deny_manage_sk": true,
        "test_mahasiswa_read_jadwal": true,
        "test_multirole_union_permission": true,
        "user_roles": []
      }
    }
  }
}