from app.simulator.report import generate


def test_report_has_every_section_and_one_sentence_per_course(tmp_path):
    path = tmp_path / "report.md"
    text = generate(seed=42, weeks=2, path=path)
    assert path.read_text(encoding="utf-8") == text
    for heading in ("## Row counts", "## Sessions in the year", "## Drivers by shift and depot",
                    "## Show-up rate by shift", "## Courses and scenarios"):
        assert heading in text
    for scenario in ("(healthy)", "(capacity_gap)", "(attendance_gap)", "(pool_gap)"):
        assert scenario in text
    assert text.count("\n- **") == 6
