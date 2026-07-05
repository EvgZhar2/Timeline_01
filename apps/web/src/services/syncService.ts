import { offlineDb, nextLocalId, type SyncQueueEntry } from "@/db/offlineDb";

type SyncEventCallback = (status: SyncStatus) => void;

export type SyncStatus =
  | { type: "idle" }
  | { type: "syncing"; progress: string }
  | { type: "error"; message: string; detail?: string }
  | { type: "offline" }
  | { type: "initial-loading" };

let statusListeners: SyncEventCallback[] = [];
let currentStatus: SyncStatus = { type: "idle" };

function notifyListeners() {
  for (const cb of statusListeners) cb(currentStatus);
}

export function onSyncStatusChange(cb: SyncEventCallback) {
  statusListeners.push(cb);
  cb(currentStatus);
  return () => {
    statusListeners = statusListeners.filter((l) => l !== cb);
  };
}

function setStatus(s: SyncStatus) {
  currentStatus = s;
  notifyListeners();
}

function isOnline(): boolean {
  return navigator.onLine;
}

export async function enqueueChange(
  entityType: SyncQueueEntry["entityType"],
  operation: SyncQueueEntry["operation"],
  data: Record<string, unknown>,
  knownServerId?: number | null,
): Promise<void> {
  await offlineDb.syncQueue.add({
    id: 0,
    entityType,
    operation,
    clientId: knownServerId ?? nextLocalId(),
    payload: data,
    localTimestamp: Date.now(),
    status: "pending",
    retryCount: 0,
    errorMessage: null,
  });
}

// Main sync: push → apply → pull
export async function sync(dataAreaId: number): Promise<void> {
  if (!isOnline()) {
    setStatus({ type: "offline" });
    return;
  }

      const pending = await offlineDb.syncQueue
    .where("status")
    .anyOf("pending", "failed")
    .toArray() as import("@/db/offlineDb").SyncQueueEntry[];

  if (pending.length === 0) return;

  setStatus({ type: "syncing", progress: "Отправка изменений..." });

  const clientTimestamp = Date.now();

  try {
    // 1. PUSH - upload changes to server transit
    const pushRes = await fetch("/api/sync/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        changes: pending.map((p: import("@/db/offlineDb").SyncQueueEntry) => ({
          entityType: p.entityType,
          operation: p.operation,
          clientId: p.clientId,
          payload: p.payload,
        })),
        clientTimestamp,
        dataAreaId,
      }),
    });

    if (!pushRes.ok) {
      const err = await pushRes.json().catch(() => ({ error: "Unknown error" }));
      // Mark as failed with error
      for (const p of pending) {
        await offlineDb.syncQueue.update(p.id, { status: "failed", errorMessage: err.reason ?? err.error });
      }
      setStatus({
        type: "error",
        message: err.reason
          ? `Ошибка в изменении #${err.failedIndex + 1}: ${err.reason}`
          : err.error ?? "Ошибка отправки",
        detail: JSON.stringify(err),
      });
      return;
    }

    const { syncSessionId } = await pushRes.json();

    // Mark as syncing
    for (const p of pending) {
      await offlineDb.syncQueue.update(p.id, { status: "syncing" });
    }

    // 2. APPLY - commit transit data to main tables
    setStatus({ type: "syncing", progress: "Применение изменений..." });

    const applyRes = await fetch("/api/sync/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ syncSessionId }),
    });

    if (!applyRes.ok) {
      for (const p of pending) {
        await offlineDb.syncQueue.update(p.id, { status: "failed", errorMessage: "Ошибка применения" });
      }
      setStatus({ type: "error", message: "Ошибка применения изменений на сервере" });
      return;
    }

    const applyData = await applyRes.json();

    // Map client IDs to server IDs in local DB
    if (applyData.idMappings) {
      for (const mapping of applyData.idMappings) {
        if (mapping.serverId) {
          updateLocalId(mapping.entityType, mapping.clientId, mapping.serverId);
        }
      }
    }

    // 3. PULL - get changes from server since last sync
    setStatus({ type: "syncing", progress: "Загрузка изменений..." });

    const lastSyncMeta = await offlineDb.syncMeta.get("lastSyncTime");
    const pullRes = await fetch("/api/sync/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        dataAreaId,
        lastSyncTime: lastSyncMeta?.value,
      }),
    });

    if (pullRes.ok) {
      const pullData = await pullRes.json();
      await applyPullChanges(pullData.changes ?? []);
      await offlineDb.syncMeta.put({ key: "lastSyncTime", value: pullData.serverTime });
    }

    // Clear synced queue entries
    await offlineDb.syncQueue
      .where("status")
      .equals("syncing")
      .delete();

    setStatus({ type: "idle" });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Неизвестная ошибка";
    for (const p of pending) {
      await offlineDb.syncQueue.update(p.id, { status: "failed", errorMessage: msg });
    }
    setStatus({ type: "error", message: "Ошибка сети", detail: msg });
  }
}

