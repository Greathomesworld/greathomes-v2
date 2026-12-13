import { pgTable, serial, text, timestamp, uuid, pgEnum, decimal, boolean, integer, index, uniqueIndex, unique, foreignKey, check, jsonb, varchar, doublePrecision } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Enums
export const projectStatusEnum = pgEnum('project_status', ['UPCOMING', 'NEW_LAUNCH', 'UNDER_CONSTRUCTION', 'READY_TO_MOVE', 'COMPLETED', 'SOLD_OUT']);
export const projectLifecycleStatusEnum = pgEnum('project_lifecycle_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const propertyTypeEnum = pgEnum('property_type', ['APARTMENT', 'FLAT', 'VILLA', 'INDEPENDENT_HOUSE', 'PLOT', 'DUPLEX', 'PENTHOUSE']);
export const priceBasisEnum = pgEnum('price_basis', ['CARPET_AREA', 'BUILT_UP_AREA', 'SUPER_BUILT_UP_AREA']);
export const reraStatusEnum = pgEnum('rera_status', ['NOT_PROVIDED', 'PROVIDED', 'VERIFIED']);
export const locationTypeEnum = pgEnum('location_type', ['STATE', 'DISTRICT', 'CITY', 'DISCOVERY_REGION', 'AREA', 'NEIGHBOURHOOD']);
export const locationStatusEnum = pgEnum('location_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const developerStatusEnum = pgEnum('developer_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const configurationAvailabilityStatusEnum = pgEnum('configuration_availability_status', [
  'AVAILABLE',
  'LIMITED',
  'ON_REQUEST',
  'SOLD_OUT',
  'NOT_AVAILABLE',
]);

// Developers
export const developers = pgTable('developers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  shortDescription: text('short_description'),
  description: text('description'),
  websiteUrl: text('website_url'),
  status: developerStatusEnum('status').default('DRAFT').notNull(),
  featured: boolean('featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Developer Media
export const developerMedia = pgTable('developer_media', {
  id: uuid('id').primaryKey().defaultRandom(),
  developerId: uuid('developer_id').references(() => developers.id).notNull(),
  mediaType: text('media_type').notNull(), // 'IMAGE'
  category: text('category').notNull(), // 'LOGO', 'BRAND', 'OFFICE', 'EDITORIAL'
  url: text('url').notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Developer SEO
export const developerSeo = pgTable('developer_seo', {
  id: uuid('id').primaryKey().defaultRandom(),
  developerId: uuid('developer_id').references(() => developers.id).notNull(),
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  canonicalUrl: text('canonical_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Locations
export const locations = pgTable('locations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  type: locationTypeEnum('type').notNull(),
  parentId: uuid('parent_id').references((): any => locations.id),
  description: text('description'),
  shortDescription: text('short_description'),
  latitude: decimal('latitude', { precision: 9, scale: 6 }),
  longitude: decimal('longitude', { precision: 9, scale: 6 }),
  // PostGIS spatial data placeholder
  geometry: text('geometry'), 
  status: locationStatusEnum('status').default('DRAFT').notNull(),
  featured: boolean('featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Projects
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  developerId: uuid('developer_id').references(() => developers.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id).notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  shortDescription: text('short_description'),
  description: text('description'),
  status: projectStatusEnum('status').notNull(),
  lifecycleStatus: projectLifecycleStatusEnum('lifecycle_status').default('DRAFT').notNull(),
  propertyType: propertyTypeEnum('property_type').notNull(),
  startingPrice: decimal('starting_price', { precision: 19, scale: 4 }),
  priceOnRequest: boolean('price_on_request').default(false).notNull(),
  projectArea: text('project_area'),
  towerCount: integer('tower_count'),
  totalUnits: integer('total_units'),
  floors: text('floors'),
  possession: text('possession'),
  latitude: decimal('latitude', { precision: 9, scale: 6 }),
  longitude: decimal('longitude', { precision: 9, scale: 6 }),
  address: text('address'),
  coordinateSource: varchar('coordinate_source', { length: 40 }).default('NONE'),
  coordinateVerificationStatus: varchar('coordinate_verification_status', { length: 40 }).default('LOCATION_PENDING'),
  coordinateVerifiedAt: timestamp('coordinate_verified_at', { withTimezone: true }),
  coordinateVerifiedBy: text('coordinate_verified_by'),
  coordinateNotes: text('coordinate_notes'),
  coordinateEvidenceUrl: text('coordinate_evidence_url'),
  featured: boolean('featured').default(false).notNull(),
  isPublished: boolean('is_published').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_projects_coordinate_verification_status').on(table.coordinateVerificationStatus),
]);

// Project Configurations
export const projectConfigurations = pgTable('project_configurations', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  name: text('name').notNull(),
  bedroomCount: decimal('bedroom_count', { precision: 4, scale: 1 }),
  typology: text('typology').default('APARTMENT').notNull(),
  carpetArea: decimal('carpet_area', { precision: 12, scale: 2 }),
  builtUpArea: decimal('built_up_area', { precision: 12, scale: 2 }),
  superBuiltUpArea: decimal('super_built_up_area', { precision: 12, scale: 2 }),
  price: decimal('price', { precision: 19, scale: 4 }).notNull(),
  priceBasis: priceBasisEnum('price_basis').notNull(),
  priceOnRequest: boolean('price_on_request').default(false).notNull(),
  floorPlanMediaId: text('floor_plan_media_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  unique('project_configurations_project_id_id_unique').on(table.projectId, table.id),
  index('idx_project_configurations_typology_bhk').on(table.typology, table.bedroomCount),
]);

// Project RERA
export const projectRera = pgTable('project_rera', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  status: reraStatusEnum('status').default('NOT_PROVIDED').notNull(),
  authority: text('authority'),
  registrationNumber: text('registration_number'),
  verifiedAt: timestamp('verified_at'),
  verifiedBy: text('verified_by'),
  internalNotes: text('internal_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Project Media
export const projectMedia = pgTable('project_media', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  mediaId: text('media_id'),
  configurationId: uuid('configuration_id').references(() => projectConfigurations.id, { onDelete: 'set null' }),
  mediaType: text('media_type').notNull(),
  category: text('category').notNull(),
  url: text('url').notNull(),
  altText: text('alt_text'),
  caption: text('caption'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_project_media_project_type_sort').on(table.projectId, table.mediaType, table.sortOrder),
]);

// Amenities
export const amenities = pgTable('amenities', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  category: text('category').default('GENERAL').notNull(),
  icon: text('icon'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Project Amenities
export const projectAmenities = pgTable('project_amenities', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  amenityId: uuid('amenity_id').references(() => amenities.id).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Project FAQs
export const projectFaqs = pgTable('project_faqs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  isPublished: boolean('is_published').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Project SEO
export const projectSeo = pgTable('project_seo', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  canonicalUrl: text('canonical_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Project Considerations (Editorial Overrides & Intelligence)
export const projectConsiderations = pgTable('project_considerations', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  section: text('section').notNull(), // 'WHY_CONSIDER' | 'THINGS_TO_KEEP_IN_MIND'
  title: text('title').notNull(),
  description: text('description').notNull(),
  sourceType: text('source_type').default('EDITORIAL').notNull(), // 'GENERATED' | 'EDITORIAL'
  sortOrder: integer('sort_order').default(0).notNull(),
  isVisible: boolean('is_visible').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_project_considerations_project_id').on(table.projectId),
  index('idx_project_considerations_section').on(table.section),
  index('idx_project_considerations_is_visible').on(table.isVisible),
]);

// Places
export const places = pgTable('places', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  categoryDisplay: text('category_display'),
  latitude: decimal('latitude', { precision: 9, scale: 6 }).notNull(),
  longitude: decimal('longitude', { precision: 9, scale: 6 }).notNull(),
  address: text('address'),
  locality: text('locality'),
  corridor: varchar('corridor', { length: 80 }),
  city: text('city').notNull(),
  isVerified: boolean('is_verified').default(true).notNull(),
  operationalStatus: varchar('operational_status', { length: 32 }).default('OPERATIONAL').notNull(),
  importanceTier: varchar('importance_tier', { length: 24 }).default('PRIMARY').notNull(),
  sourceProvider: varchar('source_provider', { length: 40 }).default('LEGACY_SEED').notNull(),
  externalProviderId: varchar('external_provider_id', { length: 120 }),
  lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
  dataProvenance: text('data_provenance'),
  coordinatePrecisionStatus: varchar('coordinate_precision_status', { length: 48 })
    .default('UNVERIFIED_LEGACY_COORDINATE')
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_places_verified_operational_geo').on(
    table.isVerified,
    table.operationalStatus,
    table.category,
    table.latitude,
    table.longitude
  ),
  index('idx_places_corridor').on(table.corridor),
  uniqueIndex('idx_places_source_external_id_unique')
    .on(table.sourceProvider, table.externalProviderId)
    .where(sql`${table.externalProviderId} IS NOT NULL`),
  check(
    'chk_places_coordinate_precision_status',
    sql`${table.coordinatePrecisionStatus} IN ('VERIFIED_ENTRANCE', 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE', 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW', 'UNVERIFIED_LEGACY_COORDINATE')`
  ),
]);

// Resale Listings
export const resaleListings = pgTable('resale_listings', {
  id: text('id').primaryKey(),
  slug: text('slug'),
  projectId: uuid('project_id').references(() => projects.id),
  projectConfigurationId: uuid('project_configuration_id'),
  propertyType: text('property_type').notNull(),
  typology: text('typology').default('APARTMENT').notNull(),
  configuration: text('configuration'),
  bedroomCount: decimal('bedroom_count', { precision: 4, scale: 1 }),
  bathroomCount: integer('bathroom_count'),
  balconyCount: integer('balcony_count'),
  coveredParking: integer('covered_parking'),
  openParking: integer('open_parking'),
  propertyAgeYears: integer('property_age_years'),
  totalFloors: integer('total_floors'),
  isCornerPlot: boolean('is_corner_plot'),
  headline: varchar('headline', { length: 200 }),
  carpetArea: decimal('carpet_area', { precision: 12, scale: 2 }),
  builtUpArea: decimal('built_up_area', { precision: 12, scale: 2 }),
  superBuiltUpArea: decimal('super_built_up_area', { precision: 12, scale: 2 }),
  plotArea: decimal('plot_area', { precision: 12, scale: 2 }),
  askingPrice: decimal('asking_price', { precision: 19, scale: 4 }).notNull(),
  furnishing: text('furnishing'),
  facing: text('facing').notNull(),
  floorCategory: text('floor_category'),
  possession: text('possession').notNull(),
  possessionDate: timestamp('possession_date'),
  description: text('description'),
  customLocalityDisplay: text('custom_locality_display'),
  customProjectDisplay: text('custom_project_display'),
  listingPartyType: text('listing_party_type').notNull(),
  listingPartyDisplayName: text('listing_party_display_name'),
  ownerName: text('owner_name'),
  ownerPhone: text('owner_phone'),
  ownerEmail: text('owner_email'),
  brokerName: text('broker_name'),
  brokerPhone: text('broker_phone'),
  brokerEmail: text('broker_email'),
  privatePhone: text('private_phone'),
  privateEmail: text('private_email'),
  internalNotes: text('internal_notes'),
  source: text('source'),
  crmId: text('crm_id'),
  lifecycleStatus: text('lifecycle_status').notNull(),
  verificationStatus: text('verification_status').notNull(),
  verifiedAt: timestamp('verified_at'),
  verifiedBy: text('verified_by'),
  locationId: uuid('location_id').references(() => locations.id),
  latitude: decimal('latitude', { precision: 9, scale: 6 }),
  longitude: decimal('longitude', { precision: 9, scale: 6 }),
  geometry: text('geometry'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  // Migration 0019 enforces PG15+ column-targeted `ON DELETE SET NULL ("project_configuration_id")`
  // so deleting a project configuration preserves both the listing row and its project_id.
  foreignKey({
    columns: [table.projectId, table.projectConfigurationId],
    foreignColumns: [projectConfigurations.projectId, projectConfigurations.id],
    name: 'fk_resale_listings_project_configuration',
  }).onDelete('set null').onUpdate('no action'),
  check(
    'chk_resale_listings_typology',
    sql`${table.typology} IN ('APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER')`
  ),
  check(
    'chk_resale_listings_bedroom_count_half_step',
    sql`${table.bedroomCount} IS NULL OR (${table.bedroomCount} >= 1.0 AND ${table.bedroomCount} <= 99.5 AND MOD((${table.bedroomCount} * 2)::numeric, 1) = 0)`
  ),
  check(
    'chk_resale_listings_bedroom_completeness',
    sql`CASE WHEN ${table.typology} = 'STUDIO' OR ${table.propertyType}::text = 'PLOT' THEN ${table.bedroomCount} IS NULL ELSE ${table.bedroomCount} IS NOT NULL END`
  ),
  check(
    'chk_resale_listings_config_requires_project',
    sql`${table.projectConfigurationId} IS NULL OR ${table.projectId} IS NOT NULL`
  ),
  check(
    'chk_resale_listings_bathroom_count_bounds',
    sql`${table.bathroomCount} IS NULL OR (${table.bathroomCount} >= 1 AND ${table.bathroomCount} <= 30)`
  ),
  check(
    'chk_resale_listings_bathroom_count_plot_null',
    sql`CASE WHEN ${table.propertyType}::text = 'PLOT' THEN ${table.bathroomCount} IS NULL ELSE TRUE END`
  ),
  check(
    'chk_resale_listings_balcony_count_bounds',
    sql`${table.balconyCount} IS NULL OR (${table.balconyCount} >= 0 AND ${table.balconyCount} <= 20)`
  ),
  check(
    'chk_resale_listings_covered_parking_bounds',
    sql`${table.coveredParking} IS NULL OR (${table.coveredParking} >= 0 AND ${table.coveredParking} <= 20)`
  ),
  check(
    'chk_resale_listings_open_parking_bounds',
    sql`${table.openParking} IS NULL OR (${table.openParking} >= 0 AND ${table.openParking} <= 20)`
  ),
  check(
    'chk_resale_listings_property_age_years_bounds',
    sql`${table.propertyAgeYears} IS NULL OR (${table.propertyAgeYears} >= 0 AND ${table.propertyAgeYears} <= 200)`
  ),
  check(
    'chk_resale_listings_total_floors_bounds',
    sql`${table.totalFloors} IS NULL OR (${table.totalFloors} >= 0 AND ${table.totalFloors} <= 200 AND ((${table.propertyType}::text = 'PLOT' AND ${table.totalFloors} = 0) OR (${table.propertyType}::text <> 'PLOT' AND ${table.totalFloors} >= 1)))`
  ),
  check(
    'chk_resale_listings_corner_plot_applicability',
    sql`${table.isCornerPlot} IS NULL OR ((${table.propertyType}::text = 'PLOT' AND ${table.typology} = 'OTHER') OR (${table.propertyType}::text IN ('INDEPENDENT_HOUSE', 'VILLA') AND ${table.typology} IN ('VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER')) OR (${table.propertyType}::text = 'DUPLEX' AND ${table.typology} IN ('VILLA', 'BUNGALOW')))`
  ),
  index('idx_resale_listings_location_id').on(table.locationId),
  index('idx_resale_listings_lifecycle_verif').on(table.lifecycleStatus, table.verificationStatus),
  index('idx_resale_listings_typology').on(table.typology),
  index('idx_resale_listings_project_config')
    .on(table.projectId, table.projectConfigurationId)
    .where(sql`${table.projectConfigurationId} IS NOT NULL`),
  uniqueIndex('uq_resale_listings_slug_not_null')
    .on(sql`LOWER(BTRIM(${table.slug}))`)
    .where(sql`${table.slug} IS NOT NULL AND BTRIM(${table.slug}) <> ''`),
]);

// Resale Listing Media
export const resaleListingMedia = pgTable('resale_listing_media', {
  id: text('id').primaryKey(),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id).notNull(),
  mediaType: text('media_type').notNull(),
  category: text('category').notNull(),
  url: text('url').notNull(),
  altText: text('alt_text'),
  caption: text('caption'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Resale Listing Amenities
export const resaleListingAmenities = pgTable('resale_listing_amenities', {
  id: text('id').primaryKey(),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id).notNull(),
  amenityId: uuid('amenity_id').references(() => amenities.id).notNull(),
});

// Rental Listings
export const rentalListings = pgTable('rental_listings', {
  id: text('id').primaryKey(),
  slug: text('slug'),
  projectId: uuid('project_id').references(() => projects.id),
  projectConfigurationId: uuid('project_configuration_id'),
  propertyType: text('property_type').notNull(),
  typology: text('typology').default('APARTMENT').notNull(),
  configuration: text('configuration'),
  bedroomCount: decimal('bedroom_count', { precision: 4, scale: 1 }),
  bathroomCount: integer('bathroom_count'),
  balconyCount: integer('balcony_count'),
  coveredParking: integer('covered_parking'),
  openParking: integer('open_parking'),
  propertyAgeYears: integer('property_age_years'),
  totalFloors: integer('total_floors'),
  isCornerPlot: boolean('is_corner_plot'),
  headline: varchar('headline', { length: 200 }),
  carpetArea: decimal('carpet_area', { precision: 12, scale: 2 }),
  builtUpArea: decimal('built_up_area', { precision: 12, scale: 2 }),
  superBuiltUpArea: decimal('super_built_up_area', { precision: 12, scale: 2 }),
  plotArea: decimal('plot_area', { precision: 12, scale: 2 }),
  monthlyRent: decimal('monthly_rent', { precision: 19, scale: 4 }).notNull(),
  maintenance: decimal('maintenance', { precision: 19, scale: 4 }),
  securityDeposit: decimal('security_deposit', { precision: 19, scale: 4 }),
  furnishing: text('furnishing'),
  facing: text('facing').notNull(),
  floorCategory: text('floor_category'),
  possession: text('possession').notNull(),
  availabilityDate: timestamp('availability_date'),
  leaseDuration: text('lease_duration'),
  noticePeriod: text('notice_period'),
  description: text('description'),
  customLocalityDisplay: text('custom_locality_display'),
  customProjectDisplay: text('custom_project_display'),
  listingPartyType: text('listing_party_type').notNull(),
  listingPartyDisplayName: text('listing_party_display_name'),
  ownerName: text('owner_name'),
  ownerPhone: text('owner_phone'),
  ownerEmail: text('owner_email'),
  brokerName: text('broker_name'),
  brokerPhone: text('broker_phone'),
  brokerEmail: text('broker_email'),
  privatePhone: text('private_phone'),
  privateEmail: text('private_email'),
  internalNotes: text('internal_notes'),
  source: text('source'),
  crmId: text('crm_id'),
  lifecycleStatus: text('lifecycle_status').notNull(),
  verificationStatus: text('verification_status').notNull(),
  verifiedAt: timestamp('verified_at'),
  verifiedBy: text('verified_by'),
  locationId: uuid('location_id').references(() => locations.id),
  latitude: decimal('latitude', { precision: 9, scale: 6 }),
  longitude: decimal('longitude', { precision: 9, scale: 6 }),
  geometry: text('geometry'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  // Migration 0019 enforces PG15+ column-targeted `ON DELETE SET NULL ("project_configuration_id")`
  // so deleting a project configuration preserves both the listing row and its project_id.
  foreignKey({
    columns: [table.projectId, table.projectConfigurationId],
    foreignColumns: [projectConfigurations.projectId, projectConfigurations.id],
    name: 'fk_rental_listings_project_configuration',
  }).onDelete('set null').onUpdate('no action'),
  check(
    'chk_rental_listings_typology',
    sql`${table.typology} IN ('APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER')`
  ),
  check(
    'chk_rental_listings_bedroom_count_half_step',
    sql`${table.bedroomCount} IS NULL OR (${table.bedroomCount} >= 1.0 AND ${table.bedroomCount} <= 99.5 AND MOD((${table.bedroomCount} * 2)::numeric, 1) = 0)`
  ),
  check(
    'chk_rental_listings_bedroom_completeness',
    sql`CASE WHEN ${table.typology} = 'STUDIO' OR ${table.propertyType}::text = 'PLOT' THEN ${table.bedroomCount} IS NULL ELSE ${table.bedroomCount} IS NOT NULL END`
  ),
  check(
    'chk_rental_listings_config_requires_project',
    sql`${table.projectConfigurationId} IS NULL OR ${table.projectId} IS NOT NULL`
  ),
  check(
    'chk_rental_listings_bathroom_count_bounds',
    sql`${table.bathroomCount} IS NULL OR (${table.bathroomCount} >= 1 AND ${table.bathroomCount} <= 30)`
  ),
  check(
    'chk_rental_listings_bathroom_count_plot_null',
    sql`CASE WHEN ${table.propertyType}::text = 'PLOT' THEN ${table.bathroomCount} IS NULL ELSE TRUE END`
  ),
  check(
    'chk_rental_listings_balcony_count_bounds',
    sql`${table.balconyCount} IS NULL OR (${table.balconyCount} >= 0 AND ${table.balconyCount} <= 20)`
  ),
  check(
    'chk_rental_listings_covered_parking_bounds',
    sql`${table.coveredParking} IS NULL OR (${table.coveredParking} >= 0 AND ${table.coveredParking} <= 20)`
  ),
  check(
    'chk_rental_listings_open_parking_bounds',
    sql`${table.openParking} IS NULL OR (${table.openParking} >= 0 AND ${table.openParking} <= 20)`
  ),
  check(
    'chk_rental_listings_property_age_years_bounds',
    sql`${table.propertyAgeYears} IS NULL OR (${table.propertyAgeYears} >= 0 AND ${table.propertyAgeYears} <= 200)`
  ),
  check(
    'chk_rental_listings_total_floors_bounds',
    sql`${table.totalFloors} IS NULL OR (${table.totalFloors} >= 0 AND ${table.totalFloors} <= 200 AND ((${table.propertyType}::text = 'PLOT' AND ${table.totalFloors} = 0) OR (${table.propertyType}::text <> 'PLOT' AND ${table.totalFloors} >= 1)))`
  ),
  check(
    'chk_rental_listings_corner_plot_applicability',
    sql`${table.isCornerPlot} IS NULL OR ((${table.propertyType}::text = 'PLOT' AND ${table.typology} = 'OTHER') OR (${table.propertyType}::text IN ('INDEPENDENT_HOUSE', 'VILLA') AND ${table.typology} IN ('VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER')) OR (${table.propertyType}::text = 'DUPLEX' AND ${table.typology} IN ('VILLA', 'BUNGALOW')))`
  ),
  index('idx_rental_listings_location_id').on(table.locationId),
  index('idx_rental_listings_lifecycle_verif').on(table.lifecycleStatus, table.verificationStatus),
  index('idx_rental_listings_typology').on(table.typology),
  index('idx_rental_listings_project_config')
    .on(table.projectId, table.projectConfigurationId)
    .where(sql`${table.projectConfigurationId} IS NOT NULL`),
  uniqueIndex('uq_rental_listings_slug_not_null')
    .on(sql`LOWER(BTRIM(${table.slug}))`)
    .where(sql`${table.slug} IS NOT NULL AND BTRIM(${table.slug}) <> ''`),
]);

// Rental Listing Media
export const rentalListingMedia = pgTable('rental_listing_media', {
  id: text('id').primaryKey(),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id).notNull(),
  mediaType: text('media_type').notNull(),
  category: text('category').notNull(),
  url: text('url').notNull(),
  altText: text('alt_text'),
  caption: text('caption'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Rental Listing Amenities
export const rentalListingAmenities = pgTable('rental_listing_amenities', {
  id: text('id').primaryKey(),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id).notNull(),
  amenityId: uuid('amenity_id').references(() => amenities.id).notNull(),
});

// Furnishings, Fixtures & Appliances Master Catalogue (Migration 0020 — separate from Amenities)
export const furnishingItems = pgTable('furnishing_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  category: text('category').notNull(),
  defaultUnit: text('default_unit').default('UNIT').notNull(),
  allowedUnits: text('allowed_units').array().default(sql`ARRAY['UNIT']::text[]`).notNull(),
  icon: text('icon').notNull(),
  description: text('description'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  unique('uq_furnishing_items_slug').on(table.slug),
  uniqueIndex('uq_furnishing_items_name_lower').on(sql`LOWER(BTRIM(${table.name}))`),
  index('idx_furnishing_items_category_sort').on(table.category, table.sortOrder, table.name),
  index('idx_furnishing_items_active').on(table.isActive, table.category, table.sortOrder),
  check('chk_furnishing_items_name_non_empty', sql`BTRIM(${table.name}) <> ''`),
  check('chk_furnishing_items_slug_format', sql`${table.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'`),
  check('chk_furnishing_items_icon_format', sql`${table.icon} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'`),
  check('chk_furnishing_items_sort_order_non_negative', sql`${table.sortOrder} >= 0`),
  check(
    'chk_furnishing_items_category',
    sql`${table.category} IN ('FURNITURE', 'APPLIANCES', 'ELECTRICAL_FITTINGS', 'KITCHEN_BATH_FIXTURES', 'INTERIOR_FINISHES')`
  ),
  check(
    'chk_furnishing_items_default_unit',
    sql`${table.defaultUnit} IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT')`
  ),
  check(
    'chk_furnishing_items_allowed_units_bounds',
    sql`array_ndims(${table.allowedUnits}) = 1 AND cardinality(${table.allowedUnits}) >= 1 AND cardinality(${table.allowedUnits}) <= 5`
  ),
  check(
    'chk_furnishing_items_allowed_units_domain',
    sql`${table.allowedUnits} <@ ARRAY['UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT']::text[]`
  ),
  check(
    'chk_furnishing_items_default_in_allowed',
    sql`${table.defaultUnit} = ANY(${table.allowedUnits})`
  ),
]);

// Resale Listing Furnishings Inventory (Migration 0020)
export const resaleListingFurnishings = pgTable('resale_listing_furnishings', {
  id: uuid('id').primaryKey().defaultRandom(),
  resaleListingId: text('resale_listing_id').notNull(),
  furnishingItemId: uuid('furnishing_item_id').notNull(),
  quantity: decimal('quantity', { precision: 10, scale: 2 }).default('1.00').notNull(),
  unit: text('unit').default('UNIT').notNull(),
  brand: text('brand'),
  condition: text('condition'),
  specification: text('specification'),
  internalNotes: text('internal_notes'),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.resaleListingId],
    foreignColumns: [resaleListings.id],
    name: 'fk_resale_listing_furnishings_listing',
  }).onDelete('cascade').onUpdate('no action'),
  foreignKey({
    columns: [table.furnishingItemId],
    foreignColumns: [furnishingItems.id],
    name: 'fk_resale_listing_furnishings_item',
  }).onDelete('restrict').onUpdate('no action'),
  unique('uq_resale_listing_furnishings_listing_item').on(table.resaleListingId, table.furnishingItemId),
  index('idx_resale_listing_furnishings_listing_sort').on(table.resaleListingId, table.sortOrder, table.createdAt),
  index('idx_resale_listing_furnishings_item').on(table.furnishingItemId),
  check(
    'chk_resale_listing_furnishings_unit',
    sql`${table.unit} IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT')`
  ),
  check(
    'chk_resale_listing_furnishings_quantity',
    sql`${table.quantity} > 0 AND ${table.quantity} <= 999999.99 AND CASE WHEN ${table.unit} IN ('UNIT', 'SET', 'PAIR') THEN ${table.quantity} >= 1 AND MOD(${table.quantity}, 1) = 0 ELSE true END`
  ),
  check(
    'chk_resale_listing_furnishings_condition',
    sql`${table.condition} IS NULL OR ${table.condition} IN ('NEW', 'GOOD', 'FAIR', 'NEEDS_ATTENTION')`
  ),
  check('chk_resale_listing_furnishings_sort_order_non_negative', sql`${table.sortOrder} >= 0`),
]);

// Rental Listing Furnishings Inventory (Migration 0020)
export const rentalListingFurnishings = pgTable('rental_listing_furnishings', {
  id: uuid('id').primaryKey().defaultRandom(),
  rentalListingId: text('rental_listing_id').notNull(),
  furnishingItemId: uuid('furnishing_item_id').notNull(),
  quantity: decimal('quantity', { precision: 10, scale: 2 }).default('1.00').notNull(),
  unit: text('unit').default('UNIT').notNull(),
  brand: text('brand'),
  condition: text('condition'),
  specification: text('specification'),
  internalNotes: text('internal_notes'),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.rentalListingId],
    foreignColumns: [rentalListings.id],
    name: 'fk_rental_listing_furnishings_listing',
  }).onDelete('cascade').onUpdate('no action'),
  foreignKey({
    columns: [table.furnishingItemId],
    foreignColumns: [furnishingItems.id],
    name: 'fk_rental_listing_furnishings_item',
  }).onDelete('restrict').onUpdate('no action'),
  unique('uq_rental_listing_furnishings_listing_item').on(table.rentalListingId, table.furnishingItemId),
  index('idx_rental_listing_furnishings_listing_sort').on(table.rentalListingId, table.sortOrder, table.createdAt),
  index('idx_rental_listing_furnishings_item').on(table.furnishingItemId),
  check(
    'chk_rental_listing_furnishings_unit',
    sql`${table.unit} IN ('UNIT', 'SET', 'PAIR', 'SQ_FT', 'RUNNING_FT')`
  ),
  check(
    'chk_rental_listing_furnishings_quantity',
    sql`${table.quantity} > 0 AND ${table.quantity} <= 999999.99 AND CASE WHEN ${table.unit} IN ('UNIT', 'SET', 'PAIR') THEN ${table.quantity} >= 1 AND MOD(${table.quantity}, 1) = 0 ELSE true END`
  ),
  check(
    'chk_rental_listing_furnishings_condition',
    sql`${table.condition} IS NULL OR ${table.condition} IN ('NEW', 'GOOD', 'FAIR', 'NEEDS_ATTENTION')`
  ),
  check('chk_rental_listing_furnishings_sort_order_non_negative', sql`${table.sortOrder} >= 0`),
]);

// Staff & Authorization
export const staffUsers = pgTable('staff_users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull(), // 'SUPER_ADMIN' | 'ADMIN' | 'CONTENT_MANAGER' | 'PROPERTY_MANAGER' | 'SALES'
  passwordHash: text('password_hash'),
  sessionVersion: integer('session_version').default(0).notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_staff_users_email').on(table.email),
  index('idx_staff_users_role').on(table.role),
  index('idx_staff_users_enabled').on(table.enabled),
]);

// Project Configuration New Booking Availability
export const projectConfigurationAvailabilities = pgTable('project_configuration_availabilities', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  configurationId: uuid('configuration_id').notNull().unique(),
  availabilityStatus: configurationAvailabilityStatusEnum('availability_status').default('NOT_AVAILABLE').notNull(),
  availableFrom: timestamp('available_from'),
  lastVerifiedAt: timestamp('last_verified_at').defaultNow().notNull(),
  updatedByStaffId: text('updated_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  source: text('source'),
  internalNotes: text('internal_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  foreignKey({
    name: 'project_configuration_availabilities_project_config_fk',
    columns: [table.projectId, table.configurationId],
    foreignColumns: [projectConfigurations.projectId, projectConfigurations.id],
  }).onDelete('cascade').onUpdate('no action'),
  index('idx_pca_project_id').on(table.projectId),
  index('idx_pca_status').on(table.availabilityStatus),
  index('idx_pca_project_status').on(table.projectId, table.availabilityStatus),
  index('idx_pca_updated_by').on(table.updatedByStaffId),
]);

// Enquiries
export const enquiries = pgTable('enquiries', {
  id: text('id').primaryKey(),
  contextType: text('context_type').notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'set null' }),
  sessionId: text('session_id').references(() => visitorSessions.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id),
  projectSlug: text('project_slug'),
  projectName: text('project_name'),
  configurationId: text('configuration_id'),
  listingId: text('listing_id'),
  listingSlug: text('listing_slug'),
  listingTitle: text('listing_title'),
  configuration: text('configuration'),
  propertyType: text('property_type'),
  priceDisplay: text('price_display'),
  locationName: text('location_name'),
  buyerName: text('buyer_name').notNull(),
  buyerPhone: text('buyer_phone').notNull(),
  buyerEmail: text('buyer_email'),
  preferredContact: text('preferred_contact').notNull(),
  requestSiteVisit: boolean('request_site_visit').default(false).notNull(),
  message: text('message'),
  status: text('status').notNull(),
  priority: text('priority').default('NORMAL').notNull(),
  assignedTo: text('assigned_to'),
  assignedToName: text('assigned_to_name'),
  source: text('source'),
  sourcePage: text('source_page'),
  internalNotes: text('internal_notes'),
  lastContactedAt: timestamp('last_contacted_at'),
  nextFollowUpAt: timestamp('next_follow_up_at'),
  siteVisitId: text('site_visit_id'),
  idempotencyKey: text('idempotency_key'),
  metadata: text('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_enquiries_status').on(table.status),
  index('idx_enquiries_priority').on(table.priority),
  index('idx_enquiries_context_type').on(table.contextType),
  index('idx_enquiries_customer_id').on(table.customerId),
  index('idx_enquiries_visitor_id').on(table.visitorId),
  index('idx_enquiries_session_id').on(table.sessionId),
  index('idx_enquiries_buyer_phone').on(table.buyerPhone),
  index('idx_enquiries_created_at').on(table.createdAt),
  index('idx_enquiries_updated_at').on(table.updatedAt),
  index('idx_enquiries_assigned_to').on(table.assignedTo),
  index('idx_enquiries_project_id').on(table.projectId),
  index('idx_enquiries_listing_id').on(table.listingId),
  index('idx_enquiries_next_follow_up_at').on(table.nextFollowUpAt),
  index('idx_enquiries_assigned_status_created').on(
    table.assignedTo,
    table.status,
    table.createdAt.desc()
  ),
  uniqueIndex('uq_enquiries_idempotency_key').on(table.idempotencyKey).where(sql`${table.idempotencyKey} IS NOT NULL`),
]);

// Audit Logs & Administrative Accountability
export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorStaffId: text('actor_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  resourceLabel: text('resource_label'),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
  requestId: text('request_id'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  before: jsonb('before'),
  after: jsonb('after'),
  metadata: jsonb('metadata'),
  success: boolean('success').default(true).notNull(),
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_audit_logs_timestamp').on(table.timestamp),
  index('idx_audit_logs_actor_staff_id').on(table.actorStaffId),
  index('idx_audit_logs_resource_type').on(table.resourceType),
  index('idx_audit_logs_resource_id').on(table.resourceId),
  index('idx_audit_logs_action').on(table.action),
  index('idx_audit_logs_success').on(table.success),
  index('idx_audit_logs_request_id').on(table.requestId),
  index('idx_audit_logs_after_portfolio_id')
    .on(sql`(${table.after}->>'portfolioId')`)
    .where(sql`(${table.after}->>'portfolioId') IS NOT NULL`),
  index('idx_audit_logs_before_portfolio_id')
    .on(sql`(${table.before}->>'portfolioId')`)
    .where(sql`(${table.before}->>'portfolioId') IS NOT NULL`),
]);

// Unified Media Assets & Derivatives
export const mediaAssets = pgTable('media_assets', {
  id: text('id').primaryKey(),
  entityType: text('entity_type').notNull(), // 'PROJECT' | 'DEVELOPER' | 'RESALE' | 'RENTAL' | 'SUBMISSION' | 'GENERAL'
  entityId: text('entity_id').notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  category: text('category').notNull(),
  mediaType: text('media_type').default('IMAGE').notNull(),
  width: integer('width').default(0).notNull(),
  height: integer('height').default(0).notNull(),
  fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
  storageProvider: text('storage_provider').default('local').notNull(),
  storageKey: text('storage_key').notNull(),
  url: text('url').notNull(), // Canonical public URL
  originalUrl: text('original_url').notNull(),
  thumbnailUrl: text('thumbnail_url'),
  webpUrl: text('webp_url'),
  avifUrl: text('avif_url'),
  watermarkedUrl: text('watermarked_url'),
  watermarkApplied: boolean('watermark_applied').default(false).notNull(),
  altText: text('alt_text'),
  caption: text('caption'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  processingStatus: text('processing_status').default('READY').notNull(),
  variants: jsonb('variants'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_media_assets_entity').on(table.entityType, table.entityId),
  index('idx_media_assets_customer').on(table.customerId),
  index('idx_media_assets_entity_sort').on(table.entityType, table.entityId, table.sortOrder, table.createdAt),
  index('idx_media_assets_category').on(table.category),
  index('idx_media_assets_created').on(table.createdAt),
]);

// Customer Status Enum
export const customerStatusEnum = pgEnum('customer_status', ['ACTIVE', 'DISABLED', 'DELETED']);

// Customers (Authenticated buyer / owner / partner accounts)
export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  email: text('email'),
  phone: text('phone'),
  name: text('name').notNull(),
  accountType: text('account_type'), // 'OWNER' | 'LISTING_PARTNER' | null
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url'),
  status: customerStatusEnum('status').default('ACTIVE').notNull(),
  emailVerifiedAt: timestamp('email_verified_at'),
  phoneVerifiedAt: timestamp('phone_verified_at'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('idx_customers_email_unique_non_null').on(sql`LOWER(${table.email})`).where(sql`${table.email} IS NOT NULL`),
  index('idx_customers_email_lookup').on(sql`LOWER(${table.email})`),
  index('idx_customers_phone').on(table.phone),
  index('idx_customers_status').on(table.status),
  index('idx_customers_account_type').on(table.accountType),
]);

// Saved Items (Generic bounded saved residential resources)
export const savedItems = pgTable('saved_items', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  resourceType: text('resource_type').notNull(), // 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING'
  resourceId: text('resource_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_saved_items_customer').on(table.customerId),
  index('idx_saved_items_resource').on(table.resourceType, table.resourceId),
  index('idx_saved_items_created').on(table.createdAt),
]);

// Recently Viewed (Bounded 20 items per customer)
export const recentlyViewed = pgTable('recently_viewed', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  resourceType: text('resource_type').notNull(), // 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING'
  resourceId: text('resource_id').notNull(),
  firstViewedAt: timestamp('first_viewed_at').defaultNow().notNull(),
  lastViewedAt: timestamp('last_viewed_at').defaultNow().notNull(),
  viewCount: integer('view_count').default(1).notNull(),
}, (table) => [
  index('idx_recently_viewed_customer').on(table.customerId),
  index('idx_recently_viewed_last_viewed').on(table.lastViewedAt),
]);

// Customer Personalization Preferences
export const customerPreferences = pgTable('customer_preferences', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull().unique(),
  preferredMode: text('preferred_mode').default('ALL'),
  preferredLocations: jsonb('preferred_locations'),
  preferredBhk: jsonb('preferred_bhk'),
  preferredPropertyTypes: jsonb('preferred_property_types'),
  budgetMin: integer('budget_min'),
  budgetMax: integer('budget_max'),
  emailAlertsEnabled: boolean('email_alerts_enabled').default(true),
  inAppAlertsEnabled: boolean('in_app_alerts_enabled').default(true),
  newLaunchAlerts: boolean('new_launch_alerts').default(true),
  priceDropAlerts: boolean('price_drop_alerts').default(true),
  projectStatusAlerts: boolean('project_status_alerts').default(true),
  reraAlerts: boolean('rera_alerts').default(true),
  priceChangeAlerts: boolean('price_change_alerts').default(true),
  configurationAlerts: boolean('configuration_alerts').default(true),
  locationAlerts: boolean('location_alerts').default(true),
  resaleAlerts: boolean('resale_alerts').default(true),
  rentalAlerts: boolean('rental_alerts').default(true),
  marketingEmailsEnabled: boolean('marketing_emails_enabled').default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_customer_preferences_customer').on(table.customerId),
]);

// Project Watchlists
export const projectWatchlists = pgTable('project_watchlists', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  lastEvaluatedAt: timestamp('last_evaluated_at'),
  lastAlertedAt: timestamp('last_alerted_at'),
}, (table) => [
  index('idx_project_watchlists_customer').on(table.customerId),
  index('idx_project_watchlists_project').on(table.projectId),
  index('idx_project_watchlists_customer_project_unique').on(table.customerId, table.projectId),
]);

// Location Watchlists
export const locationWatchlists = pgTable('location_watchlists', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'cascade' }).notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  lastEvaluatedAt: timestamp('last_evaluated_at'),
  lastAlertedAt: timestamp('last_alerted_at'),
}, (table) => [
  index('idx_location_watchlists_customer').on(table.customerId),
  index('idx_location_watchlists_location').on(table.locationId),
  index('idx_location_watchlists_customer_location_unique').on(table.customerId, table.locationId),
]);

// Notifications
export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
  savedItemId: text('saved_item_id'),
  watchId: text('watch_id'),
  dedupKey: text('dedup_key'),
  metadata: jsonb('metadata'),
  isRead: boolean('is_read').default(false).notNull(),
  readAt: timestamp('read_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
}, (table) => [
  index('idx_notifications_customer').on(table.customerId),
  index('idx_notifications_customer_created').on(table.customerId, table.createdAt),
  index('idx_notifications_customer_read_created').on(table.customerId, table.isRead, table.createdAt),
  index('idx_notifications_customer_type_created').on(table.customerId, table.type, table.createdAt),
  uniqueIndex('uq_notifications_customer_dedup_key').on(table.customerId, table.dedupKey).where(sql`${table.dedupKey} IS NOT NULL`),
]);

// Alert Delivery Attempts
export const alertDeliveryAttempts = pgTable('alert_delivery_attempts', {
  id: text('id').primaryKey(),
  notificationId: text('notification_id').references(() => notifications.id, { onDelete: 'cascade' }).notNull(),
  channel: text('channel').notNull(),
  status: text('status').notNull(),
  attempts: integer('attempts').default(0).notNull(),
  lastAttemptAt: timestamp('last_attempt_at'),
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_alert_delivery_notification').on(table.notificationId),
  index('idx_alert_delivery_status').on(table.status),
]);

// Location Market Snapshots
export const locationMarketSnapshots = pgTable('location_market_snapshots', {
  id: text('id').primaryKey(),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'cascade' }).notNull(),
  snapshotDate: text('snapshot_date').notNull(), // YYYY-MM-DD
  projectCount: integer('project_count').default(0).notNull(),
  publishedProjectCount: integer('published_project_count').default(0).notNull(),
  newLaunchCount: integer('new_launch_count').default(0).notNull(),
  underConstructionCount: integer('under_construction_count').default(0).notNull(),
  readyToMoveCount: integer('ready_to_move_count').default(0).notNull(),
  completedProjectCount: integer('completed_project_count').default(0).notNull(),
  soldOutProjectCount: integer('sold_out_project_count').default(0).notNull(),
  resaleListingCount: integer('resale_listing_count').default(0).notNull(),
  rentalListingCount: integer('rental_listing_count').default(0).notNull(),
  configurationCounts: jsonb('configuration_counts'),
  priceMetrics: jsonb('price_metrics'),
  reraMetrics: jsonb('rera_metrics'),
  dataFreshness: jsonb('data_freshness'),
  source: text('source').default('GREAT_HOMES_DB').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_snapshots_location').on(table.locationId),
  index('idx_snapshots_date').on(table.snapshotDate),
  index('idx_snapshots_location_date_unique').on(table.locationId, table.snapshotDate),
]);

