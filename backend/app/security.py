"""Users, roles, capabilities, sessions and the per-request "current user".

WordPress roles and capabilities are reproduced exactly:
  onespace_admin    -> manage, finance, delivery, team, settings
  onespace_manager  -> manage, delivery
  onespace_member   -> (access only)
  onespace_finance  -> finance
  onespace_client   -> (access only, portal rules apply)
  onespace_hr       -> hr (employees, attendance, leave)
The first administrator is an "owner" (the WordPress site administrator): every capability,
and the account cannot be edited from the People screen.
"""
import contextvars
import hashlib
import hmac
import json
import secrets
import time

from . import config, db
from .util import gmnow

ROLE_NAMES = {
    "onespace_admin": "Agency administrator",
    "onespace_manager": "Account / project manager",
    "onespace_member": "Team member",
    "onespace_finance": "Finance",
    "onespace_client": "Client",
    "onespace_hr": "HR",
}
ROLE_CAPS = {
    "onespace_admin": {"onespace_manage", "onespace_finance", "onespace_delivery", "onespace_team", "onespace_settings", "onespace_hr"},
    "onespace_manager": {"onespace_manage", "onespace_delivery"},
    "onespace_member": set(),
    "onespace_finance": {"onespace_finance"},
    "onespace_client": set(),
    "onespace_hr": {"onespace_hr"},
}
OWNER_CAPS = {"onespace_access", "onespace_manage", "onespace_finance", "onespace_delivery", "onespace_team",
              "onespace_settings", "onespace_hr", "manage_options", "update_plugins"}

_current: contextvars.ContextVar = contextvars.ContextVar("onespace_user", default=None)


def decode_user(row: dict | None) -> dict | None:
    if not row:
        return None
    u = dict(row)
    u["roles"] = json.loads(u["roles"] or "[]")
    if u["is_owner"] and "administrator" not in u["roles"]:
        u["roles"] = ["administrator"] + u["roles"]
    return u


def get_user(uid) -> dict | None:
    try:
        uid = int(uid)
    except (TypeError, ValueError):
        return None
    return decode_user(db.one("SELECT * FROM users WHERE id=?", (uid,))) if uid else None


def user_by_email(email: str) -> dict | None:
    return decode_user(db.one("SELECT * FROM users WHERE email=? COLLATE NOCASE", (email or "",)))


def all_users() -> list[dict]:
    return [decode_user(r) for r in db.q("SELECT * FROM users ORDER BY id")]


def caps_of(user: dict | None) -> set:
    if not user:
        return set()
    if user.get("is_owner"):
        return set(OWNER_CAPS)
    caps = set()
    for role in user["roles"]:
        if role in ROLE_CAPS:
            caps |= {"onespace_access"} | ROLE_CAPS[role]
    return caps


def user_can(user, cap: str) -> bool:
    return cap in caps_of(user)


def email_exists(email: str) -> bool:
    return db.val("SELECT 1 FROM users WHERE email=? COLLATE NOCASE", (email,)) is not None


def create_user(email: str, name: str, roles: list[str], owner: bool = False, verified: bool = False) -> int:
    email = email.strip().lower()
    return db.insert("users", {
        "email": email, "name": name, "roles": json.dumps(roles), "is_owner": 1 if owner else 0,
        "verified_email": email if verified else "", "verified_at": gmnow() if verified else "",
        "created_at": gmnow(),
    })


# ---- current user -------------------------------------------------------------------------

def set_current(user: dict | None):
    return _current.set(user)


def reset_current(token) -> None:
    _current.reset(token)


def current_user() -> dict | None:
    return _current.get()


def uid() -> int:
    u = _current.get()
    return int(u["id"]) if u else 0


def can(cap: str) -> bool:
    return user_can(_current.get(), cap)


# ---- sessions -----------------------------------------------------------------------------

def _hash(token: str) -> str:
    return hashlib.sha256((config.SECRET_KEY + ":" + token).encode()).hexdigest()


def create_session(user_id: int) -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    csrf = secrets.token_urlsafe(24)
    db.run("DELETE FROM sessions WHERE expires<?", (int(time.time()),))
    db.insert("sessions", {"token": _hash(token), "user_id": user_id, "csrf": csrf,
                           "expires": int(time.time()) + config.SESSION_DAYS * 86400})
    return token, csrf


def session_user(token: str | None) -> tuple[dict | None, str]:
    if not token:
        return None, ""
    row = db.one("SELECT * FROM sessions WHERE token=? AND expires>?", (_hash(token), int(time.time())))
    if not row:
        return None, ""
    return get_user(row["user_id"]), row["csrf"]


def end_session(token: str | None) -> None:
    if token:
        db.run("DELETE FROM sessions WHERE token=?", (_hash(token),))


def end_user_sessions(user_id: int) -> None:
    db.run("DELETE FROM sessions WHERE user_id=?", (user_id,))


def hmac_hex(message: str, salt: str) -> str:
    return hmac.new((config.SECRET_KEY + salt).encode(), message.encode(), hashlib.sha256).hexdigest()
