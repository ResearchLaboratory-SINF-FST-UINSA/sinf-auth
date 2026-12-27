"""Penamaan resource turunan dari satu aplikasi.

PRD bagian 6 (Penamaan Repo) menetapkan format:

    [kategori]-[kodemk]-[nama_aplikasi]-[team|individual]-[tahun]

contoh: `Tugas-IF2301-Inventaris-Lab-Team-2026`

Turunan lain mengikuti pola yang sama:
- Database  : `db-[namarepo]`
- Bucket    : `bucket-[namarepo]`
- User S3   : `s3-[namarepo]`

Fungsi di modul ini murni (tanpa I/O) supaya bisa diuji tanpa database.
"""
from __future__ import annotations

import re
import time
from collections.abc import Iterable

from app.modules.deployments.models import (
    CATEGORY_MANDIRI,
    CATEGORY_PENELITIAN,
    CATEGORY_PRAKTIKUM,
    CATEGORY_TUGAS,
    SCHEME_INDIVIDUAL,
    SCHEME_KELOMPOK,
)

#: Prefix kategori sesuai PRD bagian 6 — kapital di awal kata.
CATEGORY_PREFIX: dict[str, str] = {
    CATEGORY_TUGAS: "Tugas",
    CATEGORY_PENELITIAN: "Penelitian",
    CATEGORY_PRAKTIKUM: "Praktikum",
    CATEGORY_MANDIRI: "Mandiri",
}

#: Panjang maksimum slug nama aplikasi pada nama repo.
APP_SLUG_MAX = 30

_NON_SLUG_CHARS = re.compile(r"[^a-z0-9]+")
#: Kode MK boleh huruf besar, jadi karakter non-alphanumeric saja yang dibuang.
_NON_CODE_CHARS = re.compile(r"[^A-Za-z0-9]+")


def slugify_app_name(name: str, max_length: int = APP_SLUG_MAX) -> str:
    """Ubah nama aplikasi menjadi slug repo.

    Aturan: huruf kecil, spasi menjadi tanda hubung, karakter khusus dibuang,
    panjang dibatasi 30 karakter.
    """
    slug = _NON_SLUG_CHARS.sub("-", (name or "").strip().lower()).strip("-")
    if len(slug) > max_length:
        slug = slug[:max_length].rstrip("-")
    return slug


def titlecase_app_name(name: str, max_length: int = APP_SLUG_MAX) -> str:
    """Slug nama aplikasi dengan kapital di awal setiap kata.

    `Inventaris Lab` → `Inventaris-Lab`. Panjang tetap dibatasi 30
    karakter seperti slug biasa.
    """
    words = [w for w in _NON_CODE_CHARS.split((name or "").strip()) if w]
    titled = "-".join(w[:1].upper() + w[1:] for w in words)
    if len(titled) > max_length:
        titled = titled[:max_length].rstrip("-")
    return titled


def resource_slug(repo_name: str) -> str:
    """Bentuk lowercase-safe dari nama repo.

    Nama repo sendiri memakai kapital (mis. `tugas-IF2301-Inventaris-Lab-
    team-2026`), tapi resource turunanannya — stack Docker/Portainer,
    database, bucket, user S3, dan label tunnel — hanya boleh huruf
    kecil, jadi selalu memakai bentuk ini.
    """
    slug = _NON_SLUG_CHARS.sub("-", (repo_name or "").strip().lower()).strip("-")
    return slug


def stack_name_for(repo_name: str) -> str:
    """Nama stack Docker/Portainer untuk sebuah repo (lowercase)."""
    return resource_slug(repo_name)


def scheme_suffix(scheme: str) -> str:
    """`kelompok` → `Team`, `individual` → `Individual`."""
    return "Team" if scheme == SCHEME_KELOMPOK else "Individual"


def build_repo_name(
    *,
    category: str,
    scheme: str,
    app_name: str,
    year: int,
    course_short_code: str | None = None,
) -> str:
    """Susun nama repo sesuai format PRD bagian 6.

    Proyek Mandiri tidak memakai bagian kode MK.
    """
    prefix = CATEGORY_PREFIX.get(category, category)
    parts: list[str] = [prefix]
    if category != CATEGORY_MANDIRI and course_short_code:
        parts.append(
            _NON_CODE_CHARS.sub("-", course_short_code.strip()).strip("-").upper()
        )
    parts.append(titlecase_app_name(app_name))
    parts.append(scheme_suffix(scheme))
    parts.append(str(year))
    return "-".join(p for p in parts if p)


def unique_repo_name(base: str, taken: set[str]) -> str:
    """Tambahkan suffix `-2`, `-3`, ... bila nama dasar sudah dipakai.

    `taken` berisi nama repo yang sudah ada (kecuali milik proyek ini,
    supaya pengedit tidak memicu bentrok dengan dirinya sendiri).

    Perbandingan tidak membedakan huruf besar-kecil karena nama repo di
    GitHub bersifat case-insensitive.
    """
    taken_lower = {t.lower() for t in taken}
    if base.lower() not in taken_lower:
        return base
    for n in range(2, 100):
        candidate = f"{base}-{n}"
        if candidate.lower() not in taken_lower:
            return candidate
    return f"{base}-{int(time.time())}"


def db_name_for(repo_name: str) -> str:
    return f"db-{resource_slug(repo_name)}"


def db_user_for(repo_name: str) -> str:
    return f"db-{resource_slug(repo_name)}"


def bucket_name_for(repo_name: str) -> str:
    return f"bucket-{resource_slug(repo_name)}"


def s3_user_for(repo_name: str) -> str:
    return f"s3-{resource_slug(repo_name)}"


def normalize_usernames(usernames: Iterable[str]) -> list[str]:
    """Bersihkan daftar username akun: trim, buang kosong, dedup.

    Urutan input dipertahankan karena urutan anggota ditampilkan apa adanya
    di form.
    """
    seen: set[str] = set()
    result: list[str] = []
    for raw in usernames:
        name = (raw or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)
        result.append(name)
    return result