// Market Events
export const marketEvents = pgTable('market_events', {
  id: text('id').primaryKey(),
  eventType: text('event_type').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'cascade' }).notNull(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  previousValue: text('previous_value'),
  newValue: text('new_value'),
  changeFingerprint: text('change_fingerprint').notNull(),
  metadata: jsonb('metadata'),
  eventDate: timestamp('event_date').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_market_events_location').on(table.locationId),
  index('idx_market_events_type').on(table.eventType),
  index('idx_market_events_resource').on(table.resourceType, table.resourceId),
  index('idx_market_events_date').on(table.eventDate),
  index('idx_market_events_unique_fingerprint').on(table.locationId, table.eventType, table.resourceId, table.changeFingerprint),
]);

// Data Quality Issues
export const dataQualityIssues = pgTable('data_quality_issues', {
  id: text('id').primaryKey(),
  severity: text('severity').notNull(), // 'CRITICAL' | 'WARNING' | 'INFO'
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  field: text('field'),
  code: text('code').notNull(),
  message: text('message').notNull(),
  detectedAt: timestamp('detected_at').defaultNow().notNull(),
}, (table) => [
  index('idx_data_quality_severity').on(table.severity),
  index('idx_data_quality_code').on(table.code),
  index('idx_data_quality_entity').on(table.entityType, table.entityId),
]);

