import { PublicResaleListingDto } from '../dto/resaleDto';
import { PublicRentalListingDto } from '../dto/rentalDto';
import type { PublicListingFurnishingDto } from '../../furnishings/dto';
import {
  formatIndianPrice,
  formatArea,
  formatPropertyType,
} from '@/src/components/discovery/formatters';
import { formatProjectLocationShortLabel } from './projectLocationViewModel';
import { formatLocationWithCity } from '@/src/domain/seo/metadataBuilder';
import {
  ConfigurationTypology,
  formatTypologyLabel,
  resolveConfigurationTypology,
} from '../typology';
import {
  formatIndianDateDisplay,
  formatPossessionOrAvailability,
  formatPublicFacingLabel,
  formatPublicFloorBandLabel,
  formatPublicFurnishingStatusLabel,
  formatPublicProjectStatusLabel,
  formatTriStateBoolean,
  formatZeroAwareIntegerSpec,
  groupPublicFurnishingsByCategory,
  resolvePublicListingTitle,
  resolveSeparateAmenityGroups,
  sanitizePublicListingFurnishingDto,
  type GroupedPublicFurnishingCategory,
} from '../formatters/publicPropertyFormatters';
import { getEligibleAmenities } from './projectSectionEligibility';

export { resolveSeparateAmenityGroups };

export interface PropertyDetailLocationViewModel {
  id: string;
  name: string;
  slug: string;
  url: string;
}

export interface PropertyDetailProjectViewModel {
  id: string;
  name: string;
  slug: string;
  url: string;
  locationName: string | null;
  locationSlug: string | null;
  developerName: string | null;
  developerSlug: string | null;
  status: string | null;
  statusDisplay: string | null;
  shortDescription: string | null;
  reraVerified: boolean;
  featuredImageUrl: string | null;
  bhkSummary: string | null;
  startingPriceDisplay: string | null;
}

export interface PropertyDetailMediaViewModel {
  id: string;
  url: string;
  altText: string;
  caption: string | null;
  sortOrder: number;
  isFeatured: boolean;
  mediaType?: 'IMAGE' | 'VIDEO' | string;
  category?: string | null;
}

export interface PropertyDetailAmenityViewModel {
  id: string;
  name: string;
  slug?: string;
  category: string;
  icon?: string | null;
  isFeatured?: boolean;
  sortOrder?: number;
}

export interface PropertyStructuralSpecsViewModel {
  headline: string | null;
  structuredTitle: string;
  bathroomCount: number | null;
  bathroomCountDisplay: string | null;
  balconyCount: number | null;
  balconyCountDisplay: string | null;
  coveredParking: number | null;
  coveredParkingDisplay: string | null;
  openParking: number | null;
  openParkingDisplay: string | null;
  propertyAgeYears: number | null;
  propertyAgeDisplay: string | null;
  totalFloors: number | null;
  totalFloorsDisplay: string | null;
  isCornerPlot: boolean | null;
  isCornerPlotDisplay: 'Yes' | 'No' | null;
}

/**
 * ResaleListingDetailViewModel
 *
 * Dedicated public presentation view model for Resale Listing Detail Pages (/buy/[slug]).
 * Contains strictly verified public facts.
 * NEVER contains private operational fields, phone numbers, emails, CRM notes,
 * furnishing internalNotes, or derived price/sq.ft. metrics.
 */
