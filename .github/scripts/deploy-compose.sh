#!/usr/bin/env bash
set -euo pipefail

required=(DEPLOY_HOST DEPLOY_USER DEPLOY_PATH SSH_PRIVATE_KEY SSH_KNOWN_HOSTS IMAGE_NAME IMAGE_TAG SOURCE_REVISION
  VITE_PATIENT_BACKEND_URL VITE_STAFF_BACKEND_URL)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required deployment setting: $name" >&2
    exit 1
  fi
done

if [[ ! "$DEPLOY_HOST" =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo 'DEPLOY_HOST must be a hostname or IPv4 address.' >&2
  exit 1
fi
if [[ ! "$DEPLOY_USER" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo 'DEPLOY_USER contains unsupported characters.' >&2
  exit 1
fi
if [[ ! "$DEPLOY_PATH" =~ ^/[A-Za-z0-9._/-]+$ || "$DEPLOY_PATH" == *..* ]]; then
  echo 'DEPLOY_PATH must be a simple absolute path without parent-directory segments.' >&2
  exit 1
fi
if [[ ! "$IMAGE_TAG" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
  echo 'IMAGE_TAG contains unsupported characters.' >&2
  exit 1
fi
if [[ ! "$IMAGE_NAME" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ || "$IMAGE_NAME" == *..* ]]; then
  echo 'IMAGE_NAME contains unsupported characters.' >&2
  exit 1
fi
if [[ ! "$SOURCE_REVISION" =~ ^[A-Fa-f0-9]{40,64}$ ]]; then
  echo 'SOURCE_REVISION must be a 40- or 64-character Git revision.' >&2
  exit 1
fi

for sql in schemas/MDSystem_additionals.sql schemas/migrations/20261207_appointment_scheduler_deletion.psql schemas/migrations/20261215_scheduler.psql schemas/migrations/20261217_employee_profile_catalogs.psql schemas/migrations/20261219_patient_account_access.psql schemas/migrations/20261219_system_status.psql schemas/migrations/20261219_module_activity_schedule.psql schemas/migrations/20261220_document_issuance.psql schemas/migrations/20261222_catalog_review.psql schemas/migrations/20261222_clinic_queue.psql schemas/migrations/20261222_patient_engagement.psql schemas/migrations/20261223_document_lifecycle.psql schemas/migrations/20261222_security_feed.psql schemas/migrations/20261227_operations.psql; do
  [[ -f "$sql" && -r "$sql" && -s "$sql" ]] || { echo "Missing or empty SQL input: $sql" >&2; exit 1; }
done

install -d -m 700 "$HOME/.ssh"
printf '%s\n' "$SSH_PRIVATE_KEY" > "$HOME/.ssh/mdsystem_deploy_key"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$HOME/.ssh/known_hosts"
chmod 600 "$HOME/.ssh/mdsystem_deploy_key" "$HOME/.ssh/known_hosts"

migration_command='psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
remote_migrate="cd '$DEPLOY_PATH' && docker compose exec -T postgres sh -ec '$migration_command'"
{ cat schemas/migrations/20261215_scheduler.psql && node scripts/apply-health-chat-migrations.js --sql && cat schemas/migrations/20261207_appointment_scheduler_deletion.psql schemas/migrations/20261217_employee_profile_catalogs.psql schemas/migrations/20261219_patient_account_access.psql schemas/migrations/20261219_system_status.psql schemas/migrations/20261219_module_activity_schedule.psql schemas/migrations/20261220_document_issuance.psql schemas/migrations/20261222_catalog_review.psql schemas/migrations/20261222_clinic_queue.psql schemas/migrations/20261222_patient_engagement.psql schemas/migrations/20261223_document_lifecycle.psql schemas/migrations/20261222_security_feed.psql schemas/migrations/20261227_operations.psql schemas/MDSystem_additionals.sql; } | ssh \
  -i "$HOME/.ssh/mdsystem_deploy_key" \
  -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=yes \
  "$DEPLOY_USER@$DEPLOY_HOST" \
  "$remote_migrate"

remote="cd '$DEPLOY_PATH' && MD_SYSTEM_IMAGE='$IMAGE_NAME' IMAGE_TAG='$IMAGE_TAG' docker compose pull patient staff email-worker scheduler && MD_SYSTEM_IMAGE='$IMAGE_NAME' IMAGE_TAG='$IMAGE_TAG' docker compose up -d --no-build --pull never patient staff email-worker scheduler && docker compose ps patient staff email-worker scheduler && for service in patient staff; do container=\$(MD_SYSTEM_IMAGE='$IMAGE_NAME' IMAGE_TAG='$IMAGE_TAG' docker compose ps -q \"\$service\"); test -n \"\$container\" || { echo \"No running container for \$service\" >&2; exit 1; }; image=\$(docker inspect --format '{{.Image}}' \"\$container\"); actual=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' \"\$image\"); if [ \"\$actual\" != '$SOURCE_REVISION' ]; then echo \"Image revision mismatch for \$service: expected $SOURCE_REVISION, got \$actual\" >&2; exit 1; fi; done"
ssh \
  -i "$HOME/.ssh/mdsystem_deploy_key" \
  -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=yes \
  "$DEPLOY_USER@$DEPLOY_HOST" \
  "$remote"

check_http_health() {
  local name="$1" attempt status
  for attempt in {1..8}; do
    if status=$(curl --silent --output /dev/null --write-out '%{http_code}' \
      --connect-timeout 3 --max-time 5 --proto '=http,https' --globoff --url "${!name}") && [[ "$status" == 200 ]]; then
      echo "$name returned HTTP 200."
      return 0
    fi
    if (( attempt < 8 )); then sleep 3; fi
  done
  echo "$name did not return HTTP 200 after 8 attempts (last status: ${status:-unavailable})." >&2
  return 1
}

health_failed=0
check_http_health VITE_PATIENT_BACKEND_URL || health_failed=1
check_http_health VITE_STAFF_BACKEND_URL || health_failed=1
exit "$health_failed"
