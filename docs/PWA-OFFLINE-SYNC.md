# PWA / Offline Synchronisation

## Architecture

```
┌──────────┐     push (POST /api/sync/push)     ┌──────────────────┐
│          │ ──────────────────────────────────> │  Transit Tables  │
│  Client  │     apply (POST /api/sync/apply)    │  (SyncTransit*)  │
│ (Dexie)  │ ──────────────────────────────────> │                  │
│          │     pull (POST /api/sync/pull)      │       ┌──────────┤
│          │ <────────────────────────────────── │       │ Main DB  │
│          │     full (POST /api/sync/full)      │       └──────────┤
│          │ <────────────────────────────────── │                  │
└──────────┘                                     └──────────────────┘

Offline reads (useOfflineQuery):

  Client Query → navigator.onLine? ─YES─→ API → persistFn → return
                                      NO→ Dexie → return

Mutations: enqueueChange → write to Dexie + syncQueue
                         ─online─→ API → updateLocalId
```

## Sync flow (push → apply → pull)

### 1. PUSH — загрузка изменений на сервер

Клиент отправляет массив изменений (лог `syncQueue`) на сервер:

```json
{
  "changes": [
    {
      "entityType": "event",
      "operation": "create",
      "clientId": -1,
      "payload": { "name": "...", "startDate": "...", ... }
    }
  ],
  "clientTimestamp": 1712345678000,
  "dataAreaId": 1
}
```

Сервер:
- Создаёт `SyncSession`
- Валидирует каждое изменение (права, дубликаты тегов, лимиты документов)
- Пишет в транзитную таблицу (`SyncTransitEvents`, `SyncTransitTimelines` и т.д.)
- **При любой ошибке** — откат всей транзакции, возврат `{ error, failedIndex, reason }`
- Возвращает `{ syncSessionId, idMappings }`

### 2. APPLY — применение транзита в основные таблицы

Клиент отправляет `{ syncSessionId }`. Сервер в одной транзакции:
1. Создаёт записи в основных таблицах (EventTable, TimelineTable, TagTable, ...)
2. Маппит временные negative ID (`clientId`) на серверные (`serverId`)
3. Заменяет ссылки в зависимостях, tagLinks, docLinks с clientId на serverId
4. Меняет статус сессии на `completed`

### 3. PULL — выгрузка изменений на клиент

Клиент отправляет `{ dataAreaId, lastSyncTime }`. Сервер возвращает все объекты, созданные/изменённые после `lastSyncTime` в рамках DataArea.

Клиент обновляет локальный IndexedDB.

## Temporary IDs (временные идентификаторы)

События, созданные офлайн, получают **отрицательный** `clientId`:
- Первое событие: `-1`, второе: `-2`, и т.д.
- Счётчик сбрасывается при перезапуске

При синхронизации сервер маппит `clientId → serverId` и возвращает маппинг. Клиент обновляет локальные записи.

## Conflict resolution

| Сценарий | Правило |
|----------|---------|
| Два пользователя изменили разные поля | Last-write-wins |
| Два пользователя изменили одно поле | Last-write-wins |
| Владелец DataArea vs обычный пользователь | Владелец побеждает |
| Добавление vs удаление тега | Добавление приоритетнее |
| Дубликат тега (имя) | По имени, цвет первого |
| Циклическая зависимость | Если нет запрета — разрешена |
| Удаление чужого таймлайна | Запрещено |
| Лимит документов на событие (20) | Изменение игнорируется |
| Удаление объекта с привязанными данными | Проверка перед удалением |

## Client-side storage (IndexedDB via Dexie.js)

### Stores

| Store | Type | Key | Indexes |
|-------|------|-----|---------|
| `events` | OfflineEvent | ++id | serverId, dataAreaId, startDate |
| `timelines` | OfflineTimeline | ++id | serverId, dataAreaId |
| `tags` | OfflineTag | ++id | serverId, dataAreaId, name |
| `dependencies` | OfflineDependency | ++id | serverId, eventId, depEventId |
| `documents` | OfflineDocument | ++id | serverId, eventId |
| `tagLinks` | OfflineTagLink | ++id | serverId, eventId, tagId |
| `eventTimelines` | OfflineEventTimeline | ++id | serverId, eventId, timelineId |
| `syncQueue` | SyncQueueEntry | ++id | entityType, status, localTimestamp |
| `syncMeta` | SyncMeta | key | — |

### SyncQueue entry

