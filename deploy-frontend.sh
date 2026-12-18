#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
source scripts/lib/hetzner-ssh.sh

echo "Building production frontend..."
npm run frontend:build

echo "Uploading frontend assets to ${MAILPAL_SSH_HOST}:${MAILPAL_REMOTE_DIR}/frontend/dist/frontend/browser/..."
rsync -az --delete \
  --rsync-path="sudo -u ${MAILPAL_RUNTIME_USER} rsync" \
  -e "${MAILPAL_RSYNC_RSH}" \
  frontend/dist/frontend/browser/ \
  "${MAILPAL_SSH_USER}@${MAILPAL_SSH_HOST}:${MAILPAL_REMOTE_DIR}/frontend/dist/frontend/browser/"

echo "Verifying public HTTPS index (${MAILPAL_PUBLIC_URL})..."
PUBLIC_INDEX="$(curl -fsS "${MAILPAL_PUBLIC_URL}/?deploy=$(date +%s)")"
MAIN_ASSET="$(printf '%s' "${PUBLIC_INDEX}" | sed -n 's/.*src="\([^"]*main-[^"]*\.js\)".*/\1/p' | head -1)"

if [ -z "${MAIN_ASSET}" ]; then
  echo "Error: public index does not reference a hashed main asset"
  exit 1
fi

curl -fsS -o /dev/null "${MAILPAL_PUBLIC_URL}/${MAIN_ASSET#./}"
echo "Frontend deployed: ${MAIN_ASSET}"
