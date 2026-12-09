from app.models import EXPECTED_TABLE_COUNT


def test_health_ok(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "ok", "tables": EXPECTED_TABLE_COUNT}


def test_health_reports_23_tables(client):
    assert client.get("/api/health").json()["tables"] == 23


def test_cors_allows_vite_dev_server(client):
    resp = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
