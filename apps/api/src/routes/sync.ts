import { Router } from "express";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  syncSessionTable,
  syncTransitEvents,
  syncTransitTimelines,
  syncTransitTags,
  syncTransitDeps,
  syncTransitDocs,
  syncTransitTagLinks,
  syncTransitEventTimelines,
  eventTable,
  timelineTable,
  tagTable,
  eventDependencyTable,
  documentTable,
  documentEventLink,
  tagEventLink,
  eventTimelineLink,
  sysUserDataArea,
  sysDataAreaTable,
} from "../db/schema.js";
import { authenticate } from "../middleware/authenticate.js";
import { checkPermission, getAllowedDataAreaIds } from "../services/permissionService.js";

export const syncRouter = Router();

syncRouter.use(authenticate);

const pushChangeSchema = z.object({
  entityType: z.enum(["event", "timeline", "tag", "dependency", "document", "tagLink", "eventTimeline"]),
  operation: z.enum(["create", "update", "delete"]),
  clientId: z.number().int(),
  payload: z.record(z.unknown()),
});

const pushBodySchema = z.object({
  changes: z.array(pushChangeSchema).min(1),
  clientTimestamp: z.number(),
  dataAreaId: z.number().int().positive(),
});

const applyBodySchema = z.object({
  syncSessionId: z.number().int().positive(),
});

const pullBodySchema = z.object({
  dataAreaId: z.number().int().positive(),
  lastSyncTime: z.string().optional(),
});

const fullBodySchema = z.object({
  dataAreaId: z.number().int().positive(),
});

