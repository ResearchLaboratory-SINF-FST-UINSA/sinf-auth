# Plan 1 — Backend: Mekanisme Kredensial (Reset Acak / Custom Secret)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin dan user bisa mereset kredensial gateway dengan secret acak (perilaku sekarang) ATAU dengan teks yang mereka tentukan sendiri; dan PUT tidak lagi bisa diam-diam mengganti secret tanpa menaikkan `credential_version`.

**Architecture:** Satu endpoint rotate/reset yang menerima body opsional `{ "secret": string | null }`. `null` → server generate acak (perilaku lama, secret tidak dikembalikan). `"..."` → teks itu dipakai apa adanya. Bug `GatewayUpdate.credential_secret` dihapus supaya penggantian secret HANYA bisa lewat jalur rotate (versi naik, sesi mati).

**Tech Stack:** FastAPI, Pydantic v2, SQLAlchemy 2 async, pytest.

**Spec:** `docs/superpowers/specs/2026-12-27-gateway-per-type-pages-design.md` — bagian "Reset kredensial (user & admin)" dan "Temuan penting — bug yang harus dibereskan".

## Global Constraints

- `credential_type` valid: `password`, `private_key`, `token`, `none`.
- Setiap penggantian secret WAJIB menaikkan `credential_version` (session token memuat `cv`; lihat `service.py:405` — token dengan `cv` lama ditolak).
- Secret plaintext TIDAK PERNAH masuk response `GatewayOut`.
- Admin boleh menetapkan secret custom → admin menjadi tahu secret itu. ItuPilihan yang disetujui dan dicatat di audit log.
- Owner yang reset dengan secret acak TIDAK menerima secret-nya di response (harus lewat `/reveal`, seperti sekarang).
- Gaya penulisan backend: docstring Bahasa Indonesia, komentar menjelaskan MENGAPA bukan APA, `from __future__ import annotations` di file baru.
- Test backend: pytest, file di `backend/tests/`, fungsi murni (tanpa DB) bila memungkinkan — mengikuti pola test yang sudah ada (`test_alert_rules.py`, `test_preferences.py`).

## Review Focus

- Reset dengan secret custom **tidak boleh** menaikkan `credential_version` dua kali — naik tepat satu kali per reset.
- `credential_secret` yang dihapus dari `GatewayUpdate` harus benar-benar tidak bisa dipakai: request PUT yang mengirim field itu harus DITOLAK (422), bukan diam-diam diabaikan. Kalau diam-diam diabaikan, klien lama/#FE yang mengirim `credential_secret` akan mengira secret berubah padahal tidak.
- Secret custom kosong string (`""`) harus diperlakukan sama dengan `null` (acak), bukan membuat gateway tanpa kredensial.
- Secret custom yang terlalu panjang harus ditolak — `credential_secret` adalah `Text` tanpa batas, tapi secret 10 MB akan menggembungkan tiap baris DB. Perlu batas atas yang wajar.
- Admin reset dengan secret custom: secret TIDAK boleh bocor lewat `GatewayResetResult` response (kecuali admin sendiri yang mengaturnya — di situ admin sudah tahu). Endpoint admin harus tetap tidak bisa membaca secret yang sudah ada sebelumnya.

---

### Task 1: Hapus `credential_secret` dari `GatewayUpdate` + validasi batas secret

**Files:**
- Modify: `backend/app/modules/gateways/schemas.py`
- Create: `backend/tests/test_gateway_credential_schema.py`

**Interfaces:**
- Consumes: tidak ada.
- Produces: `GatewayUpdate` tanpa field `credential_secret`; `GatewayCredentialSecretIn` (Pydantic BaseModel) dengan field `secret: str | None = None` dan validator batas panjang; `CREDENTIAL_SECRET_MAX_LEN` konstanta di `app.modules.gateways.schemas`.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_credential_schema.py`:

```python
"""Skema kredensial gateway: secret hanya boleh lewat rotate, bukan update."""
import pytest
import pydantic

from app.modules.gateways.schemas import (
    CREDENTIAL_SECRET_MAX_LEN,
    GatewayCredentialSecretIn,
    GatewayUpdate,
)


