# Déploiement VPS (Ubuntu 24.04 + systemd + Cloudflare Tunnel)

## 1. Installation sur `/srv/pheromone-net`
```bash
sudo useradd --system --create-home --shell /bin/bash pheromone || true
sudo mkdir -p /srv/pheromone-net && sudo chown -R pheromone:pheromone /srv/pheromone-net
sudo -u pheromone git clone <REPO_URL> /srv/pheromone-net
cd /srv/pheromone-net
sudo -u pheromone npm ci
sudo -u pheromone cp .env.example .env
```

## 2. Premier scout + service `systemd`
```bash
sudo -u pheromone npm run scout:once -- --snapshot
sudo cp deploy/pheromone-net.service /etc/systemd/system/pheromone-net.service
sudo systemctl daemon-reload
sudo systemctl enable --now pheromone-net
sudo systemctl status pheromone-net --no-pager
```

## 3. Cron toutes les 6 h (boucle 72 h)
```bash
sudo touch /var/log/pheromone-scout.log && sudo chown pheromone:pheromone /var/log/pheromone-scout.log
sudo crontab -u pheromone deploy/pheromone-scout.cron
```

## 4. Tunnel Cloudflare (HTTPS sans exposer d'IP)
Pointer le tunnel `cloudflared` vers `http://127.0.0.1:3000`.
Routes publiques exposées :
- `GET /` (Agent Friction Index)
- `GET /api/index`
- `GET /api/report/weekly.md`
- `GET /api/preflight?url=...` (en mode `X402_ENFORCE=false` → `free-preview`)
- `POST /api/report` & `POST /api/signals/reverse-api` (rate-limit applicatif intégré + WAF Cloudflare recommandé)
- `POST /api/alerts/signup` (rate-limit applicatif : 5 req / 15 min / IP ; ajouter une règle Cloudflare Rate Limiting similaire en bordure)
