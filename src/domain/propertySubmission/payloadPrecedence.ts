/**
 * Deterministic Payload Precedence, Diffing & Conflict Detection
 * for Property Submission Resubmissions and Admin Curation (Phase 1).
 *
 * Precedence guarantees:
 * 1. `originalPayload` remains an immutable snapshot of the initial customer submission.
 * 2. `payload` always represents the latest customer-submitted (or draft) values.
 * 3. When a customer edits and resubmits after `CHANGES_REQUESTED`:
 *    - Every field changed by the customer takes priority over both stale `originalPayload`
 *      and pre-resubmission `curatedPayload`.
 *    - Non-conflicting staff curations (fields explicitly edited by staff that the customer
 *      did NOT change during resubmission) remain intact.
 *    - Conflicting fields (fields previously curated by staff AND subsequently modified by
 *      the customer to a different value) resolve to the latest customer value AND are
 *      explicitly surfaced in `curationConflicts` for staff review.
 * 4. Staff curations performed AFTER the latest resubmission apply cleanly on top of the
 *    latest customer submission and resolve conflicts on those re-curated fields.
 * 5. Pure and deterministic — shared identically by PostgreSQL, In-Memory, and mapper paths.
 */

export interface PayloadFieldDiffEntry {
  field: string;
  before: unknown;
  after: unknown;
}

export interface SubmissionCurationConflict {
  field: string;
  originalValue: unknown;
  previousCuratedValue: unknown;
  latestCustomerValue: unknown;
  resolvedValue: unknown;
  resolution: 'LATEST_CUSTOMER_PRIORITY';
}

export interface PrecedenceReviewEventLike {
  eventType: string;
  staffUserId?: string | null;
  metadata?: unknown;
  createdAt?: Date | string | null;
}

export interface ResolveEffectivePayloadParams {
  payload?: unknown;
  originalPayload?: unknown;
  curatedPayload?: unknown;
  reviews?: PrecedenceReviewEventLike[] | null;
}

export interface EffectiveSubmissionPayloadResult {
  effectivePayload: Record<string, unknown>;
  latestCustomerPayload: Record<string, unknown>;
  originalPayload: Record<string, unknown>;
  hasCustomerResubmission: boolean;
  customerChangedFields: PayloadFieldDiffEntry[];
  staffCuratedFields: string[];
  curationConflicts: SubmissionCurationConflict[];
}

export interface ReconcileResubmissionParams {
  originalPayload?: unknown;
  previousCustomerPayload?: unknown;
  newCustomerPayload: unknown;
  existingCuratedPayload?: unknown;
  reviews?: PrecedenceReviewEventLike[] | null;
}

export interface ReconcileResubmissionResult {
  reconciledCuratedPayload: Record<string, unknown> | null;
  customerChangedFields: PayloadFieldDiffEntry[];
  customerChangedSincePrevious: PayloadFieldDiffEntry[];
  curationConflicts: SubmissionCurationConflict[];
  preservedStaffCuratedFields: string[];
}

const IGNORED_TOP_LEVEL_KEYS = new Set([
  '__ghSubMeta',
  'consent',
  'assignedReviewerId',
  'reviewChecklist',
]);

const NESTED_TRACKED_SECTIONS = new Set(['location', 'details', 'contact']);
const SCALAR_TRACKED_TOP_KEYS = new Set([
  'listingType',
  'listingSource',
  'propertyType',
  'title',
  'headline',
  'photos',
]);

function asPlainRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stripInternalMeta(value: unknown): Record<string, unknown> {
  const rec = asPlainRecord(value);
  const { __ghSubMeta: _omit, ...clean } = rec;
  return clean;
}

function cloneJsonSafe<T>(value: T): T {
  if (value === undefined || value === null) return value;
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

export function deepEqualPayloadValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === undefined && b === undefined) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (typeof a !== typeof b) return false;

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualPayloadValues(a[i], b[i])) return false;
    }
    return true;
  }

  if (typeof a === 'object' && typeof b === 'object') {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA).filter((k) => recA[k] !== undefined);
    const keysB = Object.keys(recB).filter((k) => recB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(recB, key)) return false;
      if (!deepEqualPayloadValues(recA[key], recB[key])) return false;
    }
    return true;
  }

  return false;
}

