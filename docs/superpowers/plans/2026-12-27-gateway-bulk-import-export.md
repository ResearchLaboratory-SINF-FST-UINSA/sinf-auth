# Plan 2 — Backend: Import/Export Massal Gateway

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin bisa meng-import gateway massal dari JSON / CSV / Excel multi-tab (dengan preview + validasi per baris sebelum commit) dan meng-export daftar gateway; owner bisa export gateway-nya sendiri termasuk secret.

**Architecture:** Parsing terjadi di backend (`bulk.py`) — JSON/CSV/XLSX multi-sheet, openpyxl untuk XLSX. Import dua tahap: `import/preview` (parse + validasi, TIDAK menulis apa pun) lalu `import/commit` (menulis baris yang lolos). Export digenerate backend juga; XLSX multi-tab = satu sheet per tipe gateway.

**Tech Stack:** FastAPI, Pydantic v2, SQLAlchemy 2 async, openpyxl 3.1.5, python-multipart 0.0.20, pytest.

**Spec:** `docs/superpowers/specs/2026-12-27-gateway-per-type-pages-design.md` — bagian "Import massal (admin)" dan "Export".

**Depends on:** Plan 1 (`docs/superpowers/plans/2026-12-27-gateway-credential-mechanism.md`) — dependency `openpyxl` + `python-multipart` sudah masuk `requirements.txt` di Task 5 Plan 1.

## Global Constraints

- `host` wajib (`min_length=1`) untuk SEMUA tipe.
- `credential_type` valid: `password`, `private_key`, `token`, `none`.
- Ukuran file maks **5 MB**, maks **5000 baris** per import.
- Import admin membuat gateway **untuk user lain** → audit mencatat ADMIN sebagai aktor, bukan owner.
- Kolom `owner` kosong → gateway milik admin yang meng-import. `owner` berisi username yang ADA → gateway **murni milik** user itu (admin bukan pemilik). `owner` berisi username yang TIDAK ADA → fallback ke admin + **warning** (bukan error).
- Satu gateway selalu punya **tepat satu** owner. Tidak ada konsep dimiliki bersama.
- Baris import tanpa `credential_secret` → server generate acak, hasilnya **tidak** dikembalikan.
- Export admin: metadata saja, **tanpa** secret. Export owner: boleh menyertakan secret gateway miliknya sendiri.
- Gaya penulisan backend: docstring Bahasa Indonesia, `from __future__ import annotations` di file baru.

## Review Focus

- **Baris yang valid tapi menabrak data existing** — tidak ada unique constraint di tabel `gateways` (lihat `models.py`), jadi import dua kali dengan file yang sama akan membuat gateway DUPLIKAT. Preview harus menunjukkan ini sebagai warning, bukan diam-diam.
- **Nama sheet XLSX yang tidak dikenali** — sheet `"Sheet1"` tidak cocok tipe mana pun. Kalau baris-barisnya punya kolom `type`, itu dipakai; kalau tidak, sheet itu harus dilaporkan error, bukan "dilewati diam-diam".
- **Nilai numerik yang salah bentuk** — `port` = `"22abc"`, `port` = `"0"`, `port` = `"70000"` harus ditolak sebagai error baris, bukan crashing 500.
- **Kolom `meta` JSON mentah yang rusak** — `"meta": "{bukan json"` harus jadi error baris yang jelas, bukan 500.
- **Owner yang vanished** — username yang ADA saat preview tapi dihapus sebelum commit. Commit harus gagal baris itu dengan pesan jelas, bukan membuat gateway yatim.
- **Secret di file export** — file export owner berisi secret plaintext. Ini file sensitif; jangan sampai ikut ter-*log* di backend.

---

### Task 1: `type_fields.py` — definisi field khas per tipe (sumber kebenaran)

**Files:**
- Create: `backend/app/modules/gateways/type_fields.py`
- Create: `backend/tests/test_gateway_type_fields.py`

**Interfaces:**
- Consumes: `GATEWAY_TYPES` dari `app.modules.gateways.models`.
- Produces:
  - `TYPE_META_FIELDS: dict[str, tuple[str, ...]]` — pemetaan tipe → nama field khas yang disimpan di `meta`.
  - `TYPE_CREDENTIAL_TYPES: dict[str, tuple[str, ...]]` — jenis kredensial yang valid per tipe.
  - `TYPE_DEFAULT_PORTS: dict[str, int]` — port default per tipe (ssh 22, rdp 3389).
  - `meta_keys_for(gateway_type: str) -> tuple[str, ...]` — accessor yang selalu mengembalikan tuple (tidak pernah None).

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_type_fields.py`:

```python
"""Definisi field khas per tipe gateway — sumber kebenaran import/export."""
from app.modules.gateways.models import GATEWAY_TYPES
from app.modules.gateways.type_fields import (
    TYPE_CREDENTIAL_TYPES,
    TYPE_DEFAULT_PORTS,
    TYPE_META_FIELDS,
    meta_keys_for,
)


def test_every_type_has_meta_field_definition():
    for t in GATEWAY_TYPES:
        assert t in TYPE_META_FIELDS


def test_every_type_has_credential_type_definition():
    for t in GATEWAY_TYPES:
        assert t in TYPE_CREDENTIAL_TYPES


def test_meta_fields_match_spec():
    assert TYPE_META_FIELDS["ssh"] == ("fingerprint",)
    assert TYPE_META_FIELDS["rdp"] == ("domain",)
    assert TYPE_META_FIELDS["db"] == ("engine", "database", "ssl_mode")
    assert TYPE_META_FIELDS["compute"] == ("editor", "path")
    assert TYPE_META_FIELDS["containers"] == ("registry", "namespace")
    assert TYPE_META_FIELDS["storage"] == ("bucket", "region", "access_key_id")
    assert TYPE_META_FIELDS["tunnel"] == ("target",)


def test_credential_types_match_spec():
    assert TYPE_CREDENTIAL_TYPES["ssh"] == ("password", "private_key")
    assert TYPE_CREDENTIAL_TYPES["rdp"] == ("password",)
    assert TYPE_CREDENTIAL_TYPES["db"] == ("password",)
    assert TYPE_CREDENTIAL_TYPES["compute"] == ("token",)
    assert TYPE_CREDENTIAL_TYPES["containers"] == ("token", "none")
    assert TYPE_CREDENTIAL_TYPES["storage"] == ("token", "none")
    assert TYPE_CREDENTIAL_TYPES["tunnel"] == ("token", "none")


def test_default_ports():
    assert TYPE_DEFAULT_PORTS["ssh"] == 22
    assert TYPE_DEFAULT_PORTS["rdp"] == 3389
    assert "db" not in TYPE_DEFAULT_PORTS


def test_meta_keys_for_unknown_type_returns_empty():
    assert meta_keys_for("tipe-ngawur") == ()


def test_meta_keys_for_known_type():
    assert meta_keys_for("db") == ("engine", "database", "ssl_mode")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_type_fields.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.modules.gateways.type_fields'`.

- [ ] **Step 3: Implement**

Buat `backend/app/modules/gateways/type_fields.py`:

```python
"""Definisi field khas per tipe gateway.

Satu-satunya sumber kebenaran untuk:
  - field apa saja yang disimpan di kolom `meta` (JSONB) untuk tiap tipe,
  - jenis kredensial mana yang valid untuk tiap tipe,
  - port default per tipe.

Dipakai backend oleh import/export. Frontend punya definisi kembar di
`frontend/src/pages/gateways/type-fields.ts` — kalau salah satu berubah,
yang lain harus ikut (lihat test frontend yang memverifikasi parity).
"""
from __future__ import annotations

# Field khas per tipe — disimpan di `meta`, bukan kolom terpisah.
TYPE_META_FIELDS: dict[str, tuple[str, ...]] = {
    "ssh": ("fingerprint",),
    "rdp": ("domain",),
    "db": ("engine", "database", "ssl_mode"),
    "compute": ("editor", "path"),
    "containers": ("registry", "namespace"),
    "storage": ("bucket", "region", "access_key_id"),
    "tunnel": ("target",),
}

# Jenis kredensial yang boleh dipakai per tipe.
TYPE_CREDENTIAL_TYPES: dict[str, tuple[str, ...]] = {
    "ssh": ("password", "private_key"),
    "rdp": ("password",),
    "db": ("password",),
    "compute": ("token",),
    "containers": ("token", "none"),
    "storage": ("token", "none"),
    "tunnel": ("token", "none"),
}

# Port default — hanya diisi di form, TIDAK ditulis ke DB kalau user
# mengosongkan kolom port.
TYPE_DEFAULT_PORTS: dict[str, int] = {
    "ssh": 22,
    "rdp": 3389,
}


def meta_keys_for(gateway_type: str) -> tuple[str, ...]:
    """Nama field khas untuk `gateway_type`. Tipe tak dikenal → tuple kosong."""
    return TYPE_META_FIELDS.get(gateway_type, ())
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_type_fields.py -v`
Expected: PASS — 7 passed.

