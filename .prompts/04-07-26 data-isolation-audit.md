# Data Isolation Audit — 04.07.2026

Полный аудит разделения данных между пользователями. Содержит архитектурный контекст, найденные уязвимости и план исправлений. Достаточно для продолжения работы на любой машине.

---

## Архитектура изоляции данных

### Модель: Data Area (область данных)

Каждый пользователь при регистрации получает личную DataArea (`SysDataAreaTable`, `isPersonal: true`).
Все доменные таблицы несут `DataAreaId` (FK → `SysDataAreaTable.Id`).

Права задаются через `SysUserDataArea` — композитный PK `(UserId, DataAreaId)` + 4 флага:
- `canRead` / `canCreate` / `canUpdate` / `canDelete` (boolean)

### Таблицы и их DataArea-привязка

**Системные (без DataAreaId):**
- `SysUserTable` — пользователи
- `SysDataAreaTable` — области данных
- `SysUserDataArea` — права пользователь↔область
- `SysUserSettingsTable` — текущая выбранная область пользователя
- `SysRefreshToken`, `SysAuditLog`, `SysCounterTable`, `AppSettings`, `SysExternalLogin`

**Доменные (с DataAreaId):**
- `EventTable` — события
- `TimelineTable` — шкалы
- `TagTable` — теги
- `DocumentTable` — документы
- `EventTimelineLink`, `TagEventLink`, `DocumentEventLink`, `EventDependencyLink` — связи
- `UserPreferences` — настройки видимости шкал (привязана к UserId, не к DataArea)

### Ключевые файлы

| Файл | Назначение |
|---|---|
| `apps/api/src/db/schema.ts` | Drizzle-схема (17 таблиц) |
| `apps/api/src/services/permissionService.ts` | Ядро прав: `getAllowedDataAreaIds()`, `checkPermission()`, `getCurrentDataAreaId()` |
| `apps/api/src/middleware/authenticate.ts` | JWT-проверка, прикрепляет `req.user` |
| `apps/api/src/routes/auth.ts` | Аутентификация, регистрация, настройки DataArea |
| `apps/api/src/routes/admin.ts` | Админка: управление пользователями, DataArea, правами |
| `apps/api/src/routes/events.ts` | CRUD событий |
| `apps/api/src/routes/timelines.ts` | CRUD шкал |
| `apps/api/src/routes/tags.ts` | CRUD тегов |
| `apps/api/src/routes/documents.ts` | CRUD документов |
| `apps/api/src/routes/pdf.ts` | PDF-экспорт |
| `apps/api/src/routes/importExport.ts` | Excel импорт/экспорт |
| `apps/api/src/routes/settings.ts` | Пользовательские настройки UI |
| `apps/api/src/services/eventsService.ts` | Бизнес-логика событий |
| `apps/api/src/services/timelinesService.ts` | Бизнес-логика шкал |
| `apps/api/src/services/tagsService.ts` | Бизнес-логика тегов |
| `apps/api/src/services/documentsService.ts` | Бизнес-логика документов |
| `apps/api/src/services/importExportService.ts` | Excel генерация/парсинг |

### Как работает проверка прав (permissionService.ts)

```typescript
// Получение списка DataArea, доступных пользователю
export async function getAllowedDataAreaIds(userId: number, action?: Action): Promise<number[]>
// → SELECT DataAreaId FROM SysUserDataArea WHERE UserId = ? [AND action = true]

// Булева проверка конкретного права
export async function checkPermission(userId: number, dataAreaId: number, action: Action): Promise<boolean>
// → SELECT ... FROM SysUserDataArea WHERE UserId=? AND DataAreaId=? AND action=true LIMIT 1

// Текущая DataArea пользователя
export async function getCurrentDataAreaId(userId: number): Promise<number>
// → SysUserSettingsTable.currentDataAreaId ?? SysUserTable.defaultDataAreaId
```

### Типовой паттерн проверки в роутах

