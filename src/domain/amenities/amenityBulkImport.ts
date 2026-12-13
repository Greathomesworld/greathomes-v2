import {
  BulkImportRowStatus,
  CANONICAL_AMENITY_CATEGORIES,
  detectAmenityDuplicateOrOverlap,
  ExistingAmenityRef,
  isApprovedAmenityIconKey,
  isValidAmenityCategory,
  normalizeAmenitySlug,
  ParsedAmenityCsvRow,
} from './amenityTaxonomy';

export const ALLOWED_AMENITY_BULK_IMPORT_ROLES = new Set<string>(['SUPER_ADMIN', 'ADMIN']);

export function isRoleAllowedForAmenityBulkImport(role?: string | null): boolean {
  if (!role || typeof role !== 'string') return false;
  return ALLOWED_AMENITY_BULK_IMPORT_ROLES.has(role.trim().toUpperCase());
}

export interface BulkImportInputRow {
  rowNumber?: number;
  sourceNumber?: string;
  name: string;
  sourceGroup?: string;
  category: string;
  slug?: string;
  icon: string;
  reviewNotes?: string;
  parseError?: string;
}

export interface EvaluatedBulkImportRow {
  rowId: string;
  rowNumber: number;
  sourceNumber?: string;
  name: string;
  sourceGroup?: string;
  category: string;
  slug: string;
  icon: string;
  reviewNotes?: string;
  status: BulkImportRowStatus;
  selectedByDefault: boolean;
  errors: string[];
  warning?: string;
  matchedExisting?: {
    id: string;
    name: string;
    slug: string;
    category: string;
    icon?: string | null;
  };
}

export interface BulkImportPreviewSummary {
  totalRows: number;
  readyCount: number;
  exactDuplicateCount: number;
  semanticOverlapCount: number;
  validationErrorCount: number;
  categoryDistribution: Record<string, number>;
}

export interface BulkImportEvaluationResult {
  rows: EvaluatedBulkImportRow[];
  summary: BulkImportPreviewSummary;
}

export function evaluateBulkImportRows(
  inputRows: readonly (ParsedAmenityCsvRow | BulkImportInputRow)[],
  existingRecords: readonly ExistingAmenityRef[]
): BulkImportEvaluationResult {
  const seenSlugsInBatch = new Map<string, number>();
  const categoryDistribution: Record<string, number> = {};
  for (const cat of CANONICAL_AMENITY_CATEGORIES) {
    categoryDistribution[cat] = 0;
  }

  let readyCount = 0;
  let exactDuplicateCount = 0;
  let semanticOverlapCount = 0;
  let validationErrorCount = 0;

  const evaluatedRows: EvaluatedBulkImportRow[] = inputRows.map((raw, idx) => {
    const rowNumber = raw.rowNumber ?? idx + 2;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const category = typeof raw.category === 'string' ? raw.category.trim().toUpperCase() : '';
    const slug = normalizeAmenitySlug(
      typeof raw.slug === 'string' && raw.slug.trim() ? raw.slug : name
    );
    const icon = typeof raw.icon === 'string' ? raw.icon.trim().toLowerCase() : '';

    const errors: string[] = [];

    if (raw.parseError) {
      errors.push(raw.parseError);
    }
    if (!name) {
      errors.push('Amenity name is required.');
    } else if (name.length > 140) {
      errors.push('Amenity name exceeds 140 characters.');
    }
    if (!slug) {
      errors.push('Valid canonical slug could not be generated.');
    }
    if (!isValidAmenityCategory(category)) {
      errors.push(
        `Invalid category "${raw.category || ''}". Allowed: ${CANONICAL_AMENITY_CATEGORIES.join(', ')}.`
      );
    }
    if (!icon) {
      errors.push('Icon key is required.');
    } else if (!isApprovedAmenityIconKey(icon)) {
      errors.push(`Unrecognized icon key "${icon}". Must match the approved Great Homes icon registry.`);
    }

    if (slug) {
      const priorRowNum = seenSlugsInBatch.get(slug);
      if (priorRowNum !== undefined) {
        errors.push(`Duplicate slug "${slug}" within uploaded CSV batch (first seen at row ${priorRowNum}).`);
      } else {
        seenSlugsInBatch.set(slug, rowNumber);
      }
    }

    if (isValidAmenityCategory(category)) {
      categoryDistribution[category] = (categoryDistribution[category] ?? 0) + 1;
    }

    if (errors.length > 0) {
      validationErrorCount++;
      return {
        rowId: `row-${rowNumber}-${idx}`,
        rowNumber,
        sourceNumber: raw.sourceNumber,
        name,
        sourceGroup: raw.sourceGroup,
        category,
        slug,
        icon,
        reviewNotes: raw.reviewNotes,
        status: 'VALIDATION_ERROR',
        selectedByDefault: false,
        errors,
      };
    }

    const dupAnalysis = detectAmenityDuplicateOrOverlap({ name, slug }, existingRecords);

    if (dupAnalysis.status === 'EXACT_DUPLICATE') {
      exactDuplicateCount++;
      return {
        rowId: `row-${rowNumber}-${idx}`,
        rowNumber,
        sourceNumber: raw.sourceNumber,
        name,
        sourceGroup: raw.sourceGroup,
        category,
        slug,
        icon,
        reviewNotes: raw.reviewNotes,
        status: 'EXACT_DUPLICATE',
        selectedByDefault: false,
        errors: [],
        warning: dupAnalysis.reason,
        matchedExisting: dupAnalysis.matchedRecord,
      };
    }

    if (dupAnalysis.status === 'SEMANTIC_OVERLAP') {
      semanticOverlapCount++;
      return {
        rowId: `row-${rowNumber}-${idx}`,
        rowNumber,
        sourceNumber: raw.sourceNumber,
        name,
        sourceGroup: raw.sourceGroup,
        category,
        slug,
        icon,
        reviewNotes: raw.reviewNotes,
        status: 'SEMANTIC_OVERLAP',
        selectedByDefault: true,
        errors: [],
        warning: dupAnalysis.reason,
        matchedExisting: dupAnalysis.matchedRecord,
      };
    }

    readyCount++;
    return {
      rowId: `row-${rowNumber}-${idx}`,
      rowNumber,
      sourceNumber: raw.sourceNumber,
      name,
      sourceGroup: raw.sourceGroup,
      category,
      slug,
      icon,
      reviewNotes: raw.reviewNotes,
      status: 'READY_TO_IMPORT',
      selectedByDefault: true,
      errors: [],
    };
  });

  return {
    rows: evaluatedRows,
    summary: {
      totalRows: evaluatedRows.length,
      readyCount,
      exactDuplicateCount,
      semanticOverlapCount,
      validationErrorCount,
      categoryDistribution,
    },
  };
}