- [ ] **Step 5: Commit**

```bash
git add backend/app/modules/gateways/type_fields.py backend/tests/test_gateway_type_fields.py
git commit -m "feat(gateway): definisi field khas per tipe sebagai sumber kebenaran"
```

---

### Task 2: `bulk.py` — parser JSON / CSV / XLSX multi-tab

**Files:**
- Create: `backend/app/modules/gateways/bulk.py`
- Create: `backend/tests/test_gateway_bulk_parse.py`

**Interfaces:**
- Consumes: `TYPE_META_FIELDS` dari Task 1.
- Produces:
  - `MAX_IMPORT_BYTES = 5 * 1024 * 1024`
  - `MAX_IMPORT_ROWS = 5000`
  - `class BulkParseError(Exception)` — untuk error tingkat file (bukan per baris).
  - `parse_bulk_file(filename: str, content: bytes) -> list[BulkSheet]` — mem-parse file jadi daftar sheet.
  - `class BulkSheet` (dataclass): `name: str`, `rows: list[dict[str, str]]` — `name` = nama sheet (atau `"data"` untuk JSON/CSV), `rows` = list dict header→nilai string.
  - `detect_format(filename: str, content: bytes) -> str` — mengembalikan `"json"`, `"csv"`, atau `"xlsx"`.
  - `infer_type_from_sheet_name(sheet_name: str) -> str | None` — mencocokkan nama sheet dengan kunci tipe (`ssh`) atau label (`SSH Gateway`) case-insensitive.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_bulk_parse.py`:

```python
"""Parser file import massal: JSON, CSV, dan XLSX multi-tab."""
import io
import json

import pytest
from openpyxl import Workbook

from app.modules.gateways.bulk import (
    BulkParseError,
    MAX_IMPORT_ROWS,
    detect_format,
    infer_type_from_sheet_name,
    parse_bulk_file,
)


def _xlsx(sheets: dict[str, list[list[str]]]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for name, rows in sheets.items():
        ws = wb.create_sheet(title=name)
        for row in rows:
            ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# --- deteksi format -------------------------------------------------------

def test_detect_json():
    assert detect_format("a.json", b"[]") == "json"


def test_detect_csv():
    assert detect_format("a.csv", b"name,host") == "csv"


def test_detect_xlsx():
    assert detect_format("a.xlsx", b"PK\x03\x04not-really") == "xlsx"


def test_detect_unknown_extension_raises():
    with pytest.raises(BulkParseError):
        detect_format("a.txt", b"whatever")


# --- JSON -----------------------------------------------------------------

def test_parse_json_array():
    rows = [{"name": "lab", "type": "ssh", "host": "10.0.0.1"}]
    sheets = parse_bulk_file("a.json", json.dumps(rows).encode())
    assert len(sheets) == 1
    assert sheets[0].rows[0]["name"] == "lab"


def test_parse_json_wrapped_object():
    payload = {"gateways": [{"name": "lab", "type": "ssh", "host": "10.0.0.1"}]}
    sheets = parse_bulk_file("a.json", json.dumps(payload).encode())
    assert sheets[0].rows[0]["name"] == "lab"


def test_parse_json_broken_raises():
    with pytest.raises(BulkParseError):
        parse_bulk_file("a.json", b"{not json")


def test_parse_json_object_without_gateways_raises():
    with pytest.raises(BulkParseError):
        parse_bulk_file("a.json", b'{"other": []}')


# --- CSV ------------------------------------------------------------------

def test_parse_csv_basic():
    content = b"name,type,host\nlab,ssh,10.0.0.1\ndb1,db,10.0.0.2\n"
    sheets = parse_bulk_file("a.csv", content)
    assert len(sheets[0].rows) == 2
    assert sheets[0].rows[1]["host"] == "10.0.0.2"


def test_parse_csv_strips_bom_from_header():
    content = "﻿name,type,host\nlab,ssh,10.0.0.1\n".encode("utf-8")
    sheets = parse_bulk_file("a.csv", content)
    assert "name" in sheets[0].rows[0]


def test_parse_csv_empty_raises():
    with pytest.raises(BulkParseError):
        parse_bulk_file("a.csv", b"")


# --- XLSX multi-tab -------------------------------------------------------

def test_parse_xlsx_multiple_sheets():
    content = _xlsx({
        "SSH": [["name", "host"], ["lab", "10.0.0.1"]],
        "DB": [["name", "host"], ["dbsrv", "10.0.0.2"]],
    })
    sheets = parse_bulk_file("a.xlsx", content)
    assert [s.name for s in sheets] == ["SSH", "DB"]
    assert sheets[0].rows[0]["name"] == "lab"
    assert sheets[1].rows[0]["name"] == "dbsrv"


def test_parse_xlsx_skips_empty_sheets():
    content = _xlsx({
        "SSH": [["name", "host"], ["lab", "10.0.0.1"]],
        "Kosong": [],
    })
    sheets = parse_bulk_file("a.xlsx", content)
    assert [s.name for s in sheets] == ["SSH"]


def test_infer_type_from_sheet_name():
    assert infer_type_from_sheet_name("SSH") == "ssh"
    assert infer_type_from_sheet_name("ssh") == "ssh"
    assert infer_type_from_sheet_name("SSH Gateway") == "ssh"
    assert infer_type_from_sheet_name("Remote DB (SQL)") == "db"
    assert infer_type_from_sheet_name("Sheet1") is None


# --- batas ----------------------------------------------------------------

def test_too_many_rows_raises():
    header = "name,host\n"
    body = "".join(f"lab{i},10.0.0.1\n" for i in range(MAX_IMPORT_ROWS + 1))
    with pytest.raises(BulkParseError):
        parse_bulk_file("a.csv", (header + body).encode())
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_parse.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.modules.gateways.bulk'`.

- [ ] **Step 3: Implement**

Buat `backend/app/modules/gateways/bulk.py`:

```python
"""Parsing file import/export gateway massal.

Format yang didukung:
  - JSON  : array of objects, atau object dengan key "gateways".
  - CSV   : header row, delimiter `,`.
  - XLSX  : multi-tab; tiap sheet = sekumpulan baris. Nama sheet dipakai
            sebagai petunjuk tipe gateway (lihat `infer_type_from_sheet_name`).

Semua fungsi di modul ini TIDAK menyentuh database — murni parsing.
Validasi per-baris dan penentuan pemilik ada di lapisan service.
"""
from __future__ import annotations

import csv
import io
import json
from dataclasses import dataclass, field

from app.modules.gateways.models import GATEWAY_TYPES

# Batas keras supaya satu import tidak membanjiri database.
MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 5000

# Label tipe → kunci tipe, untuk pencocokan nama sheet.
_TYPE_LABELS: dict[str, str] = {
    "ssh": "ssh",
    "rdp / vnc desktop": "rdp",
    "remote db (sql)": "db",
    "jupyter & web ide": "compute",
    "container & logs": "containers",
    "object storage": "storage",
    "webhook tunnel": "tunnel",
}


class BulkParseError(Exception):
    """Error tingkat file (bukan per-baris). Seluruh file tidak bisa diproses."""


@dataclass
class BulkSheet:
    """Satu sheet/tab: daftar baris dengan header → nilai string."""

    name: str
    rows: list[dict[str, str]] = field(default_factory=list)


def detect_format(filename: str, content: bytes) -> str:
    """Tentukan format dari ekstensi file, dengan fallback sniffing isi."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext in ("json", "csv", "xlsx"):
        return ext
    # Tanpa ekstensi yang dikenal: sniff isi. XLSX selalu zip (PK\x03\x04).
    if content[:4] == b"PK\x03\x04":
        return "xlsx"
    stripped = content.lstrip()
    if stripped[:1] in (b"{", b"["):
        return "json"
    raise BulkParseError(
        f"Format file tidak didukung: {filename}. Gunakan .json, .csv, atau .xlsx."
    )


def infer_type_from_sheet_name(sheet_name: str) -> str | None:
    """Kunci tipe gateway dari nama sheet, atau None kalau tidak dikenali."""
    key = sheet_name.strip().lower()
    if key in GATEWAY_TYPES:
        return key
    return _TYPE_LABELS.get(key)


def _parse_json(content: bytes) -> list[BulkSheet]:
    try:
        payload = json.loads(content.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise BulkParseError(f"JSON tidak bisa dibaca: {exc}") from exc

    if isinstance(payload, dict):
        payload = payload.get("gateways")
    if not isinstance(payload, list):
        raise BulkParseError(
            "JSON harus berupa array of objects, atau object dengan key \"gateways\"."
        )

    rows: list[dict[str, str]] = []
    for item in payload:
        if not isinstance(item, dict):
            raise BulkParseError("Setiap item JSON harus berupa object.")
        rows.append({str(k): ("" if v is None else str(v)) for k, v in item.items()})
    return [BulkSheet(name="data", rows=rows)]


def _parse_csv(content: bytes) -> list[BulkSheet]:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise BulkParseError(f"CSV tidak bisa dibaca: {exc}") from exc
    if not text.strip():
        raise BulkParseError("File CSV kosong.")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise BulkParseError("File CSV tidak punya header row.")

    rows: list[dict[str, str]] = []
    for raw in reader:
        rows.append(
            {
                (k or "").strip(): ("" if v is None else str(v).strip())
                for k, v in raw.items()
            }
        )
    return [BulkSheet(name="data", rows=rows)]


def _parse_xlsx(content: bytes) -> list[BulkSheet]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - dependency wajib
        raise BulkParseError("openpyxl tidak terpasang di server.") from exc

    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise BulkParseError(f"File Excel tidak bisa dibaca: {exc}") from exc

    sheets: list[BulkSheet] = []
    try:
        for ws in wb.worksheets:
            rows_iter = ws.iter_rows(values_only=True)
            try:
                header = next(rows_iter)
            except StopIteration:
                continue
            names = [("" if h is None else str(h).strip()) for h in header]
            if not any(names):
                continue
            sheet = BulkSheet(name=ws.title)
            for values in rows_iter:
                if values is None or all(v is None or str(v).strip() == "" for v in values):
                    continue
                record: dict[str, str] = {}
                for idx, column in enumerate(names):
                    if not column:
                        continue
                    value = values[idx] if idx < len(values) else None
                    record[column] = "" if value is None else str(value).strip()
                sheet.rows.append(record)
            if sheet.rows:
                sheets.append(sheet)
    finally:
        wb.close()
    return sheets


def parse_bulk_file(filename: str, content: bytes) -> list[BulkSheet]:
    """Parse file import jadi daftar sheet berisi baris mentah.

    Melempar `BulkParseError` kalau file tidak bisa diproses sama sekali.
    Error per-baris (mis. `port` bukan angka) TIDAK divalidasi di sini —
    itu urusan lapisan service.
    """
    if len(content) > MAX_IMPORT_BYTES:
        raise BulkParseError(
            f"Ukuran file melebihi batas {MAX_IMPORT_BYTES // (1024 * 1024)} MB."
        )

    fmt = detect_format(filename, content)
    if fmt == "json":
        sheets = _parse_json(content)
    elif fmt == "csv":
        sheets = _parse_csv(content)
    else:
        sheets = _parse_xlsx(content)

    total_rows = sum(len(s.rows) for s in sheets)
    if total_rows > MAX_IMPORT_ROWS:
        raise BulkParseError(
            f"Jumlah baris ({total_rows}) melebihi batas {MAX_IMPORT_ROWS}."
        )
    return sheets
```

Catatan: di `_parse_xlsx`, baris dengan `None` untuk `values` per kolom harus di-normalisasi jadi string kosong — JANGAN biarkan `None` masuk ke dict, karena `str(None)` jadi `"None"` dan itu akan lolos ke kolom `name`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_parse.py -v`
Expected: PASS — 20 passed.

- [ ] **Step 5: Commit**

```bash
git add backend/app/modules/gateways/bulk.py backend/tests/test_gateway_bulk_parse.py
git commit -m "feat(gateway): parser file import JSON, CSV, dan XLSX multi-tab"
```

---

### Task 3: `bulk.py` — serialiser export (JSON / CSV / XLSX multi-tab)

**Files:**
- Modify: `backend/app/modules/gateways/bulk.py`
- Modify: `backend/tests/test_gateway_bulk_parse.py`

**Interfaces:**
- Consumes: Task 2 (`BulkSheet`).
- Produces:
  - `EXPORT_FORMATS = ("json", "csv", "xlsx")`
  - `serialize_export(rows: list[dict[str, Any]], fmt: str, *, group_by_type: bool = False) -> tuple[bytes, str]` — mengembalikan `(content, content_type)`.
  - `EXPORT_COLUMN_ORDER: tuple[str, ...]` — urutan kolom baku untuk CSV/XLSX.

- [ ] **Step 1: Write the failing test**

Tambahkan ke `backend/tests/test_gateway_bulk_parse.py`:

```python
# --- export ---------------------------------------------------------------

from app.modules.gateways.bulk import serialize_export


def test_export_json():
    rows = [{"name": "lab", "gateway_type": "ssh", "host": "10.0.0.1"}]
    content, ctype = serialize_export(rows, "json")
    assert ctype == "application/json"
    assert json.loads(content.decode())[0]["name"] == "lab"


def test_export_csv_has_header():
    rows = [{"name": "lab", "gateway_type": "ssh", "host": "10.0.0.1"}]
    content, ctype = serialize_export(rows, "csv")
    assert ctype == "text/csv"
    assert content.decode().splitlines()[0].startswith("name,")
    assert "10.0.0.1" in content.decode()


def test_export_csv_union_of_columns():
    """Dua baris dengan kolom berbeda → header memuat semua kolom."""
    rows = [
        {"name": "a", "host": "1.1.1.1", "engine": "postgres"},
        {"name": "b", "host": "2.2.2.2", "bucket": "b1"},
    ]
    content, _ = serialize_export(rows, "csv")
    header = content.decode().splitlines()[0]
    assert "engine" in header and "bucket" in header


def test_export_xlsx_multi_tab_one_sheet_per_type():
    rows = [
        {"name": "lab", "gateway_type": "ssh", "host": "1.1.1.1"},
        {"name": "db", "gateway_type": "db", "host": "2.2.2.2"},
    ]
    content, ctype = serialize_export(rows, "xlsx", group_by_type=True)
    assert ctype == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(content))
    assert set(wb.sheetnames) == {"ssh", "db"}
    wb.close()


