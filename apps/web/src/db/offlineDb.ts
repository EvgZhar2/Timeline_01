import Dexie, { type EntityTable } from "dexie";

export interface OfflineEvent {
  id: number;
  serverId: number | null;
  name: string;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineTimeline {
  id: number;
  serverId: number | null;
  name: string;
  description: string | null;
  iconUrl: string | null;
  sortIndex: number;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineTag {
  id: number;
  serverId: number | null;
  name: string;
  color: number;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineDependency {
  id: number;
  serverId: number | null;
  eventId: number;
  depEventId: number;
  dependencyType: string;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineDocument {
  id: number;
  serverId: number | null;
  description: string;
  originalLink: string | null;
  eventId: number;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineTagLink {
  id: number;
  serverId: number | null;
  eventId: number;
  tagId: number;
  dataAreaId: number;
  createdDateTime: string;
}

export interface OfflineEventTimeline {
  id: number;
  serverId: number | null;
  eventId: number;
  timelineId: number;
  dataAreaId: number;
  createdDateTime: string;
}

export interface SyncQueueEntry {
  id: number;
  entityType: "event" | "timeline" | "tag" | "dependency" | "document" | "tagLink";
  operation: "create" | "update" | "delete";
  clientId: number;
  payload: Record<string, unknown>;
  localTimestamp: number;
  status: "pending" | "syncing" | "synced" | "failed";
  retryCount: number;
  errorMessage: string | null;
}

export interface SyncMeta {
  key: string;
  value: string;
}

export type OfflineDb = Dexie & {
  events: EntityTable<OfflineEvent, "id">;
  timelines: EntityTable<OfflineTimeline, "id">;
  tags: EntityTable<OfflineTag, "id">;
  dependencies: EntityTable<OfflineDependency, "id">;
  documents: EntityTable<OfflineDocument, "id">;
  tagLinks: EntityTable<OfflineTagLink, "id">;
  eventTimelines: EntityTable<OfflineEventTimeline, "id">;
  syncQueue: EntityTable<SyncQueueEntry, "id">;
  syncMeta: EntityTable<SyncMeta, "key">;
};

export const offlineDb = new Dexie("TimelineOffline") as OfflineDb;

offlineDb.version(1).stores({
  events: "++id, serverId, dataAreaId, startDate",
  timelines: "++id, serverId, dataAreaId",
  tags: "++id, serverId, dataAreaId, name",
  dependencies: "++id, serverId, eventId, depEventId",
  documents: "++id, serverId, eventId",
  tagLinks: "++id, serverId, eventId, tagId",
  syncQueue: "++id, entityType, status, localTimestamp",
  syncMeta: "key",
});

offlineDb.version(2).stores({
  events: "++id, serverId, dataAreaId, startDate",
  timelines: "++id, serverId, dataAreaId",
  tags: "++id, serverId, dataAreaId, name",
  dependencies: "++id, serverId, eventId, depEventId",
  documents: "++id, serverId, eventId",
  tagLinks: "++id, serverId, eventId, tagId",
  eventTimelines: "++id, serverId, eventId, timelineId",
  syncQueue: "++id, entityType, status, localTimestamp",
  syncMeta: "key",
});

let localIdCounter = 1;

export function nextLocalId(): number {
  return -(localIdCounter++);
}

export function resetLocalIdCounter(): void {
  localIdCounter = 1;
}
