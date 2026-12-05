"""Leave management (0.7): approval chain timeline, half day, contact details, delete, cancellation,
comp-off, paging and the approvals list. Runs after test_hr.py on the same database."""
import datetime as dt

from app import db, store

from test_hr import H


def _monday(weeks: int) -> dt.date:
    base = H["monday"] + dt.timedelta(days=7 * weeks)
    return base


def test_half_day_and_contact():
    mo = H["mo"]
    d = _monday(5)
    status, out = mo.post("hr/leave/apply", {"type": "SL", "from": d.isoformat(), "to": (d + dt.timedelta(days=1)).isoformat(),
                                             "day_type": "half", "reason": "x"})
    assert status == 422 and "Half day" in out["message"]
    status, out = mo.post("hr/leave/apply", {"type": "SL", "from": d.isoformat(), "to": d.isoformat(), "reason": ""})
    assert status == 422 and "reason" in out["message"].lower()
    status, out = mo.post("hr/leave/apply", {"type": "SL", "from": d.isoformat(), "to": d.isoformat(), "reason": "Dentist", "new_contact": True})
    assert status == 422 and "contact number" in out["message"]
    r = mo.ok("hr/leave/apply", {"type": "SL", "from": d.isoformat(), "to": d.isoformat(), "day_type": "half", "reason": "Dentist",
                                 "new_contact": True, "contact_phone": "+91 98470 12345", "contact_address": "Kochi"})
    assert r["days"] == 0.5 and r["day_type"] == "half" and r["contact_phone"] == "+91 98470 12345"
    det = mo.ok_get(f"hr/leave/requests/{r['id']}") if hasattr(mo, "ok_get") else mo.get(f"hr/leave/requests/{r['id']}")[1]
    assert [t["status"] for t in det["timeline"]] == ["pending", "waiting"]
    assert det["timeline"][0]["approver_id"] == H["head"].id and det["timeline"][1]["name"] == "HR team"
    assert det["can_delete"] is True
    status, _ = H["lone"].get(f"hr/leave/requests/{r['id']}")
    assert status == 404, "others cannot open it"
    H["half"] = r


def test_reject_with_optional_remark_and_timeline():
    head, mo = H["head"], H["mo"]
    out = head.ok(f"hr/leave/requests/{H['half']['id']}/decision", {"action": "reject", "note": "Client visit that day"})
    assert out["status"] == "rejected"
    det = mo.get(f"hr/leave/requests/{H['half']['id']}")[1]
    assert det["timeline"][0]["status"] == "rejected" and det["timeline"][0]["remark"] == "Client visit that day"
    assert det["timeline"][1]["status"] == "skipped" and det["can_delete"] is False


def test_delete_only_own_pending():
    mo, head = H["mo"], H["head"]
    d = _monday(6)
    r = mo.ok("hr/leave/apply", {"type": "CL", "from": d.isoformat(), "to": d.isoformat(), "reason": "Errand"})
    status, _ = head.post(f"hr/leave/requests/{r['id']}/decision", {"action": "delete"})
    assert status == 422
    out = mo.ok(f"hr/leave/requests/{r['id']}/decision", {"action": "delete"})
    assert out["deleted"] is True
    assert not db.one("SELECT id FROM leave_requests WHERE id=?", (r["id"],))
    assert not db.q("SELECT id FROM leave_approvals WHERE request_id=?", (r["id"],))


