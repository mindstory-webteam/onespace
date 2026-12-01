"""Runtime configuration, read from environment variables (and backend/.env)."""
import os
from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:  # python-dotenv is optional
    pass

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


def _path(value: str) -> Path:
    p = Path(value)
    return p if p.is_absolute() else (BACKEND_DIR / p).resolve()


DATA_DIR = _path(os.getenv("ONESPACE_DATA_DIR", "./data"))
DB_PATH = Path(os.getenv("ONESPACE_DB_PATH", str(DATA_DIR / "onespace.sqlite3")))
MAIL_LOG = DATA_DIR / "mail.log"
PLACEHOLDER_SECRET = "change-me-to-a-long-random-string"


def _secret_key() -> str:
    """Use ONESPACE_SECRET_KEY, or create and keep a random key in DATA_DIR/secret.key."""
    value = os.getenv("ONESPACE_SECRET_KEY", "").strip()
    if value and value != PLACEHOLDER_SECRET:
        return value
    path = DATA_DIR / "secret.key"
    if path.exists() and path.read_text().strip():
        return path.read_text().strip()
    import secrets
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    value = secrets.token_hex(32)
    path.write_text(value)
    try:
        path.chmod(0o600)
    except OSError:
        pass
    return value


SECRET_KEY = _secret_key()
ADMIN_EMAIL = os.getenv("ONESPACE_ADMIN_EMAIL", "admin@onespace.local").strip().lower()
ADMIN_NAME = os.getenv("ONESPACE_ADMIN_NAME", "Administrator").strip() or "Administrator"

SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587") or 587)
SMTP_USERNAME = os.getenv("SMTP_USERNAME", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "Onespace <no-reply@onespace.local>")
SMTP_SECURITY = os.getenv("SMTP_SECURITY", "starttls").strip().lower()

# How email is sent: "smtp", "zeptomail" (Zoho ZeptoMail API), "brevo" (Brevo API) or "log"
# (write to data/mail.log only). Empty = "smtp" when SMTP_HOST is set, otherwise "log".
# The API providers use HTTPS (port 443), which works on hosts that block SMTP ports,
# such as DigitalOcean Droplets.
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "").strip().lower() or ("smtp" if SMTP_HOST else "log")
EMAIL_API_KEY = os.getenv("EMAIL_API_KEY", "").strip()
EMAIL_API_URL = os.getenv("EMAIL_API_URL", "").strip()
EMAIL_FROM = os.getenv("EMAIL_FROM", "").strip() or SMTP_FROM

# Demo sign-in: the 6-digit code is returned by /api/auth/request and shown on the login
# screen instead of being emailed, and unknown emails get a clear error. Codes still expire
# after 10 minutes and are rate limited. Anyone who knows a registered email can sign in
# while this is on, so use it only for demos and testing.
DEMO_OTP = os.getenv("ONESPACE_DEMO_OTP", "0").strip().lower() in ("1", "true", "yes", "on")

COOKIE_SECURE = os.getenv("ONESPACE_COOKIE_SECURE", "0") in ("1", "true", "yes")
CORS_ORIGINS = [o.strip() for o in os.getenv("ONESPACE_CORS_ORIGINS", "").split(",") if o.strip()]
TICK_SECONDS = int(os.getenv("ONESPACE_TICK_SECONDS", "3600") or 0)
FRONTEND_DIST = _path(os.getenv("ONESPACE_FRONTEND_DIST", str(ROOT_DIR / "frontend" / "dist")))
SESSION_DAYS = 14
