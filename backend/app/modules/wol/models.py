from datetime import datetime
import uuid

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, func, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base  # sesuaikan dengan nama Base di users/models.py


class WolDevice(Base):
    __tablename__ = "wol_devices"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    mac_address: Mapped[str] = mapped_column(String(17), unique=True, index=True)
    description: Mapped[str | None] = mapped_column(String(255), default=None)
    # IP untuk probe status. Kalau kosong, agent mencari IP dari tabel ARP
    # berdasarkan MAC address.
    ip_address: Mapped[str | None] = mapped_column(String(45), default=None)
    # Pemilik. Devices yang dibuat user sendiri bersifat privat; admin tetap
    # bisa melihat & mengelola semuanya.
    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        default=None,
    )
    # Remote shutdown: platform (windows/linux/proxmox), kredensial, dan
    # target khusus (mis. VMID Proxmox).
    shutdown_type: Mapped[str | None] = mapped_column(String(20), default=None)
    shutdown_username: Mapped[str | None] = mapped_column(String(120), default=None)
    # Disimpan terenkripsi (lihat app/modules/wol/credentials.py).
    shutdown_password: Mapped[str | None] = mapped_column(String(512), default=None)
    shutdown_target: Mapped[str | None] = mapped_column(String(120), default=None)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_woken_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    # Batas waktu booting per perangkat (detik). PC biasa ~120-240 detik,
    # server bisa 300-600 detik. Setelah lewat batas ini UI menyuruh klik
    # Wake lagi.
    boot_timeout_seconds: Mapped[int] = mapped_column(Integer, default=180)
    # Waktu terakhir perintah shutdown berhasil dikirim — dipakai UI untuk
    # membedakan "baru dimatikan" dari "belum merespons".
    last_shutdown_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WolDeviceAssignment(Base):
    """Perangkat yang dibagikan ke user tertentu."""

    __tablename__ = "wol_device_assignments"

    device_id: Mapped[int] = mapped_column(
        ForeignKey("wol_devices.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class WolSetting(Base):
    """Pengaturan global modul WOL — baris tunggal (id=1)."""

    __tablename__ = "wol_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    auto_ping_enabled: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=text("true")
    )
    poll_interval_seconds: Mapped[int] = mapped_column(
        Integer, default=5, server_default=text("5")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
