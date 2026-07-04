CREATE TABLE "SyncSession" (
	"Id" serial PRIMARY KEY NOT NULL,
	"UserId" integer NOT NULL,
	"DataAreaId" integer NOT NULL,
	"Status" varchar(20) DEFAULT 'pending' NOT NULL,
	"ClientTimeDelta" bigint DEFAULT 0 NOT NULL,
	"ClientTimestamp" bigint,
	"SyncedAt" timestamp with time zone,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitDeps" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"ClientEventId" integer NOT NULL,
	"ClientDepEventId" integer NOT NULL,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitDocs" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"ClientEventId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitEvents" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitTagLinks" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"ClientEventId" integer,
	"ClientTagId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitTags" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SyncTransitTimelines" (
	"Id" serial PRIMARY KEY NOT NULL,
	"SessionId" integer NOT NULL,
	"ClientId" integer NOT NULL,
	"ServerId" integer,
	"DataAreaId" integer NOT NULL,
	"Operation" varchar(10) NOT NULL,
	"Payload" text NOT NULL,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "SyncSession" ADD CONSTRAINT "SyncSession_UserId_SysUserTable_Id_fk" FOREIGN KEY ("UserId") REFERENCES "public"."SysUserTable"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncSession" ADD CONSTRAINT "SyncSession_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitDeps" ADD CONSTRAINT "SyncTransitDeps_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitDeps" ADD CONSTRAINT "SyncTransitDeps_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitDocs" ADD CONSTRAINT "SyncTransitDocs_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitDocs" ADD CONSTRAINT "SyncTransitDocs_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitEvents" ADD CONSTRAINT "SyncTransitEvents_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitEvents" ADD CONSTRAINT "SyncTransitEvents_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTagLinks" ADD CONSTRAINT "SyncTransitTagLinks_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTagLinks" ADD CONSTRAINT "SyncTransitTagLinks_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTags" ADD CONSTRAINT "SyncTransitTags_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTags" ADD CONSTRAINT "SyncTransitTags_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTimelines" ADD CONSTRAINT "SyncTransitTimelines_SessionId_SyncSession_Id_fk" FOREIGN KEY ("SessionId") REFERENCES "public"."SyncSession"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SyncTransitTimelines" ADD CONSTRAINT "SyncTransitTimelines_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE no action ON UPDATE no action;