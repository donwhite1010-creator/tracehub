# Deploy Guide — Umami on Tencent Cloud VPS

Brings up Umami + Postgres + an Nginx reverse proxy with IP anonymization. Total time: ~30 minutes.

## Prerequisites

- Tencent Cloud VPS, 1 vCPU / 2 GB RAM minimum, Ubuntu 22.04+ recommended.
- A subdomain pointing at the VPS public IP (e.g. `t.yourdomain.com`).
- ICP 备案 if the VPS is in a mainland China region; not required for HK/overseas regions.
- Docker + Docker Compose v2 installed (`curl -fsSL https://get.docker.com | sh`).
- Nginx + certbot installed.

## Steps

### 1. Pull this repo onto the VPS

```bash
git clone <track-sdk-repo-url> ~/track-sdk
cd ~/track-sdk/deploy/umami
cp .env.example .env
# Fill APP_SECRET (openssl rand -base64 32) and POSTGRES_PASSWORD
```

### 2. Start Umami + Postgres

```bash
docker compose up -d
docker compose logs -f umami   # wait until "Ready - started server on 0.0.0.0:3000"
```

Umami now listens on `127.0.0.1:3000` (NOT exposed to the public internet — Nginx will front it).

### 3. Configure Nginx

```bash
sudo cp ~/track-sdk/deploy/nginx/t.conf.example /etc/nginx/sites-available/t.conf
# Edit: replace t.example.com with your real subdomain; set CORS origin regex.
sudo vim /etc/nginx/sites-available/t.conf
sudo ln -s /etc/nginx/sites-available/t.conf /etc/nginx/sites-enabled/
sudo certbot --nginx -d t.yourdomain.com
sudo nginx -t && sudo systemctl reload nginx
```

### 4. First-time Umami setup

1. Open `https://t.yourdomain.com` in a browser.
2. Default login: `admin` / `umami`. **Change the password immediately** (Settings → Profile).
3. Create 3 websites in Umami (Settings → Websites → Add):
   - Name: `workbench`, Domain: e.g. `workbench.yourdomain.com`
   - Name: `bookplm`, Domain: e.g. `bookplm.yourdomain.com`
   - Name: `gametrain`, Domain: e.g. `gametrain.yourdomain.com`
4. Copy each website's **Website ID** (UUID); you'll pass it to `track.init({ websiteId })` in each project.

### 5. Lock down the admin UI (recommended)

Either add basic auth or restrict by IP in `t.conf`:

```nginx
location / {
    auth_basic "track-admin";
    auth_basic_user_file /etc/nginx/.htpasswd;
    # ...
}
```

```bash
sudo apt install apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd admin
```

The `/m/c` endpoint stays public (that's where events arrive).

### 6. Backups (suggested)

```bash
# Cron: daily Postgres dump
0 3 * * * docker exec track-umami-db pg_dump -U umami umami | gzip > /var/backups/umami-$(date +\%F).sql.gz
# Retention: keep last 30 days
0 4 * * * find /var/backups -name 'umami-*.sql.gz' -mtime +30 -delete
```

### 7. Data retention (recommended cron)

Umami v2 doesn't auto-prune. Add a monthly job:

```bash
docker exec track-umami-db psql -U umami -d umami -c \
  "DELETE FROM website_event WHERE created_at < now() - interval '365 days';"
```

## Verification

```bash
# From your laptop, hit the public endpoint:
curl -i -X POST https://t.yourdomain.com/m/c \
  -H 'Content-Type: application/json' \
  -d '{"type":"event","payload":{"website":"<your-website-id>","url":"/","name":"smoke_test"}}'
```

You should see `200 OK`. Within ~30 seconds the event appears in the Umami `bookplm` (or whichever) website's Realtime panel.
