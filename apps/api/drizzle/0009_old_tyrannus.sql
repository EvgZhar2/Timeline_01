CREATE TABLE "SyncTransitEventTimelines" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"ClientEventId" integer,
	"ClientTimelineId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "SyncTransitEventTimelines" ADD CONSTRAINT "SyncTransitEventTimelines_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitEventTimelines" ADD CONSTRAINT "SyncTransitEventTimelines_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;