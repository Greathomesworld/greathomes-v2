import { Place, NearbyPlace, PlaceCategory } from '../entities';
import { LatLng } from '../spatial/distance';

export interface NearbyPlaceQuery {
  origin: LatLng;
  radiusKm?: number;
  category?: PlaceCategory | PlaceCategory[];
  limit?: number;
  /** Default true: public queries only return verified places */
  verifiedOnly?: boolean;
  /** Default true: public queries only return OPERATIONAL places */
  operationalOnly?: boolean;
}

export interface PlaceRepository {
  findAll(): Promise<Place[]>;
  findById(id: string): Promise<Place | null>;
  findByCategory(category: PlaceCategory): Promise<Place[]>;
  findNearby(query: NearbyPlaceQuery): Promise<NearbyPlace[]>;
  create(place: Omit<Place, 'id' | 'createdAt' | 'updatedAt'>): Promise<Place>;
  update?(
    id: string,
    patch: Partial<
      Pick<
        Place,
        | 'name'
        | 'category'
        | 'categoryDisplay'
        | 'latitude'
        | 'longitude'
        | 'address'
        | 'locality'
        | 'corridor'
        | 'city'
        | 'isVerified'
        | 'operationalStatus'
        | 'importanceTier'
        | 'sourceProvider'
        | 'externalProviderId'
        | 'lastVerifiedAt'
        | 'dataProvenance'
        | 'coordinatePrecisionStatus'
      >
    >
  ): Promise<Place | null>;
}
