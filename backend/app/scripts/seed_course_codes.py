"""CLI: seed master kode MK ke tabel `course_codes`.

Cara pakai (dari direktori backend):

    python -m app.scripts.seed_course_codes

Idempoten: kode yang sudah ada diperbarui nama/short_code-nya, bukan
diduplikasi. Short code (dipakai di nama repo, mis. `IF2301`) bisa diisi
dengan kolom `short_code` di CSV; tanpa itu, kode penuh yang dipakai.
"""
from __future__ import annotations

import asyncio
import logging

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.logging import configure_logging
# Impor `User` lebih dulu: `DeploymentMember` punya relationship ke `User`,
# dan mapper SQLAlchemy butuh kelas itu sudah terdaftar.
from app.modules.users.models import User  # noqa: F401
from app.modules.deployments.models import CourseCode
from app.modules.deployments.seed_data import COURSE_CODES


async def seed_course_codes() -> dict:
    created = 0
    updated = 0
    async with AsyncSessionLocal() as db:
        for code, name in COURSE_CODES:
            res = await db.execute(select(CourseCode).where(CourseCode.code == code))
            row = res.scalar_one_or_none()
            if row is None:
                db.add(CourseCode(code=code, name=name))
                created += 1
            else:
                if row.name != name:
                    row.name = name
                    updated += 1
        await db.commit()
    return {"created": created, "updated": updated, "total": len(COURSE_CODES)}


def main() -> int:
    configure_logging()
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
    summary = asyncio.run(seed_course_codes())
    print(
        f"course_codes: {summary['created']} baru, "
        f"{summary['updated']} diperbarui, {summary['total']} total"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
