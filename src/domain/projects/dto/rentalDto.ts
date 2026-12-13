import {
  PropertyType,
  ConfigurationTypology,
  FurnishingStatus,
  FacingDirection,
  FloorCategory,
  PossessionStatus,
  RentalLifecycleStatus,
  RentalVerificationStatus,
  ListingPartyType,
  ProjectMediaCategory,
} from '../entities/rentalEntities';
export type {
  PropertyType,
  ConfigurationTypology,
  FurnishingStatus,
  FacingDirection,
  FloorCategory,
  PossessionStatus,
  RentalLifecycleStatus,
  RentalVerificationStatus,
  ListingPartyType,
  ProjectMediaCategory,
};
import { BoundedLocationDto, PublicProjectAmenityDto } from '../dto/projectDto';
import type {
  AdminListingFurnishingDto,
  PublicListingFurnishingDto,
} from '../../furnishings/dto';
import type { LegacyListingWarningCode } from '../../properties/canonicalContract';

export interface BoundedRentalProjectDto {
  id: string;
  name: string;
  slug: string;
  location: BoundedLocationDto | null;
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

export interface BoundedRentalMediaDto {
  id: string;
  category: ProjectMediaCategory;
  url: string;
  altText: string | null;
  caption: string | null;
  sortOrder: number;
  isFeatured: boolean;
}

export interface BoundedRentalAmenityDto {
  id: string;
  name: string;
  slug?: string;
  category: string;
  icon?: string | null;
}

export interface PublicRentalListingDto {
  id: string;
  slug?: string | null;
  projectId: string | null;
  projectConfigurationId?: string | null;
  project: BoundedRentalProjectDto | null;
  location?: BoundedLocationDto | null;
  customLocalityDisplay?: string | null;
  customProjectDisplay?: string | null;
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  configuration?: string | null;
  bedroomCount?: number | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea?: number | null;

  monthlyRent: number;
  maintenance: number | null;
  securityDeposit: number | null;

  furnishing?: FurnishingStatus | null;
  facing?: FacingDirection | null;
  floorCategory?: FloorCategory | null;
  possession?: PossessionStatus | null;
  availabilityDate: string | null;
  leaseDuration: string | null;
  noticePeriod: string | null;
  description: string | null;

  // Migration 0021 Public Structural Specifications (nullable; 0 and false preserved distinctly from null)
  headline?: string | null;
  bathroomCount?: number | null;
  balconyCount?: number | null;
  coveredParking?: number | null;
  openParking?: number | null;
  propertyAgeYears?: number | null;
  totalFloors?: number | null;
  isCornerPlot?: boolean | null;

  listingParty: {
    type: ListingPartyType;
    label: string;
  };

  verificationStatus: RentalVerificationStatus;
  isVerified: boolean;
  verifiedAt: string | null;

  amenities: BoundedRentalAmenityDto[];
  media: BoundedRentalMediaDto[];
  furnishings?: PublicListingFurnishingDto[];

  createdAt: string;
  updatedAt: string;
}

export interface AdminRentalMediaDto extends BoundedRentalMediaDto {
  mediaType?: string;
}

export interface AdminLinkedRentalProjectConfigurationDto {
  id: string;
  name: string | null;
  bhk: number | null;
  typology: ConfigurationTypology;
}

export interface AdminRentalListingDto extends PublicRentalListingDto {
  projectConfiguration?: AdminLinkedRentalProjectConfigurationDto | null;
  locationId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geometry?: string | null;
  lifecycleStatus: RentalLifecycleStatus;
  listingPartyType?: ListingPartyType;
  listingPartyDisplayName?: string | null;
  contactAccessGranted?: boolean;
  internalNotes: string | null;
  source: string | null;
  crmId: string | null;
  verifiedBy: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  ownerEmail: string | null;
  brokerName: string | null;
  brokerPhone: string | null;
  brokerEmail: string | null;
  privatePhone: string | null;
  privateEmail: string | null;
  media: AdminRentalMediaDto[];
  furnishings?: AdminListingFurnishingDto[];
  legacyWarnings?: LegacyListingWarningCode[];
}
