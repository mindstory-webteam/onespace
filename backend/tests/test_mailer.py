"""Email delivery: HTTPS API providers, SMTP and the mail.log fallback."""
from app import config, mailer


class FakeResponse:
    def __init__(self, status, text=""):
        self.status_code, self.text = status, text


def use(monkeypatch, **values):
    for k, v in values.items():
        monkeypatch.setattr(config, k, v)


def log_text():
    return config.MAIL_LOG.read_text(encoding="utf-8") if config.MAIL_LOG.exists() else ""


def test_zeptomail_request(monkeypatch):
    seen = {}
    def fake_post(url, json, headers, timeout):
        seen.update(url=url, json=json, headers=headers)
        return FakeResponse(200, '{"message":"OK"}')
    monkeypatch.setattr(mailer.httpx, "post", fake_post)
    use(monkeypatch, EMAIL_PROVIDER="zeptomail", EMAIL_API_KEY="abc123", EMAIL_API_URL="", EMAIL_FROM="Onespace <web@agency.test>")
    assert mailer.send("client@example.test", "Code", "123456") is True
    assert seen["url"] == "https://api.zeptomail.com/v1.1/email"
    assert seen["headers"]["Authorization"] == "Zoho-enczapikey abc123"
    assert seen["json"]["from"] == {"address": "web@agency.test", "name": "Onespace"}
    assert seen["json"]["to"] == [{"email_address": {"address": "client@example.test"}}]
    assert seen["json"]["textbody"] == "123456"


def test_zeptomail_key_with_prefix_is_not_doubled(monkeypatch):
    seen = {}
    monkeypatch.setattr(mailer.httpx, "post", lambda url, json, headers, timeout: seen.update(h=headers) or FakeResponse(200))
    use(monkeypatch, EMAIL_PROVIDER="zeptomail", EMAIL_API_KEY="Zoho-enczapikey xyz", EMAIL_API_URL="https://api.zeptomail.in/v1.1/email", EMAIL_FROM="web@agency.test")
    assert mailer.send("a@example.test", "S", "B")
    assert seen["h"]["Authorization"] == "Zoho-enczapikey xyz"


def test_brevo_request(monkeypatch):
    seen = {}
    def fake_post(url, json, headers, timeout):
        seen.update(url=url, json=json, headers=headers)
        return FakeResponse(201, '{"messageId":"x"}')
    monkeypatch.setattr(mailer.httpx, "post", fake_post)
    use(monkeypatch, EMAIL_PROVIDER="brevo", EMAIL_API_KEY="k", EMAIL_API_URL="", EMAIL_FROM="Onespace <web@agency.test>")
    assert mailer.send("c@example.test", "Hello", "Line <1> & 2")
    assert seen["url"] == "https://api.brevo.com/v3/smtp/email"
    assert seen["headers"]["api-key"] == "k"
    assert seen["json"]["sender"] == {"email": "web@agency.test", "name": "Onespace"}
    assert seen["json"]["textContent"] == "Line <1> & 2"
    assert "&lt;1&gt; &amp; 2" in seen["json"]["htmlContent"]


def test_failed_api_send_is_written_to_mail_log(monkeypatch):
    monkeypatch.setattr(mailer.httpx, "post", lambda *a, **k: FakeResponse(401, '{"error":"invalid key"}'))
    use(monkeypatch, EMAIL_PROVIDER="zeptomail", EMAIL_API_KEY="bad", EMAIL_API_URL="", EMAIL_FROM="web@agency.test")
    assert mailer.send("owner@agency.test", "Your Onespace sign-in code", "Code 654321") is False
    text = log_text()
    assert "NOT DELIVERED via zeptomail: HTTP 401" in text and "Code 654321" in text


def test_blocked_smtp_is_written_to_mail_log(monkeypatch):
    def blocked(*a, **k):
        raise TimeoutError("timed out")
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", blocked)
    use(monkeypatch, EMAIL_PROVIDER="smtp", SMTP_HOST="smtp.example.test", SMTP_PORT=465, SMTP_SECURITY="ssl", EMAIL_FROM="web@agency.test")
    assert mailer.send("owner@agency.test", "Code", "Code 111222") is False
    assert "NOT DELIVERED via smtp: timed out" in log_text() and "Code 111222" in log_text()


def test_missing_key_fails_safely(monkeypatch):
    use(monkeypatch, EMAIL_PROVIDER="brevo", EMAIL_API_KEY="", EMAIL_FROM="web@agency.test")
    assert mailer.send("x@example.test", "S", "Code 999000") is False
    assert "EMAIL_API_KEY is empty" in log_text()
