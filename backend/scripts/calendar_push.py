"""Demo: put the next N days of scheduled sessions on the Google Calendar (Phase 11).

    python -m scripts.calendar_push               # next 14 sim days
    python -m scripts.calendar_push --days 7

Queues a create for each scheduled session starting in [sim now, sim now + N days) and sends the outbox.
Without credentials (or with CALENDAR_SYNC_ENABLED=false) it is a dry run that prints what would be sent.
Running it twice never makes duplicate events: each session has one fixed event id.
"""

from __future__ import annotations

import argparse
from datetime import timedelta

from sqlalchemy import select

from app.database import SessionLocal
from app.models import TrainingSession
from app.services.calendar_outbox import enqueue
from app.services.calendar_sync import process_outbox, sync_mode
from app.simulator.clock import get_sim_now


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=14)
    args = ap.parse_args()
    mode = sync_mode()
    print("Mode:", "live Google Calendar" if mode.live else f"dry run ({mode.reason})")
    with SessionLocal() as db:
        now = get_sim_now(db)
        sessions = db.scalars(select(TrainingSession).where(
            TrainingSession.status == "scheduled", TrainingSession.start >= now,
            TrainingSession.start < now + timedelta(days=args.days)).order_by(TrainingSession.start)).all()
        for s in sessions:
            enqueue(db, s.id, "create")
        db.commit()
        print(f"Queued {len(sessions)} sessions from {now:%a %d %b}.")
        result = process_outbox(db)
        for row in result.rows:
            ev = row.get("event") or {}
            print(f"  {row['action']:6} {ev.get('start', {}).get('dateTime', '')}  {ev.get('summary', '')}"
                  f"  @ {ev.get('location', '')}")
        print(result.counts())


if __name__ == "__main__":
    main()
