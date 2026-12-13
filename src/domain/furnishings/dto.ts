import type {
  FurnishingItem,
  FurnishingUsageCounts,
  ListingFurnishingWithItem,
} from './entities';
import type {
  FurnishingCategory,
  FurnishingCondition,
  FurnishingUnit,
} from './furnishingTaxonomy';

export interface FurnishingCatalogueItemDto {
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
}

export interface AdminFurnishingCatalogueItemDto extends FurnishingCatalogueItemDto {
  resaleUsageCount: number;
  rentalUsageCount: number;
  totalUsageCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Public-safe listing furnishing inventory item.
 * STRICT PRIVACY INVARIANT: MUST NEVER include `internalNotes`.
 */
export interface PublicListingFurnishingDto {
  id: string;
  furnishingItemId: string;
  name: string;
  slug: string;
  category: FurnishingCategory;
  icon: string;
  quantity: number;
  unit: FurnishingUnit;
  brand: string | null;
  condition: FurnishingCondition | null;
  specification: string | null;
  sortOrder: number;
}

/**
 * Admin-only listing furnishing inventory item.
 * Includes `internalNotes`, catalogue metadata, and audit timestamps.
 */
export interface AdminListingFurnishingDto extends PublicListingFurnishingDto {
  allowedUnits: FurnishingUnit[];
  defaultUnit: FurnishingUnit;
  isItemActive: boolean;
  internalNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toPublicFurnishingCatalogueItemDto(
  item: FurnishingItem
): FurnishingCatalogueItemDto {
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    category: item.category,
    defaultUnit: item.defaultUnit,
    allowedUnits: [...item.allowedUnits],
    icon: item.icon,
    description: item.description ?? null,
    sortOrder: item.sortOrder,
    isActive: item.isActive,
  };
}

export function toAdminFurnishingCatalogueItemDto(
  item: FurnishingItem,
  usage: FurnishingUsageCounts = { resaleCount: 0, rentalCount: 0, totalCount: 0 }
): AdminFurnishingCatalogueItemDto {
  return {
    ...toPublicFurnishingCatalogueItemDto(item),
    resaleUsageCount: usage.resaleCount,
    rentalUsageCount: usage.rentalCount,
    totalUsageCount: usage.totalCount,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/**
 * Explicit allow-list serializer for public consumers.
 * Never copies unknown properties or `internalNotes`.
 */
export function toPublicListingFurnishingDto(
  record: ListingFurnishingWithItem
): PublicListingFurnishingDto {
  return {
    id: record.id,
    furnishingItemId: record.furnishingItemId,
    name: record.item.name,
    slug: record.item.slug,
    category: record.item.category,
    icon: record.item.icon,
    quantity: record.quantity,
    unit: record.unit,
    brand: record.brand ?? null,
    condition: record.condition ?? null,
    specification: record.specification ?? null,
    sortOrder: record.sortOrder,
  };
}

export function toAdminListingFurnishingDto(
  record: ListingFurnishingWithItem
): AdminListingFurnishingDto {
  return {
    ...toPublicListingFurnishingDto(record),
    allowedUnits: [...record.item.allowedUnits],
    defaultUnit: record.item.defaultUnit,
    isItemActive: record.item.isActive,
    internalNotes: record.internalNotes ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
