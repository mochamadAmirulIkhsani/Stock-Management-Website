-- Milestone 4.1: Purchasing settings, Inventory approval toggles, Approval Engine,
-- and approval status extensions for ADJ, OPN, TRF, and OUT.
-- Additive and idempotent for zero-data-loss upgrades from v1 / M3.

INSERT INTO "system_settings" ("key", "value", "updated_at")
VALUES
  (
    'pembelian',
    '{"defaultPpnPercent":11,"defaultPaymentTermsDays":30,"requirePrApproval":true,"requirePoApproval":true,"poApprovalThresholdIdr":0,"overduePoGraceDays":0}'::jsonb,
    now()
  ),
  (
    'inventaris',
    '{"requireAdjApproval":true,"requireOpnameApproval":true,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb,
    now()
  )
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "persetujuan_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_type" text NOT NULL,
	"document_id" integer NOT NULL,
	"document_number" text NOT NULL,
	"domain" text NOT NULL,
	"status" text DEFAULT 'MENUNGGU' NOT NULL,
	"cycle_number" integer DEFAULT 1 NOT NULL,
	"submitted_by" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"summary_amount_idr" numeric(18, 2),
	"gudang_id" integer REFERENCES "gudang"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persetujuan_requests_doc_type_valid" CHECK ("document_type" IN ('PR', 'PO', 'ADJ', 'OPN', 'TRF', 'OUT')),
	CONSTRAINT "persetujuan_requests_domain_valid" CHECK ("domain" IN ('PEMBELIAN', 'INVENTARIS')),
	CONSTRAINT "persetujuan_requests_status_valid" CHECK ("status" IN ('MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DITARIK_KEMBALI')),
	CONSTRAINT "persetujuan_requests_cycle_positive" CHECK ("cycle_number" >= 1)
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "persetujuan_requests_active_doc_uq"
  ON "persetujuan_requests" ("document_type", "document_id")
  WHERE "status" = 'MENUNGGU';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_requests_domain_status_idx"
  ON "persetujuan_requests" ("domain", "status", "submitted_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_requests_submitted_by_idx"
  ON "persetujuan_requests" ("submitted_by", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_requests_doc_idx"
  ON "persetujuan_requests" ("document_type", "document_id", "cycle_number" DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "persetujuan_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL REFERENCES "persetujuan_requests"("id") ON DELETE cascade,
	"document_type" text NOT NULL,
	"document_id" integer NOT NULL,
	"document_number" text NOT NULL,
	"domain" text NOT NULL,
	"cycle_number" integer DEFAULT 1 NOT NULL,
	"action" text NOT NULL,
	"actor_id" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persetujuan_history_doc_type_valid" CHECK ("document_type" IN ('PR', 'PO', 'ADJ', 'OPN', 'TRF', 'OUT')),
	CONSTRAINT "persetujuan_history_domain_valid" CHECK ("domain" IN ('PEMBELIAN', 'INVENTARIS')),
	CONSTRAINT "persetujuan_history_action_valid" CHECK ("action" IN ('DIAJUKAN', 'DITARIK_KEMBALI', 'DISETUJUI', 'DITOLAK', 'DIAJUKAN_ULANG'))
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "persetujuan_history_request_idx"
  ON "persetujuan_history" ("request_id", "created_at" ASC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_history_doc_idx"
  ON "persetujuan_history" ("document_type", "document_id", "created_at" ASC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_history_domain_created_idx"
  ON "persetujuan_history" ("domain", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "persetujuan_history_actor_idx"
  ON "persetujuan_history" ("actor_id", "created_at" DESC);--> statement-breakpoint

-- Extend penyesuaian_stok for approval workflow
ALTER TABLE "penyesuaian_stok"
  ADD COLUMN IF NOT EXISTS "submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "rejected_reason" text,
  ADD COLUMN IF NOT EXISTS "revision_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "penyesuaian_stok" DROP CONSTRAINT IF EXISTS "penyesuaian_stok_status_valid";--> statement-breakpoint
ALTER TABLE "penyesuaian_stok"
  ADD CONSTRAINT "penyesuaian_stok_status_valid"
  CHECK ("status" IN ('DRAFT', 'MENUNGGU_PERSETUJUAN', 'DITOLAK', 'SELESAI', 'DIBATALKAN', 'VOID'));--> statement-breakpoint

-- Extend stok_opname for approval workflow
ALTER TABLE "stok_opname"
  ADD COLUMN IF NOT EXISTS "submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "rejected_reason" text,
  ADD COLUMN IF NOT EXISTS "revision_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stok_opname" DROP CONSTRAINT IF EXISTS "stok_opname_status_valid";--> statement-breakpoint
ALTER TABLE "stok_opname"
  ADD CONSTRAINT "stok_opname_status_valid"
  CHECK ("status" IN ('DRAFT', 'MENUNGGU_PERSETUJUAN', 'DITOLAK', 'SELESAI', 'DIBATALKAN', 'VOID'));--> statement-breakpoint

-- Extend transfer_stok for approval workflow
ALTER TABLE "transfer_stok"
  ADD COLUMN IF NOT EXISTS "submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "rejected_reason" text,
  ADD COLUMN IF NOT EXISTS "revision_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfer_stok" DROP CONSTRAINT IF EXISTS "transfer_stok_status_valid";--> statement-breakpoint
ALTER TABLE "transfer_stok"
  ADD CONSTRAINT "transfer_stok_status_valid"
  CHECK ("status" IN ('DRAFT', 'MENUNGGU_PERSETUJUAN', 'DITOLAK', 'DALAM_PERJALANAN', 'DITERIMA', 'DIBATALKAN', 'VOID'));--> statement-breakpoint

-- Extend barang_keluar for approval workflow
ALTER TABLE "barang_keluar"
  ADD COLUMN IF NOT EXISTS "submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "rejected_reason" text,
  ADD COLUMN IF NOT EXISTS "revision_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "barang_keluar" DROP CONSTRAINT IF EXISTS "barang_keluar_status_valid";--> statement-breakpoint
ALTER TABLE "barang_keluar"
  ADD CONSTRAINT "barang_keluar_status_valid"
  CHECK ("status" IN ('DRAFT', 'MENUNGGU_PERSETUJUAN', 'DITOLAK', 'TERPOSTING', 'DIBATALKAN', 'DI_VOID'));