def test_export_unknown_format_raises():
    from app.modules.gateways.bulk import BulkParseError

    with pytest.raises(BulkParseError):
        serialize_export([], "pdf")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_parse.py -v`
Expected: FAIL — `ImportError: cannot import name 'serialize_export'`.

- [ ] **Step 3: Implement**

Tambahkan ke `backend/app/modules/gateways/bulk.py` (di bawah `parse_bulk_file`):

```python
# Urutan kolom baku untuk CSV/XLSX. Kolom `meta` dan `secret` di luar
# daftar ini — keduanya ditangani terpisah (meta = JSON, secret hanya
# untuk export owner).
EXPORT_COLUMN_ORDER: tuple[str, ...] = (
    "name",
    "gateway_type",
    "subtype",
    "description",
    "host",
    "port",
    "login_username",
    "credential_type",
    "connection_uri",
    "status",
    "is_active",
    "owner",
)

EXPORT_FORMATS = ("json", "csv", "xlsx")


def _export_columns(rows: list[dict[str, Any]]) -> list[str]:
    """Kolom hasil export: urutan baku dulu, lalu kolom tambahan apa adanya."""
    seen: list[str] = [c for c in EXPORT_COLUMN_ORDER]
    for row in rows:
        for key in row:
            if key not in seen:
                seen.append(key)
    return seen


