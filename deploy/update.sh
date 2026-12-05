#!/usr/bin/env bash
# Install a new Onespace release. Run as root from the NEW extracted release folder:
#   sudo bash deploy/update.sh
# Backs up the database, replaces the code, reinstalls dependencies and restarts.
# Configuration (/etc/onespace) and data (/var/lib/onespace) are kept.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root." >&2; exit 1; }
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP=/opt/onespace
[[ -f /etc/onespace/onespace.env ]] || { echo "Onespace is not installed yet. Run deploy/setup.sh first." >&2; exit 1; }
echo "==> Backing up the database"; /usr/local/bin/onespace-backup
echo "==> Copying the new release"
rsync -a --delete --exclude 'backend/.venv/' --exclude 'backend/data/' --exclude 'backend/.env' \
  --exclude 'frontend/node_modules/' --exclude 'mobile/' --exclude '.git/' --exclude '__pycache__/' "$SRC/" "$APP/"
echo "==> Building the web dashboard"
# Always rebuild: an old build left in place would keep serving the previous screens.
rm -rf "$APP/frontend/dist"
(cd "$APP/frontend" && npm ci --no-audit --no-fund && npm run build)
echo "==> Updating Python dependencies"
"$APP/backend/.venv/bin/pip" install -r "$APP/backend/requirements.txt" -q
install -m 755 "$APP/deploy/onespace-cli" /usr/local/bin/onespace-cli
install -m 755 "$APP/deploy/backup.sh" /usr/local/bin/onespace-backup
install -m 644 "$APP/deploy/onespace.service" /etc/systemd/system/onespace.service
systemctl daemon-reload
systemctl restart onespace
# Uploads: documents can be 10 MB, so nginx must accept at least 12 MB (older installs had 8 MB).
NG=/etc/nginx/sites-available/onespace
if [[ -f $NG ]] && grep -q 'client_max_body_size' "$NG" && ! grep -q 'client_max_body_size 12m' "$NG"; then
  echo "==> Raising the nginx upload limit to 12 MB"
  cp "$NG" "$NG.bak"
  sed -i -E 's/client_max_body_size [0-9]+[mMkK];/client_max_body_size 12m;/' "$NG"
  if nginx -t 2>/dev/null; then systemctl reload nginx; else cp "$NG.bak" "$NG"; echo "nginx check failed; kept the old setting." >&2; fi
fi
for _ in $(seq 1 20); do curl -fsS http://127.0.0.1:8000/api/health && echo && echo "Update complete." && exit 0; sleep 1; done
echo "The API did not come back. See: journalctl -u onespace -n 50 --no-pager" >&2; exit 1