| Field | Type | Description |
|-------|------|-------------|
| `id` | number | Auto-increment |
| `entityType` | string | event/timeline/tag/dependency/document/tagLink/eventTimeline |
| `operation` | string | create/update/delete |
| `clientId` | number | Temporary ID (negative for new objects) |
| `payload` | JSON | Full object snapshot |
| `localTimestamp` | number | Date.now() at creation |
| `status` | string | pending/syncing/synced/failed |
| `retryCount` | number | Number of sync attempts |
| `errorMessage` | string \| null | Last error |

## Full sync (client reset)

1. Проверка: есть ли неотправленные изменения? Если да — предложить отправить
2. Очистка локального IndexedDB
3. Загрузка всех данных DataArea с сервера (`POST /api/sync/full`)
4. Запись в локальные store-ы: `events`, `timelines`, `tags`, `dependencies`, `documents`, `tagLinks`, `eventTimelines`

> Ранее `documents`, `tagLinks` и `eventTimelines` очищались, но не заполнялись на шаге 4. Теперь `fullSync` корректно сохраняет все 7 типов сущностей.

## Error handling

- При ошибке синхронизации вся транзакция откатывается
- Клиенту возвращается `{ error, failedIndex, reason }`
- Проблемное изменение помечается `status: "failed"` в syncQueue
- `SyncErrorDialog` показывает детали ошибки
- Пользователь может удалить проблемное изменение вручную и повторить

## Offline reads (useOfflineQuery)

Для чтения данных в офлайн-режиме используется хук `useOfflineQuery`, реализующий стратегию **network-first**:

```
useOfflineQuery({
  queryKey,
  queryFn,           // запрос к API (online)
  offlineFallback,   // чтение из Dexie (offline)
  persistFn          // запись ответа сервера в Dexie
})
```

Поведение:
- Если `navigator.onLine === true` — выполняется `queryFn` (запрос к API), ответ сохраняется в Dexie через `persistFn` и возвращается
- Если `navigator.onLine === false` или запрос к API не удался — выполняется `offlineFallback`, читающий данные из IndexedDB
- `staleTime: 30_000` мс позволяет избежать лишних запросов при частых ререндерах

Таким образом, даже после перезагрузки страницы в офлайн-режиме пользователь видит последнюю загруженную версию данных.

## Offline UI indicators

| Компонент | Описание |
|-----------|----------|
| **OfflineBanner** | Жёлтая полоса в TopBar: «Вы работаете офлайн. Данные от {lastSyncTime}». Показывается при `navigator.onLine === false`. |
| **SyncButton** | Кнопка в TopBar с индикатором pending-изменений. Показывает количество ожидающих синхронизации записей. При нажатии запускает sync(). После синхронизации обновляет `lastSyncTime`. |
| **SyncErrorDialog** | Модальное окно с деталями ошибки синхронизации и кнопками «Удалить» / «Повторить» для каждого failed-изменения. |

## Service Worker (runtime caching)

В `vite-plugin-pwa` настроены следующие стратегии кеширования:

| Стратегия | Назначение | Таймаут |
|-----------|------------|---------|
| NetworkFirst | API-запросы (`/api/*`) | 3 секунды |
| CacheFirst | Статические ассеты (JS, CSS, fonts, images) | — |

Если API не отвечает в течение 3 секунд (офлайн), SW возвращает закешированный ответ. Если кеш пуст — ошибка сети, и клиент переключается на `offlineFallback`.

## API endpoints

| Method | Path | Body | Returns |
|--------|------|------|---------|
| POST | `/api/sync/push` | `{ changes, clientTimestamp, dataAreaId }` | `{ syncSessionId, idMappings }` |
| POST | `/api/sync/apply` | `{ syncSessionId }` | `{ ok, idMappings }` |
| POST | `/api/sync/pull` | `{ dataAreaId, lastSyncTime? }` | `{ changes, serverTime }` |
| POST | `/api/sync/full` | `{ dataAreaId }` | `{ events, timelines, tags, dependencies, documents, tagLinks, eventTimelines }` |

## Migration

Новые таблицы для синхронизации:

| Таблица | Назначение |
|---------|------------|
| `SyncSession` | Сессия синхронизации (userId, dataAreaId, статус, таймстемпы) |
| `SyncTransitEvents` | Транзитные события |
| `SyncTransitTimelines` | Транзитные таймлайны |
| `SyncTransitTags` | Транзитные теги |
| `SyncTransitDeps` | Транзитные зависимости (+ clientEventId, clientDepEventId) |
| `SyncTransitDocs` | Транзитные документы (+ clientEventId) |
| `SyncTransitTagLinks` | Транзитные связи тегов (+ clientEventId, clientTagId) |
| `SyncTransitEventTimelines` | Транзитные связи событий со шкалами (+ clientEventId, clientTimelineId) |
