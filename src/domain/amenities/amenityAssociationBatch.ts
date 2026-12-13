export const MAX_AMENITY_ASSOCIATION_BATCH_SIZE = 250;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuidFormat(value: string): boolean {
  return UUID_REGEX.test(value);
}

export type AmenityBatchItemStatus = 'ATTACHED' | 'ALREADY_ATTACHED' | 'INVALID';

export interface AmenityBatchItemResult {
  amenityId: string;
  status: AmenityBatchItemStatus;
  message?: string;
}

export interface AmenityBatchAttachResult {
  attachedCount: number;
  skippedCount: number;
  failedCount: number;
  attachedIds: string[];
  skippedIds: string[];
  invalidIds: string[];
  results: AmenityBatchItemResult[];
}

export interface NormalizedAmenityBatchInput {
  amenityIds: string[];
  invalidRawEntries: string[];
  error?: string;
}

/**
 * Normalizes and deduplicates amenity IDs from either a batch (`amenityIds`) or
 * legacy single (`amenityId`) API request payload.
 */
export function normalizeAmenityBatchIds(body: unknown): NormalizedAmenityBatchInput {
  if (!body || typeof body !== 'object') {
    return {
      amenityIds: [],
      invalidRawEntries: [],
      error: 'Request payload must be a JSON object containing amenityIds or amenityId.',
    };
  }

  const record = body as Record<string, unknown>;
  let rawList: unknown[];

  if (Array.isArray(record.amenityIds)) {
    rawList = record.amenityIds;
  } else if (Array.isArray(record.items)) {
    rawList = record.items.map((item) =>
      item && typeof item === 'object' ? (item as Record<string, unknown>).amenityId : item
    );
  } else if (record.amenityId !== undefined) {
    rawList = [record.amenityId];
  } else {
    return {
      amenityIds: [],
      invalidRawEntries: [],
      error: 'Provide either "amenityIds" (non-empty array) or "amenityId".',
    };
  }

  if (rawList.length === 0) {
    return {
      amenityIds: [],
      invalidRawEntries: [],
      error: 'At least one amenityId must be provided.',
    };
  }

  if (rawList.length > MAX_AMENITY_ASSOCIATION_BATCH_SIZE) {
    return {
      amenityIds: [],
      invalidRawEntries: [],
      error: `Maximum ${MAX_AMENITY_ASSOCIATION_BATCH_SIZE} amenities can be attached per batch.`,
    };
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  const invalidRawEntries: string[] = [];

  for (const entry of rawList) {
    if (typeof entry !== 'string' || !entry.trim()) {
      invalidRawEntries.push(String(entry ?? ''));
      continue;
    }
    const trimmed = entry.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      deduped.push(trimmed);
    }
  }

  if (invalidRawEntries.length > 0) {
    return {
      amenityIds: deduped,
      invalidRawEntries,
      error: 'All amenityIds must be non-empty strings.',
    };
  }

  return {
    amenityIds: deduped,
    invalidRawEntries: [],
  };
}