// ── Post /api/sync/push ──
// Validates and writes incoming changes to transit tables
syncRouter.post("/push", async (req, res, next) => {
  try {
    const body = pushBodySchema.parse(req.body);
    const userId = req.user!.userId;

    const hasPerm = await checkPermission(userId, body.dataAreaId, "canCreate");
    if (!hasPerm) {
      res.status(403).json({ error: "Нет прав на создание в этой области данных" });
      return;
    }

    // Create sync session
    const [session] = await db
      .insert(syncSessionTable)
      .values({
        userId,
        dataAreaId: body.dataAreaId,
        status: "pending",
        clientTimestamp: body.clientTimestamp,
        clientTimeDelta: 0,
      })
      .returning();

    const errors: { index: number; reason: string }[] = [];
    const idMappings: { entityType: string; clientId: number; serverId: number | null }[] = [];

    // Validate each change before writing to transit
    for (let i = 0; i < body.changes.length; i++) {
      const change = body.changes[i];
      let valid = true;
      let reason = "";

      if (change.entityType === "dependency" && change.operation === "create") {
        const payload = change.payload as Record<string, unknown>;
        const depEventId = payload.depEventId as number;
        const eventId = payload.eventId as number;
        if (depEventId && depEventId > 0) {
          const depEvent = await db
            .select({ id: eventTable.id })
            .from(eventTable)
            .where(and(eq(eventTable.id, depEventId), eq(eventTable.dataAreaId, body.dataAreaId)))
            .limit(1);
          if (!depEvent.length) {
            valid = false;
            reason = `Событие ${depEventId} не найдено в этой области данных`;
          }
        }
        if (eventId && eventId > 0 && valid) {
          const ev = await db
            .select({ id: eventTable.id })
            .from(eventTable)
            .where(and(eq(eventTable.id, eventId), eq(eventTable.dataAreaId, body.dataAreaId)))
            .limit(1);
          if (!ev.length) {
            valid = false;
            reason = `Событие ${eventId} не найдено в этой области данных`;
          }
        }
      }

      if (change.entityType === "tag" && change.operation === "create") {
        const payload = change.payload as { name?: string; color?: number };
        if (payload.name) {
          const existing = await db
            .select({ id: tagTable.id, color: tagTable.color })
            .from(tagTable)
            .where(and(eq(tagTable.name, payload.name), eq(tagTable.dataAreaId, body.dataAreaId)))
            .limit(1);
          if (existing.length) {
            idMappings.push({ entityType: "tag", clientId: change.clientId, serverId: existing[0].id });
            continue;
          }
        }
      }

      if (change.entityType === "document" && change.operation === "create") {
        const eventId = (change.payload as { eventId?: number }).eventId;
        if (eventId && eventId > 0) {
          const existingDocs = await db
            .select({ id: documentEventLink.documentId })
            .from(documentEventLink)
            .where(eq(documentEventLink.eventId, eventId));
          if (existingDocs.length >= 20) {
            res.status(400).json({
              error: "Достигнут лимит документов для события",
              sessionId: session.id,
              failedIndex: i,
              reason: `Максимум 20 документов на событие`,
            });
            return;
          }
        }
      }

      if (!valid) {
        // Rollback session
        await db.delete(syncSessionTable).where(eq(syncSessionTable.id, session.id));
        res.status(400).json({
          error: "Ошибка валидации изменения",
          sessionId: session.id,
          failedIndex: i,
          reason,
        });
        return;
      }
    }

    // Write valid changes to transit tables
    for (const change of body.changes) {
      const existingMapping = idMappings.find(
        (m) => m.entityType === change.entityType && m.clientId === change.clientId,
      );
      if (existingMapping) continue;

      let table: unknown;
      const baseValues = {
        sessionId: session.id,
        clientId: change.clientId,
        dataAreaId: body.dataAreaId,
        operation: change.operation,
        payload: JSON.stringify(change.payload),
      };

      switch (change.entityType) {
        case "event": {
          const [row] = await db.insert(syncTransitEvents).values(baseValues).returning();
          table = row;
          idMappings.push({ entityType: "event", clientId: change.clientId, serverId: null });
          break;
        }
        case "timeline": {
          const [row] = await db.insert(syncTransitTimelines).values(baseValues).returning();
          table = row;
          idMappings.push({ entityType: "timeline", clientId: change.clientId, serverId: null });
          break;
        }
        case "tag": {
          const [row] = await db.insert(syncTransitTags).values(baseValues).returning();
          table = row;
          idMappings.push({ entityType: "tag", clientId: change.clientId, serverId: null });
          break;
        }
        case "dependency": {
          const payload = change.payload as { eventId?: number; depEventId?: number };
          const [row] = await db
            .insert(syncTransitDeps)
            .values({
              ...baseValues,
              clientEventId: payload.eventId ?? 0,
              clientDepEventId: payload.depEventId ?? 0,
            })
            .returning();
          table = row;
          idMappings.push({ entityType: "dependency", clientId: change.clientId, serverId: null });
          break;
        }
        case "document": {
          const payload = change.payload as { eventId?: number };
          const [row] = await db
            .insert(syncTransitDocs)
            .values({
              ...baseValues,
              clientEventId: payload.eventId ?? null,
            })
            .returning();
          table = row;
          idMappings.push({ entityType: "document", clientId: change.clientId, serverId: null });
          break;
        }
        case "tagLink": {
          const payload = change.payload as { eventId?: number; tagId?: number };
          const [row] = await db
            .insert(syncTransitTagLinks)
            .values({
              ...baseValues,
              clientEventId: payload.eventId ?? null,
              clientTagId: payload.tagId ?? null,
            })
            .returning();
          table = row;
          idMappings.push({ entityType: "tagLink", clientId: change.clientId, serverId: null });
          break;
        }
        case "eventTimeline": {
          const payload = change.payload as { eventId?: number; timelineId?: number };
          const [row] = await db
            .insert(syncTransitEventTimelines)
            .values({
              ...baseValues,
              clientEventId: payload.eventId ?? null,
              clientTimelineId: payload.timelineId ?? null,
            })
            .returning();
          table = row;
          idMappings.push({ entityType: "eventTimeline", clientId: change.clientId, serverId: null });
          break;
        }
      }
    }

    res.json({ syncSessionId: session.id, idMappings });
  } catch (e) {
    next(e);
  }
});

