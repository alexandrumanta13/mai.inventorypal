#!/usr/bin/env bash

##############################################################################
# Production Preflight (Hetzner supplikit-prod)
# Strictly read-only checks before running a production deployment.
##############################################################################

set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/lib/hetzner-ssh.sh

GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${GREEN}╔═══════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║         MailPal Production Preflight (Hetzner)            ║${NC}"
echo -e "${GREEN}╚═══════════════════════════════════════════════════════════╝${NC}"
echo -e "${BLUE}Target:${NC} ${MAILPAL_SSH_USER}@${MAILPAL_SSH_HOST}:${MAILPAL_REMOTE_DIR} (runtime: ${MAILPAL_RUNTIME_USER})"
echo ""

mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -s" -- "${MAILPAL_REMOTE_DIR}" "${MAILPAL_SHARED_DIR}" <<'EOF'
set -euo pipefail

APP_DIR="$1"
SHARED_DIR="$2"
cd "${APP_DIR}"

echo "== location =="
pwd

echo "== env file =="
if [ -f .env.production ]; then
  echo ".env.production: present ($(sha256sum "${SHARED_DIR}/.env.production" | awk '{print $1}'))"
else
  echo ".env.production: MISSING"
  exit 20
fi

DOTENV_CONFIG_PATH=.env.production node -r dotenv/config - <<'NODE'
const required = [
  'NODE_ENV',
  'PORT',
  'DB_HOST',
  'DB_PORT',
  'DB_USERNAME',
  'DB_PASSWORD',
  'DB_DATABASE',
  'JWT_SECRET',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_PASSWORD',
];

const missing = required.filter((key) => !process.env[key]);

for (const key of required) {
  console.log(`${process.env[key] ? 'present' : 'missing'}: ${key}`);
}

if (missing.length > 0) {
  console.error(`required env check: FAILED (${missing.join(', ')})`);
  process.exit(21);
}

const sesSendEnabled = (process.env.MARKETING_SES_SEND_ENABLED || 'false').trim().toLowerCase();
console.log(`marketing SES sending: ${sesSendEnabled === 'true' ? 'ENABLED' : 'disabled'}`);
if (sesSendEnabled === 'true') {
  console.error('marketing safety check: FAILED (MARKETING_SES_SEND_ENABLED must remain false)');
  process.exit(24);
}
NODE

echo "== tools =="
command -v node >/dev/null && node --version
command -v npm >/dev/null && npm --version
command -v npx >/dev/null && echo "npx: present" || { echo "npx: MISSING"; exit 22; }
command -v mysqldump >/dev/null && echo "mysqldump: present" || { echo "mysqldump: MISSING"; exit 23; }

echo "== pm2 =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 status
else
  npx pm2 status || true
fi

echo "== db connectivity =="
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config - <<'NODE'
const mysql = require('mysql2/promise');

(async () => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });

  const [rows] = await connection.query('SELECT DATABASE() AS db, VERSION() AS version');
  console.log(`db: connected (${rows[0].db}, ${rows[0].version})`);
  await connection.end();
})().catch((error) => {
  console.error(`db: FAILED (${error.message})`);
  process.exit(1);
});
NODE

echo "== redis connectivity =="
DOTENV_CONFIG_PATH=.env.production node -r dotenv/config - <<'NODE'
const Redis = require('ioredis');

const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT || 6379),
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  db: Number(process.env.REDIS_DB || 0),
  lazyConnect: true,
  connectTimeout: 5000,
  maxRetriesPerRequest: 1,
});

(async () => {
  await redis.connect();
  const pong = await redis.ping();
  console.log(`redis: ${pong} (db=${process.env.REDIS_DB || 0})`);
  redis.disconnect();
})().catch((error) => {
  console.error(`redis: FAILED (${error.message})`);
  redis.disconnect();
  process.exit(1);
});
NODE

echo "== dist and migrations =="
[ -f dist/src/main.js ] && echo "dist/src/main.js: present" || echo "dist/src/main.js: MISSING"
[ -f dist/src/worker.js ] && echo "dist/src/worker.js: present" || echo "dist/src/worker.js: MISSING"
[ -f dist/src/import-worker.js ] && echo "dist/src/import-worker.js: present" || echo "dist/src/import-worker.js: MISSING"
[ -f dist/src/config/database.config.js ] && echo "dist database config: present" || echo "dist database config: MISSING"
if [ -d dist/src/database/migrations ]; then
  echo "compiled migrations: $(find dist/src/database/migrations -maxdepth 1 -type f -name '*.js' | wc -l | tr -d ' ')"
else
  echo "compiled migrations: MISSING"
fi

echo "== migration status =="
NODE_ENV=production npm run migration:show:prod || echo "migration show failed"

echo "== local auth endpoint =="
if command -v curl >/dev/null 2>&1; then
  PORT="$(DOTENV_CONFIG_PATH=.env.production node -r dotenv/config -e "console.log(process.env.PORT || 3001)")"
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:${PORT}/api/auth/login" -H "Content-Type: application/json" -d '{"email":"test@test.com","password":"testtest"}' || true)
  echo "local login endpoint status: ${code}"
else
  echo "curl: not available"
fi
EOF

echo ""
echo -e "${GREEN}✓ Preflight complete${NC}"
