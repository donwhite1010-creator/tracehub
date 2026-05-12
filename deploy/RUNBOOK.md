# RUNBOOK — Deploy track-sdk Umami stack on a fresh Tencent Cloud VPS

> Audience: an automated ops agent (or a human ops engineer). Every step is
> self-contained and idempotent. If you hit any failure, **STOP and report
> back** rather than improvising — most issues here have a known fix below.
>
> Total wall time: ~30 minutes on a 1 vCPU / 2 GB VPS with good network.

---

## 0. Inputs you need from the project owner before starting

Collect all of these up front. **Do not invent values.** If anything is
missing, stop and ask.

| Name | Example | Notes |
|---|---|---|
| `VPS_HOST` | `1.2.3.4` or `vps.example.com` | Public IP/hostname of the Tencent Cloud VPS |
| `SSH_USER` | `ubuntu` / `root` | User with sudo |
| `TRACK_DOMAIN` | `t.yourdomain.com` | Subdomain dedicated to the tracking endpoint. **Do NOT use `analytics.*` / `track.*` / `stats.*`** — ad-blockers will eat them. |
| `ADMIN_EMAIL` | `you@yourdomain.com` | For Let's Encrypt registration |
| `CORS_ORIGINS_REGEX` | `^https?://([a-z0-9.-]+\.)?yourdomain\.com$` | Nginx will allow CORS for these origins only |
| `ICP_STATUS` | `filed` or `hk-region` | If the VPS region is mainland China, the subdomain MUST be ICP-备案. If `hk-region` / overseas, this is not required. |

---

## 1. Pre-flight checks on the VPS

SSH in as `$SSH_USER` and run:

```bash
# Check OS and resources
cat /etc/os-release | head -2          # expect Ubuntu 22.04+ or Debian 12+
free -m                                # expect >= 1.5 GB free
df -h /                                # expect >= 5 GB free
# Network egress test
curl -sSI https://ghcr.io | head -1    # expect HTTP/2 200 or similar; non-zero = blocked
```

If any check fails, **STOP and report** — do not proceed without resolving.

Open the required Tencent Cloud security group ports (in the cloud console UI,
not on the VM):