// ── POST /api/sync/apply ──
// Moves data from transit to main tables, maps client IDs to server IDs
syncRouter.post("/apply", async (req, res, next) => {
  try {
    const body = applyBodySchema.parse(req.body);
    const userId = req.user!.userId;

    const [session] = await db
      .select()
      .from(syncSessionTable)
      .where(and(eq(syncSessionTable.id, body.syncSessionId), eq(syncSessionTable.userId, userId)))
      .limit(1);

    if (!session) {
      res.status(404).json({ error: "Сессия синхронизации не найдена" });
      return;
    }

    if (session.status !== "pending") {
      res.status(400).json({ error: "Сессия уже обработана" });
      return;
    }

    // Update session status
    await db
      .update(syncSessionTable)
      .set({ status: "applying" })
      .where(eq(syncSessionTable.id, session.id));

    const dataAreaId = session.dataAreaId;

    // Collect client->server mappings
    const mappings: { entityType: string; clientId: number; serverId: number }[] = [];

    try {
      // 1. Create events
      const eventRows = await db
        .select()
        .from(syncTransitEvents)
        .where(eq(syncTransitEvents.sessionId, session.id));
      for (const row of eventRows) {
        const payload = JSON.parse(row.payload) as Record<string, unknown>;
        if (row.operation === "create") {
          const [event] = await db
            .insert(eventTable)
            .values({
              name: String(payload.name ?? ""),
              startDate: String(payload.startDate ?? ""),
              endDate: payload.endDate ? String(payload.endDate) : null,
              notes: payload.notes ? String(payload.notes) : null,
              dataAreaId,
            })
            .returning();
          mappings.push({ entityType: "event", clientId: row.clientId, serverId: event.id });
        } else if (row.operation === "update") {
          const serverId = row.serverId;
          if (serverId) {
            await db
              .update(eventTable)
              .set({
                name: String(payload.name ?? ""),
                startDate: String(payload.startDate ?? ""),
                endDate: payload.endDate ? String(payload.endDate) : null,
                notes: payload.notes ? String(payload.notes) : null,
              })
              .where(and(eq(eventTable.id, serverId), eq(eventTable.dataAreaId, dataAreaId)));
          }
        } else if (row.operation === "delete") {
          const serverId = row.serverId;
          if (serverId) {
            await db
              .delete(eventTable)
              .where(and(eq(eventTable.id, serverId), eq(eventTable.dataAreaId, dataAreaId)));
          }
        }
      }

      // 2. Create timelines
      const tlRows = await db
        .select()
        .from(syncTransitTimelines)
        .where(eq(syncTransitTimelines.sessionId, session.id));
      for (const row of tlRows) {
        const payload = JSON.parse(row.payload) as Record<string, unknown>;
        if (row.operation === "create") {
          const [tl] = await db
            .insert(timelineTable)
            .values({
              name: String(payload.name ?? ""),
              description: payload.description ? String(payload.description) : null,
              iconUrl: payload.iconUrl ? String(payload.iconUrl) : null,
              sortIndex: Number(payload.sortIndex) || 0,
              dataAreaId,
            })
            .returning();
          mappings.push({ entityType: "timeline", clientId: row.clientId, serverId: tl.id });
        } else if (row.operation === "update") {
          const serverId = row.serverId;
          if (serverId) {
            await db
              .update(timelineTable)
              .set({
                name: String(payload.name ?? ""),
                description: payload.description ? String(payload.description) : null,
                iconUrl: payload.iconUrl ? String(payload.iconUrl) : null,
                sortIndex: Number(payload.sortIndex) || 0,
              })
              .where(and(eq(timelineTable.id, serverId), eq(timelineTable.dataAreaId, dataAreaId)));
          }
        } else if (row.operation === "delete") {
          const serverId = row.serverId;
          if (serverId) {
            await db
              .delete(timelineTable)
              .where(and(eq(timelineTable.id, serverId), eq(timelineTable.dataAreaId, dataAreaId)));
          }
        }
      }

      // 3. Create tags
      const tagRows = await db
        .select()
        .from(syncTransitTags)
        .where(eq(syncTransitTags.sessionId, session.id));
      for (const row of tagRows) {
        const payload = JSON.parse(row.payload) as { name?: string; color?: number };
        if (row.operation === "create") {
          const existing = await db
            .select({ id: tagTable.id })
            .from(tagTable)
            .where(and(eq(tagTable.name, payload.name ?? ""), eq(tagTable.dataAreaId, dataAreaId)))
            .limit(1);
          if (existing.length) {
            mappings.push({ entityType: "tag", clientId: row.clientId, serverId: existing[0].id });
          } else {
            const [tag] = await db
              .insert(tagTable)
              .values({
                name: payload.name ?? "",
                color: payload.color ?? 0,
                dataAreaId,
              })
              .returning();
            mappings.push({ entityType: "tag", clientId: row.clientId, serverId: tag.id });
          }
        }
      }

      // Build lookup maps
      const eventMap = new Map<number, number>();
      const tagMap = new Map<number, number>();
      const tlMap = new Map<number, number>();
      for (const m of mappings) {
        if (m.entityType === "event") eventMap.set(m.clientId, m.serverId);
        else if (m.entityType === "tag") tagMap.set(m.clientId, m.serverId);
        else if (m.entityType === "timeline") tlMap.set(m.clientId, m.serverId);
      }

      // Helper to map client id to server id
      const resolveId = (clientId: number, map: Map<number, number>): number => {
        if (clientId < 0) return map.get(clientId) ?? clientId;
        return clientId;
      };

      // 4. Create dependencies
      const depRows = await db
        .select()
        .from(syncTransitDeps)
        .where(eq(syncTransitDeps.sessionId, session.id));
      for (const row of depRows) {
        const payload = JSON.parse(row.payload) as {
          eventId?: number;
          depEventId?: number;
          dependencyType?: string;
        };
        if (row.operation === "create") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const resolvedDepEventId = resolveId(payload.depEventId ?? 0, eventMap);
          const existingLink = await db
            .select()
            .from(eventDependencyTable)
            .where(
              and(
                eq(eventDependencyTable.eventId, resolvedEventId),
                eq(eventDependencyTable.depEventId, resolvedDepEventId),
              ),
            )
            .limit(1);
          if (!existingLink.length) {
            await db.insert(eventDependencyTable).values({
              eventId: resolvedEventId,
              depEventId: resolvedDepEventId,
              dependencyType: payload.dependencyType ?? "influences",
              dataAreaId,
            });
          }
        }
      }

      // 5. Create document-event links
      const docRows = await db
        .select()
        .from(syncTransitDocs)
        .where(eq(syncTransitDocs.sessionId, session.id));
      for (const row of docRows) {
        const payload = JSON.parse(row.payload) as {
          description?: string;
          originalLink?: string;
          eventId?: number;
        };
        if (row.operation === "create") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const [doc] = await db
            .insert(documentTable)
            .values({
              description: payload.description ?? "",
              originalLink: payload.originalLink ?? null,
              storageLink: null,
              dataAreaId,
            })
            .returning();
          await db.insert(documentEventLink).values({
            eventId: resolvedEventId,
            documentId: doc.documentId,
            isPrimary: false,
            dataAreaId,
          });
        }
      }

      // 6. Create tag-event links
      const tagLinkRows = await db
        .select()
        .from(syncTransitTagLinks)
        .where(eq(syncTransitTagLinks.sessionId, session.id));
      for (const row of tagLinkRows) {
        const payload = JSON.parse(row.payload) as {
          eventId?: number;
          tagId?: number;
        };
        if (row.operation === "create") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const resolvedTagId = resolveId(payload.tagId ?? 0, tagMap);
          const existingLink = await db
            .select()
            .from(tagEventLink)
            .where(
              and(
                eq(tagEventLink.eventId, resolvedEventId),
                eq(tagEventLink.tagId, resolvedTagId),
              ),
            )
            .limit(1);
          if (!existingLink.length) {
            await db.insert(tagEventLink).values({
              eventId: resolvedEventId,
              tagId: resolvedTagId,
              dataAreaId,
            });
          }
        } else if (row.operation === "delete") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const resolvedTagId = resolveId(payload.tagId ?? 0, tagMap);
          if (resolvedEventId > 0 && resolvedTagId > 0) {
            await db
              .delete(tagEventLink)
              .where(
                and(
                  eq(tagEventLink.eventId, resolvedEventId),
                  eq(tagEventLink.tagId, resolvedTagId),
                ),
              );
          }
        }
      }

      // 7. Create event-timeline links
      const etRows = await db
        .select()
        .from(syncTransitEventTimelines)
        .where(eq(syncTransitEventTimelines.sessionId, session.id));
      for (const row of etRows) {
        const payload = JSON.parse(row.payload) as {
          eventId?: number;
          timelineId?: number;
        };
        if (row.operation === "create") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const resolvedTlId = resolveId(payload.timelineId ?? 0, tlMap);
          const existingLink = await db
            .select()
            .from(eventTimelineLink)
            .where(
              and(
                eq(eventTimelineLink.eventId, resolvedEventId),
                eq(eventTimelineLink.timelineId, resolvedTlId),
              ),
            )
            .limit(1);
          if (!existingLink.length) {
            await db.insert(eventTimelineLink).values({
              eventId: resolvedEventId,
              timelineId: resolvedTlId,
              dataAreaId,
            });
          }
        } else if (row.operation === "delete") {
          const resolvedEventId = resolveId(payload.eventId ?? 0, eventMap);
          const resolvedTlId = resolveId(payload.timelineId ?? 0, tlMap);
          if (resolvedEventId > 0 && resolvedTlId > 0) {
            await db
              .delete(eventTimelineLink)
              .where(
                and(
                  eq(eventTimelineLink.eventId, resolvedEventId),
                  eq(eventTimelineLink.timelineId, resolvedTlId),
                ),
              );
          }
        }
      }

      // Mark session as completed
      await db
        .update(syncSessionTable)
        .set({ status: "completed", syncedAt: sql`now()` })
        .where(eq(syncSessionTable.id, session.id));

      res.json({ ok: true, idMappings: mappings });
    } catch (e) {
      // Mark session as failed on error
      await db
        .update(syncSessionTable)
        .set({ status: "failed" })
        .where(eq(syncSessionTable.id, session.id));
      throw e;
    }
  } catch (e) {
    next(e);
  }
});

