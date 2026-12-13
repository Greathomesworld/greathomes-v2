import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../../db/client.ts';
import {
  propertySubmissions,
  propertySubmissionDuplicateFlags,
  resaleListings,
  rentalListings,
  customers,
} from '../../db/schema.ts';
import { ne, eq, and, notInArray, inArray } from 'drizzle-orm';
import { deserializeBhkFromDb } from '../projects/typology.ts';
import { resaleListingRepository } from '../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../projects/repositories/rentalRepository.ts';

export type DuplicateMatchedEntityType = 'SUBMISSION' | 'RESALE_LISTING' | 'RENTAL_LISTING';
export type DuplicateResolutionStatus = 'OPEN' | 'CONFIRMED_DUPLICATE' | 'DISMISSED';
export type DuplicateConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';
export type DuplicateMatchCategory =
  | 'CROSS_CATEGORY_RESALE_RENTAL'
  | 'CROSS_CHANNEL_OWNER_PARTNER'
  | 'CROSS_CHANNEL_AND_CATEGORY'
  | 'PUBLISHED_LISTING_MATCH'
  | 'DRAFT_MATCH'
  | 'SAME_CHANNEL_POTENTIAL_DUPLICATE';

export interface DuplicateFlagRecord {
  id: string;
  submissionId: string;
  matchedEntityType: DuplicateMatchedEntityType;
  matchedEntityId: string;
  matchReason: string;
  confidenceScore: number;
  signals: Record<string, unknown> | null;
  resolutionStatus: DuplicateResolutionStatus;
  resolutionNote: string | null;
  resolvedByStaffId: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DuplicateProfileSnapshot {
  entityType: DuplicateMatchedEntityType;
  entityId: string;
  listingType: 'RESALE' | 'RENTAL';
  listingSource: 'OWNER' | 'PARTNER';
  status: string;
  submitterCustomerId?: string | null;
  propertyType: string | null;
  projectId: string | null;
  projectName: string | null;
  locationId: string | null;
  locality: string | null;
  addressText: string | null;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  bedrooms: number | null;
  configuration: string | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  primaryArea: number | null;
  price: number | null;
  floorNumber: string | null;
  floorCategory: string | null;
  totalFloors: number | null;
  unitNumber: string | null;
  towerName: string | null;
  ownerPhones: string[];
  partnerPhones: string[];
  contactEmails: string[];
}

export interface DuplicateEvaluationResult {
  confidenceScore: number;
  confidenceLevel: DuplicateConfidenceLevel;
  matchCategory: DuplicateMatchCategory;
  matchReason: string;
  matchedDimensions: string[];
  advisoryNote: string | null;
  signals: Record<string, unknown>;
}

const GENERIC_BUILDING_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'at',
  'in',
  'residency',
  'residence',
  'residences',
  'heights',
  'tower',
  'towers',
  'enclave',
  'apartment',
  'apartments',
  'flat',
  'flats',
  'complex',
  'housing',
  'society',
  'estate',
  'estates',
  'homes',
  'home',
  'garden',
  'gardens',
  'park',
  'plaza',
  'court',
  'view',
  'vista',
  'phase',
  'block',
  'wing',
  'chs',
  'co',
  'op',
]);

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim().length > 0) {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function cleanString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalizes Indian phone numbers across formats:
 * "+91 98300-11223", "098300 11223", "919830011223", "9830011223" -> "9830011223".
 * Returns null if fewer than 7 digits remain.
 */
export function normalizePhoneForDuplicate(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const digits = String(raw).replace(/\D+/g, '');
  if (digits.length < 7) return null;
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 13 && digits.startsWith('091')) {
    return digits.slice(3);
  }
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function collectNormalizedPhones(values: unknown[]): string[] {
  const set = new Set<string>();
  for (const val of values) {
    const norm = normalizePhoneForDuplicate(val);
    if (norm) set.add(norm);
  }
  return Array.from(set);
}

function collectNormalizedEmails(values: unknown[]): string[] {
  const set = new Set<string>();
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim().toLowerCase();
    if (trimmed.includes('@') && trimmed.length >= 5) {
      set.add(trimmed);
    }
  }
  return Array.from(set);
}