// Full sync: clear local DB, load all data from server
export async function fullSync(dataAreaId: number): Promise<void> {
  const pending = await offlineDb.syncQueue
    .where("status")
    .anyOf("pending", "failed")
    .count();

  if (pending > 0) {
    throw new Error("Есть несохранённые изменения. Отправьте их перед полной синхронизацией.");
  }

  if (!isOnline()) {
    setStatus({ type: "offline" });
    return;
  }

  try {
    setStatus({ type: "syncing", progress: "Полная синхронизация..." });

    const res = await fetch("/api/sync/full", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ dataAreaId }),
    });

    if (!res.ok) throw new Error("Ошибка полной синхронизации");

    const data = await res.json();

    await offlineDb.transaction(
      "rw",
      [offlineDb.events, offlineDb.timelines, offlineDb.tags, offlineDb.dependencies, offlineDb.documents, offlineDb.tagLinks, offlineDb.eventTimelines],
      async () => {
      await offlineDb.events.clear();
      await offlineDb.timelines.clear();
      await offlineDb.tags.clear();
      await offlineDb.dependencies.clear();
      await offlineDb.documents.clear();
      await offlineDb.tagLinks.clear();
      await offlineDb.eventTimelines.clear();

      await offlineDb.events.bulkAdd(
        (data.events ?? []).map((e: { id: number; name: string; startDate: string; endDate: string | null; notes: string | null; dataAreaId: number; createdDateTime: string }) => ({
          serverId: e.id,
          name: e.name,
          startDate: e.startDate,
          endDate: e.endDate,
          notes: e.notes,
          dataAreaId: e.dataAreaId,
          createdDateTime: e.createdDateTime,
        })),
      );
      await offlineDb.timelines.bulkAdd(
        (data.timelines ?? []).map((t: { id: number; name: string; description: string | null; iconUrl: string | null; sortIndex: number; dataAreaId: number; createdDateTime: string }) => ({
          serverId: t.id,
          name: t.name,
          description: t.description,
          iconUrl: t.iconUrl,
          sortIndex: t.sortIndex,
          dataAreaId: t.dataAreaId,
          createdDateTime: t.createdDateTime,
        })),
      );
      await offlineDb.tags.bulkAdd(
        (data.tags ?? []).map((t: { id: number; name: string; color: number; dataAreaId: number; createdDateTime: string }) => ({
          serverId: t.id,
          name: t.name,
          color: t.color,
          dataAreaId: t.dataAreaId,
          createdDateTime: t.createdDateTime,
        })),
      );
      await offlineDb.dependencies.bulkAdd(
        (data.dependencies ?? []).map((d: { eventId: number; depEventId: number; dependencyType: string; dataAreaId: number; createdDateTime: string }) => ({
          serverId: null,
          eventId: d.eventId,
          depEventId: d.depEventId,
          dependencyType: d.dependencyType,
          dataAreaId: d.dataAreaId,
          createdDateTime: d.createdDateTime,
        })),
      );
      await offlineDb.documents.bulkAdd(
        (data.documents ?? []).map((d: { documentId: number; description: string; originalLink: string | null; dataAreaId: number; createdDateTime: string; eventLinks: { eventId: number; isPrimary: boolean }[] }) => ({
          serverId: d.documentId,
          description: d.description,
          originalLink: d.originalLink,
          eventId: d.eventLinks?.[0]?.eventId ?? 0,
          dataAreaId: d.dataAreaId,
          createdDateTime: d.createdDateTime,
        })),
      );
      await offlineDb.tagLinks.bulkAdd(
        (data.tagLinks ?? []).map((l: { eventId: number; tagId: number; dataAreaId: number; createdDateTime: string }) => ({
          serverId: null,
          eventId: l.eventId,
          tagId: l.tagId,
          dataAreaId: l.dataAreaId,
          createdDateTime: l.createdDateTime,
        })),
      );
      await offlineDb.eventTimelines.bulkAdd(
        (data.eventTimelines ?? []).map((et: { eventId: number; timelineId: number; dataAreaId: number; createdDateTime: string }) => ({
          serverId: null,
          eventId: et.eventId,
          timelineId: et.timelineId,
          dataAreaId: et.dataAreaId,
          createdDateTime: et.createdDateTime,
        })),
      );
    });

    await offlineDb.syncMeta.put({ key: "lastSyncTime", value: data.serverTime });

    setStatus({ type: "idle" });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Неизвестная ошибка";
    setStatus({ type: "error", message: msg });
  }
}

