"""The parser evaluation's scoring, with FakeLLMClient (no network)."""

from __future__ import annotations

import json

from app.llm.schemas import ParsedEvent
from scripts.parser_eval import DATA, metrics, pair, report, run_item


def test_pairing_prefers_the_same_type():
    labels = [{"event_type": "room_closed"}, {"event_type": "driver_absent"}]
    preds = [ParsedEvent(event_type="driver_absent"), ParsedEvent(event_type="room_closed")]
    assert pair(labels, preds) == [1, 0]
    assert pair(labels, [ParsedEvent(event_type="other")]) == [0, None]


def test_scoring_right_wrong_and_missing(march, fake_router):
    items = {i["case"]: i for i in json.loads(DATA.read_text(encoding="utf-8"))["items"]}
    good, two = items[22], items[20]          # "Layla is off ..." and a room plus a driver
    label = good["events"][0]
    reply_good = {"events": [{**label, "confidence": 0.9, "note": None}]}
    wrong_driver = {**two["events"][1], "driver_name": None, "trainer_name": "Ahmed Saleh",
                    "event_type": "trainer_absent"}
    reply_two = {"events": [{**two["events"][0], "confidence": 0.9, "note": None},
                            {**wrong_driver, "confidence": 0.9, "note": None}]}
    _, router = fake_router({"parser": [reply_good, reply_two]})
    r1 = run_item(march, good, router.call)
    assert r1.status == "ok" and all(s.type_ok and s.date_ok and s.entity_ok for s in r1.scores)
    r2 = run_item(march, two, router.call)
    room, driver = r2.scores
    assert room.entity_ok and room.date_ok
    assert not driver.type_ok and not driver.entity_ok and driver.wrong_auto     # a trainer, not the driver
    m = metrics([r1, r2])
    assert m["Wrong auto-resolve rate"].startswith("33.3%") and m["Labelled events"] == "3"
    text = report([r1, r2], "fake")
    assert "## Example failures (1)" in text and "wrong auto-resolve" in text
