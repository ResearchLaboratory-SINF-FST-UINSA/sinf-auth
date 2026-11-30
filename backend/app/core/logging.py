"""Konfigurasi logging global untuk backend.

Dipanggil sekali saat aplikasi boot (lihat `app/main.py`). Level & format
diambil dari `Settings` sehingga tiap environment (development/staging/
production) bisa beda tanpa menyentuh kode.

Logika per-environment:
- development : DEBUG, plain text, include SQLAlchemy echo
- staging     : INFO,  plain text, no SQL echo
- production  : WARNING, JSON line (siap di-scrape Prometheus/Loki/ELK)
"""
from __future__ import annotations

import json
import logging
import sys
from logging.config import dictConfig

from app.core.config import settings
from app.core.runtime_config import get_app_name


PLAIN_FORMAT = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
DEV_FORMAT = (
    "%(asctime)s | %(levelname)-8s | %(name)s | %(filename)s:%(lineno)d | %(message)s"
)


class _JsonFormatter(logging.Formatter):
    """Formatter JSON minimal yang siap di-parse aggregator log."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "ts": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "app": get_app_name(),
            "env": settings.APP_ENV,
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        # Field ekstra apa pun yang di-attach via logger.info(..., extra={...})
        for key, value in record.__dict__.items():
            if key in payload or key.startswith("_"):
                continue
            if key in (
                "args", "msg", "levelname", "levelno", "pathname", "filename",
                "module", "exc_info", "exc_text", "stack_info", "lineno",
                "funcName", "created", "msecs", "relativeCreated", "thread",
                "threadName", "processName", "process", "name", "message",
                "asctime", "taskName",
            ):
                continue
            try:
                json.dumps(value)
                payload[key] = value
            except (TypeError, ValueError):
                payload[key] = repr(value)
        return json.dumps(payload, ensure_ascii=False)


def _build_logging_config() -> dict:
    level = settings.LOG_LEVEL
    fmt = settings.LOG_FORMAT.lower()
    is_dev = settings.is_development

    if fmt == "json":
        formatter: dict = {
            "json": {
                "()": "app.core.logging._JsonFormatter",
                "datefmt": "%Y-%m-%dT%H:%M:%S%z",
            }
        }
    else:
        formatter = {
            "default": {
                "format": DEV_FORMAT if is_dev else PLAIN_FORMAT,
                "datefmt": "%Y-%m-%d %H:%M:%S",
            }
        }

    handlers = {
        "default": {
            "class": "logging.StreamHandler",
            "stream": "ext://sys.stdout",
            "formatter": "json" if fmt == "json" else "default",
            "level": level,
        },
    }

    # SQLAlchemy + asyncpg noisy di DEBUG. Di development kita naikkan
    # levelnya supaya tidak membanjiri output tapi tetap bisa di-toggle
    # lewat env. Production tidak pernah echo SQL.
    sqlalchemy_level = "DEBUG" if is_dev else "WARNING"

    return {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": formatter,
        "handlers": handlers,
        "loggers": {
            "uvicorn": {"handlers": ["default"], "level": level, "propagate": False},
            "uvicorn.error": {"handlers": ["default"], "level": level, "propagate": False},
            "uvicorn.access": {"handlers": ["default"], "level": level, "propagate": False},
            "fastapi": {"handlers": ["default"], "level": level, "propagate": False},
            "sqlalchemy.engine": {
                "handlers": ["default"],
                "level": sqlalchemy_level,
                "propagate": False,
            },
            "asyncpg": {
                "handlers": ["default"],
                "level": sqlalchemy_level,
                "propagate": False,
            },
        },
        "root": {"handlers": ["default"], "level": level},
    }


def configure_logging() -> None:
    """Pasang konfigurasi logging. Aman dipanggil berulang (idempotent)."""
    dictConfig(_build_logging_config())


def get_logger(name: str) -> logging.Logger:
    """Convenience: ambil logger yang sudah ikut konfigurasi global."""
    return logging.getLogger(name)