// Initial load from server on first PWA launch
export async function initFromServer(dataAreaId: number): Promise<void> {
  try {
    const count = await offlineDb.events.count();
    if (count > 0) return;

    setStatus({ type: "initial-loading" });
    await fullSync(dataAreaId);
  } finally {
    if (currentStatus.type === "initial-loading") {
      setStatus({ type: "idle" });
    }
  }
}

// Helpers

export async function updateLocalId(entityType: string, clientId: number, serverId: number): Promise<void> {
  switch (entityType) {
    case "event": {
      const item = await offlineDb.events.where("serverId").equals(clientId).first();
      if (item) offlineDb.events.update(item.id, { serverId });
      break;
    }
    case "timeline": {
      const item = await offlineDb.timelines.where("serverId").equals(clientId).first();
      if (item) offlineDb.timelines.update(item.id, { serverId });
      break;
    }
    case "tag": {
      const item = await offlineDb.tags.where("serverId").equals(clientId).first();
      if (item) offlineDb.tags.update(item.id, { serverId });
      break;
    }
    case "dependency": {
      const item = await offlineDb.dependencies.where("serverId").equals(clientId).first();
      if (item) offlineDb.dependencies.update(item.id, { serverId });
      break;
    }
    case "document": {
      const item = await offlineDb.documents.where("serverId").equals(clientId).first();
      if (item) offlineDb.documents.update(item.id, { serverId });
      break;
    }
    case "tagLink": {
      const item = await offlineDb.tagLinks.where("serverId").equals(clientId).first();
      if (item) offlineDb.tagLinks.update(item.id, { serverId });
      break;
    }
    case "eventTimeline": {
      const item = await offlineDb.eventTimelines.where("serverId").equals(clientId).first();
      if (item) offlineDb.eventTimelines.update(item.id, { serverId });
      break;
    }
  }
}

