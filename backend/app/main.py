"""FastAPI application: every Onespace REST route under /api, plus the built React app."""
import logging
import secrets
import threading
import time
from contextlib import asynccontextmanager

from fastapi import Body, FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import (VERSION, account, api_core, attplus, hr, hrplus, auth, automation, config, db, delivery, policy, security, store,
               workflow)
from .util import ApiError

log = logging.getLogger("onespace")
SESSION_COOKIE = "onespace_session"
CHALLENGE_COOKIE = "onespace_challenge"

@asynccontextmanager
async def lifespan(_app):
    if config.DEMO_OTP:
        print("[onespace] WARNING: demo sign-in is ON (ONESPACE_DEMO_OTP=1). Codes are shown on the login "
              "screen, so anyone who knows a registered email can sign in. Turn it off for real use.", flush=True)
    if config.TICK_SECONDS > 0:
        threading.Thread(target=_worker, name="onespace-tick", daemon=True).start()
    yield


app = FastAPI(title="Onespace API", version=VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan)
if config.CORS_ORIGINS:
    app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_credentials=True,
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type", "X-CSRF-Token", "Authorization"])


@app.exception_handler(ApiError)
def _api_error(_request: Request, exc: ApiError):
    return JSONResponse({"code": exc.code, "message": exc.message, "data": {"status": exc.status}}, status_code=exc.status)


def _bootstrap_install() -> None:
    with db.transaction():
        store.install()
        if not db.val("SELECT COUNT(*) FROM users"):
            security.create_user(config.ADMIN_EMAIL, config.ADMIN_NAME, ["onespace_admin"], owner=True)
            print(f"\n[onespace] Created the first administrator: {config.ADMIN_EMAIL}\n"
                  "[onespace] Sign in with that email. The 6-digit code is printed here until SMTP is configured.\n", flush=True)


_bootstrap_install()


def _worker() -> None:
    while config.TICK_SECONDS > 0:
        time.sleep(config.TICK_SECONDS)
        try:
            with db.transaction():
                token = security.set_current(None)
                try:
                    auth.cleanup()
                    automation.tick()
                finally:
                    security.reset_current(token)
        except Exception:  # noqa: BLE001 - keep the worker alive
            log.exception("Background tick failed")


# ---- request plumbing ----------------------------------------------------------------------

def bearer(request: Request) -> str:
    """The mobile app sends its session token as `Authorization: Bearer <token>`."""
    value = request.headers.get("Authorization", "")
    return value[7:].strip() if value[:7].lower() == "bearer " else ""


def call(request: Request, fn, *args, guard: str = "portal", **kwargs):
    """Authenticate, check the route permission and CSRF token, then run fn in one transaction.

    Browsers authenticate with the session cookie and must send the CSRF header on POST.
    The mobile app authenticates with a bearer token, which a browser never attaches by
    itself, so CSRF does not apply to it."""
    with db.transaction():
        token_value = bearer(request)
        user, csrf = security.session_user(token_value or request.cookies.get(SESSION_COOKIE))
        token = security.set_current(user)
        try:
            if not user:
                raise ApiError("Please sign in.", 401, "not_signed_in")
            if not token_value and request.method == "POST" and not secrets.compare_digest(request.headers.get("X-CSRF-Token", ""), csrf):
                raise ApiError("Your session expired. Reload the page and try again.", 403, "csrf")
            if guard == "portal" and not policy.route_allowed():
                if policy.client():
                    raise ApiError("Your portal is inactive or your email needs verification. Sign out and use email OTP, "
                                   "or contact your account manager.", 403, "portal_inactive")
                raise security_denied()
            if guard == "agency" and not policy.agency_route_allowed():
                raise security_denied()
            result = fn(*args, **kwargs)
            if fn is api_core.bootstrap:
                result["csrf"] = csrf
            return result
        finally:
            security.reset_current(token)


def security_denied():
    return ApiError("You do not have permission for this action.", 403, "forbidden")


def body(b: dict | None) -> dict:
    return b if isinstance(b, dict) else {}


# ---- authentication ------------------------------------------------------------------------

@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION, "demo_otp": config.DEMO_OTP}


