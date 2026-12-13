import {
  PropertyType,
  ConfigurationTypology,
  FurnishingStatus,
  FacingDirection,
  FloorCategory,
  PossessionStatus,
  ResaleLifecycleStatus,
  ResaleVerificationStatus,
  ListingPartyType,
  ProjectMediaCategory,
} from '../entities/resaleEntities';
import { BoundedLocationDto, PublicProjectAmenityDto } from '../dto/projectDto';
import type {
  AdminListingFurnishingDto,
  PublicListingFurnishingDto,
} from '../../furnishings/dto';
import type { LegacyListingWarningCode } from '../../properties/canonicalContract';

export interface BoundedResaleProjectDto {
  id: string;
  name: string;
  slug: string;
  location?: BoundedLocationDto | null;
  developerName?: string | null;
  developerSlug?: string | null;
  status?: string | null;
  shortDescription?: string | null;
  reraVerified?: boolean;
  featuredImageUrl?: string | null;
  bhkSummary?: string | number[] | null;
  startingPrice?: number | null;
  amenities?: PublicProjectAmenityDto[];
}

export interface PublicResaleListingMediaDto {
  id: string;
  mediaType: string;
  category: ProjectMediaCategory;
  url: string;
  altText?: string | null;
  caption?: string | null;
  sortOrder: number;
  isFeatured: boolean;
}

export interface PublicResaleListingAmenityDto {
  id: string;
  name: string;
  slug: string;
  category: string;
  icon?: string | null;
}

export interface PublicResaleListingPartyDto {
  type: ListingPartyType;
  label: string; // "Owner Listed" or "Listing Partner"
}

export interface PublicResaleListingDto {
  id: string;
  slug?: string | null;
  project?: BoundedResaleProjectDto | null;
  projectConfigurationId?: string | null;
  location?: BoundedLocationDto | null;
  customLocalityDisplay?: string | null;
  customProjectDisplay?: string | null;
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  configuration?: string | null;
  bedroomCount?: number | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
  askingPrice: number; // Total asking price only. NO per-sqft calculation.
  furnishing?: FurnishingStatus | null;
  facing?: FacingDirection | null;
  floorCategory?: FloorCategory | null; // Coarse: GROUND_FLOOR, LOWER_FLOOR, MID_FLOOR, HIGHER_FLOOR, HIGH_FLOOR
  possession?: PossessionStatus | null;
  possessionDate?: string | null;
  description?: string | null;
  // Migration 0021 Public Structural Specifications (nullable; 0 and false preserved distinctly from null)
  headline?: string | null;
  bathroomCount?: number | null;
  balconyCount?: number | null;
  coveredParking?: number | null;
  openParking?: number | null;
  propertyAgeYears?: number | null;
  totalFloors?: number | null;
  isCornerPlot?: boolean | null;
  listingParty: PublicResaleListingPartyDto;
  isVerified: boolean;
  verifiedAt?: string | null;
  media: PublicResaleListingMediaDto[];
  amenities: PublicResaleListingAmenityDto[];
  furnishings?: PublicListingFurnishingDto[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminLinkedProjectConfigurationDto {
  id: string;
  name: string | null;
  bhk: number | null;
  typology: ConfigurationTypology;
}

export interface AdminResaleListingDto extends PublicResaleListingDto {
  projectId?: string | null;
  projectConfiguration?: AdminLinkedProjectConfigurationDto | null;
  locationId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geometry?: string | null;
  listingPartyType: ListingPartyType;
  listingPartyDisplayName?: string | null;
  contactAccessGranted?: boolean;
  ownerName?: string | null;
  ownerPhone?: string | null;
  ownerEmail?: string | null;
  brokerName?: string | null;
  brokerPhone?: string | null;
  brokerEmail?: string | null;
  privatePhone?: string | null;
  privateEmail?: string | null;
  internalNotes?: string | null;
  source?: string | null;
  crmId?: string | null;
  lifecycleStatus: ResaleLifecycleStatus;
  verificationStatus: ResaleVerificationStatus;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  furnishings?: AdminListingFurnishingDto[];
  legacyWarnings?: LegacyListingWarningCode[];
}
