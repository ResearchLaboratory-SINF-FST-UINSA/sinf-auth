"""Payload & merge preferensi tampilan aplikasi per user.

Modul ini murni (tanpa akses DB) supaya bisa diimpor tanpa circular import
dengan `app.modules.users.schemas`.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

SORT_MODES = ("default", "name-asc", "favorites")
VIEW_MODES = ("grid", "list")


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
