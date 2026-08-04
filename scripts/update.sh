#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
LOCK_FILE="${TMPDIR:-/tmp}/secrethome-deploy.lock"

cd "${ROOT_DIR}"

for command_name in git flock; do
  command -v "${command_name}" >/dev/null 2>&1 || {
    echo "error: ${command_name} is required" >&2
    exit 1
  }
done

exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  echo "error: another SecretHome deployment is already running" >&2
  exit 1
fi

if ! git diff --quiet --ignore-submodules -- || ! git diff --cached --quiet --ignore-submodules --; then
  echo "error: tracked files have uncommitted changes; refusing to pull" >&2
  exit 1
fi

echo "==> Pulling the latest revision"
git pull --ff-only

export SECRETHOME_DEPLOY_LOCK_HELD=1
exec "${ROOT_DIR}/scripts/deploy.sh" "$@"
