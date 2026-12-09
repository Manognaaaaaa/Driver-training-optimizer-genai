"""Phase 10 check: simulate N weeks and measure the reminder effect back.

    python -m scripts.reminders_eval                 # seed 42, 8 weeks, template writer (no network)
    python -m scripts.reminders_eval --seeds 42 1 2 3 4 --weeks 8

Runs on an in-memory database, so the dev database is not touched. The effect it measures is the one the
simulator was told to add (rules.REMINDER_EFFECT): a simulation assumption, not a real-world result.
"""

from __future__ import annotations

import argparse

from app.services.reminders import diff_interval, summary
from app.simulator import rules
from app.simulator.engine import advance
from app.simulator.report import memory_session
from app.simulator.seed import seed_database


def run(seed: int, weeks: int) -> dict:
    db = memory_session()
    seed_database(db, seed)
    db.commit()
    advance(db, weeks * 7)
    s = summary(db)
    db.close()
    return s


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, nargs="+", default=[42])
    ap.add_argument("--weeks", type=int, default=8)
    args = ap.parse_args()
    print(f"Configured effect (simulation assumption): +{rules.REMINDER_EFFECT * 100:.1f} points\n")
    pooled = {"t_a": 0, "t_n": 0, "c_a": 0, "c_n": 0}
    for seed in args.seeds:
        s = run(seed, args.weeks)
        t, c, d = s["groups"]["treatment"], s["groups"]["control"], s["difference"]
        pooled["t_a"] += t["attended"]; pooled["t_n"] += t["finished"]
        pooled["c_a"] += c["attended"]; pooled["c_n"] += c["finished"]
        line = (f"seed {seed}: treatment {t['attended']}/{t['finished']} = {t['show_up_rate']:.3f}, "
                f"control {c['attended']}/{c['finished']} = {c['show_up_rate']:.3f}")
        if d:
            line += f", difference {d['difference'] * 100:+.1f} points (95% {d['low'] * 100:+.1f} to {d['high'] * 100:+.1f})"
        print(line)
        for w in reversed(s["weeks"]):
            print(f"   week of {w['week']}: picked {w['candidates']}, reminder {w['treatment']}, control "
                  f"{w['control']}, calls {w['llm_calls']}, tokens {w['tokens']}")
    if len(args.seeds) > 1:
        d = diff_interval(pooled["t_a"], pooled["t_n"], pooled["c_a"], pooled["c_n"])
        print(f"\nAll seeds pooled: difference {d['difference'] * 100:+.1f} points "
              f"(95% {d['low'] * 100:+.1f} to {d['high'] * 100:+.1f}), n = {pooled['t_n']} + {pooled['c_n']}")


if __name__ == "__main__":
    main()
