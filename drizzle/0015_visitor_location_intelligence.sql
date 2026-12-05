-- ============================================================================
-- Great Homes V2 — Phase 7: Location Intelligence & Visitor Geolocation
-- Migration: 0015_visitor_location_intelligence.sql
--
-- STATUS: AUTHORED & OFFLINE-VERIFIED ONLY — DO NOT EXECUTE AUTOMATICALLY.
--         Execute manually on Preview (test_DB) after explicit operator review
--         and confirmation of 0000..0014 reconciliation.
--
-- Purpose:
--   1. Create visitor_locations (first-party geographic observation ledger
--      strictly separating IP-derived approximate origin from explicit
--      browser GPS coordinates; zero raw IP storage).
--   2. Create visitor_location_consents (auditable consent lifecycle ledger
--      supporting NOT_ASKED, GRANTED, DENIED, REVOKED, EXPIRED with 365-day
--      retention window).
--   3. Create visitor_location_sessions (active browsing session geographic
--      origin, GPS opt-in state, movement delta tracking, and nearest Kolkata
--      micro-market attribution).
--   4. Create location_retention_runs (audit log for automated/manual
--      retention enforcement: 90d anon telemetry, 180d IP geo, 30d precise
--      GPS nullification, 365d consent records).
--
-- Safety:
--   - 100% additive & idempotent (CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS).
--   - Zero DROP, TRUNCATE, DELETE, or ALTER on existing tables.
--   - Zero locks on existing business tables beyond standard FK validation.
-- ============================================================================

