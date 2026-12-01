"""Email one-time-code sign-in (Onespace_Auth)."""
import json
import re
import secrets
import time

from . import db, mailer, security, store
from .util import KeepChanges, gmnow, is_email, sanitize_email, sha256

GENERIC = "If this email has an active Onespace account, a code will arrive shortly. Check spam too."
FAIL = "The code is invalid or expired. Request a new code after one minute."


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
    """Returns (response body, challenge). Always answers the same way to avoid account discovery."""
    email = sanitize_email(email).lower()
    if not rate(f"ip:{ip}", 30, 3600):
        raise KeepChanges("Too many requests. Please try again later.", 429, "rate")
    challenge = secrets.token_hex(32)
    if is_email(email) and rate(f"email:{email}", 1, 60) and rate(f"emailhour:{email}", 6, 3600):
        u = security.user_by_email(email)
        if eligible(u):
            code = str(secrets.randbelow(900000) + 100000)
            payload = json.dumps({"uid": u["id"], "email": email, "hash": security.hmac_hex(code, "auth" + challenge)})
            db.insert("auth", {"token": sha256(challenge), "payload": payload, "expires": int(time.time()) + 600, "attempts": 0})
            sent = mailer.send(email, "Your Onespace sign-in code",
                               f"Your Onespace code is: {code}\n\nIt expires in 10 minutes and can be used once. Do not share it.\n\n"
                               "If you did not request this, ignore this email.")
            if not sent:
                db.run("DELETE FROM auth WHERE token=?", (sha256(challenge),))
                store.audit("auth.mail_failed", u["id"], actor=0)
    return {"challenge": challenge, "message": GENERIC}, challenge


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
