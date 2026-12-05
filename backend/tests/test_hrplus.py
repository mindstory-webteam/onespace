"""Quick actions: holidays, payroll/payslips, documents and opinions. Runs after test_hr.py."""
import datetime as dt
import io

from fastapi.testclient import TestClient

from app import store
from app.main import app

from test_api import User
from test_hr import H

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def upload(user: User, data: dict, content=PDF, name="file.pdf"):
    files = {"file": (name, io.BytesIO(content), "application/pdf")}
    r = user.c.post("/api/hr/documents/upload", data={k: str(v) for k, v in data.items()}, files=files, headers={"X-CSRF-Token": user.csrf})
    return r.status_code, r.json()


def future_weekday(days_ahead: int, weekday: int) -> dt.date:
    d = dt.date.fromisoformat(store.today()) + dt.timedelta(days=days_ahead)
    while d.weekday() != weekday:
        d += dt.timedelta(days=1)
    return d


def test_holidays_and_optional_picks():
    hrp, mo = H["hrp"], H["mo"]
    status, _ = mo.post("hr/holidays", {"date": "2027-01-26", "name": "Republic Day"})
    assert status == 403, "only HR adds holidays"
    wed = future_weekday(40, 2)
    H["holiday"] = wed
    hrp.ok("hr/holidays", {"date": wed.isoformat(), "name": "Founders Day", "kind": "company"})
    opts = [future_weekday(50 + 7 * i, 3) for i in range(3)]
    ids = [next(h["id"] for h in hrp.ok("hr/holidays", {"date": d.isoformat(), "name": f"Optional {i}", "kind": "optional"})["holidays"] if h["date"] == d.isoformat()) for i, d in enumerate(opts)]
    year_counts = {}
    for hid, d in zip(ids, opts):
        year_counts[d.year] = year_counts.get(d.year, 0) + 1
        status, out = mo.post(f"hr/holidays/{hid}/pick", {"pick": True})
        if year_counts[d.year] <= 2:
            assert status == 200
        else:
            assert status == 409, "only 2 optional holidays a year"
    out = mo.get("hr/holidays")[1]
    assert out["next"] and out["optional_allowed"] == 2


def test_leave_skips_holidays():
    mo, wed = H["mo"], H["holiday"]
    mon = wed - dt.timedelta(days=2)
    r = mo.ok("hr/leave/apply", {"type": "SL", "from": mon.isoformat(), "to": (mon + dt.timedelta(days=4)).isoformat(), "reason": "Personal"})
    assert r["days"] == 4, "Mon–Fri minus the Wednesday holiday"
    mo.ok(f"hr/leave/requests/{r['id']}/decision", {"action": "cancel"})


def test_payroll_and_payslips():
    hrp, mo, lone = H["hrp"], H["mo"], H["lone"]
    status, _ = mo.post("hr/salary", {"employee_id": mo.id, "basic": 1})
    assert status == 403
    hrp.ok("hr/salary", {"employee_id": mo.id, "basic": 24000, "hra": 12000, "special": 12000, "pf_percent": 12, "professional_tax": 200, "tds": 2570})
    month = H["monday"].strftime("%Y-%m")
    H["month"] = month
    drafts = hrp.ok("hr/payroll/generate", {"month": month})
    row = next(r for r in drafts["rows"] if r["employee_id"] == mo.id)
    assert row["status"] == "draft" and row["data"]["gross"] == 48000
    assert row["data"]["deductions"][0][1] == 2880, "PF is 12% of basic"
    assert next(r for r in drafts["rows"] if r["employee_id"] == lone.id)["status"] == "no_salary"
    assert mo.get("hr/payslips")[1]["payslips"] == [], "drafts are not visible to the employee"
    hrp.ok("hr/payroll/publish", {"month": month})
    slips = mo.get("hr/payslips")[1]["payslips"]
    assert len(slips) == 1 and slips[0]["month"] == month
    detail = mo.get(f"hr/payslips/{slips[0]['id']}")[1]
    assert detail["print_url"].startswith(f"/api/hr/payslips/{slips[0]['id']}/print?t=")
    page = mo.c.get(detail["print_url"])
    assert page.status_code == 200 and "Net pay" in page.text
    assert TestClient(app).get(detail["print_url"].split("?")[0] + "?t=bad").status_code == 403
    status, _ = lone.get(f"hr/payslips/{slips[0]['id']}")
    assert status == 404, "nobody else sees your payslip"
    status, _ = lone.get(f"hr/payslips?employee_id={mo.id}")
    assert status == 403