- TCP 80 (HTTP — for Let's Encrypt challenge + 301 redirect)
- TCP 443 (HTTPS — actual traffic)
- TCP 22 (SSH — already open)

**Do NOT** open 3000 (Umami) or 5432 (Postgres) — they stay bound to
`127.0.0.1` per the docker-compose.

---

## 2. Install Docker + Nginx + certbot

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx git apache2-utils
# Docker (official one-liner)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# Re-login or use `newgrp docker` for the group to take effect.
newgrp docker
docker --version
docker compose version
```

---

## 3. Pull track-sdk and configure

```bash
# Replace with the actual repo URL the owner gave you.
git clone https://github.com/<owner>/track-sdk.git ~/track-sdk
cd ~/track-sdk/deploy/umami

# Generate secrets
cp .env.example .env
sed -i "s|replace_me_with_random_32_chars_or_more|$(openssl rand -base64 32)|" .env
sed -i "s|replace_me_strong_password|$(openssl rand -base64 24 | tr -d /=+)|" .env

# Sanity check (should show non-placeholder values)
grep -E '^(APP_SECRET|POSTGRES_PASSWORD)=' .env
```

**Keep `~/track-sdk/deploy/umami/.env` secret.** Never commit it, never paste
its contents into a chat. Back it up to your password manager out-of-band.

---

## 4. Bring up Umami + Postgres

```bash
cd ~/track-sdk/deploy/umami
docker compose up -d

# Wait for readiness (up to 60 s on first boot — Umami runs DB migrations).
for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:3000/api/heartbeat >/dev/null; then
    echo "umami ready"; break
  fi
  sleep 2
done

docker compose ps
docker compose logs --tail=40 umami
```

If Umami doesn't become ready within 60 s, run:

```bash
docker compose logs umami | tail -60
docker compose logs umami-db | tail -40
```

Common causes:

- DB password mismatch — verify the `DATABASE_URL` matches `POSTGRES_PASSWORD`.
- Disk full — `df -h`.
- Image pull blocked — try `docker pull ghcr.io/umami-software/umami:postgresql-latest` manually.

---

## 5. Install the Nginx vhost

```bash
sudo cp ~/track-sdk/deploy/nginx/t.conf.example /etc/nginx/sites-available/t.conf

# Substitute the real domain and CORS regex into the file.
sudo sed -i "s|t.example.com|$TRACK_DOMAIN|g" /etc/nginx/sites-available/t.conf
# The CORS placeholder is a Nginx regex group; replace the WHOLE line that
# contains `(your-domain-1|your-domain-2|your-domain-3)` with the real regex.
sudo nano /etc/nginx/sites-available/t.conf   # edit the `if ($http_origin ~* ...)` line

sudo ln -sf /etc/nginx/sites-available/t.conf /etc/nginx/sites-enabled/t.conf

# Test config syntactically BEFORE issuing the cert (certbot --nginx needs a valid base).
sudo nginx -t
sudo systemctl reload nginx
```

If `nginx -t` fails, fix the syntax error and try again before continuing.

---

## 6. Issue the TLS certificate

```bash
sudo certbot --nginx -d "$TRACK_DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL"
sudo nginx -t && sudo systemctl reload nginx
```

Verify auto-renewal is scheduled:

```bash
systemctl list-timers | grep certbot
sudo certbot renew --dry-run
```

---

## 7. First-time Umami setup (manual, via browser)

Open `https://$TRACK_DOMAIN` in a browser.

1. Log in with the **default credentials**: `admin` / `umami`.
2. Settings → Profile → **change the password immediately**. Send the new
   password to the project owner via a secure channel (1Password / Bitwarden
   share), not chat.
3. Settings → Websites → **+ Add website**, repeat 3 times:
   - Name `workbench`, Domain (any string the owner gave you)
   - Name `bookplm`,   Domain
   - Name `gametrain`, Domain
4. For each website, click into it → click the **API** or **Edit** button →
   copy the **Website ID** (a UUID).
5. Report back to the project owner with a list:
   - `workbench  → <uuid>`
   - `bookplm    → <uuid>`
   - `gametrain  → <uuid>`

The project devs will paste these into each app's `.env` as `VITE_TRACK_WEBSITE_ID`.

---

## 8. Install the events_wide view (for Metabase)

```bash
docker exec -i track-umami-db psql -U umami -d umami \
  < ~/track-sdk/deploy/sql/events_view.sql

# Smoke check
docker exec -i track-umami-db psql -U umami -d umami -c \
  "SELECT count(*) FROM events_wide;"
```

Expect `0` if no events have been sent yet — that's fine.

---

## 9. Lock down the admin UI

Add HTTP Basic Auth in front of the Umami admin (the `/m/c` collect endpoint
stays public):

```bash
sudo htpasswd -c /etc/nginx/.htpasswd admin
# (You'll be prompted for a password. Save it in the password manager.)
```

Edit `/etc/nginx/sites-available/t.conf`, find the `location / {` block (the
admin one, NOT `/m/c`), and uncomment:

```nginx
auth_basic "track-admin";
auth_basic_user_file /etc/nginx/.htpasswd;
```

Reload:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 10. Schedule retention + backup cron jobs

```bash
sudo mkdir -p /var/backups/umami
sudo crontab -l 2>/dev/null > /tmp/crontab.bak || true

cat <<'EOF' | sudo tee -a /tmp/crontab.bak
# track-sdk: daily Postgres backup, 30-day retention, monthly retention purge
0 3 * * * docker exec track-umami-db pg_dump -U umami umami | gzip > /var/backups/umami/$(date +\%F).sql.gz
0 4 * * * find /var/backups/umami -name '*.sql.gz' -mtime +30 -delete
0 5 1 * * docker exec -i track-umami-db psql -U umami -d umami -c "DELETE FROM website_event WHERE created_at < now() - interval '365 days';"
EOF
sudo crontab /tmp/crontab.bak
sudo crontab -l   # verify
```

---

## 11. End-to-end smoke test

From your laptop (not the VPS — we want to exercise CORS and TLS):

```bash
# Replace WEBSITE_ID with one you copied in step 7.
curl -i -X POST "https://$TRACK_DOMAIN/m/c" \
  -H 'Content-Type: application/json' \
  -H "Origin: https://example.yourdomain.com" \
  -d "{
    \"type\":\"event\",
    \"payload\":{
      \"website\":\"$WEBSITE_ID\",
      \"url\":\"/smoke\",
      \"name\":\"smoke_test\",
      \"data\":{\"app_id\":\"workbench\",\"user_id\":\"ops-smoke\",\"anonymous_id\":\"ops-anon\",\"session_id\":\"ops-sess\"}
    }
  }"
```

Expect `HTTP/2 200`. Then on the VPS:

```bash
docker exec -it track-umami-db psql -U umami -d umami \
  -c "SELECT app_id, event_name, user_id, ts FROM events_wide ORDER BY ts DESC LIMIT 5;"
```

You should see the `smoke_test` row with `user_id = 'ops-smoke'`.

In the Umami UI, the website's **Realtime** panel should show 1 active visitor.

---

## 12. Hand-off checklist (report back to the owner)

When all of the above is green, send the owner this exact block:

```
✅ track-sdk Umami stack deployed at: https://<TRACK_DOMAIN>
✅ Admin UI: https://<TRACK_DOMAIN>  (basic auth: <username>, password in 1Password)
✅ Umami admin login: <username>, password in 1Password
✅ Collect endpoint: https://<TRACK_DOMAIN>/m/c
✅ TLS auto-renew: scheduled
✅ Backups: /var/backups/umami/*.sql.gz, daily, 30-day retention
✅ events_wide view: installed in `umami` database, ready for Metabase

Website IDs:
  workbench → <uuid>
  bookplm   → <uuid>
  gametrain → <uuid>

Metabase connection (Postgres):
  Host:  127.0.0.1 (or VPS internal IP if Metabase runs elsewhere)
  Port:  5432  ← NOT exposed publicly. Use SSH tunnel or run Metabase on the same VPS.
  DB:    umami
  User:  umami
  Pass:  <see POSTGRES_PASSWORD in 1Password>
  Schema: public
  Tables to expose: events_wide (primary), website, session (for joins)
```

⚠️ **Do NOT** open port 5432 to the public internet. If Metabase runs
elsewhere, use an SSH tunnel or Tencent Cloud VPC peering. If it runs on the
same VPS, no port exposure needed.

---

## Troubleshooting cheatsheet

| Symptom | Fix |
|---|---|
| `docker compose up` exits, Umami container restart-looping | Check `docker compose logs umami`. 90% of the time it's a DB password mismatch — `.env` vs `DATABASE_URL` in `docker-compose.yml`. |
| Nginx `nginx -t` says "host not found in upstream" | Make sure you didn't replace `127.0.0.1:3000` in the proxy_pass lines. |
| `curl https://$TRACK_DOMAIN` returns 502 | Umami isn't listening on 127.0.0.1:3000. `curl http://127.0.0.1:3000/api/heartbeat` on the VPS. |
| `curl ... /m/c` returns 400 | Likely an invalid `website` UUID in the payload. Verify the WEBSITE_ID. |
| `events_wide` view creation fails with "column does not exist" | Umami may have changed schema. Run `\d website_event` and `\d event_data` in psql, adjust the view SQL accordingly. Stop and report. |
| Mainland China users can't reach `$TRACK_DOMAIN` | ICP 备案 missing. Either complete 备案 or move the VPS to a HK / overseas region. |
| ad-blockers eat events for one specific user | Verify the SDK is posting to `/m/c` (NOT `/api/send`). Path in `track.init({ endpoint })` should end with `/m/c`. |

---

## What this RUNBOOK does NOT cover

- Setting up Metabase itself (separate concern; can run on the same VPS via
  `docker run -d -p 127.0.0.1:3001:3000 metabase/metabase`, then proxy via
  Nginx with another subdomain + basic auth).
- Connecting the project repos. That's the developers' job — they get
  [`docs/DEVELOPER-ONBOARDING.md`](../docs/DEVELOPER-ONBOARDING.md).
- Scaling beyond a single-node deployment.
