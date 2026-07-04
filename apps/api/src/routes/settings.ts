import { Router } from "express";
import { eq } from "drizzle-orm";
import { settingsUpdateSchema } from "@timeline/shared";
import { db } from "../db/index.js";
import { sysUserTable } from "../db/schema.js";
import { getSettings, putSettings } from "../services/settings/settingsService.js";
import { authenticate } from "../middleware/authenticate.js";

export const settingsRouter = Router();

settingsRouter.use(authenticate);

settingsRouter.use(async (req, res, next) => {
  const [user] = await db
    .select()
    .from(sysUserTable)
    .where(eq(sysUserTable.id, req.user!.userId))
    .limit(1);

  if (!user || user.login !== "admin") {
    res.status(403).json({ error: "Требуются права администратора" });
    return;
  }
  next();
});

settingsRouter.get("/", async (_req, res, next) => {
  try {
    res.json({ settings: await getSettings() });
  } catch (e) {
    next(e);
  }
});

settingsRouter.put("/", async (req, res, next) => {
  try {
    const { settings } = settingsUpdateSchema.parse(req.body);
    const updated = await putSettings(settings);
    res.json({ settings: updated });
  } catch (e) {
    next(e);
  }
});