// Editorial Articles (Phase 16)
export const editorialArticles = pgTable('editorial_articles', {
  id: uuid('id').primaryKey().defaultRandom(),
  type: text('type').notNull(), // 'PROJECT_REVIEW' | 'BUYING_GUIDE' | 'LOCATION_GUIDE' | 'DEVELOPER_STORY' | 'MARKET_GUIDE'
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  excerpt: text('excerpt').notNull(),
  body: text('body').notNull(),
  status: text('status').default('DRAFT').notNull(), // 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED'
  authorName: text('author_name').default('Great Homes Editorial Team').notNull(),
  authorRole: text('author_role').default('Editorial Team'),
  publishedAt: timestamp('published_at'),
  featuredImage: text('featured_image'),
  seoTitle: text('seo_title'),
  seoDescription: text('seo_description'),
  canonicalUrl: text('canonical_url'),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  developerId: uuid('developer_id').references(() => developers.id, { onDelete: 'set null' }),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
  readingTimeMinutes: integer('reading_time_minutes').default(5).notNull(),
  contentVersion: integer('content_version').default(1).notNull(),
  factCheckStatus: text('fact_check_status').default('NOT_REVIEWED').notNull(), // 'NOT_REVIEWED' | 'REVIEWED' | 'NEEDS_UPDATE'
  structuredSections: jsonb('structured_sections'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_editorial_articles_type').on(table.type),
  index('idx_editorial_articles_slug').on(table.slug),
  index('idx_editorial_articles_status').on(table.status),
  index('idx_editorial_articles_project').on(table.projectId),
  index('idx_editorial_articles_developer').on(table.developerId),
  index('idx_editorial_articles_location').on(table.locationId),
]);

// Site Visits (Phase 17)
export const siteVisits = pgTable('site_visits', {
  id: text('id').primaryKey(),
  enquiryId: text('enquiry_id').references(() => enquiries.id, { onDelete: 'cascade' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  configurationId: text('configuration_id'),
  listingId: text('listing_id'),
  visitType: text('visit_type').default('IN_PERSON').notNull(),
  preferredDate: text('preferred_date').notNull(),
  preferredTimeWindow: text('preferred_time_window').notNull(),
  status: text('status').default('REQUESTED').notNull(),
  buyerNote: text('buyer_note'),
  staffNote: text('staff_note'),
  assignedTo: text('assigned_to'),
  assignedToName: text('assigned_to_name'),
  rescheduleReason: text('reschedule_reason'),
  cancelReason: text('cancel_reason'),
  confirmedAt: timestamp('confirmed_at'),
  completedAt: timestamp('completed_at'),
  cancelledAt: timestamp('cancelled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_site_visits_enquiry').on(table.enquiryId),
  index('idx_site_visits_customer').on(table.customerId),
  index('idx_site_visits_project').on(table.projectId),
  index('idx_site_visits_listing').on(table.listingId),
  index('idx_site_visits_status').on(table.status),
  index('idx_site_visits_date').on(table.preferredDate),
  index('idx_site_visits_created').on(table.createdAt),
  index('idx_site_visits_assigned_status').on(table.assignedTo, table.status),
  uniqueIndex('uq_site_visits_active_enquiry_slot')
    .on(table.enquiryId, table.preferredDate, table.preferredTimeWindow, table.visitType)
    .where(sql`${table.status} <> 'CANCELLED'`),
]);

// Visitor & Customer 360 Intelligence
export const visitors = pgTable('visitors', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  firstSeenAt: timestamp('first_seen_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  linkedAt: timestamp('linked_at'),
  sessionCount: integer('session_count').default(1).notNull(),
  firstUtmSource: text('first_utm_source'),
  firstUtmMedium: text('first_utm_medium'),
  firstUtmCampaign: text('first_utm_campaign'),
  firstUtmTerm: text('first_utm_term'),
  firstUtmContent: text('first_utm_content'),
  firstReferrerUrl: text('first_referrer_url'),
  firstLandingPath: text('first_landing_path'),
  lastLandingPath: text('last_landing_path'),
  deviceClass: text('device_class').default('UNKNOWN').notNull(),
  browserFamily: text('browser_family'),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_visitors_customer_id').on(table.customerId),
  index('idx_visitors_last_seen_at').on(table.lastSeenAt),
  index('idx_visitors_first_seen_at').on(table.firstSeenAt),
  index('idx_visitors_utm_source').on(table.firstUtmSource),
]);

export const visitorSessions = pgTable('visitor_sessions', {
  id: text('id').primaryKey(),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'cascade' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  utmSource: text('utm_source'),
  utmMedium: text('utm_medium'),
  utmCampaign: text('utm_campaign'),
  utmTerm: text('utm_term'),
  utmContent: text('utm_content'),
  referrerUrl: text('referrer_url'),
  entryPath: text('entry_path'),
  exitPath: text('exit_path'),
  deviceClass: text('device_class').default('UNKNOWN').notNull(),
  browserFamily: text('browser_family'),
  ipHash: text('ip_hash'),
  pageViewCount: integer('page_view_count').default(0).notNull(),
  eventCount: integer('event_count').default(0).notNull(),
  durationSeconds: integer('duration_seconds').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_visitor_sessions_visitor_id').on(table.visitorId),
  index('idx_visitor_sessions_customer_id').on(table.customerId),
  index('idx_visitor_sessions_started_at').on(table.startedAt),
  index('idx_visitor_sessions_last_activity').on(table.lastActivityAt),
]);

export const visitorEvents = pgTable('visitor_events', {
  id: text('id').primaryKey(),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'cascade' }).notNull(),
  sessionId: text('session_id').references(() => visitorSessions.id, { onDelete: 'cascade' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  pagePath: text('page_path'),
  pageTitle: text('page_title'),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  entitySlug: text('entity_slug'),
  areaBasis: text('area_basis'),
  durationSeconds: integer('duration_seconds'),
  clientEventId: text('client_event_id'),
  metadata: jsonb('metadata'),
  occurredAt: timestamp('occurred_at').defaultNow().notNull(),
}, (table) => [
  index('idx_visitor_events_visitor_occurred').on(table.visitorId, table.occurredAt),
  index('idx_visitor_events_customer_occurred').on(table.customerId, table.occurredAt),
  index('idx_visitor_events_session_occurred').on(table.sessionId, table.occurredAt),
  index('idx_visitor_events_type_occurred').on(table.eventType, table.occurredAt),
  index('idx_visitor_events_entity').on(table.entityType, table.entityId),
  index('idx_visitor_events_customer_type_occurred').on(
    table.customerId,
    table.eventType,
    table.occurredAt.desc()
  ),
  index('idx_visitor_events_customer_occurred_id_desc').on(
    table.customerId,
    table.occurredAt.desc(),
    table.id.desc()
  ),
  uniqueIndex('uq_visitor_events_visitor_client_event').on(table.visitorId, table.clientEventId),
]);

// Customer Partner Profiles
export const customerPartnerProfiles = pgTable('customer_partner_profiles', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'restrict' }).notNull().unique(),
  status: text('status').default('PENDING').notNull(), // 'PENDING' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' | 'REVOKED'
  agencyName: text('agency_name'),
  businessAddress: text('business_address'),
  locality: text('locality'),
  city: text('city'),
  agencyContactPhone: text('agency_contact_phone'),
  declarationAccepted: boolean('declaration_accepted').default(false).notNull(),
  declarationText: text('declaration_text'),
  declarationAcceptedAt: timestamp('declaration_accepted_at', { withTimezone: true }),
  approvedByStaffId: text('approved_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  suspensionReason: text('suspension_reason'),
  revocationReason: text('revocation_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_customer_partner_profiles_status').on(table.status),
  index('idx_customer_partner_profiles_customer').on(table.customerId),
]);

// Customer Partner Audit History
export const customerPartnerAuditHistory = pgTable('customer_partner_audit_history', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'restrict' }).notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  actingStaffUserId: text('acting_staff_user_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_customer_partner_audit_customer').on(table.customerId),
  index('idx_customer_partner_audit_created').on(table.createdAt),
]);