def serialize_export(
    rows: list[dict[str, Any]],
    fmt: str,
    *,
    group_by_type: bool = False,
) -> tuple[bytes, str]:
    """Serialisasi baris gateway ke file export.

    `group_by_type=True` (dipakai XLSX) → satu sheet per tipe gateway.
    """
    if fmt not in EXPORT_FORMATS:
        raise BulkParseError(f"Format export tidak didukung: {fmt}")

    if fmt == "json":
        content = json.dumps(rows, ensure_ascii=False, indent=2).encode("utf-8")
        return content, "application/json"

    if fmt == "csv":
        columns = _export_columns(rows)
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({c: row.get(c, "") for c in columns})
        return buf.getvalue().encode("utf-8-sig"), "text/csv; charset=utf-8"

    # XLSX
    from openpyxl import Workbook

    wb = Workbook()
    wb.remove(wb.active)

    def _fill(ws, sheet_rows: list[dict[str, Any]]) -> None:
        columns = _export_columns(sheet_rows)
        ws.append(list(columns))
        for row in sheet_rows:
            ws.append([row.get(c, "") for c in columns])

    if group_by_type:
        buckets: dict[str, list[dict[str, Any]]] = {}
        for row in rows:
            key = str(row.get("gateway_type") or "lainnya")
            buckets.setdefault(key, []).append(row)
        for key, bucket in buckets.items():
            _fill(wb.create_sheet(title=key[:31]), bucket)
    else:
        _fill(wb.create_sheet(title="gateways"), rows)

    if not wb.sheetnames:
        wb.create_sheet(title="gateways")

    buf = io.BytesIO()
    wb.save(buf)
    return (
        buf.getvalue(),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
```

Catatan: CSV ditulis dengan encoding `utf-8-sig` supaya Excel di Windows tidak salah baca karakter non-ASCII.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_parse.py -v`
Expected: PASS — 25 passed.

- [ ] **Step 5: Commit**

```bash
git add backend/app/modules/gateways/bulk.py backend/tests/test_gateway_bulk_parse.py
git commit -m "feat(gateway): serialiser export JSON, CSV, dan XLSX multi-tab"
```

---

### Task 4: Normalisasi baris + validasi per-baris (layer service)

**Files:**
- Modify: `backend/app/modules/gateways/bulk.py`
- Create: `backend/tests/test_gateway_bulk_normalize.py`

**Interfaces:**
- Consumes: Task 1 (`TYPE_META_FIELDS`, `TYPE_CREDENTIAL_TYPES`), Task 2 (`BulkSheet`, `infer_type_from_sheet_name`).
- Produces:
  - `class BulkRowError(Exception)` — tidak dipakai; error per-baris dikembalikan sebagai list.
  - `def normalize_rows(sheets: list[BulkSheet]) -> list[NormalizedRow]` — pure, tanpa DB.
  - `class NormalizedRow` (dataclass): `sheet: str`, `row_number: int`, `values: dict[str, Any]`, `errors: list[str]`, `warnings: list[str]`, `owner_username: str | None`, `gateway_type: str | None`.
  - `COLUMN_ALIASES: dict[str, str]` — pemetaan nama kolom alternatif ke nama kanonik.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_bulk_normalize.py`:

```python
"""Normalisasi + validasi baris import (murni, tanpa DB)."""
from app.modules.gateways.bulk import BulkSheet, normalize_rows


def _rows(*dicts):
    return [BulkSheet(name="data", rows=list(dicts))]


def test_valid_row_has_no_errors():
    out = normalize_rows(_rows({"name": "lab", "type": "ssh", "host": "10.0.0.1"}))
    assert out[0].errors == []
    assert out[0].values["name"] == "lab"
    assert out[0].gateway_type == "ssh"


def test_missing_name_is_error():
    out = normalize_rows(_rows({"type": "ssh", "host": "10.0.0.1"}))
    assert any("name" in e.lower() for e in out[0].errors)


def test_missing_host_is_error():
    out = normalize_rows(_rows({"name": "lab", "type": "ssh"}))
    assert any("host" in e.lower() for e in out[0].errors)


def test_unknown_type_is_error():
    out = normalize_rows(_rows({"name": "lab", "type": "nope", "host": "h"}))
    assert any("tipe" in e.lower() for e in out[0].errors)


def test_type_from_sheet_name_when_no_type_column():
    out = normalize_rows([BulkSheet(name="SSH", rows=[{"name": "lab", "host": "h"}])])
    assert out[0].gateway_type == "ssh"
    assert out[0].errors == []


def test_row_type_column_overrides_sheet_name():
    out = normalize_rows([
        BulkSheet(name="SSH", rows=[{"name": "lab", "type": "db", "host": "h"}])
    ])
    assert out[0].gateway_type == "db"


def test_unknown_sheet_name_without_type_column_is_error():
    out = normalize_rows([BulkSheet(name="Sheet1", rows=[{"name": "lab", "host": "h"}])])
    assert out[0].errors


def test_port_non_numeric_is_error():
    out = normalize_rows(_rows({"name": "l", "type": "ssh", "host": "h", "port": "22abc"}))
    assert any("port" in e.lower() for e in out[0].errors)


def test_port_out_of_range_is_error():
    out = normalize_rows(_rows({"name": "l", "type": "ssh", "host": "h", "port": "70000"}))
    assert any("port" in e.lower() for e in out[0].errors)


def test_port_empty_is_none():
    out = normalize_rows(_rows({"name": "l", "type": "ssh", "host": "h", "port": ""}))
    assert out[0].values["port"] is None
    assert out[0].errors == []


def test_port_valid_is_int():
    out = normalize_rows(_rows({"name": "l", "type": "ssh", "host": "h", "port": "22"}))
    assert out[0].values["port"] == 22


def test_credential_type_must_match_type():
    out = normalize_rows(_rows({
        "name": "l", "type": "tunnel", "host": "h", "credential_type": "private_key",
    }))
    assert any("kredensial" in e.lower() for e in out[0].errors)


def test_credential_type_valid_for_type():
    out = normalize_rows(_rows({
        "name": "l", "type": "tunnel", "host": "h", "credential_type": "token",
    }))
    assert out[0].errors == []


def test_type_specific_column_goes_to_meta():
    out = normalize_rows(_rows({
        "name": "l", "type": "db", "host": "h", "engine": "postgres", "database": "app",
    }))
    assert out[0].values["meta"] == {"engine": "postgres", "database": "app"}


def test_meta_column_raw_json():
    out = normalize_rows(_rows({
        "name": "l", "type": "db", "host": "h", "meta": '{"engine": "mysql"}',
    }))
    assert out[0].values["meta"]["engine"] == "mysql"


def test_meta_column_broken_json_is_error():
    out = normalize_rows(_rows({
        "name": "l", "type": "db", "host": "h", "meta": "{bukan json",
    }))
    assert any("meta" in e.lower() for e in out[0].errors)


def test_owner_column_captured():
    out = normalize_rows(_rows({
        "name": "l", "type": "ssh", "host": "h", "owner": "aziz",
    }))
    assert out[0].owner_username == "aziz"


def test_owner_alias_username():
    out = normalize_rows(_rows({
        "name": "l", "type": "ssh", "host": "h", "username": "aziz",
    }))
    assert out[0].owner_username == "aziz"


def test_owner_empty_is_none():
    out = normalize_rows(_rows({"name": "l", "type": "ssh", "host": "h", "owner": ""}))
    assert out[0].owner_username is None


def test_row_numbers_are_one_based_and_track_sheet():
    out = normalize_rows([
        BulkSheet(name="SSH", rows=[
            {"name": "a", "type": "ssh", "host": "h"},
            {"name": "b", "type": "ssh", "host": "h"},
        ]),
    ])
    assert [r.row_number for r in out] == [2, 3]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_normalize.py -v`
Expected: FAIL — `ImportError: cannot import name 'normalize_rows'`.

- [ ] **Step 3: Implement**

Tambahkan ke `backend/app/modules/gateways/bulk.py`:

```python
# Nama kolom alternatif yang diterima di file import → nama kanonik.
COLUMN_ALIASES: dict[str, str] = {
    "tipe": "type",
    "gateway_type": "type",
    "owner_username": "owner",
    "username": "owner",
    "pemilik": "owner",
    "user": "login_username",
    "login_user": "login_username",
    "login": "login_username",
    "keterangan": "description",
    "nama": "name",
    "server": "host",
    "ip": "host",
}


@dataclass
class NormalizedRow:
    """Satu baris import yang sudah dinormalisasi + hasil validasinya."""

    sheet: str
    row_number: int
    values: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    owner_username: str | None = None
    gateway_type: str | None = None


def _canon_header(row: dict[str, str]) -> dict[str, str]:
    """Normalisasi nama header: lowercase, trim, alias diterjemahkan."""
    out: dict[str, str] = {}
    for key, value in row.items():
        norm = (key or "").strip().lower().replace(" ", "_")
        out[COLUMN_ALIASES.get(norm, norm)] = value
    return out


def normalize_rows(sheets: list[BulkSheet]) -> list[NormalizedRow]:
    """Normalisasi + validasi baris import.

    Murni: tidak menyentuh database. Resolusi username → user terjadi di
    lapisan service (butuh query ke tabel `users`).
    """
    results: list[NormalizedRow] = []

    for sheet in sheets:
        sheet_type = infer_type_from_sheet_name(sheet.name)
        for offset, raw in enumerate(sheet.rows):
            # +1 untuk header row; +1 lagi karena index enumerate mulai 0.
            row_number = offset + 2
            row = NormalizedRow(sheet=sheet.name, row_number=row_number)
            canon = _canon_header(raw)

            row_type = (canon.get("type") or "").strip().lower()
            if row_type:
                row.gateway_type = row_type
            elif sheet_type:
                row.gateway_type = sheet_type
            else:
                row.errors.append(
                    "Tipe gateway tidak ditentukan: isi kolom 'type' atau "
                    "gunakan nama sheet yang dikenal."
                )

            if row.gateway_type and row.gateway_type not in GATEWAY_TYPES:
                row.errors.append(
                    f"Tipe '{row.gateway_type}' tidak dikenal. "
                    f"Pilihan: {', '.join(GATEWAY_TYPES)}."
                )
                row.gateway_type = None

            name = (canon.get("name") or "").strip()
            if not name:
                row.errors.append("Kolom 'name' wajib diisi.")
            host = (canon.get("host") or "").strip()
            if not host:
                row.errors.append("Kolom 'host' wajib diisi.")

            port: int | None = None
            raw_port = (canon.get("port") or "").strip()
            if raw_port:
                try:
                    port = int(raw_port)
                except ValueError:
                    row.errors.append(f"Port '{raw_port}' bukan angka.")
                else:
                    if port < 1 or port > 65535:
                        row.errors.append(f"Port {port} di luar rentang 1-65535.")
                        port = None

            credential_type = (canon.get("credential_type") or "").strip().lower() or None
            if credential_type and row.gateway_type:
                allowed = TYPE_CREDENTIAL_TYPES.get(row.gateway_type, ())
                if credential_type not in allowed:
                    row.errors.append(
                        f"Jenis kredensial '{credential_type}' tidak valid untuk "
                        f"tipe {row.gateway_type}. Pilihan: {', '.join(allowed)}."
                    )

            meta: dict[str, Any] = {}
            raw_meta = (canon.get("meta") or "").strip()
            if raw_meta:
                try:
                    parsed_meta = json.loads(raw_meta)
                except json.JSONDecodeError as exc:
                    row.errors.append(f"Kolom 'meta' bukan JSON yang valid: {exc}")
                else:
                    if not isinstance(parsed_meta, dict):
                        row.errors.append("Kolom 'meta' harus berisi object JSON.")
                    else:
                        meta.update(parsed_meta)

            if row.gateway_type:
                for key in TYPE_META_FIELDS.get(row.gateway_type, ()):
                    value = (canon.get(key) or "").strip()
                    if value:
                        meta[key] = value

            owner = (canon.get("owner") or "").strip()
            row.owner_username = owner or None

            row.values = {
                "name": name,
                "gateway_type": row.gateway_type,
                "subtype": (canon.get("subtype") or "").strip() or None,
                "description": (canon.get("description") or "").strip() or None,
                "host": host,
                "port": port,
                "login_username": (canon.get("login_username") or "").strip() or None,
                "credential_type": credential_type,
                "credential_secret": (canon.get("credential_secret") or "").strip() or None,
                "connection_uri": (canon.get("connection_uri") or "").strip() or None,
                "meta": meta or None,
                "status": (canon.get("status") or "").strip() or "active",
                "is_active": (canon.get("is_active") or "").strip().lower() != "false",
            }
            results.append(row)

    return results
```

JANGAN lupa import `Any` dari `typing` di header `bulk.py`, dan import `TYPE_CREDENTIAL_TYPES`, `TYPE_META_FIELDS` dari `.type_fields`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_normalize.py -v`
Expected: PASS — 22 passed.

- [ ] **Step 5: Run the whole suite**

Run: `cd backend && ./venv/bin/python -m pytest tests/ -q`
Expected: PASS — 207 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/bulk.py backend/tests/test_gateway_bulk_normalize.py
git commit -m "feat(gateway): normalisasi dan validasi per-baris untuk import"
```

---

### Task 5: Service — `bulk_import` dengan resolusi pemilik, dan `actor_id` di `create`

**Files:**
- Modify: `backend/app/modules/gateways/service.py`
- Modify: `backend/app/modules/gateways/models.py`
- Create: `backend/tests/test_gateway_bulk_service.py`

**Interfaces:**
- Consumes: Task 4 (`normalize_rows`, `NormalizedRow`).
- Produces:
  - `AUDIT_IMPORT = "import"` di `app.modules.gateways.models` — dipakai untuk mencatat event import (bukan per gateway).
  - `AUDIT_EXPORT = "export"` di `app.modules.gateways.models` — dipakai untuk mencatat event export.
  - `GatewayService.create(owner, payload, *, actor_id: UUID | None = None)` — `actor_id` dipakai untuk audit; default `owner.id` (perilaku lama).
  - `async def resolve_owners(usernames: Iterable[str]) -> dict[str, UUID]` — map username → user_id, hanya untuk username yang benar-benar ada.
  - `async def log_event(actor_id: UUID, action: str, detail: str | None = None) -> None` — catat audit event tanpa gateway (untuk import/export).

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_bulk_service.py`. Karena `bulk_create` menyentuh DB, test ini fokus pada bagian yang bisa diuji tanpa DB — helper resolusi dan pemetaan baris ke payload:

```python
"""Pembuatan gateway massal: pemetaan baris → payload create."""
import pytest

from app.modules.gateways import bulk as bulk_mod


def _row(**overrides):
    values = {
        "name": "lab",
        "gateway_type": "ssh",
        "subtype": None,
        "description": None,
        "host": "10.0.0.1",
        "port": 22,
        "login_username": None,
        "credential_type": "password",
        "credential_secret": None,
        "connection_uri": None,
        "meta": None,
        "status": "active",
        "is_active": True,
    }
    values.update(overrides)
    return values


def test_row_to_payload_keeps_all_fields():
    payload = bulk_mod.row_to_payload(_row(name="lab", port=2222))
    assert payload["name"] == "lab"
    assert payload["port"] == 2222
    assert payload["gateway_type"] == "ssh"


def test_row_to_payload_omits_empty_optionals():
    payload = bulk_mod.row_to_payload(_row(subtype=None, description=None, meta=None))
    assert payload["subtype"] is None
    assert payload["meta"] is None


def test_row_to_payload_drops_owner_and_status_columns():
    """owner & status ditangani terpisah — jangan bocor ke payload create."""
    payload = bulk_mod.row_to_payload(_row())
    assert "owner" not in payload
    assert "owner_username" not in payload


def test_owner_fallback_marks_admin_as_owner():
    """Username tak dikenal → fallback ke admin + warning (bukan error)."""
    known = {"aziz": "uuid-aziz"}
    owner_id, warning = bulk_mod.resolve_owner_column("budi", known)
    assert owner_id is None
    assert warning is not None
    assert "budi" in warning


def test_owner_known_username_returns_id():
    known = {"aziz": "uuid-aziz"}
    owner_id, warning = bulk_mod.resolve_owner_column("aziz", known)
    assert owner_id == "uuid-aziz"
    assert warning is None


def test_owner_empty_returns_none_without_warning():
    owner_id, warning = bulk_mod.resolve_owner_column("", {})
    assert owner_id is None
    assert warning is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_service.py -v`
Expected: FAIL — `ImportError: cannot import name 'row_to_payload'`.

- [ ] **Step 3: Implement**

a) Di `backend/app/modules/gateways/bulk.py`, tambahkan:

