<<<<<<< HEAD
"""Outgoing email.

EMAIL_PROVIDER chooses how mail leaves the server:
  smtp       SMTP_HOST / SMTP_PORT / SMTP_SECURITY / SMTP_USERNAME / SMTP_PASSWORD
  zeptomail  Zoho ZeptoMail email API over HTTPS (EMAIL_API_KEY = the Send Mail token)
  brevo      Brevo transactional email API over HTTPS (EMAIL_API_KEY = the API key)
  log        nothing is sent; messages go to the console and data/mail.log
The API providers use port 443, so they work where SMTP ports are blocked
(DigitalOcean blocks 25, 465 and 587 on every Droplet).

If sending fails, the message is also written to data/mail.log (readable only on the
server) so an administrator can still read a sign-in code while email is being fixed.
"""
=======
"""Outgoing email. With SMTP configured, mail is sent; otherwise it is printed to the
console and appended to data/mail.log so sign-in codes work on a local machine."""
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
import datetime as dt
import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import parseaddr

<<<<<<< HEAD
import httpx

=======
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
from . import config

log = logging.getLogger("onespace.mail")

<<<<<<< HEAD
API_URLS = {
    "zeptomail": "https://api.zeptomail.com/v1.1/email",
    "brevo": "https://api.brevo.com/v3/smtp/email",
}


def _write_log(to: str, subject: str, body: str, note: str) -> None:
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    block = f"\n{'=' * 64}\n[{stamp}] EMAIL ({note})\nTo: {to}\nSubject: {subject}\n\n{body}\n{'=' * 64}\n"
    print(block, flush=True)
    try:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        with open(config.MAIL_LOG, "a", encoding="utf-8") as fh:
            fh.write(block)
    except OSError:
        pass


def _sender() -> tuple[str, str]:
    name, address = parseaddr(config.EMAIL_FROM)
    return name or "Onespace", address


def _send_smtp(to: str, subject: str, body: str) -> None:
    msg = EmailMessage()
    msg["From"] = config.EMAIL_FROM
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    if config.SMTP_SECURITY == "ssl":
        server = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ssl.create_default_context(), timeout=20)
    else:
        server = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20)
        if config.SMTP_SECURITY == "starttls":
            server.starttls(context=ssl.create_default_context())
    with server:
        if config.SMTP_USERNAME:
            server.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
        server.send_message(msg, from_addr=_sender()[1] or None)


def _send_api(provider: str, to: str, subject: str, body: str) -> None:
    if not config.EMAIL_API_KEY:
        raise RuntimeError("EMAIL_API_KEY is empty")
    name, address = _sender()
    if not address:
        raise RuntimeError("EMAIL_FROM has no email address")
    url = config.EMAIL_API_URL or API_URLS[provider]
    if provider == "zeptomail":
        key = config.EMAIL_API_KEY
        # Accept the token with or without the "Zoho-enczapikey " prefix shown in ZeptoMail.
        if not key.lower().startswith("zoho-enczapikey"):
            key = "Zoho-enczapikey " + key
        headers = {"Authorization": key}
        payload = {"from": {"address": address, "name": name}, "to": [{"email_address": {"address": to}}],
                   "subject": subject, "textbody": body}
    else:  # brevo
        headers = {"api-key": config.EMAIL_API_KEY}
        payload = {"sender": {"email": address, "name": name}, "to": [{"email": to}], "subject": subject,
                   "textContent": body, "htmlContent": "<pre style=\"font-family:inherit;white-space:pre-wrap\">"
                   + body.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") + "</pre>"}
    headers |= {"Accept": "application/json", "Content-Type": "application/json"}
    res = httpx.post(url, json=payload, headers=headers, timeout=20)
    if res.status_code >= 300:
        raise RuntimeError(f"HTTP {res.status_code}: {res.text[:300]}")


def send(to: str, subject: str, body: str) -> bool:
    provider = config.EMAIL_PROVIDER
    if provider == "log":
        _write_log(to, subject, body, "not sent: email is not configured")
        return True
    try:
        if provider == "smtp":
            if not config.SMTP_HOST:
                raise RuntimeError("SMTP_HOST is empty")
            _send_smtp(to, subject, body)
        elif provider in API_URLS:
            _send_api(provider, to, subject, body)
        else:
            raise RuntimeError(f"unknown EMAIL_PROVIDER '{provider}'")
        return True
    except Exception as exc:  # noqa: BLE001 - any failure means "not handed off"
        log.warning("Email to %s failed via %s: %s", to, provider, exc)
        _write_log(to, subject, body, f"NOT DELIVERED via {provider}: {exc}")
        return False


def check() -> str:
    """Human-readable description of the current email setup (used by the CLI)."""
    p = config.EMAIL_PROVIDER
    if p == "smtp":
        return f"smtp {config.SMTP_HOST}:{config.SMTP_PORT} ({config.SMTP_SECURITY}) as {config.SMTP_USERNAME or 'no login'}"
    if p in API_URLS:
        return f"{p} API {config.EMAIL_API_URL or API_URLS[p]} from {config.EMAIL_FROM} (key {'set' if config.EMAIL_API_KEY else 'MISSING'})"
    return f"{p}: messages are written to {config.MAIL_LOG}"
=======

def send(to: str, subject: str, body: str) -> bool:
    if not config.SMTP_HOST:
        stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        block = (f"\n{'=' * 64}\n[{stamp}] EMAIL (not sent: SMTP_HOST is empty)\n"
                 f"To: {to}\nSubject: {subject}\n\n{body}\n{'=' * 64}\n")
        print(block, flush=True)
        try:
            config.DATA_DIR.mkdir(parents=True, exist_ok=True)
            with open(config.MAIL_LOG, "a", encoding="utf-8") as fh:
                fh.write(block)
        except OSError:
            pass
        return True
    msg = EmailMessage()
    msg["From"] = config.SMTP_FROM
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    try:
        if config.SMTP_SECURITY == "ssl":
            server = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ssl.create_default_context(), timeout=20)
        else:
            server = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20)
            if config.SMTP_SECURITY == "starttls":
                server.starttls(context=ssl.create_default_context())
        with server:
            if config.SMTP_USERNAME:
                server.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
            server.send_message(msg, from_addr=parseaddr(config.SMTP_FROM)[1] or None)
        return True
    except Exception as exc:  # noqa: BLE001 - any SMTP failure means "not handed off"
        log.warning("Email to %s failed: %s", to, exc)
        return False
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