// Property Submissions
export const propertySubmissions = pgTable('property_submissions', {
  id: text('id').primaryKey(),
  submitterCustomerId: text('submitter_customer_id').references(() => customers.id, { onDelete: 'restrict' }).notNull(),
  listingType: text('listing_type').notNull(), // 'RESALE' | 'RENTAL'
  listingSource: text('listing_source').notNull(), // 'OWNER' | 'PARTNER'
  submissionStatus: text('submission_status').default('DRAFT').notNull(),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id, { onDelete: 'restrict' }),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id, { onDelete: 'restrict' }),
  assignedReviewerId: text('assigned_reviewer_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  payload: jsonb('payload').notNull(),
  originalPayload: jsonb('original_payload'),
  curatedPayload: jsonb('curated_payload'),
  reviewChecklist: jsonb('review_checklist'),
  contactConfirmed: boolean('contact_confirmed').default(false).notNull(),
  version: integer('version').default(1).notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedByStaffId: text('published_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
  deactivatedByStaffId: text('deactivated_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  overrideReason: text('override_reason'),
  overrideByStaffId: text('override_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  overrideAt: timestamp('override_at', { withTimezone: true }),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('uq_submission_id_customer').on(table.id, table.submitterCustomerId),
  index('idx_property_submissions_customer').on(table.submitterCustomerId),
  index('idx_property_submissions_customer_status_updated').on(
    table.submitterCustomerId,
    table.submissionStatus,
    table.updatedAt
  ),
  index('idx_property_submissions_status').on(table.submissionStatus),
  index('idx_property_submissions_source').on(table.listingSource),
  index('idx_property_submissions_resale').on(table.resaleListingId),
  index('idx_property_submissions_rental').on(table.rentalListingId),
  index('idx_property_submissions_assigned_reviewer').on(table.assignedReviewerId),
  index('idx_property_submissions_submitted_at').on(table.submittedAt),
  index('idx_property_submissions_published_at').on(table.publishedAt),
  uniqueIndex('uq_resale_listing_submission').on(table.resaleListingId).where(sql`resale_listing_id IS NOT NULL`),
  uniqueIndex('uq_rental_listing_submission').on(table.rentalListingId).where(sql`rental_listing_id IS NOT NULL`),
]);

// Property Submission Reviews
export const propertySubmissionReviews = pgTable('property_submission_reviews', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').references(() => propertySubmissions.id, { onDelete: 'restrict' }).notNull(),
  staffUserId: text('staff_user_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  internalNote: text('internal_note'),
  submitterFeedback: text('submitter_feedback'),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_property_submission_reviews_submission').on(table.submissionId),
  index('idx_property_submission_reviews_staff').on(table.staffUserId),
]);

// Partner Attestations
export const partnerAttestations = pgTable('partner_attestations', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').notNull(),
  partnerCustomerId: text('partner_customer_id').notNull(),
  attestationVersion: text('attestation_version').default('v1.0').notNull(),
  declarationText: text('declaration_text').notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  foreignKey({
    name: 'fk_partner_attestation_ownership',
    columns: [table.submissionId, table.partnerCustomerId],
    foreignColumns: [propertySubmissions.id, propertySubmissions.submitterCustomerId],
  }).onDelete('restrict'),
  index('idx_partner_attestations_submission').on(table.submissionId),
  index('idx_partner_attestations_partner').on(table.partnerCustomerId),
]);

// Property Submission Duplicate Flags
export const propertySubmissionDuplicateFlags = pgTable('property_submission_duplicate_flags', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').references(() => propertySubmissions.id, { onDelete: 'restrict' }).notNull(),
  matchedEntityType: text('matched_entity_type').notNull(), // 'SUBMISSION' | 'RESALE_LISTING' | 'RENTAL_LISTING'
  matchedEntityId: text('matched_entity_id').notNull(),
  matchReason: text('match_reason').notNull(),
  confidenceScore: integer('confidence_score').default(0).notNull(),
  signals: jsonb('signals'),
  resolutionStatus: text('resolution_status').default('OPEN').notNull(), // 'OPEN' | 'CONFIRMED_DUPLICATE' | 'DISMISSED'
  resolutionNote: text('resolution_note'),
  resolvedByStaffId: text('resolved_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_sub_dup_flags_submission').on(table.submissionId),
  index('idx_sub_dup_flags_status').on(table.resolutionStatus),
  uniqueIndex('uq_submission_dup_flag_pair').on(table.submissionId, table.matchedEntityType, table.matchedEntityId),
]);