```python
def row_to_payload(values: dict[str, Any]) -> dict[str, Any]:
    """Baris yang sudah tervalidasi → payload create gateway.

    `owner`/`owner_username` TIDAK ikut — kepemilikan ditangani terpisah.
    """
    return {
        "name": values["name"],
        "gateway_type": values["gateway_type"],
        "subtype": values.get("subtype"),
        "description": values.get("description"),
        "host": values["host"],
        "port": values.get("port"),
        "login_username": values.get("login_username"),
        "credential_type": values.get("credential_type"),
        "credential_secret": values.get("credential_secret"),
        "connection_uri": values.get("connection_uri"),
        "meta": values.get("meta"),
    }


def resolve_owner_column(
    username: str | None,
    known: dict[str, str],
) -> tuple[str | None, str | None]:
    """Resolusi kolom `owner` → user_id.

    Mengembalikan `(user_id, warning)`. Username yang tidak dikenal →
    `user_id` None + warning (fallback ke admin). Username kosong →
    keduanya None (artinya "milik admin yang meng-import").
    """
    if not username:
        return None, None
    user_id = known.get(username)
    if user_id is None:
        return None, (
            f"Username '{username}' tidak dikenal — gateway diimpor sebagai "
            f"milik admin."
        )
    return user_id, None
```

b) Di `backend/app/modules/gateways/models.py`, tambahkan setelah `AUDIT_RESET_BY_ADMIN`:

```python
AUDIT_IMPORT = "import"
AUDIT_EXPORT = "export"
```

c) Di `backend/app/modules/gateways/service.py`:

1. Ubah signature `create` agar menerima `actor_id`:

```python
    async def create(
        self, owner: User, payload, *, actor_id: UUID | None = None
    ) -> tuple[Gateway, str | None]:
```

Di dalam method, ganti baris audit:

```python
        await self.audit(
            gateway, actor_id or owner.id, AUDIT_CREATE, f"type={payload.gateway_type}"
        )
```

2. Tambahkan method untuk resolusi username:

