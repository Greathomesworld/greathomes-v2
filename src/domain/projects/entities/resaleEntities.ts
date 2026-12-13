import { PropertyType, ProjectMediaCategory } from '../entities';
import type { ConfigurationTypology } from '../typology';
export type { PropertyType, ProjectMediaCategory, ConfigurationTypology };

export type ListingPartyType = 'OWNER' | 'LISTING_PARTNER';

export type ResaleLifecycleStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'PAUSED'
  | 'SOLD_RENTED'
  | 'ARCHIVED';

export type ResaleVerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export type FurnishingStatus = 'UNFURNISHED' | 'SEMI_FURNISHED' | 'FULLY_FURNISHED';

export type FacingDirection =
  | 'NORTH'
  | 'SOUTH'
  | 'EAST'
  | 'WEST'
  | 'NORTH_EAST'
  | 'NORTH_WEST'
  | 'SOUTH_EAST'
  | 'SOUTH_WEST'
  | 'UNKNOWN';

export type FloorCategory =
  | 'GROUND_FLOOR'
  | 'LOWER_FLOOR'
  | 'MID_FLOOR'
  | 'HIGHER_FLOOR'
  | 'HIGH_FLOOR';

export type PossessionStatus = 'READY' | 'UNDER_CONSTRUCTION' | 'OCCUPIED' | 'AVAILABLE_FROM_DATE';

export interface ResaleListingAmenity {
  id: string;
  resaleListingId: string;
  amenityId: string;
}

export interface ResaleListingMedia {
  id: string;
  resaleListingId: string;
  mediaType: string;
  category: ProjectMediaCategory;
  url: string;
  altText?: string | null;
  caption?: string | null;
  sortOrder: number;
  isFeatured: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ResaleListing {
  id: string;
  slug?: string | null;
  projectId?: string | null; // Nullable project reference
  projectConfigurationId?: string | null; // Nullable UUID linked to project_configurations(project_id, id)
  locationId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geometry?: string | null;
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  configuration?: string | null; // e.g. "3 BHK", "2.5 BHK", "Studio", nullable for PLOT
  bedroomCount?: number | null; // Half-step numeric(4,1) in [1.0, 99.5], NULL for STUDIO and PLOT
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
  askingPrice: number; // TOTAL ASKING PRICE ONLY
  furnishing?: FurnishingStatus | null;
  facing: FacingDirection;
  floorCategory?: FloorCategory | null;
  possession: PossessionStatus;
  possessionDate?: Date | null;
  description?: string | null;
  customLocalityDisplay?: string | null;
  customProjectDisplay?: string | null;

  // Migration 0021 Structural Specifications (Admin / Domain)
  bathroomCount?: number | null;
  balconyCount?: number | null;
  coveredParking?: number | null;
  openParking?: number | null;
  propertyAgeYears?: number | null;
  totalFloors?: number | null;
  isCornerPlot?: boolean | null;
  headline?: string | null;

  // Listing Party Model (Private operational fields)
  listingPartyType: ListingPartyType;
  listingPartyDisplayName?: string | null;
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

  // Lifecycle & Verification
  lifecycleStatus: ResaleLifecycleStatus;
  verificationStatus: ResaleVerificationStatus;
  verifiedAt?: Date | null;
  verifiedBy?: string | null;

  createdAt: Date;
  updatedAt: Date;
}