// Property Submission Change Requests (Correction & Removal Requests)
export const propertySubmissionChangeRequests = pgTable('property_submission_change_requests', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').references(() => propertySubmissions.id, { onDelete: 'restrict' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'restrict' }).notNull(),
  requestType: text('request_type').notNull(), // 'CORRECTION' | 'REMOVAL'
  reason: text('reason').notNull(),
  requestedChanges: jsonb('requested_changes'),
  status: text('status').default('PENDING').notNull(), // 'PENDING' | 'APPROVED' | 'APPLIED' | 'REJECTED'
  staffResponse: text('staff_response'),
  resolvedByStaffId: text('resolved_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_sub_change_req_submission').on(table.submissionId),
  index('idx_sub_change_req_customer').on(table.customerId),
  index('idx_sub_change_req_status').on(table.status),
]);

// Distributed Rate Limit Buckets (PP-10B)
export const rateLimitBuckets = pgTable('rate_limit_buckets', {
  id: text('id').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true }).defaultNow().notNull(),
  requestCount: integer('request_count').default(0).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_rate_limit_buckets_expires_at').on(table.expiresAt),
]);

// ============================================================================
// Phase 7 — Location Intelligence & Visitor Geolocation (Strictly Additive)
// ============================================================================

export const visitorLocations = pgTable('visitor_locations', {
  id: text('id').primaryKey(),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'cascade' }).notNull(),
  sessionId: text('session_id').references(() => visitorSessions.id, { onDelete: 'cascade' }),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  sourceType: text('source_type').notNull(), // 'IP_EDGE' | 'IP_FALLBACK' | 'BROWSER_GPS' | 'MANUAL_SELECTION'
  sourceHeader: text('source_header'),
  consentState: text('consent_state').default('NOT_ASKED').notNull(), // 'NOT_ASKED' | 'GRANTED' | 'DENIED' | 'REVOKED' | 'EXPIRED'
  countryCode: text('country_code'),
  countryName: text('country_name'),
  regionCode: text('region_code'),
  regionName: text('region_name'),
  city: text('city'),
  postalCode: text('postal_code'),
  timezone: text('timezone'),
  approxLatitude: decimal('approx_latitude', { precision: 9, scale: 6 }),
  approxLongitude: decimal('approx_longitude', { precision: 9, scale: 6 }),
  preciseLatitude: decimal('precise_latitude', { precision: 9, scale: 6 }),
  preciseLongitude: decimal('precise_longitude', { precision: 9, scale: 6 }),
  accuracyMeters: integer('accuracy_meters'),
  nearestLocationId: uuid('nearest_location_id').references(() => locations.id, { onDelete: 'set null' }),
  nearestLocationName: text('nearest_location_name'),
  nearestDistanceKm: decimal('nearest_distance_km', { precision: 8, scale: 2 }),
  movementDeltaKm: decimal('movement_delta_km', { precision: 8, scale: 2 }),
  isSignificantMove: boolean('is_significant_move').default(false).notNull(),
  ipHash: text('ip_hash'),
  retentionExpiresAt: timestamp('retention_expires_at', { withTimezone: true }),
  preciseExpiresAt: timestamp('precise_expires_at', { withTimezone: true }),
  observedAt: timestamp('observed_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_visitor_locations_visitor_observed').on(table.visitorId, table.observedAt),
  index('idx_visitor_locations_customer_observed').on(table.customerId, table.observedAt),
  index('idx_visitor_locations_session_observed').on(table.sessionId, table.observedAt),
  index('idx_visitor_locations_source_observed').on(table.sourceType, table.observedAt),
  index('idx_visitor_locations_city_region').on(table.countryCode, table.regionName, table.city),
  index('idx_visitor_locations_nearest_location').on(table.nearestLocationId),
  index('idx_visitor_locations_retention_expires').on(table.retentionExpiresAt),
  index('idx_visitor_locations_precise_expires').on(table.preciseExpiresAt),
]);