// ── POST /api/sync/pull ──
// Returns all changes after lastSyncTime within the data area
syncRouter.post("/pull", async (req, res, next) => {
  try {
    const body = pullBodySchema.parse(req.body);
    const userId = req.user!.userId;

    const hasPerm = await checkPermission(userId, body.dataAreaId, "canRead");
    if (!hasPerm) {
      res.status(403).json({ error: "Нет прав на чтение в этой области данных" });
      return;
    }

    const since = body.lastSyncTime ? new Date(body.lastSyncTime) : new Date(0);
    const changes: unknown[] = [];
    const dataAreaId = body.dataAreaId;

    // Events
    const events = await db
      .select()
      .from(eventTable)
      .where(and(eq(eventTable.dataAreaId, dataAreaId), gte(eventTable.createdDateTime, since)));
    for (const e of events) {
      changes.push({
        entityType: "event",
        operation: "update",
        serverId: e.id,
        payload: { id: e.id, name: e.name, startDate: e.startDate, endDate: e.endDate, notes: e.notes, dataAreaId: e.dataAreaId },
        createdAt: e.createdDateTime,
      });
    }

    // Timelines
    const timelines = await db
      .select()
      .from(timelineTable)
      .where(and(eq(timelineTable.dataAreaId, dataAreaId), gte(timelineTable.createdDateTime, since)));
    for (const t of timelines) {
      changes.push({
        entityType: "timeline",
        operation: "update",
        serverId: t.id,
        payload: { id: t.id, name: t.name, description: t.description, iconUrl: t.iconUrl, sortIndex: t.sortIndex, dataAreaId: t.dataAreaId },
        createdAt: t.createdDateTime,
      });
    }

    // Tags
    const tags = await db
      .select()
      .from(tagTable)
      .where(and(eq(tagTable.dataAreaId, dataAreaId), gte(tagTable.createdDateTime, since)));
    for (const t of tags) {
      changes.push({
        entityType: "tag",
        operation: "update",
        serverId: t.id,
        payload: { id: t.id, name: t.name, color: t.color, dataAreaId: t.dataAreaId },
        createdAt: t.createdDateTime,
      });
    }

    // Dependencies
    const deps = await db
      .select()
      .from(eventDependencyTable)
      .where(and(eq(eventDependencyTable.dataAreaId, dataAreaId), gte(eventDependencyTable.createdDateTime, since)));
    for (const d of deps) {
      changes.push({
        entityType: "dependency",
        operation: "create",
        serverId: 0,
        payload: { eventId: d.eventId, depEventId: d.depEventId, dependencyType: d.dependencyType, dataAreaId: d.dataAreaId },
        createdAt: d.createdDateTime,
      });
    }

    // Documents (with eventLinks)
    const [docs, docLinks] = await Promise.all([
      db.select().from(documentTable).where(and(eq(documentTable.dataAreaId, dataAreaId), gte(documentTable.createdDateTime, since))),
      db.select().from(documentEventLink).where(eq(documentEventLink.dataAreaId, dataAreaId)),
    ]);
    const docLinkMap = new Map<number, { eventId: number; isPrimary: boolean }[]>();
    for (const link of docLinks) {
      const arr = docLinkMap.get(link.documentId) ?? [];
      arr.push({ eventId: link.eventId, isPrimary: link.isPrimary });
      docLinkMap.set(link.documentId, arr);
    }
    for (const d of docs) {
      changes.push({
        entityType: "document",
        operation: "update",
        serverId: d.documentId,
        payload: { documentId: d.documentId, description: d.description, originalLink: d.originalLink, resourceType: d.resourceType, dataAreaId: d.dataAreaId, eventLinks: docLinkMap.get(d.documentId) ?? [] },
        createdAt: d.createdDateTime,
      });
    }

    // TagLinks
    const tagLinks = await db
      .select()
      .from(tagEventLink)
      .where(and(eq(tagEventLink.dataAreaId, dataAreaId), gte(tagEventLink.createdDateTime, since)));
    for (const l of tagLinks) {
      changes.push({
        entityType: "tagLink",
        operation: "create",
        serverId: 0,
        payload: { eventId: l.eventId, tagId: l.tagId, dataAreaId: l.dataAreaId },
        createdAt: l.createdDateTime,
      });
    }

    // EventTimelines
    const eventTimelines = await db
      .select()
      .from(eventTimelineLink)
      .where(and(eq(eventTimelineLink.dataAreaId, dataAreaId), gte(eventTimelineLink.createdDateTime, since)));
    for (const et of eventTimelines) {
      changes.push({
        entityType: "eventTimeline",
        operation: "create",
        serverId: 0,
        payload: { eventId: et.eventId, timelineId: et.timelineId, dataAreaId: et.dataAreaId },
        createdAt: et.createdDateTime,
      });
    }

    res.json({ changes, serverTime: new Date().toISOString() });
  } catch (e) {
    next(e);
  }
});

