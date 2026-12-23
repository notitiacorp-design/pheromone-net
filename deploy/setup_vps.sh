#!/usr/bin/env bash
set -euo pipefail

# Idempotent Ubuntu 24.04 VPS setup script for Pheromone-Net
# Usage:
#   sudo REPO_URL="https://github.com/<user>/pheromone-net.git" bash setup_vps.sh
#   (or run directly from an already-cloned /srv/pheromone-net/deploy/setup_vps.sh)

APP_USER="${APP_USER:-pheromone}"
APP_DIR="${APP_DIR:-/srv/pheromone-net}"
REPO_URL="${REPO_URL:-${1:-}}"
LOG_FILE="/var/log/pheromone-scout.log"
SERVICE_DEST="/etc/systemd/system/pheromone-net.service"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Error: run this script as root (e.g. sudo bash deploy/setup_vps.sh)." >&2
  exit 1
fi

echo "==> [1/7] Installing base packages (git, curl, build tools for better-sqlite3)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  git \
  gnupg \
  build-essential \
  python3

echo "==> [2/7] Ensuring Node.js 22+ is installed"
NEED_NODE=0
if ! command -v node >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [[ "${NODE_MAJOR}" -lt 22 ]]; then
    NEED_NODE=1
  fi
fi

if [[ "${NEED_NODE}" -eq 1 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "    Node.js: $(node -v) | npm: $(npm -v)"

echo "==> [3/7] Ensuring system user '${APP_USER}' and directory '${APP_DIR}'"
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --shell /bin/bash "${APP_USER}"
fi
mkdir -p "${APP_DIR}"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"

if [[ -d "${APP_DIR}/.git" ]]; then
  echo "    Existing git repository found in ${APP_DIR}; skipping clone."
  if [[ -n "${REPO_URL}" ]]; then
    sudo -u "${APP_USER}" git -C "${APP_DIR}" pull --ff-only || true
  fi
else
  if [[ -z "${REPO_URL}" ]]; then
    echo "Error: ${APP_DIR} is not a git repo and REPO_URL was not provided." >&2
    echo "Run: sudo REPO_URL=\"https://github.com/<user>/pheromone-net.git\" bash $0" >&2
    exit 1
  fi
  sudo -u "${APP_USER}" git clone "${REPO_URL}" "${APP_DIR}"
fi

echo "==> [4/7] Installing dependencies (npm ci) and preparing .env"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && npm ci"

if [[ ! -f "${APP_DIR}/.env" ]]; then
  sudo -u "${APP_USER}" cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  chmod 600 "${APP_DIR}/.env"
  echo "    Created ${APP_DIR}/.env from .env.example (edit PUBLIC_BASE_URL before launching)."
else
  echo "    Keeping existing ${APP_DIR}/.env untouched."
fi

echo "==> [5/7] Running initial scout pass with timestamped snapshot"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && set -a && source .env && set +a && npm run scout:once -- --snapshot"

echo "==> [6/7] Installing systemd service (${SERVICE_DEST})"
install -m 0644 "${APP_DIR}/deploy/pheromone-net.service" "${SERVICE_DEST}"
systemctl daemon-reload
systemctl enable pheromone-net
systemctl restart pheromone-net
systemctl is-active --quiet pheromone-net && echo "    pheromone-net service is active."

echo "==> [7/7] Installing 6-hour scout cron for '${APP_USER}'"
touch "${LOG_FILE}"
chown "${APP_USER}:${APP_USER}" "${LOG_FILE}"
crontab -u "${APP_USER}" "${APP_DIR}/deploy/pheromone-scout.cron"

cat <<'EOF'

========================================================================
 Pheromone-Net VPS setup complete!
========================================================================

Next steps — Cloudflare Tunnel (HTTPS with zero open inbound ports):

1. Edit /srv/pheromone-net/.env and set your real domain:
     PUBLIC_BASE_URL=https://ton-domaine.com
   Then restart the service:
     sudo systemctl restart pheromone-net

2. Install cloudflared on Ubuntu 24.04 (if not already installed):
     curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
     echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
     sudo apt-get update && sudo apt-get install -y cloudflared

3. Authenticate and route your tunnel to http://127.0.0.1:3000:
     cloudflared tunnel login
     cloudflared tunnel create pheromone-net
     cloudflared tunnel route dns pheromone-net ton-domaine.com
   (Or install a managed token from Cloudflare Zero Trust -> Networks -> Tunnels:
     sudo cloudflared service install <TUNNEL_TOKEN>)

   Config (/etc/cloudflared/config.yml):
     tunnel: <TUNNEL_ID>
     credentials-file: /root/.cloudflared/<TUNNEL_ID>.json
     ingress:
       - hostname: ton-domaine.com
         service: http://127.0.0.1:3000
       - service: http_status:404

4. Recommended Cloudflare WAF Rate Limiting rules (Free tier):
     - POST /api/alerts/signup : max 5 req / min / IP
     - POST /api/report        : max 30 req / 15 min / IP

5. Smoke test:
     curl -fsS http://127.0.0.1:3000/api/index | head -c 200
     curl -fsS https://ton-domaine.com/api/report/weekly.md | head -n 15
========================================================================
EOF