async function applyPullChanges(changes: { entityType: string; operation: string; serverId: number; payload: Record<string, unknown>; createdAt?: string }[]): Promise<void> {
  for (const change of changes) {
    if (change.entityType === "event") {
      if (change.operation === "create" || change.operation === "update") {
        const existing = await offlineDb.events.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.events.update(existing.id, {
            name: String(change.payload.name ?? existing.name),
            startDate: String(change.payload.startDate ?? existing.startDate),
            endDate: change.payload.endDate ? String(change.payload.endDate) : existing.endDate,
            notes: change.payload.notes !== undefined ? String(change.payload.notes) : existing.notes,
          });
        } else {
          await offlineDb.events.add({
            serverId: change.serverId,
            name: String(change.payload.name ?? ""),
            startDate: String(change.payload.startDate ?? ""),
            endDate: change.payload.endDate ? String(change.payload.endDate) : null,
            notes: change.payload.notes ? String(change.payload.notes) : null,
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        const existing = await offlineDb.events.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.events.delete(existing.id);
        }
      }
    } else if (change.entityType === "timeline") {
      if (change.operation === "create" || change.operation === "update") {
        const existing = await offlineDb.timelines.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.timelines.update(existing.id, {
            name: String(change.payload.name ?? existing.name),
            description: change.payload.description ? String(change.payload.description) : existing.description,
            iconUrl: change.payload.iconUrl ? String(change.payload.iconUrl) : existing.iconUrl,
            sortIndex: change.payload.sortIndex != null ? Number(change.payload.sortIndex) : existing.sortIndex,
          });
        } else {
          await offlineDb.timelines.add({
            serverId: change.serverId,
            name: String(change.payload.name ?? ""),
            description: change.payload.description ? String(change.payload.description) : null,
            iconUrl: change.payload.iconUrl ? String(change.payload.iconUrl) : null,
            sortIndex: Number(change.payload.sortIndex ?? 0),
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        const existing = await offlineDb.timelines.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.timelines.delete(existing.id);
        }
      }
    } else if (change.entityType === "tag") {
      if (change.operation === "create" || change.operation === "update") {
        const existing = await offlineDb.tags.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.tags.update(existing.id, {
            name: String(change.payload.name ?? existing.name),
            color: change.payload.color != null ? Number(change.payload.color) : existing.color,
          });
        } else {
          await offlineDb.tags.add({
            serverId: change.serverId,
            name: String(change.payload.name ?? ""),
            color: Number(change.payload.color ?? 0),
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        const existing = await offlineDb.tags.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.tags.delete(existing.id);
        }
      }
    } else if (change.entityType === "dependency") {
      const eventId = Number(change.payload.eventId ?? 0);
      const depEventId = Number(change.payload.depEventId ?? 0);
      const existing = await offlineDb.dependencies
        .filter((d) => d.eventId === eventId && d.depEventId === depEventId)
        .first();
      if (change.operation === "create") {
        if (!existing) {
          await offlineDb.dependencies.add({
            serverId: null,
            eventId,
            depEventId,
            dependencyType: String(change.payload.dependencyType ?? "influences"),
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        if (existing) {
          await offlineDb.dependencies.delete(existing.id);
        }
      }
    } else if (change.entityType === "document") {
      if (change.operation === "create" || change.operation === "update") {
        const existing = await offlineDb.documents.where("serverId").equals(change.serverId).first();
        const payload = change.payload as Record<string, unknown>;
        const eventLinks = (payload.eventLinks as { eventId: number; isPrimary: boolean }[]) ?? [];
        if (existing) {
          await offlineDb.documents.update(existing.id, {
            description: String(payload.description ?? existing.description),
            originalLink: payload.originalLink ? String(payload.originalLink) : existing.originalLink,
            eventId: eventLinks[0]?.eventId ?? existing.eventId,
          });
        } else {
          await offlineDb.documents.add({
            serverId: change.serverId,
            description: String(payload.description ?? ""),
            originalLink: payload.originalLink ? String(payload.originalLink) : null,
            eventId: eventLinks[0]?.eventId ?? 0,
            dataAreaId: Number(payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        const existing = await offlineDb.documents.where("serverId").equals(change.serverId).first();
        if (existing) {
          await offlineDb.documents.delete(existing.id);
        }
      }
    } else if (change.entityType === "tagLink") {
      const eventId = Number(change.payload.eventId ?? 0);
      const tagId = Number(change.payload.tagId ?? 0);
      const existing = await offlineDb.tagLinks
        .filter((l) => l.eventId === eventId && l.tagId === tagId)
        .first();
      if (change.operation === "create") {
        if (!existing) {
          await offlineDb.tagLinks.add({
            serverId: null,
            eventId,
            tagId,
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        if (existing) {
          await offlineDb.tagLinks.delete(existing.id);
        }
      }
    } else if (change.entityType === "eventTimeline") {
      const eventId = Number(change.payload.eventId ?? 0);
      const timelineId = Number(change.payload.timelineId ?? 0);
      const existing = await offlineDb.eventTimelines
        .filter((et) => et.eventId === eventId && et.timelineId === timelineId)
        .first();
      if (change.operation === "create") {
        if (!existing) {
          await offlineDb.eventTimelines.add({
            serverId: null,
            eventId,
            timelineId,
            dataAreaId: Number(change.payload.dataAreaId ?? 0),
            createdDateTime: String(change.createdAt ?? new Date().toISOString()),
          });
        }
      } else if (change.operation === "delete") {
        if (existing) {
          await offlineDb.eventTimelines.delete(existing.id);
        }
      }
    }
  }
}

export async function getPendingCount(): Promise<number> {
  return offlineDb.syncQueue
    .where("status")
    .anyOf("pending", "failed")
    .count();
}

export async function removeFromQueue(id: number): Promise<void> {
  await offlineDb.syncQueue.delete(id);
}

export async function clearFailedEntries(): Promise<void> {
  await offlineDb.syncQueue
    .where("status")
    .equals("failed")
    .delete();
}
