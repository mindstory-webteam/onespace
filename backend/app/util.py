"""Small helpers that mirror the WordPress functions the plugin relied on."""
import datetime as dt
import hashlib
import json
import re
from urllib.parse import urlparse


class ApiError(Exception):
    """An error returned to the browser as {"code", "message", "data": {"status"}}."""

    def __init__(self, message: str, status: int = 422, code: str = "invalid"):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


class KeepChanges(ApiError):
    """An error whose database changes must still be committed (e.g. failed-attempt counters)."""


def err(message: str, status: int = 422) -> ApiError:
    return ApiError(message, status)


def denied() -> ApiError:
    return ApiError("You do not have permission for this action.", 403, "forbidden")


def empty(v) -> bool:
    """PHP empty(): null, false, 0, '0', '', [] and {} are empty."""
    return v is None or v is False or v == 0 or v == "" or v == "0" or v == [] or v == {}


def jenc(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def gmnow() -> str:
    """gmdate('Y-m-d H:i:s')"""
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def iso_now() -> str:
    """gmdate('c')"""
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S+00:00")


def valid_date(v):
    """Return v if it is a real YYYY-MM-DD date, None when blank, False when invalid."""
    if v is None or v == "" or v is False:
        return None
    v = str(v)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return False
    try:
        dt.date.fromisoformat(v)
    except ValueError:
        return False
    return v


def add_days(day: str, n: int) -> str:
    return (dt.date.fromisoformat(day) + dt.timedelta(days=n)).isoformat()


_TAGS = re.compile(r"<[^>]*>")


def text(v) -> str:
    """sanitize_text_field: strip tags, collapse whitespace and line breaks, trim."""
    if v is None or isinstance(v, (dict, list)):
        return ""
    s = _TAGS.sub("", str(v))
    s = re.sub(r"[\r\n\t ]+", " ", s)
    return s.strip()


def textarea(v) -> str:
    """sanitize_textarea_field: strip tags, keep line breaks, trim."""
    if v is None or isinstance(v, (dict, list)):
        return ""
    s = _TAGS.sub("", str(v)).replace("\r\n", "\n")
    return s.strip()


def key(v) -> str:
    """sanitize_key"""
    return re.sub(r"[^a-z0-9_\-]", "", str(v or "").lower())


def absint(v) -> int:
    try:
        return abs(int(float(v)))
    except (TypeError, ValueError):
        return 0


def to_int(v, default=0) -> int:
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return default


def is_numeric(v) -> bool:
    if isinstance(v, bool):
        return False
    if isinstance(v, (int, float)):
        return True
    try:
        float(str(v).strip())
        return str(v).strip() != ""
    except ValueError:
        return False


_EMAIL = re.compile(r"^[A-Za-z0-9._%+\-']+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")


def sanitize_email(v) -> str:
    return re.sub(r"[^A-Za-z0-9._%+\-'@]", "", str(v or "").strip())


def is_email(v) -> bool:
    return bool(v) and bool(_EMAIL.match(str(v)))


def https_url(v) -> str:
    """esc_url_raw($v, ['https']): the URL if it is a well-formed https URL, else ''."""
    s = str(v or "").strip()
    if not s:
        return ""
    try:
        p = urlparse(s)
    except ValueError:
        return ""
    if p.scheme.lower() != "https" or not p.netloc or " " in s:
        return ""
    return s


def boolval(v) -> bool:
    """filter_var($v, FILTER_VALIDATE_BOOLEAN)"""
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ("1", "true", "on", "yes")
