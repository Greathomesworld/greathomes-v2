/**
 * Canonical Furnishings, Fixtures & Appliances Taxonomy (Migration 0020)
 *
 * Completely separate from Amenities (building/society/project-level facilities).
 * Mirrors the exact 5 canonical categories, 5 units, 4 conditions, and 36 seeded
 * catalogue items applied in Migration 0020.
 */

export const CANONICAL_FURNISHING_CATEGORIES = [
  'FURNITURE',
  'APPLIANCES',
  'ELECTRICAL_FITTINGS',
  'KITCHEN_BATH_FIXTURES',
  'INTERIOR_FINISHES',
] as const;

export type FurnishingCategory = (typeof CANONICAL_FURNISHING_CATEGORIES)[number];

export const FURNISHING_CATEGORY_LABELS: Record<FurnishingCategory, string> = {
  FURNITURE: 'Furniture',
  APPLIANCES: 'Appliances',
  ELECTRICAL_FITTINGS: 'Electrical & Lighting Fittings',
  KITCHEN_BATH_FIXTURES: 'Kitchen & Bath Fixtures',
  INTERIOR_FINISHES: 'Interior Finishes',
};

export const CANONICAL_FURNISHING_UNITS = [
  'UNIT',
  'SET',
  'PAIR',
  'SQ_FT',
  'RUNNING_FT',
] as const;

export type FurnishingUnit = (typeof CANONICAL_FURNISHING_UNITS)[number];

export const DISCRETE_FURNISHING_UNITS: readonly FurnishingUnit[] = [
  'UNIT',
  'SET',
  'PAIR',
] as const;

export const CONTINUOUS_FURNISHING_UNITS: readonly FurnishingUnit[] = [
  'SQ_FT',
  'RUNNING_FT',
] as const;

export const FURNISHING_UNIT_LABELS: Record<FurnishingUnit, { singular: string; plural: string; short: string }> = {
  UNIT: { singular: 'Unit', plural: 'Units', short: 'unit' },
  SET: { singular: 'Set', plural: 'Sets', short: 'set' },
  PAIR: { singular: 'Pair', plural: 'Pairs', short: 'pair' },
  SQ_FT: { singular: 'Sq. Ft.', plural: 'Sq. Ft.', short: 'sq. ft.' },
  RUNNING_FT: { singular: 'Running Ft.', plural: 'Running Ft.', short: 'r. ft.' },
};

export const CANONICAL_FURNISHING_CONDITIONS = [
  'NEW',
  'GOOD',
  'FAIR',
  'NEEDS_ATTENTION',
] as const;

export type FurnishingCondition = (typeof CANONICAL_FURNISHING_CONDITIONS)[number];

export const FURNISHING_CONDITION_LABELS: Record<FurnishingCondition, string> = {
  NEW: 'New',
  GOOD: 'Good',
  FAIR: 'Fair',
  NEEDS_ATTENTION: 'Needs Attention',
};

export const FURNISHING_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const FURNISHING_ICON_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CATEGORY_SET = new Set<string>(CANONICAL_FURNISHING_CATEGORIES);
const UNIT_SET = new Set<string>(CANONICAL_FURNISHING_UNITS);
const DISCRETE_UNIT_SET = new Set<string>(DISCRETE_FURNISHING_UNITS);
const CONDITION_SET = new Set<string>(CANONICAL_FURNISHING_CONDITIONS);

export function isValidFurnishingCategory(value: unknown): value is FurnishingCategory {
  return typeof value === 'string' && CATEGORY_SET.has(value);
}

export function isValidFurnishingUnit(value: unknown): value is FurnishingUnit {
  return typeof value === 'string' && UNIT_SET.has(value);
}

export function isDiscreteFurnishingUnit(unit: FurnishingUnit): boolean {
  return DISCRETE_UNIT_SET.has(unit);
}

