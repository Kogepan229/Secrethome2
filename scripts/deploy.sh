#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

ENV_FILE="${ENV_FILE:-.env.production}"
BACKUP_ROOT="${BACKUP_DIR:-backups}"
WAIT_TIMEOUT="${WAIT_TIMEOUT:-180}"
LOCK_FILE="${TMPDIR:-/tmp}/secrethome-deploy.lock"

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh [options]

Deploy the currently checked-out revision without running git pull.

Options:
  --env-file PATH      Compose env file (default: .env.production)
  --backup-dir PATH    PostgreSQL backup directory (default: backups)
  --wait-timeout SEC   Compose health-check timeout (default: 180)
  -h, --help           Show this help
EOF
}

while (($# > 0)); do
  case "$1" in
    --env-file)
      [[ $# -ge 2 ]] || {
        echo "error: --env-file requires a path" >&2
        exit 2
      }
      ENV_FILE="$2"
      shift 2
      ;;
    --backup-dir)
      [[ $# -ge 2 ]] || {
        echo "error: --backup-dir requires a path" >&2
        exit 2
      }
      BACKUP_ROOT="$2"
      shift 2
      ;;
    --wait-timeout)
      [[ $# -ge 2 ]] || {
        echo "error: --wait-timeout requires seconds" >&2
        exit 2
      }
      WAIT_TIMEOUT="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ "${ENV_FILE}" != /* ]]; then
  ENV_FILE="${ROOT_DIR}/${ENV_FILE}"
fi
if [[ "${BACKUP_ROOT}" != /* ]]; then
  BACKUP_ROOT="${ROOT_DIR}/${BACKUP_ROOT}"
fi

if [[ ! "${WAIT_TIMEOUT}" =~ ^[1-9][0-9]*$ ]]; then
  echo "error: --wait-timeout must be a positive integer" >&2
  exit 2
fi

cd "${ROOT_DIR}"

for command_name in docker git flock; do
  command -v "${command_name}" >/dev/null 2>&1 || {
    echo "error: ${command_name} is required" >&2
    exit 1
  }
done

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "error: env file not found: ${ENV_FILE}" >&2
  exit 1
fi

if [[ "${SECRETHOME_DEPLOY_LOCK_HELD:-0}" != 1 ]]; then
  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
    echo "error: another SecretHome deployment is already running" >&2
    exit 1
  fi
fi

compose=(docker compose --project-directory "${ROOT_DIR}" --env-file "${ENV_FILE}")
app_services=(nginx main backend)
phase="initialization"
old_services_stopped=0
migration_started=0
backup_dir=""
backup_tmp=""
backup_ready=0

on_error() {
  local exit_code=$?
  trap - ERR

  if [[ -n "${backup_tmp}" ]]; then
    rm -f -- "${backup_tmp}" || true
  fi

  echo >&2
  echo "error: deployment failed during ${phase}" >&2
  if ((backup_ready == 1)); then
    echo "PostgreSQL backup: ${backup_dir}/postgres.dump" >&2
  elif [[ -n "${backup_dir}" ]]; then
    echo "PostgreSQL backup was not completed." >&2
  fi

  "${compose[@]}" ps >&2 || true

  if ((old_services_stopped == 1 && migration_started == 0)); then
    echo "==> Restarting the previous application containers" >&2
    "${compose[@]}" start "${app_services[@]}" >&2 || true
  elif ((migration_started == 1)); then
    echo "The migration may have changed the database; old containers were not restarted." >&2
    echo "Inspect logs before choosing a forward fix or restoring the database backup." >&2
  fi

  echo "Logs: docker compose --env-file ${ENV_FILE} logs --tail=100" >&2
  exit "${exit_code}"
}
trap on_error ERR

echo "==> Validating Compose configuration"
phase="Compose validation"
"${compose[@]}" config --quiet

mkdir -p -- "${ROOT_DIR}/data/db" "${ROOT_DIR}/data/contents" "${BACKUP_ROOT}"

echo "==> Building images while the current application stays online"
phase="image build"
"${compose[@]}" build

echo "==> Stopping application services"
phase="application stop"
old_services_stopped=1
"${compose[@]}" stop "${app_services[@]}"

echo "==> Starting PostgreSQL and waiting for health checks"
phase="PostgreSQL startup"
"${compose[@]}" up -d --wait --wait-timeout "${WAIT_TIMEOUT}" postgres

revision="$(git rev-parse --short HEAD)"
backup_dir="${BACKUP_ROOT}/$(date +%Y%m%d-%H%M%S)-${revision}"
backup_tmp="${backup_dir}/postgres.dump.tmp"
mkdir -p -- "${backup_dir}"

echo "==> Backing up PostgreSQL to ${backup_dir}/postgres.dump"
phase="PostgreSQL backup"
"${compose[@]}" exec -T postgres sh -c \
  'exec pg_dump --format=custom --no-owner --no-privileges -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  >"${backup_tmp}"
test -s "${backup_tmp}"
mv -- "${backup_tmp}" "${backup_dir}/postgres.dump"
backup_tmp=""
backup_ready=1
git rev-parse HEAD >"${backup_dir}/target-revision.txt"

echo "==> Applying pending database migrations"
phase="database migration"
migration_started=1
"${compose[@]}" run --rm --no-deps backend ./backend migrate

echo "==> Recreating services and waiting for health checks"
phase="service startup"
"${compose[@]}" up -d --wait --wait-timeout "${WAIT_TIMEOUT}" --remove-orphans

phase="completion"
"${compose[@]}" ps

echo
echo "Deployment completed successfully."
echo "Revision: $(git rev-parse HEAD)"
echo "PostgreSQL backup: ${backup_dir}/postgres.dump"