export interface ResaleListingDetailViewModel extends PropertyStructuralSpecsViewModel {
  mode: 'RESALE';
  id: string;
  slug: string;
  canonicalUrl: string;
  title: string;
  propertyType: string;
  propertyTypeDisplay: string;
  typology?: ConfigurationTypology;
  typologyDisplay?: string;
  projectConfigurationId?: string | null;
  configuration: string | null;
  bedroomCount: number | null;
  carpetArea: number | null;
  carpetAreaDisplay: string | null;
  builtUpArea: number | null;
  builtUpAreaDisplay: string | null;
  superBuiltUpArea: number | null;
  superBuiltUpAreaDisplay: string | null;
  plotArea: number | null;
  plotAreaDisplay: string | null;
  primaryAreaLabel: 'Plot Area' | 'Carpet Area' | 'Built-up Area' | 'Super Built-up Area' | null;
  primaryAreaDisplay: string | null;
  askingPrice: number;
  formattedAskingPrice: string;
  furnishing: string | null;
  furnishingDisplay: string | null;
  facing: string | null;
  facingDisplay: string | null;
  floorCategory: string | null;
  floorCategoryDisplay: string | null;
  possession: string | null;
  possessionDisplay: string | null;
  possessionDate: string | null;
  possessionDateDisplay: string | null;
  description: string | null;
  customLocalityDisplay: string | null;
  customProjectDisplay: string | null;
  listingPartyLabel: string;
  isVerified: boolean;
  verifiedAt: string | null;
  location: PropertyDetailLocationViewModel | null;
  locationDisplay: string;
  project: PropertyDetailProjectViewModel | null;
  media: PropertyDetailMediaViewModel[];
  amenities: PropertyDetailAmenityViewModel[];
  projectAmenities: PropertyDetailAmenityViewModel[];
  furnishings: PublicListingFurnishingDto[];
  groupedFurnishings: GroupedPublicFurnishingCategory[];
  createdAt: string;
  updatedAt: string;
}

/**
 * RentalListingDetailViewModel
 *
 * Dedicated public presentation view model for Rental Listing Detail Pages (/rent/[slug]).
 * Contains strictly verified public facts.
 * NEVER contains private operational fields, phone numbers, emails, CRM notes,
 * furnishing internalNotes, or derived rent/sq.ft. metrics.
 */
export interface RentalListingDetailViewModel extends PropertyStructuralSpecsViewModel {
  mode: 'RENTAL';
  id: string;
  slug: string;
  canonicalUrl: string;
  title: string;
  propertyType: string;
  propertyTypeDisplay: string;
  typology?: ConfigurationTypology;
  typologyDisplay?: string;
  projectConfigurationId?: string | null;
  configuration: string | null;
  bedroomCount: number | null;
  carpetArea: number | null;
  carpetAreaDisplay: string | null;
  builtUpArea: number | null;
  builtUpAreaDisplay: string | null;
  superBuiltUpArea: number | null;
  superBuiltUpAreaDisplay: string | null;
  plotArea: number | null;
  plotAreaDisplay: string | null;
  primaryAreaLabel: 'Plot Area' | 'Carpet Area' | 'Built-up Area' | 'Super Built-up Area' | null;
  primaryAreaDisplay: string | null;
  monthlyRent: number;
  formattedMonthlyRent: string;
  maintenance: number | null;
  formattedMaintenance: string | null;
  securityDeposit: number | null;
  formattedSecurityDeposit: string | null;
  furnishing: string | null;
  furnishingDisplay: string | null;
  facing: string | null;
  facingDisplay: string | null;
  floorCategory: string | null;
  floorCategoryDisplay: string | null;
  possession: string | null;
  possessionDisplay: string | null;
  availabilityDate: string | null;
  availabilityDateDisplay: string | null;
  leaseDuration: string | null;
  noticePeriod: string | null;
  description: string | null;
  customLocalityDisplay: string | null;
  customProjectDisplay: string | null;
  listingPartyLabel: string;
  isVerified: boolean;
  verifiedAt: string | null;
  location: PropertyDetailLocationViewModel | null;
  locationDisplay: string;
  project: PropertyDetailProjectViewModel | null;
  media: PropertyDetailMediaViewModel[];
  amenities: PropertyDetailAmenityViewModel[];
  projectAmenities: PropertyDetailAmenityViewModel[];
  furnishings: PublicListingFurnishingDto[];
  groupedFurnishings: GroupedPublicFurnishingCategory[];
  createdAt: string;
  updatedAt: string;
}

export type PropertyDetailViewModel =
  | ResaleListingDetailViewModel
  | RentalListingDetailViewModel;