def test_cancellation_returns_days():
    mo, head, hrp = H["mo"], H["head"], H["hrp"]
    year = H["req"]["from_date"][:4]
    before = next(b for b in mo.get(f"hr/leave/balance?year={year}")[1]["balances"] if b["code"] == "CL")
    c = mo.ok(f"hr/leave/requests/{H['req']['id']}/cancel-request", {"reason": "Plans changed"})
    assert c["kind"] == "cancel" and c["parent_code"] == H["req"]["code"]
    status, _ = mo.post(f"hr/leave/requests/{H['req']['id']}/cancel-request", {})
    assert status == 409, "one cancellation at a time"
    assert mo.get(f"hr/leave/requests/{H['req']['id']}")[1]["cancel_pending"] is True
    head.ok(f"hr/leave/requests/{c['id']}/decision", {"action": "approve"})
    hrp.ok(f"hr/leave/requests/{c['id']}/decision", {"action": "approve"})
    after = next(b for b in mo.get(f"hr/leave/balance?year={year}")[1]["balances"] if b["code"] == "CL")
    assert after["balance"] == before["balance"] + H["req"]["days"] and after["availed"] == before["availed"] - H["req"]["days"]
    assert mo.get(f"hr/leave/requests/{H['req']['id']}")[1]["status"] == "cancelled"


def test_compoff_earn_and_use():
    mo, head, hrp = H["mo"], H["head"], H["hrp"]
    today = dt.date.fromisoformat(store.today())
    sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7 or 7)
    monday = sunday + dt.timedelta(days=1)
    if monday > today:
        monday -= dt.timedelta(days=7)
    status, out = mo.post("hr/leave/compoff", {"date": monday.isoformat(), "reason": "x"})
    assert status == 422 and "working day" in out["message"]
    status, out = mo.post("hr/leave/compoff", {"date": (today + dt.timedelta(days=9)).isoformat(), "reason": "x"})
    assert status == 422
    co = mo.ok("hr/leave/compoff", {"date": sunday.isoformat(), "reason": "Launch support"})
    assert co["code"].startswith("CO-") and co["days"] == 1
    status, _ = mo.post("hr/leave/compoff", {"date": sunday.isoformat(), "reason": "again"})
    assert status == 409
    d = _monday(8)
    status, out = mo.post("hr/leave/apply", {"type": "CO", "from": d.isoformat(), "to": d.isoformat(), "reason": "Rest"})
    assert status == 422, "no CO balance until approved"
    head.ok(f"hr/leave/requests/{co['id']}/decision", {"action": "approve"})
    hrp.ok(f"hr/leave/requests/{co['id']}/decision", {"action": "approve"})
    st = mo.get("hr/leave/compoff")[1]
    assert st["available"] == 1 and st["next_expiry"]
    use = mo.ok("hr/leave/apply", {"type": "CO", "from": d.isoformat(), "to": d.isoformat(), "reason": "Rest"})
    head.ok(f"hr/leave/requests/{use['id']}/decision", {"action": "approve"})
    hrp.ok(f"hr/leave/requests/{use['id']}/decision", {"action": "approve"})
    assert mo.get("hr/leave/compoff")[1]["available"] == 0


def test_paging_and_approvals_list():
    mo, head = H["mo"], H["head"]
    page1 = mo.get("hr/leave/requests?scope=mine&kind=leave&per_page=2&page=1")[1]
    assert len(page1["requests"]) == 2 and page1["has_more"] is True
    page2 = mo.get(f"hr/leave/requests?scope=mine&kind=leave&per_page=2&page={(page1['total'] + 1) // 2}")[1]
    assert page2["has_more"] is False
    d = _monday(9)
    r = mo.ok("hr/leave/apply", {"type": "WH", "from": d.isoformat(), "to": d.isoformat(), "reason": "Plumber at home"})
    ap = head.get("hr/leave/approvals")[1]
    assert r["id"] in [x["id"] for x in ap["requests"]] and ap["waiting"] >= 1
    assert all(x["id"] != r["id"] for x in mo.get("hr/leave/approvals")[1]["requests"])


def test_days_preview():
    mo = H["mo"]
    d = _monday(10)
    out = mo.get(f"hr/leave/days?from={d.isoformat()}&to={(d + dt.timedelta(days=6)).isoformat()}")[1]
    assert 0 < out["days"] <= 6, "Sunday (and any holiday) is skipped"
    assert mo.get(f"hr/leave/days?from={d.isoformat()}&to={d.isoformat()}&day_type=half")[1]["days"] == 0.5
