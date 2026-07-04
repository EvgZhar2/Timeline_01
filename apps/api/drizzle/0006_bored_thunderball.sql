-- Create default DataArea if not exists
INSERT INTO "SysDataAreaTable" ("Name", "Description", "IsPersonal")
SELECT 'Default', 'Область по умолчанию (миграция)', false
WHERE NOT EXISTS (SELECT 1 FROM "SysDataAreaTable" WHERE "Name" = 'Default');

-- Set all NULL DataAreaId values to the Default area
DO $$
DECLARE
  default_id INTEGER;
BEGIN
  SELECT "Id" INTO default_id FROM "SysDataAreaTable" WHERE "Name" = 'Default' LIMIT 1;

  UPDATE "DocumentEventLink" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "DocumentTable" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "EventDependencyLink" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "EventTable" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "EventTimelineLink" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "TagEventLink" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "TagTable" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
  UPDATE "TimelineTable" SET "DataAreaId" = default_id WHERE "DataAreaId" IS NULL;
END $$;

ALTER TABLE "DocumentEventLink" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "DocumentTable" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "EventDependencyLink" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "EventTable" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "EventTimelineLink" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "TagEventLink" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "TagTable" ALTER COLUMN "DataAreaId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "TimelineTable" ALTER COLUMN "DataAreaId" SET NOT NULL;
