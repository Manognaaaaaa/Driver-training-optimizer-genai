"""Try one strategy spec on one alert. A debugging aid: it writes nothing (no plan, no audit row).
Phase 7 stores solver runs and plans, each with an audit row."""

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.llm.schemas import StrategySpec
from app.models import Alert
from app.services.common import sim_now
from app.services.errors import not_found
from app.solver.cp_model import solve

router = APIRouter(prefix="/solver", tags=["solver"])


class TryRequest(BaseModel):
    alert_id: int
    spec: StrategySpec
    seed: int = 0


@router.post("/try")
def try_spec(req: TryRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    alert = db.get(Alert, req.alert_id)
    if alert is None:
        raise not_found("Alert")
    r = solve(db, alert, req.spec, seed=req.seed, now=sim_now(db))
    db.rollback()
    return {"status": r.status, "reason": r.reason, "plan": r.plan.model_dump(mode="json"), "scores": r.scores,
            "stats": r.stats, "check": r.check.model_dump(mode="json"), **r.extra}
