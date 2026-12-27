"""Penamaan resource turunan dari satu aplikasi.

PRD bagian 6 (Penamaan Repo) menetapkan format:

    [kategori]-[kodemk]-[nama_aplikasi]-[team|individual]-[tahun]

contoh: `tugas-if2301-inventaris-lab-team-2026`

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

#: Prefix kategori sesuai PRD bagian 6.
CATEGORY_PREFIX: dict[str, str] = {
    CATEGORY_TUGAS: "tugas",
    CATEGORY_PENELITIAN: "penelitian",
    CATEGORY_PRAKTIKUM: "praktikum",
    CATEGORY_MANDIRI: "mandiri",
}

#: Panjang maksimum slug nama aplikasi pada nama repo.
APP_SLUG_MAX = 30

_NON_SLUG_CHARS = re.compile(r"[^a-z0-9]+")


def slugify_app_name(name: str, max_length: int = APP_SLUG_MAX) -> str:
    """Ubah nama aplikasi menjadi slug repo.

    Aturan: huruf kecil, spasi menjadi tanda hubung, karakter khusus dibuang,
    panjang dibatasi 30 karakter.
    """
    slug = _NON_SLUG_CHARS.sub("-", (name or "").strip().lower()).strip("-")
    if len(slug) > max_length:
        slug = slug[:max_length].rstrip("-")
    return slug


def scheme_suffix(scheme: str) -> str:
    """`kelompok` → `team`, `individual` → `individual`."""
    return "team" if scheme == SCHEME_KELOMPOK else "individual"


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
        parts.append(_NON_SLUG_CHARS.sub("-", course_short_code.lower()).strip("-"))
    parts.append(slugify_app_name(app_name))
    parts.append(scheme_suffix(scheme))
    parts.append(str(year))
    return "-".join(p for p in parts if p)


def unique_repo_name(base: str, taken: set[str]) -> str:
    """Tambahkan suffix `-2`, `-3`, ... bila nama dasar sudah dipakai.

    `taken` berisi nama repo yang sudah ada (kecuali milik proyek ini,
    supaya pengedit tidak memicu bentrok dengan dirinya sendiri).
    """
    if base not in taken:
        return base
    for n in range(2, 100):
        candidate = f"{base}-{n}"
        if candidate not in taken:
            return candidate
    return f"{base}-{int(time.time())}"


def db_name_for(repo_name: str) -> str:
    return f"db-{repo_name}"


def db_user_for(repo_name: str) -> str:
    return f"db-{repo_name}"


def bucket_name_for(repo_name: str) -> str:
    return f"bucket-{repo_name}"


def s3_user_for(repo_name: str) -> str:
    return f"s3-{repo_name}"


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