export const visitorLocationConsents = pgTable('visitor_location_consents', {
  id: text('id').primaryKey(),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'cascade' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  consentStatus: text('consent_status').default('NOT_ASKED').notNull(), // 'NOT_ASKED' | 'GRANTED' | 'DENIED' | 'REVOKED' | 'EXPIRED'
  triggerContext: text('trigger_context'), // 'FIND_NEAR_ME' | 'ACCOUNT_PREFERENCES' | 'DISCOVERY_FILTER'
  policyVersion: text('policy_version').default('v1').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_visitor_loc_consents_visitor').on(table.visitorId, table.updatedAt),
  index('idx_visitor_loc_consents_customer').on(table.customerId, table.updatedAt),
  index('idx_visitor_loc_consents_status').on(table.consentStatus),
  index('idx_visitor_loc_consents_expires').on(table.expiresAt),
]);

export const visitorLocationSessions = pgTable('visitor_location_sessions', {
  sessionId: text('session_id').primaryKey().references(() => visitorSessions.id, { onDelete: 'cascade' }),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'cascade' }).notNull(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  originCountryCode: text('origin_country_code'),
  originCountryName: text('origin_country_name'),
  originRegionName: text('origin_region_name'),
  originCity: text('origin_city'),
  originTimezone: text('origin_timezone'),
  originSourceType: text('origin_source_type'),
  originLatitude: decimal('origin_latitude', { precision: 9, scale: 6 }),
  originLongitude: decimal('origin_longitude', { precision: 9, scale: 6 }),
  gpsShared: boolean('gps_shared').default(false).notNull(),
  latestGpsLatitude: decimal('latest_gps_latitude', { precision: 9, scale: 6 }),
  latestGpsLongitude: decimal('latest_gps_longitude', { precision: 9, scale: 6 }),
  latestGpsAccuracyMeters: integer('latest_gps_accuracy_meters'),
  latestGpsObservedAt: timestamp('latest_gps_observed_at', { withTimezone: true }),
  nearestLocationId: uuid('nearest_location_id').references(() => locations.id, { onDelete: 'set null' }),
  nearestLocationName: text('nearest_location_name'),
  nearestDistanceKm: decimal('nearest_distance_km', { precision: 8, scale: 2 }),
  movementCount: integer('movement_count').default(0).notNull(),
  significantMoveCount: integer('significant_move_count').default(0).notNull(),
  maxMovementKm: decimal('max_movement_km', { precision: 8, scale: 2 }).default('0').notNull(),
  lastObservedAt: timestamp('last_observed_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_visitor_loc_sessions_visitor').on(table.visitorId, table.lastObservedAt),
  index('idx_visitor_loc_sessions_customer').on(table.customerId, table.lastObservedAt),
  index('idx_visitor_loc_sessions_gps_shared').on(table.gpsShared, table.lastObservedAt),
  index('idx_visitor_loc_sessions_nearest_loc').on(table.nearestLocationId),
]);

