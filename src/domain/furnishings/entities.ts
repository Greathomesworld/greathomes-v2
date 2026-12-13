import type {
  FurnishingCategory,
  FurnishingCondition,
  FurnishingUnit,
} from './furnishingTaxonomy';

export type FurnishingListingScope = 'RESALE' | 'RENTAL';

export interface FurnishingItem {
  id: string;
  name: string;
  slug: string;
  category: FurnishingCategory;
  defaultUnit: FurnishingUnit;
  allowedUnits: FurnishingUnit[];
  icon: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListingFurnishingRecord {
  id: string;
  listingScope: FurnishingListingScope;
  listingId: string;
  furnishingItemId: string;
  quantity: number;
  unit: FurnishingUnit;
  brand: string | null;
  condition: FurnishingCondition | null;
  specification: string | null;
  internalNotes: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListingFurnishingWithItem extends ListingFurnishingRecord {
  item: {
    id: string;
    name: string;
    slug: string;
    category: FurnishingCategory;
    defaultUnit: FurnishingUnit;
    allowedUnits: FurnishingUnit[];
    icon: string;
    description: string | null;
    sortOrder: number;
    isActive: boolean;
  };
}

export interface FurnishingUsageCounts {
  resaleCount: number;
  rentalCount: number;
  totalCount: number;
}

export interface CreateFurnishingItemInput {
  name: string;
  slug?: string | null;
  category: FurnishingCategory;
  defaultUnit: FurnishingUnit;
  allowedUnits: FurnishingUnit[];
  icon: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateFurnishingItemInput {
  name?: string;
  slug?: string;
  category?: FurnishingCategory;
  defaultUnit?: FurnishingUnit;
  allowedUnits?: FurnishingUnit[];
  icon?: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpsertListingFurnishingInput {
  furnishingItemId: string;
  quantity: number | string;
  unit?: FurnishingUnit | string | null;
  brand?: string | null;
  condition?: FurnishingCondition | string | null;
  specification?: string | null;
  internalNotes?: string | null;
  sortOrder?: number;
}

export interface UpdateListingFurnishingInput {
  quantity?: number | string;
  unit?: FurnishingUnit | string;
  brand?: string | null;
  condition?: FurnishingCondition | string | null;
  specification?: string | null;
  internalNotes?: string | null;
  sortOrder?: number;
}

export class FurnishingValidationError extends Error {
  public readonly statusCode = 400;
  public readonly code = 'FURNISHING_VALIDATION_ERROR';

  constructor(message: string) {
    super(message);
    this.name = 'FurnishingValidationError';
  }
}

export class FurnishingNotFoundError extends Error {
  public readonly statusCode = 404;
  public readonly code = 'FURNISHING_NOT_FOUND';

  constructor(message: string) {
    super(message);
    this.name = 'FurnishingNotFoundError';
  }
}

export class FurnishingConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'FURNISHING_CONFLICT';

  constructor(message: string) {
    super(message);
    this.name = 'FurnishingConflictError';
  }
}