```python
    async def resolve_owners(
        self, usernames: Iterable[str]
    ) -> dict[str, UUID]:
        """Username → user_id untuk username yang benar-benar ada."""
        unique = {u.strip() for u in usernames if u and u.strip()}
        if not unique:
            return {}
        res = await self.db.execute(select(User).where(User.username.in_(unique)))
        return {user.username: user.id for user in res.scalars().all()}
```

Tambahkan import `Iterable` dari `collections.abc` di header file.

3. Tambahkan method audit event tanpa gateway (untuk import/export):

```python
    async def log_event(
        self, actor_id: UUID, action: str, detail: str | None = None
    ) -> None:
        """Catat audit event yang tidak menempel ke gateway tertentu."""
        self.db.add(
            GatewayAuditLog(
                gateway_id=None,
                actor_id=actor_id,
                action=action,
                detail=detail,
            )
        )
        await self.db.commit()
```

`GatewayAuditLog.gateway_id` sudah `SET NULL` di DB, jadi `None` aman.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_service.py -v`
Expected: PASS — 6 passed.

- [ ] **Step 5: Run the whole suite**

Run: `cd backend && ./venv/bin/python -m pytest tests/ -q`
Expected: PASS — 213 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/bulk.py backend/app/modules/gateways/service.py backend/app/modules/gateways/models.py backend/tests/test_gateway_bulk_service.py
git commit -m "feat(gateway): resolusi pemilik baris import dan audit aktor admin"
```

---

### Task 6: Endpoint admin — `import/preview`, `import/commit`, `export`

**Files:**
- Modify: `backend/app/modules/gateways/admin_router.py`
- Modify: `backend/app/modules/gateways/schemas.py`
- Create: `backend/tests/test_gateway_bulk_schemas.py`

**Interfaces:**
- Consumes: Task 2-5.
- Produces:
  - `class BulkRowOut(BaseModel)` — `row_number: int`, `sheet: str`, `values: dict`, `errors: list[str]`, `warnings: list[str]`, `owner_resolved: str | None`, `owner_username: str | None`.
  - `class BulkPreviewOut(BaseModel)` — `rows: list[BulkRowOut]`, `total: int`, `valid: int`, `invalid: int`, `warnings: list[str]`.
  - `class BulkCommitIn(BaseModel)` — `rows: list[dict]`.
  - `class BulkCommitOut(BaseModel)` — `created: list[dict]`, `failed: list[dict]`, `summary: dict`.
  - `POST /api/admin/gateways/import/preview` (multipart, field `file`).
  - `POST /api/admin/gateways/import/commit` (JSON body `BulkCommitIn`).
  - `GET /api/admin/gateways/export?format=json|csv|xlsx&type=&owner=` → file download, metadata tanpa secret.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_bulk_schemas.py`:

```python
"""Skema output import/export massal."""
import pydantic
import pytest

from app.modules.gateways.schemas import (
    BulkCommitIn,
    BulkCommitOut,
    BulkPreviewOut,
    BulkRowOut,
)


def test_row_out_defaults():
    r = BulkRowOut(row_number=2, sheet="SSH", values={"name": "lab"})
    assert r.errors == []
    assert r.warnings == []
    assert r.owner_resolved is None


def test_preview_out_counts():
    p = BulkPreviewOut(
        rows=[
            BulkRowOut(row_number=2, sheet="SSH", values={}, errors=[]),
            BulkRowOut(row_number=3, sheet="SSH", values={}, errors=["host wajib"]),
        ],
        total=2,
        valid=1,
        invalid=1,
    )
    assert p.total == 2


def test_commit_in_requires_rows():
    with pytest.raises(pydantic.ValidationError):
        BulkCommitIn()


def test_commit_out_shape():
    c = BulkCommitOut(created=[{"name": "lab"}], failed=[], summary={"created": 1})
    assert c.summary["created"] == 1
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_schemas.py -v`
Expected: FAIL — `ImportError: cannot import name 'BulkPreviewOut'`.

- [ ] **Step 3: Implement**

a) Di `backend/app/modules/gateways/schemas.py`, tambahkan:

```python
class BulkRowOut(BaseModel):
    """Satu baris hasil preview import."""

    row_number: int
    sheet: str
    values: dict[str, Any] = Field(default_factory=dict)
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    owner_username: str | None = None
    owner_resolved: str | None = None


class BulkPreviewOut(BaseModel):
    """Hasil preview import. Tidak ada yang ditulis ke database."""

    rows: list[BulkRowOut] = Field(default_factory=list)
    total: int = 0
    valid: int = 0
    invalid: int = 0
    warnings: list[str] = Field(default_factory=list)


class BulkCommitIn(BaseModel):
    """Baris yang sudah lolos preview, dikirim ulang untuk commit."""

    rows: list[dict[str, Any]] = Field(default_factory=list)


class BulkCommitOut(BaseModel):
    created: list[dict[str, Any]] = Field(default_factory=list)
    failed: list[dict[str, Any]] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)
