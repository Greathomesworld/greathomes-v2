-- Migration 0022: Property Portfolio Engine (Phase 1 — Backend Foundation)
-- Strictly additive & idempotent schema for portfolio clients, portfolios, curated items,
-- immutable version snapshots, and sharing event records.

-- 1. portfolio_clients
CREATE TABLE IF NOT EXISTS "public"."portfolio_clients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id" text REFERENCES "public"."customers"("id") ON DELETE SET NULL,
  "source_enquiry_id" text REFERENCES "public"."enquiries"("id") ON DELETE SET NULL,
  "full_name" text NOT NULL,
  "email" text,
  "phone" text,
  "whatsapp_number" text,
  "city" text,
  "requirement_summary" text,
  "budget_min" numeric(19, 4),
  "budget_max" numeric(19, 4),
  "preferred_bedrooms" jsonb,
  "preferred_locations" jsonb,
  "preferred_property_types" jsonb,
  "transaction_intent" text NOT NULL DEFAULT 'BUY',
  "notes" text,
  "assigned_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "created_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_clients_name_nonempty') THEN
    ALTER TABLE "public"."portfolio_clients"
      ADD CONSTRAINT "chk_portfolio_clients_name_nonempty" CHECK (BTRIM("full_name") <> '');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_clients_intent') THEN
    ALTER TABLE "public"."portfolio_clients"
      ADD CONSTRAINT "chk_portfolio_clients_intent" CHECK ("transaction_intent" IN ('BUY', 'RENT', 'INVEST', 'BOTH'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_clients_budget_min_nonneg') THEN
    ALTER TABLE "public"."portfolio_clients"
      ADD CONSTRAINT "chk_portfolio_clients_budget_min_nonneg" CHECK ("budget_min" IS NULL OR "budget_min" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_clients_budget_max_nonneg') THEN
    ALTER TABLE "public"."portfolio_clients"
      ADD CONSTRAINT "chk_portfolio_clients_budget_max_nonneg" CHECK ("budget_max" IS NULL OR "budget_max" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_clients_budget_range') THEN
    ALTER TABLE "public"."portfolio_clients"
      ADD CONSTRAINT "chk_portfolio_clients_budget_range" CHECK ("budget_min" IS NULL OR "budget_max" IS NULL OR "budget_max" >= "budget_min");
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_portfolio_clients_assigned_staff" ON "public"."portfolio_clients" ("assigned_staff_id", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_clients_created_by_staff" ON "public"."portfolio_clients" ("created_by_staff_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_clients_customer_id" ON "public"."portfolio_clients" ("customer_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_clients_source_enquiry" ON "public"."portfolio_clients" ("source_enquiry_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_clients_updated_at" ON "public"."portfolio_clients" ("updated_at" DESC);
--> statement-breakpoint

-- 2. property_portfolios
CREATE TABLE IF NOT EXISTS "public"."property_portfolios" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "portfolio_code" text NOT NULL UNIQUE,
  "client_id" uuid NOT NULL REFERENCES "public"."portfolio_clients"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "subtitle" text,
  "advisor_intro_note" text,
  "status" text NOT NULL DEFAULT 'DRAFT',
  "owner_staff_id" text NOT NULL REFERENCES "public"."staff_users"("id") ON DELETE RESTRICT,
  "assigned_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "advisor_name_override" text,
  "advisor_role_override" text,
  "advisor_phone_override" text,
  "advisor_whatsapp_override" text,
  "advisor_email_override" text,
  "show_comparison_matrix" boolean NOT NULL DEFAULT true,
  "default_share_expiry_days" integer NOT NULL DEFAULT 30,
  "default_brochure_expiry_days" integer NOT NULL DEFAULT 30,
  "latest_version_number" integer NOT NULL DEFAULT 0,
  "last_generated_at" timestamp with time zone,
  "last_shared_at" timestamp with time zone,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_property_portfolios_title_nonempty') THEN
    ALTER TABLE "public"."property_portfolios"
      ADD CONSTRAINT "chk_property_portfolios_title_nonempty" CHECK (BTRIM("title") <> '');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_property_portfolios_status') THEN
    ALTER TABLE "public"."property_portfolios"
      ADD CONSTRAINT "chk_property_portfolios_status" CHECK ("status" IN ('DRAFT', 'READY', 'SHARED', 'ARCHIVED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_property_portfolios_share_expiry_bounds') THEN
    ALTER TABLE "public"."property_portfolios"
      ADD CONSTRAINT "chk_property_portfolios_share_expiry_bounds" CHECK ("default_share_expiry_days" >= 1 AND "default_share_expiry_days" <= 365);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_property_portfolios_brochure_expiry_bounds') THEN
    ALTER TABLE "public"."property_portfolios"
      ADD CONSTRAINT "chk_property_portfolios_brochure_expiry_bounds" CHECK ("default_brochure_expiry_days" >= 1 AND "default_brochure_expiry_days" <= 365);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_property_portfolios_latest_version_nonneg') THEN
    ALTER TABLE "public"."property_portfolios"
      ADD CONSTRAINT "chk_property_portfolios_latest_version_nonneg" CHECK ("latest_version_number" >= 0);
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_property_portfolios_client" ON "public"."property_portfolios" ("client_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_property_portfolios_owner_status" ON "public"."property_portfolios" ("owner_staff_id", "status", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_property_portfolios_assigned_status" ON "public"."property_portfolios" ("assigned_staff_id", "status", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_property_portfolios_status_updated" ON "public"."property_portfolios" ("status", "updated_at" DESC);
--> statement-breakpoint

-- 3. portfolio_property_items
CREATE TABLE IF NOT EXISTS "public"."portfolio_property_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "portfolio_id" uuid NOT NULL REFERENCES "public"."property_portfolios"("id") ON DELETE CASCADE,
  "item_type" text NOT NULL,
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE RESTRICT,
  "resale_listing_id" text REFERENCES "public"."resale_listings"("id") ON DELETE RESTRICT,
  "rental_listing_id" text REFERENCES "public"."rental_listings"("id") ON DELETE RESTRICT,
  "project_configuration_id" uuid,
  "sort_order" integer NOT NULL DEFAULT 0,
  "advisor_recommended" boolean NOT NULL DEFAULT false,
  "advisor_notes" text,
  "curated_media_ids" jsonb,
  "include_brochure_link" boolean NOT NULL DEFAULT false,
  "price_override_amount" numeric(19, 4),
  "price_override_label" text,
  "price_override_note" text,
  "price_override_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "price_override_at" timestamp with time zone,
  "added_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_portfolio_items_project_configuration') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "fk_portfolio_items_project_configuration"
      FOREIGN KEY ("project_id", "project_configuration_id")
      REFERENCES "public"."project_configurations"("project_id", "id")
      ON DELETE SET NULL ("project_configuration_id")
      ON UPDATE NO ACTION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_item_type') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_item_type"
      CHECK ("item_type" IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_target_integrity') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_target_integrity"
      CHECK (
        ("item_type" = 'PROJECT' AND "project_id" IS NOT NULL AND "resale_listing_id" IS NULL AND "rental_listing_id" IS NULL)
        OR ("item_type" = 'RESALE_LISTING' AND "project_id" IS NULL AND "resale_listing_id" IS NOT NULL AND "rental_listing_id" IS NULL)
        OR ("item_type" = 'RENTAL_LISTING' AND "project_id" IS NULL AND "resale_listing_id" IS NULL AND "rental_listing_id" IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_config_project_only') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_config_project_only"
      CHECK ("project_configuration_id" IS NULL OR "item_type" = 'PROJECT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_brochure_project_only') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_brochure_project_only"
      CHECK ("item_type" = 'PROJECT' OR "include_brochure_link" = false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_sort_order_nonneg') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_sort_order_nonneg"
      CHECK ("sort_order" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_items_price_override_positive') THEN
    ALTER TABLE "public"."portfolio_property_items"
      ADD CONSTRAINT "chk_portfolio_items_price_override_positive"
      CHECK ("price_override_amount" IS NULL OR "price_override_amount" > 0);
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_portfolio_items_portfolio_sort" ON "public"."portfolio_property_items" ("portfolio_id", "sort_order", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_portfolio_items_portfolio_project" ON "public"."portfolio_property_items" ("portfolio_id", "project_id") WHERE "project_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_portfolio_items_portfolio_resale" ON "public"."portfolio_property_items" ("portfolio_id", "resale_listing_id") WHERE "resale_listing_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_portfolio_items_portfolio_rental" ON "public"."portfolio_property_items" ("portfolio_id", "rental_listing_id") WHERE "rental_listing_id" IS NOT NULL;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."enforce_portfolio_items_max_limit"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_count integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.portfolio_id = OLD.portfolio_id THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM "public"."property_portfolios" WHERE "id" = NEW.portfolio_id FOR UPDATE;

  SELECT COUNT(*) INTO current_count
  FROM "public"."portfolio_property_items"
  WHERE "portfolio_id" = NEW.portfolio_id;

  IF current_count >= 12 THEN
    RAISE EXCEPTION 'PORTFOLIO_MAX_ITEMS_EXCEEDED: A property portfolio cannot exceed 12 properties.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_enforce_portfolio_items_max_limit') THEN
    CREATE TRIGGER "trg_enforce_portfolio_items_max_limit"
      BEFORE INSERT OR UPDATE OF "portfolio_id" ON "public"."portfolio_property_items"
      FOR EACH ROW
      EXECUTE FUNCTION "public"."enforce_portfolio_items_max_limit"();
  END IF;
END $$;
--> statement-breakpoint

-- 4. portfolio_versions
CREATE TABLE IF NOT EXISTS "public"."portfolio_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "portfolio_id" uuid NOT NULL REFERENCES "public"."property_portfolios"("id") ON DELETE CASCADE,
  "version_number" integer NOT NULL,
  "version_status" text NOT NULL DEFAULT 'READY',
  "item_count" integer NOT NULL DEFAULT 0,
  "portfolio_header_snapshot" jsonb NOT NULL,
  "comparison_matrix_snapshot" jsonb,
  "pdf_storage_provider" text,
  "pdf_storage_key" text,
  "pdf_filename" text,
  "pdf_file_size_bytes" integer,
  "pdf_page_count" integer,
  "pdf_checksum_sha256" text,
  "share_expiry_days" integer NOT NULL DEFAULT 30,
  "brochure_access_expiry_days" integer NOT NULL DEFAULT 30,
  "generated_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "generated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_portfolio_versions_portfolio_ver') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "uq_portfolio_versions_portfolio_ver" UNIQUE ("portfolio_id", "version_number");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_status') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_status" CHECK ("version_status" IN ('GENERATING', 'READY', 'FAILED', 'SUPERSEDED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_number_positive') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_number_positive" CHECK ("version_number" >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_item_count_bounds') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_item_count_bounds" CHECK ("item_count" >= 0 AND "item_count" <= 12);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_share_expiry_bounds') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_share_expiry_bounds" CHECK ("share_expiry_days" >= 1 AND "share_expiry_days" <= 365);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_brochure_expiry_bounds') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_brochure_expiry_bounds" CHECK ("brochure_access_expiry_days" >= 1 AND "brochure_access_expiry_days" <= 365);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_pdf_size_nonneg') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_pdf_size_nonneg" CHECK ("pdf_file_size_bytes" IS NULL OR "pdf_file_size_bytes" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_pdf_pages_nonneg') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_pdf_pages_nonneg" CHECK ("pdf_page_count" IS NULL OR "pdf_page_count" >= 0);
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_portfolio_versions_portfolio_ver_desc" ON "public"."portfolio_versions" ("portfolio_id", "version_number" DESC);
--> statement-breakpoint

-- 5. portfolio_version_item_snapshots
CREATE TABLE IF NOT EXISTS "public"."portfolio_version_item_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "version_id" uuid NOT NULL REFERENCES "public"."portfolio_versions"("id") ON DELETE CASCADE,
  "portfolio_item_id" uuid REFERENCES "public"."portfolio_property_items"("id") ON DELETE SET NULL,
  "item_type" text NOT NULL,
  "project_id" uuid REFERENCES "public"."projects"("id") ON DELETE SET NULL,
  "resale_listing_id" text REFERENCES "public"."resale_listings"("id") ON DELETE SET NULL,
  "rental_listing_id" text REFERENCES "public"."rental_listings"("id") ON DELETE SET NULL,
  "project_configuration_id" uuid,
  "sort_order" integer NOT NULL DEFAULT 0,
  "advisor_recommended" boolean NOT NULL DEFAULT false,
  "advisor_notes" text,
  "include_brochure_link" boolean NOT NULL DEFAULT false,
  "displayed_price_label" text NOT NULL,
  "displayed_price_amount" numeric(19, 4),
  "is_price_override" boolean NOT NULL DEFAULT false,
  "price_override_note" text,
  "canonical_public_url" text NOT NULL,
  "snapshot_data" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_ver_snapshots_item_type') THEN
    ALTER TABLE "public"."portfolio_version_item_snapshots"
      ADD CONSTRAINT "chk_portfolio_ver_snapshots_item_type" CHECK ("item_type" IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_ver_snapshots_sort_nonneg') THEN
    ALTER TABLE "public"."portfolio_version_item_snapshots"
      ADD CONSTRAINT "chk_portfolio_ver_snapshots_sort_nonneg" CHECK ("sort_order" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_ver_snapshots_brochure_project_only') THEN
    ALTER TABLE "public"."portfolio_version_item_snapshots"
      ADD CONSTRAINT "chk_portfolio_ver_snapshots_brochure_project_only" CHECK ("item_type" = 'PROJECT' OR "include_brochure_link" = false);
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_portfolio_ver_snapshots_version_sort" ON "public"."portfolio_version_item_snapshots" ("version_id", "sort_order");
--> statement-breakpoint

-- 6. portfolio_sharing_events
CREATE TABLE IF NOT EXISTS "public"."portfolio_sharing_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "portfolio_id" uuid NOT NULL REFERENCES "public"."property_portfolios"("id") ON DELETE CASCADE,
  "version_id" uuid NOT NULL REFERENCES "public"."portfolio_versions"("id") ON DELETE CASCADE,
  "share_channel" text NOT NULL,
  "recipient_name" text,
  "recipient_phone" text,
  "share_token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "revoked_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "delivery_status" text NOT NULL DEFAULT 'PREPARED',
  "access_count" integer NOT NULL DEFAULT 0,
  "last_accessed_at" timestamp with time zone,
  "shared_by_staff_id" text REFERENCES "public"."staff_users"("id") ON DELETE SET NULL,
  "metadata" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_sharing_channel') THEN
    ALTER TABLE "public"."portfolio_sharing_events"
      ADD CONSTRAINT "chk_portfolio_sharing_channel" CHECK ("share_channel" IN ('LINK', 'WHATSAPP_MVP', 'EMAIL', 'DIRECT_DOWNLOAD'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_sharing_delivery_status') THEN
    ALTER TABLE "public"."portfolio_sharing_events"
      ADD CONSTRAINT "chk_portfolio_sharing_delivery_status" CHECK ("delivery_status" IN ('PREPARED', 'SENT', 'ACTIVE', 'EXPIRED', 'REVOKED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_sharing_access_count_nonneg') THEN
    ALTER TABLE "public"."portfolio_sharing_events"
      ADD CONSTRAINT "chk_portfolio_sharing_access_count_nonneg" CHECK ("access_count" >= 0);
  END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_portfolio_sharing_portfolio" ON "public"."portfolio_sharing_events" ("portfolio_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_sharing_version" ON "public"."portfolio_sharing_events" ("version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_portfolio_sharing_expires" ON "public"."portfolio_sharing_events" ("expires_at");
