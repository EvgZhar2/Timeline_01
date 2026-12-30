#!/usr/bin/env bash
set -euo pipefail

# ═══════════════════════════════════════════════════════════════════════════════
# Timeline — daily DB backup to Yandex Disk
# ═══════════════════════════════════════════════════════════════════════════════
# Requires: rclone (remote "yandexdisk" configured), DATABASE_URL in .env
# Cron:     0 3 * * * /opt/timeline/scripts/backup.sh
# ═══════════════════════════════════════════════════════════════════════════════

ENV_FILE="/opt/timeline/.env"
BACKUP_DIR="/opt/timeline/backups"
LOG_FILE="/opt/timeline/logs/backup.log"
RCLONE_REMOTE="yandexdisk"
RCLONE_PATH="${RCLONE_REMOTE}:Timeline/backups"
RETENTION_COUNT=3
DATE=$(date +%Y-%m-%d)
FILENAME="timeline-backup-${DATE}.sql.gz"

mkdir -p "$BACKUP_DIR" "$(dirname "$LOG_FILE")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG_FILE"; }

# ── 1. Extract DATABASE_URL from .env ──
if [ ! -f "$ENV_FILE" ]; then
  log "ERROR: .env not found at $ENV_FILE"
  exit 1
fi

# ── 2. pg_dump (inside Docker container to match server version) → gzip ──
log "Starting backup: $FILENAME"

if ! docker exec timeline-postgres pg_dump -U timeline timeline | gzip > "${BACKUP_DIR}/${FILENAME}"; then
  log "ERROR: pg_dump failed"
  exit 1
fi

FILE_SIZE=$(du -h "${BACKUP_DIR}/${FILENAME}" | cut -f1)
log "Dump complete: ${FILE_SIZE}"

# ── 3. Upload to Yandex Disk ──
if ! rclone copy "${BACKUP_DIR}/${FILENAME}" "$RCLONE_PATH"; then
  log "ERROR: rclone upload failed"
  exit 1
fi
log "Uploaded to Yandex Disk: ${RCLONE_PATH}/${FILENAME}"

# ── 4. Rotate remote backups (keep newest RETENTION_COUNT) ──
log "Rotating remote backups (keeping newest ${RETENTION_COUNT})..."
REMOTE_FILES=$(rclone lsf --files-only "$RCLONE_PATH" 2>>"$LOG_FILE" \
  | grep -E '^timeline-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\.sql\.gz$' | sort || true)
REMOTE_TOTAL=$(printf '%s\n' "$REMOTE_FILES" | sed '/^$/d' | wc -l)
if [ "$REMOTE_TOTAL" -gt "$RETENTION_COUNT" ]; then
  printf '%s\n' "$REMOTE_FILES" | sed '/^$/d' | head -n -"${RETENTION_COUNT}" | while IFS= read -r old; do
    log "Removing remote backup: ${old}"
    rclone deletefile "${RCLONE_PATH}/${old}" 2>>"$LOG_FILE" || log "WARN: failed to delete remote ${old}"
  done
else
  log "Remote rotation: ${REMOTE_TOTAL} backup(s), nothing to delete"
fi

# ── 5. Rotate local backups (keep newest RETENTION_COUNT) ──
log "Rotating local backups (keeping newest ${RETENTION_COUNT})..."
LOCAL_FILES=$(find "$BACKUP_DIR" -maxdepth 1 -name "timeline-backup-*.sql.gz" | sort || true)
LOCAL_TOTAL=$(printf '%s\n' "$LOCAL_FILES" | sed '/^$/d' | wc -l)
if [ "$LOCAL_TOTAL" -gt "$RETENTION_COUNT" ]; then
  printf '%s\n' "$LOCAL_FILES" | sed '/^$/d' | head -n -"${RETENTION_COUNT}" | while IFS= read -r old; do
    log "Removing local backup: ${old}"
    rm -f "$old"
  done
else
  log "Local rotation: ${LOCAL_TOTAL} backup(s), nothing to delete"
fi

log "Backup complete"