export function isContinuousFurnishingUnit(unit: FurnishingUnit): boolean {
  return !DISCRETE_UNIT_SET.has(unit);
}

export function isValidFurnishingCondition(value: unknown): value is FurnishingCondition {
  return typeof value === 'string' && CONDITION_SET.has(value);
}

export function slugifyFurnishingName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface CanonicalFurnishingSeedItem {
  name: string;
  slug: string;
  category: FurnishingCategory;
  defaultUnit: FurnishingUnit;
  allowedUnits: readonly FurnishingUnit[];
  icon: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

/**
 * Exact 36-item canonical master catalogue matching Migration 0020:
 * - FURNITURE: 11
 * - APPLIANCES: 7
 * - ELECTRICAL_FITTINGS: 7 (Modular Switches separate from Lights & Fixtures)
 * - KITCHEN_BATH_FIXTURES: 6
 * - INTERIOR_FINISHES: 5
 */
export const CANONICAL_FURNISHING_CATALOGUE_SEED: readonly CanonicalFurnishingSeedItem[] = [
  // FURNITURE (11)
  {
    name: 'Wardrobe',
    slug: 'wardrobe',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'RUNNING_FT', 'SQ_FT'],
    icon: 'door-closed',
    description: 'Built-in or freestanding bedroom cupboards and sliding or hinged wardrobes.',
    sortOrder: 10,
    isActive: true,
  },
  {
    name: 'Bed',
    slug: 'bed',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'bed-double',
    description: 'King, queen, or single bed frames with or without storage and mattress.',
    sortOrder: 20,
    isActive: true,
  },
  {
    name: 'Sofa',
    slug: 'sofa',
    category: 'FURNITURE',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'UNIT'],
    icon: 'sofa',
    description: 'Living room sofa set, L-shaped sectional, or lounge seating. Record seater configuration in specification.',
    sortOrder: 30,
    isActive: true,
  },
  {
    name: 'Dining Table',
    slug: 'dining-table',
    category: 'FURNITURE',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'UNIT'],
    icon: 'utensils',
    description: 'Dining table or dining table with chairs set. Record seating capacity (e.g., 6-seater) in specification.',
    sortOrder: 40,
    isActive: true,
  },
  {
    name: 'Chairs',
    slug: 'chairs',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'PAIR'],
    icon: 'armchair',
    description: 'Dining, lounge, accent, ergonomic, or balcony chairs.',
    sortOrder: 50,
    isActive: true,
  },
  {
    name: 'Study Table',
    slug: 'study-table',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'lamp-desk',
    description: 'Work-from-home desk, study workstation, or wall-mounted study unit.',
    sortOrder: 60,
    isActive: true,
  },
  {
    name: 'Shoe Rack',
    slug: 'shoe-rack',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'footprints',
    description: 'Entryway or foyer footwear cabinet or storage rack.',
    sortOrder: 70,
    isActive: true,
  },
  {
    name: 'Dressing Table',
    slug: 'dressing-table',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'square-user',
    description: 'Bedroom vanity dresser unit with mirror and storage drawers.',
    sortOrder: 80,
    isActive: true,
  },
  {
    name: 'TV Unit',
    slug: 'tv-unit',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'RUNNING_FT'],
    icon: 'monitor',
    description: 'Media console, entertainment wall unit, or floating TV cabinet.',
    sortOrder: 90,
    isActive: true,
  },
  {
    name: 'Center / Coffee Table',
    slug: 'center-table',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'table',
    description: 'Living room center table, coffee table, or nesting side table set.',
    sortOrder: 100,
    isActive: true,
  },
  {
    name: 'Crockery / Storage Unit',
    slug: 'crockery-unit',
    category: 'FURNITURE',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'RUNNING_FT'],
    icon: 'archive',
    description: 'Dining-area crockery cabinet, sideboard, or tall storage unit.',
    sortOrder: 110,
    isActive: true,
  },

  // APPLIANCES (7)
  {
    name: 'Air Conditioner',
    slug: 'air-conditioner',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'snowflake',
    description: 'Split, window, or VRV air-conditioning units. Record tonnage and inverter details in specification.',
    sortOrder: 120,
    isActive: true,
  },
  {
    name: 'Refrigerator',
    slug: 'refrigerator',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'refrigerator',
    description: 'Single-door, double-door, or side-by-side refrigerator. Record litre capacity in specification.',
    sortOrder: 130,
    isActive: true,
  },
  {
    name: 'Washing Machine',
    slug: 'washing-machine',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'washing-machine',
    description: 'Front-load, top-load, or washer-dryer appliance. Record kg load capacity in specification.',
    sortOrder: 140,
    isActive: true,
  },
  {
    name: 'Microwave',
    slug: 'microwave',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'microwave',
    description: 'Solo, grill, or convection microwave oven. Record litre capacity in specification.',
    sortOrder: 150,
    isActive: true,
  },
  {
    name: 'Television',
    slug: 'television',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'tv',
    description: 'LED, QLED, OLED, or smart TV installed in living room or bedrooms. Record screen size in specification.',
    sortOrder: 160,
    isActive: true,
  },
  {
    name: 'Water Purifier',
    slug: 'water-purifier',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'droplets',
    description: 'RO, UV, or UF drinking water purifier installed in the kitchen.',
    sortOrder: 170,
    isActive: true,
  },
  {
    name: 'Dishwasher',
    slug: 'dishwasher',
    category: 'APPLIANCES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'sparkles',
    description: 'Built-in or freestanding kitchen dishwasher. Record place-setting capacity in specification.',
    sortOrder: 180,
    isActive: true,
  },

  // ELECTRICAL_FITTINGS (7)
  {
    name: 'Ceiling Fan',
    slug: 'ceiling-fan',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'fan',
    description: 'Standard, BLDC, or decorative ceiling fans installed across rooms.',
    sortOrder: 190,
    isActive: true,
  },
  {
    name: 'Exhaust Fan',
    slug: 'exhaust-fan',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'wind',
    description: 'Kitchen and bathroom ventilation exhaust fans.',
    sortOrder: 200,
    isActive: true,
  },
  {
    name: 'Geyser',
    slug: 'geyser',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'thermometer',
    description: 'Storage or instant electric/gas water heater in bathrooms or kitchen. Record litre capacity in specification.',
    sortOrder: 210,
    isActive: true,
  },
  {
    name: 'Lights & Fixtures',
    slug: 'lights-and-fixtures',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'lightbulb',
    description: 'LED panel lights, tube lights, chandeliers, wall sconces, and cove/pendant luminaires (distinct from electrical switchboards and modular switches).',
    sortOrder: 220,
    isActive: true,
  },
  {
    name: 'Modular Switches',
    slug: 'modular-switches',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'toggle-right',
    description: 'Electrical switchboards, modular switches, power sockets, fan regulators, and dimmer plates across rooms (distinct from lights and fixtures).',
    sortOrder: 230,
    isActive: true,
  },
  {
    name: 'Inverter & Battery Backup',
    slug: 'inverter-backup',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'UNIT'],
    icon: 'battery-charging',
    description: 'In-unit electrical inverter/UPS power backup system (distinct from building-level DG power backup amenity).',
    sortOrder: 240,
    isActive: true,
  },
  {
    name: 'Smart Door Lock / Video Door Phone',
    slug: 'smart-door-lock',
    category: 'ELECTRICAL_FITTINGS',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'lock',
    description: 'Unit-level digital smart lock or in-home video door phone handset.',
    sortOrder: 250,
    isActive: true,
  },

  // KITCHEN_BATH_FIXTURES (6)
  {
    name: 'Modular Kitchen',
    slug: 'modular-kitchen',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'UNIT', 'RUNNING_FT', 'SQ_FT'],
    icon: 'chef-hat',
    description: 'Factory-finished modular kitchen cabinetry, base/wall units, and countertop layout.',
    sortOrder: 260,
    isActive: true,
  },
  {
    name: 'Kitchen Chimney',
    slug: 'kitchen-chimney',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT'],
    icon: 'air-vent',
    description: 'Wall-mounted or island kitchen exhaust chimney hood. Record suction capacity in specification.',
    sortOrder: 270,
    isActive: true,
  },
  {
    name: 'Built-in Hob / Gas Stove',
    slug: 'built-in-hob',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'flame',
    description: 'Built-in gas hob, induction cooktop, or countertop stove unit. Record burner count in specification.',
    sortOrder: 280,
    isActive: true,
  },
  {
    name: 'Bathroom Fittings',
    slug: 'bathroom-fittings',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'UNIT'],
    icon: 'shower-head',
    description: 'Sanitaryware, diverters, mixers, taps, and bath accessories per bathroom.',
    sortOrder: 290,
    isActive: true,
  },
  {
    name: 'Bathroom Vanity & Mirror',
    slug: 'bathroom-vanity',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET'],
    icon: 'frame',
    description: 'Under-counter washbasin vanity storage cabinet and bathroom mirror unit.',
    sortOrder: 300,
    isActive: true,
  },
  {
    name: 'Shower Enclosure / Glass Partition',
    slug: 'shower-enclosure',
    category: 'KITCHEN_BATH_FIXTURES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'SQ_FT'],
    icon: 'grid-2x2',
    description: 'Toughened glass shower cubicle or dry-wet bathroom glass partition.',
    sortOrder: 310,
    isActive: true,
  },

  // INTERIOR_FINISHES (5)
  {
    name: 'False Ceiling',
    slug: 'false-ceiling',
    category: 'INTERIOR_FINISHES',
    defaultUnit: 'SQ_FT',
    allowedUnits: ['SQ_FT', 'SET', 'UNIT'],
    icon: 'layers',
    description: 'Gypsum, POP, or wooden drop ceiling with recessed lighting cutouts.',
    sortOrder: 320,
    isActive: true,
  },
  {
    name: 'Curtains',
    slug: 'curtains',
    category: 'INTERIOR_FINISHES',
    defaultUnit: 'SET',
    allowedUnits: ['SET', 'PAIR', 'UNIT', 'RUNNING_FT'],
    icon: 'panel-left',
    description: 'Drapery, sheer, and blackout curtains with rods or tracks.',
    sortOrder: 330,
    isActive: true,
  },
  {
    name: 'Blinds',
    slug: 'blinds',
    category: 'INTERIOR_FINISHES',
    defaultUnit: 'UNIT',
    allowedUnits: ['UNIT', 'SET', 'SQ_FT'],
    icon: 'blinds',
    description: 'Roller, Venetian, Roman, or zebra window blinds.',
    sortOrder: 340,
    isActive: true,
  },
  {
    name: 'Wall Panels',
    slug: 'wall-panels',
    category: 'INTERIOR_FINISHES',
    defaultUnit: 'SQ_FT',
    allowedUnits: ['SQ_FT', 'SET', 'UNIT', 'RUNNING_FT'],
    icon: 'layout-grid',
    description: 'Fluted wood, WPC, charcoal louver, acoustic, or decorative wall cladding panels.',
    sortOrder: 350,
    isActive: true,
  },
  {
    name: 'Wallpaper & Accent Wall Finish',
    slug: 'wallpaper-accent-finish',
    category: 'INTERIOR_FINISHES',
    defaultUnit: 'SQ_FT',
    allowedUnits: ['SQ_FT', 'UNIT', 'SET'],
    icon: 'wallpaper',
    description: 'Designer wallpaper, stone veneer, or textured accent wall finishes (distinct from structural wall panels).',
    sortOrder: 360,
    isActive: true,
  },
] as const;