def test_gateway_update_rejects_credential_secret():
    """PUT tidak boleh bisa mengganti secret — field-nya dihapus, bukan diabaikan diam-diam."""
    with pytest.raises(pydantic.ValidationError):
        GatewayUpdate(name="x", credential_secret="rahasia")


def test_gateway_update_still_accepts_metadata():
    upd = GatewayUpdate(host="10.0.0.1", port=22)
    assert upd.host == "10.0.0.1"
    assert "credential_secret" not in GatewayUpdate.model_fields


def test_credential_secret_defaults_to_none():
    assert GatewayCredentialSecretIn().secret is None


def test_credential_secret_empty_string_is_allowed():
    """String kosong dianggap "acak" oleh service, bukan error."""
    assert GatewayCredentialSecretIn(secret="").secret == ""


def test_credential_secret_rejects_too_long():
    with pytest.raises(pydantic.ValidationError):
        GatewayCredentialSecretIn(secret="x" * (CREDENTIAL_SECRET_MAX_LEN + 1))


def test_credential_secret_accepts_exact_max_length():
    assert len(GatewayCredentialSecretIn(secret="x" * CREDENTIAL_SECRET_MAX_LEN).secret) == CREDENTIAL_SECRET_MAX_LEN
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_schema.py -v`
Expected: FAIL — `ImportError: cannot import name 'GatewayCredentialSecretIn'`.

- [ ] **Step 3: Implement**

Di `backend/app/modules/gateways/schemas.py`:

1. Hapus baris `credential_secret: str | None = None` dari kelas `GatewayUpdate`. JANGAN hapus dari `GatewayCreate` — create boleh menerima secret.
2. Tambahkan konstanta dan model:

```python
# Batas panjang secret yang diterima. Secret dienkripsi Fernet → ciphertext
# ~1.4x panjang asli, dan secret jadi baris DB. Tanpa batas, satu request
# bisa menyimpan rahasia pulls-BM-bertime-mega di tiap gateway.
CREDENTIAL_SECRET_MAX_LEN = 4096


class GatewayCredentialSecretIn(BaseModel):
    """Body untuk aksi reset/rotate kredensial.

    `secret=None` (atau kosong) → server generate secret acak dan TIDAK
    mengembalikannya ke pemanggil kecuali pemanggil adalah owner yang
    memang berhak mengambilnya lewat `/reveal`.
    """

    secret: str | None = Field(default=None, max_length=CREDENTIAL_SECRET_MAX_LEN)
```

3. Pastikan `GatewayCreate.credential_secret` juga dibatasi: ubah field-nya jadi `Field(default=None, max_length=CREDENTIAL_SECRET_MAX_LEN)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_schema.py -v`
Expected: PASS — 6 passed.

- [ ] **Step 5: Run the whole suite to check for regressions**

Run: `cd backend && ./venv/bin/python -m pytest tests/ -q`
Expected: PASS — 139 passed + 6 baru = 145 passed. Kalau ada test lama yang relies on `GatewayUpdate.credential_secret`, perbaiki test itu (bukan implementation-nya).

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/schemas.py backend/tests/test_gateway_credential_schema.py
git commit -m "fix(gateway): credential_secret tidak lagi bisa diubah lewat update"
```

---

### Task 2: Service — hapus jalur secret-via-update, dan reset menerima secret custom

**Files:**
- Modify: `backend/app/modules/gateways/service.py`
- Create: `backend/tests/test_gateway_credential_service.py`

**Interfaces:**
- Consumes: `GatewayCredentialSecretIn` dari Task 1.
- Produces:
  - `GatewayService.rotate_credential(gateway, actor_id, *, new_secret=None, reset_by_admin=False) -> str` — TIDAK berubah signature-nya (sudah menerima `new_secret`); perubah hanya agar `new_secret=""` diperlakukan sebagai acak, dan agar `credential_version` naik tepat satu kali.
  - `GatewayService.reset_by_admin(gateway, actor_id, *, new_secret=None) -> str` — helper baru: memanggil `rotate_credential` dengan `reset_by_admin=True`.
  - `GatewayService.update(gateway, payload)` — TIDAK lagi menyentuh `credential_secret`.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_credential_service.py`. Fungsi-fungsi ini murni bila dipisah dari DB — karena itu plan ini menyuruh memisahkan logika penentuan secret ke fungsi tingkat modul yang bisa diuji tanpa DB:

```python
"""Logika reset kredensial: secret acak vs custom, dan versioning."""
import pytest

