"""StrategySpec validation and weight normalisation."""

import pytest
from pydantic import ValidationError

from app.llm.schemas import StrategySpec, Weights
from app.solver.specs import EVAL_SPECS, GAP_FOCUS

BASE = {"name": "Test", "levers": ["fill_free_seats"], "priority": ["unbooked_first"], "target_shift": "night",
        "weights": {"gap_closed": 2 / 5, "p_hit": 0.4, "changes": 0.2, "trainer_load": 0, "fairness": 0},
        "caps": {"max_new_sessions": 2, "max_moves_per_driver": 1, "max_group_share": 0.5}, "rationale": "ok"}


def test_valid_spec_and_normalised_weights():
    spec = StrategySpec.model_validate(BASE)
    w = Weights(gap_closed=1, p_hit=1, changes=0, trainer_load=0, fairness=0).normalised()
    assert spec.target_shift == "night"
    assert (w.gap_closed, w.p_hit) == (0.5, 0.5)


@pytest.mark.parametrize("change", [
    {"name": "x" * 41},
    {"levers": []},
    {"levers": ["fill_free_seats", "fill_free_seats"]},
    {"levers": ["teleport"]},
    {"priority": ["unbooked_first", "unbooked_first"]},
    {"target_shift": "evening"},
    {"weights": {"gap_closed": 0, "p_hit": 0, "changes": 0, "trainer_load": 0, "fairness": 0}},
    {"weights": {"gap_closed": 1.5, "p_hit": 0, "changes": 0, "trainer_load": 0, "fairness": 0}},
    {"caps": {"max_new_sessions": 5, "max_moves_per_driver": 1, "max_group_share": 0.5}},
    {"caps": {"max_new_sessions": 1, "max_moves_per_driver": 2, "max_group_share": 0.5}},
    {"caps": {"max_new_sessions": 1, "max_moves_per_driver": 1, "max_group_share": 0.2}},
    {"rationale": "y" * 301},
])
def test_invalid_specs(change):
    with pytest.raises(ValidationError):
        StrategySpec.model_validate({**BASE, **change})


def test_hand_written_specs_cover_every_lever():
    levers = {lv for s in EVAL_SPECS for lv in s.levers}
    assert len(EVAL_SPECS) == 5 and len({s.name for s in EVAL_SPECS}) == 5
    assert levers == {"fill_free_seats", "move_to_fitting_shift_slot", "add_sessions", "larger_sessions",
                      "prefer_high_show_up", "use_evening_slots"}
    assert GAP_FOCUS.weights.normalised().gap_closed == 1.0
