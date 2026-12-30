# Бэкапы базы данных

## Архитектура

```
pg_dump  →  gzip  →  локальная копия  →  rclone  →  Yandex Disk
                          ↓                       ↓
                  последние 3 копии        последние 3 копии
```

- **Инструменты:** pg_dump, gzip, rclone (remote `yandexdisk`)
- **Расписание:** ежедневно в 3:00 по cron
- **Хранение:** последние 3 копии (локально + Яндекс.Диск)
- **Лог:** `/opt/timeline/logs/backup.log`

## Файлы

| Файл | Назначение |
|------|-----------|
| `/opt/timeline/scripts/backup.sh` | Скрипт бэкапа |
| `/opt/timeline/backups/timeline-backup-YYYY-MM-DD.sql.gz` | Локальная копия |
| `yandexdisk:Timeline/backups/timeline-backup-YYYY-MM-DD.sql.gz` | На Яндекс.Диске |
| `/opt/timeline/logs/backup.log` | Лог выполнения |

## Скрипт `backup.sh`

```bash
# /opt/timeline/scripts/backup.sh

1. docker exec timeline-postgres pg_dump -U timeline timeline | gzip → /opt/timeline/backups/timeline-backup-YYYY-MM-DD.sql.gz
3. rclone copy → yandexdisk:Timeline/backups/
4. Оставляет 3 последних бэкапа на Яндекс.Диске, остальные удаляет
5. Оставляет 3 последних локальных бэкапа, остальные удаляет
```

Если загрузка на Яндекс.Диск не удалась — ротация НЕ выполняется (старые бэкапы сохраняются).

## Настройка rclone

### 1. Установка

```bash
apt install rclone
```

### 2. Создание remote (на локальной машине с браузером)

```bash
rclone config
# → n (new remote)
# → name: yandexdisk
# → Storage: yandex
# → OAuth: подтвердить в браузере
# → Оставить остальные параметры по умолчанию
```

### 3. Перенос конфига на сервер

```bash
scp ~/.config/rclone/rclone.conf root@your-domain.com:/root/.config/rclone/rclone.conf
```

### 4. Проверка

```bash
rclone ls yandexdisk:Timeline/backups
```

## Cron

```bash
crontab -e
# Добавить строку:
0 3 * * * /opt/timeline/scripts/backup.sh
```

Проверить:
```bash
crontab -l
```

## Восстановление из бэкапа

### Из локальной копии

```bash
gunzip -c /opt/timeline/backups/timeline-backup-2026-07-05.sql.gz | \
  docker exec -i timeline-postgres psql -U timeline timeline
```

### С Яндекс.Диска

```bash
rclone copy yandexdisk:Timeline/backups/timeline-backup-2026-07-05.sql.gz /tmp/
gunzip -c /tmp/timeline-backup-2026-07-05.sql.gz | \
  docker exec -i timeline-postgres psql -U timeline timeline
```

### Важно

- Перед восстановлением остановить API: `pm2 stop timeline-api`
- После восстановления: `pm2 restart timeline-api`
- Бэкап содержит полный дамп — заменит все данные в БД

## Troubleshooting

| Проблема | Причина | Решение |
|----------|---------|---------|
| `pg_dump: error: connection to server failed` | PostgreSQL не запущен | `docker start timeline-postgres` |
| `rclone: failed to copy` | Нет интернета или неверный remote | `rclone ls yandexdisk:` для проверки |
| `rclone: unknown command` | rclone не установлен | `apt install rclone` |