def test_documents_flow():
    hrp, mo, lone = H["hrp"], H["mo"], H["lone"]
    status, out = upload(mo, {"title": "Aadhaar card"}, b"not a pdf", "x.txt")
    assert status == 422
    status, doc = upload(mo, {"title": "Aadhaar card"})
    assert status == 200 and doc["status"] == "uploaded" and doc["employee_id"] == mo.id
    assert any(d["id"] == doc["id"] for d in hrp.get("hr/documents")[1]["to_verify"])
    assert not any(d["id"] == doc["id"] for d in lone.get("hr/documents")[1]["documents"]), "private to the person and HR"
    status, _ = lone.get(f"hr/documents/{doc['id']}/link")
    assert status == 404
    status, _ = mo.post(f"hr/documents/{doc['id']}/review", {"action": "verify"})
    assert status == 403, "people cannot verify their own documents"
    status, _ = hrp.post(f"hr/documents/{doc['id']}/review", {"action": "return"})
    assert status == 422, "returning needs a note"
    assert hrp.ok(f"hr/documents/{doc['id']}/review", {"action": "return", "note": "Blurry"})["status"] == "returned"
    status, doc = upload(mo, {"id": doc["id"]})
    assert doc["status"] == "uploaded"
    assert hrp.ok(f"hr/documents/{doc['id']}/review", {"action": "verify"})["status"] == "verified"
    link = mo.get(f"hr/documents/{doc['id']}/link")[1]
    r = TestClient(app).get(link["url"])
    assert r.status_code == 200 and r.content == PDF

    req = hrp.ok("hr/documents/request", {"employee_id": mo.id, "title": "PAN card", "due_date": "2030-01-10"})
    assert req["status"] == "requested"
    assert mo.boot()["hr"]["quick"]["documents"] >= 1
    status, _ = upload(mo, {"title": "Policy", "category": "company"})
    assert status == 403, "only HR publishes company documents"
    status, pol = upload(hrp, {"title": "Code of conduct", "category": "company", "ack_required": "1"})
    assert pol["employee_id"] == 0 and pol["ack_required"] == 1
    assert any(d["id"] == pol["id"] for d in lone.get("hr/documents")[1]["needs_action"])
    assert lone.ok(f"hr/documents/{pol['id']}/review", {"action": "acknowledge"})["acknowledged"] is True


def test_opinions_polls_surveys_ideas():
    hrp, mo, lone = H["hrp"], H["mo"], H["lone"]
    status, _ = mo.post("hr/opinions", {"kind": "poll", "title": "Outing?", "options": ["A", "B"]})
    assert status == 403, "only HR creates polls"
    status, _ = hrp.post("hr/opinions", {"kind": "poll", "title": "Outing?", "options": ["Only one"]})
    assert status == 422
    out = hrp.ok("hr/opinions", {"kind": "poll", "title": "Where should the outing be?", "options": ["Munnar", "Cherai", "Bowling"]})
    poll = out["polls"][0]
    assert mo.boot()["hr"]["quick"]["opinions"] >= 1
    before = mo.get("hr/opinions")[1]["polls"][0]
    assert before["results"] is None, "results show after you vote"
    status, _ = mo.post(f"hr/opinions/{poll['id']}/answer", {"answers": [7]})
    assert status == 422
    after = mo.ok(f"hr/opinions/{poll['id']}/answer", {"answers": [0]})["polls"][0]
    assert after["my_answers"] == [0] and after["results"][0]["counts"] == [1, 0, 0]
    lone.ok(f"hr/opinions/{poll['id']}/answer", {"answers": [1]})
    changed = mo.ok(f"hr/opinions/{poll['id']}/answer", {"answers": [1]})["polls"][0]
    assert changed["results"][0]["counts"] == [0, 2, 0], "one answer per person, changeable"

    survey = hrp.ok("hr/opinions", {"kind": "survey", "title": "Pulse", "questions": [
        {"type": "choice", "text": "Priorities clear?", "options": ["Yes", "No"]}, {"type": "scale", "text": "Workload"}, {"type": "text", "text": "Anything else?"}]})["polls"][0]
    answered = mo.ok(f"hr/opinions/{survey['id']}/answer", {"answers": [0, 4, "More coffee"]})["polls"][0]
    assert answered["results"] is None, "survey results are for HR"
    hr_view = next(p for p in hrp.get("hr/opinions")[1]["polls"] if p["id"] == survey["id"])
    assert hr_view["results"][1]["average"] == 4 and hr_view["results"][2]["texts"] == ["More coffee"]
    hrp.ok(f"hr/opinions/{poll['id']}/answer", {"close": True})
    status, _ = mo.post(f"hr/opinions/{poll['id']}/answer", {"answers": [0]})
    assert status == 409, "closed polls take no answers"

    ideas = mo.ok("hr/ideas", {"title": "Shared drive for brand assets", "anonymous": True})["ideas"]
    idea = ideas[0]
    assert idea["author"] == "Anonymous"
    assert lone.ok("hr/ideas", {"id": idea["id"], "vote": True})["ideas"][0]["votes"] == 1
    status, _ = mo.post("hr/ideas", {"id": idea["id"], "status": "planned"})
    assert status == 403
    assert hrp.ok("hr/ideas", {"id": idea["id"], "status": "planned"})["ideas"][0]["status"] == "planned"
