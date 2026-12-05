"""Attendance requests (0.8): late in / early out, regularization, overtime, break permission, shifts and reports.
Runs after test_hr.py and test_leave.py on the same database (Mo reports to the Team Head; Hema is HR)."""
import datetime as dt

from app import db, store

from test_hr import H


def _next_month_weekdays(n: int) -> list[str]:
    today = dt.date.fromisoformat(store.today())
    d = (today.replace(day=1) + dt.timedelta(days=32)).replace(day=1)
    out = []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += dt.timedelta(days=1)
    return out


def _past_weekday(back: int) -> str:
    d = dt.date.fromisoformat(store.today()) - dt.timedelta(days=back)
    while d.weekday() > 4:
        d -= dt.timedelta(days=1)
    return d.isoformat()


def _approve_both(rid: int):
    H["head"].ok(f"hr/attendance/requests/{rid}/decision", {"action": "approve"})
    return H["hrp"].ok(f"hr/attendance/requests/{rid}/decision", {"action": "approve"})


def test_summary_and_shift():
    s = H["mo"].get("hr/attendance/summary")[1]
    assert s["limits"]["late_early"] == 3 and s["limits"]["break_minutes"] == 240
    assert s["shift"]["code"] == "S1"
    status, _ = H["mo"].post("hr/shifts", {"code": "S2", "start_time": "12:00", "end_time": "21:00"})
    assert status == 403
    v = H["hrp"].ok("hr/shifts", {"code": "S2", "name": "Late", "start_time": "12:00", "end_time": "21:00"})
    s2 = next(x for x in v["shifts"] if x["code"] == "S2")
    H["hrp"].ok("hr/shifts/assign", {"employee_id": H["lone"].id, "shift_id": s2["id"]})
    assert H["lone"].get("hr/attendance/summary")[1]["shift"]["start"] == "12:00"
    status, _ = H["hrp"].post("hr/shifts", {"code": "S3", "start_time": "18:00", "end_time": "09:00"})
    assert status == 422


def test_late_early_limits_and_approval():
    mo = H["mo"]
    days = _next_month_weekdays(4)
    status, out = mo.post("hr/attendance/requests", {"kind": "late_early", "date": days[0], "sub_type": "late", "from_time": "09:00", "reason": "x"})
    assert status == 422 and "shift starts" in out["message"]
    r = mo.ok("hr/attendance/requests", {"kind": "late_early", "date": days[0], "sub_type": "late", "from_time": "10:30", "reason": "Bus breakdown"})
    start = mo.get("hr/attendance/summary")[1]["shift"]["start"]
    assert r["code"].startswith("LE-") and r["minutes"] == 630 - int(start[:2]) * 60 - int(start[3:]) and r["steps"] == 2
    status, _ = mo.post("hr/attendance/requests", {"kind": "late_early", "date": days[0], "sub_type": "early", "to_time": "17:00", "reason": "y"})
    assert status == 409
    mo.ok("hr/attendance/requests", {"kind": "late_early", "date": days[1], "sub_type": "early", "to_time": "17:30", "reason": "Doctor"})
    mo.ok("hr/attendance/requests", {"kind": "late_early", "date": days[2], "sub_type": "both", "from_time": "10:45", "to_time": "17:30", "reason": "School"})
    status, out = mo.post("hr/attendance/requests", {"kind": "late_early", "date": days[3], "sub_type": "late", "from_time": "10:45", "reason": "z"})
    assert status == 422 and "used all 3" in out["message"]
    assert r["id"] in [x["id"] for x in H["head"].get("hr/attendance/approvals")[1]["requests"]]
    status, _ = mo.post(f"hr/attendance/requests/{r['id']}/decision", {"action": "approve"})
    assert status == 403, "nobody approves their own request"
    done = _approve_both(r["id"])
    assert done["status"] == "approved" and [t["status"] for t in done["timeline"]] == ["approved", "approved"]
    det = mo.get(f"hr/attendance/day?date={days[0]}")[1]
    assert det["requests"][0]["code"] == r["code"]