@app.post("/api/auth/request")
def auth_request(request: Request, b: dict | None = Body(None)):
    with db.transaction():
        out, challenge = auth.request_code(body(b).get("email") or "", request.client.host if request.client else "unknown")
    res = JSONResponse(out)
    res.set_cookie(CHALLENGE_COOKIE, challenge, max_age=600, path="/", secure=config.COOKIE_SECURE, httponly=True, samesite="strict")
    return res


@app.post("/api/auth/verify")
def auth_verify(request: Request, b: dict | None = Body(None)):
    b = body(b)
    with db.transaction():
        mobile = b.get("client") == "mobile"
        # A browser proves it requested the code with the challenge cookie. The mobile app keeps
        # the 64-character challenge in memory (it is only ever returned to the requesting device).
        cookie_challenge = str(b.get("challenge") or "") if mobile else request.cookies.get(CHALLENGE_COOKIE, "")
        user = auth.verify_code(b.get("challenge"), b.get("code"), cookie_challenge)
        token, _csrf = security.create_session(user["id"])
    if mobile:
        return JSONResponse({"token": token, "expires_in": config.SESSION_DAYS * 86400,
                             "user": {"id": user["id"], "name": user["name"], "email": user["email"]}})
    res = JSONResponse({"redirect": "/"})
    res.set_cookie(SESSION_COOKIE, token, max_age=config.SESSION_DAYS * 86400, path="/", secure=config.COOKIE_SECURE,
                   httponly=True, samesite="lax")
    res.delete_cookie(CHALLENGE_COOKIE, path="/")
    return res


@app.post("/api/auth/logout")
def auth_logout(request: Request):
    token = bearer(request) or request.cookies.get(SESSION_COOKIE)
    with db.transaction():
        user, _ = security.session_user(token)
        if user:
            store.audit("auth.logout", 0, {"user_id": user["id"]}, actor=user["id"])
        security.end_session(token)
    res = JSONResponse({"redirect": "/"})
    res.delete_cookie(SESSION_COOKIE, path="/")
    return res


# ---- core ----------------------------------------------------------------------------------

@app.get("/api/bootstrap")
def bootstrap(request: Request):
    return call(request, api_core.bootstrap)


@app.post("/api/records")
def record_create(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.save, 0, body(b))


@app.post("/api/records/{rid}")
def record_update(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, api_core.save, rid, body(b))


@app.post("/api/records/{rid}/decision")
def record_decision(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, api_core.decision, rid, body(b))


@app.post("/api/ledger")
def ledger_add(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.ledger, body(b))


@app.post("/api/ledger/{eid}/reverse")
def ledger_reverse(eid: int, request: Request, b: dict | None = Body(None)):
    return call(request, api_core.reverse, eid, body(b))


@app.post("/api/time")
def time_add(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.time_entry, body(b))


@app.post("/api/timer")
def timer(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.timer, body(b))


@app.post("/api/team")
def team(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.team, body(b))


@app.post("/api/settings")
def settings(request: Request, b: dict | None = Body(None)):
    return call(request, api_core.settings_save, body(b))


@app.post("/api/retainers/run")
def retainers(request: Request):
    return call(request, api_core.retainers)


@app.post("/api/automations/run")
def automations_run(request: Request):
    return call(request, api_core.run_automations)


@app.post("/api/connections/{rid}/test")
def connection_test(rid: int, request: Request):
    return call(request, api_core.connection_test, rid)


# ---- HR: attendance and leave (agency users; scope checked inside) --------------------------

@app.post("/api/hr/attendance/punch")
def hr_punch(request: Request, b: dict | None = Body(None)):
    return call(request, hr.punch, body(b), guard="agency")


@app.get("/api/hr/attendance/today")
def hr_today(request: Request):
    return call(request, hr.today_view, guard="agency")


@app.get("/api/hr/attendance/report")
def hr_att_report(request: Request, employee_id: int = 0):
    q = request.query_params
    return call(request, attplus.report, q.get("from", ""), q.get("to", ""), employee_id, guard="agency")


@app.get("/api/hr/attendance/day")
def hr_att_day(request: Request, date: str = "", employee_id: int = 0):
    return call(request, attplus.day_detail, date, employee_id, guard="agency")


