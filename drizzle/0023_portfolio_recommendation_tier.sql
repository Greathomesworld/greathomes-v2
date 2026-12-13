ALTER TABLE "public"."portfolio_property_items"
  ADD COLUMN IF NOT EXISTS "recommendation_tier" text;
--> statement-breakpoint
ALTER TABLE "public"."portfolio_property_items"
  DROP CONSTRAINT IF EXISTS "chk_portfolio_items_recommendation_tier";
--> statement-breakpoint
ALTER TABLE "public"."portfolio_property_items"
  ADD CONSTRAINT "chk_portfolio_items_recommendation_tier"
  CHECK ("recommendation_tier" IS NULL OR "recommendation_tier" IN ('BEST_MATCH', 'ALTERNATIVE'));
--> statement-breakpoint
WITH ranked_recommended AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY portfolio_id
      ORDER BY sort_order ASC, created_at ASC, id ASC
    ) AS rn
  FROM "public"."portfolio_property_items"
  WHERE "advisor_recommended" = true AND "recommendation_tier" IS NULL
)
UPDATE "public"."portfolio_property_items" ppi
SET "recommendation_tier" = CASE WHEN rr.rn = 1 THEN 'BEST_MATCH' ELSE 'ALTERNATIVE' END
FROM ranked_recommended rr
WHERE ppi.id = rr.id;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_portfolio_items_single_best_match"
  ON "public"."portfolio_property_items" ("portfolio_id")
  WHERE "recommendation_tier" = 'BEST_MATCH';
--> statement-breakpoint
ALTER TABLE "public"."portfolio_version_item_snapshots"
  ADD COLUMN IF NOT EXISTS "recommendation_tier" text;
--> statement-breakpoint
ALTER TABLE "public"."portfolio_version_item_snapshots"
  DROP CONSTRAINT IF EXISTS "chk_portfolio_ver_snapshots_recommendation_tier";
--> statement-breakpoint
ALTER TABLE "public"."portfolio_version_item_snapshots"
  ADD CONSTRAINT "chk_portfolio_ver_snapshots_recommendation_tier"
  CHECK ("recommendation_tier" IS NULL OR "recommendation_tier" IN ('BEST_MATCH', 'ALTERNATIVE'));
--> statement-breakpoint
WITH ranked_ver_recommended AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY version_id
      ORDER BY sort_order ASC, created_at ASC, id ASC
    ) AS rn
  FROM "public"."portfolio_version_item_snapshots"
  WHERE "advisor_recommended" = true AND "recommendation_tier" IS NULL
)
UPDATE "public"."portfolio_version_item_snapshots" pvs
SET "recommendation_tier" = CASE WHEN rvr.rn = 1 THEN 'BEST_MATCH' ELSE 'ALTERNATIVE' END
FROM ranked_ver_recommended rvr
WHERE pvs.id = rvr.id;
