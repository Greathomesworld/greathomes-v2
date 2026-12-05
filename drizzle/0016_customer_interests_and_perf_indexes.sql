-- ============================================================================
-- Great Homes V2 — Phase 7.3: Customer Interests & CRM/Timeline Perf Indexes
-- Migration: 0016_customer_interests_and_perf_indexes.sql
--
-- STATUS: PREPARED FOR GATE C REVIEW — DO NOT EXECUTE WITHOUT APPROVAL.
--         Execute transactionally via approved migration runner against
--         Neon Preview branch test_DB ONLY after Gate C sign-off.
--
-- Purpose:
--   1. Create 4 composite performance indexes on existing CRM and visitor
--      timeline tables to support ownership-scoped queues and keyset-paginated
--      Customer 360 event timelines:
--        - idx_enquiries_assigned_status_created
--        - idx_site_visits_assigned_status
--        - idx_visitor_events_customer_type_occurred
--        - idx_visitor_events_customer_occurred_id_desc
--   2. Create additive customer_interests table with 9 FK constraints (including
--      composite (project_id, configuration_id) -> project_configurations(project_id, id)),
--      9 CHECK constraints (including strict interest_type <-> typed FK mutual
--      exclusivity & OTHER zero-target semantics), and 3 supporting indexes:
--        - idx_customer_interests_customer_status_signal
--        - idx_customer_interests_location
--        - idx_customer_interests_project
--
-- Safety:
--   - 100% additive & idempotent (CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS).
--   - Zero DROP, TRUNCATE, DELETE, UPDATE, or ALTER on existing tables.
--   - Zero CONCURRENTLY keywords (executes cleanly inside BEGIN ... COMMIT).
-- ============================================================================

-- 1. Composite Performance Indexes for CRM Queues & Customer 360 Timelines
CREATE INDEX IF NOT EXISTS "idx_enquiries_assigned_status_created"
  ON "enquiries" ("assigned_to", "status", "created_at" DESC);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_site_visits_assigned_status"
  ON "site_visits" ("assigned_to", "status");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_visitor_events_customer_type_occurred"
  ON "visitor_events" ("customer_id", "event_type", "occurred_at" DESC);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_visitor_events_customer_occurred_id_desc"
  ON "visitor_events" ("customer_id", "occurred_at" DESC, "id" DESC);
--> statement-breakpoint

-- 2. Customer Interests Ledger (Unified Buying Intelligence)
CREATE TABLE IF NOT EXISTS "customer_interests" (
  "id" text PRIMARY KEY NOT NULL,
  "customer_id" text NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
  "visitor_id" text REFERENCES "visitors"("id") ON DELETE SET NULL,
  "source_enquiry_id" text REFERENCES "enquiries"("id") ON DELETE SET NULL,
  "interest_type" text NOT NULL,
  "project_id" uuid REFERENCES "projects"("id") ON DELETE CASCADE,
  "resale_listing_id" text REFERENCES "resale_listings"("id") ON DELETE CASCADE,
  "rental_listing_id" text REFERENCES "rental_listings"("id") ON DELETE CASCADE,
  "configuration_id" uuid REFERENCES "project_configurations"("id") ON DELETE CASCADE,
  "location_id" uuid REFERENCES "locations"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "preferred_bhk" numeric(4, 1),
  "area_basis" text,
  "budget_min" integer,
  "budget_max" integer,
  "status" text DEFAULT 'ACTIVE' NOT NULL,
  "priority" integer DEFAULT 100 NOT NULL,
  "notes" text,
  "evidence_summary" jsonb,
  "last_signal_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "fk_customer_interests_project_config"
    FOREIGN KEY ("project_id", "configuration_id")
    REFERENCES "project_configurations"("project_id", "id")
    ON DELETE CASCADE
    ON UPDATE NO ACTION,
  CONSTRAINT "chk_customer_interests_interest_type"
    CHECK ("interest_type" IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING', 'CONFIGURATION', 'LOCATION', 'OTHER')),
  CONSTRAINT "chk_customer_interests_target_integrity"
    CHECK (
      (
        "interest_type" = 'PROJECT'
        AND "project_id" IS NOT NULL
        AND "resale_listing_id" IS NULL
        AND "rental_listing_id" IS NULL
        AND "configuration_id" IS NULL
        AND "location_id" IS NULL
      )
      OR (
        "interest_type" = 'RESALE_LISTING'
        AND "project_id" IS NULL
        AND "resale_listing_id" IS NOT NULL
        AND "rental_listing_id" IS NULL
        AND "configuration_id" IS NULL
        AND "location_id" IS NULL
      )
      OR (
        "interest_type" = 'RENTAL_LISTING'
        AND "project_id" IS NULL
        AND "resale_listing_id" IS NULL
        AND "rental_listing_id" IS NOT NULL
        AND "configuration_id" IS NULL
        AND "location_id" IS NULL
      )
      OR (
        "interest_type" = 'CONFIGURATION'
        AND "project_id" IS NOT NULL
        AND "resale_listing_id" IS NULL
        AND "rental_listing_id" IS NULL
        AND "configuration_id" IS NOT NULL
        AND "location_id" IS NULL
      )
      OR (
        "interest_type" = 'LOCATION'
        AND "project_id" IS NULL
        AND "resale_listing_id" IS NULL
        AND "rental_listing_id" IS NULL
        AND "configuration_id" IS NULL
        AND "location_id" IS NOT NULL
      )
      OR (
        "interest_type" = 'OTHER'
        AND "project_id" IS NULL
        AND "resale_listing_id" IS NULL
        AND "rental_listing_id" IS NULL
        AND "configuration_id" IS NULL
        AND "location_id" IS NULL
      )
    ),
  CONSTRAINT "chk_customer_interests_preferred_bhk"
    CHECK (
      "preferred_bhk" IS NULL
      OR (
        "preferred_bhk" >= 1.0
        AND "preferred_bhk" <= 99.5
        AND MOD(("preferred_bhk" * 2), 1) = 0
      )
    ),
  CONSTRAINT "chk_customer_interests_area_basis"
    CHECK ("area_basis" IS NULL OR "area_basis" IN ('CARPET', 'BUILT_UP', 'SUPER_BUILT_UP')),
  CONSTRAINT "chk_customer_interests_budget_min_nonneg"
    CHECK ("budget_min" IS NULL OR "budget_min" >= 0),
  CONSTRAINT "chk_customer_interests_budget_max_nonneg"
    CHECK ("budget_max" IS NULL OR "budget_max" >= 0),
  CONSTRAINT "chk_customer_interests_budget_range"
    CHECK ("budget_min" IS NULL OR "budget_max" IS NULL OR "budget_max" >= "budget_min"),
  CONSTRAINT "chk_customer_interests_status"
    CHECK ("status" IN ('ACTIVE', 'PAUSED', 'CONVERTED', 'ARCHIVED')),
  CONSTRAINT "chk_customer_interests_priority_nonneg"
    CHECK ("priority" >= 0)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_customer_interests_customer_status_signal"
  ON "customer_interests" ("customer_id", "status", "last_signal_at" DESC);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_customer_interests_location"
  ON "customer_interests" ("location_id");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_customer_interests_project"
  ON "customer_interests" ("project_id");