@app.get("/api/hr/attendance/summary")
def hr_att_summary(request: Request):
    return call(request, attplus.summary, guard="agency")


@app.get("/api/hr/attendance/requests")
def hr_att_requests(request: Request, kind: str = "", status: str = "", scope: str = "mine", page: int = 1, per_page: int = 20):
    return call(request, attplus.requests, kind, status, scope, page, per_page, guard="agency")


@app.post("/api/hr/attendance/requests")
def hr_att_request_create(request: Request, b: dict | None = Body(None)):
    return call(request, attplus.create, body(b), guard="agency")


@app.get("/api/hr/attendance/requests/{rid}")
def hr_att_request_detail(rid: int, request: Request):
    return call(request, attplus.request_detail, rid, guard="agency")


@app.post("/api/hr/attendance/requests/{rid}/decision")
def hr_att_request_decide(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, attplus.decide, rid, body(b), guard="agency")


@app.get("/api/hr/attendance/approvals")
def hr_att_approvals(request: Request):
    return call(request, attplus.approvals_view, guard="agency")


@app.post("/api/hr/attendance/rules")
def hr_att_rules(request: Request, b: dict | None = Body(None)):
    return call(request, attplus.rules_save, body(b), guard="agency")


@app.get("/api/hr/shifts")
def hr_shifts(request: Request):
    return call(request, attplus.shifts_view, guard="agency")


@app.post("/api/hr/shifts")
def hr_shift_save(request: Request, b: dict | None = Body(None)):
    return call(request, attplus.shift_save, body(b), guard="agency")


@app.post("/api/hr/shifts/assign")
def hr_shift_assign(request: Request, b: dict | None = Body(None)):
    return call(request, attplus.shift_assign, body(b), guard="agency")


@app.get("/api/hr/attendance")
def hr_attendance(request: Request, date: str = ""):
    return call(request, hr.attendance_day, date, guard="agency")


@app.get("/api/hr/leave/balance")
def hr_balance(request: Request, employee_id: int = 0, year: int = 0):
    return call(request, hr.balance_view, employee_id, year, guard="agency")


@app.post("/api/hr/leave/apply")
def hr_apply(request: Request, b: dict | None = Body(None)):
    return call(request, hr.apply, body(b), guard="agency")


@app.get("/api/hr/leave/requests")
def hr_requests(request: Request, status: str = "", scope: str = "", kind: str = "", page: int = 0, per_page: int = 0):
    return call(request, hr.requests, status, scope, kind, page, per_page, guard="agency")


@app.get("/api/hr/leave/requests/{rid}")
def hr_request_detail(rid: int, request: Request):
    return call(request, hr.request_detail, rid, guard="agency")


@app.post("/api/hr/leave/requests/{rid}/cancel-request")
def hr_cancel_request(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, hr.cancel_request, rid, body(b), guard="agency")


@app.get("/api/hr/leave/days")
def hr_leave_days(request: Request, day_type: str = "full"):
    return call(request, hr.days_preview, request.query_params.get("from", ""), request.query_params.get("to", ""), day_type, guard="agency")


@app.get("/api/hr/leave/approvals")
def hr_leave_approvals(request: Request):
    return call(request, hr.approvals_view, guard="agency")


@app.post("/api/hr/leave/compoff")
def hr_compoff(request: Request, b: dict | None = Body(None)):
    return call(request, hr.compoff_apply, body(b), guard="agency")


@app.get("/api/hr/leave/compoff")
def hr_compoff_status(request: Request):
    return call(request, lambda: {**hr.co_status(hr.uid()), "rules": hr.rules()}, guard="agency")


@app.post("/api/hr/leave/requests/{rid}/decision")
def hr_decide(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, hr.decide, rid, body(b), guard="agency")


@app.get("/api/hr/leave/types")
def hr_types(request: Request):
    return call(request, hr.types_view, guard="agency")


@app.post("/api/hr/leave/types")
def hr_type_save(request: Request, b: dict | None = Body(None)):
    return call(request, hr.type_save, body(b), guard="agency")