from app.modules.gateways import service as svc


def test_resolve_secret_generates_when_none():
    out = svc.resolve_new_secret(None)
    assert isinstance(out, str) and len(out) >= 16


def test_resolve_secret_generates_when_empty_string():
    out = svc.resolve_new_secret("")
    assert isinstance(out, str) and len(out) >= 16


def test_resolve_secret_uses_given_value():
    assert svc.resolve_new_secret("password-saya") == "password-saya"


def test_resolve_secret_trims_only_whitespace():
    """Spasi di tepi adalah bagian dari secret yang diketik user — jangan dipotong."""
    assert svc.resolve_new_secret("  a b  ") == "  a b  "


def test_bump_version_increments_exactly_once():
    assert svc.next_credential_version(4) == 5
    assert svc.next_credential_version(None) == 2
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_service.py -v`
Expected: FAIL — `AttributeError: module 'app.modules.gateways.service' has no attribute 'resolve_new_secret'`.

- [ ] **Step 3: Implement**

Di `backend/app/modules/gateways/service.py`:

1. Tambahkan dua fungsi tingkat modul (letakkan di atas kelas `GatewayService`, dekat bagian paling atas modul):

```python
def resolve_new_secret(new_secret: str | None) -> str:
    """Secret baru untuk reset kredensial.

    `None` atau string kosong → server yang meng-generate secret acak.
    Nilai lain dipakai apa adanya (tanpa trimming — spasi bisa jadi bagian
    dari password yang memang diketik user).
    """
    if new_secret is None or new_secret == "":
        return crypto.generate_secret()
    return new_secret


def next_credential_version(current: int | None) -> int:
    """Versi kredensial berikutnya. Naik tepat satu kali per penggantian."""
    return (current or 1) + 1
```

2. Di `GatewayService.rotate_credential`, ganti baris `secret = new_secret or crypto.generate_secret()` dengan `secret = resolve_new_secret(new_secret)`, dan `gateway.credential_version = (gateway.credential_version or 1) + 1` dengan `gateway.credential_version = next_credential_version(gateway.credential_version)`.

3. Di `GatewayService.update`, HAPUS blok yang menangani `credential_secret` (sekitar baris 209-212):

```python
        # Secret tidak boleh diubah lewat update biasa — harus lewat
        # rotate-credential supaya `credential_version` ikut naik dan
        # sesi lama otomatis invalid.
        secret = data.pop("credential_secret", None)
        if secret is not None:
            gateway.credential_secret = crypto.encrypt_secret(secret)
            gateway.credential_updated_at = int(time.time())
```

Setelah `GatewayUpdate` kehilangan field-nya (Task 1), blok ini tidak akan pernah terisi — hapus saja agar tidak ada jalur tersembunyi.

4. Tambahkan method helper di dalam `GatewayService`:

```python
    async def reset_by_admin(
        self,
        gateway: Gateway,
        actor_id: UUID,
        *,
        new_secret: str | None = None,
    ) -> str:
        """Reset kredensial oleh admin.

        Secret acak → nilainya TIDAK dikembalikan ke admin (admin bukan
        pemilik; owner mengambil sendiri lewat `/reveal`). Secret custom →
        nilainya dikembalikan ke admin karena admin yang menetangkannya.
        """
        return await self.rotate_credential(
            gateway, actor_id, new_secret=new_secret, reset_by_admin=True
        )
```

5. `rotate_credential` sudah mengembalikan `secret` — Task 3 yang memakai nilai kembalian ini.

6. Perbarui docstring `rotate_credential` supaya menyebut `new_secret=""` diperlakukan sebagai acak.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_service.py -v`
Expected: PASS — 5 passed.

- [ ] **Step 5: Run the whole suite**

