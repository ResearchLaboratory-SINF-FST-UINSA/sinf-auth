"""seed_course_codes

Seed master kode mata kuliah untuk modul App Deployment.

Migrasi terpisah dari pembuatan tabel supaya instalasi yang sudah menjalankan
revisi `d3e4f5a6b7c8` (tabel sudah ada, data masih kosong) ikut terisi.
Insert bersifat idempoten: `ON CONFLICT (code) DO NOTHING`.

Revision ID: e4f5a6b7c8d9
Revises: d3e4f5a6b7c8
Create Date: 2026-12-27 13:00:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "e4f5a6b7c8d9"
down_revision: Union[str, None] = "d3e4f5a6b7c8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Kode yang di-seed di migrasi ini. Hanya baris ini yang dihapus saat
# downgrade; kode yang ditambahkan admin lewat impor CSV tidak disentuh.
SEEDED_CODES = (
    ('SIF121101', 'Pemrograman Dasar'),
    ('SIF121102', 'Manajemen dan Organisasi'),
    ('SIF121103', 'Matematika Diskrit'),
    ('SIF121104', 'Konsep Sistem Informasi'),
    ('UIN121101', 'Bahasa Indonesia'),
    ('UIN121102', 'Pancasila'),
    ('UIN121103', 'Kewarganegaraan'),
    ('UIN121104', 'Pengantar Studi Islam'),
    ('FST121101', 'Integrasi Keilmuan Twin Tower'),
    ('SIF121105', 'Basis Data'),
    ('SIF121106', 'Aljabar Linear'),
    ('SIF121107', 'Statistika'),
    ('SIF121108', 'Algoritma dan Struktur Data'),
    ('UIN121106', 'Studi Al-Hadis'),
    ('SIF121109', 'Pemrograman Berorientasi Obyek'),
    ('SIF121110', 'Basis Data Lanjut'),
    ('SIF121111', 'Manajemen Sains'),
    ('SIF121112', 'Rekayasa Perangkat Lunak'),
    ('SIF121113', 'Arsitektur dan Organisasi Komputer'),
    ('SIF121114', 'UI/UX Design'),
    ('SIF121115', 'Technopreneurship'),
    ('SIF121116', 'Manajemen Proses Bisnis'),
    ('SIF121117', 'Mobile and Web Programming'),
    ('SIF121118', 'Artificial Intelligent'),
    ('SIF121119', 'Visualisasi Data'),
    ('SIF121120', 'e-Business'),
    ('SIF121121', 'Tata Kelola dan Audit TI'),
    ('SIF121122', 'Keamanan Informasi'),
    ('SIF121123', 'Software Quality Assurance'),
    ('SIF121124', 'Enterprise Architect'),
    ('SIF121125', 'Metodologi Penelitian'),
    ('SIF121126', 'Manajemen Resiko'),
    ('SIF121127', 'Big Data Analytics'),
    ('SIF121128', 'Manajemen Layanan TI'),
    ('FST121201', 'Pemasaran Digital (Digital Marketing)'),
    ('FST121202', 'Manajemen Proyek (Project Management)'),
    ('FST121203', 'Keterampilan Komunikasi (Communication Skill)'),
    ('FST121204', 'Keterampilan Analitis (Analytical Skill)'),
    ('FST121205', 'Etika Profesional (Professional Ethics)'),
    ('SIF121129', 'Etika Profesional'),
    ('SIF121130', 'Manajemen Proyek'),
    ('SIF121131', 'Knowledge Management'),
    ('SIF121132', 'System Analysis and Design'),
    ('SIF121233', 'Sociopreneurship'),
    ('SIF121234', 'Teknologi Virtual Reality'),
    ('SIF121235', 'Digital Creative'),
    ('SIF121236', 'E Government'),
    ('SIF121237', 'Socio Informatics'),
    ('SIF121238', 'Deep Learning'),
    ('SIF121239', 'Sistem Temu Kembali Informasi'),
    ('SIF121240', 'Digital Forensik'),
    ('SIF121241', 'Business Intelligence'),
    ('SIF121242', 'Smart Village'),
    ('SIF121243', 'Komunikasi Interpersonal'),
    ('SIF121144', 'Internet of Things'),
    ('SIF121145', 'Cloud Computing'),
    ('SIF121146', 'Text Analytics'),
    ('SIF121147', 'Publikasi Ilmiah'),
    ('SIF121148', 'Kuliah Kerja Nyata (KKN)'),
    ('SIF121150', 'IS Capstone Project'),
    ('SIF121149', 'Skripsi'),
    ('SIF121299', 'Data Mining'),
    ('SIF125101', 'Pemrograman Dasar'),
    ('SIF125102', 'Manajemen dan Organisasi'),
    ('SIF125103', 'Matematika untuk Sistem Informasi'),
    ('SIF125104', 'Konsep Sistem Informasi'),
    ('SIF125105', 'Literasi Digital untuk Sistem Informasi'),
    ('SIF125113', 'Pemrograman Mobile'),
    ('SIF125114', 'Basis Data Lanjut'),
    ('SIF125115', 'Rekayasa Kebutuhan Perangkat Lunak'),
    ('SIF125116', 'Desain Antarmuka dan Pengalaman Pengguna'),
    ('SIF125118', 'Sains Data'),
    ('SIF125119', 'Bisnis Digital'),
    ('UIN125101', 'Bahasa Indonesia'),
    ('UIN125102', 'Pancasila'),
    ('UIN125104', 'Pengantar Studi Islam')
)


def upgrade() -> None:
    values = ",\n".join(
        "    (md5(random()::text || clock_timestamp()::text)::uuid, '%s', '%s',"
        " EXTRACT(EPOCH FROM NOW())::bigint)" % (code, name.replace("'", "''"))
        for code, name in SEEDED_CODES
    )
    op.execute(
        "INSERT INTO course_codes (id, code, name, created_at) VALUES\n"
        + values
        + "\nON CONFLICT (code) DO NOTHING"
    )


def downgrade() -> None:
    codes = ",".join("'%s'" % code for code, _ in SEEDED_CODES)
    op.execute("DELETE FROM course_codes WHERE code IN (" + codes + ")")