export function formatFacing(facing?: string | null): string | null {
  return formatPublicFacingLabel(facing);
}

export function formatPossession(
  possession?: string | null,
  dateInput?: string | Date | null
): string | null {
  return formatPossessionOrAvailability(possession, dateInput);
}

function resolvePrimaryArea(dto: {
  propertyType?: string | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
}): {
  primaryAreaLabel: 'Plot Area' | 'Carpet Area' | 'Built-up Area' | 'Super Built-up Area' | null;
  primaryAreaDisplay: string | null;
} {
  if (dto.propertyType === 'PLOT' && dto.plotArea && dto.plotArea > 0) {
    return {
      primaryAreaLabel: 'Plot Area',
      primaryAreaDisplay: formatArea(dto.plotArea),
    };
  }
  if (dto.carpetArea && dto.carpetArea > 0) {
    return {
      primaryAreaLabel: 'Carpet Area',
      primaryAreaDisplay: formatArea(dto.carpetArea),
    };
  }
  if (dto.builtUpArea && dto.builtUpArea > 0) {
    return {
      primaryAreaLabel: 'Built-up Area',
      primaryAreaDisplay: formatArea(dto.builtUpArea),
    };
  }
  if (dto.superBuiltUpArea && dto.superBuiltUpArea > 0) {
    return {
      primaryAreaLabel: 'Super Built-up Area',
      primaryAreaDisplay: formatArea(dto.superBuiltUpArea),
    };
  }
  if (dto.plotArea && dto.plotArea > 0) {
    return {
      primaryAreaLabel: 'Plot Area',
      primaryAreaDisplay: formatArea(dto.plotArea),
    };
  }
  return {
    primaryAreaLabel: null,
    primaryAreaDisplay: null,
  };
}

function buildStructuralSpecsViewModel(
  dto: {
    propertyType: string;
    typology?: ConfigurationTypology | string | null;
    bedroomCount?: number | null;
    configuration?: string | null;
    plotArea?: number | null;
    project?: { name: string } | null;
    customProjectDisplay?: string | null;
    customLocalityDisplay?: string | null;
    headline?: string | null;
    bathroomCount?: number | null;
    balconyCount?: number | null;
    coveredParking?: number | null;
    openParking?: number | null;
    propertyAgeYears?: number | null;
    totalFloors?: number | null;
    isCornerPlot?: boolean | null;
  },
  resolvedLoc: { name: string } | null
): PropertyStructuralSpecsViewModel & { title: string } {
  const { title, headline, structuredTitle } = resolvePublicListingTitle(dto, resolvedLoc);
  const propType = (dto.propertyType || '').toUpperCase();
  const isPlot = propType === 'PLOT';
  const supportsCornerPlot =
    isPlot || propType === 'VILLA' || propType === 'INDEPENDENT_HOUSE' || dto.isCornerPlot != null;

  const bathroomCount = typeof dto.bathroomCount === 'number' && Number.isFinite(dto.bathroomCount)
    ? dto.bathroomCount
    : null;
  const balconyCount = typeof dto.balconyCount === 'number' && Number.isFinite(dto.balconyCount)
    ? dto.balconyCount
    : null;
  const coveredParking = typeof dto.coveredParking === 'number' && Number.isFinite(dto.coveredParking)
    ? dto.coveredParking
    : null;
  const openParking = typeof dto.openParking === 'number' && Number.isFinite(dto.openParking)
    ? dto.openParking
    : null;
  const propertyAgeYears =
    typeof dto.propertyAgeYears === 'number' && Number.isFinite(dto.propertyAgeYears)
      ? dto.propertyAgeYears
      : null;
  const totalFloors = typeof dto.totalFloors === 'number' && Number.isFinite(dto.totalFloors)
    ? dto.totalFloors
    : null;
  const isCornerPlot = typeof dto.isCornerPlot === 'boolean' ? dto.isCornerPlot : null;

  return {
    title,
    headline,
    structuredTitle,
    bathroomCount,
    bathroomCountDisplay:
      !isPlot || bathroomCount !== null
        ? formatZeroAwareIntegerSpec(bathroomCount, {
            singular: 'Bathroom',
            plural: 'Bathrooms',
          }).text
        : null,
    balconyCount,
    balconyCountDisplay:
      !isPlot || balconyCount !== null
        ? formatZeroAwareIntegerSpec(balconyCount, {
            zeroLabel: '0 Balconies',
            singular: 'Balcony',
            plural: 'Balconies',
          }).text
        : null,
    coveredParking,
    coveredParkingDisplay:
      !isPlot || coveredParking !== null
        ? formatZeroAwareIntegerSpec(coveredParking, {
            zeroLabel: '0 Covered',
            singular: 'Covered Slot',
            plural: 'Covered Slots',
          }).text
        : null,
    openParking,
    openParkingDisplay:
      !isPlot || openParking !== null
        ? formatZeroAwareIntegerSpec(openParking, {
            zeroLabel: '0 Open',
            singular: 'Open Slot',
            plural: 'Open Slots',
          }).text
        : null,
    propertyAgeYears,
    propertyAgeDisplay:
      !isPlot || propertyAgeYears !== null
        ? formatZeroAwareIntegerSpec(propertyAgeYears, {
            zeroLabel: '0 Years (New)',
            singular: 'Year',
            plural: 'Years',
          }).text
        : null,
    totalFloors,
    totalFloorsDisplay:
      !isPlot || totalFloors !== null
        ? formatZeroAwareIntegerSpec(totalFloors, {
            singular: 'Floor',
            plural: 'Floors',
          }).text
        : null,
    isCornerPlot,
    isCornerPlotDisplay: supportsCornerPlot ? formatTriStateBoolean(isCornerPlot).text : null,
  };
}