Run: `cd backend && ./venv/bin/python -m pytest tests/ -q`
Expected: PASS — 145 passed + 5 baru = 150 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/service.py backend/tests/test_gateway_credential_service.py
git commit -m "feat(gateway): reset kredensial menerima secret custom, update tidak bisa ubah secret"
```

---

### Task 3: Endpoint — rotate (owner) & reset (admin) menerima body `secret`

**Files:**
- Modify: `backend/app/modules/gateways/router.py`
- Modify: `backend/app/modules/gateways/admin_router.py`
- Modify: `backend/app/modules/gateways/schemas.py`
- Create: `backend/tests/test_gateway_credential_routes.py`

**Interfaces:**
- Consumes: `GatewayCredentialSecretIn`, `GatewayService.reset_by_admin` dari Task 1-2.
- Produces:
  - `POST /api/gateways/{gateway_id}/rotate-credential` menerima body opsional `GatewayCredentialSecretIn`. Response `GatewayOut` (TIDAK memuat secret — owner ambil lewat `/reveal`).
  - `POST /api/admin/gateways/{gateway_id}/reset-credential` menerima body opsional `GatewayCredentialSecretIn`. Response `GatewayResetResult` ditambah field `secret: str | None = None` — terisi HANYA kalau admin menetapkan secret custom.
  - `GatewayResetResult.secret: str | None = None` — field baru, default None.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_credential_routes.py`:

```python
"""Kontrak endpoint reset/rotate kredensial."""
import pytest
import pydantic

from app.modules.gateways.schemas import GatewayResetResult


def test_reset_result_secret_defaults_to_none():
    """Reset dengan secret acak: admin TIDAK boleh diberi tahu nilainya."""
    r = GatewayResetResult(
        id="11111111-1111-1111-1111-111111111111",
        credential_version=2,
    )
    assert r.secret is None


def test_reset_result_can_carry_admin_chosen_secret():
    """Reset dengan secret custom: admin yang menetangkannya, jadi boleh dikembalikan."""
    r = GatewayResetResult(
        id="11111111-1111-1111-1111-111111111111",
        credential_version=2,
        secret="diketag-admin",
    )
    assert r.secret == "diketag-admin"


@pytest.mark.parametrize("payload", [None, {}, {"secret": None}, {"secret": ""}])
def test_secret_body_is_optional(payload):
    """Body boleh absen total — request lama (tanpa body) tetap jalan."""
    from app.modules.gateways.schemas import GatewayCredentialSecretIn

    if payload is None:
        parsed = GatewayCredentialSecretIn()
    else:
        parsed = GatewayCredentialSecretIn(**payload)
    assert parsed.secret in (None, "")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_routes.py -v`
Expected: FAIL — `GatewayResetResult` tidak punya atribut `secret` (ValidationError / AttributeError).

- [ ] **Step 3: Implement**

a) Di `backend/app/modules/gateways/schemas.py`, tambahkan field `secret` ke `GatewayResetResult`:

```python
class GatewayResetResult(BaseModel):
    """Hasil reset kredensial.

    `secret` sengaja TIDAK ada di sini untuk reset dengan secret acak —
    nilai baru hanya bisa diambil owner lewat endpoint reveal. Field ini
    hanya terisi kalau ADMIN yang menetapkan secret custom, karena di
    situ admin sudah tahu nilainya.
    """

    id: UUID
    credential_version: int
    credential_updated_at: int | None = None
    credential_reset_at: int | None = None
    secret: str | None = None
    message: str
```

b) Di `backend/app/modules/gateways/router.py`, ubah endpoint `rotate_credential`:

```python
@router.post("/{gateway_id}/rotate-credential", response_model=GatewayOut)
async def rotate_credential(
    gateway_id: UUID,
    payload: GatewayCredentialSecretIn | None = None,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Ganti secret kredensial (owner).

    Tanpa body / `secret` kosong → server meng-generate secret acak.
    `secret` diisi → teks itu yang dipakai. Dua-duanya menaikkan
    `credential_version` sehingga sesi lama otomatis invalid.
    """
    service = GatewayService(db)
    gateway = await _load_or_404(service, gateway_id)
    _require_owner(gateway, caller)
    await service.rotate_credential(
        gateway, caller.id, new_secret=payload.secret if payload else None
    )
    return _to_out(gateway, is_owner=True, shared_permission=None)
```

