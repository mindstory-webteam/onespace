#!/usr/bin/env bash
# Onespace — one-command server installer for Ubuntu 22.04 / 24.04 (DigitalOcean droplet).
#
# Run as root from the extracted project folder:
#   sudo bash deploy/setup.sh --admin-email you@company.com [--domain onespace.example.com]
#
# Without --domain the app is served over plain HTTP on the server IP (fine for a first
# test and for Expo Go). With --domain it gets a free Let's Encrypt HTTPS certificate,
# which store builds of the mobile app need.
# Safe to run again: existing configuration and data are kept.
set -euo pipefail

DOMAIN=""; ADMIN_EMAIL=""; ADMIN_NAME="Administrator"; CERT_EMAIL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-name) ADMIN_NAME="${2:-}"; shift 2 ;;
    --cert-email) CERT_EMAIL="${2:-}"; shift 2 ;;
    -h|--help) sed -n 2,12p "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

[[ $EUID -eq 0 ]] || { echo "Run as root (sudo bash deploy/setup.sh ...)." >&2; exit 1; }
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ -f "$SRC/backend/app/main.py" ]] || { echo "Run this from the extracted onespace-app folder." >&2; exit 1; }

APP=/opt/onespace; DATA=/var/lib/onespace; ENVDIR=/etc/onespace; ENVFILE=$ENVDIR/onespace.env; BACKUPS=/var/backups/onespace
step() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

step "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y python3 python3-venv python3-pip nginx ufw rsync curl ca-certificates
[[ -n "$DOMAIN" ]] && apt-get install -y certbot python3-certbot-nginx
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' || { echo "Python 3.10+ is required (use Ubuntu 22.04 or newer)." >&2; exit 1; }

step "Creating the onespace service user and folders"
id onespace &>/dev/null || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin onespace
install -d -o onespace -g onespace -m 750 "$DATA"
install -d -o root -g onespace -m 750 "$ENVDIR"
install -d -o root -g root -m 700 "$BACKUPS"
install -d -m 755 "$APP"

step "Copying the application to $APP"
rsync -a --delete \
  --exclude 'backend/.venv/' --exclude 'backend/data/' --exclude 'backend/.env' \
  --exclude 'frontend/node_modules/' --exclude 'mobile/' --exclude '.git/' --exclude '__pycache__/' \
  "$SRC/" "$APP/"

if [[ ! -f "$APP/frontend/dist/index.html" ]]; then
  step "Building the web dashboard (frontend/dist was not included)"
  if ! command -v node &>/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  fi
  (cd "$APP/frontend" && npm ci --no-audit --no-fund && npm run build)
fi

step "Installing Python dependencies"
[[ -x "$APP/backend/.venv/bin/python" ]] || python3 -m venv "$APP/backend/.venv"
"$APP/backend/.venv/bin/pip" install --upgrade pip -q
"$APP/backend/.venv/bin/pip" install -r "$APP/backend/requirements.txt" -q

if [[ ! -f "$ENVFILE" ]]; then
  step "Writing configuration to $ENVFILE"
  SECRET="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  cat > "$ENVFILE" <<CONF
# Onespace configuration. After editing: systemctl restart onespace
ONESPACE_DATA_DIR=$DATA
ONESPACE_SECRET_KEY=$SECRET
ONESPACE_ADMIN_EMAIL=${ADMIN_EMAIL:-admin@onespace.local}
ONESPACE_ADMIN_NAME="$ADMIN_NAME"
<<<<<<< HEAD
# 1 when the site is served over HTTPS (set automatically once a certificate is issued)
ONESPACE_COOKIE_SECURE=0
ONESPACE_CORS_ORIGINS=
ONESPACE_TICK_SECONDS=3600

# Email. DigitalOcean blocks SMTP ports 25/465/587 on Droplets, so use an HTTPS email API:
#   EMAIL_PROVIDER=brevo      EMAIL_API_KEY = Brevo API key (brevo.com, free plan available)
#   EMAIL_PROVIDER=zeptomail  EMAIL_API_KEY = Zoho ZeptoMail Send Mail token
#   EMAIL_PROVIDER=smtp       uses the SMTP_* lines (only where SMTP ports are open)
# Empty = codes are written to $DATA/mail.log. Failed emails are always copied there too.
# Test with:  onespace-cli test-email --to you@company.com
EMAIL_PROVIDER=
EMAIL_API_KEY=
EMAIL_FROM="Onespace <you@yourcompany.com>"
=======
# 1 when the site is served over HTTPS (set automatically when --domain is used)
ONESPACE_COOKIE_SECURE=$([[ -n "$DOMAIN" ]] && echo 1 || echo 0)
ONESPACE_CORS_ORIGINS=
ONESPACE_TICK_SECONDS=3600

# Email. Until SMTP_HOST is set, sign-in codes are written to $DATA/mail.log
# Zoho Mail (India): host smtppro.zoho.in, port 465, security ssl, an app-specific password.
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
SMTP_HOST=
SMTP_PORT=465
SMTP_SECURITY=ssl
SMTP_USERNAME=
SMTP_PASSWORD=
<<<<<<< HEAD
CONF
else
  step "Keeping existing configuration in $ENVFILE"