```typescript
// Чтение:
const allowedIds = await getAllowedDataAreaIds(req.user!.userId, "canRead");
const result = await service.listItems(filter, allowedIds);

// Создание (в текущую область):
const dataAreaId = await getCurrentDataAreaId(req.user!.userId);
if (!(await checkPermission(req.user!.userId, dataAreaId, "canCreate"))) return 403;

// Редактирование/удаление (область ресурса):
const [existing] = await db.select({ dataAreaId: table.dataAreaId }).from(table).where(eq(table.id, id)).limit(1);
if (existing?.dataAreaId && !(await checkPermission(req.user!.userId, existing.dataAreaId, "canUpdate"))) return 403;
```

---

## Санкционированное (разрешённое) предоставление доступа

| Возможность | Реализовано? | Механизм |
|---|---|---|
| Админ даёт доступ пользователю к любой DataArea | ✅ Да | `POST /admin/user-data-area` (admin.ts:354-386) |
| Админ отзывает доступ | ✅ Да | `DELETE /admin/user-data-area` (admin.ts:389-402) |
| Админ видит список пользователей области | ✅ Да | `GET /admin/data-areas/:id/users` (admin.ts:331-352) |
| Пользователь запрашивает доступ у другого | ❌ Нет | Нет API и UI |
| Flow согласованного предоставления доступа | ❌ Нет | Нет приглашений / токенов / уведомлений |
| Владелец области отзывает доступ | ❌ Нет | `SysDataAreaTable` не имеет поля `ownerId` |
| Read-only доступ через UI | ❌ Нет | `GET /auth/settings` фильтрует только по `canCreate = true` |

**Важно:** `GET /auth/settings` (auth.ts:606-649) и `PUT /auth/settings` (auth.ts:679-721) фильтруют доступные области по `canCreate = true`. Это значит, что если админ дал пользователю только `canRead` на чужую область, пользователь не сможет переключиться на неё через UI — она просто не покажется в списке.

---

## Найденные уязвимости

### 🔴 КРИТИЧЕСКИЕ

#### 1. Утечка тегов через `GET /tags/recent` — без фильтрации по DataArea

**Файл:** `apps/api/src/routes/tags.ts:12-18`
**Сервис:** `apps/api/src/services/tagsService.ts:49-65`

```typescript
// tagsService.ts:49-65
export async function getRecentTags(): Promise<TagDto[]> {
  const rows = await db
    .select({
      id: tagTable.id,
      name: tagTable.name,
      color: tagTable.color,
      previewUrl: tagTable.previewUrl,
      dataAreaId: tagTable.dataAreaId,
      createdDateTime: tagTable.createdDateTime,
      lastUsed: sql<string>`max(${tagEventLink.createdDateTime})`.as("lastUsed"),
    })
    .from(tagEventLink)
    .innerJoin(tagTable, eq(tagEventLink.tagId, tagTable.id))
    .groupBy(tagTable.id)
    .orderBy(desc(sql`"lastUsed"`))
    .limit(12);
  // ...
}
```

**Проблема:** Запрос JOIN'ит `TagEventLink` и `TagTable` **вообще без фильтра по DataAreaId**. Любой авторизованный пользователь видит названия, цвета и URL превью 12 последних использованных тегов из **всех** областей данных.

**Исправление:** Изменить сигнатуру `getRecentTags() → getRecentTags(allowedDataAreaIds: number[])`, добавить `where(inArray(tagEventLink.dataAreaId, allowedDataAreaIds))`.

---

#### 2. Публичный доступ к документам через `GET /documents/:id/preview` — без аутентификации

**Файл:** `apps/api/src/routes/documents.ts:41-51`

```typescript
documentsRouter.get("/:id/preview", async (req, res, next) => {  // ← НЕТ authenticate!
  try {
    const url = await svc.getPreviewUrl(Number(req.params.id));
    if (!url) { res.status(404).json({ error: "Документ не найден" }); return; }
    res.redirect(url);
  } catch (e) { next(e); }
});
```

**Проблема:** Эндпоинт не имеет middleware `authenticate`. Любой (включая неавторизованных) может получить preview-ссылку документа по ID. Достаточно перебора documentId для доступа к документам любого пользователя.

**Исправление:** Добавить `authenticate` middleware. Найти событие, к которому привязан документ (`DocumentEventLink JOIN EventTable`), проверить `checkPermission(userId, areaId, "canRead")`. Если документ не привязан к событию — проверить `dataAreaId` самого документа из `DocumentTable`.

