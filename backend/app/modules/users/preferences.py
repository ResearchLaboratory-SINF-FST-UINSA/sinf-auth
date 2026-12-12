"""Payload & merge preferensi tampilan aplikasi per user.

Modul ini murni (tanpa akses DB) supaya bisa diimpor tanpa circular import
dengan `app.modules.users.schemas`.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

SORT_MODES = ("default", "name-asc", "favorites")
VIEW_MODES = ("grid", "list")

#: Kategori bawaan yang dulu dibuat otomatis di sisi FE (localStorage).
#: Disimpan server agar user baru tetap melihat kategori yang sama.
#: Nilai `color` memakai kelas Tailwind — sama seperti data yang dulu
#: disimpan FE, jadi tidak ada representasi warna baru yang perlu disepakati.
DEFAULT_CATEGORIES: list[dict] = [
    {
        "id": "keuangan",
        "label": "Keuangan",
        "color": "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    },
    {
        "id": "hr",
        "label": "HR & People",
        "color": "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
    },
    {
        "id": "ops",
        "label": "Operasional",
        "color": "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
    },
]


class AppPreferencesOut(BaseModel):
    """Representasi lengkap preferensi aplikasi milik satu user."""

    categories: list[dict] = []
    app_categories: dict[str, str] = {}
    favorites: list[str] = []
    sort_mode: str = "default"
    view_mode: str = "grid"


class AppPreferencesUpdate(BaseModel):
    """Payload partial update — semua field opsional.

    Field yang bernilai `None` berarti "tidak diubah" (lihat
    `merge_preferences`), sehingga FE boleh mengirim partial update.
    """

    categories: list[dict] | None = None
    app_categories: dict[str, str] | None = None
    favorites: list[str] | None = None
    sort_mode: Literal["default", "name-asc", "favorites"] | None = None
    view_mode: Literal["grid", "list"] | None = None


def default_preferences() -> AppPreferencesOut:
    """Preferensi awal untuk user yang belum pernah menyimpan preferensi."""
    return AppPreferencesOut(categories=[dict(c) for c in DEFAULT_CATEGORIES])


def merge_preferences(
    current: AppPreferencesOut,
    incoming: AppPreferencesUpdate,
) -> AppPreferencesOut:
    """Gabungkan partial update ke preferensi lama.

    Section yang `None` di `incoming` TIDAK mengubah nilai lama.
    """
    return AppPreferencesOut(
        categories=incoming.categories if incoming.categories is not None else current.categories,
        app_categories=(
            incoming.app_categories if incoming.app_categories is not None else current.app_categories
        ),
        favorites=incoming.favorites if incoming.favorites is not None else current.favorites,
        sort_mode=incoming.sort_mode if incoming.sort_mode is not None else current.sort_mode,
        view_mode=incoming.view_mode if incoming.view_mode is not None else current.view_mode,
    )
