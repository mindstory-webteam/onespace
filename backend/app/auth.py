"""Email one-time-code sign-in (Onespace_Auth)."""
import json
import re
import secrets
import time

from . import config, db, mailer, security, store
from .util import KeepChanges, gmnow, is_email, sanitize_email, sha256

GENERIC = "If this email has an active Onespace account, a code will arrive shortly. Check spam too."
FAIL = "The code is invalid or expired. Request a new code after one minute."
DEMO = "Demo mode: use the code shown on screen. In live mode it is sent by email."


def eligible(user: dict | None) -> bool:
    if not user or not security.user_can(user, "onespace_access"):
        return False
    if "onespace_client" in user["roles"]:
        c = store.get(user["client_id"])
        return bool(c) and c["type"] == "client" and c["status"] == "active" and bool(c["data"].get("portal_enabled"))
    return True


def rate(bucket: str, limit: int, window: int) -> bool:
    token = sha256(f"rate:{bucket}:{int(time.time() // window)}")
    db.run("INSERT OR IGNORE INTO auth (token,payload,expires,attempts) VALUES (?,'',?,0)", (token, int(time.time()) + window))
    return db.run("UPDATE auth SET attempts=attempts+1 WHERE token=? AND attempts<?", (token, limit)).rowcount == 1


def request_code(email: str, ip: str) -> tuple[dict, str]:
    """Returns (response body, challenge). Always answers the same way to avoid account discovery,
    except in demo mode (config.DEMO_OTP), which shows the code and explains refusals."""
    email = sanitize_email(email).lower()
    if not rate(f"ip:{ip}", 30, 3600):
        raise KeepChanges("Too many requests. Please try again later.", 429, "rate")
    if config.DEMO_OTP:
        return _demo_code(email)
    challenge = secrets.token_hex(32)
    if is_email(email) and rate(f"email:{email}", 1, 60) and rate(f"emailhour:{email}", 6, 3600):
        u = security.user_by_email(email)
        if eligible(u):
            code = _new_code(u, email, challenge)
            sent = mailer.send(email, "Your Onespace sign-in code",
                               f"Your Onespace code is: {code}\n\nIt expires in 10 minutes and can be used once. Do not share it.\n\n"
                               "If you did not request this, ignore this email.")
            if not sent:
                db.run("DELETE FROM auth WHERE token=?", (sha256(challenge),))
                store.audit("auth.mail_failed", u["id"], actor=0)
    return {"challenge": challenge, "message": GENERIC}, challenge


def _new_code(u: dict, email: str, challenge: str) -> str:
    code = str(secrets.randbelow(900000) + 100000)
    payload = json.dumps({"uid": u["id"], "email": email, "hash": security.hmac_hex(code, "auth" + challenge)})
    db.insert("auth", {"token": sha256(challenge), "payload": payload, "expires": int(time.time()) + 600, "attempts": 0})
    return code


def _demo_code(email: str) -> tuple[dict, str]:
    if not is_email(email):
        raise KeepChanges("Enter a valid email address.", 422, "invalid_email")
    if not rate(f"email:{email}", 1, 60):
        raise KeepChanges("Wait one minute before requesting another code.", 429, "rate")
    if not rate(f"emailhour:{email}", 6, 3600):
        raise KeepChanges("Too many codes for this email. Try again within the hour.", 429, "rate")
    u = security.user_by_email(email)
    if not u:
        raise KeepChanges("No Onespace account uses this email. Ask an administrator to add you in People.", 404, "no_account")
    if not eligible(u):
        raise KeepChanges("This account cannot sign in right now. For a client, portal access must be active in the client's profile.",
                          403, "not_eligible")
    challenge = secrets.token_hex(32)
    code = _new_code(u, email, challenge)
    store.audit("auth.demo_code_shown", u["id"], actor=0)
    return {"challenge": challenge, "message": DEMO, "demo": True, "demo_code": code}, challenge


def verify_code(challenge: str, code: str, cookie_challenge: str) -> dict:
    challenge = str(challenge or "")
    code = str(code or "")
    if len(challenge) != 64 or not secrets.compare_digest(cookie_challenge or "", challenge) or not re.fullmatch(r"\d{6}", code):
        raise KeepChanges(FAIL, 400, "invalid_code")
    token = sha256(challenge)
    if db.run("UPDATE auth SET attempts=attempts+1 WHERE token=? AND attempts<5 AND expires>?", (token, int(time.time()))).rowcount != 1:
        raise KeepChanges(FAIL, 400, "invalid_code")
    row = db.one("SELECT * FROM auth WHERE token=?", (token,))
    d = json.loads(row["payload"]) if row and row["payload"] else None
    if not d or not secrets.compare_digest(d["hash"], security.hmac_hex(code, "auth" + challenge)):
        raise KeepChanges(FAIL, 400, "invalid_code")
    u = security.get_user(d["uid"])
    if not eligible(u) or u["email"].lower() != d["email"]:
        raise KeepChanges(FAIL, 400, "invalid_code")
    db.run("DELETE FROM auth WHERE token=?", (token,))
    db.run("UPDATE users SET verified_email=?, verified_at=? WHERE id=?", (d["email"], gmnow(), u["id"]))
    store.audit("auth.otp_login", u["id"], actor=u["id"])
    store.audit("auth.login", 0, {"user_id": u["id"]}, actor=u["id"])
    return security.get_user(u["id"])


def cleanup() -> None:
    db.run("DELETE FROM auth WHERE expires<?", (int(time.time()) - 3600,))
