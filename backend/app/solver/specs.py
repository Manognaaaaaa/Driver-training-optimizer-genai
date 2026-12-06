"""Hand-written strategy specs: the eval set (one per lever focus) and the gap-focused spec used to
compare the solver with greedy. Phase 7's strategist produces specs of the same shape, and the
rule-based fallback reuses these."""

from __future__ import annotations

from app.llm.schemas import Caps, StrategySpec, Weights


def _spec(name: str, levers: list[str], weights: dict, caps: dict, priority: list[str] | None = None,
          target_shift: str = "any", rationale: str = "") -> StrategySpec:
    return StrategySpec(name=name, levers=levers, priority=priority or [], target_shift=target_shift,
                        weights=Weights(**weights), caps=Caps(**caps), rationale=rationale)


FILL_SEATS = _spec(
    "Fill free seats", ["fill_free_seats", "prefer_high_show_up"],
    {"gap_closed": 0.6, "p_hit": 0.2, "changes": 0.1, "trainer_load": 0.0, "fairness": 0.1},
    {"max_new_sessions": 0, "max_moves_per_driver": 0, "max_group_share": 1.0},
    ["high_show_up_first", "earliest_session_first"], rationale="Use seats that already exist before adding any.")

FIT_SHIFTS = _spec(
    "Move to fitting slots", ["move_to_fitting_shift_slot", "fill_free_seats", "add_sessions"],
    {"gap_closed": 0.5, "p_hit": 0.2, "changes": 0.2, "trainer_load": 0.1, "fairness": 0.0},
    {"max_new_sessions": 2, "max_moves_per_driver": 1, "max_group_share": 1.0},
    ["high_show_up_first"],
    rationale="Move drivers out of sessions that clash with their shift, adding up to 2 sessions to move them to.")

ADD_SESSIONS = _spec(
    "Add sessions", ["add_sessions", "fill_free_seats"],
    {"gap_closed": 0.6, "p_hit": 0.2, "changes": 0.0, "trainer_load": 0.1, "fairness": 0.1},
    {"max_new_sessions": 4, "max_moves_per_driver": 0, "max_group_share": 1.0},
    ["unbooked_first", "earliest_session_first"], rationale="Add capacity where seats are short.")

BIG_EVENING = _spec(
    "Larger evening sessions", ["add_sessions", "larger_sessions", "use_evening_slots"],
    {"gap_closed": 0.5, "p_hit": 0.2, "changes": 0.0, "trainer_load": 0.2, "fairness": 0.1},
    {"max_new_sessions": 2, "max_moves_per_driver": 0, "max_group_share": 1.0},
    ["unbooked_first"], rationale="Fewer, larger sessions, including evenings that suit night drivers.")

BALANCED = _spec(
    "Balanced and fair", ["fill_free_seats", "move_to_fitting_shift_slot", "add_sessions"],
    {"gap_closed": 0.35, "p_hit": 0.2, "changes": 0.15, "trainer_load": 0.1, "fairness": 0.2},
    {"max_new_sessions": 2, "max_moves_per_driver": 1, "max_group_share": 0.5},
    ["spread_depots", "spread_shifts"], rationale="Close part of the gap while spreading changes across groups.")

EVAL_SPECS: tuple[StrategySpec, ...] = (FILL_SEATS, FIT_SHIFTS, ADD_SESSIONS, BIG_EVENING, BALANCED)

GAP_FOCUS = _spec(
    "Close the gap", ["fill_free_seats", "move_to_fitting_shift_slot", "add_sessions", "use_evening_slots"],
    {"gap_closed": 1.0, "p_hit": 0.0, "changes": 0.0, "trainer_load": 0.0, "fairness": 0.0},
    {"max_new_sessions": 4, "max_moves_per_driver": 1, "max_group_share": 1.0},
    rationale="Every lever, judged only on expected completions gained.")
