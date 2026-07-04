import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  sysAccessRequest,
  sysDataAreaTable,
  sysUserDataArea,
  sysUserTable,
} from "../db/schema.js";
import { authenticate } from "../middleware/authenticate.js";
import { checkPermission } from "../services/permissionService.js";

export const sharingRouter = Router();

const shareSchema = z.object({
  userLogin: z.string().min(1),
  canRead: z.boolean().optional(),
  canCreate: z.boolean().optional(),
  canUpdate: z.boolean().optional(),
  canDelete: z.boolean().optional(),
});

// POST /api/sharing/data-areas/:id/request — запросить доступ к области
sharingRouter.post("/data-areas/:id/request", authenticate, async (req, res, next) => {
  try {
    const dataAreaId = Number(req.params.id);
    const userId = req.user!.userId;

    const [area] = await db
      .select({ id: sysDataAreaTable.id, name: sysDataAreaTable.name, ownerId: sysDataAreaTable.ownerId })
      .from(sysDataAreaTable)
      .where(eq(sysDataAreaTable.id, dataAreaId))
      .limit(1);

    if (!area) {
      res.status(404).json({ error: "Область данных не найдена" });
      return;
    }

    if (!area.ownerId) {
      res.status(400).json({ error: "У этой области нет владельца, запрос доступа невозможен" });
      return;
    }

    if (area.ownerId === userId) {
      res.status(400).json({ error: "Вы уже владелец этой области" });
      return;
    }

    if (await checkPermission(userId, dataAreaId, "canRead")) {
      res.status(400).json({ error: "У вас уже есть доступ к этой области" });
      return;
    }

    const [existingRequest] = await db
      .select()
      .from(sysAccessRequest)
      .where(
        and(
          eq(sysAccessRequest.requesterId, userId),
          eq(sysAccessRequest.dataAreaId, dataAreaId),
          eq(sysAccessRequest.status, "pending"),
        ),
      )
      .limit(1);

    if (existingRequest) {
      res.status(409).json({ error: "Запрос доступа уже отправлен" });
      return;
    }

    const [request] = await db
      .insert(sysAccessRequest)
      .values({ requesterId: userId, dataAreaId })
      .returning();

    res.status(201).json(request);
  } catch (e) {
    next(e);
  }
});

// GET /api/sharing/access-requests/incoming — входящие запросы (я — владелец)
sharingRouter.get("/access-requests/incoming", authenticate, async (req, res, next) => {
  try {
    const userId = req.user!.userId;

    const requests = await db
      .select({
        id: sysAccessRequest.id,
        requesterId: sysAccessRequest.requesterId,
        dataAreaId: sysAccessRequest.dataAreaId,
        status: sysAccessRequest.status,
        requestedAt: sysAccessRequest.requestedAt,
        areaName: sysDataAreaTable.name,
        requesterLogin: sysUserTable.login,
      })
      .from(sysAccessRequest)
      .innerJoin(sysDataAreaTable, eq(sysAccessRequest.dataAreaId, sysDataAreaTable.id))
      .innerJoin(sysUserTable, eq(sysAccessRequest.requesterId, sysUserTable.id))
      .where(
        and(
          eq(sysDataAreaTable.ownerId, userId),
          eq(sysAccessRequest.status, "pending"),
        ),
      )
      .orderBy(sysAccessRequest.requestedAt);

    res.json(requests);
  } catch (e) {
    next(e);
  }
});

// GET /api/sharing/access-requests/outgoing — исходящие запросы (я — запрашивающий)
sharingRouter.get("/access-requests/outgoing", authenticate, async (req, res, next) => {
  try {
    const userId = req.user!.userId;

    const requests = await db
      .select({
        id: sysAccessRequest.id,
        dataAreaId: sysAccessRequest.dataAreaId,
        status: sysAccessRequest.status,
        requestedAt: sysAccessRequest.requestedAt,
        respondedAt: sysAccessRequest.respondedAt,
        areaName: sysDataAreaTable.name,
      })
      .from(sysAccessRequest)
      .innerJoin(sysDataAreaTable, eq(sysAccessRequest.dataAreaId, sysDataAreaTable.id))
      .where(eq(sysAccessRequest.requesterId, userId))
      .orderBy(sysAccessRequest.requestedAt);

    res.json(requests);
  } catch (e) {
    next(e);
  }
});

// POST /api/sharing/access-requests/:id/approve — одобрить запрос
sharingRouter.post("/access-requests/:id/approve", authenticate, async (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const userId = req.user!.userId;

    const [request] = await db
      .select()
      .from(sysAccessRequest)
      .where(eq(sysAccessRequest.id, requestId))
      .limit(1);

    if (!request) {
      res.status(404).json({ error: "Запрос не найден" });
      return;
    }

    if (request.status !== "pending") {
      res.status(400).json({ error: "Запрос уже обработан" });
      return;
    }

    const [area] = await db
      .select({ ownerId: sysDataAreaTable.ownerId })
      .from(sysDataAreaTable)
      .where(eq(sysDataAreaTable.id, request.dataAreaId))
      .limit(1);

    if (!area || area.ownerId !== userId) {
      res.status(403).json({ error: "Только владелец области может одобрить запрос" });
      return;
    }

    await db
      .update(sysAccessRequest)
      .set({ status: "approved", respondedAt: new Date(), respondedBy: userId })
      .where(eq(sysAccessRequest.id, requestId));

    const [existingPermission] = await db
      .select()
      .from(sysUserDataArea)
      .where(
        and(
          eq(sysUserDataArea.userId, request.requesterId),
          eq(sysUserDataArea.dataAreaId, request.dataAreaId),
        ),
      )
      .limit(1);

    if (existingPermission) {
      await db
        .update(sysUserDataArea)
        .set({ canRead: true })
        .where(
          and(
            eq(sysUserDataArea.userId, request.requesterId),
            eq(sysUserDataArea.dataAreaId, request.dataAreaId),
          ),
        );
    } else {
      await db
        .insert(sysUserDataArea)
        .values({
          userId: request.requesterId,
          dataAreaId: request.dataAreaId,
          canRead: true,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        });
    }

    res.json({ status: "approved" });
  } catch (e) {
    next(e);
  }
});

