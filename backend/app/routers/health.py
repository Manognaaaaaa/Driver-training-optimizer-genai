"""GET /api/health: is the API up, and can it reach the database?"""

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from app.database import get_engine

router = APIRouter(tags=["health"])


@router.get("/health")
def health(engine: Engine = Depends(get_engine)):
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        tables = len(inspect(engine).get_table_names())
    except SQLAlchemyError as exc:
        return JSONResponse(
            status_code=503,
            content={"detail": f"Database unavailable: {exc.__class__.__name__}", "code": "database_unavailable"},
        )
    return {"status": "ok", "database": "ok", "tables": tables}
