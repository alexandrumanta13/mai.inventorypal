#!/usr/bin/env bash

##############################################################################
# MailPal Production Deploy Script (Hetzner supplikit-prod)
# - Runs local Jest + full build preflight
# - Verifies /srv/mailpal/shared/.env.production SHA-256 remains untouched
# - Backs up current release + MariaDB database in /srv/mailpal/backups (0600)
# - Syncs code + compiled backend/frontend as runtime user `mailpal`
# - Runs TypeORM production migrations
# - Reloads PM2 processes safely and verifies https://mailpal.inventorypal.ro
##############################################################################

set -euo pipefail

cd "$(dirname "$0")"
source scripts/lib/hetzner-ssh.sh

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${GREEN}╔═══════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║         MailPal Production Deploy (supplikit-prod)        ║${NC}"
echo -e "${GREEN}╚═══════════════════════════════════════════════════════════╝${NC}"
echo -e "${BLUE}Target:${NC} ${MAILPAL_SSH_USER}@${MAILPAL_SSH_HOST}:${MAILPAL_REMOTE_DIR} (runtime: ${MAILPAL_RUNTIME_USER})"
echo ""

if [ "${SKIP_LOCAL_PREFLIGHT:-false}" != "true" ]; then
  echo -e "${GREEN}Step 1: Local tests and production build${NC}"
  npm test -- --runInBand
  npm run build
  echo -e "${GREEN}✓ Local tests and build passed${NC}"
  echo ""
fi

echo -e "${GREEN}Step 2: Remote pre-deploy verification & release backup${NC}"
ENV_SHA_BEFORE="$(mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' sha256sum '${MAILPAL_SHARED_DIR}/.env.production' | awk '{print \$1}'")"
if [ -z "${ENV_SHA_BEFORE}" ]; then
  echo -e "${RED}Error: could not read SHA-256 of ${MAILPAL_SHARED_DIR}/.env.production${NC}"
  exit 1
fi
echo "Shared .env.production SHA-256 (before): ${ENV_SHA_BEFORE}"

DEPLOY_TS="$(date -u +%Y%m%d_%H%M%S)"
mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -s" -- "${MAILPAL_REMOTE_DIR}" "${MAILPAL_BACKUP_DIR}" "${DEPLOY_TS}" <<'EOF'
set -euo pipefail
APP_DIR="$1"
BACKUP_DIR="$2"
TS="$3"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

ARCHIVE="${BACKUP_DIR}/mailpal_release_pre_${TS}.tar.gz"
tar -czf "${ARCHIVE}" \
  -C "${APP_DIR}" \
  --exclude='node_modules' \
  --exclude='frontend/node_modules' \
  --exclude='logs' \
  --exclude='database-backups' \
  .
chmod 600 "${ARCHIVE}"
echo "✓ Release backup archived: ${ARCHIVE}"
EOF
echo ""

echo -e "${GREEN}Step 3: Syncing release artifacts to ${MAILPAL_REMOTE_DIR}${NC}"
rsync -az --delete \
  --rsync-path="sudo -u ${MAILPAL_RUNTIME_USER} rsync" \
  -e "${MAILPAL_RSYNC_RSH}" \
  --exclude 'node_modules' \
  --exclude 'frontend/node_modules' \
  --exclude 'frontend/src' \
  --exclude 'frontend/.angular' \
  --exclude '.git' \
  --exclude '.claude' \
  --exclude '.codex' \
  --exclude '.agents' \
  --exclude '.env*' \
  --exclude '!.env.example' \
  --exclude 'logs' \
  --exclude 'database-backups' \
  --exclude 'imports' \
  --exclude 'coverage' \
  ./ "${MAILPAL_SSH_USER}@${MAILPAL_SSH_HOST}:${MAILPAL_REMOTE_DIR}/"

mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -s" -- "${MAILPAL_REMOTE_DIR}" "${MAILPAL_SHARED_DIR}" "${INSTALL_DEPS:-true}" <<'EOF'
set -euo pipefail
APP_DIR="$1"
SHARED_DIR="$2"
DO_INSTALL="$3"

cd "${APP_DIR}"
ln -sfn "${SHARED_DIR}/.env.production" .env.production
ln -sfn "${SHARED_DIR}/logs" logs

if [ "${DO_INSTALL}" = "true" ]; then
  echo "Syncing production npm dependencies..."
  npm install --omit=dev --legacy-peer-deps --no-audit --no-fund
fi
EOF
echo -e "${GREEN}✓ Code & dependencies synced${NC}"
echo ""

echo -e "${GREEN}Step 4: MariaDB backup & TypeORM migrations${NC}"
mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -s" -- "${MAILPAL_REMOTE_DIR}" "${MAILPAL_BACKUP_DIR}" "${DEPLOY_TS}" <<'EOF'
set -euo pipefail
APP_DIR="$1"
BACKUP_DIR="$2"
TS="$3"

cd "${APP_DIR}"
DB_BACKUP="${BACKUP_DIR}/mailpal_db_pre_${TS}.sql.gz"

DOTENV_CONFIG_PATH=.env.production node -r dotenv/config - "${DB_BACKUP}" <<'NODE'
const { spawnSync } = require('child_process');
const fs = require('fs');

