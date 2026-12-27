ALTER TABLE "store_settings" ADD COLUMN IF NOT EXISTS "npwp" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN IF NOT EXISTS "telepon" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN IF NOT EXISTS "email_usaha" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN IF NOT EXISTS "website" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "failed_login_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "first_failed_login_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp with time zone;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'system_settings_updated_by_users_id_fk'
	) THEN
		ALTER TABLE "system_settings"
			ADD CONSTRAINT "system_settings_updated_by_users_id_fk"
			FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
INSERT INTO "system_settings" ("key", "value") VALUES
	('umum', '{"currency":"IDR","timezone":"Asia/Jakarta","dateFormat":"DD/MM/YYYY","supportContact":null}'::jsonb),
	('keamanan', '{"passwordMinLength":8,"passwordRequireAlphanumeric":true,"passwordRequireSymbols":false,"lockoutMaxAttempts":5,"lockoutWindowMinutes":15,"lockoutDurationMinutes":15,"sessionTtlDays":7,"idleTimeoutMinutes":480}'::jsonb)
ON CONFLICT ("key") DO NOTHING;
