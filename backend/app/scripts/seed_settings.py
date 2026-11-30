"""CLI: seed env settings ke tabel `settings`.

Cara pakai (dari direktori backend):

    # Seed semua field (mode default — idempotent, update existing rows)
    python -m app.scripts.seed_settings

    # Seed field tertentu saja
    python -m app.scripts.seed_settings --only app.name smtp.host

    # Preview — print ringkasan tanpa menulis ke DB
    python -m app.scripts.seed_settings --dry-run
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from typing import Sequence

from app.core.config import settings as env_settings
from app.core.database import AsyncSessionLocal
from app.core.logging import configure_logging
from app.modules.admin.seed_settings import (
    SEEDABLE_ENVS,
    _coerce_for_seed,
    iter_specs,
)


def _print_dry_run(only) -> None:
    print(f"Dry-run — tidak menulis ke DB. APP_ENV={env_settings.APP_ENV}")
    print(f"{'KEY':<28} {'TYPE':<8} {'SECRET':<6} {'VALUE'}")
    print("-" * 100)
    for spec in iter_specs(only):
        env_value = getattr(env_settings, spec.env_attr, None)
        value_str = _coerce_for_seed(env_value, spec.type_)
        # Mask nilai secret di dry-run output
        display = "••••••••" if spec.is_secret and value_str else value_str
        print(f"{spec.db_key:<28} {spec.type_:<8} {str(spec.is_secret):<6} {display}")


async def _seed(only) -> dict:
    from app.modules.admin.seed_settings import seed_settings
    async with AsyncSessionLocal() as db:
        return await seed_settings(db, only=only)


def _print_summary(summary: dict) -> None:
    print()
    print(f"{'KEY':<28} {'ACTION':<10} {'SECRET'}")
    print("-" * 60)
    for db_key, info in summary.items():
        spec = info["spec"]
        print(f"{db_key:<28} {info['action']:<10} {str(spec.is_secret)}")
    print(f"\nTotal: {len(summary)} entries")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.scripts.seed_settings",
        description="Seed env settings ke tabel settings (idempotent).",
    )
    parser.add_argument(
        "--only",
        nargs="+",
        metavar="KEY",
        help="Hanya seed entry dengan DB key/env attr yang cocok. Pisahkan dengan spasi.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print ringkasan tanpa menulis ke DB.",
    )
    args = parser.parse_args(argv)

    # Logging minimal — script ini untuk operator, output plain lebih jelas.
    configure_logging()
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)

    only = args.only
    # Validasi key ada di SEEDABLE_ENVS untuk fail-fast.
    if only:
        known = {s.db_key for s in SEEDABLE_ENVS} | {s.env_attr for s in SEEDABLE_ENVS}
        unknown = [k for k in only if k not in known]
        if unknown:
            print(f"Unknown key/env_attr: {', '.join(unknown)}", file=sys.stderr)
            print(f"Available keys: {', '.join(sorted(s.db_key for s in SEEDABLE_ENVS))}",
                  file=sys.stderr)
            return 2

    if args.dry_run:
        _print_dry_run(only)
        return 0

    summary = asyncio.run(_seed(only))
    _print_summary(summary)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
