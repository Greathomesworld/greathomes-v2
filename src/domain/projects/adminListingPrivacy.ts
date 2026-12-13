import type { StaffRole } from '../auth/roles';
import { hasAnyCapability } from '../auth/capabilityModel';
import type { AdminResaleListingDto } from './dto/resaleDto';
import type { AdminRentalListingDto } from './dto/rentalDto';
import type { AdminListingFurnishingDto } from '../furnishings/dto';

export type ListingScopeKind = 'RESALE' | 'RENTAL';

/**
 * Determines whether a staff role is permitted to view private owner/partner
 * contact details (phone, email) and restricted internal staff notes on Admin
 * listing detail views.
 *
 * Roles with PII or full listing-management capabilities:
 * - SUPER_ADMIN, ADMIN, PROPERTY_MANAGER, SALES_MANAGER, SALES_EXECUTIVE, SALES
 *
 * Roles restricted from private contacts:
 * - ANALYST, CONTENT_MANAGER, TELECALLER, VERIFICATION_EXECUTIVE
 */
export function canViewListingPrivateContacts(role?: StaffRole | null): boolean {
  if (!role) return false;
  return hasAnyCapability(role, [
    'customer_intelligence.pii',
    'MANAGE_RESALE',
    'MANAGE_RENTAL',
  ]);
}

/**
 * Determines whether a staff role is permitted to view internal staff notes on
 * listing furnishing inventory items.
 */
export function canViewFurnishingInternalNotes(
  role?: StaffRole | null,
  scope?: ListingScopeKind
): boolean {
  if (!role) return false;
  if (scope === 'RESALE') {
    return hasAnyCapability(role, [
      'resale.manageFurnishings',
      'listing.manageFurnishings',
      'MANAGE_RESALE',
    ]);
  }
  if (scope === 'RENTAL') {
    return hasAnyCapability(role, [
      'rental.manageFurnishings',
      'listing.manageFurnishings',
      'MANAGE_RENTAL',
    ]);
  }
  return hasAnyCapability(role, [
    'resale.manageFurnishings',
    'rental.manageFurnishings',
    'listing.manageFurnishings',
    'MANAGE_RESALE',
    'MANAGE_RENTAL',
  ]);
}

/**
 * Explicit allow-list sanitizer for furnishing inventory items.
 * Never spreads raw objects and strips `internalNotes` when unauthorized.
 */
export function scopeAdminFurnishingsForRole(
  items: AdminListingFurnishingDto[] | undefined,
  role?: StaffRole | null,
  scope?: ListingScopeKind
): AdminListingFurnishingDto[] {
  if (!Array.isArray(items)) return [];
  const allowInternal = canViewFurnishingInternalNotes(role, scope);
  return items.map((item) => ({
    id: item.id,
    furnishingItemId: item.furnishingItemId,
    name: item.name,
    slug: item.slug,
    category: item.category,
    icon: item.icon,
    quantity: item.quantity,
    unit: item.unit,
    brand: item.brand ?? null,
    condition: item.condition ?? null,
    specification: item.specification ?? null,
    sortOrder: item.sortOrder,
    allowedUnits: Array.isArray(item.allowedUnits) ? [...item.allowedUnits] : [],
    defaultUnit: item.defaultUnit,
    isItemActive: Boolean(item.isItemActive),
    internalNotes: allowInternal ? (item.internalNotes ?? null) : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }));
}

/**
 * Applies role-based privacy redaction to an AdminResaleListingDto using explicit
 * field mapping (no unsafe raw-entity spreading).
 */