function buildPublicFurnishingsList(
  furnishings?: PublicListingFurnishingDto[] | null
): {
  furnishings: PublicListingFurnishingDto[];
  groupedFurnishings: GroupedPublicFurnishingCategory[];
} {
  if (!Array.isArray(furnishings) || furnishings.length === 0) {
    return { furnishings: [], groupedFurnishings: [] };
  }
  const safeList = furnishings
    .filter((f): f is PublicListingFurnishingDto => Boolean(f && f.id && f.name))
    .map(sanitizePublicListingFurnishingDto);
  return {
    furnishings: safeList,
    groupedFurnishings: groupPublicFurnishingsByCategory(safeList),
  };
}

function buildPublicProjectAmenitiesList(
  projectAmenities?: ReadonlyArray<{
    id: string;
    name: string;
    slug?: string;
    category: string;
    icon?: string | null;
    isFeatured?: boolean;
    sortOrder?: number;
  }> | null
): PropertyDetailAmenityViewModel[] {
  if (!Array.isArray(projectAmenities) || projectAmenities.length === 0) {
    return [];
  }
  const eligible = getEligibleAmenities(
    projectAmenities
      .filter((a) => Boolean(a && a.id && a.name && a.name.trim()))
      .map((a, idx) => ({
        id: a.id,
        name: a.name,
        slug: a.slug ?? '',
        category: a.category || 'GENERAL',
        icon: a.icon ?? null,
        isFeatured: Boolean(a.isFeatured),
        sortOrder: typeof a.sortOrder === 'number' ? a.sortOrder : idx,
      }))
  );
  return eligible.map((a) => ({
    id: a.id,
    name: a.name,
    slug: a.slug || undefined,
    category: a.category,
    icon: a.icon ?? null,
    isFeatured: Boolean(a.isFeatured),
    sortOrder: a.sortOrder,
  }));
}