@app.post("/api/hr/rules")
def hr_rules(request: Request, b: dict | None = Body(None)):
    return call(request, hr.rules_save, body(b), guard="agency")


@app.get("/api/hr/overview")
def hr_overview(request: Request):
    return call(request, hr.overview, guard="agency")


# ---- quick actions: holidays, payroll, documents, opinions ----------------------------------

@app.get("/api/hr/holidays")
def hr_holidays(request: Request, year: int = 0):
    return call(request, hrplus.holidays, year, guard="agency")


@app.post("/api/hr/holidays")
def hr_holiday_save(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.holiday_save, body(b), guard="agency")


@app.post("/api/hr/holidays/{hid}/pick")
def hr_holiday_pick(hid: int, request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.holiday_pick, hid, body(b), guard="agency")


@app.post("/api/hr/salary")
def hr_salary(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.salary_save, body(b), guard="agency")


@app.get("/api/hr/payroll")
def hr_payroll(request: Request, month: str = ""):
    return call(request, hrplus.payroll, month, guard="agency")


@app.post("/api/hr/payroll/generate")
def hr_payroll_generate(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.payroll_generate, body(b), guard="agency")


@app.post("/api/hr/payroll/publish")
def hr_payroll_publish(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.payroll_publish, body(b), guard="agency")


@app.get("/api/hr/payslips")
def hr_payslips(request: Request, employee_id: int = 0):
    return call(request, hrplus.payslips, employee_id, guard="agency")


@app.get("/api/hr/payslips/{sid}")
def hr_payslip(sid: int, request: Request):
    return call(request, hrplus.payslip, sid, guard="agency")


@app.get("/api/hr/payslips/{sid}/print")
def hr_payslip_print(sid: int, t: str = ""):
    try:
        html = hrplus.payslip_html(sid, t)
    except ApiError as e:
        return Response(e.message, status_code=e.status, media_type="text/plain")
    return Response(html, media_type="text/html", headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@app.get("/api/hr/documents")
def hr_documents(request: Request, employee_id: int = 0):
    return call(request, hrplus.documents, employee_id, guard="agency")


@app.post("/api/hr/documents/upload")
def hr_document_upload(request: Request, file: UploadFile | None = File(None), id: int = Form(0), title: str = Form(""),
                       category: str = Form("personal"), employee_id: int = Form(0), ack_required: str = Form("")):
    content = file.file.read(hrplus.MAX_FILE + 1) if file else b""
    b = {"id": id, "title": title, "category": category, "employee_id": employee_id, "ack_required": ack_required in ("1", "true", "on")}
    return call(request, hrplus.upload, b, file.filename if file else "", content, guard="agency")


@app.post("/api/hr/documents/request")
def hr_document_request(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.request_doc, body(b), guard="agency")


@app.post("/api/hr/documents/{did}/review")
def hr_document_review(did: int, request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.review_doc, did, body(b), guard="agency")


@app.get("/api/hr/documents/{did}/link")
def hr_document_link(did: int, request: Request):
    return call(request, hrplus.doc_link, did, guard="agency")


@app.get("/api/hr/documents/{did}/file")
def hr_document_file(did: int, t: str = ""):
    try:
        d = hrplus.doc_file(did, t)
    except ApiError as e:
        return Response(e.message, status_code=e.status, media_type="text/plain")
    return Response(d["bytes"], media_type=d["mime"], headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                                                               "Content-Disposition": f'inline; filename="{d["name"]}"'})


@app.get("/api/hr/opinions")
def hr_opinions(request: Request):
    return call(request, hrplus.opinions, guard="agency")


@app.post("/api/hr/opinions")
def hr_poll_save(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.poll_save, body(b), guard="agency")


@app.post("/api/hr/opinions/{pid}/answer")
def hr_poll_answer(pid: int, request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.poll_answer, pid, body(b), guard="agency")


@app.post("/api/hr/ideas")
def hr_idea(request: Request, b: dict | None = Body(None)):
    return call(request, hrplus.idea_save, body(b), guard="agency")


# ---- workflow (agency users only) ----------------------------------------------------------

@app.post("/api/workflow/{rid}")
def workflow_act(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, workflow.act, rid, body(b), guard="agency")


