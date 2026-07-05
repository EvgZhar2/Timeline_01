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
RETENTION_DAYS=7
DATE=$(date +%Y-%m-%d)
FILENAME="timeline-backup-${DATE}.sql.gz"

mkdir -p "$BACKUP_DIR" "$(dirname "$LOG_FILE")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG_FILE"; }

# ── 1. Extract DATABASE_URL from .env ──
if [ ! -f "$ENV_FILE" ]; then
  log "ERROR: .env not found at $ENV_FILE"
  exit 1
fi

DB_URL=$(grep -m1 '^DATABASE_URL=' "$ENV_FILE" | sed 's/^DATABASE_URL=//')

if [ -z "$DB_URL" ]; then
  log "ERROR: DATABASE_URL not set in $ENV_FILE"
  exit 1
fi

# ── 2. pg_dump → gzip ──
log "Starting backup: $FILENAME"

if ! pg_dump "$DB_URL" | gzip > "${BACKUP_DIR}/${FILENAME}"; then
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

# ── 4. Rotate remote backups (only if upload succeeded) ──
log "Removing remote backups older than ${RETENTION_DAYS} days..."
rclone delete --min-age "${RETENTION_DAYS}d" "$RCLONE_PATH" 2>>"$LOG_FILE" || true

# ── 5. Rotate local backups ──
log "Removing local backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -name "timeline-backup-*.sql.gz" -mtime "+${RETENTION_DAYS}" -delete 2>>"$LOG_FILE" || true

log "Backup complete"
