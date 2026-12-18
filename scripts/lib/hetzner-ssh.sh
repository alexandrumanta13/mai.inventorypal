#!/usr/bin/env bash
# Shared Hetzner SSH helper for MailPal (supplikit-prod)
# Zero secrets stored in repo; uses SSH key auth + sudo -u mailpal.

MAILPAL_SSH_HOST="${MAILPAL_SSH_HOST:-100.77.227.95}"
MAILPAL_SSH_USER="${MAILPAL_SSH_USER:-alex}"
MAILPAL_SSH_PORT="${MAILPAL_SSH_PORT:-22}"
MAILPAL_SSH_KEY="${MAILPAL_SSH_KEY:-$HOME/.ssh/hetzner-supplikit}"
MAILPAL_REMOTE_DIR="${MAILPAL_REMOTE_DIR:-/srv/mailpal/current}"
MAILPAL_SHARED_DIR="${MAILPAL_SHARED_DIR:-/srv/mailpal/shared}"
MAILPAL_BACKUP_DIR="${MAILPAL_BACKUP_DIR:-/srv/mailpal/backups}"
MAILPAL_RUNTIME_USER="${MAILPAL_RUNTIME_USER:-mailpal}"
MAILPAL_PUBLIC_URL="${MAILPAL_PUBLIC_URL:-https://mailpal.inventorypal.ro}"

if [ ! -f "${MAILPAL_SSH_KEY}" ]; then
  echo "Error: SSH key not found at ${MAILPAL_SSH_KEY} (override with MAILPAL_SSH_KEY)" >&2
  exit 1
fi

MAILPAL_SSH_OPTS=(
  -F /dev/null
  -i "${MAILPAL_SSH_KEY}"
  -o BatchMode=yes
  -o IdentitiesOnly=yes
  -o StrictHostKeyChecking=no
  -p "${MAILPAL_SSH_PORT}"
)

MAILPAL_RSYNC_RSH="ssh -F /dev/null -i ${MAILPAL_SSH_KEY} -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -p ${MAILPAL_SSH_PORT}"

mailpal_ssh() {
  ssh "${MAILPAL_SSH_OPTS[@]}" "${MAILPAL_SSH_USER}@${MAILPAL_SSH_HOST}" "$@"
}

mailpal_node_prod() {
  local extra_env="${1:-}"
  mailpal_ssh "sudo -u ${MAILPAL_RUNTIME_USER} -H bash -c 'cd \"${MAILPAL_REMOTE_DIR}\" && ${extra_env} DOTENV_CONFIG_PATH=.env.production node -r dotenv/config -'"
}