=======
SMTP_FROM="Onespace <you@yourcompany.com>"
CONF
else
  step "Keeping existing configuration in $ENVFILE"
  if [[ -n "$DOMAIN" ]]; then sed -i 's/^ONESPACE_COOKIE_SECURE=.*/ONESPACE_COOKIE_SECURE=1/' "$ENVFILE"; fi
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
fi
chown root:onespace "$ENVFILE"; chmod 640 "$ENVFILE"

step "Installing the onespace-cli helper and backup job"
install -m 755 "$APP/deploy/onespace-cli" /usr/local/bin/onespace-cli
install -m 755 "$APP/deploy/backup.sh" /usr/local/bin/onespace-backup
echo "17 2 * * * root /usr/local/bin/onespace-backup >/dev/null 2>&1" > /etc/cron.d/onespace-backup

step "Installing the systemd service"
install -m 644 "$APP/deploy/onespace.service" /etc/systemd/system/onespace.service
systemctl daemon-reload
systemctl enable onespace >/dev/null
systemctl restart onespace

step "Configuring nginx"
sed "s/__SERVER_NAME__/${DOMAIN:-_}/" "$APP/deploy/nginx-onespace.conf" > /etc/nginx/sites-available/onespace
# Servers without IPv6 cannot open [::]:80, so drop that line there.
[[ -e /proc/net/if_inet6 ]] || sed -i '/listen \[::\]/d' /etc/nginx/sites-available/onespace
ln -sf /etc/nginx/sites-available/onespace /etc/nginx/sites-enabled/onespace
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx >/dev/null
systemctl reload nginx || systemctl restart nginx

step "Configuring the firewall (SSH, HTTP, HTTPS)"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null

if [[ -n "$DOMAIN" ]]; then
  step "Requesting an HTTPS certificate for $DOMAIN"
  IP="$(curl -fsS4 https://api.ipify.org || true)"
  RESOLVED="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)"
  if [[ -n "$IP" && "$RESOLVED" != "$IP" ]]; then
    echo "WARNING: $DOMAIN points to '${RESOLVED:-nothing}', not this server ($IP)."
    echo "Add a DNS A record $DOMAIN -> $IP, wait a few minutes, then run: certbot --nginx -d $DOMAIN --redirect"
  else
    CONTACT="${CERT_EMAIL:-$ADMIN_EMAIL}"
    if [[ -n "$CONTACT" ]]; then ACCOUNT=(-m "$CONTACT"); else ACCOUNT=(--register-unsafely-without-email); fi
<<<<<<< HEAD
    if certbot --nginx -d "$DOMAIN" --redirect --non-interactive --agree-tos "${ACCOUNT[@]}"; then
      # Secure cookies only once HTTPS really works; over plain HTTP browsers would drop them.
      sed -i 's/^ONESPACE_COOKIE_SECURE=.*/ONESPACE_COOKIE_SECURE=1/' "$ENVFILE"
      systemctl restart onespace
    else
      echo "WARNING: certbot could not issue a certificate. The site stays on HTTP; fix the cause above and run this script again."
    fi
=======
    certbot --nginx -d "$DOMAIN" --redirect --non-interactive --agree-tos "${ACCOUNT[@]}"
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
  fi
fi

step "Checking the API"
for _ in $(seq 1 20); do curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break; sleep 1; done
if curl -fsS http://127.0.0.1:8000/api/health; then echo; else
  echo "The API did not start. See: journalctl -u onespace -n 50 --no-pager" >&2; exit 1; fi

if [[ -n "$ADMIN_EMAIL" ]]; then onespace-cli create-admin --email "$ADMIN_EMAIL" --name "$ADMIN_NAME" || true; fi

PUBLIC_IP="$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
URL="http://$PUBLIC_IP"; [[ -n "$DOMAIN" && -d "/etc/letsencrypt/live/$DOMAIN" ]] && URL="https://$DOMAIN"
cat <<DONE

Onespace is running.
  Web dashboard:   $URL
  API health:      $URL/api/health
  API docs:        $URL/api/docs
  Mobile app:      set EXPO_PUBLIC_API_URL=$URL (or tap "Server · Change" on the sign-in screen)

Sign in with: $(grep '^ONESPACE_ADMIN_EMAIL=' "$ENVFILE" | cut -d= -f2)
<<<<<<< HEAD
Until email is configured, read the code with:  tail -n 8 $DATA/mail.log
Configure email:  nano $ENVFILE   then   systemctl restart onespace
Test email:       onespace-cli test-email --to you@company.com
=======
Until SMTP is configured, read the code with:  tail -n 5 $DATA/mail.log
Configure email:  nano $ENVFILE   then   systemctl restart onespace
>>>>>>> daa40cdce075c66eaf0a823e7c6a22276621e072
Logs:             journalctl -u onespace -f
DONE