export function scopeAdminResaleDtoForRole(
  dto: AdminResaleListingDto,
  role?: StaffRole | null
): AdminResaleListingDto {
  const allowContacts = canViewListingPrivateContacts(role);
  const scopedFurnishings = scopeAdminFurnishingsForRole(dto.furnishings, role, 'RESALE');

  return {
    id: dto.id,
    slug: dto.slug ?? null,
    project: dto.project ?? null,
    projectId: dto.projectId ?? null,
    projectConfigurationId: dto.projectConfigurationId ?? null,
    projectConfiguration: dto.projectConfiguration ?? null,
    location: dto.location ?? null,
    locationId: dto.locationId ?? null,
    latitude: dto.latitude ?? null,
    longitude: dto.longitude ?? null,
    geometry: dto.geometry ?? null,
    customLocalityDisplay: dto.customLocalityDisplay ?? null,
    customProjectDisplay: dto.customProjectDisplay ?? null,
    propertyType: dto.propertyType,
    typology: dto.typology,
    configuration: dto.configuration ?? null,
    bedroomCount: dto.bedroomCount ?? null,
    carpetArea: dto.carpetArea ?? null,
    builtUpArea: dto.builtUpArea ?? null,
    superBuiltUpArea: dto.superBuiltUpArea ?? null,
    plotArea: dto.plotArea ?? null,
    askingPrice: dto.askingPrice,
    furnishing: dto.furnishing ?? null,
    facing: dto.facing,
    floorCategory: dto.floorCategory ?? null,
    possession: dto.possession,
    possessionDate: dto.possessionDate ?? null,
    description: dto.description ?? null,
    listingParty: {
      type: dto.listingParty.type,
      label: dto.listingParty.label,
    },
    listingPartyType: dto.listingPartyType,
    listingPartyDisplayName: dto.listingPartyDisplayName ?? null,
    contactAccessGranted: allowContacts,
    ownerName: allowContacts ? (dto.ownerName ?? null) : null,
    ownerPhone: allowContacts ? (dto.ownerPhone ?? null) : null,
    ownerEmail: allowContacts ? (dto.ownerEmail ?? null) : null,
    brokerName: allowContacts ? (dto.brokerName ?? null) : null,
    brokerPhone: allowContacts ? (dto.brokerPhone ?? null) : null,
    brokerEmail: allowContacts ? (dto.brokerEmail ?? null) : null,
    privatePhone: allowContacts ? (dto.privatePhone ?? null) : null,
    privateEmail: allowContacts ? (dto.privateEmail ?? null) : null,
    internalNotes: allowContacts ? (dto.internalNotes ?? null) : null,
    source: allowContacts ? (dto.source ?? null) : null,
    crmId: allowContacts ? (dto.crmId ?? null) : null,
    lifecycleStatus: dto.lifecycleStatus,
    verificationStatus: dto.verificationStatus,
    isVerified: dto.isVerified,
    verifiedAt: dto.verifiedAt ?? null,
    verifiedBy: dto.verifiedBy ?? null,
    media: Array.isArray(dto.media) ? dto.media.map((m) => ({
      id: m.id,
      mediaType: m.mediaType,
      category: m.category,
      url: m.url,
      altText: m.altText ?? null,
      caption: m.caption ?? null,
      sortOrder: m.sortOrder,
      isFeatured: m.isFeatured,
    })) : [],
    amenities: Array.isArray(dto.amenities) ? dto.amenities.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug,
      category: a.category,
      icon: a.icon ?? null,
    })) : [],
    furnishings: scopedFurnishings,
    legacyWarnings: Array.isArray(dto.legacyWarnings) ? [...dto.legacyWarnings] : [],
    bathroomCount: dto.bathroomCount ?? null,
    balconyCount: dto.balconyCount ?? null,
    coveredParking: dto.coveredParking ?? null,
    openParking: dto.openParking ?? null,
    propertyAgeYears: dto.propertyAgeYears ?? null,
    totalFloors: dto.totalFloors ?? null,
    isCornerPlot: dto.isCornerPlot ?? null,
    headline: dto.headline ?? null,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

/**
 * Applies role-based privacy redaction to an AdminRentalListingDto using explicit
 * field mapping (no unsafe raw-entity spreading).
 */