```

Pastikan `Any` sudah di-import di header `schemas.py`.

b) Di `backend/app/modules/gateways/admin_router.py`, tambahkan import yang dibutuhkan:

```python
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
```

dan dari modul lain:

```python
from app.modules.gateways.bulk import (
    BulkParseError,
    normalize_rows,
    parse_bulk_file,
    resolve_owner_column,
    row_to_payload,
    serialize_export,
)
from app.modules.gateways.schemas import (
    BulkCommitIn,
    BulkCommitOut,
    BulkPreviewOut,
    BulkRowOut,
    ...
)
```

c) Tambahkan endpoint preview:

Letakkan endpoint `/import/preview` dan `/import/commit` SEBELUM
`@router.get("/{gateway_id}")` — segment kedua literal ("preview"/"commit")
tidak akan tertabrak route `/{gateway_id}/...`, tapi menaruhnya di atas
membuat urutan routing jelas dan aman dari perubahan decorator di masa depan.

```python
@router.post("/import/preview", response_model=BulkPreviewOut)
async def import_preview(
    file: UploadFile = File(...),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Preview import gateway massal. TIDAK menulis apa pun ke database.

    Admin melihat daftar baris + error per baris sebelum memutuskan
    menjalankan commit.
    """
    content = await file.read()
    try:
        sheets = parse_bulk_file(file.filename or "import", content)
    except BulkParseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    normalized = normalize_rows(sheets)
    service = GatewayService(db)
    known = await service.resolve_owners(
        r.owner_username for r in normalized if r.owner_username
    )

    out_rows: list[BulkRowOut] = []
    global_warnings: list[str] = []
    valid = 0
    for row in normalized:
        owner_resolved: str | None = None
        if row.owner_username:
            owner_id, warning = resolve_owner_column(row.owner_username, known)
            if warning:
                row.warnings.append(warning)
                global_warnings.append(
                    f"Sheet {row.sheet} baris {row.row_number}: {warning}"
                )
            owner_resolved = owner_id
        if not row.errors:
            valid += 1
        out_rows.append(
            BulkRowOut(
                row_number=row.row_number,
                sheet=row.sheet,
                values=row.values,
                errors=row.errors,
                warnings=row.warnings,
                owner_username=row.owner_username,
                owner_resolved=owner_resolved,
            )
        )

    return BulkPreviewOut(
        rows=out_rows,
        total=len(normalized),
        valid=valid,
        invalid=len(normalized) - valid,
        warnings=global_warnings,
    )
```

d) Tambahkan endpoint commit:

```python
@router.post("/import/commit", response_model=BulkCommitOut)
async def import_commit(
    payload: BulkCommitIn,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Commit import gateway massal.

    Setiap baris divalidasi ULANG di server (FE tidak boleh dipercaya).
    Baris dengan error dilewati dan dilaporkan di `failed`.
    """
    service = GatewayService(db)
    known_users = await _load_users_by_username(db, payload.rows)
    created: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []

    for index, raw in enumerate(payload.rows):
        sheet = str(raw.get("sheet") or "data")
        row_number = int(raw.get("row_number") or (index + 2))
        values = raw.get("values") or {}
        errors = list(raw.get("errors") or [])

        if errors:
            failed.append(
                {
                    "row_number": row_number,
                    "sheet": sheet,
                    "errors": errors,
                }
            )
            continue

        owner_username = (raw.get("owner_username") or "").strip() or None
        owner: User = caller
        owner_note: str | None = None
        if owner_username:
            owner = known_users.get(owner_username)
            if owner is None:
                owner = caller
                owner_note = (
                    f"Username '{owner_username}' tidak dikenal — "
                    f"gateway diimpor sebagai milik admin."
                )

        try:
            payload = GatewayCreate(**row_to_payload(values))
            gateway, _generated = await service.create(
                owner, payload, actor_id=caller.id
            )
        except Exception as exc:
            failed.append(
                {
                    "row_number": row_number,
                    "sheet": sheet,
                    "errors": [f"Gagal membuat gateway: {exc}"],
                }
            )
            continue

        created.append(
            {
                "row_number": row_number,
                "sheet": sheet,
                "gateway_id": str(gateway.id),
                "name": gateway.name,
                "owner_username": owner.username,
                "owner_note": owner_note,
            }
        )

    return BulkCommitOut(
        created=created,
        failed=failed,
        summary={
            "created": len(created),
            "failed": len(failed),
            "total": len(payload.rows),
        },
    )
```

Tambahkan pencatatan audit import di dalam endpoint commit, tepat sebelum `return`:

```python
    await service.log_event(
        caller.id,
        AUDIT_IMPORT,
        f"rows={len(payload.rows)} created={len(created)} failed={len(failed)}",
    )
```

Import `AUDIT_IMPORT` dari `app.modules.gateways.models` di header `admin_router.py`.

e) Tambahkan helper `_load_users_by_username`:

```python
async def _load_users_by_username(db: AsyncSession, rows: list[dict]) -> dict[str, User]:
    """Username yang disebut baris import → objek User."""
    names = {
        str(r.get("owner_username") or "").strip()
        for r in rows
        if str(r.get("owner_username") or "").strip()
    }
    if not names:
        return {}
    res = await db.execute(select(User).where(User.username.in_(names)))
    return {u.username: u for u in res.scalars().all()}
```

f) Tambahkan endpoint export admin:

PENTING — URUTAN ROUTE: FastAPI mencocokkan route sesuai urutan deklarasi.
`@router.get("/{gateway_id}")` sudah ada di baris 101 dan akan menelan path
`/export` (dianggap UUID → 422). Jadi endpoint `/export` WAJIB dideklarasikan
SEBELUM `@router.get("/{gateway_id}")` — taruh setelah
`@router.get("", response_model=list[GatewayOut])` (baris 81).

```python
@router.get("/export")
async def export_gateways(
    format: str = Query("json", pattern="^(json|csv|xlsx)$"),
    type: str | None = Query(None),
    owner: str | None = Query(None),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Export daftar gateway (metadata saja — tanpa secret).

    Admin tidak punya jalur membaca secret gateway orang lain, jadi
    secret tidak pernah ikut di export admin.
    """
    service = GatewayService(db)
    gateways = await service.list_all(gateway_type=type, owner_username=owner)
    rows = [_gateway_export_row(g) for g in gateways]
    content, content_type = serialize_export(rows, format, group_by_type=True)
    filename = f"gateways-{type or 'all'}-{format}.{'xlsx' if format == 'xlsx' else format}"
    await service.log_event(
        caller.id,
        AUDIT_EXPORT,
        f"scope=admin format={format} rows={len(rows)} secret=false",
    )
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
```

f) Tambahkan helper `_gateway_export_row`:

```python
def _gateway_export_row(gateway) -> dict[str, Any]:
    """Satu gateway → baris export. Secret TIDAK ikut (kecuali owner export)."""
    return {
        "name": gateway.name,
        "gateway_type": gateway.gateway_type,
        "subtype": gateway.subtype or "",
        "description": gateway.description or "",
        "host": gateway.host,
        "port": gateway.port or "",
        "login_username": gateway.login_username or "",
        "credential_type": gateway.credential_type or "",
        "connection_uri": gateway.connection_uri or "",
        "status": gateway.status,
        "is_active": gateway.is_active,
        "owner": gateway.owner.username if gateway.owner else "",
        "meta": json.dumps(gateway.meta, ensure_ascii=False) if gateway.meta else "",
    }
```

Tambahkan `import json` dan `from typing import Any` di header `admin_router.py`.

CATATAN PENTING: `admin_list` di service mungkin tidak eagerly-load `owner`. Cek implementasinya; kalau tidak, tambahkan `selectinload(Gateway.owner)` agar `gateway.owner.username` tidak memicu lazy-load di session async (yang akan error).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_schemas.py -v`
Expected: PASS — 4 passed.

- [ ] **Step 5: Verify app imports and suite passes**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('backend import ok')" && ./venv/bin/python -m pytest tests/ -q`
Expected: `backend import ok` dan 217 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/admin_router.py backend/app/modules/gateways/schemas.py backend/tests/test_gateway_bulk_schemas.py
git commit -m "feat(gateway): endpoint import preview/commit dan export admin"
```

---

### Task 7: Endpoint owner — export gateway sendiri (boleh dengan secret)

**Files:**
- Modify: `backend/app/modules/gateways/router.py`
- Modify: `backend/app/modules/gateways/schemas.py`
- Create: `backend/tests/test_gateway_owner_export.py`

**Interfaces:**
- Consumes: Task 3 (`serialize_export`), Task 6 (`_gateway_export_row` — pindahkan ke `bulk.py` supaya bisa dipakai bersama).
- Produces:
  - `GET /api/gateways/export?format=json|csv|xlsx&type=&include_secret=true` — HANYA gateway milik caller.
  - `include_secret=true` → kolom `secret` terisi (plaintext hasil dekripsi).
  - `bulk.gateway_export_row(gateway, *, include_secret: bool = False) -> dict[str, Any]` — dipindah ke `bulk.py`.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_owner_export.py`:

```python
"""Export gateway milik sendiri — boleh menyertakan secret."""
import pytest

from app.modules.gateways import bulk as bulk_mod


class _Owner:
    username = "aziz"


class _Gateway:
    id = "g1"
    name = "lab"
    gateway_type = "ssh"
    subtype = "Ubuntu"
    description = "server"
    host = "10.0.0.1"
    port = 22
    login_username = "aziz"
    credential_type = "password"
    connection_uri = None
    status = "active"
    is_active = True
    meta = {"fingerprint": "aa:bb"}
    owner = _Owner()
    credential_secret = "cipher-text"


def test_export_row_without_secret_omits_column():
    row = bulk_mod.gateway_export_row(_Gateway(), include_secret=False)
    assert "secret" not in row
    assert row["name"] == "lab"
    assert row["owner"] == "aziz"


def test_export_row_with_secret_includes_plaintext():
    row = bulk_mod.gateway_export_row(
        _Gateway(), include_secret=True, decrypt=lambda c: "rahasia"
    )
    assert row["secret"] == "rahasia"


def test_export_row_with_secret_but_no_decrypt_returns_empty():
    """Gateway tanpa secret tersimpan → kolom secret kosong, bukan error."""
    row = bulk_mod.gateway_export_row(_Gateway(), include_secret=True, decrypt=None)
    assert row["secret"] == ""


def test_export_row_meta_is_json_string():
    row = bulk_mod.gateway_export_row(_Gateway())
    assert row["meta"] == '{"fingerprint": "aa:bb"}'
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_owner_export.py -v`
Expected: FAIL — `ImportError: cannot import name 'gateway_export_row'`.

- [ ] **Step 3: Implement**

a) Pindahkan helper dari `admin_router.py` ke `bulk.py` sebagai `gateway_export_row` dengan signature yang mendukung dekripsi opsional:

```python
def gateway_export_row(
    gateway,
    *,
    include_secret: bool = False,
    decrypt=None,
) -> dict[str, Any]:
    """Satu gateway → baris export.

    Secret hanya disertakan kalau `include_secret=True` DAN `decrypt`
    tersedia. Admin export TIDAK pernah memakai `include_secret=True`.
    """
    row: dict[str, Any] = {
        "name": gateway.name,
        "gateway_type": gateway.gateway_type,
        "subtype": gateway.subtype or "",
        "description": gateway.description or "",
        "host": gateway.host,
        "port": gateway.port or "",
        "login_username": gateway.login_username or "",
        "credential_type": gateway.credential_type or "",
        "connection_uri": gateway.connection_uri or "",
        "status": gateway.status,
        "is_active": gateway.is_active,
        "owner": gateway.owner.username if gateway.owner else "",
        "meta": json.dumps(gateway.meta, ensure_ascii=False) if gateway.meta else "",
    }
    if include_secret:
        secret = ""
        if decrypt is not None and getattr(gateway, "credential_secret", None):
            secret = decrypt(gateway.credential_secret) or ""
        row["secret"] = secret
    return row
```

b) Di `admin_router.py`, hapus `_gateway_export_row` lokal dan pakai import `gateway_export_row` dari `.bulk`, dengan `include_secret=False`.

c) Di `backend/app/modules/gateways/router.py`, tambahkan endpoint:

URUTAN ROUTE: sama seperti admin — `@router.get("/{gateway_id}")` ada di baris
145 dan akan menelan `/export`. Deklarasikan endpoint `/export` SEBELUM itu
(placed setelah `@router.get("", response_model=list[GatewayOut])` baris 118).

```python
@router.get("/export")
async def export_my_gateways(
    format: str = Query("json", pattern="^(json|csv|xlsx)$"),
    type: str | None = Query(None),
    include_secret: bool = Query(False),
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Export gateway milik sendiri.

    `include_secret=true` menyertakan secret plaintext — HANYA untuk
    gateway milik caller sendiri. Berkas hasil export bersifat sensitif.
    """
    service = GatewayService(db)
    gateways = await service.list_for_owner(caller, gateway_type=type)
    rows = [
        gateway_export_row(
            g,
            include_secret=include_secret,
            decrypt=crypto.decrypt_secret if include_secret else None,
        )
        for g in gateways
    ]
    content, content_type = serialize_export(rows, format, group_by_type=True)
    filename = f"my-gateways-{type or 'all'}-{format}.{'xlsx' if format == 'xlsx' else format}"
    await service.log_event(
        caller.id,
        AUDIT_EXPORT,
        f"scope=mine format={format} rows={len(rows)} secret={include_secret}",
    )
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
```

Tambahkan import `AUDIT_EXPORT` dari `app.modules.gateways.models` di header `router.py`.

Tambahkan import yang dibutuhkan di `router.py`: `Query` dari fastapi, `Response` dari fastapi.responses, `gateway_export_row` + `serialize_export` dari `.bulk`, `crypto` dari `app.core`.

CATATAN: `service.list(scope="mine", type=type)` — cek signature `GatewayService.list`; kalau tidak menerima `scope`, gunakan `list_gateways` yang setara. Pastikan juga `owner` ter-load (eager) supaya `gateway.owner.username` tidak lazy-load.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_owner_export.py -v`
Expected: PASS — 4 passed.

- [ ] **Step 5: Run the whole suite and verify import**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('backend import ok')" && ./venv/bin/python -m pytest tests/ -q`
Expected: `backend import ok` dan 221 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/bulk.py backend/app/modules/gateways/router.py backend/app/modules/gateways/admin_router.py backend/tests/test_gateway_owner_export.py
git commit -m "feat(gateway): export gateway milik sendiri dengan opsi sertakan secret"
```

---

### Task 8: Endpoint admin — reset kredensial massal (`/bulk/reset`)

**Files:**
- Modify: `backend/app/modules/gateways/admin_router.py`
- Modify: `backend/app/modules/gateways/schemas.py`
- Create: `backend/tests/test_gateway_bulk_reset.py`

**Interfaces:**
- Consumes: Task 5 (`GatewayService.reset_by_admin` dari Plan 1), Task 6 (`_load_users_by_username`).
- Produces:
  - `class BulkResetIn(BaseModel)` — `gateway_ids: list[UUID]`, `secret: str | None = None`.
  - `class BulkResetOut(BaseModel)` — `reset: list[dict]`, `failed: list[dict]`, `summary: dict`.
  - `POST /api/admin/gateways/bulk/reset` — reset kredensial beberapa gateway sekaligus, SATU secret untuk semua target.

**Kenapa satu endpoint:** FE yang melakukan N request satu-per-satu lebih lambat dan mudah gagal di tengah jalan. Satu request = satu transaksi yang jelas hasilnya.

- [ ] **Step 1: Write the failing test**

Buat `backend/tests/test_gateway_bulk_reset.py`:

```python
"""Skema endpoint reset kredensial massal admin."""
import pydantic
import pytest

from app.modules.gateways.schemas import BulkResetIn, BulkResetOut


def test_bulk_reset_in_requires_gateway_ids():
    with pytest.raises(pydantic.ValidationError):
        BulkResetIn()


def test_bulk_reset_in_accepts_ids_and_optional_secret():
    parsed = BulkResetIn(
        gateway_ids=["11111111-1111-1111-1111-111111111111"],
        secret="diketag",
    )
    assert parsed.secret == "diketag"
    assert len(parsed.gateway_ids) == 1


def test_bulk_reset_in_secret_defaults_to_none():
    parsed = BulkResetIn(gateway_ids=["11111111-1111-1111-1111-111111111111"])
    assert parsed.secret is None


def test_bulk_reset_out_shape():
    out = BulkResetOut(
        reset=[{"id": "x", "name": "lab"}],
        failed=[],
        summary={"reset": 1, "failed": 0},
    )
    assert out.summary["reset"] == 1
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_reset.py -v`
Expected: FAIL — `ImportError: cannot import name 'BulkResetIn'`.

- [ ] **Step 3: Implement**

a) Di `backend/app/modules/gateways/schemas.py`, tambahkan:

```python
class BulkResetIn(BaseModel):
    """Reset kredensial beberapa gateway sekaligus.

    Satu `secret` dipakai untuk semua gateway — kalau butuh secret berbeda
    per gateway, reset manual per gateway.
    """

    gateway_ids: list[UUID] = Field(min_length=1, max_length=100)
    secret: str | None = Field(default=None, max_length=4096)


class BulkResetOut(BaseModel):
    reset: list[dict[str, Any]] = Field(default_factory=list)
    failed: list[dict[str, Any]] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)
```

b) Di `backend/app/modules/gateways/admin_router.py`, tambahkan endpoint. Letakkan SEBELUM `@router.get("/{gateway_id}")` agar tidak tertabrak path param:

```python
@router.post("/bulk/reset", response_model=BulkResetOut)
async def bulk_reset_credentials(
    payload: BulkResetIn,
    caller: User = Depends(get_caller_user),
    db: AsyncSession = Depends(get_db),
):
    """Reset kredensial beberapa gateway sekaligus (admin).

    Satu secret berlaku untuk semua target: acak (server meng-generate)
    atau teks yang ditentukan admin. Secret lama dari semua target mati
    dan sesi aktifnya dicabut.
    """
    service = GatewayService(db)
    reset: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []

    for gateway_id in payload.gateway_ids:
        gateway = await service.get(gateway_id)
        if not gateway:
            failed.append({"id": str(gateway_id), "error": "Gateway tidak ditemukan."})
            continue
        try:
            secret = await service.reset_by_admin(
                gateway, caller.id, new_secret=payload.secret
            )
        except Exception as exc:  # noqa: BLE001 — satu target gagal tidak boleh membatalkan yang lain
            failed.append({"id": str(gateway_id), "error": str(exc)})
            continue
        reset.append(
            {
                "id": str(gateway.id),
                "name": gateway.name,
                "credential_version": gateway.credential_version,
                # Hanya dikembalikan kalau admin yang menetangkannya.
                "secret": secret if payload.secret else None,
            }
        )

    return BulkResetOut(
        reset=reset,
        failed=failed,
        summary={"reset": len(reset), "failed": len(failed)},
    )
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && ./venv/bin/python -m pytest tests/test_gateway_bulk_reset.py -v`
Expected: PASS — 4 passed.

- [ ] **Step 5: Verify import and whole suite**

Run: `cd backend && ./venv/bin/python -c "import app.main; print('backend import ok')" && ./venv/bin/python -m pytest tests/ -q`
Expected: `backend import ok` dan 225 passed.

- [ ] **Step 6: Commit**

```bash
git add backend/app/modules/gateways/admin_router.py backend/app/modules/gateways/schemas.py backend/tests/test_gateway_bulk_reset.py
git commit -m "feat(gateway): endpoint reset kredensial massal untuk admin"
```

---

## Deploy

Backend image harus rebuild (dependency baru dari Plan 1):

```bash
docker compose build backend && docker compose up -d backend
```

## Verifikasi Manual

1. Upload CSV 3 baris (1 valid, 1 `port` = "abc", 1 tanpa `name`) ke `import/preview` → `total: 3`, `valid: 1`, `invalid: 2`, errors terisi di baris yang salah. **Cek database tidak berubah.**
2. Commit baris yang valid → 1 gateway dibuat, `owner` = admin.
3. Upload CSV dengan kolom `owner` = "aziz" (user ada) → preview `owner_resolved` terisi; commit → gateway muncul di halaman gateway @aziz dengan aksi owner penuh.
4. Upload CSV dengan kolom `owner` = "user-hantu" → preview punya WARNING (bukan error), `owner_resolved` null; commit → gateway milik admin + `owner_note` terisi.
5. Upload XLSX multi-tab dengan sheet "SSH" dan "DB" → keduanya ter-import dengan tipe yang benar.
6. Upload XLSX dengan sheet "Sheet1" tanpa kolom `type` → baris-barisnya error "Tipe gateway tidak ditentukan".
7. Upload file > 5 MB → 400 dengan pesan batas ukuran.
8. Upload CSV > 5000 baris → 400 dengan pesan batas baris.
9. `GET /admin/gateways/export?format=xlsx` → file dengan sheet per tipe, TIDAK ada kolom secret.
10. `GET /gateways/export?format=json&include_secret=true` → hanya gateway milik caller, kolom secret berisi plaintext.
11. `GET /gateways/export` tanpa login → 401.
