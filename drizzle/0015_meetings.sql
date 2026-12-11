CREATE TABLE "meetings" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"source" text DEFAULT 'upload' NOT NULL,
	"drive_file_id" text,
	"media_url" text,
	"media_type" text DEFAULT 'video/mp4' NOT NULL,
	"file_name" text,
	"size_bytes" integer,
	"duration_sec" integer,
	"recorded_at" timestamp with time zone NOT NULL,
	"lead_id" text,
	"project_id" text,
	"match_method" text,
	"match_note" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"transcript" jsonb,
	"insights" jsonb,
	"photos" jsonb,
	"applied_to" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meetings_drive_file_id_unique" UNIQUE("drive_file_id")
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "taste" jsonb;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "taste" jsonb;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;