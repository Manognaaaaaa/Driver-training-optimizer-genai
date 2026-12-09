"""Phase 12 audit log API: filters, CSV export and facets."""

from __future__ import annotations

import csv
import io


def test_filters_csv_and_facets(client):
    client.post("/api/sim/reset", json={"seed": 42})
    client.post("/api/sim/advance", json={"days": 14})
    all_rows = client.get("/api/audit", params={"limit": 500}).json()
    assert all_rows["total"] > 0 and all_rows["items"][0]["id"] > all_rows["items"][-1]["id"]   # newest first
    sim = client.get("/api/audit", params={"actor": "simulator"}).json()
    assert sim["total"] > 0 and all(r["actor"] == "simulator" for r in sim["items"])
    adv = client.get("/api/audit", params={"action": "advance"}).json()
    assert adv["total"] == 1 and adv["items"][0]["details"]["days"] == 14
    early = client.get("/api/audit", params={"from": "2026-01-01", "to": "2026-01-03"}).json()
    assert all(r["sim_time"] < "2026-01-04" for r in early["items"] if r["sim_time"])
    assert client.get("/api/audit", params={"from": "nope"}).status_code == 422

    f = client.get("/api/audit/facets").json()
    assert "simulator" in f["actors"] and "advance" in f["actions"]

    r = client.get("/api/audit/export.csv", params={"actor": "simulator"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0][:5] == ["id", "sim_time", "created_at", "actor", "action"]
    assert len(rows) - 1 == sim["total"] and all(row[3] == "simulator" for row in rows[1:])