export function toResaleListingDetailViewModel(
  dto: PublicResaleListingDto
): ResaleListingDetailViewModel {
  const slug = dto.slug || dto.id;
  const resolvedLoc = dto.location ?? dto.project?.location ?? null;
  const structural = buildStructuralSpecsViewModel(dto, resolvedLoc);

  const location: PropertyDetailLocationViewModel | null = resolvedLoc
    ? {
        id: resolvedLoc.id,
        name: resolvedLoc.name,
        slug: resolvedLoc.slug,
        url: `/locations/${resolvedLoc.slug}`,
      }
    : null;

  const customLocalityDisplay = dto.customLocalityDisplay ?? null;
  const customProjectDisplay = dto.customProjectDisplay ?? null;
  const locationDisplay = location
    ? formatProjectLocationShortLabel(resolvedLoc as any)
    : customLocalityDisplay
      ? formatLocationWithCity(customLocalityDisplay, 'Kolkata')
      : 'Kolkata';
  const { primaryAreaLabel, primaryAreaDisplay } = resolvePrimaryArea(dto);
  const isPlot = dto.propertyType === 'PLOT';
  const typology = resolveConfigurationTypology(dto.typology, dto.propertyType);
  const { furnishings, groupedFurnishings } = buildPublicFurnishingsList(dto.furnishings);

  return {
    mode: 'RESALE',
    id: dto.id,
    slug,
    canonicalUrl: `/buy/${slug}`,
    ...structural,
    propertyType: dto.propertyType,
    propertyTypeDisplay: formatPropertyType(dto.propertyType),
    typology,
    typologyDisplay: formatTypologyLabel(typology),
    projectConfigurationId: dto.projectConfigurationId ?? null,
    configuration: isPlot ? null : dto.configuration ?? null,
    bedroomCount: isPlot ? null : dto.bedroomCount ?? null,
    carpetArea: dto.carpetArea ?? null,
    carpetAreaDisplay: formatArea(dto.carpetArea),
    builtUpArea: dto.builtUpArea ?? null,
    builtUpAreaDisplay: formatArea(dto.builtUpArea),
    superBuiltUpArea: dto.superBuiltUpArea ?? null,
    superBuiltUpAreaDisplay: formatArea(dto.superBuiltUpArea),
    plotArea: dto.plotArea ?? null,
    plotAreaDisplay: formatArea(dto.plotArea),
    primaryAreaLabel,
    primaryAreaDisplay,
    askingPrice: dto.askingPrice,
    formattedAskingPrice: formatIndianPrice(dto.askingPrice),
    furnishing: dto.furnishing ?? null,
    furnishingDisplay: isPlot ? null : formatPublicFurnishingStatusLabel(dto.furnishing),
    facing: dto.facing ?? null,
    facingDisplay: formatPublicFacingLabel(dto.facing),
    floorCategory: dto.floorCategory ?? null,
    floorCategoryDisplay: isPlot ? null : formatPublicFloorBandLabel(dto.floorCategory),
    possession: dto.possession ?? null,
    possessionDisplay: formatPossessionOrAvailability(dto.possession, dto.possessionDate),
    possessionDate: dto.possessionDate ?? null,
    possessionDateDisplay: formatIndianDateDisplay(dto.possessionDate),
    description: dto.description ?? null,
    customLocalityDisplay,
    customProjectDisplay,
    listingPartyLabel: dto.listingParty?.label || 'Property Listing',
    isVerified: dto.isVerified,
    verifiedAt: dto.verifiedAt ?? null,
    location,
    locationDisplay,
    project: dto.project
      ? {
          id: dto.project.id,
          name: dto.project.name,
          slug: dto.project.slug,
          url: `/projects/${dto.project.slug}`,
          locationName: dto.project.location?.name ?? resolvedLoc?.name ?? null,
          locationSlug: dto.project.location?.slug ?? resolvedLoc?.slug ?? null,
          developerName: dto.project.developerName ?? null,
          developerSlug: dto.project.developerSlug ?? null,
          status: dto.project.status ?? null,
          statusDisplay: formatPublicProjectStatusLabel(dto.project.status),
          shortDescription: dto.project.shortDescription ?? null,
          reraVerified: Boolean(dto.project.reraVerified),
          featuredImageUrl: dto.project.featuredImageUrl ?? null,
          bhkSummary: Array.isArray(dto.project.bhkSummary)
            ? dto.project.bhkSummary.length > 0
              ? `${dto.project.bhkSummary.join(' & ')} BHK`
              : null
            : dto.project.bhkSummary ?? null,
          startingPriceDisplay: dto.project.startingPrice
            ? formatIndianPrice(dto.project.startingPrice)
            : null,
        }
      : null,
    media: [...dto.media]
      .sort((a, b) => {
        if (a.isFeatured && !b.isFeatured) return -1;
        if (!a.isFeatured && b.isFeatured) return 1;
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      })
      .map((m) => ({
        id: m.id,
        url: m.url,
        altText: m.altText || `${structural.title} property photo`,
        caption: m.caption ?? null,
        sortOrder: m.sortOrder,
        isFeatured: m.isFeatured,
        mediaType: (m as any).mediaType || 'IMAGE',
        category: (m as any).category ?? null,
      })),
    amenities: dto.amenities.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug ?? undefined,
      category: a.category,
      icon: a.icon ?? null,
    })),
    projectAmenities: buildPublicProjectAmenitiesList(dto.project?.amenities),
    furnishings,
    groupedFurnishings,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export function toRentalListingDetailViewModel(
  dto: PublicRentalListingDto
): RentalListingDetailViewModel {
  const slug = dto.slug || dto.id;
  const resolvedLoc = dto.location ?? dto.project?.location ?? null;
  const structural = buildStructuralSpecsViewModel(dto, resolvedLoc);

  const location: PropertyDetailLocationViewModel | null = resolvedLoc
    ? {
        id: resolvedLoc.id,
        name: resolvedLoc.name,
        slug: resolvedLoc.slug,
        url: `/locations/${resolvedLoc.slug}`,
      }
    : null;

  const customLocalityDisplay = dto.customLocalityDisplay ?? null;
  const customProjectDisplay = dto.customProjectDisplay ?? null;
  const locationDisplay = location
    ? formatProjectLocationShortLabel(resolvedLoc as any)
    : customLocalityDisplay
      ? formatLocationWithCity(customLocalityDisplay, 'Kolkata')
      : 'Kolkata';
  const { primaryAreaLabel, primaryAreaDisplay } = resolvePrimaryArea(dto);
  const isPlot = dto.propertyType === 'PLOT';
  const typology = resolveConfigurationTypology(dto.typology, dto.propertyType);
  const { furnishings, groupedFurnishings } = buildPublicFurnishingsList(dto.furnishings);

  return {
    mode: 'RENTAL',
    id: dto.id,
    slug,
    canonicalUrl: `/rent/${slug}`,
    ...structural,
    propertyType: dto.propertyType,
    propertyTypeDisplay: formatPropertyType(dto.propertyType),
    typology,
    typologyDisplay: formatTypologyLabel(typology),
    projectConfigurationId: dto.projectConfigurationId ?? null,
    configuration: isPlot ? null : dto.configuration ?? null,
    bedroomCount: isPlot ? null : dto.bedroomCount ?? null,
    carpetArea: dto.carpetArea ?? null,
    carpetAreaDisplay: formatArea(dto.carpetArea),
    builtUpArea: dto.builtUpArea ?? null,
    builtUpAreaDisplay: formatArea(dto.builtUpArea),
    superBuiltUpArea: dto.superBuiltUpArea ?? null,
    superBuiltUpAreaDisplay: formatArea(dto.superBuiltUpArea),
    plotArea: dto.plotArea ?? null,
    plotAreaDisplay: formatArea(dto.plotArea),
    primaryAreaLabel,
    primaryAreaDisplay,
    monthlyRent: dto.monthlyRent,
    formattedMonthlyRent: `${formatIndianPrice(dto.monthlyRent)} / month`,
    maintenance:
      typeof dto.maintenance === 'number' && Number.isFinite(dto.maintenance)
        ? dto.maintenance
        : null,
    formattedMaintenance:
      typeof dto.maintenance === 'number' &&
      Number.isFinite(dto.maintenance) &&
      dto.maintenance >= 0
        ? dto.maintenance === 0
          ? '₹0 / month'
          : `${formatIndianPrice(dto.maintenance)} / month`
        : null,
    securityDeposit:
      typeof dto.securityDeposit === 'number' && Number.isFinite(dto.securityDeposit)
        ? dto.securityDeposit
        : null,
    formattedSecurityDeposit:
      typeof dto.securityDeposit === 'number' &&
      Number.isFinite(dto.securityDeposit) &&
      dto.securityDeposit >= 0
        ? dto.securityDeposit === 0
          ? '₹0'
          : formatIndianPrice(dto.securityDeposit)
        : null,
    furnishing: dto.furnishing ?? null,
    furnishingDisplay: isPlot ? null : formatPublicFurnishingStatusLabel(dto.furnishing),
    facing: dto.facing ?? null,
    facingDisplay: formatPublicFacingLabel(dto.facing),
    floorCategory: dto.floorCategory ?? null,
    floorCategoryDisplay: isPlot ? null : formatPublicFloorBandLabel(dto.floorCategory),
    possession: dto.possession ?? null,
    possessionDisplay: formatPossessionOrAvailability(dto.possession, dto.availabilityDate),
    availabilityDate: dto.availabilityDate ?? null,
    availabilityDateDisplay: formatIndianDateDisplay(dto.availabilityDate),
    leaseDuration: dto.leaseDuration ?? null,
    noticePeriod: dto.noticePeriod ?? null,
    description: dto.description ?? null,
    customLocalityDisplay,
    customProjectDisplay,
    listingPartyLabel: dto.listingParty?.label || 'Property Listing',
    isVerified: dto.isVerified,
    verifiedAt: dto.verifiedAt ?? null,
    location,
    locationDisplay,
    project: dto.project
      ? {
          id: dto.project.id,
          name: dto.project.name,
          slug: dto.project.slug,
          url: `/projects/${dto.project.slug}`,
          locationName: dto.project.location?.name ?? resolvedLoc?.name ?? null,
          locationSlug: dto.project.location?.slug ?? resolvedLoc?.slug ?? null,
          developerName: dto.project.developerName ?? null,
          developerSlug: dto.project.developerSlug ?? null,
          status: dto.project.status ?? null,
          statusDisplay: formatPublicProjectStatusLabel(dto.project.status),
          shortDescription: dto.project.shortDescription ?? null,
          reraVerified: Boolean(dto.project.reraVerified),
          featuredImageUrl: dto.project.featuredImageUrl ?? null,
          bhkSummary: Array.isArray(dto.project.bhkSummary)
            ? dto.project.bhkSummary.length > 0
              ? `${dto.project.bhkSummary.join(' & ')} BHK`
              : null
            : dto.project.bhkSummary ?? null,
          startingPriceDisplay: dto.project.startingPrice
            ? formatIndianPrice(dto.project.startingPrice)
            : null,
        }
      : null,
    media: [...dto.media]
      .sort((a, b) => {
        if (a.isFeatured && !b.isFeatured) return -1;
        if (!a.isFeatured && b.isFeatured) return 1;
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      })
      .map((m) => ({
        id: m.id,
        url: m.url,
        altText: m.altText || `${structural.title} rental property photo`,
        caption: m.caption ?? null,
        sortOrder: m.sortOrder,
        isFeatured: m.isFeatured,
        mediaType: (m as any).mediaType || 'IMAGE',
        category: (m as any).category ?? null,
      })),
    amenities: dto.amenities.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug ?? undefined,
      category: a.category,
      icon: a.icon ?? null,
    })),
    projectAmenities: buildPublicProjectAmenitiesList(dto.project?.amenities),
    furnishings,
    groupedFurnishings,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export const mapResaleDtoToDetailViewModel = toResaleListingDetailViewModel;
export const mapRentalDtoToDetailViewModel = toRentalListingDetailViewModel;