c) Di `backend/app/modules/gateways/admin_router.py`, ubah endpoint `reset_credential`:

```python
@router.post("/{gateway_id}/reset-credential", response_model=GatewayResetResult)
async def reset_credential(
    gateway_id: UUID,
    payload: GatewayCredentialSecretIn | None = None,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Reset kredensial gateway milik user lain.

    Tanpa body / `secret` kosong → secret acak; nilainya TIDAK pernah
    dikembalikan ke admin (owner mengambilnya sendiri lewat `/reveal`).
    `secret` diisi → teks itu yang dipakai, dan dikembalikan ke admin
    karena admin yang menetangkannya.
    """
    service = GatewayService(db)
    gateway = await service.get(gateway_id)
    if not gateway:
        raise HTTPException(status_code=404, detail="Gateway tidak ditemukan")
    new_secret = payload.secret if payload else None
    secret = await service.reset_by_admin(
        gateway, caller.id, new_secret=new_secret
    )
    custom = secret is not None and new_secret not in (None, "")
    return GatewayResetResult(
        id=gateway.id,
        credential_version=gateway.credential_version,
        credential_updated_at=gateway.credential_updated_at,
        credential_reset_at=gateway.credential_reset_at,
        secret=secret if custom else None,
        message=(
            "Kredensial di-reset dengan secret yang ditentukan admin. "
            "Secret lama tidak berlaku lagi; secret yang aktif adalah "
            "nilai yang baru saja ditetapkan."
            if custom
            else "Kredensial di-reset. Secret lama tidak berlaku lagi; "
            "pemilik gateway mengambil secret baru di halamannya."
        ),
    )
```

d) Tambahkan import `GatewayCredentialSecretIn` di kedua router.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_credential_routes.py -v`
Expected: PASS — 8 passed (1 + 1 + 4 parametrize + 2).

- [ ] **Step 5: Verify the app still imports and the whole suite passes**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('backend import ok')" && ./venv/bin/python -m pytest tests/ -q`
Expected: `backend import ok` dan 158 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/router.py backend/app/modules/gateways/admin_router.py backend/app/modules/gateways/schemas.py backend/tests/test_gateway_credential_routes.py
git commit -m "feat(gateway): endpoint rotate dan reset admin menerima secret custom"
```

---

### Task 4: Audit log mencatat reset manual vs acak

**Files:**
- Modify: `backend/app/modules/gateways/models.py`
- Modify: `backend/app/modules/gateways/service.py`
- Create: `backend/tests/test_gateway_audit_actions.py`

**Interfaces:**
- Consumes: `resolve_new_secret` dari Task 2.
- Produces: konstanta `AUDIT_RESET_CUSTOM = "reset_custom"` di `app.modules.gateways.models`; `GatewayService.rotate_credential` memakai action `AUDIT_RESET_CUSTOM` bila `new_secret` terisi, `AUDIT_ROTATE` bila owner rotate, `AUDIT_RESET_BY_ADMIN` bila admin reset acak.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_audit_actions.py`:

```python
"""Audit action untuk reset kredensial harus membedakan acak vs custom."""
from app.modules.gateways import models


def test_audit_actions_are_distinct():
    assert models.AUDIT_ROTATE != models.AUDIT_RESET_BY_ADMIN
    assert models.AUDIT_RESET_CUSTOM != models.AUDIT_RESET_BY_ADMIN
    assert models.AUDIT_RESET_CUSTOM != models.AUDIT_ROTATE


def test_audit_action_length_fits_column():
    """Kolom `action` String(40) — jangan sampai nama aksi kepanjangan."""
    for name in (
        models.AUDIT_ROTATE,
        models.AUDIT_RESET_BY_ADMIN,
        models.AUDIT_RESET_CUSTOM,
    ):
        assert len(name) <= 40
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_audit_actions.py -v`
Expected: FAIL — `AttributeError: module 'app.modules.gateways.models' has no attribute 'AUDIT_RESET_CUSTOM'`.

- [ ] **Step 3: Implement**

