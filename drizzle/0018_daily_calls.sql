CREATE TABLE "checkins" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"day" text NOT NULL,
	"slot" text NOT NULL,
	"status" text DEFAULT 'placing' NOT NULL,
	"note" text,
	"agenda" jsonb NOT NULL,
	"conversation_id" text,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"awaiting_confirm" boolean DEFAULT false NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"saved" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unconfirmed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"transcript" jsonb,
	"summary" text,
	"duration_sec" integer,
	"messaged_at" timestamp with time zone,
	"device_asks" integer DEFAULT 0 NOT NULL,
	"device_asked_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkins_conversation_id_unique" UNIQUE("conversation_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "checkin_calls" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "call_state" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "call_state_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "missed_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "checkins_user_day_slot" ON "checkins" USING btree ("user_id","day","slot");