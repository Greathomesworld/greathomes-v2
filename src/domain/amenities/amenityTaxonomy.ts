/**
 * Centralised Great Homes V2 Amenity Taxonomy, Icon Metadata & CSV Validation Module
 *
 * Server-safe module (ZERO React / Lucide component imports) shared across:
 * - Admin APIs (CRUD + Bulk CSV Preview/Commit)
 * - Property Submission & Approval flows (canonical slug alias alignment)
 * - Public & Admin UI icon registries
 */

export const CANONICAL_AMENITY_CATEGORIES = [
  'OUTDOOR',
  'INDOOR',
  'CLUBHOUSE',
  'COMMUNITY',
  'FITNESS',
  'WELLNESS',
  'SECURITY',
  'ECO',
  'GENERAL',
] as const;

export type CanonicalAmenityCategory = (typeof CANONICAL_AMENITY_CATEGORIES)[number];

export const CANONICAL_AMENITY_CATEGORY_LABELS: Record<CanonicalAmenityCategory, string> = {
  OUTDOOR: 'Outdoor & Nature',
  INDOOR: 'Indoor & Games',
  CLUBHOUSE: 'Clubhouse & Social',
  COMMUNITY: 'Community',
  FITNESS: 'Fitness & Sports',
  WELLNESS: 'Wellness & Spa',
  SECURITY: 'Security & Safety',
  ECO: 'Eco & Sustainability',
  GENERAL: 'General',
};

const VALID_CATEGORY_SET = new Set<string>(CANONICAL_AMENITY_CATEGORIES);

export function isValidAmenityCategory(category?: string | null): category is CanonicalAmenityCategory {
  if (!category || typeof category !== 'string') return false;
  return VALID_CATEGORY_SET.has(category.trim().toUpperCase());
}

export function normalizeAmenityCategory(
  category?: string | null,
  fallback: CanonicalAmenityCategory = 'GENERAL'
): CanonicalAmenityCategory {
  if (!category || typeof category !== 'string') return fallback;
  const upper = category.trim().toUpperCase();
  if (VALID_CATEGORY_SET.has(upper)) return upper as CanonicalAmenityCategory;
  if (upper === 'LIFESTYLE') return 'COMMUNITY';
  if (upper === 'SPORTS' || upper === 'RECREATION') return 'FITNESS';
  if (upper === 'SAFETY') return 'SECURITY';
  if (
    upper === 'UTILITY' ||
    upper === 'CONVENIENCE' ||
    upper === 'PARKING' ||
    upper === 'ACCESS' ||
    upper === 'ESSENTIAL'
  ) {
    return 'GENERAL';
  }
  return fallback;
}