a) Di `backend/app/modules/gateways/models.py`, tambahkan setelah `AUDIT_RESET_BY_ADMIN`:

```python
AUDIT_RESET_CUSTOM = "reset_custom"
```

b) Di `backend/app/modules/gateways/service.py`, di dalam `rotate_credential`, tentukan action berdasarkan konteks:

```python
        if reset_by_admin:
            action = AUDIT_RESET_CUSTOM if new_secret else AUDIT_RESET_BY_ADMIN
        else:
            action = AUDIT_ROTATE
```

lalu pakai `action` itu di pemanggilan `self.audit(...)` (ganti `AUDIT_RESET_BY_ADMIN if reset_by_admin else AUDIT_ROTATE`).

Detail: `new_secret` di sini adalah nilai SEBELUM `resolve_new_secret` dipanggil — simpan variabel aslinya supaya deteksi "custom" tidak salah (karena `resolve_new_secret("")` mengembalikan acak). Tulis:

```python
        custom = bool(new_secret)
        secret = resolve_new_secret(new_secret)
```

c) Import `AUDIT_RESET_CUSTOM` di `service.py`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_audit_actions.py -v`
Expected: PASS — 2 passed.

- [ ] **Step 5: Run the whole suite**

Run: `cd backend && ./venv/bin/python -m pytest tests/ -q`
Expected: PASS — 160 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/models.py backend/app/modules/gateways/service.py backend/tests/test_gateway_audit_actions.py
git commit -m "feat(gateway): audit log bedakan reset secret acak vs custom"
```

---

### Task 5: `requirements.txt` — tambahkan dependency baru

**Files:**
- Modify: `backend/requirements.txt`

**Interfaces:**
- Consumes: tidak ada.
- Produces: `openpyxl==3.1.5` dan `python-multipart==0.0.20` tersedia di requirements (dipakai Plan 2 untuk import/export).

- [ ] **Step 1: Verify the deps are absent from requirements.txt**

Run: `cd backend && grep -E "openpyxl|python-multipart" requirements.txt`
Expected: tidak ada output (keduanya belum terdaftar).

- [ ] **Step 2: Add them**

Tambahkan dua baris di `backend/requirements.txt` (urutkan sesuai gaya file — saat ini alfabetis):

```
openpyxl==3.1.5
python-multipart==0.0.20
```

- [ ] **Step 3: Verify they install cleanly**

Run: `cd backend && ./venv/bin/pip install -r requirements.txt 2>&1 | tail -3`
Expected: `Requirement already satisfied` untuk keduanya (sudah terinstall di venv), tanpa error.

- [ ] **Step 4: Verify the app still imports**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('backend import ok')"`
Expected: `backend import ok`.

- [ ] **Step 5: Commit**

```bash
git add backend/requirements.txt
git commit -m "build(backend): tambah openpyxl dan python-multipart untuk import/export gateway"
```

---

## Deploy

Backend image **harus rebuild** (bukan restart container) karena ada dependency baru:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml build backend
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d backend
```

Sesuaikan nama service & file compose dengan yang dipakai di environment ini (cek `docker compose config --services`).

## Verifikasi Manual

1. `POST /api/gateways/{id}/rotate-credential` tanpa body → 200, `credential_version` naik 1, `GET /reveal` memberi secret baru yang berbeda.
2. `POST /api/gateways/{id}/rotate-credential` dengan `{"secret": "rahasia-saya"}` → 200, `GET /reveal` memberi `rahasia-saya`.
3. `POST /api/gateways/{id}/rotate-credential` dengan `{"secret": ""}` → 200, `GET /reveal` memberi secret acak (bukan string kosong).
4. `POST /api/admin/gateways/{id}/reset-credential` tanpa body → 200, `secret` = null di response.
5. `POST /api/admin/gateways/{id}/reset-credential` dengan `{"secret": "abc"}` → 200, `secret` = "abc" di response.
6. `PUT /api/gateways/{id}` dengan `{"credential_secret": "x"}` → **422** (ditolak, bukan diabaikan).
7. `PUT /api/gateways/{id}` dengan `{"host": "1.2.3.4"}` → 200, secret lama tidak berubah.