---

### 🟠 ЗНАЧИТЕЛЬНЫЕ

#### 3. PDF-экспорт — нет валидации принадлежности данных пользователю

**Файл:** `apps/api/src/routes/pdf.ts:7-34`

Эндпоинт `POST /api/pdf/export` принимает `events`, `timelines`, `visibleTimelineIds` напрямую из тела запроса и отправляет их в Puppeteer без проверки, что эти данные принадлежат DataArea пользователя.

**Исправление:** Получить `allowedIds` от `getAllowedDataAreaIds(userId, "canRead")`, проверить `dataAreaId` каждого переданного события/шкалы на вхождение в `allowedIds`. Альтернативно — игнорировать переданные данные и загружать их из БД с фильтром по `allowedIds`.

---

#### 4. Создание зависимостей — нет проверки доступа к целевому событию

**Файл:** `apps/api/src/routes/events.ts:285-318`

```typescript
eventsRouter.post("/:id/dependencies", authenticate, async (req, res, next) => {
  // ...
  const [existing] = await db.select({ dataAreaId: eventTable.dataAreaId })
    .from(eventTable).where(eq(eventTable.id, eventId)).limit(1);  // Проверяет ТОЛЬКО source event
  // ...
  if (dataAreaId) {
    if (!(await checkPermission(req.user!.userId, dataAreaId, "canUpdate"))) {  // Только source
      res.status(403).json({ error: "Нет права на редактирование" });
      return;
    }
  }
  // depEventId НЕ ПРОВЕРЯЕТСЯ на принадлежность к DataArea пользователя
  const dep = await svc.addDependency(eventId, body, dataAreaId);
```

**Проблема:** Проверяется `canUpdate` только на source-событие. Целевое `depEventId` не проверяется. Пользователь может создать кросс-областную зависимость. Хуже того: после создания зависимости, имя целевого события раскрывается через `loadEventRelations()` (`eventsService.ts:124-137`) — этот метод не фильтрует зависимости по DataArea.

**Исправление:** Перед созданием зависимости загрузить `depEvent`, проверить `checkPermission(userId, depEvent.dataAreaId, "canRead")`.

---

#### 5. Удаление «осиротевшего» документа без проверки прав

**Файл:** `apps/api/src/routes/documents.ts:109-133`

```typescript
documentsRouter.delete("/:id", authenticate, async (req, res, next) => {
  const [link] = await db.select({ eventId: documentEventLink.eventId })
    .from(documentEventLink).where(eq(documentEventLink.documentId, id)).limit(1);
  if (link) {                          // ← проверка только если link существует
    const areaId = await getEventDataAreaId(link.eventId);
    if (areaId && !(await checkPermission(...))) { ... }
  }
  const ok = await svc.deleteDocument(id);  // ← если link = undefined, удаление БЕЗ ПРОВЕРКИ
```

**Проблема:** Если документ не привязан ни к одному событию (`link === undefined`), проверка прав полностью пропускается. Любой авторизованный пользователь может удалить такой документ.

**Исправление:** Если `link` не найден, загрузить `dataAreaId` из `DocumentTable` и проверить `checkPermission`. Если и `dataAreaId` документа NULL — запретить операцию.

---

### 🟡 УМЕРЕННЫЕ

#### 6. Reorder таймлайнов без проверки DataArea

**Файл:** `apps/api/src/routes/timelines.ts:106-114`

`POST /timelines/reorder` обновляет `sortIndex` переданных ID без проверки, что эти шкалы принадлежат DataArea пользователя. Можно переупорядочить чужие шкалы (хотя прочитать их содержимое нельзя).

**Исправление:** Получить `dataAreaId` всех `orderedIds` одним запросом, сверить с `allowedIds`.

---

#### 7. События с `dataAreaId = NULL` обходят проверки прав

**Файл:** `apps/api/src/routes/events.ts:74`, `apps/api/src/routes/events.ts:306`

```typescript
if (existing.dataAreaId) {     // ← проверка только если dataAreaId не NULL
  if (!(await checkPermission(...))) { ... }
}
```

