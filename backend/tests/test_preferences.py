"""Test untuk payload + merge preferensi aplikasi per user (Task 6)."""
import pytest
import pydantic

from app.modules.users.preferences import (
    AppPreferencesOut,
    AppPreferencesUpdate,
    merge_preferences,
)


def _current() -> AppPreferencesOut:
    return AppPreferencesOut(
        categories=[{"id": "c1", "label": "Keuangan", "color": "bg-blue-100"}],
        app_categories={"app1": "c1"},
        favorites=["app1"],
        sort_mode="default",
        view_mode="grid",
    )


def test_merge_keeps_sections_not_sent():
    merged = merge_preferences(_current(), AppPreferencesUpdate(sort_mode="name-asc"))
    assert merged.sort_mode == "name-asc"
    assert merged.categories == _current().categories
    assert merged.favorites == ["app1"]
    assert merged.view_mode == "grid"
    assert merged.app_categories == {"app1": "c1"}


def test_merge_replaces_favorites():
    merged = merge_preferences(_current(), AppPreferencesUpdate(favorites=["app2"]))
    assert merged.favorites == ["app2"]


def test_merge_replaces_app_categories():
    merged = merge_preferences(_current(), AppPreferencesUpdate(app_categories={"app2": "c2"}))
    assert merged.app_categories == {"app2": "c2"}


def test_merge_replaces_categories():
    merged = merge_preferences(
        _current(),
        AppPreferencesUpdate(categories=[{"id": "c9", "label": "Umum", "color": "bg-gray-100"}]),
    )
    assert merged.categories == [{"id": "c9", "label": "Umum", "color": "bg-gray-100"}]
    # section lain tetap
    assert merged.favorites == ["app1"]


def test_merge_empty_update_keeps_everything():
    merged = merge_preferences(_current(), AppPreferencesUpdate())
    assert merged == _current()


def test_update_rejects_invalid_sort_mode():
    with pytest.raises(pydantic.ValidationError):
        AppPreferencesUpdate(sort_mode="ngawur")


def test_update_rejects_invalid_view_mode():
    with pytest.raises(pydantic.ValidationError):
        AppPreferencesUpdate(view_mode="ngawur")


def test_update_accepts_valid_modes():
    upd = AppPreferencesUpdate(sort_mode="favorites", view_mode="list")
    assert upd.sort_mode == "favorites"
    assert upd.view_mode == "list"


def test_defaults_are_empty():
    out = AppPreferencesOut()
    assert out.categories == []
    assert out.app_categories == {}
    assert out.favorites == []
    assert out.sort_mode == "default"
    assert out.view_mode == "grid"


# --------------------------------------------------------------- router logic


from app.modules.users import router as users_router


class _FakeResult:
    def __init__(self, value=None, rows=None):
        self._value = value
        self._rows = rows or []

    def scalar_one(self):
        return self._value

    def scalar_one_or_none(self):
        return self._value

    def scalars(self):
        return self

    def all(self):
        return self._rows


class _FakeDb:
    """Db palsu: panggilan pertama -> user, panggilan kedua -> preferensi."""

    def __init__(self, user, pref=None):
        self._user = user
        self._pref = pref
        self._calls = 0
        self.added = []
        self.committed = False

    async def execute(self, query):
        self._calls += 1
        if self._calls == 1:
            return _FakeResult(value=self._user)
        return _FakeResult(value=self._pref)

    def add(self, obj):
        self.added.append(obj)

    async def commit(self):
        self.committed = True


class _FakeUser:
    id = "user-1"


class _FakePref:
    def __init__(self):
        self.categories = [{"id": "c1", "label": "L", "color": "x"}]
        self.app_categories = {"app1": "c1"}
        self.favorites = ["app1"]
        self.sort_mode = "default"
        self.view_mode = "grid"
        self.updated_at = 1


async def test_put_creates_row_when_missing():
    db = _FakeDb(user=_FakeUser(), pref=None)
    out = await users_router.put_my_app_preferences(
        payload=AppPreferencesUpdate(favorites=["app9"]),
        current_user={"sub": "kc-1"},
        db=db,
    )
    assert db.committed is True
    assert len(db.added) == 1
    added = db.added[0]
    assert added.user_id == "user-1"
    assert added.favorites == ["app9"]
    assert added.sort_mode == "default"
    assert added.view_mode == "grid"
    assert out.favorites == ["app9"]


async def test_put_updates_existing_row_partially():
    pref = _FakePref()
    db = _FakeDb(user=_FakeUser(), pref=pref)
    out = await users_router.put_my_app_preferences(
        payload=AppPreferencesUpdate(sort_mode="favorites"),
        current_user={"sub": "kc-1"},
        db=db,
    )
    assert db.added == []
    assert db.committed is True
    assert pref.sort_mode == "favorites"
    # section lain tidak berubah
    assert pref.favorites == ["app1"]
    assert pref.categories == [{"id": "c1", "label": "L", "color": "x"}]
    assert out.sort_mode == "favorites"


async def test_get_returns_defaults_when_no_row():
    db = _FakeDb(user=_FakeUser(), pref=None)
    out = await users_router.get_my_app_preferences(current_user={"sub": "kc-1"}, db=db)
    # Baris baru dibuat dengan kategori bawaan, lalu dipersistensi.
    assert db.committed is True
    assert len(db.added) == 1
    assert [c["id"] for c in out.categories] == ["keuangan", "hr", "ops"]
    assert out.app_categories == {}
    assert out.favorites == []
    assert out.sort_mode == "default"
    assert out.view_mode == "grid"


async def test_get_keeps_deliberately_emptied_categories():
    """Kategori kosong yang memang dikosongkan user harus tetap kosong."""
    pref = _FakePref()
    pref.categories = []
    db = _FakeDb(user=_FakeUser(), pref=pref)
    out = await users_router.get_my_app_preferences(current_user={"sub": "kc-1"}, db=db)
    assert out.categories == []
    assert db.added == []


async def test_put_without_prior_get_keeps_default_categories():
    db = _FakeDb(user=_FakeUser(), pref=None)
    out = await users_router.put_my_app_preferences(
        payload=AppPreferencesUpdate(favorites=["app9"]),
        current_user={"sub": "kc-1"},
        db=db,
    )
    assert [c["id"] for c in out.categories] == ["keuangan", "hr", "ops"]
    assert out.favorites == ["app9"]
    assert db.added[0].categories[0]["id"] == "keuangan"


async def test_get_returns_stored_row():
    pref = _FakePref()
    db = _FakeDb(user=_FakeUser(), pref=pref)
    out = await users_router.get_my_app_preferences(current_user={"sub": "kc-1"}, db=db)
    assert out.app_categories == {"app1": "c1"}
    assert out.favorites == ["app1"]
    assert out.sort_mode == "default"
    assert out.view_mode == "grid"
