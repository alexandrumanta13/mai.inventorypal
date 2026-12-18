#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/lib/hetzner-ssh.sh

ACTION="${1:-pause}"
mailpal_ssh "sudo -u '${MAILPAL_RUNTIME_USER}' -H bash -c 'cd \"${MAILPAL_REMOTE_DIR}\" && DOTENV_CONFIG_PATH=.env.production node -r dotenv/config scripts/manage-gmail-scans.cjs ${ACTION}'"