-- 1. Visitor Locations Observation Ledger
CREATE TABLE IF NOT EXISTS "visitor_locations" (
  "id" text PRIMARY KEY NOT NULL,
  "visitor_id" text NOT NULL REFERENCES "visitors"("id") ON DELETE CASCADE,
  "session_id" text REFERENCES "visitor_sessions"("id") ON DELETE CASCADE,
  "customer_id" text REFERENCES "customers"("id") ON DELETE SET NULL,
  "source_type" text NOT NULL,
  "source_header" text,
  "consent_state" text DEFAULT 'NOT_ASKED' NOT NULL,
  "country_code" text,
  "country_name" text,
  "region_code" text,
  "region_name" text,
  "city" text,
  "postal_code" text,
  "timezone" text,
  "approx_latitude" numeric(9, 6),
  "approx_longitude" numeric(9, 6),
  "precise_latitude" numeric(9, 6),
  "precise_longitude" numeric(9, 6),
  "accuracy_meters" integer,
  "nearest_location_id" uuid REFERENCES "locations"("id") ON DELETE SET NULL,
  "nearest_location_name" text,
  "nearest_distance_km" numeric(8, 2),
  "movement_delta_km" numeric(8, 2),
  "is_significant_move" boolean DEFAULT false NOT NULL,
  "ip_hash" text,
  "retention_expires_at" timestamp with time zone,
  "precise_expires_at" timestamp with time zone,
  "observed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_visitor_locations_source_type"
    CHECK ("source_type" IN ('IP_EDGE', 'IP_FALLBACK', 'BROWSER_GPS', 'MANUAL_SELECTION')),
  CONSTRAINT "chk_visitor_locations_consent_state"
    CHECK ("consent_state" IN ('NOT_ASKED', 'GRANTED', 'DENIED', 'REVOKED', 'EXPIRED')),
  CONSTRAINT "chk_visitor_locations_approx_lat_bounds"
    CHECK ("approx_latitude" IS NULL OR ("approx_latitude" >= -90 AND "approx_latitude" <= 90)),
  CONSTRAINT "chk_visitor_locations_approx_lng_bounds"
    CHECK ("approx_longitude" IS NULL OR ("approx_longitude" >= -180 AND "approx_longitude" <= 180)),
  CONSTRAINT "chk_visitor_locations_precise_lat_bounds"
    CHECK ("precise_latitude" IS NULL OR ("precise_latitude" >= -90 AND "precise_latitude" <= 90)),
  CONSTRAINT "chk_visitor_locations_precise_lng_bounds"
    CHECK ("precise_longitude" IS NULL OR ("precise_longitude" >= -180 AND "precise_longitude" <= 180)),
  CONSTRAINT "chk_visitor_locations_precise_requires_gps_consent"
    CHECK (
      ("precise_latitude" IS NULL AND "precise_longitude" IS NULL)
      OR ("source_type" = 'BROWSER_GPS' AND "consent_state" = 'GRANTED')
    )
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_visitor_locations_visitor_observed"
  ON "visitor_locations" ("visitor_id", "observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_customer_observed"
  ON "visitor_locations" ("customer_id", "observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_session_observed"
  ON "visitor_locations" ("session_id", "observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_source_observed"
  ON "visitor_locations" ("source_type", "observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_city_region"
  ON "visitor_locations" ("country_code", "region_name", "city");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_nearest_location"
  ON "visitor_locations" ("nearest_location_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_retention_expires"
  ON "visitor_locations" ("retention_expires_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_locations_precise_expires"
  ON "visitor_locations" ("precise_expires_at");
--> statement-breakpoint

-- 2. Visitor Location Consent Ledger
CREATE TABLE IF NOT EXISTS "visitor_location_consents" (
  "id" text PRIMARY KEY NOT NULL,
  "visitor_id" text NOT NULL REFERENCES "visitors"("id") ON DELETE CASCADE,
  "customer_id" text REFERENCES "customers"("id") ON DELETE SET NULL,
  "consent_status" text DEFAULT 'NOT_ASKED' NOT NULL,
  "trigger_context" text,
  "policy_version" text DEFAULT 'v1' NOT NULL,
  "granted_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_visitor_loc_consents_status"
    CHECK ("consent_status" IN ('NOT_ASKED', 'GRANTED', 'DENIED', 'REVOKED', 'EXPIRED'))
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_visitor_loc_consents_visitor"
  ON "visitor_location_consents" ("visitor_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_consents_customer"
  ON "visitor_location_consents" ("customer_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_consents_status"
  ON "visitor_location_consents" ("consent_status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_consents_expires"
  ON "visitor_location_consents" ("expires_at");
--> statement-breakpoint

-- 3. Visitor Location Sessions Summary & Movement Trajectory
CREATE TABLE IF NOT EXISTS "visitor_location_sessions" (
  "session_id" text PRIMARY KEY NOT NULL REFERENCES "visitor_sessions"("id") ON DELETE CASCADE,
  "visitor_id" text NOT NULL REFERENCES "visitors"("id") ON DELETE CASCADE,
  "customer_id" text REFERENCES "customers"("id") ON DELETE SET NULL,
  "origin_country_code" text,
  "origin_country_name" text,
  "origin_region_name" text,
  "origin_city" text,
  "origin_timezone" text,
  "origin_source_type" text,
  "origin_latitude" numeric(9, 6),
  "origin_longitude" numeric(9, 6),
  "gps_shared" boolean DEFAULT false NOT NULL,
  "latest_gps_latitude" numeric(9, 6),
  "latest_gps_longitude" numeric(9, 6),
  "latest_gps_accuracy_meters" integer,
  "latest_gps_observed_at" timestamp with time zone,
  "nearest_location_id" uuid REFERENCES "locations"("id") ON DELETE SET NULL,
  "nearest_location_name" text,
  "nearest_distance_km" numeric(8, 2),
  "movement_count" integer DEFAULT 0 NOT NULL,
  "significant_move_count" integer DEFAULT 0 NOT NULL,
  "max_movement_km" numeric(8, 2) DEFAULT 0 NOT NULL,
  "last_observed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_visitor_loc_sessions_visitor"
  ON "visitor_location_sessions" ("visitor_id", "last_observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_sessions_customer"
  ON "visitor_location_sessions" ("customer_id", "last_observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_sessions_gps_shared"
  ON "visitor_location_sessions" ("gps_shared", "last_observed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_visitor_loc_sessions_nearest_loc"
  ON "visitor_location_sessions" ("nearest_location_id");
--> statement-breakpoint

-- 4. Retention Maintenance Audit Log
CREATE TABLE IF NOT EXISTS "location_retention_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "triggered_by_staff_id" text REFERENCES "staff_users"("id") ON DELETE SET NULL,
  "dry_run" boolean DEFAULT false NOT NULL,
  "anonymous_telemetry_purged" integer DEFAULT 0 NOT NULL,
  "ip_locations_purged" integer DEFAULT 0 NOT NULL,
  "precise_gps_cleared" integer DEFAULT 0 NOT NULL,
  "consents_purged" integer DEFAULT 0 NOT NULL,
  "executed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_location_retention_runs_executed"
  ON "location_retention_runs" ("executed_at");
