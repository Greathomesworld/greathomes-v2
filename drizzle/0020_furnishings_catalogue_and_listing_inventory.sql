-- Migration 0020: Furnishings, Fixtures & Appliances Master Catalogue and Resale/Rental Listing Inventory
-- Gate A (Preview only). Additive migration completely separate from public.amenities (203 master rows untouched).
-- Preserves all existing resale_listings and rental_listings rows without fabricating inventory.

-- 1. Master Furnishings Catalogue
CREATE TABLE IF NOT EXISTS "public"."furnishing_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "category" text NOT NULL,
  "default_unit" text DEFAULT 'UNIT' NOT NULL,
  "allowed_units" text[] DEFAULT ARRAY['UNIT']::text[] NOT NULL,
  "icon" text NOT NULL,
  "description" text,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- 2. Resale Listing Furnishings Inventory Association Table
CREATE TABLE IF NOT EXISTS "public"."resale_listing_furnishings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "resale_listing_id" text NOT NULL,
  "furnishing_item_id" uuid NOT NULL,
  "quantity" numeric(10, 2) DEFAULT 1.00 NOT NULL,
  "unit" text DEFAULT 'UNIT' NOT NULL,
  "brand" text,
  "condition" text,
  "specification" text,
  "internal_notes" text,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- 3. Rental Listing Furnishings Inventory Association Table
CREATE TABLE IF NOT EXISTS "public"."rental_listing_furnishings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "rental_listing_id" text NOT NULL,
  "furnishing_item_id" uuid NOT NULL,
  "quantity" numeric(10, 2) DEFAULT 1.00 NOT NULL,
  "unit" text DEFAULT 'UNIT' NOT NULL,
  "brand" text,
  "condition" text,
  "specification" text,
  "internal_notes" text,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- 4. Idempotent Foreign Keys, Uniqueness Constraints, and Domain CHECK Constraints