// POST /api/sharing/access-requests/:id/reject — отклонить запрос
sharingRouter.post("/access-requests/:id/reject", authenticate, async (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const userId = req.user!.userId;

    const [request] = await db
      .select()
      .from(sysAccessRequest)
      .where(eq(sysAccessRequest.id, requestId))
      .limit(1);

    if (!request) {
      res.status(404).json({ error: "Запрос не найден" });
      return;
    }

    if (request.status !== "pending") {
      res.status(400).json({ error: "Запрос уже обработан" });
      return;
    }

    const [area] = await db
      .select({ ownerId: sysDataAreaTable.ownerId })
      .from(sysDataAreaTable)
      .where(eq(sysDataAreaTable.id, request.dataAreaId))
      .limit(1);

    if (!area || area.ownerId !== userId) {
      res.status(403).json({ error: "Только владелец области может отклонить запрос" });
      return;
    }

    await db
      .update(sysAccessRequest)
      .set({ status: "rejected", respondedAt: new Date(), respondedBy: userId })
      .where(eq(sysAccessRequest.id, requestId));

    res.json({ status: "rejected" });
  } catch (e) {
    next(e);
  }
});

// POST /api/sharing/data-areas/:id/share — прямое предоставление доступа (владелец)
sharingRouter.post("/data-areas/:id/share", authenticate, async (req, res, next) => {
  try {
    const dataAreaId = Number(req.params.id);
    const userId = req.user!.userId;
    const body = shareSchema.parse(req.body);

    const [area] = await db
      .select({ ownerId: sysDataAreaTable.ownerId })
      .from(sysDataAreaTable)
      .where(eq(sysDataAreaTable.id, dataAreaId))
      .limit(1);

    if (!area) {
      res.status(404).json({ error: "Область данных не найдена" });
      return;
    }

    if (area.ownerId !== userId) {
      res.status(403).json({ error: "Только владелец области может предоставить доступ" });
      return;
    }

    const [targetUser] = await db
      .select({ id: sysUserTable.id })
      .from(sysUserTable)
      .where(eq(sysUserTable.login, body.userLogin))
      .limit(1);

    if (!targetUser) {
      res.status(404).json({ error: "Пользователь не найден" });
      return;
    }

    if (targetUser.id === userId) {
      res.status(400).json({ error: "Нельзя предоставить доступ самому себе" });
      return;
    }

    const [existingPermission] = await db
      .select()
      .from(sysUserDataArea)
      .where(
        and(
          eq(sysUserDataArea.userId, targetUser.id),
          eq(sysUserDataArea.dataAreaId, dataAreaId),
        ),
      )
      .limit(1);

    if (existingPermission) {
      res.status(409).json({ error: "У пользователя уже есть доступ к этой области" });
      return;
    }

    await db.insert(sysUserDataArea).values({
      userId: targetUser.id,
      dataAreaId,
      canRead: body.canRead ?? true,
      canCreate: body.canCreate ?? false,
      canUpdate: body.canUpdate ?? false,
      canDelete: body.canDelete ?? false,
    });

    res.status(201).json({ userId: targetUser.id, dataAreaId });
  } catch (e) {
    next(e);
  }
});

// DELETE /api/sharing/data-areas/:id/share/:userId — отозвать доступ (владелец)
sharingRouter.delete("/data-areas/:id/share/:userId", authenticate, async (req, res, next) => {
  try {
    const dataAreaId = Number(req.params.id);
    const ownerId = req.user!.userId;
    const targetUserId = Number(req.params.userId);

    const [area] = await db
      .select({ ownerId: sysDataAreaTable.ownerId })
      .from(sysDataAreaTable)
      .where(eq(sysDataAreaTable.id, dataAreaId))
      .limit(1);

    if (!area) {
      res.status(404).json({ error: "Область данных не найдена" });
      return;
    }

    if (area.ownerId !== ownerId) {
      res.status(403).json({ error: "Только владелец области может отозвать доступ" });
      return;
    }

    const result = await db
      .delete(sysUserDataArea)
      .where(
        and(
          eq(sysUserDataArea.userId, targetUserId),
          eq(sysUserDataArea.dataAreaId, dataAreaId),
        ),
      );

    if ((result.rowCount ?? 0) === 0) {
      res.status(404).json({ error: "Доступ не найден" });
      return;
    }

    res.status(204).send();
  } catch (e) {
    next(e);
  }
});