export const locationRetentionRuns = pgTable('location_retention_runs', {
  id: text('id').primaryKey(),
  triggeredByStaffId: text('triggered_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  dryRun: boolean('dry_run').default(false).notNull(),
  anonymousTelemetryPurged: integer('anonymous_telemetry_purged').default(0).notNull(),
  ipLocationsPurged: integer('ip_locations_purged').default(0).notNull(),
  preciseGpsCleared: integer('precise_gps_cleared').default(0).notNull(),
  consentsPurged: integer('consents_purged').default(0).notNull(),
  executedAt: timestamp('executed_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('idx_location_retention_runs_executed').on(table.executedAt),
]);

// ============================================================================
// Phase 7.3 — Customer Interests & Performance Indexes (Migration 0016)
// ============================================================================

export const customerInterests = pgTable('customer_interests', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  visitorId: text('visitor_id').references(() => visitors.id, { onDelete: 'set null' }),
  sourceEnquiryId: text('source_enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
  interestType: text('interest_type').notNull(), // 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING' | 'CONFIGURATION' | 'LOCATION' | 'OTHER'
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id, { onDelete: 'cascade' }),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id, { onDelete: 'cascade' }),
  configurationId: uuid('configuration_id').references(() => projectConfigurations.id, { onDelete: 'cascade' }),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  preferredBhk: decimal('preferred_bhk', { precision: 4, scale: 1 }),
  areaBasis: text('area_basis'), // 'CARPET' | 'BUILT_UP' | 'SUPER_BUILT_UP'
  budgetMin: integer('budget_min'),
  budgetMax: integer('budget_max'),
  status: text('status').default('ACTIVE').notNull(), // 'ACTIVE' | 'PAUSED' | 'CONVERTED' | 'ARCHIVED'
  priority: integer('priority').default(100).notNull(),
  notes: text('notes'),
  evidenceSummary: jsonb('evidence_summary'),
  lastSignalAt: timestamp('last_signal_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  foreignKey({
    name: 'fk_customer_interests_project_config',
    columns: [table.projectId, table.configurationId],
    foreignColumns: [projectConfigurations.projectId, projectConfigurations.id],
  }).onDelete('cascade').onUpdate('no action'),
  check(
    'chk_customer_interests_interest_type',
    sql`${table.interestType} IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING', 'CONFIGURATION', 'LOCATION', 'OTHER')`
  ),
  check(
    'chk_customer_interests_target_integrity',
    sql`(
      (
        ${table.interestType} = 'PROJECT'
        AND ${table.projectId} IS NOT NULL
        AND ${table.resaleListingId} IS NULL
        AND ${table.rentalListingId} IS NULL
        AND ${table.configurationId} IS NULL
        AND ${table.locationId} IS NULL
      )
      OR (
        ${table.interestType} = 'RESALE_LISTING'
        AND ${table.projectId} IS NULL
        AND ${table.resaleListingId} IS NOT NULL
        AND ${table.rentalListingId} IS NULL
        AND ${table.configurationId} IS NULL
        AND ${table.locationId} IS NULL
      )
      OR (
        ${table.interestType} = 'RENTAL_LISTING'
        AND ${table.projectId} IS NULL
        AND ${table.resaleListingId} IS NULL
        AND ${table.rentalListingId} IS NOT NULL
        AND ${table.configurationId} IS NULL
        AND ${table.locationId} IS NULL
      )
      OR (
        ${table.interestType} = 'CONFIGURATION'
        AND ${table.projectId} IS NOT NULL
        AND ${table.resaleListingId} IS NULL
        AND ${table.rentalListingId} IS NULL
        AND ${table.configurationId} IS NOT NULL
        AND ${table.locationId} IS NULL
      )
      OR (
        ${table.interestType} = 'LOCATION'
        AND ${table.projectId} IS NULL
        AND ${table.resaleListingId} IS NULL
        AND ${table.rentalListingId} IS NULL
        AND ${table.configurationId} IS NULL
        AND ${table.locationId} IS NOT NULL
      )
      OR (
        ${table.interestType} = 'OTHER'
        AND ${table.projectId} IS NULL
        AND ${table.resaleListingId} IS NULL
        AND ${table.rentalListingId} IS NULL
        AND ${table.configurationId} IS NULL
        AND ${table.locationId} IS NULL
      )
    )`
  ),
  check(
    'chk_customer_interests_preferred_bhk',
    sql`${table.preferredBhk} IS NULL OR (${table.preferredBhk} >= 1.0 AND ${table.preferredBhk} <= 99.5 AND MOD((${table.preferredBhk} * 2), 1) = 0)`
  ),
  check(
    'chk_customer_interests_area_basis',
    sql`${table.areaBasis} IS NULL OR ${table.areaBasis} IN ('CARPET', 'BUILT_UP', 'SUPER_BUILT_UP')`
  ),
  check(
    'chk_customer_interests_budget_min_nonneg',
    sql`${table.budgetMin} IS NULL OR ${table.budgetMin} >= 0`
  ),
  check(
    'chk_customer_interests_budget_max_nonneg',
    sql`${table.budgetMax} IS NULL OR ${table.budgetMax} >= 0`
  ),
  check(
    'chk_customer_interests_budget_range',
    sql`${table.budgetMin} IS NULL OR ${table.budgetMax} IS NULL OR ${table.budgetMax} >= ${table.budgetMin}`
  ),
  check(
    'chk_customer_interests_status',
    sql`${table.status} IN ('ACTIVE', 'PAUSED', 'CONVERTED', 'ARCHIVED')`
  ),
  check(
    'chk_customer_interests_priority_nonneg',
    sql`${table.priority} >= 0`
  ),
  index('idx_customer_interests_customer_status_signal').on(
    table.customerId,
    table.status,
    table.lastSignalAt.desc()
  ),
  index('idx_customer_interests_location').on(table.locationId),
  index('idx_customer_interests_project').on(table.projectId),
]);

// Persistent Coordinate-Hashed Project-to-Place Road Route Cache (Migration 0017)
export const projectPlaceRoutes = pgTable('project_place_routes', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  placeId: uuid('place_id').references(() => places.id, { onDelete: 'cascade' }).notNull(),
  profile: varchar('profile', { length: 32 }).default('driving-car').notNull(),
  originCoordHash: varchar('origin_coord_hash', { length: 40 }).notNull(),
  destinationCoordHash: varchar('destination_coord_hash', { length: 40 }).notNull(),
  routeDistanceKm: doublePrecision('route_distance_km'),
  estimatedDurationSeconds: doublePrecision('estimated_duration_seconds'),
  routeGeometryGeojson: jsonb('route_geometry_geojson'),
  routingProvider: varchar('routing_provider', { length: 40 }).default('OPENROUTESERVICE').notNull(),
  routeStatus: varchar('route_status', { length: 40 }).default('ROUTE_AVAILABLE').notNull(),
  attribution: text('attribution'),
  computedAt: timestamp('computed_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).default(sql`(NOW() + INTERVAL '30 days')`).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('idx_project_place_routes_unique_key').on(
    table.projectId,
    table.placeId,
    table.profile,
    table.originCoordHash,
    table.destinationCoordHash
  ),
  index('idx_project_place_routes_project_lookup').on(table.projectId, table.expiresAt),
  index('idx_project_place_routes_place_invalidation').on(table.placeId),
]);

// ============================================================================
// Property Portfolio Engine — Phase 1 (Migration 0022)
// ============================================================================