export function scopeAdminRentalDtoForRole(
  dto: AdminRentalListingDto,
  role?: StaffRole | null
): AdminRentalListingDto {
  const allowContacts = canViewListingPrivateContacts(role);
  const scopedFurnishings = scopeAdminFurnishingsForRole(dto.furnishings, role, 'RENTAL');

  return {
    id: dto.id,
    slug: dto.slug ?? null,
    projectId: dto.projectId ?? null,
    project: dto.project ?? null,
    projectConfigurationId: dto.projectConfigurationId ?? null,
    projectConfiguration: dto.projectConfiguration ?? null,
    location: dto.location ?? null,
    locationId: dto.locationId ?? null,
    latitude: dto.latitude ?? null,
    longitude: dto.longitude ?? null,
    geometry: dto.geometry ?? null,
    customLocalityDisplay: dto.customLocalityDisplay ?? null,
    customProjectDisplay: dto.customProjectDisplay ?? null,
    propertyType: dto.propertyType,
    typology: dto.typology,
    configuration: dto.configuration ?? null,
    bedroomCount: dto.bedroomCount ?? null,
    carpetArea: dto.carpetArea ?? null,
    builtUpArea: dto.builtUpArea ?? null,
    superBuiltUpArea: dto.superBuiltUpArea ?? null,
    plotArea: dto.plotArea ?? null,
    monthlyRent: dto.monthlyRent,
    maintenance: dto.maintenance ?? null,
    securityDeposit: dto.securityDeposit ?? null,
    furnishing: dto.furnishing ?? null,
    facing: dto.facing,
    floorCategory: dto.floorCategory ?? null,
    possession: dto.possession,
    availabilityDate: dto.availabilityDate ?? null,
    leaseDuration: dto.leaseDuration ?? null,
    noticePeriod: dto.noticePeriod ?? null,
    description: dto.description ?? null,
    listingParty: {
      type: dto.listingParty.type,
      label: dto.listingParty.label,
    },
    listingPartyType: dto.listingPartyType ?? dto.listingParty.type,
    listingPartyDisplayName: dto.listingPartyDisplayName ?? null,
    contactAccessGranted: allowContacts,
    lifecycleStatus: dto.lifecycleStatus,
    verificationStatus: dto.verificationStatus,
    isVerified: dto.isVerified,
    verifiedAt: dto.verifiedAt ?? null,
    verifiedBy: dto.verifiedBy ?? null,
    ownerName: allowContacts ? (dto.ownerName ?? null) : null,
    ownerPhone: allowContacts ? (dto.ownerPhone ?? null) : null,
    ownerEmail: allowContacts ? (dto.ownerEmail ?? null) : null,
    brokerName: allowContacts ? (dto.brokerName ?? null) : null,
    brokerPhone: allowContacts ? (dto.brokerPhone ?? null) : null,
    brokerEmail: allowContacts ? (dto.brokerEmail ?? null) : null,
    privatePhone: allowContacts ? (dto.privatePhone ?? null) : null,
    privateEmail: allowContacts ? (dto.privateEmail ?? null) : null,
    internalNotes: allowContacts ? (dto.internalNotes ?? null) : null,
    source: allowContacts ? (dto.source ?? null) : null,
    crmId: allowContacts ? (dto.crmId ?? null) : null,
    amenities: Array.isArray(dto.amenities) ? dto.amenities.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug,
      category: a.category,
      icon: a.icon ?? null,
    })) : [],
    media: Array.isArray(dto.media) ? dto.media.map((m) => ({
      id: m.id,
      mediaType: m.mediaType ?? 'IMAGE',
      category: m.category,
      url: m.url,
      altText: m.altText ?? null,
      caption: m.caption ?? null,
      sortOrder: m.sortOrder,
      isFeatured: m.isFeatured,
    })) : [],
    furnishings: scopedFurnishings,
    legacyWarnings: Array.isArray(dto.legacyWarnings) ? [...dto.legacyWarnings] : [],
    bathroomCount: dto.bathroomCount ?? null,
    balconyCount: dto.balconyCount ?? null,
    coveredParking: dto.coveredParking ?? null,
    openParking: dto.openParking ?? null,
    propertyAgeYears: dto.propertyAgeYears ?? null,
    totalFloors: dto.totalFloors ?? null,
    isCornerPlot: dto.isCornerPlot ?? null,
    headline: dto.headline ?? null,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}
