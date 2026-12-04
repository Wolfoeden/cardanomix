# Deploy CardanoMix on an IONOS VPS

This installs the shop on a fresh Ubuntu server you control. It does not change DNS for you and it does not submit a mainnet transaction. Do that yourself after the health check looks right.

You need a domain (`cardanomix.com`) whose A/AAAA records point at the VPS before Caddy can fetch a certificate. A stake address for the admin wallet, a Cardano receive address for the shop, and a long `SESSION_SECRET`. No wallet keys go on the server.

## 1. Server

Ubuntu 24.04 is enough. As root, or with sudo:

```bash
apt update && apt upgrade -y
apt install -y ca-certificates curl git ufw
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

Create a user that may run Docker (`usermod -aG docker <user>`), log in again, and clone the repository:

```bash
git clone <your-repo-url> /opt/cardanomix
cd /opt/cardanomix
git checkout <release-commit>
```

## 2. Environment

```bash
cp .env.example .env
openssl rand -hex 32
```

Edit `.env`:

- `SESSION_SECRET`: the hex string you just generated. At least 32 characters.
- `CARDANO_NETWORK=mainnet` only when you are ready to accept real payments. Until then use `preprod`.
- `SHOP_RECEIVE_ADDRESS`: the shop's bech32 address on that network. The matching key stays in your wallet, not on this machine.
- `ADMIN_STAKE_ADDRESSES`: your stake address (`stake1…` on mainnet, `stake_test1…` on preprod).
- `PUBLIC_ORIGIN=https://cardanomix.com`
- `DATABASE_URL=postgres://cardanomix:<password>@postgres:5432/cardanomix` — use a long password and set the same password in the compose override below.
- `SEED_DEMO=0` so the public catalog does not start with the example hoodie.
- `IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_POSTAL_CODE`, `IMPRINT_CITY`, `IMPRINT_EMAIL` and, if you have them, phone and register line.
- Leave the USDr values as they are unless you have verified a new policy. The default is RealFi’s USDr.
- Leave `PLAUSIBLE_DOMAIN` empty unless you want the analytics script.

Create `/opt/cardanomix/docker-compose.override.yml` so the database password is not the local default and Caddy serves the real hostname:

```yaml
services:
  postgres:
    environment:
      POSTGRES_PASSWORD: <same password as DATABASE_URL>
  app:
    env_file: .env
  caddy:
    ports:
      - "80:80"
      - "443:443"
    environment:
      SITE_ADDRESS: cardanomix.com
```

`env_file` overrides the dev defaults in `docker-compose.yml` for the variables you set. `NODE_ENV` stays `production` from the image.

## 3. Start

```bash
docker compose up -d --build
docker compose ps
curl -fsS https://cardanomix.com/api/health
```

Healthy output has `"database": true` and `"login": true`. `shopAddress` is true once `SHOP_RECEIVE_ADDRESS` is set. Open the site, connect the admin wallet, and publish the real products. Upload images there; they are re-encoded to WebP on disk under the `uploads` volume.

Static files under `/assets/` are cached for a year. The HTML entry is not.

## 4. Backups

```bash
sudo mkdir -p /var/backups/cardanomix
sudo chown "$USER" /var/backups/cardanomix
```

Cron, every night:

```cron
15 3 * * * cd /opt/cardanomix && BACKUP_DIR=/var/backups/cardanomix ./scripts/backup-postgres.sh >> /var/log/cardanomix-backup.log 2>&1
```

The script writes a custom-format `pg_dump` and deletes dumps older than 14 days. Copy the directory off the VPS as well. Restore with `pg_restore` into an empty database, then start the app again.

## 5. Updates

```bash
cd /opt/cardanomix
git pull
docker compose up -d --build
```

The entrypoint applies new files in `migrations/` before it listens. It does not drop tables.

## 6. What this host does not do

- No Supabase project and no Netlify site.
- No DNS edits. Point the domain yourself.
- No mainnet transaction from this repository. Tests use a fake ledger or, if you run them, preprod only.
- USDr is RealFi’s asset (name hex `55534472`). Any other unit is ignored.
