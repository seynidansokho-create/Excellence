from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from redis import Redis
from sqlalchemy import text

from app.api.projects import router as projects_router
from app.core.config import get_settings
from app.core.redis import get_redis
from app.db.session import engine

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    description="A project and task management API for the Enterprise Platform demo.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)
app.include_router(projects_router, prefix="/api/v1")


@app.get("/health", tags=["operations"], status_code=status.HTTP_200_OK)
def health_check(redis: Annotated[Redis, Depends(get_redis)]) -> dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        redis.ping()
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A required backend dependency is unavailable",
        ) from error
    return {"status": "ok", "database": "ok", "redis": "ok"}