**Проблема:** Конструкция `if (existing.dataAreaId)` пропускает проверку прав для событий с `dataAreaId = NULL`. Такие события можно редактировать/удалять без ограничений. В схеме `dataAreaId` допускает NULL на всех доменных таблицах.

**Исправление:** Убрать условие — всегда проверять. Если `dataAreaId === null`, считать это аномалией и возвращать 403 (запретить мутации).

---

#### 8. AppSettings доступны любому авторизованному пользователю

**Файл:** `apps/api/src/routes/settings.ts`

`GET /api/settings` возвращает глобальные настройки приложения (включая SMTP-конфигурацию) любому авторизованному пользователю. Пароли зашифрованы AES-256-GCM, но раскрывается сам факт наличия настроек и их ключей.

**Исправление:** Исключить поля с `isSecret: true` из ответа для не-админов. Либо разделить на user-preferences и admin-settings.

---

## План исправлений

### Часть 1: Закрытие дыр

| # | Что | Где менять | Приоритет |
|---|---|---|---|
| 1 | `getRecentTags()` — добавить `allowedDataAreaIds` параметр и фильтр | `tagsService.ts:49-65`, `tags.ts:12-18` | 🔴 |
| 2 | `GET /documents/:id/preview` — добавить `authenticate` + проверку прав | `documents.ts:41-51` | 🔴 |
| 3 | PDF-экспорт — валидировать `dataAreaId` входных данных | `pdf.ts:7-34` | 🟠 |
| 4 | Зависимости — проверять доступ к `depEventId` | `events.ts:285-318` (POST), также PATCH/DELETE | 🟠 |
| 5 | Удаление документов — проверять права и для orphan-документов | `documents.ts:109-133` | 🟠 |
| 6 | Reorder таймлайнов — добавить DataArea-проверку | `timelines.ts:106-114` | 🟡 |
| 7 | Закрыть обход проверок при `dataAreaId = NULL` | `events.ts:74,306` — убрать `if (existing.dataAreaId)` | 🟡 |
| 8 | AppSettings — исключить `isSecret` поля для обычных пользователей | `settings.ts`, `settingsService.ts` | 🟡 |

### Часть 2: Новые фичи (sharing flow)

| # | Что | Компоненты |
|---|---|---|
| 9 | `ownerId` на `SysDataAreaTable` | Миграция БД |
| 10 | Self-service шаринг: `POST/DELETE /data-areas/:id/share` | Новый роут, только owner или admin |
| 11 | Access Request flow: таблица `SysAccessRequest` + эндпоинты | Миграция, `POST /data-areas/:id/request`, `GET/POST /access-requests` |

### Порядок выполнения

1. Исправить критические дыры (1, 2)
2. Исправить значительные (3, 4, 5)
3. Исправить умеренные (6, 7, 8)
4. Реализовать sharing flow (9-11) — требует миграций, новых роутов и UI

---

## Дополнительный контекст

### Стек
- **API:** Express 5, Drizzle ORM, PostgreSQL 17, JWT (jose), bcryptjs, nodemailer
- **Web:** React 19, Vite 6, Tailwind v4, Radix UI, TanStack Query
- **Shared:** Zod-схемы, TypeScript-типы

### Аутентификация
- Access token: JWT HS256, 24h, httpOnly cookie (`accessToken`) + Bearer header
- Refresh token: JWT HS256, 30d, httpOnly cookie (`refreshToken`), хранится в `SysRefreshToken` с хешем
- Token rotation: при refresh старый revoke'ится, выдаётся новый
- Админ: проверка по `user.login === "admin"` (не по роли)
- Rate limiting: `/auth/login` (5/15min), `/auth/refresh` (10/15min)

### Команды разработки
```bash
cp .env.example .env
docker compose up -d
npm install
npm run build -w @timeline/shared
npm run db:generate -w @timeline/api
npm run db:migrate
npm run db:seed
npm run dev
```
Seed: `admin`/`admin`, `testuser`/`test1234`

### Связанные файлы контекста
- `.prompts/26-05-25 multiuser interface 01.md` — первоначальное ТЗ по многопользовательскому режиму
- `AGENTS.md` — памятка разработки
- `PROJECT.md` — структура проекта
- `test-scenarios/README.md` — сценарии тестирования