const target = process.argv[2];
const outFd = fs.openSync(target, 'w', 0o600);
const dump = spawnSync(
  'sh',
  [
    '-c',
    'mysqldump --single-transaction --quick --routines --triggers -h "$DB_HOST" -P "${DB_PORT:-3306}" -u "$DB_USERNAME" "$DB_DATABASE" | gzip -c',
  ],
  {
    env: {
      ...process.env,
      MYSQL_PWD: process.env.DB_PASSWORD,
    },
    stdio: ['ignore', outFd, 'inherit'],
  },
);
fs.closeSync(outFd);
if (dump.status !== 0) {
  process.exit(dump.status || 1);
}
NODE

echo "✓ Database backup created: ${DB_BACKUP}"
echo "Running TypeORM production migrations..."
npm run migration:run:prod
echo "✓ Migrations up to date"
EOF
echo ""

echo -e "${GREEN}Step 5: Verify env integrity & reload PM2 processes${NC}"
ENV_SHA_AFTER="$(mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' sha256sum '${MAILPAL_SHARED_DIR}/.env.production' | awk '{print \$1}'")"
if [ "${ENV_SHA_BEFORE}" != "${ENV_SHA_AFTER}" ]; then
  echo -e "${RED}CRITICAL: ${MAILPAL_SHARED_DIR}/.env.production SHA-256 changed unexpectedly! Aborting PM2 reload.${NC}"
  exit 1
fi
echo "Shared .env.production SHA-256 verified unchanged: ${ENV_SHA_AFTER}"

mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -s" -- "${MAILPAL_REMOTE_DIR}" "${RESTART_WORKER:-auto}" <<'EOF'
set -euo pipefail
APP_DIR="$1"
WORKER_MODE="$2"

cd "${APP_DIR}"
PM2_CMD=(npx pm2)
if command -v pm2 >/dev/null 2>&1; then
  PM2_CMD=(pm2)
fi

reload_or_start() {
  local app_name="$1"
  if "${PM2_CMD[@]}" describe "${app_name}" >/dev/null 2>&1; then
    echo "Reloading ${app_name}..."
    "${PM2_CMD[@]}" reload ecosystem.config.js --only "${app_name}" --env production --update-env
  else
    echo "Starting ${app_name}..."
    "${PM2_CMD[@]}" start ecosystem.config.js --only "${app_name}" --env production
  fi
}

reload_or_start "inventorypal-email-api"
reload_or_start "inventorypal-email-import-worker"

if [ "${WORKER_MODE}" = "true" ]; then
  reload_or_start "inventorypal-email-worker"
elif [ "${WORKER_MODE}" = "auto" ]; then
  ACTIVE_JOBS="$(DOTENV_CONFIG_PATH=.env.production node -r dotenv/config - <<'NODE'
const { Queue } = require('bullmq');
const connection = {
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT || 6379),
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  db: Number(process.env.REDIS_DB || 0),
};
const prefix = process.env.REDIS_USERNAME ? `${process.env.REDIS_USERNAME}:bull` : 'bull';
(async () => {
  const queues = ['gmail-scan', 'email-verification', 'typo-scan'].map((n) => new Queue(n, { connection, prefix }));
  try {
    let active = 0;
    for (const q of queues) {
      active += await q.getActiveCount();
    }
    console.log(active);
  } finally {
    await Promise.all(queues.map((q) => q.close()));
  }
})();
NODE
)"
  if [ "${ACTIVE_JOBS:-0}" = "0" ]; then
    reload_or_start "inventorypal-email-worker"
  else
    echo "Worker has ${ACTIVE_JOBS} active job(s); skipping worker reload (override with RESTART_WORKER=true)"
  fi
fi

"${PM2_CMD[@]}" save
sleep 3
"${PM2_CMD[@]}" status
EOF
echo ""

echo -e "${GREEN}Step 6: Public HTTPS verification (${MAILPAL_PUBLIC_URL})${NC}"
PUBLIC_INDEX="$(curl -fsS "${MAILPAL_PUBLIC_URL}/?deploy=$(date +%s)")"
MAIN_ASSET="$(printf '%s' "${PUBLIC_INDEX}" | sed -n 's/.*src="\([^"]*main-[^"]*\.js\)".*/\1/p' | head -1)"
if [ -z "${MAIN_ASSET}" ]; then
  echo -e "${RED}Error: public index does not reference a hashed main-*.js bundle${NC}"
  exit 1
fi
curl -fsS -o /dev/null "${MAILPAL_PUBLIC_URL}/${MAIN_ASSET#./}"
echo -e "${GREEN}✓ Frontend bundle live: ${MAIN_ASSET}${NC}"

LOGIN_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "${MAILPAL_PUBLIC_URL}/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"healthcheck@invalid.local","password":"invalid-password"}')"
GMAIL_STATUS_CODE="$(curl -s -o /dev/null -w "%{http_code}" "${MAILPAL_PUBLIC_URL}/api/gmail/status")"

echo "POST /api/auth/login status: ${LOGIN_CODE} (expected 401)"
echo "GET  /api/gmail/status (unauth): ${GMAIL_STATUS_CODE} (expected 401)"

if [ "${LOGIN_CODE}" != "401" ] && [ "${LOGIN_CODE}" != "400" ]; then
  echo -e "${RED}Error: unexpected /api/auth/login status ${LOGIN_CODE}${NC}"
  exit 1
fi
if [ "${GMAIL_STATUS_CODE}" != "401" ]; then
  echo -e "${RED}Error: /api/gmail/status returned ${GMAIL_STATUS_CODE} instead of 401${NC}"
  exit 1
fi

echo ""
echo -e "${GREEN}✓ MailPal deployment verified on ${MAILPAL_PUBLIC_URL}${NC}"
