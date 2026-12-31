import httpx
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, status
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.core.runtime_config import get_app_name, get_app_version, hydrate_from_db
from app.common.exceptions import register_exception_handlers
from app.modules.auth.router import router as auth_router
from app.modules.users.router import router as users_router
from app.modules.users.management_router import router as users_management_router
from app.modules.admin.router import router as admin_router
from app.modules.admin.router import public_router as settings_public_router
from app.modules.gateways.router import router as gateways_router
from app.modules.gateways.admin_router import router as gateways_admin_router
from app.modules.deployments.router import router as deployments_router
from app.modules.deployments.admin_router import admin_router as deployments_admin_router
from app.modules.wol.router import router as wol_router
from app.modules.wol.management_router import router as wol_management_router
from app.common.dependencies import get_db
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.modules.users.router import portal_router

# Logging harus dipasang SEBELUM FastAPP di-instantiate agar uvicorn pakai
# handler kita (override default-nya).
configure_logging()
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: hydrate cache `settings` dari DB agar request pertama
    sudah pakai nilai DB. Update FastAPI.title agar Swagger pakai
    nama terbaru dari DB (override nilai env default).

    Background monitor health juga dinyalakan di sini: task probe
    dijalankan sebagai asyncio task dan dibatalkan dengan rapi saat
    shutdown supaya container stop tidak menghasilkan error."""
    from app.core.database import AsyncSessionLocal
    async with AsyncSessionLocal() as session:
        await hydrate_from_db(session)
    # Override FastAPI title/version dengan nilai live dari DB.
    app.title = get_app_name()
    app.version = get_app_version()

    from app.modules.users.health_monitor import health_monitor
    health_monitor.start()
    try:
        yield
    finally:
        await health_monitor.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    debug=settings.DEBUG,
    docs_url=settings.docs_url,
    redoc_url=settings.redoc_url,
    openapi_url=settings.openapi_url,
    lifespan=lifespan,
)

logger.info(
    "starting %s v%s | env=%s | debug=%s | log_level=%s | log_format=%s | port=%s",
    get_app_name(),            # live, baca dari cache (DB override)
    get_app_version(),
    settings.APP_ENV,
    settings.DEBUG,
    settings.LOG_LEVEL,
    settings.LOG_FORMAT,
    settings.PORT,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)


@app.get("/")
async def root():
    return {
        "status": "online",
        "service": get_app_name(),       # live — ikut perubahan DB
        "env": settings.APP_ENV,
        "version": get_app_version(),
    }


@app.get("/health", tags=["Health"])
async def health_check(db: AsyncSession = Depends(get_db)):
    health_status = {
        "status": "healthy",
        "env": settings.APP_ENV,
        "database": "unhealthy",
        "keycloak": "unhealthy",
    }

    # 1. Cek Database PostgreSQL
    try:
        await db.execute(text("SELECT 1"))
        health_status["database"] = "connected"
    except Exception as e:
        health_status["database"] = f"error: {str(e)}"
        health_status["status"] = "unhealthy"
        logger.exception("health check: database gagal")

    # 2. Cek Keycloak JWKS Connectivity
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            res = await client.get(settings.jwks_uri)
            if res.status_code == 200:
                health_status["keycloak"] = "connected"
            else:
                health_status["keycloak"] = f"error: HTTP {res.status_code}"
                health_status["status"] = "unhealthy"
    except Exception as e:
        health_status["keycloak"] = f"unreachable: {str(e)}"
        health_status["status"] = "unhealthy"
        logger.warning("health check: keycloak tidak reachable: %s", e)

    http_code = status.HTTP_200_OK if health_status["status"] == "healthy" else status.HTTP_503_SERVICE_UNAVAILABLE
    return JSONResponse(status_code=http_code, content=health_status)


# Prefix route API dari env (wajib diisi): mis. "/api" atau "/api/v1".
# Semua router di-mount di bawah prefix ini, jadi mengubah env = mengubah
# path API seluruh aplikasi tanpa menyentuh kode.
API_PREFIX = settings.API_PREFIX

app.include_router(admin_router, prefix=f"{API_PREFIX}/admin")
app.include_router(settings_public_router, prefix=f"{API_PREFIX}/settings")
app.include_router(gateways_router, prefix=f"{API_PREFIX}/gateways")
app.include_router(gateways_admin_router, prefix=f"{API_PREFIX}/admin/gateways")
app.include_router(auth_router, prefix=f"{API_PREFIX}/auth", tags=["Auth"])
app.include_router(users_router, prefix=f"{API_PREFIX}/users", tags=["Users"])
app.include_router(users_management_router, prefix=f"{API_PREFIX}/users", tags=["Users Management"])
app.include_router(portal_router, prefix=f"{API_PREFIX}/portal", tags=["Portal"])
app.include_router(deployments_router, prefix=f"{API_PREFIX}/deployments", tags=["Deployments"])
app.include_router(deployments_admin_router, prefix=f"{API_PREFIX}/admin/deployments", tags=["Admin Deployments"])
# WOL: endpoint user (list + wake) dipisah dari endpoint admin (CRUD penuh).
app.include_router(wol_router, prefix=f"{API_PREFIX}/wol", tags=["WOL"])
app.include_router(wol_management_router, prefix=f"{API_PREFIX}/admin/wol", tags=["Admin WOL"])