export function getPayloadValueAtPath(
  payload: Record<string, unknown>,
  fieldPath: string
): unknown {
  const parts = fieldPath.split('.');
  let current: unknown = payload;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function setPayloadValueAtPath(
  payload: Record<string, unknown>,
  fieldPath: string,
  value: unknown
): void {
  const parts = fieldPath.split('.');
  if (parts.length === 1) {
    if (value === undefined) {
      delete payload[parts[0]];
    } else {
      payload[parts[0]] = cloneJsonSafe(value);
    }
    return;
  }
  const [section, key] = parts;
  const existingSection =
    payload[section] && typeof payload[section] === 'object' && !Array.isArray(payload[section])
      ? (payload[section] as Record<string, unknown>)
      : {};
  if (value === undefined) {
    delete existingSection[key];
  } else {
    existingSection[key] = cloneJsonSafe(value);
  }
  payload[section] = existingSection;
}

export function extractTrackedPayloadPaths(payload: Record<string, unknown>): string[] {
  const paths = new Set<string>();
  const clean = stripInternalMeta(payload);

  for (const key of Object.keys(clean)) {
    if (IGNORED_TOP_LEVEL_KEYS.has(key)) continue;
    const val = clean[key];
    if (NESTED_TRACKED_SECTIONS.has(key) && val && typeof val === 'object' && !Array.isArray(val)) {
      const nested = val as Record<string, unknown>;
      for (const nestedKey of Object.keys(nested)) {
        if (nestedKey.startsWith('__')) continue;
        paths.add(`${key}.${nestedKey}`);
      }
    } else if (SCALAR_TRACKED_TOP_KEYS.has(key)) {
      paths.add(key);
    }
  }

  return Array.from(paths).sort();
}

export function computePayloadFieldDiff(
  beforeRaw: unknown,
  afterRaw: unknown
): PayloadFieldDiffEntry[] {
  const before = stripInternalMeta(beforeRaw);
  const after = stripInternalMeta(afterRaw);
  const allPaths = new Set<string>([
    ...extractTrackedPayloadPaths(before),
    ...extractTrackedPayloadPaths(after),
  ]);

  const diffs: PayloadFieldDiffEntry[] = [];
  for (const field of Array.from(allPaths).sort()) {
    const beforeVal = getPayloadValueAtPath(before, field);
    const afterVal = getPayloadValueAtPath(after, field);
    if (!deepEqualPayloadValues(beforeVal, afterVal)) {
      diffs.push({
        field,
        before: beforeVal === undefined ? null : cloneJsonSafe(beforeVal),
        after: afterVal === undefined ? null : cloneJsonSafe(afterVal),
      });
    }
  }

  return diffs;
}

function sortReviewsChronologically(
  reviews?: PrecedenceReviewEventLike[] | null
): Array<{ rev: PrecedenceReviewEventLike; originalIndex: number; ts: number }> {
  if (!Array.isArray(reviews) || reviews.length === 0) return [];
  return reviews
    .map((rev, originalIndex) => {
      const ts = rev?.createdAt ? new Date(rev.createdAt).getTime() : 0;
      return { rev, originalIndex, ts: Number.isFinite(ts) ? ts : 0 };
    })
    .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.originalIndex - b.originalIndex));
}

function extractEditedFieldsFromReview(rev: PrecedenceReviewEventLike): string[] {
  const meta = asPlainRecord(rev.metadata);
  const fields = new Set<string>();

  if (Array.isArray(meta.fieldChanges)) {
    for (const fc of meta.fieldChanges) {
      const rec = asPlainRecord(fc);
      if (typeof rec.field === 'string' && rec.field.trim()) {
        fields.add(rec.field.trim());
      }
    }
  }

  if (meta.before && meta.after && typeof meta.before === 'object' && typeof meta.after === 'object') {
    for (const diff of computePayloadFieldDiff(meta.before, meta.after)) {
      fields.add(diff.field);
    }
  }

  return Array.from(fields);
}

function parseRecordedConflicts(raw: unknown): SubmissionCurationConflict[] {
  if (!Array.isArray(raw)) return [];
  const results: SubmissionCurationConflict[] = [];
  for (const item of raw) {
    const rec = asPlainRecord(item);
    if (typeof rec.field !== 'string' || !rec.field.trim()) continue;
    results.push({
      field: rec.field.trim(),
      originalValue: rec.originalValue ?? null,
      previousCuratedValue: rec.previousCuratedValue ?? null,
      latestCustomerValue: rec.latestCustomerValue ?? null,
      resolvedValue: rec.resolvedValue ?? rec.latestCustomerValue ?? null,
      resolution: 'LATEST_CUSTOMER_PRIORITY',
    });
  }
  return results;
}

/**
 * Computes the reconciled `curatedPayload` and structured conflict metadata when a customer
 * resubmits corrections from `CHANGES_REQUESTED` -> `SUBMITTED`.
 */
