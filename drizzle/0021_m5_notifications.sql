CREATE TABLE IF NOT EXISTS "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipient_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"group_code" text NOT NULL,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"document_type" text,
	"document_id" integer,
	"document_number" text,
	"href" text,
	"dedup_key" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_recipient_read_created_idx" ON "notifications" ("recipient_user_id", "is_read", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_dedup_key_idx" ON "notifications" ("dedup_key");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_alert_states" (
	"dedup_key" text PRIMARY KEY NOT NULL,
	"group_code" text NOT NULL,
	"alert_level" text DEFAULT 'ACTIVE' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_triggered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_notification_preferences" (
	"user_id" integer PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"low_stock_enabled" boolean DEFAULT true NOT NULL,
	"operational_enabled" boolean DEFAULT true NOT NULL,
	"security_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
INSERT INTO "system_settings" ("key", "value", "updated_at")
VALUES (
	'notifikasi',
	'{"lowStock":true,"approval":true,"operational":true,"security":true}'::jsonb,
	now()
)
ON CONFLICT ("key") DO NOTHING;
