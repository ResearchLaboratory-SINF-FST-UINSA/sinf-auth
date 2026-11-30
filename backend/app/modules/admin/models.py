"""Model untuk tabel `settings` — konfigurasi live yang dapat diubah
admin dari UI tanpa restart service.

Field:
- key: identifier (mis. "smtp.host", "site.name"). Unik.
- value: nilai sebagai teks. Bisa plain string, JSON-encoded, atau
  ciphertext jika is_secret=True. Service layer yang men-decode.
- is_secret: penanda nilai sensitif. Response API akan mask nilainya
  untuk user non-admin dan sembunyikan penuh di endpoint publik.
- type: jenis data untuk rendering form FE ("string", "number",
  "boolean", "json"). Validasi tambahan di service.
- group: kategori untuk pengelompokan UI ("general", "smtp", "auth").
- description: helper text.
- created_at / updated_at: epoch detik (BigInteger, konsisten dengan
  tabel lain di schema).
"""
from __future__ import annotations

import time
import uuid

from sqlalchemy import BigInteger, Boolean, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


# Tipe data yang dikenali untuk form rendering. Konstanta di sini agar
# service & schema tidak salah ketik.
SETTING_TYPE_STRING = "string"
SETTING_TYPE_NUMBER = "number"
SETTING_TYPE_BOOLEAN = "boolean"
SETTING_TYPE_JSON = "json"

SETTING_TYPES: tuple[str, ...] = (
    SETTING_TYPE_STRING,
    SETTING_TYPE_NUMBER,
    SETTING_TYPE_BOOLEAN,
    SETTING_TYPE_JSON,
)


class Setting(Base):
    __tablename__ = "settings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    key: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    value: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_secret: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    # 'group' adalah reserved word di SQL — di-quote via `name=`. Pakai
    # `group_` sebagai nama atribut Python agar tidak konflik.
    group_: Mapped[str] = mapped_column(
        "group", String(100), index=True, nullable=False
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=lambda: int(time.time())
    )
    updated_at: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=lambda: int(time.time()),
        onupdate=lambda: int(time.time()),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "key": self.key,
            "value": self.value,
            "is_secret": self.is_secret,
            "type": self.type,
            "group": self.group_,
            "description": self.description,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
