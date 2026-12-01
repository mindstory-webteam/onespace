"""Outgoing email. With SMTP configured, mail is sent; otherwise it is printed to the
console and appended to data/mail.log so sign-in codes work on a local machine."""
import datetime as dt
import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import parseaddr

from . import config

log = logging.getLogger("onespace.mail")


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