export function normalizeAmenitySlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/%/g, '-percent-')
    .replace(/&/g, '-and-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * Canonical Submission Slug Aliases (Phase 4)
 *
 * Aligns the 5 near-duplicate slug divergences between the 200-amenity master catalogue
 * and CANONICAL_RESIDENTIAL_AMENITIES so property submissions resolve cleanly without
 * creating duplicate master records.
 */
export const CANONICAL_SUBMISSION_SLUG_ALIASES: Record<string, string> = {
  'childrens-play-area': 'children-play-area',
  'intercom-facility': 'intercom',
  'firefighting-system': 'fire-safety',
  '100-percent-dg-power-backup': 'power-backup',
  'high-speed-elevators': 'lift-elevator',
  '24x7-power-backup': 'power-backup',
  '24x7-security-cctv': 'security-cctv',
  '24-7-gated-security': '24-7-gated-security',
};

export const CANONICAL_EQUIVALENT_SLUG_GROUPS: readonly (readonly string[])[] = [
  ['children-play-area', 'childrens-play-area'],
  ['intercom', 'intercom-facility'],
  ['fire-safety', 'firefighting-system'],
  ['power-backup', '100-percent-dg-power-backup'],
  ['lift-elevator', 'high-speed-elevators'],
] as const;

export function resolveCanonicalAmenitySlug(rawSlugOrName: string): string {
  const trimmed = (rawSlugOrName || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (CANONICAL_SUBMISSION_SLUG_ALIASES[trimmed]) {
    return CANONICAL_SUBMISSION_SLUG_ALIASES[trimmed];
  }
  const normalized = normalizeAmenitySlug(trimmed);
  return CANONICAL_SUBMISSION_SLUG_ALIASES[normalized] || normalized;
}

export function getEquivalentAmenitySlugs(rawSlugOrName: string): string[] {
  const trimmed = (rawSlugOrName || '').trim().toLowerCase();
  const normalized = normalizeAmenitySlug(trimmed);
  const canonical = resolveCanonicalAmenitySlug(trimmed);
  const candidates = new Set<string>();
  if (trimmed) candidates.add(trimmed);
  if (normalized) candidates.add(normalized);
  if (canonical) candidates.add(canonical);

  for (const group of CANONICAL_EQUIVALENT_SLUG_GROUPS) {
    if (group.some((s) => candidates.has(s))) {
      for (const s of group) candidates.add(s);
    }
  }
  return Array.from(candidates);
}

/**
 * Curated Amenity Icon Metadata (78 Verified Lucide v0.475.0 Icons)
 *
 * Server-safe metadata without React component imports.
 * Every `key` is verified against `node_modules/lucide-react/dist/esm/icons/*.js`.
 */
export interface AmenityIconMetadata {
  key: string;
  label: string;
  domain: CanonicalAmenityCategory;
  keywords: readonly string[];
}

export const AMENITY_ICON_METADATA: readonly AmenityIconMetadata[] = [
  // WELLNESS & AQUATICS (8)
  { key: 'waves', label: 'Waves / Pool', domain: 'WELLNESS', keywords: ['pool', 'swimming', 'splash', 'water', 'aqua', 'hydrotherapy', 'fountain', 'pond'] },
  { key: 'bath', label: 'Bath / Jacuzzi', domain: 'WELLNESS', keywords: ['jacuzzi', 'spa', 'tub', 'hydrotherapy'] },
  { key: 'thermometer', label: 'Temperature Control', domain: 'WELLNESS', keywords: ['temperature', 'heated', 'steam', 'sauna', 'thermal'] },
  { key: 'sparkles', label: 'Sparkles / Spa & Luxury', domain: 'WELLNESS', keywords: ['spa', 'wellness', 'massage', 'salon', 'relaxation', 'luxury'] },
  { key: 'heart-pulse', label: 'Health & Physiotherapy', domain: 'WELLNESS', keywords: ['physiotherapy', 'medical', 'health', 'consultation', 'emergency', 'wellness'] },
  { key: 'wind', label: 'Oxygen & Fresh Air', domain: 'WELLNESS', keywords: ['oxygen', 'ventilation', 'breeze', 'open-air', 'relaxation'] },
  { key: 'umbrella', label: 'Poolside Cabana', domain: 'WELLNESS', keywords: ['cabana', 'poolside', 'shade', 'deck', 'beach'] },
  { key: 'flower-2', label: 'Aroma & Meditation', domain: 'WELLNESS', keywords: ['meditation', 'aroma', 'yoga', 'lotus', 'lily', 'zen', 'garden'] },

  // FITNESS & SPORTS (10)
  { key: 'dumbbell', label: 'Dumbbell / Gym', domain: 'FITNESS', keywords: ['gym', 'fitness', 'crossfit', 'workout', 'calisthenics', 'strength'] },
  { key: 'footprints', label: 'Jogging & Walking', domain: 'FITNESS', keywords: ['jogging', 'track', 'walk', 'acupressure', 'pathway', 'trail', 'loop'] },
  { key: 'activity', label: 'Yoga, Aerobics & Pilates', domain: 'FITNESS', keywords: ['yoga', 'pilates', 'aerobics', 'zumba', 'fitness', 'cardio', 'skating'] },
  { key: 'trophy', label: 'Racquet & Court Sports', domain: 'FITNESS', keywords: ['badminton', 'tennis', 'squash', 'pickleball', 'padel', 'court', 'sports'] },
  { key: 'volleyball', label: 'Ball & Team Sports', domain: 'FITNESS', keywords: ['volleyball', 'basketball', 'futsal', 'cricket', 'multipurpose', 'court'] },
  { key: 'target', label: 'Archery & Precision', domain: 'FITNESS', keywords: ['archery', 'dart', 'simulator', 'target'] },
  { key: 'bike', label: 'Cycling & Bicycles', domain: 'FITNESS', keywords: ['cycling', 'bicycle', 'bike', 'track', 'racks'] },
  { key: 'mountain', label: 'Climbing & Adventure', domain: 'FITNESS', keywords: ['climbing', 'rock', 'rope', 'adventure', 'wall'] },
  { key: 'medal', label: 'Combat & Athletics', domain: 'FITNESS', keywords: ['boxing', 'martial', 'kabaddi', 'kho-kho', 'ring', 'athletics'] },
  { key: 'flag', label: 'Golf & Putting Green', domain: 'FITNESS', keywords: ['golf', 'putting', 'driving', 'green'] },

  // INDOOR GAMES & ENTERTAINMENT (7)
  { key: 'gamepad-2', label: 'Indoor & E-Sports Games', domain: 'INDOOR', keywords: ['indoor', 'games', 'gaming', 'esports', 'arcade', 'play'] },
  { key: 'dices', label: 'Board, Chess & Cards', domain: 'INDOOR', keywords: ['carrom', 'chess', 'cards', 'board', 'tabletop'] },
  { key: 'circle-dot', label: 'Billiards, TT & Bowling', domain: 'INDOOR', keywords: ['billiards', 'snooker', 'table-tennis', 'bowling', 'alley'] },
  { key: 'film', label: 'Theatre & Cinema', domain: 'INDOOR', keywords: ['theatre', 'theater', 'cinema', 'movie', 'screening'] },
  { key: 'music', label: 'Karaoke & Music', domain: 'INDOOR', keywords: ['karaoke', 'music', 'jam', 'audio'] },
  { key: 'mic', label: 'Podcast & Amphitheatre', domain: 'CLUBHOUSE', keywords: ['podcast', 'amphitheatre', 'stage', 'media', 'studio'] },
  { key: 'radio', label: 'Community Radio & AV', domain: 'CLUBHOUSE', keywords: ['radio', 'av', 'broadcast', 'audio-visual'] },

  // CLUBHOUSE, HOSPITALITY & CULTURE (10)
  { key: 'building-2', label: 'Clubhouse & Banquet', domain: 'CLUBHOUSE', keywords: ['clubhouse', 'banquet', 'hall', 'podium', 'complex', 'lobby', 'building'] },
  { key: 'coffee', label: 'Coffee & Cafe Lounge', domain: 'CLUBHOUSE', keywords: ['coffee', 'cafe', 'lounge', 'tea', 'barista'] },
  { key: 'utensils', label: 'Dining & Kitchen', domain: 'CLUBHOUSE', keywords: ['dining', 'kitchen', 'catering', 'barbeque', 'bbq', 'food'] },
  { key: 'chef-hat', label: 'Culinary & Baking', domain: 'CLUBHOUSE', keywords: ['culinary', 'baking', 'chef', 'cooking'] },
  { key: 'wine', label: 'Wine & Cigar Lounge', domain: 'CLUBHOUSE', keywords: ['wine', 'cigar', 'bar', 'cellar'] },
  { key: 'book-open', label: 'Library & Reading', domain: 'CLUBHOUSE', keywords: ['library', 'reading', 'study', 'books', 'toy-library'] },
  { key: 'palette', label: 'Art, Craft & Gallery', domain: 'CLUBHOUSE', keywords: ['art', 'craft', 'exhibition', 'gallery', 'sculpture', 'painting'] },
  { key: 'bed-double', label: 'Guest Suites & Quarters', domain: 'CLUBHOUSE', keywords: ['guest', 'suite', 'quarters', 'stay', 'room'] },
  { key: 'armchair', label: 'Lounge & Sit-Out', domain: 'CLUBHOUSE', keywords: ['lounge', 'seating', 'sunken', 'sit-out', 'waiting', 'sky-lounge', 'senior'] },
  { key: 'party-popper', label: 'Festival, Puja & Party', domain: 'CLUBHOUSE', keywords: ['party', 'festival', 'puja', 'cultural', 'celebration', 'terrace'] },

  // KIDS, FAMILY, COMMUNITY & PETS (7)
  { key: 'baby', label: 'Kids, Creche & Nursery', domain: 'COMMUNITY', keywords: ['children', 'kids', 'toddler', 'creche', 'sandpit', 'swings', 'trampoline', 'baby', 'nursing'] },
  { key: 'users', label: 'Adda & Community', domain: 'COMMUNITY', keywords: ['adda', 'community', 'social', 'family', 'gathering', 'senior'] },
  { key: 'heart-handshake', label: 'Daycare & Senior Care', domain: 'COMMUNITY', keywords: ['daycare', 'elderly', 'care', 'nursing', 'support', 'hospitality'] },
  { key: 'paw-print', label: 'Pet Park & Grooming', domain: 'COMMUNITY', keywords: ['pet', 'dog', 'agility', 'grooming', 'animal'] },
  { key: 'accessibility', label: 'Stroller & Accessible Ramps', domain: 'COMMUNITY', keywords: ['stroller', 'ramp', 'wheelchair', 'accessible', 'barrier-free'] },
  { key: 'laptop', label: 'Co-Working Space', domain: 'COMMUNITY', keywords: ['coworking', 'co-working', 'work', 'desk', 'office'] },
  { key: 'briefcase', label: 'Facility Office & Business', domain: 'GENERAL', keywords: ['office', 'management', 'business', 'facility'] },

  // OUTDOOR, LANDSCAPING & NATURE (6)
  { key: 'trees', label: 'Gardens, Canopy & Woodland', domain: 'OUTDOOR', keywords: ['garden', 'trees', 'canopy', 'miyawaki', 'forest', 'bamboo', 'orchard', 'lawn', 'treehouse', 'grove'] },
  { key: 'sprout', label: 'Herbal, Organic & Vertical Green', domain: 'OUTDOOR', keywords: ['herbal', 'organic', 'vertical', 'kitchen-garden', 'sensory', 'plant'] },
  { key: 'leaf', label: 'Zen, Podium & Eco Green', domain: 'OUTDOOR', keywords: ['zen', 'podium', 'terrace-garden', 'green', 'lawn', 'eco', 'hammock'] },
  { key: 'bird', label: 'Butterfly & Bird Watching', domain: 'OUTDOOR', keywords: ['bird', 'butterfly', 'wildlife', 'nature'] },
  { key: 'telescope', label: 'Stargazing & Viewing Deck', domain: 'OUTDOOR', keywords: ['stargazing', 'observatory', 'astronomy', 'rooftop', 'sky', 'viewing', 'waterfront', 'lakefront'] },
  { key: 'tent', label: 'Gazebo, Courtyard & Picnic', domain: 'OUTDOOR', keywords: ['gazebo', 'picnic', 'courtyard', 'pergola', 'pavilion', 'heritage'] },

  // SECURITY, SAFETY & SMART TECH (8)
  { key: 'shield-check', label: 'Gated & Multi-Tier Security', domain: 'SECURITY', keywords: ['security', 'gated', 'multi-tier', 'safe', 'balcony', 'grills', 'protection', 'control-room', 'guard'] },
  { key: 'cctv', label: 'CCTV Surveillance', domain: 'SECURITY', keywords: ['cctv', 'camera', 'surveillance', 'monitoring'] },
  { key: 'phone', label: 'Intercom & Video Door Phone', domain: 'SECURITY', keywords: ['intercom', 'door-phone', 'video-door', 'phone'] },
  { key: 'fingerprint', label: 'Biometric Access', domain: 'SECURITY', keywords: ['biometric', 'fingerprint', 'access-control', 'smart-lock'] },
  { key: 'flame', label: 'Fire, Bonfire, BBQ & Gas', domain: 'SECURITY', keywords: ['fire', 'firefighting', 'bonfire', 'barbeque', 'gas', 'piped-gas', 'leak'] },
  { key: 'siren', label: 'Alarm, Seismic & Refuge', domain: 'SECURITY', keywords: ['panic', 'alarm', 'seismic', 'refuge', 'emergency', 'alert'] },
  { key: 'wifi', label: 'Wi-Fi & Smart Automation', domain: 'SECURITY', keywords: ['wifi', 'wi-fi', 'internet', 'smart-home', 'automation'] },
  { key: 'smartphone', label: 'Visitor App & Digital Board', domain: 'SECURITY', keywords: ['app', 'gate-pass', 'visitor-management', 'digital', 'notice'] },

  // ECO, ENERGY & SUSTAINABILITY (5)
  { key: 'sun', label: 'Solar Energy & Lighting', domain: 'ECO', keywords: ['solar', 'sun', 'panels', 'street-lighting'] },
  { key: 'droplets', label: 'Rainwater & Water Recycling', domain: 'ECO', keywords: ['rainwater', 'water-treatment', 'greywater', 'drainage', 'rain-garden', 'harvesting'] },
  { key: 'recycle', label: 'Waste & STP Recycling', domain: 'ECO', keywords: ['waste', 'e-waste', 'organic-waste', 'sewage', 'stp', 'compost', 'recycling'] },
  { key: 'gauge', label: 'Smart Meters', domain: 'ECO', keywords: ['meter', 'smart-water', 'monitoring', 'utility'] },
  { key: 'lightbulb', label: 'Smart Lighting', domain: 'ECO', keywords: ['lighting', 'smart-lighting', 'led', 'energy'] },

  // PARKING, MOBILITY, MEDICAL & CONVENIENCE (17)
  { key: 'zap', label: 'Power Backup & Lightning', domain: 'GENERAL', keywords: ['power', 'backup', 'dg', 'generator', 'lightning', 'arrester'] },
  { key: 'battery-charging', label: 'EV Charging', domain: 'GENERAL', keywords: ['ev', 'charging', 'electric-vehicle', 'battery'] },
  { key: 'car', label: 'Parking, ANPR & Car Wash', domain: 'GENERAL', keywords: ['car', 'parking', 'wash', 'anpr', 'boom-barrier', 'rfid', 'vehicle'] },
  { key: 'circle-parking', label: 'Visitor Parking', domain: 'GENERAL', keywords: ['visitor-parking', 'parking-lot', 'valet'] },
  { key: 'bus', label: 'Shuttle Bus', domain: 'GENERAL', keywords: ['shuttle', 'bus', 'transport', 'commute'] },
  { key: 'arrow-up-down', label: 'Elevators & Lifts', domain: 'GENERAL', keywords: ['elevator', 'lift', 'stretcher', 'service-lift'] },
  { key: 'compass', label: 'Skywalk & Promenade', domain: 'CLUBHOUSE', keywords: ['skywalk', 'walkway', 'bridge', 'path'] },
  { key: 'stethoscope', label: 'Pharmacy & Clinic', domain: 'GENERAL', keywords: ['pharmacy', 'clinic', 'doctor', 'medical'] },
  { key: 'ambulance', label: 'On-Call Ambulance', domain: 'SECURITY', keywords: ['ambulance', 'emergency-transport', 'medical'] },
  { key: 'store', label: 'Convenience Store & ATM', domain: 'GENERAL', keywords: ['store', 'atm', 'shop', 'retail', 'convenience'] },
  { key: 'shopping-bag', label: 'Grocery Drop-Off', domain: 'GENERAL', keywords: ['grocery', 'drop-off', 'delivery', 'shopping'] },
  { key: 'washing-machine', label: 'Laundry & Dry Cleaning', domain: 'GENERAL', keywords: ['laundry', 'dry-cleaning', 'wash'] },
  { key: 'concierge-bell', label: 'Concierge & Housekeeping', domain: 'GENERAL', keywords: ['concierge', 'housekeeping', 'desk', 'bell', 'service'] },
  { key: 'package', label: 'Parcel Lockers & Mail Room', domain: 'GENERAL', keywords: ['parcel', 'locker', 'mail', 'courier', 'package'] },
  { key: 'snowflake', label: 'Air-Conditioned Lobbies', domain: 'GENERAL', keywords: ['air-conditioned', 'ac', 'cooling', 'lobby', 'hvac'] },
  { key: 'wrench', label: 'Maintenance & Staff Utilities', domain: 'GENERAL', keywords: ['maintenance', 'washroom', 'utility', 'service', 'facility'] },
  { key: 'check-circle-2', label: 'Standard Verified Icon', domain: 'GENERAL', keywords: ['default', 'verified', 'check', 'general'] },
] as const;

export const APPROVED_AMENITY_ICON_KEYS = new Set<string>(
  AMENITY_ICON_METADATA.map((item) => item.key)
);

export const LEGACY_ICON_KEY_ALIASES: Record<string, string> = {
  'check-circle2': 'check-circle-2',
  building: 'building-2',
  shield: 'shield-check',
  dog: 'paw-print',
  binoculars: 'telescope',
  'tree-pine': 'trees',
  'swimming-pool': 'waves',
  pool: 'waves',
  fitness: 'dumbbell',
  gym: 'dumbbell',
  clubhouse: 'building-2',
  club: 'building-2',
  gardens: 'trees',
  garden: 'trees',
  outdoor: 'trees',
  security: 'shield-check',
  power: 'zap',
  internet: 'wifi',
  parking: 'car',
  indoor: 'gamepad-2',
  'play-area': 'baby',
  solar: 'sun',
  eco: 'leaf',
  rainwater: 'droplets',
  fire: 'flame',
  elevator: 'arrow-up-down',
  lift: 'arrow-up-down',
  intercom: 'phone',
  jogging: 'footprints',
  lounge: 'coffee',
  luxury: 'sparkles',
};

const LEGACY_APPROVED_LUCIDE_KEYS = new Set<string>([
  'check-circle2',
  'building',
  'shield',
  'dog',
  'binoculars',
  'tree-pine',
]);

export function normalizeAmenityIconKey(rawIcon?: string | null): string | null {
  if (!rawIcon || typeof rawIcon !== 'string') return null;
  const trimmed = rawIcon.toLowerCase().trim();
  if (!trimmed) return null;
  if (APPROVED_AMENITY_ICON_KEYS.has(trimmed)) return trimmed;
  if (LEGACY_ICON_KEY_ALIASES[trimmed]) return LEGACY_ICON_KEY_ALIASES[trimmed];
  return null;
}

export function isApprovedAmenityIconKey(rawIcon?: string | null): boolean {
  if (!rawIcon || typeof rawIcon !== 'string') return false;
  const trimmed = rawIcon.toLowerCase().trim();
  return APPROVED_AMENITY_ICON_KEYS.has(trimmed) || LEGACY_APPROVED_LUCIDE_KEYS.has(trimmed);
}

/**
 * Duplicate & Semantic Overlap Classification (Phase 3 & Phase 7)
 */
export type BulkImportRowStatus =
  | 'READY_TO_IMPORT'
  | 'EXACT_DUPLICATE'
  | 'SEMANTIC_OVERLAP'
  | 'VALIDATION_ERROR';

export interface ExistingAmenityRef {
  id: string;
  name: string;
  slug: string;
  category: string;
  icon?: string | null;
}

export interface DuplicateDetectionResult {
  status: Exclude<BulkImportRowStatus, 'VALIDATION_ERROR'>;
  matchedRecord?: ExistingAmenityRef;
  reason?: string;
}

const SEMANTIC_STOP_WORDS = new Set([
  'and',
  'the',
  'of',
  'for',
  'with',
  'in',
  'at',
  'to',
  'a',
  'an',
  'zone',
  'room',
  'area',
  'space',
  'center',
  'centre',
  'facility',
  'system',
  'systems',
  'deck',
  'corner',
]);

const KNOWN_SEMANTIC_OVERLAP_PAIRS: readonly {
  csvSlugs: readonly string[];
  existingSlugs: readonly string[];
  reason: string;
}[] = [
  {
    csvSlugs: ['equipped-gym'],
    existingSlugs: ['fitness-center'],
    reason: 'Semantic overlap with existing "State-of-the-Art Fitness Center" (approved to keep separate pending review).',
  },
  {
    csvSlugs: ['grand-clubhouse'],
    existingSlugs: ['clubhouse'],
    reason: 'Semantic overlap with existing "Luxury Clubhouse" (approved to keep separate pending review).',
  },
  {
    csvSlugs: ['landscaped-gardens-general', 'landscaped-gardens-enclave', 'landscaped-gardens-open'],
    existingSlugs: ['landscaped-gardens'],
    reason: 'Related to existing "Landscaped Reflexology Gardens" (kept separate with unique slug per approved decision).',
  },
  {
    csvSlugs: ['daycare-and-nursing-room', 'nursing-and-baby-care-room'],
    existingSlugs: ['daycare-and-nursing-room', 'nursing-and-baby-care-room'],
    reason: 'Semantic overlap between Daycare & Nursing Room and Nursing & Baby Care Room (approved to keep both separate).',
  },
];

function tokenizeForOverlap(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2 && !SEMANTIC_STOP_WORDS.has(t));
  return new Set(cleaned);
}

export function detectAmenityDuplicateOrOverlap(
  candidate: { name: string; slug: string },
  existingRecords: readonly ExistingAmenityRef[]
): DuplicateDetectionResult {
  const candSlug = candidate.slug.toLowerCase().trim();
  const candName = candidate.name.toLowerCase().trim();

  for (const existing of existingRecords) {
    if (existing.slug.toLowerCase() === candSlug) {
      return {
        status: 'EXACT_DUPLICATE',
        matchedRecord: existing,
        reason: `Exact slug match with existing master amenity "${existing.name}" (${existing.slug}).`,
      };
    }
    if (existing.name.toLowerCase().trim() === candName) {
      return {
        status: 'EXACT_DUPLICATE',
        matchedRecord: existing,
        reason: `Exact name match with existing master amenity "${existing.name}" (${existing.slug}).`,
      };
    }
  }

  const equivalentSlugs = new Set(getEquivalentAmenitySlugs(candSlug));
  for (const existing of existingRecords) {
    if (equivalentSlugs.has(existing.slug.toLowerCase())) {
      return {
        status: 'EXACT_DUPLICATE',
        matchedRecord: existing,
        reason: `Canonical alias match with existing master amenity "${existing.name}" (${existing.slug}).`,
      };
    }
  }

  for (const pair of KNOWN_SEMANTIC_OVERLAP_PAIRS) {
    if (pair.csvSlugs.includes(candSlug)) {
      const matched = existingRecords.find((e) => pair.existingSlugs.includes(e.slug.toLowerCase()));
      if (matched) {
        return {
          status: 'SEMANTIC_OVERLAP',
          matchedRecord: matched,
          reason: pair.reason,
        };
      }
    }
  }

  const candTokens = tokenizeForOverlap(candidate.name);
  if (candTokens.size > 0) {
    for (const existing of existingRecords) {
      const exTokens = tokenizeForOverlap(existing.name);
      if (exTokens.size === 0) continue;
      let intersection = 0;
      for (const tok of candTokens) {
        if (exTokens.has(tok)) intersection++;
      }
      const union = new Set([...candTokens, ...exTokens]).size;
      const jaccard = union > 0 ? intersection / union : 0;
      if (intersection >= 2 && jaccard >= 0.5) {
        return {
          status: 'SEMANTIC_OVERLAP',
          matchedRecord: existing,
          reason: `Possible semantic overlap with existing "${existing.name}" (${existing.slug}).`,
        };
      }
    }
  }

  return { status: 'READY_TO_IMPORT' };
}

/**
 * Strict RFC-4180 CSV Parser (supports quoted commas, escaped quotes, CRLF/LF, BOM)
 */
export interface ParsedAmenityCsvRow {
  rowNumber: number;
  sourceNumber?: string;
  name: string;
  sourceGroup?: string;
  category: string;
  slug: string;
  icon: string;
  reviewNotes?: string;
  parseError?: string;
}

export interface CsvParseResult {
  headers: string[];
  rows: ParsedAmenityCsvRow[];
  fatalError?: string;
}

export function parseRfc4180Csv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length === 0) {
        inQuotes = true;
      } else {
        currentField += ch;
      }
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field detected.');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().trim().replace(/\s+/g, ' '));
  for (const cand of candidates) {
    const idx = normalized.indexOf(cand.toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

export const MAX_BULK_IMPORT_ROWS = 1000;
export const MAX_BULK_IMPORT_CSV_BYTES = 2 * 1024 * 1024; // 2 MB

export function parseAmenitiesCsv(rawCsv: string): CsvParseResult {
  if (!rawCsv || typeof rawCsv !== 'string' || !rawCsv.trim()) {
    return { headers: [], rows: [], fatalError: 'CSV content is empty.' };
  }
  if (Buffer.byteLength(rawCsv, 'utf8') > MAX_BULK_IMPORT_CSV_BYTES) {
    return { headers: [], rows: [], fatalError: 'CSV file exceeds maximum allowed size of 2 MB.' };
  }

  let matrix: string[][];
  try {
    matrix = parseRfc4180Csv(rawCsv);
  } catch (err) {
    return {
      headers: [],
      rows: [],
      fatalError: err instanceof Error ? err.message : 'Failed to parse CSV content.',
    };
  }

  if (matrix.length < 2) {
    return {
      headers: matrix[0] || [],
      rows: [],
      fatalError: 'CSV must include a header row and at least one data row.',
    };
  }

  const headers = matrix[0].map((h) => h.trim());
  const dataLines = matrix.slice(1);

  if (dataLines.length > MAX_BULK_IMPORT_ROWS) {
    return {
      headers,
      rows: [],
      fatalError: `CSV contains ${dataLines.length} rows, exceeding maximum limit of ${MAX_BULK_IMPORT_ROWS} rows per batch.`,
    };
  }

  const idxSourceNum = findHeaderIndex(headers, ['source #', 'source_number', '#']);
  const idxName = findHeaderIndex(headers, ['amenity name', 'name']);
  const idxGroup = findHeaderIndex(headers, ['source group', 'source_group', 'group']);
  const idxCategory = findHeaderIndex(headers, ['canonical category', 'category']);
  const idxSlug = findHeaderIndex(headers, ['proposed slug', 'slug', 'canonical slug']);
  const idxIcon = findHeaderIndex(headers, ['proposed icon key', 'icon', 'icon key', 'icon_key']);
  const idxNotes = findHeaderIndex(headers, ['review notes', 'notes']);

  const missingCols: string[] = [];
  if (idxName === -1) missingCols.push('Amenity Name');
  if (idxCategory === -1) missingCols.push('Canonical Category (or Category)');
  if (idxIcon === -1) missingCols.push('Proposed Icon Key (or Icon)');

  if (missingCols.length > 0) {
    return {
      headers,
      rows: [],
      fatalError: `Missing required CSV column(s): ${missingCols.join(', ')}.`,
    };
  }

  const parsedRows: ParsedAmenityCsvRow[] = dataLines.map((cols, i) => {
    const rowNumber = i + 2;
    const malformedColumnCount = cols.length < Math.max(idxName, idxCategory, idxIcon) + 1;
    const rawName = (cols[idxName] ?? '').trim();
    const rawCategory = (cols[idxCategory] ?? '').trim().toUpperCase();
    const rawSlugCell = idxSlug !== -1 ? (cols[idxSlug] ?? '').trim() : '';
    const resolvedSlug = rawSlugCell ? normalizeAmenitySlug(rawSlugCell) : normalizeAmenitySlug(rawName);
    const rawIcon = (cols[idxIcon] ?? '').trim().toLowerCase();

    return {
      rowNumber,
      sourceNumber: idxSourceNum !== -1 ? (cols[idxSourceNum] ?? '').trim() : String(i + 1),
      name: rawName,
      sourceGroup: idxGroup !== -1 ? (cols[idxGroup] ?? '').trim() : undefined,
      category: rawCategory,
      slug: resolvedSlug,
      icon: rawIcon,
      reviewNotes: idxNotes !== -1 ? (cols[idxNotes] ?? '').trim() : undefined,
      parseError: malformedColumnCount
        ? `Row ${rowNumber} has fewer columns (${cols.length}) than expected by header.`
        : undefined,
    };
  });

  return { headers, rows: parsedRows };
}