// ── POST /api/sync/full ──
// Returns ALL data for a data area (for full client reset)
syncRouter.post("/full", async (req, res, next) => {
  try {
    const body = fullBodySchema.parse(req.body);
    const userId = req.user!.userId;

    const hasPerm = await checkPermission(userId, body.dataAreaId, "canRead");
    if (!hasPerm) {
      res.status(403).json({ error: "Нет прав на чтение в этой области данных" });
      return;
    }

    const dataAreaId = body.dataAreaId;

    const [events, timelines, tags, dependencies, docs, docLinks, tagLinks, eventTimelines] =
      await Promise.all([
        db.select().from(eventTable).where(eq(eventTable.dataAreaId, dataAreaId)),
        db.select().from(timelineTable).where(eq(timelineTable.dataAreaId, dataAreaId)),
        db.select().from(tagTable).where(eq(tagTable.dataAreaId, dataAreaId)),
        db.select().from(eventDependencyTable).where(eq(eventDependencyTable.dataAreaId, dataAreaId)),
        db.select().from(documentTable).where(eq(documentTable.dataAreaId, dataAreaId)),
        db
          .select()
          .from(documentEventLink)
          .where(eq(documentEventLink.dataAreaId, dataAreaId)),
        db.select().from(tagEventLink).where(eq(tagEventLink.dataAreaId, dataAreaId)),
        db.select().from(eventTimelineLink).where(eq(eventTimelineLink.dataAreaId, dataAreaId)),
      ]);

    res.json({
      events,
      timelines,
      tags,
      dependencies,
      documents: docs.map((d) => ({
        ...d,
        eventLinks: docLinks.filter((l) => l.documentId === d.documentId),
      })),
      tagLinks,
      eventTimelines,
      serverTime: new Date().toISOString(),
    });
  } catch (e) {
    next(e);
  }
});