export function reconcileCuratedPayloadOnResubmission(
  params: ReconcileResubmissionParams
): ReconcileResubmissionResult {
  const original = stripInternalMeta(params.originalPayload ?? params.previousCustomerPayload);
  const previousCustomer = stripInternalMeta(
    params.previousCustomerPayload ?? params.originalPayload
  );
  const latestCustomer = stripInternalMeta(params.newCustomerPayload);
  const existingCurated =
    params.existingCuratedPayload &&
    typeof params.existingCuratedPayload === 'object' &&
    !Array.isArray(params.existingCuratedPayload)
      ? stripInternalMeta(params.existingCuratedPayload)
      : null;

  const customerChangedFields = computePayloadFieldDiff(original, latestCustomer);
  const customerChangedSincePrevious = computePayloadFieldDiff(previousCustomer, latestCustomer);

  if (!existingCurated) {
    return {
      reconciledCuratedPayload: null,
      customerChangedFields,
      customerChangedSincePrevious,
      curationConflicts: [],
      preservedStaffCuratedFields: [],
    };
  }

  // Determine every field staff explicitly curated prior to this resubmission
  const staffCuratedSet = new Set<string>();
  const sortedReviews = sortReviewsChronologically(params.reviews);
  let hasEditCuratedEvents = false;
  for (const { rev } of sortedReviews) {
    const evt = String(rev.eventType || '').toUpperCase();
    if (evt === 'EDIT_CURATED' || evt === 'CURATION_UPDATED') {
      hasEditCuratedEvents = true;
      for (const f of extractEditedFieldsFromReview(rev)) {
        staffCuratedSet.add(f);
      }
    }
  }
  // Also include any field explicitly present in existingCurated that differs from previousCustomer/original
  // (covers legacy records created without granular fieldChanges metadata, while preserving sparse patches)
  for (const field of extractTrackedPayloadPaths(existingCurated)) {
    const curVal = getPayloadValueAtPath(existingCurated, field);
    if (curVal === undefined) continue;
    if (!deepEqualPayloadValues(getPayloadValueAtPath(previousCustomer, field), curVal)) {
      staffCuratedSet.add(field);
    } else if (
      !hasEditCuratedEvents &&
      !deepEqualPayloadValues(getPayloadValueAtPath(original, field), curVal)
    ) {
      staffCuratedSet.add(field);
    }
  }

  const customerChangedSet = new Set<string>([
    ...customerChangedFields.map((d) => d.field),
    ...customerChangedSincePrevious.map((d) => d.field),
  ]);

  const reconciled = cloneJsonSafe(latestCustomer);
  const curationConflicts: SubmissionCurationConflict[] = [];
  const preservedStaffCuratedFields: string[] = [];

  for (const field of Array.from(staffCuratedSet).sort()) {
    const prevCuratedVal = getPayloadValueAtPath(existingCurated, field);
    const prevCustomerVal = getPayloadValueAtPath(previousCustomer, field);
    const originalVal = getPayloadValueAtPath(original, field);
    const latestCustomerVal = getPayloadValueAtPath(latestCustomer, field);

    // If existingCurated does not actually differ from previousCustomer AND original,
    // it was simply copied from customer payload and is not an active staff override.
    if (
      deepEqualPayloadValues(prevCuratedVal, prevCustomerVal) &&
      deepEqualPayloadValues(prevCuratedVal, originalVal)
    ) {
      continue;
    }

    if (customerChangedSet.has(field)) {
      // Customer changed this field during resubmission: latest customer value wins!
      if (!deepEqualPayloadValues(prevCuratedVal, latestCustomerVal)) {
        curationConflicts.push({
          field,
          originalValue: originalVal === undefined ? null : cloneJsonSafe(originalVal),
          previousCuratedValue:
            prevCuratedVal === undefined ? null : cloneJsonSafe(prevCuratedVal),
          latestCustomerValue:
            latestCustomerVal === undefined ? null : cloneJsonSafe(latestCustomerVal),
          resolvedValue:
            latestCustomerVal === undefined ? null : cloneJsonSafe(latestCustomerVal),
          resolution: 'LATEST_CUSTOMER_PRIORITY',
        });
      }
    } else {
      // Customer did NOT touch this field -> preserve staff's explicit curation!
      setPayloadValueAtPath(reconciled, field, prevCuratedVal);
      preservedStaffCuratedFields.push(field);
    }
  }

  return {
    reconciledCuratedPayload: preservedStaffCuratedFields.length > 0 ? reconciled : null,
    customerChangedFields,
    customerChangedSincePrevious,
    curationConflicts,
    preservedStaffCuratedFields,
  };
}