def test_regularize_replaces_punches_and_overtime():
    mo = H["mo"]
    day = _past_weekday(3)
    db.run("DELETE FROM attendance_logs WHERE employee_id=? AND work_date=?", (mo.id, day))
    status, out = mo.post("hr/attendance/requests", {"kind": "regularize", "date": day, "punches": [{"type": "out", "time": "18:00"}, {"type": "in", "time": "09:30"}], "reason": "x"})
    assert status == 422
    old = (dt.date.fromisoformat(store.today()) - dt.timedelta(days=45)).isoformat()
    status, _ = mo.post("hr/attendance/requests", {"kind": "regularize", "date": old, "as_per_shift": True, "reason": "x"})
    assert status == 422, "only the last 30 days"
    r = mo.ok("hr/attendance/requests", {"kind": "regularize", "date": day, "reason": "Phone died",
                                         "punches": [{"type": "in", "time": "09:30"}, {"type": "out", "time": "20:00"}]})
    assert r["code"].startswith("MIS-") and r["minutes"] == 630
    status, out = mo.post("hr/attendance/requests", {"kind": "overtime", "date": day, "from_time": "18:30", "to_time": "20:00", "reason": "x"})
    assert status == 422 and "no punches" in out["message"]
    _approve_both(r["id"])
    logs = db.q("SELECT * FROM attendance_logs WHERE employee_id=? AND work_date=?", (mo.id, day))
    assert [x["source"] for x in logs] == ["regularized", "regularized"]
    facts = mo.get(f"hr/attendance/day?date={day}")[1]
    assert facts["first_in"] and facts["worked_minutes"] == 630 and facts["status"] == "present"
    status, out = mo.post("hr/attendance/requests", {"kind": "overtime", "date": day, "from_time": "17:00", "to_time": "19:00", "reason": "x"})
    assert status == 422 and "after your shift" in out["message"]
    status, out = mo.post("hr/attendance/requests", {"kind": "overtime", "date": day, "from_time": "18:30", "to_time": "21:00", "reason": "x"})
    assert status == 422 and "punched out" in out["message"]
    ot = mo.ok("hr/attendance/requests", {"kind": "overtime", "date": day, "from_time": "18:30", "to_time": "20:00", "reason": "Launch"})
    assert ot["minutes"] == 90 and ot["code"].startswith("OT-")
    _approve_both(ot["id"])
    rep = mo.get(f"hr/attendance/report?from={day}&to={day}")[1]
    assert rep["totals"]["overtime_minutes"] == 90 and rep["days"][0]["overtime_minutes"] == 90
    assert db.one("SELECT id FROM audit WHERE action='attendance.regularized'"), "old punches are kept in the audit trail"


def test_break_limits_and_delete():
    mo = H["mo"]
    day = _next_month_weekdays(6)[5]
    b = mo.ok("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "14:00", "to_time": "15:30", "reason": "Bank"})
    assert b["minutes"] == 90 and b["code"].startswith("BP-")
    status, _ = mo.post("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "14:30", "to_time": "15:00", "reason": "x"})
    assert status == 409
    status, _ = mo.post("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "07:00", "to_time": "08:00", "reason": "x"})
    assert status == 422, "inside the shift"
    mo.ok("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "16:00", "to_time": "18:00", "reason": "Kids"})
    status, out = mo.post("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "10:00", "to_time": "11:00", "reason": "x"})
    assert status == 422 and "left" in out["message"]
    status, _ = H["head"].post(f"hr/attendance/requests/{b['id']}/decision", {"action": "delete"})
    assert status == 422
    assert mo.ok(f"hr/attendance/requests/{b['id']}/decision", {"action": "delete"})["deleted"] is True
    lst = mo.get("hr/attendance/requests?kind=break&status=pending")[1]
    assert lst["counts"]["pending"] == 1


def test_reject_and_reports_scope():
    mo, head = H["mo"], H["head"]
    day = _next_month_weekdays(8)[7]
    r = mo.ok("hr/attendance/requests", {"kind": "break", "date": day, "from_time": "11:00", "to_time": "11:30", "reason": "Post office"})
    out = head.ok(f"hr/attendance/requests/{r['id']}/decision", {"action": "reject", "note": "Busy day"})
    assert out["status"] == "rejected" and out["timeline"][0]["remark"] == "Busy day" and out["timeline"][1]["status"] == "skipped"
    rep = mo.get("hr/attendance/report")[1]
    assert rep["days"] and "present" in rep["totals"]
    assert head.get(f"hr/attendance/report?employee_id={mo.id}")[0] == 200
    assert H["lone"].get(f"hr/attendance/report?employee_id={mo.id}")[0] == 403
    status, _ = mo.post("hr/attendance/rules", {"late_early_limit": 5})
    assert status == 403
    assert H["hrp"].ok("hr/attendance/rules", {"late_early_limit": 5})["rules"]["late_early_limit"] == 5