@app.post("/api/approval-flows")
def approval_flows(request: Request, b: dict | None = Body(None)):
    return call(request, workflow.flows_save, body(b), guard="agency")


@app.post("/api/templates")
def templates_save(request: Request, b: dict | None = Body(None)):
    return call(request, workflow.template_save, body(b), guard="agency")


@app.post("/api/templates/render")
def templates_render(request: Request, b: dict | None = Body(None)):
    return call(request, workflow.template_render, body(b), guard="agency")


# ---- account, billing, audit ---------------------------------------------------------------

@app.post("/api/profile")
def profile_save(request: Request, b: dict | None = Body(None)):
    return call(request, account.save, body(b))


@app.post("/api/profile/photo")
def profile_photo(request: Request, photo: UploadFile | None = File(None)):
    content = photo.file.read(2 * 1024 * 1024 + 1) if photo else b""
    return call(request, account.photo, photo.filename if photo else "", content)


@app.post("/api/profile/email")
def profile_email(request: Request, b: dict | None = Body(None)):
    return call(request, account.email, body(b))


@app.get("/api/billing")
def billing(request: Request, month: str = "", client_id: str = ""):
    return call(request, account.billing, month, client_id)


@app.post("/api/billing/{rid}")
def billing_save(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, account.billing_save, rid, body(b))


@app.get("/api/audit")
def audit(request: Request, page: int = 1, actor: str = "", from_: str = "", to: str = ""):
    return call(request, account.audit_list, page, actor, request.query_params.get("from", from_), to)


@app.get("/api/media/{mid}")
def media(mid: int, request: Request):
    def fetch():
        row = db.one("SELECT mime, bytes FROM media WHERE id=?", (mid,))
        if not row:
            raise ApiError("Image not found.", 404)
        return row
    row = call(request, fetch)
    return Response(row["bytes"], media_type=row["mime"], headers={"Cache-Control": "private, max-age=86400",
                                                                    "X-Content-Type-Options": "nosniff"})


# ---- delivery ------------------------------------------------------------------------------

@app.get("/api/delivery/config")
def delivery_config(request: Request):
    return call(request, delivery.config_get)


@app.post("/api/delivery/config")
def delivery_config_save(request: Request, b: dict | None = Body(None)):
    return call(request, delivery.config_save, body(b))


@app.post("/api/delivery/generate")
def delivery_generate(request: Request, b: dict | None = Body(None)):
    return call(request, delivery.generate, body(b))


@app.post("/api/delivery/report-preview")
def delivery_report_preview(request: Request, b: dict | None = Body(None)):
    return call(request, delivery.report_preview, body(b))


@app.post("/api/delivery/{rid}/plan")
def delivery_plan(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, delivery.plan, rid, body(b))


@app.post("/api/delivery/{rid}/action")
def delivery_action(rid: int, request: Request, b: dict | None = Body(None)):
    return call(request, delivery.act, rid, body(b))


@app.post("/api/delivery/{rid}/evidence")
def delivery_evidence(rid: int, request: Request, file: UploadFile | None = File(None)):
    content = file.file.read(5 * 1024 * 1024 + 1) if file else b""
    return call(request, delivery.upload, rid, file.filename if file else "", content)


@app.get("/api/delivery/files/{fid}")
def delivery_file(fid: int, request: Request):
    f = call(request, delivery.file, fid)
    return Response(f["bytes"], media_type=f["mime"], headers={"Cache-Control": "private, no-store",
                                                                "X-Content-Type-Options": "nosniff"})


@app.api_route("/api/{rest:path}", methods=["GET", "POST"], include_in_schema=False)
def api_not_found(rest: str):
    return JSONResponse({"code": "rest_no_route", "message": "No route was found matching the URL.", "data": {"status": 404}},
                        status_code=404)


# ---- built React app (production / single-process mode) ----------------------------------

if (config.FRONTEND_DIST / "index.html").exists():
    if (config.FRONTEND_DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        target = (config.FRONTEND_DIST / path).resolve()
        if path and target.is_file() and config.FRONTEND_DIST.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(config.FRONTEND_DIST / "index.html", headers={"Cache-Control": "no-store"})