/**
 * Deterministically resolves the effective submission payload for staff review, queue display,
 * curated edits, and publication mapping.
 *
 * Guarantees:
 * - Never mutates caller inputs.
 * - Latest customer resubmission (`payload`) always supersedes stale `originalPayload`
 *   and pre-resubmission `curatedPayload` for customer-changed fields.
 * - Non-conflicting staff curations remain intact.
 * - Post-resubmission staff curations take effect on top of the latest customer version
 *   and resolve prior conflicts on those re-curated fields.
 */
export function resolveEffectiveSubmissionPayload(
  params: ResolveEffectivePayloadParams
): EffectiveSubmissionPayloadResult {
  const hasPayloadObj =
    params.payload && typeof params.payload === 'object' && !Array.isArray(params.payload);
  const hasOriginalObj =
    params.originalPayload &&
    typeof params.originalPayload === 'object' &&
    !Array.isArray(params.originalPayload);
  const hasCuratedObj =
    params.curatedPayload &&
    typeof params.curatedPayload === 'object' &&
    !Array.isArray(params.curatedPayload);

  const cleanPayload = hasPayloadObj ? stripInternalMeta(params.payload) : {};
  const cleanOriginal = hasOriginalObj ? stripInternalMeta(params.originalPayload) : cleanPayload;
  const cleanLatestCustomer =
    hasPayloadObj && Object.keys(cleanPayload).length > 0 ? cleanPayload : cleanOriginal;
  const cleanCurated = hasCuratedObj ? stripInternalMeta(params.curatedPayload) : null;

  const sortedReviews = sortReviewsChronologically(params.reviews);
  let lastResubIdx = -1;
  for (let i = 0; i < sortedReviews.length; i++) {
    if (String(sortedReviews[i].rev.eventType || '').toUpperCase() === 'RESUBMITTED') {
      lastResubIdx = i;
    }
  }

  const customerChangedFields = computePayloadFieldDiff(cleanOriginal, cleanLatestCustomer);
  const hasCustomerResubmission = lastResubIdx >= 0 || customerChangedFields.length > 0;

  // Case 1: No curated payload exists at all -> latest customer payload is authoritative
  if (!cleanCurated) {
    const postResubConflicts =
      lastResubIdx >= 0
        ? parseRecordedConflicts(asPlainRecord(sortedReviews[lastResubIdx].rev.metadata).curationConflicts)
        : [];
    return {
      effectivePayload: cloneJsonSafe(cleanLatestCustomer),
      latestCustomerPayload: cloneJsonSafe(cleanLatestCustomer),
      originalPayload: cloneJsonSafe(cleanOriginal),
      hasCustomerResubmission,
      customerChangedFields,
      staffCuratedFields: [],
      curationConflicts: postResubConflicts,
    };
  }

  // Case 2: No customer resubmission (payload === originalPayload and no RESUBMITTED event)
  // Standard single-submission overlay: only keys explicitly present in curatedPayload override latestCustomerPayload
  // (supports both full-copy and sparse curatedPayload shapes without erasing omitted customer fields).
  if (!hasCustomerResubmission) {
    const merged = cloneJsonSafe(cleanLatestCustomer);
    const staffCuratedFields: string[] = [];
    for (const field of extractTrackedPayloadPaths(cleanCurated)) {
      const curatedVal = getPayloadValueAtPath(cleanCurated, field);
      if (curatedVal === undefined) continue;
      const customerVal = getPayloadValueAtPath(cleanLatestCustomer, field);
      if (!deepEqualPayloadValues(customerVal, curatedVal)) {
        setPayloadValueAtPath(merged, field, curatedVal);
        staffCuratedFields.push(field);
      }
    }
    return {
      effectivePayload: merged,
      latestCustomerPayload: cloneJsonSafe(cleanLatestCustomer),
      originalPayload: cloneJsonSafe(cleanOriginal),
      hasCustomerResubmission: false,
      customerChangedFields: [],
      staffCuratedFields,
      curationConflicts: [],
    };
  }

  // Case 3: Customer resubmission occurred AND curatedPayload is present
  const preResubStaffFields = new Set<string>();
  const postResubStaffFields = new Set<string>();
  let sawAnyEditCuratedEvent = false;

  for (let i = 0; i < sortedReviews.length; i++) {
    const { rev } = sortedReviews[i];
    const evt = String(rev.eventType || '').toUpperCase();
    if (evt !== 'EDIT_CURATED' && evt !== 'CURATION_UPDATED') continue;
    sawAnyEditCuratedEvent = true;
    const editedFields = extractEditedFieldsFromReview(rev);
    for (const f of editedFields) {
      if (lastResubIdx >= 0 && i > lastResubIdx) {
        postResubStaffFields.add(f);
      } else {
        preResubStaffFields.add(f);
      }
    }
  }

  // Fallback for direct unit calls or legacy rows without EDIT_CURATED review events:
  // any field explicitly present in curatedPayload that differs from originalPayload was curated by staff.
  if (!sawAnyEditCuratedEvent) {
    for (const field of extractTrackedPayloadPaths(cleanCurated)) {
      const curatedVal = getPayloadValueAtPath(cleanCurated, field);
      if (curatedVal === undefined) continue;
      if (!deepEqualPayloadValues(getPayloadValueAtPath(cleanOriginal, field), curatedVal)) {
        preResubStaffFields.add(field);
      }
    }
  }

  // Also include customer changes relative to previousSubmittedPayload if recorded in RESUBMITTED metadata
  const customerChangedSet = new Set<string>(customerChangedFields.map((d) => d.field));
  const lastResubMeta =
    lastResubIdx >= 0 ? asPlainRecord(sortedReviews[lastResubIdx].rev.metadata) : {};
  if (lastResubMeta.previousSubmittedPayload && typeof lastResubMeta.previousSubmittedPayload === 'object') {
    for (const d of computePayloadFieldDiff(
      lastResubMeta.previousSubmittedPayload,
      cleanLatestCustomer
    )) {
      customerChangedSet.add(d.field);
    }
  }

  // Start from latest customer submission so stale originalPayload / stale curated copies NEVER win
  const effective = cloneJsonSafe(cleanLatestCustomer);
  const conflictMap = new Map<string, SubmissionCurationConflict>();
  const activeStaffCuratedFields = new Set<string>();

  // Seed recorded conflicts from the latest RESUBMITTED event (when curatedPayload was already reconciled)
  for (const recorded of parseRecordedConflicts(lastResubMeta.curationConflicts)) {
    if (!postResubStaffFields.has(recorded.field)) {
      conflictMap.set(recorded.field, recorded);
    }
  }

  // Apply pre-resubmission staff curations ONLY where customer did not change the field
  for (const field of Array.from(preResubStaffFields).sort()) {
    if (postResubStaffFields.has(field)) continue;

    const curatedVal = getPayloadValueAtPath(cleanCurated, field);
    const originalVal = getPayloadValueAtPath(cleanOriginal, field);
    const latestCustomerVal = getPayloadValueAtPath(cleanLatestCustomer, field);

    if (customerChangedSet.has(field)) {
      // Customer updated this field in resubmission -> latest customer wins; record conflict if different
      if (!deepEqualPayloadValues(curatedVal, latestCustomerVal)) {
        conflictMap.set(field, {
          field,
          originalValue: originalVal === undefined ? null : cloneJsonSafe(originalVal),
          previousCuratedValue: curatedVal === undefined ? null : cloneJsonSafe(curatedVal),
          latestCustomerValue:
            latestCustomerVal === undefined ? null : cloneJsonSafe(latestCustomerVal),
          resolvedValue:
            latestCustomerVal === undefined ? null : cloneJsonSafe(latestCustomerVal),
          resolution: 'LATEST_CUSTOMER_PRIORITY',
        });
      }
    } else {
      // Non-conflicting staff curation -> preserve
      if (curatedVal !== undefined && !deepEqualPayloadValues(curatedVal, latestCustomerVal)) {
        setPayloadValueAtPath(effective, field, curatedVal);
      }
      if (curatedVal !== undefined) {
        activeStaffCuratedFields.add(field);
      }
    }
  }

  // Apply post-resubmission staff curations on top of latest customer values
  for (const field of Array.from(postResubStaffFields).sort()) {
    const curatedVal = getPayloadValueAtPath(cleanCurated, field);
    if (curatedVal !== undefined) {
      setPayloadValueAtPath(effective, field, curatedVal);
      activeStaffCuratedFields.add(field);
    }
    conflictMap.delete(field);
  }

  return {
    effectivePayload: effective,
    latestCustomerPayload: cloneJsonSafe(cleanLatestCustomer),
    originalPayload: cloneJsonSafe(cleanOriginal),
    hasCustomerResubmission: true,
    customerChangedFields,
    staffCuratedFields: Array.from(activeStaffCuratedFields).sort(),
    curationConflicts: Array.from(conflictMap.values()).sort((a, b) =>
      a.field.localeCompare(b.field)
    ),
  };
}