export const portfolioClients = pgTable('portfolio_clients', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  sourceEnquiryId: text('source_enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  email: text('email'),
  phone: text('phone'),
  whatsappNumber: text('whatsapp_number'),
  city: text('city'),
  requirementSummary: text('requirement_summary'),
  budgetMin: decimal('budget_min', { precision: 19, scale: 4 }),
  budgetMax: decimal('budget_max', { precision: 19, scale: 4 }),
  preferredBedrooms: jsonb('preferred_bedrooms'),
  preferredLocations: jsonb('preferred_locations'),
  preferredPropertyTypes: jsonb('preferred_property_types'),
  transactionIntent: text('transaction_intent').default('BUY').notNull(), // 'BUY' | 'RENT' | 'INVEST' | 'BOTH'
  notes: text('notes'),
  assignedStaffId: text('assigned_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  createdByStaffId: text('created_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('chk_portfolio_clients_name_nonempty', sql`BTRIM(${table.fullName}) <> ''`),
  check('chk_portfolio_clients_intent', sql`${table.transactionIntent} IN ('BUY', 'RENT', 'INVEST', 'BOTH')`),
  check('chk_portfolio_clients_budget_min_nonneg', sql`${table.budgetMin} IS NULL OR ${table.budgetMin} >= 0`),
  check('chk_portfolio_clients_budget_max_nonneg', sql`${table.budgetMax} IS NULL OR ${table.budgetMax} >= 0`),
  check(
    'chk_portfolio_clients_budget_range',
    sql`${table.budgetMin} IS NULL OR ${table.budgetMax} IS NULL OR ${table.budgetMax} >= ${table.budgetMin}`
  ),
  index('idx_portfolio_clients_assigned_staff').on(table.assignedStaffId, table.updatedAt.desc()),
  index('idx_portfolio_clients_created_by_staff').on(table.createdByStaffId),
  index('idx_portfolio_clients_customer_id').on(table.customerId),
  index('idx_portfolio_clients_source_enquiry').on(table.sourceEnquiryId),
  index('idx_portfolio_clients_updated_at').on(table.updatedAt.desc()),
]);

export const propertyPortfolios = pgTable('property_portfolios', {
  id: uuid('id').primaryKey().defaultRandom(),
  portfolioCode: text('portfolio_code').notNull().unique(),
  clientId: uuid('client_id').references(() => portfolioClients.id, { onDelete: 'restrict' }).notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  advisorIntroNote: text('advisor_intro_note'),
  status: text('status').default('DRAFT').notNull(), // 'DRAFT' | 'READY' | 'SHARED' | 'ARCHIVED'
  ownerStaffId: text('owner_staff_id').references(() => staffUsers.id, { onDelete: 'restrict' }).notNull(),
  assignedStaffId: text('assigned_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  advisorNameOverride: text('advisor_name_override'),
  advisorRoleOverride: text('advisor_role_override'),
  advisorPhoneOverride: text('advisor_phone_override'),
  advisorWhatsappOverride: text('advisor_whatsapp_override'),
  advisorEmailOverride: text('advisor_email_override'),
  showComparisonMatrix: boolean('show_comparison_matrix').default(true).notNull(),
  defaultShareExpiryDays: integer('default_share_expiry_days').default(30).notNull(),
  defaultBrochureExpiryDays: integer('default_brochure_expiry_days').default(30).notNull(),
  latestVersionNumber: integer('latest_version_number').default(0).notNull(),
  lastGeneratedAt: timestamp('last_generated_at', { withTimezone: true }),
  lastSharedAt: timestamp('last_shared_at', { withTimezone: true }),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('chk_property_portfolios_title_nonempty', sql`BTRIM(${table.title}) <> ''`),
  check('chk_property_portfolios_status', sql`${table.status} IN ('DRAFT', 'READY', 'SHARED', 'ARCHIVED')`),
  check(
    'chk_property_portfolios_share_expiry_bounds',
    sql`${table.defaultShareExpiryDays} >= 1 AND ${table.defaultShareExpiryDays} <= 365`
  ),
  check(
    'chk_property_portfolios_brochure_expiry_bounds',
    sql`${table.defaultBrochureExpiryDays} >= 1 AND ${table.defaultBrochureExpiryDays} <= 365`
  ),
  check('chk_property_portfolios_latest_version_nonneg', sql`${table.latestVersionNumber} >= 0`),
  index('idx_property_portfolios_client').on(table.clientId),
  index('idx_property_portfolios_owner_status').on(table.ownerStaffId, table.status, table.updatedAt.desc()),
  index('idx_property_portfolios_assigned_status').on(table.assignedStaffId, table.status, table.updatedAt.desc()),
  index('idx_property_portfolios_status_updated').on(table.status, table.updatedAt.desc()),
]);

export const portfolioPropertyItems = pgTable('portfolio_property_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  portfolioId: uuid('portfolio_id').references(() => propertyPortfolios.id, { onDelete: 'cascade' }).notNull(),
  itemType: text('item_type').notNull(), // 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING'
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id, { onDelete: 'restrict' }),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id, { onDelete: 'restrict' }),
  projectConfigurationId: uuid('project_configuration_id'),
  sortOrder: integer('sort_order').default(0).notNull(),
  advisorRecommended: boolean('advisor_recommended').default(false).notNull(),
  recommendationTier: text('recommendation_tier'), // 'BEST_MATCH' | 'ALTERNATIVE' | null
  advisorNotes: text('advisor_notes'),
  curatedMediaIds: jsonb('curated_media_ids'),
  includeBrochureLink: boolean('include_brochure_link').default(false).notNull(),
  priceOverrideAmount: decimal('price_override_amount', { precision: 19, scale: 4 }),
  priceOverrideLabel: text('price_override_label'),
  priceOverrideNote: text('price_override_note'),
  priceOverrideByStaffId: text('price_override_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  priceOverrideAt: timestamp('price_override_at', { withTimezone: true }),
  addedByStaffId: text('added_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // Migration 0022 enforces PG15+ column-targeted `ON DELETE SET NULL ("project_configuration_id")`
  foreignKey({
    columns: [table.projectId, table.projectConfigurationId],
    foreignColumns: [projectConfigurations.projectId, projectConfigurations.id],
    name: 'fk_portfolio_items_project_configuration',
  }).onDelete('set null').onUpdate('no action'),
  check(
    'chk_portfolio_items_item_type',
    sql`${table.itemType} IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING')`
  ),
  check(
    'chk_portfolio_items_target_integrity',
    sql`(
      (${table.itemType} = 'PROJECT' AND ${table.projectId} IS NOT NULL AND ${table.resaleListingId} IS NULL AND ${table.rentalListingId} IS NULL)
      OR (${table.itemType} = 'RESALE_LISTING' AND ${table.projectId} IS NULL AND ${table.resaleListingId} IS NOT NULL AND ${table.rentalListingId} IS NULL)
      OR (${table.itemType} = 'RENTAL_LISTING' AND ${table.projectId} IS NULL AND ${table.resaleListingId} IS NULL AND ${table.rentalListingId} IS NOT NULL)
    )`
  ),
  check(
    'chk_portfolio_items_config_project_only',
    sql`${table.projectConfigurationId} IS NULL OR ${table.itemType} = 'PROJECT'`
  ),
  check(
    'chk_portfolio_items_brochure_project_only',
    sql`${table.itemType} = 'PROJECT' OR ${table.includeBrochureLink} = false`
  ),
  check('chk_portfolio_items_sort_order_nonneg', sql`${table.sortOrder} >= 0`),
  check(
    'chk_portfolio_items_price_override_positive',
    sql`${table.priceOverrideAmount} IS NULL OR ${table.priceOverrideAmount} > 0`
  ),
  check(
    'chk_portfolio_items_recommendation_tier',
    sql`${table.recommendationTier} IS NULL OR ${table.recommendationTier} IN ('BEST_MATCH', 'ALTERNATIVE')`
  ),
  index('idx_portfolio_items_portfolio_sort').on(table.portfolioId, table.sortOrder, table.createdAt),
  uniqueIndex('uq_portfolio_items_portfolio_project')
    .on(table.portfolioId, table.projectId)
    .where(sql`${table.projectId} IS NOT NULL`),
  uniqueIndex('uq_portfolio_items_portfolio_resale')
    .on(table.portfolioId, table.resaleListingId)
    .where(sql`${table.resaleListingId} IS NOT NULL`),
  uniqueIndex('uq_portfolio_items_portfolio_rental')
    .on(table.portfolioId, table.rentalListingId)
    .where(sql`${table.rentalListingId} IS NOT NULL`),
  uniqueIndex('uq_portfolio_items_single_best_match')
    .on(table.portfolioId)
    .where(sql`${table.recommendationTier} = 'BEST_MATCH'`),
]);

export const portfolioVersions = pgTable('portfolio_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  portfolioId: uuid('portfolio_id').references(() => propertyPortfolios.id, { onDelete: 'cascade' }).notNull(),
  versionNumber: integer('version_number').notNull(),
  versionStatus: text('version_status').default('READY').notNull(), // 'GENERATING' | 'READY' | 'FAILED' | 'SUPERSEDED'
  itemCount: integer('item_count').default(0).notNull(),
  portfolioHeaderSnapshot: jsonb('portfolio_header_snapshot').notNull(),
  comparisonMatrixSnapshot: jsonb('comparison_matrix_snapshot'),
  pdfStorageProvider: text('pdf_storage_provider'),
  pdfStorageKey: text('pdf_storage_key'),
  pdfFilename: text('pdf_filename'),
  pdfFileSizeBytes: integer('pdf_file_size_bytes'),
  pdfPageCount: integer('pdf_page_count'),
  pdfChecksumSha256: text('pdf_checksum_sha256'),
  templateVersion: text('template_version'),
  generatorVersion: text('generator_version'),
  failureReason: text('failure_reason'),
  generationStartedAt: timestamp('generation_started_at', { withTimezone: true }),
  generationCompletedAt: timestamp('generation_completed_at', { withTimezone: true }),
  supersededAt: timestamp('superseded_at', { withTimezone: true }),
  shareExpiryDays: integer('share_expiry_days').default(30).notNull(),
  brochureAccessExpiryDays: integer('brochure_access_expiry_days').default(30).notNull(),
  generatedByStaffId: text('generated_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  generatedAt: timestamp('generated_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('uq_portfolio_versions_portfolio_ver').on(table.portfolioId, table.versionNumber),
  check(
    'chk_portfolio_versions_status',
    sql`${table.versionStatus} IN ('GENERATING', 'READY', 'FAILED', 'SUPERSEDED')`
  ),
  check('chk_portfolio_versions_number_positive', sql`${table.versionNumber} >= 1`),
  check('chk_portfolio_versions_item_count_bounds', sql`${table.itemCount} >= 0 AND ${table.itemCount} <= 12`),
  check('chk_portfolio_versions_share_expiry_bounds', sql`${table.shareExpiryDays} >= 1 AND ${table.shareExpiryDays} <= 365`),
  check('chk_portfolio_versions_brochure_expiry_bounds', sql`${table.brochureAccessExpiryDays} >= 1 AND ${table.brochureAccessExpiryDays} <= 365`),
  check('chk_portfolio_versions_pdf_size_nonneg', sql`${table.pdfFileSizeBytes} IS NULL OR ${table.pdfFileSizeBytes} >= 0`),
  check('chk_portfolio_versions_pdf_pages_nonneg', sql`${table.pdfPageCount} IS NULL OR ${table.pdfPageCount} >= 0`),
  check(
    'chk_portfolio_versions_failure_reason_only_failed',
    sql`${table.failureReason} IS NULL OR ${table.versionStatus} = 'FAILED'`
  ),
  check(
    'chk_portfolio_versions_failure_reason_length',
    sql`${table.failureReason} IS NULL OR (BTRIM(${table.failureReason}) <> '' AND CHAR_LENGTH(${table.failureReason}) <= 1000)`
  ),
  check(
    'chk_portfolio_versions_completed_after_started',
    sql`${table.generationStartedAt} IS NULL OR ${table.generationCompletedAt} IS NULL OR ${table.generationCompletedAt} >= ${table.generationStartedAt}`
  ),
  check(
    'chk_portfolio_versions_superseded_at_only_superseded',
    sql`${table.supersededAt} IS NULL OR ${table.versionStatus} = 'SUPERSEDED'`
  ),
  index('idx_portfolio_versions_portfolio_ver_desc').on(table.portfolioId, table.versionNumber.desc()),
  uniqueIndex('uq_portfolio_versions_single_generating')
    .on(table.portfolioId)
    .where(sql`${table.versionStatus} = 'GENERATING'`),
  index('idx_portfolio_versions_portfolio_status_ver').on(
    table.portfolioId,
    table.versionStatus,
    table.versionNumber.desc()
  ),
  index('idx_portfolio_versions_generating_started')
    .on(table.generationStartedAt)
    .where(sql`${table.versionStatus} = 'GENERATING'`),
]);

export const portfolioVersionItemSnapshots = pgTable('portfolio_version_item_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').references(() => portfolioVersions.id, { onDelete: 'cascade' }).notNull(),
  portfolioItemId: uuid('portfolio_item_id').references(() => portfolioPropertyItems.id, { onDelete: 'set null' }),
  itemType: text('item_type').notNull(), // 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING'
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  resaleListingId: text('resale_listing_id').references(() => resaleListings.id, { onDelete: 'set null' }),
  rentalListingId: text('rental_listing_id').references(() => rentalListings.id, { onDelete: 'set null' }),
  projectConfigurationId: uuid('project_configuration_id'),
  sortOrder: integer('sort_order').default(0).notNull(),
  advisorRecommended: boolean('advisor_recommended').default(false).notNull(),
  recommendationTier: text('recommendation_tier'), // 'BEST_MATCH' | 'ALTERNATIVE' | null
  advisorNotes: text('advisor_notes'),
  includeBrochureLink: boolean('include_brochure_link').default(false).notNull(),
  displayedPriceLabel: text('displayed_price_label').notNull(),
  displayedPriceAmount: decimal('displayed_price_amount', { precision: 19, scale: 4 }),
  isPriceOverride: boolean('is_price_override').default(false).notNull(),
  priceOverrideNote: text('price_override_note'),
  canonicalPublicUrl: text('canonical_public_url').notNull(),
  snapshotData: jsonb('snapshot_data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check(
    'chk_portfolio_ver_snapshots_item_type',
    sql`${table.itemType} IN ('PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING')`
  ),
  check('chk_portfolio_ver_snapshots_sort_nonneg', sql`${table.sortOrder} >= 0`),
  check(
    'chk_portfolio_ver_snapshots_brochure_project_only',
    sql`${table.itemType} = 'PROJECT' OR ${table.includeBrochureLink} = false`
  ),
  check(
    'chk_portfolio_ver_snapshots_recommendation_tier',
    sql`${table.recommendationTier} IS NULL OR ${table.recommendationTier} IN ('BEST_MATCH', 'ALTERNATIVE')`
  ),
  index('idx_portfolio_ver_snapshots_version_sort').on(table.versionId, table.sortOrder),
]);

export const portfolioSharingEvents = pgTable('portfolio_sharing_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  portfolioId: uuid('portfolio_id').references(() => propertyPortfolios.id, { onDelete: 'cascade' }).notNull(),
  versionId: uuid('version_id').references(() => portfolioVersions.id, { onDelete: 'cascade' }).notNull(),
  shareChannel: text('share_channel').notNull(), // 'LINK' | 'WHATSAPP_MVP' | 'EMAIL' | 'DIRECT_DOWNLOAD'
  recipientName: text('recipient_name'),
  recipientPhone: text('recipient_phone'),
  shareTokenHash: text('share_token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedByStaffId: text('revoked_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  deliveryStatus: text('delivery_status').default('PREPARED').notNull(), // 'PREPARED' | 'SENT' | 'ACTIVE' | 'EXPIRED' | 'REVOKED'
  accessCount: integer('access_count').default(0).notNull(),
  lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
  sharedByStaffId: text('shared_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check(
    'chk_portfolio_sharing_channel',
    sql`${table.shareChannel} IN ('LINK', 'WHATSAPP_MVP', 'EMAIL', 'DIRECT_DOWNLOAD')`
  ),
  check(
    'chk_portfolio_sharing_delivery_status',
    sql`${table.deliveryStatus} IN ('PREPARED', 'SENT', 'ACTIVE', 'EXPIRED', 'REVOKED')`
  ),
  check('chk_portfolio_sharing_access_count_nonneg', sql`${table.accessCount} >= 0`),
  index('idx_portfolio_sharing_portfolio').on(table.portfolioId, table.createdAt.desc()),
  index('idx_portfolio_sharing_version').on(table.versionId),
  index('idx_portfolio_sharing_expires').on(table.expiresAt),
]);