export function normalizeTextForDuplicate(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUnitToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .replace(/\b(flat|unit|apt|apartment|no|number|house)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function normalizeTowerToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .replace(/\b(tower|block|wing|building|bldg)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function computeStringSimilarity(rawA: string | null | undefined, rawB: string | null | undefined): number {
  const a = normalizeTextForDuplicate(rawA);
  const b = normalizeTextForDuplicate(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const compactA = a.replace(/\s+/g, '');
  const compactB = b.replace(/\s+/g, '');
  if (compactA === compactB) return 0.98;

  // Token overlap (Jaccard)
  const tokensA = new Set(a.split(' ').filter((t) => t.length > 1));
  const tokensB = new Set(b.split(' ').filter((t) => t.length > 1));
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // Normalized Levenshtein similarity on compacted strings (handles "South City" vs "Southcity" or small typos)
  const maxLen = Math.max(compactA.length, compactB.length);
  const levSim = maxLen > 0 ? 1 - levenshteinDistance(compactA, compactB) / maxLen : 0;

  return Math.max(jaccard, levSim);
}

/**
 * Computes project / building name similarity while guarding against generic-word false positives
 * such as "Greenwood Park" vs "Greenwood Plaza" or "Royal Residency" vs "Silver Residency".
 */
function computeProjectNameMatch(
  rawA: string | null | undefined,
  rawB: string | null | undefined
): { matched: boolean; strong: boolean; similarity: number } {
  const normA = normalizeTextForDuplicate(rawA);
  const normB = normalizeTextForDuplicate(rawB);
  if (!normA || !normB) return { matched: false, strong: false, similarity: 0 };

  const fullSim = computeStringSimilarity(normA, normB);
  if (fullSim >= 0.92) {
    return { matched: true, strong: true, similarity: Number(fullSim.toFixed(2)) };
  }

  const tokensA = normA.split(' ').filter((t) => t.length > 1);
  const tokensB = normB.split(' ').filter((t) => t.length > 1);
  const coreA = tokensA.filter((t) => !GENERIC_BUILDING_STOPWORDS.has(t));
  const coreB = tokensB.filter((t) => !GENERIC_BUILDING_STOPWORDS.has(t));

  // If the full names share a generic prefix like "greenwood" but end with distinct words ("park" vs "plaza"),
  // do NOT treat them as the same building.
  if (coreA.length === 0 || coreB.length === 0) {
    return { matched: false, strong: false, similarity: Number(fullSim.toFixed(2)) };
  }

  const coreJoinedA = coreA.join(' ');
  const coreJoinedB = coreB.join(' ');
  const coreSim = computeStringSimilarity(coreJoinedA, coreJoinedB);

  // Guard: if core tokens are identical ("greenwood" == "greenwood"), check whether the full strings
  // have conflicting non-synonym suffixes ("park" vs "plaza")
  if (coreJoinedA === coreJoinedB && normA !== normB) {
    const suffixA = tokensA.filter((t) => GENERIC_BUILDING_STOPWORDS.has(t)).join(' ');
    const suffixB = tokensB.filter((t) => GENERIC_BUILDING_STOPWORDS.has(t)).join(' ');
    const synonymPairs = new Set([
      'residency|residence',
      'residence|residency',
      'apartment|apartments',
      'apartments|apartment',
      'tower|towers',
      'towers|tower',
      'garden|gardens',
      'gardens|garden',
      'home|homes',
      'homes|home',
    ]);
    if (
      suffixA &&
      suffixB &&
      suffixA !== suffixB &&
      !synonymPairs.has(`${suffixA}|${suffixB}`) &&
      coreA.length === 1
    ) {
      // Single-word core with different real-estate suffixes (e.g., "Greenwood Park" vs "Greenwood Plaza")
      return { matched: false, strong: false, similarity: Number(fullSim.toFixed(2)) };
    }
    return { matched: true, strong: true, similarity: Number(Math.max(fullSim, 0.85).toFixed(2)) };
  }

  if (coreSim >= 0.84 && fullSim >= 0.72) {
    return { matched: true, strong: coreSim >= 0.9, similarity: Number(coreSim.toFixed(2)) };
  }

  return { matched: false, strong: false, similarity: Number(Math.max(fullSim, coreSim).toFixed(2)) };
}

function computeDistanceMeters(
  lat1: number | null,
  lon1: number | null,
  lat2: number | null,
  lon2: number | null
): number | null {
  if (lat1 === null || lon1 === null || lat2 === null || lon2 === null) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function extractPrimaryArea(payload: Record<string, any>): number | null {
  const details = (payload?.details || {}) as Record<string, any>;
  if (payload?.propertyType === 'PLOT') {
    return toFiniteNumber(details.plotArea ?? details.plotAreaSqFt ?? details.carpetArea);
  }
  return toFiniteNumber(
    details.carpetArea ??
      details.carpetAreaSqFt ??
      details.builtUpArea ??
      details.builtUpAreaSqFt ??
      details.superBuiltUpArea ??
      details.superBuiltUpAreaSqFt
  );
}

function extractPrimaryPrice(payload: Record<string, any>, listingType: string): number | null {
  const details = (payload?.details || {}) as Record<string, any>;
  return listingType === 'RENTAL'
    ? toFiniteNumber(details.monthlyRent)
    : toFiniteNumber(details.askingPrice ?? details.expectedPrice);
}

export function buildProfileFromSubmission(params: {
  id: string;
  listingType: string;
  listingSource?: string | null;
  status: string;
  submitterCustomerId?: string | null;
  submitterPhone?: string | null;
  submitterEmail?: string | null;
  payload: Record<string, any>;
}): DuplicateProfileSnapshot {
  const payload = params.payload || {};
  const location = (payload.location || {}) as Record<string, any>;
  const details = (payload.details || {}) as Record<string, any>;
  const contact = (payload.contact || {}) as Record<string, any>;

  const listingType = String(params.listingType || payload.listingType || 'RESALE').toUpperCase() === 'RENTAL'
    ? 'RENTAL'
    : 'RESALE';
  const listingSource =
    String(params.listingSource || payload.listingSource || 'OWNER').toUpperCase() === 'PARTNER'
      ? 'PARTNER'
      : 'OWNER';

  const ownerPhones = collectNormalizedPhones([
    contact.ownerPhone,
    contact.phone,
    contact.alternatePhone,
    contact.privatePhone,
    listingSource === 'OWNER' ? params.submitterPhone : null,
  ]);
  const partnerPhones = collectNormalizedPhones([
    contact.partnerPhone,
    contact.brokerPhone,
    listingSource === 'PARTNER' ? params.submitterPhone : null,
    listingSource === 'PARTNER' ? contact.phone : null,
  ]);
  const contactEmails = collectNormalizedEmails([
    contact.ownerEmail,
    contact.email,
    contact.partnerEmail,
    contact.brokerEmail,
    params.submitterEmail,
  ]);

  const addressParts = [
    cleanString(location.address),
    cleanString(location.streetAddress),
    cleanString(location.landmark),
    cleanString(location.subLocality),
  ].filter(Boolean);

  return {
    entityType: 'SUBMISSION',
    entityId: params.id,
    listingType,
    listingSource,
    status: params.status,
    submitterCustomerId: params.submitterCustomerId ?? null,
    propertyType: cleanString(payload.propertyType)?.toUpperCase() ?? null,
    projectId: cleanString(location.projectId),
    projectName:
      cleanString(location.projectName) ??
      cleanString(location.customProjectDisplay) ??
      cleanString(location.buildingName),
    locationId: cleanString(location.locationId),
    locality: cleanString(location.locality) ?? cleanString(location.customLocalityDisplay),
    addressText: addressParts.length > 0 ? addressParts.join(', ') : null,
    pincode: cleanString(location.pincode),
    lat: toFiniteNumber(location.latitude),
    lng: toFiniteNumber(location.longitude),
    bedrooms: toFiniteNumber(details.bedroomCount ?? details.bedrooms),
    configuration: cleanString(details.configuration),
    carpetArea: toFiniteNumber(details.carpetArea ?? details.carpetAreaSqFt),
    builtUpArea: toFiniteNumber(details.builtUpArea ?? details.builtUpAreaSqFt),
    superBuiltUpArea: toFiniteNumber(details.superBuiltUpArea ?? details.superBuiltUpAreaSqFt),
    plotArea: toFiniteNumber(details.plotArea ?? details.plotAreaSqFt),
    primaryArea: extractPrimaryArea(payload),
    price: extractPrimaryPrice(payload, listingType),
    floorNumber:
      details.floorNumber !== null && details.floorNumber !== undefined && String(details.floorNumber).trim() !== ''
        ? String(details.floorNumber).trim()
        : null,
    floorCategory: cleanString(details.floorCategory)?.toUpperCase() ?? null,
    totalFloors: toFiniteNumber(details.totalFloors),
    unitNumber:
      cleanString(details.unitNumber) ??
      cleanString(details.flatNumber) ??
      cleanString(location.unitNumber) ??
      cleanString(location.flatNumber),
    towerName:
      cleanString(details.towerName) ??
      cleanString(details.blockName) ??
      cleanString(location.towerName) ??
      cleanString(location.blockName),
    ownerPhones,
    partnerPhones,
    contactEmails,
  };
}

export function buildProfileFromPublishedListing(params: {
  entityType: 'RESALE_LISTING' | 'RENTAL_LISTING';
  row: Record<string, any>;
}): DuplicateProfileSnapshot {
  const r = params.row;
  const listingType = params.entityType === 'RENTAL_LISTING' ? 'RENTAL' : 'RESALE';
  const listingSource =
    String(r.listingPartyType || '').toUpperCase() === 'LISTING_PARTNER' ? 'PARTNER' : 'OWNER';

  const ownerPhones = collectNormalizedPhones([r.ownerPhone, r.privatePhone]);
  const partnerPhones = collectNormalizedPhones([r.brokerPhone]);
  const contactEmails = collectNormalizedEmails([r.ownerEmail, r.brokerEmail, r.privateEmail]);

  const carpetArea = toFiniteNumber(r.carpetArea);
  const builtUpArea = toFiniteNumber(r.builtUpArea);
  const superBuiltUpArea = toFiniteNumber(r.superBuiltUpArea);
  const plotArea = toFiniteNumber(r.plotArea);
  const propType = cleanString(r.propertyType)?.toUpperCase() ?? null;

  return {
    entityType: params.entityType,
    entityId: r.id,
    listingType,
    listingSource,
    status: String(r.lifecycleStatus || 'PUBLISHED'),
    submitterCustomerId: null,
    propertyType: propType,
    projectId: cleanString(r.projectId),
    projectName: cleanString(r.customProjectDisplay) ?? cleanString(r.projectName),
    locationId: cleanString(r.locationId),
    locality: cleanString(r.customLocalityDisplay) ?? cleanString(r.locationName),
    addressText: null,
    pincode: null,
    lat: toFiniteNumber(r.latitude),
    lng: toFiniteNumber(r.longitude),
    bedrooms: deserializeBhkFromDb(r.bedroomCount),
    configuration: cleanString(r.configuration),
    carpetArea,
    builtUpArea,
    superBuiltUpArea,
    plotArea,
    primaryArea: propType === 'PLOT' ? plotArea : carpetArea ?? builtUpArea ?? superBuiltUpArea,
    price: listingType === 'RENTAL' ? toFiniteNumber(r.monthlyRent) : toFiniteNumber(r.askingPrice),
    floorNumber: null,
    floorCategory: cleanString(r.floorCategory)?.toUpperCase() ?? null,
    totalFloors: toFiniteNumber(r.totalFloors),
    unitNumber: null,
    towerName: null,
    ownerPhones,
    partnerPhones,
    contactEmails,
  };
}

function hasOverlap(a: string[], b: string[]): string[] {
  if (a.length === 0 || b.length === 0) return [];
  const setB = new Set(b);
  return a.filter((x) => setB.has(x));
}

function pickComparableAreaPair(
  a: DuplicateProfileSnapshot,
  b: DuplicateProfileSnapshot
): { areaA: number; areaB: number; metric: string } | null {
  if (a.propertyType === 'PLOT' || b.propertyType === 'PLOT') {
    if (a.plotArea && b.plotArea) return { areaA: a.plotArea, areaB: b.plotArea, metric: 'Plot Area' };
  }
  if (a.carpetArea && b.carpetArea) {
    return { areaA: a.carpetArea, areaB: b.carpetArea, metric: 'Carpet Area' };
  }
  if (a.builtUpArea && b.builtUpArea) {
    return { areaA: a.builtUpArea, areaB: b.builtUpArea, metric: 'Built-up Area' };
  }
  if (a.superBuiltUpArea && b.superBuiltUpArea) {
    return { areaA: a.superBuiltUpArea, areaB: b.superBuiltUpArea, metric: 'Super Built-up Area' };
  }
  if (a.primaryArea && b.primaryArea) {
    return { areaA: a.primaryArea, areaB: b.primaryArea, metric: 'Property Area' };
  }
  return null;
}

/**
 * Pure multi-dimensional duplicate evaluation engine.
 * - Evaluates Resale <-> Rental, Owner <-> Listing Partner, Draft <-> Submitted <-> Published.
 * - Never triggers solely on a shared phone number or partner contact.
 * - Requires a geographic/project anchor and structural compatibility.
 * - Advisory only: produces structured signals, confidence tier, match category, and human-readable reasons.
 */
export function evaluateDuplicateCandidate(
  target: DuplicateProfileSnapshot,
  candidate: DuplicateProfileSnapshot
): DuplicateEvaluationResult | null {
  // 1. Property type compatibility guard
  if (target.propertyType && candidate.propertyType && target.propertyType !== candidate.propertyType) {
    return null;
  }

  // 2. Configuration / BHK compatibility guard (non-plot properties)
  let bedroomMatch = false;
  if (target.propertyType !== 'PLOT' && candidate.propertyType !== 'PLOT') {
    if (target.bedrooms !== null && candidate.bedrooms !== null) {
      if (target.bedrooms !== candidate.bedrooms) {
        return null;
      }
      bedroomMatch = true;
    } else if (
      target.configuration &&
      candidate.configuration &&
      normalizeTextForDuplicate(target.configuration) !==
        normalizeTextForDuplicate(candidate.configuration)
    ) {
      return null;
    }
  }

  // 3. Evaluate spatial / project / locality anchors
  const projectIdMatch = Boolean(
    target.projectId && candidate.projectId && target.projectId === candidate.projectId
  );
  const projectNameEval = projectIdMatch
    ? { matched: true, strong: true, similarity: 1 }
    : computeProjectNameMatch(target.projectName, candidate.projectName);

  const locationIdMatch = Boolean(
    target.locationId && candidate.locationId && target.locationId === candidate.locationId
  );
  const locationIdConflict = Boolean(
    target.locationId && candidate.locationId && target.locationId !== candidate.locationId
  );

  const localitySim = computeStringSimilarity(target.locality, candidate.locality);
  const localityMatch = localitySim >= 0.85;
  const localityConflict = Boolean(
    target.locality &&
      candidate.locality &&
      localitySim < 0.45 &&
      !locationIdMatch &&
      !projectIdMatch
  );

  const addressSim = computeStringSimilarity(target.addressText, candidate.addressText);
  const addressMatch = addressSim >= 0.72;

  const distanceMeters = computeDistanceMeters(
    target.lat,
    target.lng,
    candidate.lat,
    candidate.lng
  );
  const proximityMatch = distanceMeters !== null && distanceMeters <= 200;
  const farApartConflict = distanceMeters !== null && distanceMeters > 1500;

  // Hard geographic guard: different locations with similar details MUST NOT match
  if ((locationIdConflict || localityConflict || farApartConflict) && !projectIdMatch && !proximityMatch) {
    return null;
  }

  // Hard anchor guard: must have at least ONE location/project/proximity anchor
  // (Ensures shared phone numbers alone across unrelated/unknown locations never create a match)
  const hasSpatialOrProjectAnchor =
    projectIdMatch || projectNameEval.matched || locationIdMatch || localityMatch || addressMatch || proximityMatch;

  if (!hasSpatialOrProjectAnchor) {
    return null;
  }

  // 4. Unit / flat / tower conflict guard
  const targetUnit = normalizeUnitToken(target.unitNumber);
  const candUnit = normalizeUnitToken(candidate.unitNumber);
  const unitMatch = Boolean(targetUnit && candUnit && targetUnit === candUnit);
  const unitConflict = Boolean(targetUnit && candUnit && targetUnit !== candUnit);

  const targetTower = normalizeTowerToken(target.towerName);
  const candTower = normalizeTowerToken(candidate.towerName);
  const towerMatch = Boolean(targetTower && candTower && targetTower === candTower);
  const towerConflict = Boolean(targetTower && candTower && targetTower !== candTower);

  if (unitConflict && (!towerConflict || towerMatch)) {
    // Explicitly different flat/unit numbers in the same building/tower -> different properties
    return null;
  }

  // 5. Area comparison & hard divergence guard
  const areaPair = pickComparableAreaPair(target, candidate);
  let areaDiffPct: number | null = null;
  if (areaPair && areaPair.areaA > 0 && areaPair.areaB > 0) {
    areaDiffPct = Math.round(
      (Math.abs(areaPair.areaA - areaPair.areaB) / Math.max(areaPair.areaA, areaPair.areaB)) * 100
    );
    if (areaDiffPct > 30 && !unitMatch) {
      return null;
    }
  }

  // 6. Weighted multi-signal scoring
  let score = 0;
  const matchedDimensions: string[] = [];

  if (projectIdMatch) {
    score += 30;
    matchedDimensions.push('Same Verified Project');
  } else if (projectNameEval.matched) {
    score += projectNameEval.strong ? 26 : 18;
    matchedDimensions.push(
      projectNameEval.similarity >= 0.98
        ? 'Matching Project / Building Name'
        : `Similar Project / Building Name (${Math.round(projectNameEval.similarity * 100)}%)`
    );
  }

  if (locationIdMatch) {
    score += 18;
    matchedDimensions.push('Same Canonical Location ID');
  } else if (localityMatch) {
    score += 12;
    matchedDimensions.push('Matching Locality');
  }

  if (addressMatch) {
    score += 14;
    matchedDimensions.push('Matching Street Address / Landmark');
  }

  if (proximityMatch && distanceMeters !== null) {
    score += distanceMeters <= 75 ? 28 : 22;
    matchedDimensions.push(`GPS Proximity (${distanceMeters}m)`);
  }

  if (bedroomMatch && target.bedrooms !== null) {
    score += 15;
    matchedDimensions.push(`${target.bedrooms} BHK Configuration`);
  } else if (target.propertyType === 'PLOT' && candidate.propertyType === 'PLOT') {
    score += 10;
    matchedDimensions.push('Residential Plot');
  } else if (
    target.configuration &&
    candidate.configuration &&
    normalizeTextForDuplicate(target.configuration) ===
      normalizeTextForDuplicate(candidate.configuration)
  ) {
    score += 12;
    matchedDimensions.push(`Matching Configuration (${target.configuration})`);
  }

  if (areaDiffPct !== null && areaPair) {
    if (areaDiffPct <= 3) {
      score += 22;
      matchedDimensions.push(`${areaPair.metric} within 3%`);
    } else if (areaDiffPct <= 8) {
      score += 16;
      matchedDimensions.push(`${areaPair.metric} within 8%`);
    } else if (areaDiffPct <= 15) {
      score += 8;
      matchedDimensions.push(`${areaPair.metric} within 15%`);
    } else if (areaDiffPct > 20) {
      score -= 18;
    }
  }

  // Floor / unit / tower signals
  let floorMatch = false;
  if (unitMatch) {
    score += 24;
    matchedDimensions.push(`Same Unit / Flat (${target.unitNumber})`);
  }
  if (towerMatch) {
    score += 10;
    matchedDimensions.push(`Same Tower / Block (${target.towerName})`);
  } else if (towerConflict) {
    score -= 10;
  }

  if (
    target.floorNumber &&
    candidate.floorNumber &&
    normalizeTextForDuplicate(target.floorNumber) ===
      normalizeTextForDuplicate(candidate.floorNumber)
  ) {
    floorMatch = true;
    score += 10;
    matchedDimensions.push(`Same Floor (${target.floorNumber})`);
  } else if (
    target.floorCategory &&
    candidate.floorCategory &&
    target.floorCategory === candidate.floorCategory
  ) {
    floorMatch = true;
    score += 5;
    matchedDimensions.push('Same Floor Band');
  }

  // Contact signals (bounded so phone alone NEVER establishes a duplicate)
  const targetAllPhones = Array.from(new Set([...target.ownerPhones, ...target.partnerPhones]));
  const candAllPhones = Array.from(new Set([...candidate.ownerPhones, ...candidate.partnerPhones]));
  const matchedOwnerPhones = hasOverlap(target.ownerPhones, candidate.ownerPhones);
  const matchedPartnerPhones = hasOverlap(target.partnerPhones, candidate.partnerPhones);
  const matchedAnyPhones = hasOverlap(targetAllPhones, candAllPhones);
  const matchedEmails = hasOverlap(target.contactEmails, candidate.contactEmails);

  const sameSubmitter = Boolean(
    target.submitterCustomerId &&
      candidate.submitterCustomerId &&
      target.submitterCustomerId === candidate.submitterCustomerId
  );

  let phoneMatched = false;
  if (matchedOwnerPhones.length > 0) {
    phoneMatched = true;
    score += 14;
    matchedDimensions.push('Matching Owner / Contact Phone');
  } else if (matchedAnyPhones.length > 0) {
    phoneMatched = true;
    score += 10;
    matchedDimensions.push(
      matchedPartnerPhones.length > 0
        ? 'Matching Partner Contact Phone'
        : 'Shared Contact Phone Across Channels'
    );
  } else if (matchedEmails.length > 0) {
    score += 6;
    matchedDimensions.push('Matching Contact Email');
  }

  // Price comparison ONLY within the same category (Resale vs Resale or Rental vs Rental)
  const isCrossCategory = target.listingType !== candidate.listingType;
  let priceDiffPct: number | null = null;
  if (!isCrossCategory && target.price && candidate.price && target.price > 0 && candidate.price > 0) {
    priceDiffPct = Math.round(
      (Math.abs(target.price - candidate.price) / Math.max(target.price, candidate.price)) * 100
    );
    if (priceDiffPct <= 5) {
      score += 14;
      matchedDimensions.push('Price within 5%');
    } else if (priceDiffPct <= 15) {
      score += 8;
      matchedDimensions.push('Price within 15%');
    }
  }

  // Structural corroboration guard:
  // Require at least 2 independent property-level corroborators (not just locality + phone)
  const hasStrongPropertyAnchor = projectIdMatch || projectNameEval.matched || proximityMatch || addressMatch || unitMatch;
  const hasStructuralMatch =
    bedroomMatch ||
    (areaDiffPct !== null && areaDiffPct <= 15) ||
    unitMatch ||
    (target.propertyType === 'PLOT' && areaDiffPct !== null && areaDiffPct <= 15);

  if (!hasStrongPropertyAnchor && !hasStructuralMatch) {
    return null;
  }

  // If ONLY locality + phone matched without project/proximity/area/unit corroboration, reject
  if (
    !projectIdMatch &&
    !projectNameEval.matched &&
    !proximityMatch &&
    !addressMatch &&
    !unitMatch &&
    areaDiffPct === null
  ) {
    return null;
  }

  if (score < 55) {
    return null;
  }

  const boundedScore = Math.max(55, Math.min(99, Math.round(score)));
  const confidenceLevel: DuplicateConfidenceLevel =
    boundedScore >= 80 ? 'HIGH' : boundedScore >= 65 ? 'MEDIUM' : 'LOW';

  const isCrossChannel = target.listingSource !== candidate.listingSource;
  const isDraftMatch = candidate.status === 'DRAFT';
  const isPublishedListingMatch =
    candidate.entityType === 'RESALE_LISTING' || candidate.entityType === 'RENTAL_LISTING';

  let matchCategory: DuplicateMatchCategory = 'SAME_CHANNEL_POTENTIAL_DUPLICATE';
  let advisoryNote: string | null = null;

  if (isCrossCategory && isCrossChannel) {
    matchCategory = 'CROSS_CHANNEL_AND_CATEGORY';
    matchedDimensions.push(
      `Cross-Category (${target.listingType} ↔ ${candidate.listingType}) & Cross-Channel (${target.listingSource} ↔ ${candidate.listingSource})`
    );
    advisoryNote =
      'Same property appears across both Resale and Rental as well as Owner and Listing Partner channels. Dual sale/rent or authorized partner listings may be legitimate — review before deciding.';
  } else if (isCrossCategory) {
    matchCategory = 'CROSS_CATEGORY_RESALE_RENTAL';
    matchedDimensions.push(`Cross-Category (${target.listingType} ↔ ${candidate.listingType})`);
    advisoryNote =
      'Same property appears across Resale and Rental. Legitimate dual sale and rental listings are permitted — advisory review only.';
  } else if (isCrossChannel) {
    matchCategory = 'CROSS_CHANNEL_OWNER_PARTNER';
    matchedDimensions.push(`Cross-Channel (${target.listingSource} ↔ ${candidate.listingSource})`);
    advisoryNote =
      'Property matches across Owner and Listing Partner submissions. Shared phone numbers alone do not confirm a duplicate — verify property identity and authorization.';
  } else if (isPublishedListingMatch) {
    matchCategory = 'PUBLISHED_LISTING_MATCH';
    advisoryNote =
      'Matches an already published Great Homes listing. Review before publishing to avoid duplicate public entries.';
  } else if (isDraftMatch) {
    matchCategory = 'DRAFT_MATCH';
    advisoryNote =
      'Matches an active draft submission. Confirm whether this is an abandoned draft or duplicate entry.';
  }

  return {
    confidenceScore: boundedScore,
    confidenceLevel,
    matchCategory,
    matchReason: matchedDimensions.slice(0, 5).join(' · ') || 'High-similarity residential match',
    matchedDimensions,
    advisoryNote,
    signals: {
      confidenceLevel,
      matchCategory,
      matchedDimensions,
      advisoryNote,
      isCrossCategory,
      isCrossChannel,
      targetListingType: target.listingType,
      targetListingSource: target.listingSource,
      matchedListingType: candidate.listingType,
      matchedListingSource: candidate.listingSource,
      matchedStatus: candidate.status,
      projectIdMatch,
      projectNameMatch: projectNameEval.matched,
      projectNameSimilarity: projectNameEval.similarity,
      locationIdMatch,
      localityMatch,
      addressMatch,
      bedroomMatch,
      unitMatch,
      towerMatch,
      floorMatch,
      phoneMatched,
      matchedPhoneCount: matchedAnyPhones.length,
      distanceMeters,
      areaDiffPct,
      priceDiffPct,
      sameSubmitter,
    },
  };
}

export async function detectAndRecordDuplicates(params: {
  db?: NonNullable<ReturnType<typeof getDb>>;
  memorySubmissions?: Map<string, any>;
  memoryDuplicateFlags?: Map<string, DuplicateFlagRecord[]>;
  memoryCustomerAccounts?: Map<string, { id: string; phone?: string | null; email?: string | null }>;
  submissionId: string;
  submitterCustomerId: string;
  listingType: string;
  listingSource?: 'OWNER' | 'PARTNER' | string;
  ownResaleListingId?: string | null;
  ownRentalListingId?: string | null;
  payload: Record<string, any>;
}): Promise<DuplicateFlagRecord[]> {
  const submitterMemAcct = params.memoryCustomerAccounts?.get(params.submitterCustomerId);
  const now = new Date();
  const flagged: DuplicateFlagRecord[] = [];

  if (params.db) {
    const db = params.db;
    const isMissingOptionalCol = (err: unknown): boolean => {
      const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
      const code = e?.code || e?.cause?.code;
      const msg = `${e?.message || ''} ${e?.cause?.message || ''}`;
      return (
        code === '42703' ||
        /(plot_area|custom_locality_display|custom_project_display|owner_phone|broker_phone|private_phone|listing_party_type)/i.test(
          msg
        )
      );
    };

    let submitterPhone: string | null = submitterMemAcct?.phone ?? null;
    let submitterEmail: string | null = submitterMemAcct?.email ?? null;
    try {
      const [cust] = await db
        .select({ phone: customers.phone, email: customers.email })
        .from(customers)
        .where(eq(customers.id, params.submitterCustomerId))
        .limit(1);
      if (cust) {
        submitterPhone = cust.phone ?? submitterPhone;
        submitterEmail = cust.email ?? submitterEmail;
      }
    } catch {
      // Optional customer lookup fallback
    }

    const target = buildProfileFromSubmission({
      id: params.submissionId,
      listingType: params.listingType,
      listingSource: params.listingSource,
      status: 'SUBMITTED',
      submitterCustomerId: params.submitterCustomerId,
      submitterPhone,
      submitterEmail,
      payload: params.payload,
    });

    if (
      !target.projectId &&
      !target.projectName &&
      !target.locationId &&
      !target.locality &&
      !target.addressText &&
      target.lat === null
    ) {
      return [];
    }

    const fetchResaleCandidates = async (): Promise<any[]> => {
      const conds: any[] = [eq(resaleListings.lifecycleStatus, 'PUBLISHED')];
      if (target.propertyType) conds.push(eq(resaleListings.propertyType, target.propertyType));
      try {
        return await db
          .select({
            id: resaleListings.id,
            propertyType: resaleListings.propertyType,
            projectId: resaleListings.projectId,
            locationId: resaleListings.locationId,
            customLocalityDisplay: resaleListings.customLocalityDisplay,
            customProjectDisplay: resaleListings.customProjectDisplay,
            latitude: resaleListings.latitude,
            longitude: resaleListings.longitude,
            bedroomCount: resaleListings.bedroomCount,
            configuration: resaleListings.configuration,
            carpetArea: resaleListings.carpetArea,
            builtUpArea: resaleListings.builtUpArea,
            superBuiltUpArea: resaleListings.superBuiltUpArea,
            plotArea: resaleListings.plotArea,
            askingPrice: resaleListings.askingPrice,
            floorCategory: resaleListings.floorCategory,
            totalFloors: resaleListings.totalFloors,
            listingPartyType: resaleListings.listingPartyType,
            ownerPhone: resaleListings.ownerPhone,
            brokerPhone: resaleListings.brokerPhone,
            privatePhone: resaleListings.privatePhone,
            ownerEmail: resaleListings.ownerEmail,
            brokerEmail: resaleListings.brokerEmail,
            privateEmail: resaleListings.privateEmail,
            lifecycleStatus: resaleListings.lifecycleStatus,
          })
          .from(resaleListings)
          .where(and(...conds));
      } catch (err) {
        if (!isMissingOptionalCol(err)) throw err;
        return db
          .select({
            id: resaleListings.id,
            propertyType: resaleListings.propertyType,
            projectId: resaleListings.projectId,
            locationId: resaleListings.locationId,
            latitude: resaleListings.latitude,
            longitude: resaleListings.longitude,
            bedroomCount: resaleListings.bedroomCount,
            carpetArea: resaleListings.carpetArea,
            builtUpArea: resaleListings.builtUpArea,
            superBuiltUpArea: resaleListings.superBuiltUpArea,
            askingPrice: resaleListings.askingPrice,
            lifecycleStatus: resaleListings.lifecycleStatus,
          })
          .from(resaleListings)
          .where(and(...conds));
      }
    };

    const fetchRentalCandidates = async (): Promise<any[]> => {
      const conds: any[] = [eq(rentalListings.lifecycleStatus, 'PUBLISHED')];
      if (target.propertyType) conds.push(eq(rentalListings.propertyType, target.propertyType));
      try {
        return await db
          .select({
            id: rentalListings.id,
            propertyType: rentalListings.propertyType,
            projectId: rentalListings.projectId,
            locationId: rentalListings.locationId,
            customLocalityDisplay: rentalListings.customLocalityDisplay,
            customProjectDisplay: rentalListings.customProjectDisplay,
            latitude: rentalListings.latitude,
            longitude: rentalListings.longitude,
            bedroomCount: rentalListings.bedroomCount,
            configuration: rentalListings.configuration,
            carpetArea: rentalListings.carpetArea,
            builtUpArea: rentalListings.builtUpArea,
            superBuiltUpArea: rentalListings.superBuiltUpArea,
            plotArea: rentalListings.plotArea,
            monthlyRent: rentalListings.monthlyRent,
            floorCategory: rentalListings.floorCategory,
            totalFloors: rentalListings.totalFloors,
            listingPartyType: rentalListings.listingPartyType,
            ownerPhone: rentalListings.ownerPhone,
            brokerPhone: rentalListings.brokerPhone,
            privatePhone: rentalListings.privatePhone,
            ownerEmail: rentalListings.ownerEmail,
            brokerEmail: rentalListings.brokerEmail,
            privateEmail: rentalListings.privateEmail,
            lifecycleStatus: rentalListings.lifecycleStatus,
          })
          .from(rentalListings)
          .where(and(...conds));
      } catch (err) {
        if (!isMissingOptionalCol(err)) throw err;
        return db
          .select({
            id: rentalListings.id,
            propertyType: rentalListings.propertyType,
            projectId: rentalListings.projectId,
            locationId: rentalListings.locationId,
            latitude: rentalListings.latitude,
            longitude: rentalListings.longitude,
            bedroomCount: rentalListings.bedroomCount,
            carpetArea: rentalListings.carpetArea,
            builtUpArea: rentalListings.builtUpArea,
            superBuiltUpArea: rentalListings.superBuiltUpArea,
            monthlyRent: rentalListings.monthlyRent,
            lifecycleStatus: rentalListings.lifecycleStatus,
          })
          .from(rentalListings)
          .where(and(...conds));
      }
    };

    // Fetch ALL eligible submissions across BOTH Resale & Rental, BOTH Owner & Partner, including eligible DRAFTs
    const [otherSubs, pubResales, pubRentals] = await Promise.all([
      db
        .select({
          id: propertySubmissions.id,
          submitterCustomerId: propertySubmissions.submitterCustomerId,
          listingType: propertySubmissions.listingType,
          listingSource: propertySubmissions.listingSource,
          submissionStatus: propertySubmissions.submissionStatus,
          payload: propertySubmissions.payload,
        })
        .from(propertySubmissions)
        .where(
          and(
            ne(propertySubmissions.id, params.submissionId),
            notInArray(propertySubmissions.submissionStatus, ['WITHDRAWN', 'REJECTED'])
          )
        ),
      fetchResaleCandidates(),
      fetchRentalCandidates(),
    ]);

    // Batch lookup submitter customer phones/emails for other submissions
    const otherCustIds = Array.from(
      new Set(otherSubs.map((s) => s.submitterCustomerId).filter(Boolean))
    );
    const custMap = new Map<string, { phone: string | null; email: string | null }>();
    if (otherCustIds.length > 0) {
      try {
        const custRows = await db
          .select({ id: customers.id, phone: customers.phone, email: customers.email })
          .from(customers)
          .where(inArray(customers.id, otherCustIds));
        for (const c of custRows) {
          custMap.set(c.id, { phone: c.phone ?? null, email: c.email ?? null });
        }
      } catch {
        // Non-fatal fallback
      }
    }

    const candidates: DuplicateProfileSnapshot[] = [];

    for (const sub of otherSubs) {
      const rawP = ((sub.payload || {}) as Record<string, any>);
      const p = ((rawP.__ghSubMeta?.curatedPayload || rawP) as Record<string, any>);
      const acct = custMap.get(sub.submitterCustomerId);
      candidates.push(
        buildProfileFromSubmission({
          id: sub.id,
          listingType: sub.listingType,
          listingSource: sub.listingSource,
          status: sub.submissionStatus,
          submitterCustomerId: sub.submitterCustomerId,
          submitterPhone: acct?.phone ?? null,
          submitterEmail: acct?.email ?? null,
          payload: p,
        })
      );
    }

    for (const r of pubResales as any[]) {
      if (params.ownResaleListingId && r.id === params.ownResaleListingId) continue;
      candidates.push(buildProfileFromPublishedListing({ entityType: 'RESALE_LISTING', row: r }));
    }

    for (const r of pubRentals as any[]) {
      if (params.ownRentalListingId && r.id === params.ownRentalListingId) continue;
      candidates.push(buildProfileFromPublishedListing({ entityType: 'RENTAL_LISTING', row: r }));
    }

    const insertRows: Array<
      typeof propertySubmissionDuplicateFlags.$inferInsert &
        Partial<typeof propertySubmissionDuplicateFlags.$inferSelect>
    > = [];

    for (const cand of candidates) {
      const match = evaluateDuplicateCandidate(target, cand);
      if (!match) continue;
      const record: DuplicateFlagRecord = {
        id: `dupf_${uuidv4()}`,
        submissionId: params.submissionId,
        matchedEntityType: cand.entityType,
        matchedEntityId: cand.entityId,
        matchReason: match.matchReason,
        confidenceScore: match.confidenceScore,
        signals: match.signals,
        resolutionStatus: 'OPEN',
        resolutionNote: null,
        resolvedByStaffId: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      insertRows.push({
        id: record.id,
        submissionId: record.submissionId,
        matchedEntityType: record.matchedEntityType,
        matchedEntityId: record.matchedEntityId,
        matchReason: record.matchReason,
        confidenceScore: record.confidenceScore,
        signals: record.signals,
        resolutionStatus: record.resolutionStatus,
        createdAt: now,
        updatedAt: now,
      });
      flagged.push(record);
    }

    if (insertRows.length > 0) {
      try {
        await params.db
          .insert(propertySubmissionDuplicateFlags)
          .values(insertRows)
          .onConflictDoNothing();
      } catch {
        // Table may not exist on pre-0012 schema; caller stores fallback if needed
      }
    }

    return flagged;
  }

  // In-Memory mode: full parity across submissions (including eligible DRAFTs), published resale, and published rental listings
  if (params.memorySubmissions && params.memoryDuplicateFlags) {
    const target = buildProfileFromSubmission({
      id: params.submissionId,
      listingType: params.listingType,
      listingSource: params.listingSource,
      status: 'SUBMITTED',
      submitterCustomerId: params.submitterCustomerId,
      submitterPhone: submitterMemAcct?.phone ?? null,
      submitterEmail: submitterMemAcct?.email ?? null,
      payload: params.payload,
    });

    if (
      !target.projectId &&
      !target.projectName &&
      !target.locationId &&
      !target.locality &&
      !target.addressText &&
      target.lat === null
    ) {
      return [];
    }

    const existingList = params.memoryDuplicateFlags.get(params.submissionId) || [];
    const seenPairs = new Set(
      existingList.map((f) => `${f.matchedEntityType}:${f.matchedEntityId}`)
    );

    const candidates: DuplicateProfileSnapshot[] = [];

    for (const sub of params.memorySubmissions.values()) {
      if (
        sub.id === params.submissionId ||
        ['WITHDRAWN', 'REJECTED'].includes(sub.submissionStatus)
      ) {
        continue;
      }
      const p = ((sub.curatedPayload || sub.payload || {}) as Record<string, any>);
      const acct = params.memoryCustomerAccounts?.get(sub.submitterCustomerId);
      candidates.push(
        buildProfileFromSubmission({
          id: sub.id,
          listingType: sub.listingType,
          listingSource: sub.listingSource,
          status: sub.submissionStatus,
          submitterCustomerId: sub.submitterCustomerId,
          submitterPhone: acct?.phone ?? null,
          submitterEmail: acct?.email ?? null,
          payload: p,
        })
      );
    }

    // Also include published Resale and Rental listings in memory mode!
    try {
      const [pubResales, pubRentals] = await Promise.all([
        resaleListingRepository.findAll({ lifecycleStatus: 'PUBLISHED' }),
        rentalListingRepository.findAll({ lifecycleStatus: 'PUBLISHED' }),
      ]);
      for (const r of pubResales) {
        if (params.ownResaleListingId && r.id === params.ownResaleListingId) continue;
        candidates.push(
          buildProfileFromPublishedListing({ entityType: 'RESALE_LISTING', row: r as any })
        );
      }
      for (const r of pubRentals) {
        if (params.ownRentalListingId && r.id === params.ownRentalListingId) continue;
        candidates.push(
          buildProfileFromPublishedListing({ entityType: 'RENTAL_LISTING', row: r as any })
        );
      }
    } catch {
      // Non-blocking if listing repositories are not enabled in an isolated test
    }

    for (const cand of candidates) {
      const pairKey = `${cand.entityType}:${cand.entityId}`;
      if (seenPairs.has(pairKey)) continue;

      const match = evaluateDuplicateCandidate(target, cand);
      if (!match) continue;

      seenPairs.add(pairKey);
      const record: DuplicateFlagRecord = {
        id: `dupf_${uuidv4()}`,
        submissionId: params.submissionId,
        matchedEntityType: cand.entityType,
        matchedEntityId: cand.entityId,
        matchReason: match.matchReason,
        confidenceScore: match.confidenceScore,
        signals: match.signals,
        resolutionStatus: 'OPEN',
        resolutionNote: null,
        resolvedByStaffId: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      existingList.push(record);
      flagged.push(record);
    }

    params.memoryDuplicateFlags.set(params.submissionId, existingList);
  }

  return flagged;
}