DO $$
BEGIN
  -- Master catalogue constraints
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_furnishing_items_slug') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "uq_furnishing_items_slug" UNIQUE ("slug");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_name_non_empty') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_name_non_empty"
      CHECK (BTRIM("name") <> '');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_slug_format') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_slug_format"
      CHECK ("slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_icon_format') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_icon_format"
      CHECK ("icon" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_sort_order_non_negative') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_sort_order_non_negative"
      CHECK ("sort_order" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_category') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_category"
      CHECK ("category" IN (
        'FURNITURE',
        'APPLIANCES',
        'ELECTRICAL_FITTINGS',
        'KITCHEN_BATH_FIXTURES',
        'INTERIOR_FINISHES'
      ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_default_unit') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_default_unit"
      CHECK ("default_unit" IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_allowed_units_bounds') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_allowed_units_bounds"
      CHECK (
        array_ndims("allowed_units") = 1
        AND cardinality("allowed_units") >= 1
        AND cardinality("allowed_units") <= 5
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_allowed_units_domain') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_allowed_units_domain"
      CHECK ("allowed_units" <@ ARRAY['UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT']::text[]);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_furnishing_items_default_in_allowed') THEN
    ALTER TABLE "public"."furnishing_items"
      ADD CONSTRAINT "chk_furnishing_items_default_in_allowed"
      CHECK ("default_unit" = ANY("allowed_units"));
  END IF;

  -- Resale listing furnishings FKs, uniqueness, and CHECK constraints
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_resale_listing_furnishings_listing') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "fk_resale_listing_furnishings_listing"
      FOREIGN KEY ("resale_listing_id")
      REFERENCES "public"."resale_listings" ("id")
      ON DELETE CASCADE
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_resale_listing_furnishings_item') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "fk_resale_listing_furnishings_item"
      FOREIGN KEY ("furnishing_item_id")
      REFERENCES "public"."furnishing_items" ("id")
      ON DELETE RESTRICT
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_resale_listing_furnishings_listing_item') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "uq_resale_listing_furnishings_listing_item"
      UNIQUE ("resale_listing_id", "furnishing_item_id");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listing_furnishings_unit') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "chk_resale_listing_furnishings_unit"
      CHECK ("unit" IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listing_furnishings_quantity') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "chk_resale_listing_furnishings_quantity"
      CHECK (
        "quantity" > 0
        AND "quantity" <= 999999.99
        AND CASE
          WHEN "unit" IN ('UNIT', 'SET', 'PAIR') THEN "quantity" >= 1 AND MOD("quantity", 1) = 0
          ELSE true
        END
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listing_furnishings_condition') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "chk_resale_listing_furnishings_condition"
      CHECK ("condition" IS NULL OR "condition" IN ('NEW', 'GOOD', 'FAIR', 'NEEDS_ATTENTION'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listing_furnishings_sort_order_non_negative') THEN
    ALTER TABLE "public"."resale_listing_furnishings"
      ADD CONSTRAINT "chk_resale_listing_furnishings_sort_order_non_negative"
      CHECK ("sort_order" >= 0);
  END IF;

  -- Rental listing furnishings FKs, uniqueness, and CHECK constraints
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_rental_listing_furnishings_listing') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "fk_rental_listing_furnishings_listing"
      FOREIGN KEY ("rental_listing_id")
      REFERENCES "public"."rental_listings" ("id")
      ON DELETE CASCADE
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_rental_listing_furnishings_item') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "fk_rental_listing_furnishings_item"
      FOREIGN KEY ("furnishing_item_id")
      REFERENCES "public"."furnishing_items" ("id")
      ON DELETE RESTRICT
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_rental_listing_furnishings_listing_item') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "uq_rental_listing_furnishings_listing_item"
      UNIQUE ("rental_listing_id", "furnishing_item_id");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listing_furnishings_unit') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "chk_rental_listing_furnishings_unit"
      CHECK ("unit" IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listing_furnishings_quantity') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "chk_rental_listing_furnishings_quantity"
      CHECK (
        "quantity" > 0
        AND "quantity" <= 999999.99
        AND CASE
          WHEN "unit" IN ('UNIT', 'SET', 'PAIR') THEN "quantity" >= 1 AND MOD("quantity", 1) = 0
          ELSE true
        END
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listing_furnishings_condition') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "chk_rental_listing_furnishings_condition"
      CHECK ("condition" IS NULL OR "condition" IN ('NEW', 'GOOD', 'FAIR', 'NEEDS_ATTENTION'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listing_furnishings_sort_order_non_negative') THEN
    ALTER TABLE "public"."rental_listing_furnishings"
      ADD CONSTRAINT "chk_rental_listing_furnishings_sort_order_non_negative"
      CHECK ("sort_order" >= 0);
  END IF;
END $$;
--> statement-breakpoint

-- 5. Transaction-Safe Database Triggers for Catalogue allowed_units Enforcement
-- Uses FOR SHARE on furnishing_items during inventory writes so concurrent allowed_units
-- updates on the same catalogue item serialize safely under READ COMMITTED isolation.
CREATE OR REPLACE FUNCTION "public"."enforce_listing_furnishing_allowed_unit"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_item_slug text;
  v_allowed_units text[];
BEGIN
  SELECT "slug", "allowed_units"
    INTO v_item_slug, v_allowed_units
  FROM "public"."furnishing_items"
  WHERE "id" = NEW."furnishing_item_id"
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Furnishing item % does not exist.', NEW."furnishing_item_id"
      USING ERRCODE = '23503';
  END IF;

  IF NOT (NEW."unit" = ANY(v_allowed_units)) THEN
    RAISE EXCEPTION 'Unit "%" is not allowed for furnishing item "%". Allowed units: %.',
      NEW."unit",
      v_item_slug,
      array_to_string(v_allowed_units, ', ')
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Guards furnishing_items.allowed_units against NULL elements, duplicate elements,
-- and removing any unit currently referenced by resale or rental inventory rows.
CREATE OR REPLACE FUNCTION "public"."enforce_furnishing_item_allowed_units_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_null_count integer;
  v_distinct_count integer;
  v_resale_conflicts integer;
  v_rental_conflicts integer;
BEGIN
  SELECT
    COUNT(*) FILTER (WHERE u IS NULL)::int,
    COUNT(DISTINCT u)::int
  INTO v_null_count, v_distinct_count
  FROM unnest(NEW."allowed_units") AS u;

  IF v_null_count > 0 THEN
    RAISE EXCEPTION 'Furnishing item "%" cannot contain NULL entries in allowed_units.', NEW."slug"
      USING ERRCODE = '23514';
  END IF;

  IF v_distinct_count <> cardinality(NEW."allowed_units") THEN
    RAISE EXCEPTION 'Furnishing item "%" cannot contain duplicate entries in allowed_units.', NEW."slug"
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND (OLD."allowed_units" IS DISTINCT FROM NEW."allowed_units") THEN
    SELECT COUNT(*)::int INTO v_resale_conflicts
    FROM "public"."resale_listing_furnishings"
    WHERE "furnishing_item_id" = NEW."id"
      AND NOT ("unit" = ANY(NEW."allowed_units"));

    SELECT COUNT(*)::int INTO v_rental_conflicts
    FROM "public"."rental_listing_furnishings"
    WHERE "furnishing_item_id" = NEW."id"
      AND NOT ("unit" = ANY(NEW."allowed_units"));

    IF v_resale_conflicts > 0 OR v_rental_conflicts > 0 THEN
      RAISE EXCEPTION 'Cannot remove unit(s) from allowed_units on furnishing item "%": referenced by % resale and % rental inventory row(s).',
        NEW."slug",
        v_resale_conflicts,
        v_rental_conflicts
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_resale_listing_furnishings_allowed_unit" ON "public"."resale_listing_furnishings";
CREATE TRIGGER "trg_resale_listing_furnishings_allowed_unit"
  BEFORE INSERT OR UPDATE OF "furnishing_item_id", "unit"
  ON "public"."resale_listing_furnishings"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."enforce_listing_furnishing_allowed_unit"();
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_rental_listing_furnishings_allowed_unit" ON "public"."rental_listing_furnishings";
CREATE TRIGGER "trg_rental_listing_furnishings_allowed_unit"
  BEFORE INSERT OR UPDATE OF "furnishing_item_id", "unit"
  ON "public"."rental_listing_furnishings"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."enforce_listing_furnishing_allowed_unit"();
--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_furnishing_items_allowed_units_integrity" ON "public"."furnishing_items";
CREATE TRIGGER "trg_furnishing_items_allowed_units_integrity"
  BEFORE INSERT OR UPDATE OF "allowed_units"
  ON "public"."furnishing_items"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."enforce_furnishing_item_allowed_units_integrity"();
--> statement-breakpoint

-- 6. Supporting Indexes
CREATE INDEX IF NOT EXISTS "idx_furnishing_items_category_sort"
  ON "public"."furnishing_items" ("category", "sort_order", "name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_furnishing_items_active"
  ON "public"."furnishing_items" ("is_active", "category", "sort_order");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_furnishing_items_name_lower"
  ON "public"."furnishing_items" (LOWER(BTRIM("name")));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_resale_listing_furnishings_listing_sort"
  ON "public"."resale_listing_furnishings" ("resale_listing_id", "sort_order", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_resale_listing_furnishings_item"
  ON "public"."resale_listing_furnishings" ("furnishing_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rental_listing_furnishings_listing_sort"
  ON "public"."rental_listing_furnishings" ("rental_listing_id", "sort_order", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rental_listing_furnishings_item"
  ON "public"."rental_listing_furnishings" ("furnishing_item_id");
--> statement-breakpoint

-- 7. Idempotent Seed of Restored Approved 36-Item Furnishings Master Catalogue
-- Category distribution: FURNITURE (11), APPLIANCES (7), ELECTRICAL_FITTINGS (7), KITCHEN_BATH_FIXTURES (6), INTERIOR_FINISHES (5)
INSERT INTO "public"."furnishing_items" (
  "name", "slug", "category", "default_unit", "allowed_units", "icon", "description", "sort_order", "is_active"
)
VALUES
  -- FURNITURE (11)
  ('Wardrobe', 'wardrobe', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET','RUNNING_FT','SQ_FT']::text[], 'door-closed', 'Built-in or freestanding bedroom cupboards and sliding or hinged wardrobes.', 10, true),
  ('Bed', 'bed', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET']::text[], 'bed-double', 'King, queen, or single bed frames with or without storage and mattress.', 20, true),
  ('Sofa', 'sofa', 'FURNITURE', 'SET', ARRAY['SET','UNIT']::text[], 'sofa', 'Living room sofa set, L-shaped sectional, or lounge seating. Record seater configuration in specification.', 30, true),
  ('Dining Table', 'dining-table', 'FURNITURE', 'SET', ARRAY['SET','UNIT']::text[], 'utensils', 'Dining table or dining table with chairs set. Record seating capacity (e.g., 6-seater) in specification.', 40, true),
  ('Chairs', 'chairs', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET','PAIR']::text[], 'armchair', 'Dining, lounge, accent, ergonomic, or balcony chairs.', 50, true),
  ('Study Table', 'study-table', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET']::text[], 'lamp-desk', 'Work-from-home desk, study workstation, or wall-mounted study unit.', 60, true),
  ('Shoe Rack', 'shoe-rack', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET']::text[], 'footprints', 'Entryway or foyer footwear cabinet or storage rack.', 70, true),
  ('Dressing Table', 'dressing-table', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET']::text[], 'square-user', 'Bedroom vanity dresser unit with mirror and storage drawers.', 80, true),
  ('TV Unit', 'tv-unit', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET','RUNNING_FT']::text[], 'monitor', 'Media console, entertainment wall unit, or floating TV cabinet.', 90, true),
  ('Center / Coffee Table', 'center-table', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET']::text[], 'table', 'Living room center table, coffee table, or nesting side table set.', 100, true),
  ('Crockery / Storage Unit', 'crockery-unit', 'FURNITURE', 'UNIT', ARRAY['UNIT','SET','RUNNING_FT']::text[], 'archive', 'Dining-area crockery cabinet, sideboard, or tall storage unit.', 110, true),

  -- APPLIANCES (7)
  ('Air Conditioner', 'air-conditioner', 'APPLIANCES', 'UNIT', ARRAY['UNIT','SET']::text[], 'snowflake', 'Split, window, or VRV air-conditioning units. Record tonnage and inverter details in specification.', 120, true),
  ('Refrigerator', 'refrigerator', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'refrigerator', 'Single-door, double-door, or side-by-side refrigerator. Record litre capacity in specification.', 130, true),
  ('Washing Machine', 'washing-machine', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'washing-machine', 'Front-load, top-load, or washer-dryer appliance. Record kg load capacity in specification.', 140, true),
  ('Microwave', 'microwave', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'microwave', 'Solo, grill, or convection microwave oven. Record litre capacity in specification.', 150, true),
  ('Television', 'television', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'tv', 'LED, QLED, OLED, or smart TV installed in living room or bedrooms. Record screen size in specification.', 160, true),
  ('Water Purifier', 'water-purifier', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'droplets', 'RO, UV, or UF drinking water purifier installed in the kitchen.', 170, true),
  ('Dishwasher', 'dishwasher', 'APPLIANCES', 'UNIT', ARRAY['UNIT']::text[], 'sparkles', 'Built-in or freestanding kitchen dishwasher. Record place-setting capacity in specification.', 180, true),

  -- ELECTRICAL_FITTINGS (7)
  ('Ceiling Fan', 'ceiling-fan', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT','SET']::text[], 'fan', 'Standard, BLDC, or decorative ceiling fans installed across rooms.', 190, true),
  ('Exhaust Fan', 'exhaust-fan', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT','SET']::text[], 'wind', 'Kitchen and bathroom ventilation exhaust fans.', 200, true),
  ('Geyser', 'geyser', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT']::text[], 'thermometer', 'Storage or instant electric/gas water heater in bathrooms or kitchen. Record litre capacity in specification.', 210, true),
  ('Lights & Fixtures', 'lights-and-fixtures', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT','SET']::text[], 'lightbulb', 'LED panel lights, tube lights, chandeliers, wall sconces, and cove/pendant luminaires (distinct from electrical switchboards and modular switches).', 220, true),
  ('Modular Switches', 'modular-switches', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT','SET']::text[], 'toggle-right', 'Electrical switchboards, modular switches, power sockets, fan regulators, and dimmer plates across rooms (distinct from lights and fixtures).', 230, true),
  ('Inverter & Battery Backup', 'inverter-backup', 'ELECTRICAL_FITTINGS', 'SET', ARRAY['SET','UNIT']::text[], 'battery-charging', 'In-unit electrical inverter/UPS power backup system (distinct from building-level DG power backup amenity).', 240, true),
  ('Smart Door Lock / Video Door Phone', 'smart-door-lock', 'ELECTRICAL_FITTINGS', 'UNIT', ARRAY['UNIT','SET']::text[], 'lock', 'Unit-level digital smart lock or in-home video door phone handset.', 250, true),

  -- KITCHEN_BATH_FIXTURES (6)
  ('Modular Kitchen', 'modular-kitchen', 'KITCHEN_BATH_FIXTURES', 'SET', ARRAY['SET','UNIT','RUNNING_FT','SQ_FT']::text[], 'chef-hat', 'Factory-finished modular kitchen cabinetry, base/wall units, and countertop layout.', 260, true),
  ('Kitchen Chimney', 'kitchen-chimney', 'KITCHEN_BATH_FIXTURES', 'UNIT', ARRAY['UNIT']::text[], 'air-vent', 'Wall-mounted or island kitchen exhaust chimney hood. Record suction capacity in specification.', 270, true),
  ('Built-in Hob / Gas Stove', 'built-in-hob', 'KITCHEN_BATH_FIXTURES', 'UNIT', ARRAY['UNIT','SET']::text[], 'flame', 'Built-in gas hob, induction cooktop, or countertop stove unit. Record burner count in specification.', 280, true),
  ('Bathroom Fittings', 'bathroom-fittings', 'KITCHEN_BATH_FIXTURES', 'SET', ARRAY['SET','UNIT']::text[], 'shower-head', 'Sanitaryware, diverters, mixers, taps, and bath accessories per bathroom.', 290, true),
  ('Bathroom Vanity & Mirror', 'bathroom-vanity', 'KITCHEN_BATH_FIXTURES', 'UNIT', ARRAY['UNIT','SET']::text[], 'frame', 'Under-counter washbasin vanity storage cabinet and bathroom mirror unit.', 300, true),
  ('Shower Enclosure / Glass Partition', 'shower-enclosure', 'KITCHEN_BATH_FIXTURES', 'UNIT', ARRAY['UNIT','SET','SQ_FT']::text[], 'grid-2x2', 'Toughened glass shower cubicle or dry-wet bathroom glass partition.', 310, true),

  -- INTERIOR_FINISHES (5)
  ('False Ceiling', 'false-ceiling', 'INTERIOR_FINISHES', 'SQ_FT', ARRAY['SQ_FT','SET','UNIT']::text[], 'layers', 'Gypsum, POP, or wooden drop ceiling with recessed lighting cutouts.', 320, true),
  ('Curtains', 'curtains', 'INTERIOR_FINISHES', 'SET', ARRAY['SET','PAIR','UNIT','RUNNING_FT']::text[], 'panel-left', 'Drapery, sheer, and blackout curtains with rods or tracks.', 330, true),
  ('Blinds', 'blinds', 'INTERIOR_FINISHES', 'UNIT', ARRAY['UNIT','SET','SQ_FT']::text[], 'blinds', 'Roller, Venetian, Roman, or zebra window blinds.', 340, true),
  ('Wall Panels', 'wall-panels', 'INTERIOR_FINISHES', 'SQ_FT', ARRAY['SQ_FT','SET','UNIT','RUNNING_FT']::text[], 'layout-grid', 'Fluted wood, WPC, charcoal louver, acoustic, or decorative wall cladding panels.', 350, true),
  ('Wallpaper & Accent Wall Finish', 'wallpaper-accent-finish', 'INTERIOR_FINISHES', 'SQ_FT', ARRAY['SQ_FT','UNIT','SET']::text[], 'wallpaper', 'Designer wallpaper, stone veneer, or textured accent wall finishes (distinct from structural wall panels).', 360, true)
ON CONFLICT ("slug") DO NOTHING;
