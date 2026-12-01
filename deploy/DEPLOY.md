# Deploying Onespace to your DigitalOcean droplet

Server: **64.227.171.209** (Ubuntu 22.04 or 24.04, root SSH access).

The kit in this folder installs everything with one command:

| File | What it does |
|---|---|
| `setup.sh` | First install: packages, service user, Python environment, config, systemd service, nginx, firewall, optional HTTPS, daily backups |
| `update.sh` | Installs a newer release (backs up first, keeps config and data) |
| `backup.sh` | Safe online database backup (installed as `onespace-backup`, runs daily at 02:17, keeps 14 days) |
| `onespace-cli` | Command-line tools with the server's config (`onespace-cli list-users`, `create-admin`, `tick`) |
| `onespace.service` | systemd unit: one Uvicorn worker on 127.0.0.1:8000, restarts automatically, runs as the unprivileged `onespace` user |
| `nginx-onespace.conf` | Public web server on port 80 (and 443 after HTTPS), forwards to the API, 8 MB upload limit |

What ends up where on the server:

```
/opt/onespace/            application code (replaced on every update)
/etc/onespace/onespace.env configuration and secrets (kept)
/var/lib/onespace/        SQLite database, including uploaded photos and screenshots (kept)
/var/backups/onespace/    daily backups
```

---

## Step 1 — Get the project onto the server

**Option A — from GitHub (easiest).** On the server:

```bash
ssh root@64.227.171.209
apt-get update && apt-get install -y git
cd /root && git clone https://github.com/mindstory-webteam/onespace.git onespace-app
```

The repository does not contain the built web dashboard, so `setup.sh` installs Node.js 20 and builds it automatically (adds about 2 minutes). Then skip to step 2 and leave out the `unzip` lines.

**Option B — upload the zip from your Windows PC.**

Open **PowerShell** in the folder where you downloaded `onespace-app-0.4.0-deploy.zip`:

```powershell
scp .\onespace-app-0.4.0-deploy.zip root@64.227.171.209:/root/
ssh root@64.227.171.209
```

(First connection asks to trust the server: type `yes`. Use your droplet password or SSH key.)

## Step 2 — Install (on the server)

```bash
apt-get update && apt-get install -y unzip
cd /root && unzip -o onespace-app-0.4.0-deploy.zip
cd onespace-app
sudo bash deploy/setup.sh --admin-email web@mindstory.in --admin-name "Mindstory Admin"
```

It takes 2–4 minutes. At the end it prints the addresses:

* Web dashboard: **http://64.227.171.209**
* API health: http://64.227.171.209/api/health → `{"ok":true,"version":"0.4.0"}`
* API docs: http://64.227.171.209/api/docs

## Step 3 — First sign-in

Open http://64.227.171.209, enter `web@mindstory.in`, then read the code on the server:

```bash
tail -n 5 /var/lib/onespace/mail.log
```

Codes go to this log until email is configured (step 4).

<<<<<<< HEAD
## Step 4 — Send real emails

**DigitalOcean blocks SMTP ports 25, 465 and 587 on every Droplet**, so Zoho Mail SMTP times out (`Email to … failed via smtp: timed out` in the log). Send through an email API over HTTPS instead. Until email works, every code is still written to the server: `tail -n 8 /var/lib/onespace/mail.log`.

### Option A — Brevo (quickest)

1. Create a free account at brevo.com.
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: `web@mindstory.in`, then confirm the code Brevo emails you. (For best inbox delivery also authenticate the domain there; Brevo shows DNS records to add in Hostinger.)
3. **SMTP & API → API keys → Generate a new API key**, copy it.
4. On the server, `nano /etc/onespace/onespace.env` and set:

```
EMAIL_PROVIDER=brevo
EMAIL_API_KEY=xkeysib-your-key
EMAIL_FROM="Onespace <web@mindstory.in>"
```

### Option B — Zoho ZeptoMail (Zoho's service for app emails)

1. Sign up at zoho.com/zeptomail with your Zoho account.
2. Add and verify the domain `mindstory.in` (add the SPF / DKIM records it shows in Hostinger DNS).
3. **Mail Agents → your agent → SMTP/API → API → copy the Send Mail token**.
4. In `/etc/onespace/onespace.env`:

```
EMAIL_PROVIDER=zeptomail
EMAIL_API_KEY=Zoho-enczapikey your-token
EMAIL_FROM="Onespace <web@mindstory.in>"
```

If the ZeptoMail page shows a different API host for your account (for example an India data centre address), also set `EMAIL_API_URL=https://<that host>/v1.1/email`.

### Then

```bash
systemctl restart onespace
onespace-cli test-email --to web@mindstory.in
```

`Sent.` means it works. Otherwise the reason is printed (for example `HTTP 401` = wrong key, sender not verified = finish step 2).

Option C: ask DigitalOcean support to unblock SMTP for your account (not guaranteed). If they do, set `EMAIL_PROVIDER=smtp` with `SMTP_HOST=smtppro.zoho.in`, `SMTP_PORT=465`, `SMTP_SECURITY=ssl`, `SMTP_USERNAME=web@mindstory.in` and a Zoho app password in `SMTP_PASSWORD`.
=======
## Step 4 — Send real emails (Zoho)

1. In Zoho: **Accounts → Security → App Passwords → Generate**, name it “Onespace”, copy the password.
2. On the server: `nano /etc/onespace/onespace.env` and set:

```
SMTP_HOST=smtppro.zoho.in
SMTP_PORT=465
SMTP_SECURITY=ssl
SMTP_USERNAME=web@mindstory.in
SMTP_PASSWORD=the-app-password
SMTP_FROM="Onespace <web@mindstory.in>"
```

3. Save (Ctrl+O, Enter, Ctrl+X), then `systemctl restart onespace`.

If Zoho rejects the login, try `smtp.zoho.in` (personal / free accounts) or `.com` instead of `.in` if your Zoho account is in the US data centre. DigitalOcean may block outgoing mail ports on new accounts; if mails never arrive and `journalctl -u onespace` shows a timeout, open a DigitalOcean support ticket to unblock SMTP, or use port 587 with `SMTP_SECURITY=starttls`.
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072

## Step 5 — HTTPS with your own domain (recommended, required for app-store builds)

Phones, browsers and app stores expect HTTPS. Use a subdomain such as `onespace.mindstory.in`:

1. Where your domain's DNS is managed, add an **A record**: name `onespace`, value `64.227.171.209`.
2. Wait until it resolves (check: `ping onespace.mindstory.in` shows 64.227.171.209), then on the server:

```bash
cd /root/onespace-app
sudo bash deploy/setup.sh --domain onespace.mindstory.in --admin-email web@mindstory.in
```

This gets a free Let's Encrypt certificate, redirects HTTP to HTTPS, renews automatically and switches session cookies to secure. Your site is then **https://onespace.mindstory.in**.

## Step 6 — Point the mobile app at the server

* Quick test in Expo Go: in `mobile/.env` set `EXPO_PUBLIC_API_URL=http://64.227.171.209`, run `npx expo start`. Or, in the app, tap **Server · Change** on the sign-in screen and enter the address.
* Store builds (APK / App Store): set `EXPO_PUBLIC_API_URL` in `mobile/eas.json` to your **https://** domain from step 5, then follow `mobile/README.md` sections 6–7. Release builds refuse plain `http://` addresses.

## Daily operations

| Task | Command |
|---|---|
| Status | `systemctl status onespace` |
| Live logs | `journalctl -u onespace -f` |
| Restart after config change | `systemctl restart onespace` |
| List accounts | `onespace-cli list-users` |
| Add / promote an administrator | `onespace-cli create-admin --email name@company.com --name "Name"` |
| Run scheduled jobs now | `onespace-cli tick` |
| Backup now | `onespace-backup` |
| nginx check / reload | `nginx -t && systemctl reload nginx` |

## Updating to a new release

From GitHub:

```bash
cd /root/onespace-app && git pull && sudo bash deploy/update.sh
```

From a zip:

```powershell
scp .\onespace-app-NEW-deploy.zip root@64.227.171.209:/root/
```

```bash
cd /root && rm -rf onespace-app && unzip -o onespace-app-NEW-deploy.zip
cd onespace-app && sudo bash deploy/update.sh
```

`update.sh` backs up the database, replaces the code, reinstalls dependencies and restarts. Configuration and data are kept.

## Restoring a backup

```bash
systemctl stop onespace
cp /var/lib/onespace/onespace.sqlite3 /root/onespace-before-restore.sqlite3
rm -f /var/lib/onespace/onespace.sqlite3-wal /var/lib/onespace/onespace.sqlite3-shm
gunzip -c /var/backups/onespace/onespace-YYYYMMDD-HHMMSS.sqlite3.gz > /var/lib/onespace/onespace.sqlite3
chown onespace:onespace /var/lib/onespace/onespace.sqlite3
systemctl start onespace
```

Keep `/etc/onespace/onespace.env` with the backups: the `ONESPACE_SECRET_KEY` in it is needed to read saved integration tokens. A copy is written to `/var/backups/onespace/onespace.env.backup`. For off-server copies, enable DigitalOcean droplet backups or download the folder now and then (`scp -r root@64.227.171.209:/var/backups/onespace .`).

## Security checklist

* Prefer SSH keys over the root password; then set `PasswordAuthentication no` in `/etc/ssh/sshd_config` and `systemctl restart ssh`.
* The firewall allows only SSH (22), HTTP (80) and HTTPS (443). The API itself listens only on 127.0.0.1.
* Keep Ubuntu patched: `apt-get update && apt-get upgrade -y` (or enable unattended-upgrades).
* Never share `/etc/onespace/onespace.env`.

## Troubleshooting

| Symptom | Check |
|---|---|
| Browser can't open the IP | `systemctl status nginx`, `ufw status`, and the DigitalOcean Cloud Firewall (if you use one) must allow 80/443 |
| “502 Bad Gateway” | The API is down: `journalctl -u onespace -n 50 --no-pager` |
<<<<<<< HEAD
| No sign-in code email | `journalctl -u onespace -n 30` shows the reason; the code is also in `tail -n 8 /var/lib/onespace/mail.log`. On DigitalOcean use Brevo or ZeptoMail (step 4) |
=======
| No sign-in code email | `tail /var/lib/onespace/mail.log` (no SMTP yet) or the SMTP settings in step 4 |
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
| Web sign-in loops back to login over HTTPS | `ONESPACE_COOKIE_SECURE=1` must be set (done automatically with `--domain`) |
| Web sign-in fails on plain HTTP | `ONESPACE_COOKIE_SECURE` must be `0` while there is no HTTPS |
| certbot fails | The A record must point to 64.227.171.209 and port 80 must be open; retry `certbot --nginx -d your.domain --redirect` |
| Upload “413 Request Entity Too Large” | Uploads over 8 MB are refused by nginx; the API limits are 2 MB (photo) and 5 MB (screenshot) |
