CREATE TABLE "SysAccessRequest" (
	"Id" serial PRIMARY KEY NOT NULL,
	"RequesterId" integer NOT NULL,
	"DataAreaId" integer NOT NULL,
	"Status" varchar(20) DEFAULT 'pending' NOT NULL,
	"RequestedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"RespondedAt" timestamp with time zone,
	"RespondedBy" integer
);
--> statement-breakpoint
ALTER TABLE "SysDataAreaTable" ADD COLUMN "OwnerId" integer;--> statement-breakpoint
ALTER TABLE "SysDataAreaTable" ADD CONSTRAINT "SysDataAreaTable_OwnerId_SysUserTable_Id_fk" FOREIGN KEY ("OwnerId") REFERENCES "public"."SysUserTable"("Id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SysAccessRequest" ADD CONSTRAINT "SysAccessRequest_RequesterId_SysUserTable_Id_fk" FOREIGN KEY ("RequesterId") REFERENCES "public"."SysUserTable"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SysAccessRequest" ADD CONSTRAINT "SysAccessRequest_DataAreaId_SysDataAreaTable_Id_fk" FOREIGN KEY ("DataAreaId") REFERENCES "public"."SysDataAreaTable"("Id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SysAccessRequest" ADD CONSTRAINT "SysAccessRequest_RespondedBy_SysUserTable_Id_fk" FOREIGN KEY ("RespondedBy") REFERENCES "public"."SysUserTable"("Id") ON DELETE set null ON UPDATE no action;