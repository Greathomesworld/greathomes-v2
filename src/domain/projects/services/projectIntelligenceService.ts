import {
  Project,
  ProjectConfiguration,
  ProjectMedia,
  ProjectRera,
  Amenity,
  ProjectFaq,
  ProjectStatus,
  ProjectLifecycleStatus,
  PropertyType,
  PriceBasis,
  ReraStatus,
  ProjectSeo,
  ProjectConsideration,
  ConsiderationSection,
  ConfigurationTypology,
} from "../entities";
import {
  CONFIGURATION_TYPOLOGIES,
  formatStructuredTypologyDisplay,
  mapProjectPropertyTypeToDefaultTypology,
  parseConfigurationTypology,
  resolveConfigurationTypology,
  validateAreaHierarchy,
  validateBhk,
} from "../typology";
import {
  ProjectRepository,
  ProjectConfigurationRepository,
  ProjectMediaRepository,
  ProjectReraRepository,
  AmenityRepository,
  ProjectFaqRepository,
  ProjectSeoRepository,
  ProjectConsiderationRepository,
  ProjectFilterOptions,
  ProjectEnquiryContext,
} from "../../repositories/projectRepository";
import { DeveloperRepository } from "../../repositories/developerRepository";
import { LocationRepository } from "../../repositories/locationRepository";
import { Location } from "../../locations/entities";
import {
  PublicProjectDto,
  PublicProjectConfigurationDto,
  PublicProjectPricingSummary,
  toPublicProjectDto,
  deriveProjectPricingSummary,
  calculateEffectivePricePerSqft,
  ValidationError,
} from "../dto/projectDto";
import { resolveReraAuthority } from "../reraAuthority";
import { normalizeMediaPublicUrl } from "@/src/lib/mediaUtils";
import {
  parseIndianCurrencyPrice,
  parsePositiveAreaSqft,
  isConfigurationPriceOnRequest,
  comparePricesWithPorLast,
} from "@/src/lib/priceUtils";
import type { NewBookingAvailabilityRepository } from "../repositories/newBookingRepository";
import {
  isValidConfigurationAvailabilityStatus,
  type ConfigurationAvailabilityStatus,
  type ProjectConfigurationAvailability,
} from "../dto/newBookingDto";

export { ValidationError };

export class UnauthorizedError extends Error {
  status = 403;
  statusCode = 403;
  constructor(message = "Forbidden: Insufficient permissions for this operation") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class DuplicateSlugError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateSlugError";
  }
}

export class DuplicateConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateConfigurationError";
  }
}

export interface CreateProjectInput {
  developerId: string;
  locationId: string;
  name: string;
  slug: string;
  shortDescription?: string | null;
  description?: string | null;
  status: ProjectStatus;
  lifecycleStatus?: ProjectLifecycleStatus;
  propertyType: PropertyType;
  startingPrice?: number;
  priceOnRequest?: boolean;
  projectArea?: string | null;
  towerCount?: number | null;
  totalUnits?: number | null;
  floors?: string | null;
  possession?: string | null;
  possessionDate?: Date | string | null;
  featured?: boolean;
  isPublished?: boolean;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinateSource?: Project['coordinateSource'];
  coordinateVerificationStatus?: Project['coordinateVerificationStatus'];
  coordinateNotes?: string | null;
  reraStatus?: ReraStatus;
  reraRegistrationNumber?: string;
  reraAuthority?: string;
}

export interface UpdateProjectInput {
  developerId?: string;
  locationId?: string;
  name?: string;
  slug?: string;
  shortDescription?: string | null;
  description?: string | null;
  status?: ProjectStatus;
  lifecycleStatus?: ProjectLifecycleStatus;
  propertyType?: PropertyType;
  startingPrice?: number;
  priceOnRequest?: boolean;
  projectArea?: string | null;
  towerCount?: number | null;
  totalUnits?: number | null;
  floors?: string | null;
  possession?: string | null;
  possessionDate?: Date | string | null;
  featured?: boolean;
  isPublished?: boolean;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinateSource?: Project['coordinateSource'];
  coordinateVerificationStatus?: Project['coordinateVerificationStatus'];
  coordinateNotes?: string | null;
  reraStatus?: ReraStatus;
  reraRegistrationNumber?: string;
  reraAuthority?: string;
}

export interface CreateConfigurationInput {
  name?: string | null;
  bedroomCount?: number | string | null;
  typology?: ConfigurationTypology | string | null;
  carpetArea?: number | string | null;
  builtUpArea?: number | string | null;
  superBuiltUpArea?: number | string | null;
  price?: number | string | null;
  priceBasis: PriceBasis;
  priceOnRequest?: boolean;
  floorPlanMediaId?: string | null;
  availability?: string;
  availabilityInternalNotes?: string | null;
}

export interface UpdateConfigurationInput {
  name?: string | null;
  bedroomCount?: number | string | null;
  typology?: ConfigurationTypology | string | null;
  carpetArea?: number | string | null;
  builtUpArea?: number | string | null;
  superBuiltUpArea?: number | string | null;
  price?: number | string | null;
  clearPrice?: boolean;
  priceBasis?: PriceBasis;
  priceOnRequest?: boolean;
  availability?: string;
  availabilityInternalNotes?: string | null;
}

export interface ProjectFaqWithProject {
  id: string;
  projectId: string;
  projectName: string;
  projectSlug: string;
  developerName?: string | null;
  developerId?: string | null;
  locationName?: string | null;
  question: string;
  answer: string;
  sortOrder: number;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectListOptions {
  page?: number;
  limit?: number;
  search?: string;
  status?: ProjectStatus;
  lifecycleStatus?: ProjectLifecycleStatus;
  developerId?: string;
  locationId?: string;
  propertyType?: PropertyType;
  featured?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort?: string; // 'name:asc' | 'name:desc' | 'price:asc' | 'price:desc' | 'createdAt:desc' | 'createdAt:asc'
}

const VALID_PROPERTY_TYPES: PropertyType[] = [
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'PLOT',
  'DUPLEX',
  'PENTHOUSE',
];

const VALID_PROJECT_STATUSES: ProjectStatus[] = [
  'UPCOMING',
  'NEW_LAUNCH',
  'UNDER_CONSTRUCTION',
  'READY_TO_MOVE',
  'COMPLETED',
  'SOLD_OUT',
];

const VALID_PRICE_BASES: PriceBasis[] = [
  'CARPET_AREA',
  'BUILT_UP_AREA',
  'SUPER_BUILT_UP_AREA',
];

export class ProjectIntelligenceService {
  private seoRepository: ProjectSeoRepository;
  private considerationRepository: ProjectConsiderationRepository;
  private availabilityRepository?: NewBookingAvailabilityRepository;

  constructor(
    private projectRepository: ProjectRepository,
    private configurationRepository: ProjectConfigurationRepository,
    private mediaRepository: ProjectMediaRepository,
    private reraRepository: ProjectReraRepository,
    private amenityRepository: AmenityRepository,
    private faqRepository: ProjectFaqRepository,
    private developerRepository: DeveloperRepository,
    private locationRepository: LocationRepository,
    seoRepository?: ProjectSeoRepository,
    considerationRepository?: ProjectConsiderationRepository,
    availabilityRepository?: NewBookingAvailabilityRepository
  ) {
    this.availabilityRepository = availabilityRepository;
    this.seoRepository = seoRepository || {
      findByProjectId: async () => null,
      upsert: async (seo: any) => ({
        id: 'mock-seo-id',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...seo,
      }),
    };
    this.considerationRepository = considerationRepository || {
      findByProjectId: async () => [],
      findByProjectIds: async () => [],
      findById: async () => null,
      create: async (data: any) => ({ ...data, id: 'mock-id', createdAt: new Date(), updatedAt: new Date() }),
      update: async () => null,
      delete: async () => true,
      reorder: async () => {},
    };

    const configRepoWithMedia = this.configurationRepository as unknown as {
      setMediaRepository?: (mediaRepo: ProjectMediaRepository) => void;
    };
    if (typeof configRepoWithMedia.setMediaRepository === 'function') {
      configRepoWithMedia.setMediaRepository(this.mediaRepository);
    }
  }

  /**
   * Validates common project attributes.
   */
  private async validateProjectInput(
    data: CreateProjectInput | UpdateProjectInput,
    isUpdate = false,
    currentId?: string
  ): Promise<void> {
    if (!isUpdate || data.name !== undefined) {
      if (!data.name || typeof data.name !== 'string' || data.name.trim().length === 0) {
        throw new ValidationError("Project name is required and cannot be empty.");
      }
    }

    if (!isUpdate || data.slug !== undefined) {
      if (!data.slug || typeof data.slug !== 'string') {
        throw new ValidationError("Slug is required.");
      }
      const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
      if (!slugRegex.test(data.slug)) {
        throw new ValidationError(
          "Invalid slug format. Must be lowercase alphanumeric words separated by single hyphens."
        );
      }

      const existingProject = await this.projectRepository.findBySlug(data.slug);
      if (existingProject && (!isUpdate || existingProject.id !== currentId)) {
        throw new DuplicateSlugError(`A project with slug '${data.slug}' already exists.`);
      }
    }

    if (!isUpdate || data.propertyType !== undefined) {
      if (!data.propertyType || !VALID_PROPERTY_TYPES.includes(data.propertyType)) {
        throw new ValidationError(
          `Invalid property type. Must be one of: ${VALID_PROPERTY_TYPES.join(', ')}`
        );
      }
    }

    if (!isUpdate || data.status !== undefined) {
      if (!data.status || !VALID_PROJECT_STATUSES.includes(data.status)) {
        throw new ValidationError(
          `Invalid project status. Must be one of: ${VALID_PROJECT_STATUSES.join(', ')}`
        );
      }
    }

    if (!isUpdate || data.developerId !== undefined) {
      if (!data.developerId) {
        throw new ValidationError("developerId is required.");
      }
      const developer = await this.developerRepository.findById(data.developerId);
      if (!developer) {
        throw new ValidationError(`Developer with id '${data.developerId}' does not exist.`);
      }
    }

    if (!isUpdate || data.locationId !== undefined) {
      if (!data.locationId) {
        throw new ValidationError("locationId is required.");
      }
      const location = await this.locationRepository.findById(data.locationId);
      if (!location) {
        throw new ValidationError(`Location with id '${data.locationId}' does not exist.`);
      }
    }

    if (data.startingPrice !== undefined && data.startingPrice !== null) {
      if (typeof data.startingPrice !== 'number' || data.startingPrice < 0) {
        throw new ValidationError("Starting price must be a non-negative number.");
      }
    }

    // Project-level coordinates validation
    const rawLat = data.latitude as unknown;
    const rawLng = data.longitude as unknown;
    const hasLat =
      rawLat !== undefined &&
      rawLat !== null &&
      !(typeof rawLat === 'string' && rawLat.trim() === '');
    const hasLng =
      rawLng !== undefined &&
      rawLng !== null &&
      !(typeof rawLng === 'string' && rawLng.trim() === '');

    if (hasLat !== hasLng) {
      throw new ValidationError("Both project latitude and longitude must be provided together.");
    }

    if (hasLat && hasLng) {
      if (
        typeof rawLat === 'boolean' ||
        typeof rawLng === 'boolean' ||
        typeof rawLat === 'object' ||
        typeof rawLng === 'object'
      ) {
        throw new ValidationError("Project coordinates must be valid numbers.");
      }
      const lat = Number(rawLat);
      const lng = Number(rawLng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new ValidationError("Project coordinates must be valid numbers.");
      }
      if (lat < -90 || lat > 90) {
        throw new ValidationError("Project latitude must be between -90 and 90 degrees.");
      }
      if (lng < -180 || lng > 180) {
        throw new ValidationError("Project longitude must be between -180 and 180 degrees.");
      }
      if (lat === 0 && lng === 0) {
        throw new ValidationError("Project coordinates cannot be (0, 0) Null Island.");
      }
    }
  }

  /**
   * Creates a new Project entity.
   */
  async createProject(
    data: CreateProjectInput,
    isInternalStaff = false
  ): Promise<Project> {
    await this.validateProjectInput(data, false);

    const isPublished = data.lifecycleStatus === 'PUBLISHED' || data.isPublished === true;
    const lifecycleStatus: ProjectLifecycleStatus =
      data.lifecycleStatus ?? (isPublished ? 'PUBLISHED' : 'DRAFT');

    const project = await this.projectRepository.create({
      developerId: data.developerId,
      locationId: data.locationId,
      name: data.name.trim(),
      slug: data.slug.trim().toLowerCase(),
      shortDescription: data.shortDescription ?? null,
      description: data.description ?? null,
      status: data.status,
      lifecycleStatus,
      propertyType: data.propertyType,
      startingPrice: data.startingPrice,
      priceOnRequest: Boolean(data.priceOnRequest),
      projectArea: data.projectArea ?? null,
      towerCount: data.towerCount ?? null,
      totalUnits: data.totalUnits ?? null,
      floors: data.floors ?? null,
      possession: data.possession ?? null,
      possessionDate: data.possessionDate ?? null,
      address: data.address ?? null,
      latitude: data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null,
      longitude: data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null,
      coordinateSource: data.coordinateSource ?? null,
      coordinateVerificationStatus: data.coordinateVerificationStatus ?? null,
      coordinateNotes: data.coordinateNotes ?? null,
      isPublished: lifecycleStatus === 'PUBLISHED',
      featured: data.featured ?? false,
      reraStatus: data.reraStatus ?? 'NOT_PROVIDED',
      reraRegistrationNumber: data.reraRegistrationNumber,
    });

    // If RERA information provided, store in RERA repository with dynamic authority resolution
    if (data.reraStatus || data.reraRegistrationNumber || data.reraAuthority) {
      const locationPath = data.locationId ? await this.resolveLocationPath(data.locationId).catch(() => []) : [];
      const resolvedAuthority = resolveReraAuthority({
        explicitAuthority: data.reraAuthority,
        registrationNumber: data.reraRegistrationNumber,
        locationPath,
      });
      await this.reraRepository.upsert({
        projectId: project.id,
        status: data.reraStatus ?? 'NOT_PROVIDED',
        authority: resolvedAuthority,
        registrationNumber: data.reraRegistrationNumber ?? null,
        verifiedAt: data.reraStatus === 'VERIFIED' ? new Date() : null,
      });
    }

    return project;
  }

  /**
   * Updates an existing project.
   */
  async updateProject(
    id: string,
    data: UpdateProjectInput,
    isInternalStaff = false
  ): Promise<Project> {
    const existing = await this.projectRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Project with id '${id}' not found`);
    }

    await this.validateProjectInput(data, true, id);

    const updatePayload: Partial<Project> = { ...data };
    if (data.priceOnRequest !== undefined) {
      updatePayload.priceOnRequest = Boolean(data.priceOnRequest);
    }
    if (data.lifecycleStatus) {
      updatePayload.isPublished = data.lifecycleStatus === 'PUBLISHED';
    } else if (data.isPublished !== undefined) {
      updatePayload.lifecycleStatus = data.isPublished ? 'PUBLISHED' : 'DRAFT';
    }

    const updated = await this.projectRepository.update(id, updatePayload);
    if (!updated) {
      throw new NotFoundError(`Project with id '${id}' not found`);
    }

    // Update RERA if provided
    if (data.reraStatus !== undefined || data.reraRegistrationNumber !== undefined || data.reraAuthority !== undefined) {
      const existingRera = await this.reraRepository.findByProjectId(id);
      const effectiveLocId = data.locationId ?? existing.locationId;
      const locationPath = effectiveLocId ? await this.resolveLocationPath(effectiveLocId).catch(() => []) : [];
      const effectiveRegNumber = data.reraRegistrationNumber ?? existingRera?.registrationNumber ?? null;
      const resolvedAuthority = resolveReraAuthority({
        explicitAuthority: data.reraAuthority ?? existingRera?.authority,
        registrationNumber: effectiveRegNumber,
        locationPath,
      });
      await this.reraRepository.upsert({
        projectId: id,
        status: data.reraStatus ?? existingRera?.status ?? 'NOT_PROVIDED',
        authority: resolvedAuthority,
        registrationNumber: effectiveRegNumber,
        verifiedAt: data.reraStatus === 'VERIFIED' ? new Date() : existingRera?.verifiedAt ?? null,
      });
    }

    return updated;
  }

  /**
   * Resolves canonical location path ancestry (root -> leaf).
   */
  async resolveLocationPath(locationId: string): Promise<
    { id: string; name: string; slug: string; type: string; latitude?: number | null; longitude?: number | null }[]
  > {
    const path: { id: string; name: string; slug: string; type: string; latitude?: number | null; longitude?: number | null }[] = [];
    let currentId: string | null = locationId;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const loc: Location | null = await this.locationRepository.findById(currentId);
      if (!loc) break;
      path.unshift({
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        type: loc.type,
        latitude: loc.latitude ?? null,
        longitude: loc.longitude ?? null,
      });
      currentId = loc.parentId ?? null;
    }

    return path;
  }

  /**
   * Resolves canonical location path ancestry (root -> leaf) in memory from a preloaded Map.
   */
  private resolveLocationPathFromMap(
    locationId: string,
    locationMap: Map<string, Location>
  ): { id: string; name: string; slug: string; type: string; latitude?: number | null; longitude?: number | null }[] {
    const path: { id: string; name: string; slug: string; type: string; latitude?: number | null; longitude?: number | null }[] = [];
    let currentId: string | null = locationId;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const loc = locationMap.get(currentId);
      if (!loc) break;
      path.unshift({
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        type: loc.type,
        latitude: loc.latitude ?? null,
        longitude: loc.longitude ?? null,
      });
      currentId = loc.parentId ?? null;
    }

    return path;
  }

  /**
   * Builds the bounded PublicProjectDto for a single project.
   */
  private async buildPublicProjectDto(
    project: Project,
    isInternalStaff = false
  ): Promise<PublicProjectDto | null> {
    const [developer, allLocations, configurations, media, amenities, faqs, rera, considerations, devMedia, availabilities] = await Promise.all([
      this.developerRepository.findById(project.developerId),
      typeof this.locationRepository.findAll === 'function'
        ? this.locationRepository.findAll()
        : Promise.resolve([]),
      this.configurationRepository.findByProjectId(project.id),
      this.mediaRepository.findByProjectId(project.id),
      this.amenityRepository.findByProjectId(project.id),
      this.faqRepository.findByProjectId(project.id),
      this.reraRepository.findByProjectId(project.id),
      this.considerationRepository.findByProjectId(project.id),
      developerMediaRepository.findByDeveloperId(project.developerId).catch(() => []),
      this.availabilityRepository ? this.availabilityRepository.findByProjectId(project.id) : Promise.resolve([]),
    ]);

    if (!developer) {
      console.warn(`[ProjectIntelligence] Data Inconsistency: Developer '${project.developerId}' not found for project '${project.id}' (${project.name}). Excluding from payload.`);
      return null;
    }

    const locationMap = new Map<string, Location>(allLocations.map(l => [l.id, l]));
    const location =
      locationMap.get(project.locationId) ||
      (await this.locationRepository.findById(project.locationId));

    if (!location) {
      console.warn(`[ProjectIntelligence] Data Inconsistency: Location '${project.locationId}' not found for project '${project.id}' (${project.name}). Excluding from payload.`);
      return null;
    }

    const availabilityByConfigId = new Map<string, ProjectConfigurationAvailability>();
    for (const av of availabilities) {
      availabilityByConfigId.set(av.configurationId, av);
    }

    const locationPath =
      locationMap.size > 0 && locationMap.has(location.id)
        ? this.resolveLocationPathFromMap(location.id, locationMap)
        : await this.resolveLocationPath(location.id);
    const devLogo = devMedia.find(m => (m.category || '').toUpperCase() === 'LOGO' && m.url && m.url.trim().length > 0);

    return toPublicProjectDto(
      project,
      {
        id: developer.id,
        name: developer.name,
        slug: developer.slug,
        logoUrl: devLogo ? normalizeMediaPublicUrl(devLogo.url.trim()) : null,
        shortDescription: developer.shortDescription ?? null,
        description: developer.description ?? null,
      },
      location,
      locationPath,
      configurations,
      media,
      amenities,
      faqs,
      rera,
      considerations,
      { includeInternalPricing: isInternalStaff, availabilityByConfigId }
    );
  }

  /**
   * Retrieves a project by ID with visibility enforcement.
   */
  async getProjectById(
    id: string,
    isInternalStaff = false
  ): Promise<PublicProjectDto | null> {
    const project = await this.projectRepository.findById(id);
    if (!project) return null;

    const isPublished = project.lifecycleStatus
      ? project.lifecycleStatus === 'PUBLISHED'
      : project.isPublished !== false;

    if (!isInternalStaff && !isPublished) {
      return null;
    }

    return this.buildPublicProjectDto(project, isInternalStaff);
  }

  /**
   * Retrieves a project by canonical slug with visibility enforcement.
   */
  async getProjectBySlug(
    slug: string,
    isInternalStaff = false
  ): Promise<PublicProjectDto | null> {
    const project = await this.projectRepository.findBySlug(slug);
    if (!project) return null;

    const isPublished = project.lifecycleStatus
      ? project.lifecycleStatus === 'PUBLISHED'
      : project.isPublished !== false;

    if (!isInternalStaff && !isPublished) {
      return null;
    }

    return this.buildPublicProjectDto(project, isInternalStaff);
  }

  /**
   * Batched public project hydration tailored for Portfolio preview & snapshot resolution.
   * Preserves all fields needed by PortfolioInventoryService while omitting unused FAQs and
   * developerMedia lookups and replacing the full locations table scan with targeted ancestor lookups.
   */
  async getPublishedProjectsByIdsForPortfolioPreview(
    ids: string[]
  ): Promise<Map<string, PublicProjectDto>> {
    const result = new Map<string, PublicProjectDto>();
    const uniqueIds = Array.from(
      new Set(ids.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      return result;
    }

    const projects =
      typeof this.projectRepository.findByIds === 'function'
        ? await this.projectRepository.findByIds(uniqueIds)
        : (
            await Promise.all(uniqueIds.map((id) => this.projectRepository.findById(id)))
          ).filter((p): p is Project => Boolean(p));

    const publishedProjects = projects.filter((project) =>
      project.lifecycleStatus ? project.lifecycleStatus === 'PUBLISHED' : project.isPublished !== false
    );
    if (publishedProjects.length === 0) {
      return result;
    }

    const projectIds = publishedProjects.map((p) => p.id);
    const developerIds = Array.from(new Set(publishedProjects.map((p) => p.developerId).filter(Boolean)));
    const locationIds = Array.from(new Set(publishedProjects.map((p) => p.locationId).filter(Boolean)));

    const [
      developersList,
      initialLocations,
      configsList,
      mediaList,
      reraList,
      amenitiesMap,
      considerationsList,
      availabilitiesList,
    ] = await Promise.all([
      typeof this.developerRepository.findByIds === 'function'
        ? this.developerRepository.findByIds(developerIds)
        : (
            await Promise.all(developerIds.map((id) => this.developerRepository.findById(id)))
          ).filter((d): d is NonNullable<typeof d> => Boolean(d)),
      typeof this.locationRepository.findByIds === 'function'
        ? this.locationRepository.findByIds(locationIds)
        : (
            await Promise.all(locationIds.map((id) => this.locationRepository.findById(id)))
          ).filter((l): l is Location => Boolean(l)),
      this.configurationRepository.findByProjectIds(projectIds),
      this.mediaRepository.findByProjectIds(projectIds),
      this.reraRepository.findByProjectIds(projectIds),
      this.amenityRepository.findByProjectIds
        ? this.amenityRepository.findByProjectIds(projectIds)
        : Promise.all(
            projectIds.map(async (id) => [id, await this.amenityRepository.findByProjectId(id)] as const)
          ).then((pairs) => new Map(pairs)),
      this.considerationRepository.findByProjectIds
        ? this.considerationRepository.findByProjectIds(projectIds)
        : Promise.all(projectIds.map((id) => this.considerationRepository.findByProjectId(id))).then((lists) =>
            lists.flat()
          ),
      this.availabilityRepository
        ? this.availabilityRepository.findByProjectIds(projectIds)
        : Promise.resolve([]),
    ]);

    const developerById = new Map(developersList.map((d) => [d.id, d]));
    const locationMap = new Map<string, Location>(initialLocations.map((l) => [l.id, l]));

    // Targeted ancestor resolution loop (typically 1-2 hops, zero full-table scan)
    const missingChecked = new Set<string>();
    for (let depth = 0; depth < 6; depth++) {
      const missingParentIds: string[] = [];
      for (const loc of locationMap.values()) {
        if (loc.parentId && !locationMap.has(loc.parentId) && !missingChecked.has(loc.parentId)) {
          missingParentIds.push(loc.parentId);
          missingChecked.add(loc.parentId);
        }
      }
      if (missingParentIds.length === 0) break;
      const parents =
        typeof this.locationRepository.findByIds === 'function'
          ? await this.locationRepository.findByIds(missingParentIds)
          : (
              await Promise.all(missingParentIds.map((id) => this.locationRepository.findById(id)))
            ).filter((l): l is Location => Boolean(l));
      if (parents.length === 0) break;
      for (const p of parents) {
        locationMap.set(p.id, p);
      }
    }

    const configsByProjectId = new Map<string, ProjectConfiguration[]>();
    for (const cfg of configsList) {
      const list = configsByProjectId.get(cfg.projectId) || [];
      list.push(cfg);
      configsByProjectId.set(cfg.projectId, list);
    }

    const mediaByProjectId = new Map<string, ProjectMedia[]>();
    for (const m of mediaList) {
      const list = mediaByProjectId.get(m.projectId) || [];
      list.push(m);
      mediaByProjectId.set(m.projectId, list);
    }

    const reraByProjectId = new Map<string, ProjectRera>();
    for (const r of reraList) {
      if (!reraByProjectId.has(r.projectId)) {
        reraByProjectId.set(r.projectId, r);
      }
    }

    const considerationsByProjectId = new Map<string, ProjectConsideration[]>();
    for (const c of considerationsList) {
      const list = considerationsByProjectId.get(c.projectId) || [];
      list.push(c);
      considerationsByProjectId.set(c.projectId, list);
    }

    const availabilityByConfigId = new Map<string, ProjectConfigurationAvailability>();
    for (const av of availabilitiesList) {
      availabilityByConfigId.set(av.configurationId, av);
    }

    for (const project of publishedProjects) {
      const developer = developerById.get(project.developerId);
      if (!developer || developer.status !== 'PUBLISHED') {
        continue;
      }
      const location = locationMap.get(project.locationId);
      if (!location) {
        continue;
      }
      const locationPath = this.resolveLocationPathFromMap(location.id, locationMap);
      const dto = toPublicProjectDto(
        project,
        {
          id: developer.id,
          name: developer.name,
          slug: developer.slug,
          logoUrl: null,
          shortDescription: developer.shortDescription ?? null,
          description: developer.description ?? null,
        },
        location,
        locationPath,
        configsByProjectId.get(project.id) || [],
        mediaByProjectId.get(project.id) || [],
        amenitiesMap.get(project.id) || [],
        [],
        reraByProjectId.get(project.id) || null,
        considerationsByProjectId.get(project.id) || [],
        { includeInternalPricing: false, availabilityByConfigId }
      );
      result.set(project.id, dto);
    }

    return result;
  }

  /**
   * Lightweight project context resolver for lead/enquiry submission.
   * Uses a single `projects LEFT JOIN locations` query on PostgreSQL instead of
   * full 11-query PublicProjectDto hydration (no media, amenities, FAQs, RERA,
   * developer media, or full locations table scan).
   */
  async getProjectEnquiryContext(params: {
    id?: string;
    slug?: string;
    configurationId?: string | null;
    isInternalStaff?: boolean;
  }): Promise<ProjectEnquiryContext | null> {
    const isInternalStaff = Boolean(params.isInternalStaff);

    if (typeof this.projectRepository.findEnquiryContext === 'function') {
      const ctx = await this.projectRepository.findEnquiryContext({
        id: params.id,
        slug: params.slug,
        configurationId: params.configurationId,
      });
      if (!ctx) return null;

      const isPublished = ctx.lifecycleStatus
        ? ctx.lifecycleStatus === 'PUBLISHED'
        : ctx.isPublished !== false;

      if (!isInternalStaff && !isPublished) {
        return null;
      }

      return ctx;
    }

    // Fallback path for in-memory test repositories without SQL join support
    const project = params.id
      ? await this.projectRepository.findById(params.id)
      : params.slug
        ? await this.projectRepository.findBySlug(params.slug)
        : null;
    if (!project) return null;

    const isPublished = project.lifecycleStatus
      ? project.lifecycleStatus === 'PUBLISHED'
      : project.isPublished !== false;

    if (!isInternalStaff && !isPublished) {
      return null;
    }

    const [location, configurations] = await Promise.all([
      this.locationRepository.findById(project.locationId),
      this.configurationRepository.findByProjectId(project.id),
    ]);

    const pricing = deriveProjectPricingSummary(project, configurations);
    const matchedConfig = params.configurationId
      ? configurations.find((c) => c.id === params.configurationId) || null
      : null;

    return {
      id: project.id,
      slug: project.slug,
      name: project.name,
      locationName: location?.name ?? null,
      propertyType: project.propertyType,
      startingPrice: pricing.startingPrice,
      priceOnRequest: Boolean(project.priceOnRequest),
      lifecycleStatus: project.lifecycleStatus ?? (project.isPublished === false ? 'DRAFT' : 'PUBLISHED'),
      isPublished,
      selectedConfiguration: matchedConfig
        ? {
            id: matchedConfig.id,
            name: matchedConfig.name,
            bedroomCount: matchedConfig.bedroomCount ?? null,
            price: matchedConfig.price,
            priceOnRequest: Boolean(matchedConfig.priceOnRequest),
          }
        : null,
    };
  }

  /**
   * Lists projects with server-side search, batch data loading, controlled sorting, and paginate-first hydration.
   */
  async listProjects(
    options: ProjectListOptions = {},
    isInternalStaff = false
  ): Promise<{
    data: PublicProjectDto[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    return this.executeListProjects(options, isInternalStaff, false);
  }

  private async executeListProjects(
    options: ProjectListOptions = {},
    isInternalStaff = false,
    disablePagination = false
  ): Promise<{
    data: PublicProjectDto[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const page = Math.max(1, options.page || 1);
    const limit = Math.min(50, Math.max(1, options.limit || 10));
    const searchQuery = options.search ? options.search.trim().toLowerCase() : '';
    const sort = options.sort || 'createdAt:desc';

    const filter: ProjectFilterOptions = {
      status: options.status,
      developerId: options.developerId,
      locationId: options.locationId,
      propertyType: options.propertyType,
      featured: options.featured,
    };

    // Anonymous public users ONLY receive published projects
    if (!isInternalStaff) {
      filter.lifecycleStatus = 'PUBLISHED';
      filter.isPublished = true;
    } else if (options.lifecycleStatus) {
      filter.lifecycleStatus = options.lifecycleStatus;
    }

    // Batch A: Load candidate projects, developers, and locations in a single parallel round-trip
    const [allProjects, allDevelopers, allLocations] = await Promise.all([
      this.projectRepository.list(filter),
      this.developerRepository.list(),
      this.locationRepository.findAll(),
    ]);

    const developerMap = new Map(allDevelopers.map(d => [d.id, d]));
    const locationMap = new Map(allLocations.map(l => [l.id, l]));

    type CandidateEntry = {
      project: Project;
      developer: NonNullable<ReturnType<typeof developerMap.get>>;
      location: Location;
      pricing?: PublicProjectPricingSummary;
    };

    let matchedEntries: CandidateEntry[] = [];

    for (const project of allProjects) {
      const developer = developerMap.get(project.developerId);
      if (!developer) {
        console.warn(
          `[ProjectIntelligence] Data Inconsistency: Developer '${project.developerId}' not found for project '${project.id}' (${project.name}). Excluding from payload.`
        );
        continue;
      }

      const location = locationMap.get(project.locationId);
      if (!location) {
        console.warn(
          `[ProjectIntelligence] Data Inconsistency: Location '${project.locationId}' not found for project '${project.id}' (${project.name}). Excluding from payload.`
        );
        continue;
      }

      if (searchQuery.length > 0) {
        const matchesSearch =
          (project.name || '').toLowerCase().includes(searchQuery) ||
          (project.slug || '').toLowerCase().includes(searchQuery) ||
          (developer.name || '').toLowerCase().includes(searchQuery) ||
          (developer.slug || '').toLowerCase().includes(searchQuery) ||
          (location.name || '').toLowerCase().includes(searchQuery) ||
          (location.slug || '').toLowerCase().includes(searchQuery);

        if (!matchesSearch) {
          continue;
        }
      }

      matchedEntries.push({ project, developer, location });
    }

    if (matchedEntries.length === 0) {
      return {
        data: [],
        pagination: {
          total: 0,
          page,
          limit,
          totalPages: 1,
        },
      };
    }

    const needsConfigsBeforePagination =
      options.minPrice !== undefined ||
      options.maxPrice !== undefined ||
      sort === 'price:asc' ||
      sort === 'price:desc';

    let preloadedConfigsByProjectId: Map<string, ProjectConfiguration[]> | null = null;

    if (needsConfigsBeforePagination) {
      const candidateProjectIds = matchedEntries.map(e => e.project.id);
      const allCandidateConfigs = await this.configurationRepository.findByProjectIds(candidateProjectIds);
      preloadedConfigsByProjectId = new Map<string, ProjectConfiguration[]>();
      for (const cfg of allCandidateConfigs) {
        const list = preloadedConfigsByProjectId.get(cfg.projectId) || [];
        list.push(cfg);
        preloadedConfigsByProjectId.set(cfg.projectId, list);
      }

      const priceFiltered: CandidateEntry[] = [];
      for (const entry of matchedEntries) {
        const configs = preloadedConfigsByProjectId.get(entry.project.id) || [];
        const pricing = deriveProjectPricingSummary(entry.project, configs);
        entry.pricing = pricing;

        if (options.minPrice !== undefined || options.maxPrice !== undefined) {
          if (pricing.priceOnRequest || pricing.startingPrice === null || pricing.startingPrice <= 0) {
            continue;
          }
          if (options.minPrice !== undefined && pricing.startingPrice < options.minPrice) {
            continue;
          }
          if (options.maxPrice !== undefined && pricing.startingPrice > options.maxPrice) {
            continue;
          }
        }
        priceFiltered.push(entry);
      }
      matchedEntries = priceFiltered;
    }

    // Controlled sorting whitelist using resolved public pricing so PoR projects ALWAYS sort last
    // and never leak internal starting prices via sort order.
    matchedEntries.sort((a, b) => {
      switch (sort) {
        case 'name:asc':
          return a.project.name.localeCompare(b.project.name);
        case 'name:desc':
          return b.project.name.localeCompare(a.project.name);
        case 'price:asc':
          return comparePricesWithPorLast(
            a.pricing?.startingPrice ?? null,
            b.pricing?.startingPrice ?? null,
            'asc',
            Boolean(a.pricing?.priceOnRequest),
            Boolean(b.pricing?.priceOnRequest)
          );
        case 'price:desc':
          return comparePricesWithPorLast(
            a.pricing?.startingPrice ?? null,
            b.pricing?.startingPrice ?? null,
            'desc',
            Boolean(a.pricing?.priceOnRequest),
            Boolean(b.pricing?.priceOnRequest)
          );
        case 'createdAt:asc':
          return new Date(a.project.createdAt).getTime() - new Date(b.project.createdAt).getTime();
        case 'createdAt:desc':
        default:
          return new Date(b.project.createdAt).getTime() - new Date(a.project.createdAt).getTime();
      }
    });

    const total = matchedEntries.length;
    const totalPages = disablePagination ? 1 : Math.ceil(total / limit) || 1;
    const pageEntries = disablePagination
      ? matchedEntries
      : matchedEntries.slice((page - 1) * limit, page * limit);

    if (pageEntries.length === 0) {
      return {
        data: [],
        pagination: {
          total,
          page,
          limit,
          totalPages,
        },
      };
    }

    // Batch B: Hydrate sub-entities ONLY for the current page's projects in a single parallel round-trip
    const pageProjectIds = pageEntries.map(e => e.project.id);
    const pageDeveloperIds = Array.from(new Set(pageEntries.map(e => e.developer.id)));

    const [
      fetchedPageConfigs,
      pageMedia,
      pageRera,
      pageAmenitiesMap,
      pageFaqs,
      pageConsiderations,
      pageDevMedia,
      pageAvailabilities,
    ] = await Promise.all([
      preloadedConfigsByProjectId
        ? Promise.resolve<ProjectConfiguration[] | null>(null)
        : this.configurationRepository.findByProjectIds(pageProjectIds),
      this.mediaRepository.findByProjectIds(pageProjectIds),
      this.reraRepository.findByProjectIds(pageProjectIds),
      this.amenityRepository.findByProjectIds
        ? this.amenityRepository.findByProjectIds(pageProjectIds)
        : Promise.all(
            pageProjectIds.map(async id => [id, await this.amenityRepository.findByProjectId(id)] as const)
          ).then(pairs => new Map(pairs)),
      this.faqRepository.findByProjectIds
        ? this.faqRepository.findByProjectIds(pageProjectIds)
        : Promise.all(pageProjectIds.map(id => this.faqRepository.findByProjectId(id))).then(lists => lists.flat()),
      this.considerationRepository.findByProjectIds
        ? this.considerationRepository.findByProjectIds(pageProjectIds)
        : Promise.all(pageProjectIds.map(id => this.considerationRepository.findByProjectId(id))).then(lists =>
            lists.flat()
          ),
      typeof developerMediaRepository?.findByDeveloperIds === 'function'
        ? developerMediaRepository.findByDeveloperIds(pageDeveloperIds).catch(() => [])
        : Promise.resolve([]),
      this.availabilityRepository
        ? this.availabilityRepository.findByProjectIds(pageProjectIds)
        : Promise.resolve([]),
    ]);

    const configsByProjectId = preloadedConfigsByProjectId || new Map<string, ProjectConfiguration[]>();
    if (!preloadedConfigsByProjectId && fetchedPageConfigs) {
      for (const cfg of fetchedPageConfigs) {
        const list = configsByProjectId.get(cfg.projectId) || [];
        list.push(cfg);
        configsByProjectId.set(cfg.projectId, list);
      }
    }

    const mediaByProjectId = new Map<string, ProjectMedia[]>();
    for (const m of pageMedia) {
      const list = mediaByProjectId.get(m.projectId) || [];
      list.push(m);
      mediaByProjectId.set(m.projectId, list);
    }

    const reraByProjectId = new Map<string, ProjectRera>();
    for (const r of pageRera) {
      if (!reraByProjectId.has(r.projectId)) {
        reraByProjectId.set(r.projectId, r);
      }
    }

    const faqsByProjectId = new Map<string, ProjectFaq[]>();
    for (const f of pageFaqs) {
      const list = faqsByProjectId.get(f.projectId) || [];
      list.push(f);
      faqsByProjectId.set(f.projectId, list);
    }

    const considerationsByProjectId = new Map<string, ProjectConsideration[]>();
    for (const c of pageConsiderations) {
      const list = considerationsByProjectId.get(c.projectId) || [];
      list.push(c);
      considerationsByProjectId.set(c.projectId, list);
    }

    const availabilityByConfigId = new Map<string, ProjectConfigurationAvailability>();
    for (const av of pageAvailabilities) {
      availabilityByConfigId.set(av.configurationId, av);
    }

    const devLogoUrlByDeveloperId = new Map<string, string | null>();
    for (const dm of pageDevMedia) {
      if (
        !devLogoUrlByDeveloperId.has(dm.developerId) &&
        (dm.category || '').toUpperCase() === 'LOGO' &&
        dm.url &&
        dm.url.trim().length > 0
      ) {
        devLogoUrlByDeveloperId.set(dm.developerId, normalizeMediaPublicUrl(dm.url.trim()));
      }
    }

    const paginatedDtos: PublicProjectDto[] = pageEntries.map(entry => {
      const { project, developer, location } = entry;
      const locationPath = this.resolveLocationPathFromMap(location.id, locationMap);
      const logoUrl = devLogoUrlByDeveloperId.get(developer.id) ?? null;

      return toPublicProjectDto(
        project,
        {
          id: developer.id,
          name: developer.name,
          slug: developer.slug,
          logoUrl,
          shortDescription: developer.shortDescription ?? null,
          description: developer.description ?? null,
        },
        location,
        locationPath,
        configsByProjectId.get(project.id) || [],
        mediaByProjectId.get(project.id) || [],
        pageAmenitiesMap.get(project.id) || [],
        faqsByProjectId.get(project.id) || [],
        reraByProjectId.get(project.id) || null,
        considerationsByProjectId.get(project.id) || [],
        { includeInternalPricing: isInternalStaff, availabilityByConfigId }
      );
    });

    return {
      data: paginatedDtos,
      pagination: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  /**
   * Loads all matching projects in a single batched pass (1 Batch A + 1 Batch B)
   * without truncating at 50 records or repeating Batch A/B across sequential page loops.
   */
  async listAllProjects(
    options: Omit<ProjectListOptions, 'page' | 'limit'> = {},
    isInternalStaff = false
  ): Promise<PublicProjectDto[]> {
    const res = await this.executeListProjects(options, isInternalStaff, true);
    return res.data;
  }

  /**
   * Creates a marketable project configuration with strong validation.
   */
  async createConfiguration(
    projectId: string,
    data: CreateConfigurationInput,
    isInternalStaff = true,
    staffId?: string | null
  ): Promise<PublicProjectConfigurationDto> {
    if (!isInternalStaff) {
      throw new UnauthorizedError("Forbidden: Only authorized internal staff may create configurations.");
    }

    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project with id '${projectId}' not found`);
    }

    // Validation: Config Name is optional free-text; blank remains blank (never auto-generated)
    let normalizedName = '';
    if (data.name !== undefined && data.name !== null) {
      if (typeof data.name !== 'string') {
        throw new ValidationError("Configuration name must be a string");
      }
      normalizedName = data.name.trim();
      if (normalizedName.length > 120) {
        throw new ValidationError("Configuration name must be 120 characters or fewer");
      }
    }

    const isPor = Boolean(data.priceOnRequest);
    const hasPriceInput =
      data.price !== undefined &&
      data.price !== null &&
      !(typeof data.price === 'string' && data.price.trim() === '') &&
      data.price !== 0 &&
      data.price !== '0';

    let parsedPrice = 0;
    if (hasPriceInput) {
      const candidate = parseIndianCurrencyPrice(data.price as unknown as string | number);
      if (candidate === null || candidate <= 0) {
        throw new ValidationError("Price must be a positive number greater than 0");
      }
      parsedPrice = candidate;
    } else if (!isPor) {
      throw new ValidationError("Price must be a positive number greater than 0");
    }

    if (!data.priceBasis || !VALID_PRICE_BASES.includes(data.priceBasis)) {
      throw new ValidationError(
        `Invalid price basis. Must be one of: ${VALID_PRICE_BASES.join(', ')}`
      );
    }

    const carpetArea = parsePositiveAreaSqft(data.carpetArea);
    if (carpetArea === null) {
      throw new ValidationError("Carpet area is mandatory and must be greater than 0");
    }

    let builtUpArea: number | undefined = undefined;
    if (
      data.builtUpArea !== undefined &&
      data.builtUpArea !== null &&
      !(typeof data.builtUpArea === 'string' && (data.builtUpArea as string).trim() === '')
    ) {
      const parsedBu = parsePositiveAreaSqft(data.builtUpArea);
      if (parsedBu === null) {
        throw new ValidationError("Built-up area must be greater than 0 if specified");
      }
      builtUpArea = parsedBu;
    }

    let superBuiltUpArea: number | undefined = undefined;
    if (
      data.superBuiltUpArea !== undefined &&
      data.superBuiltUpArea !== null &&
      !(typeof data.superBuiltUpArea === 'string' && (data.superBuiltUpArea as string).trim() === '')
    ) {
      const parsedSbu = parsePositiveAreaSqft(data.superBuiltUpArea);
      if (parsedSbu === null) {
        throw new ValidationError("Super built-up area must be greater than 0 if specified");
      }
      superBuiltUpArea = parsedSbu;
    }

    // Area hierarchy check: Carpet Area <= Built-up Area <= Super Built-up Area (populated fields only)
    const areaHierarchy = validateAreaHierarchy({
      carpetArea,
      builtUpArea,
      superBuiltUpArea,
    });
    if (!areaHierarchy.valid) {
      throw new ValidationError(areaHierarchy.messages[0]);
    }

    // Independent structured typology: validate strictly when provided, fallback deterministically from project.propertyType only when omitted
    let typology: ConfigurationTypology;
    if (data.typology !== undefined && data.typology !== null && String(data.typology).trim() !== '') {
      const parsedTypology = parseConfigurationTypology(data.typology);
      if (!parsedTypology) {
        throw new ValidationError(
          `Invalid typology '${String(data.typology)}'. Allowed values: ${CONFIGURATION_TYPOLOGIES.join(', ')}.`
        );
      }
      typology = parsedTypology;
    } else {
      typology = mapProjectPropertyTypeToDefaultTypology(project.propertyType);
    }

    // Bedroom Count (BHK): supports half-bedroom increments (1, 1.5, 2, 2.5, 3, 3.5, ...) and NULL for STUDIO / OTHER
    const bhkValidation = validateBhk(data.bedroomCount, { typology });
    if (!bhkValidation.valid) {
      throw new ValidationError(bhkValidation.error);
    }
    const bedroomCount = bhkValidation.value;

    // Verify required area exists for selected price basis
    if (data.priceBasis === 'BUILT_UP_AREA' && (!builtUpArea || builtUpArea <= 0)) {
      throw new ValidationError("Missing or invalid built-up area for BUILT_UP_AREA price basis");
    }
    if (data.priceBasis === 'SUPER_BUILT_UP_AREA' && (!superBuiltUpArea || superBuiltUpArea <= 0)) {
      throw new ValidationError("Missing or invalid super built-up area for SUPER_BUILT_UP_AREA price basis");
    }

    const effectiveRate =
      parsedPrice > 0
        ? calculateEffectivePricePerSqft(parsedPrice, data.priceBasis, {
            carpetArea,
            builtUpArea,
            superBuiltUpArea,
          })
        : 0;

    // Check for duplicate configurations only when a non-empty custom name is provided,
    // scoped to the same project, BHK, and typology so blank names and distinct combinations
    // (e.g. 3 BHK Apartment "Corner Unit" + 3 BHK Duplex "Corner Unit") are allowed.
    if (normalizedName.length > 0) {
      const nameMatches = await this.configurationRepository.findDuplicates(projectId, normalizedName);
      const duplicates = nameMatches.filter((d) => {
        const existingTypology = resolveConfigurationTypology(d.typology, project.propertyType);
        const sameTypology = existingTypology === typology;
        const sameBhk =
          (d.bedroomCount ?? null) === (bedroomCount ?? null);
        return sameTypology && sameBhk;
      });
      if (duplicates.length > 0) {
        const displayLabel = formatStructuredTypologyDisplay({ bedroomCount, typology });
        throw new DuplicateConfigurationError(
          `Potential duplicate configuration detected: A ${displayLabel} configuration named '${normalizedName}' already exists in this project.`
        );
      }
    }

    let resolvedAvailability: ConfigurationAvailabilityStatus = 'NOT_AVAILABLE';
    if (data.availability !== undefined && data.availability !== null && String(data.availability).trim() !== '') {
      const candidateStatus = String(data.availability).trim();
      if (!isValidConfigurationAvailabilityStatus(candidateStatus)) {
        throw new ValidationError(
          `Invalid availability status '${candidateStatus}'. Allowed values: AVAILABLE, LIMITED, ON_REQUEST, SOLD_OUT, NOT_AVAILABLE.`
        );
      }
      resolvedAvailability = candidateStatus;
    }

    let normalizedNotes: string | null = null;
    if (data.availabilityInternalNotes !== undefined && data.availabilityInternalNotes !== null) {
      if (typeof data.availabilityInternalNotes !== 'string') {
        throw new ValidationError("Internal verification notes must be a string.");
      }
      const trimmedNotes = data.availabilityInternalNotes.trim();
      if (trimmedNotes.length > 1000) {
        throw new ValidationError("Internal verification notes must be 1000 characters or fewer.");
      }
      normalizedNotes = trimmedNotes.length > 0 ? trimmedNotes : null;
    }

    const configCreatePayload = {
      projectId,
      name: normalizedName,
      bedroomCount,
      typology,
      carpetArea,
      builtUpArea,
      superBuiltUpArea,
      price: parsedPrice,
      priceBasis: data.priceBasis,
      priceOnRequest: isPor,
      floorPlanMediaId: data.floorPlanMediaId ?? null,
      availability: resolvedAvailability,
    };

    const availabilityPayload = {
      projectId,
      availabilityStatus: resolvedAvailability,
      lastVerifiedAt: new Date(),
      updatedByStaffId: staffId ?? null,
      source: 'CONFIGURATION_CREATE',
      internalNotes: normalizedNotes,
    };

    let configuration: ProjectConfiguration;
    let avRecord: ProjectConfigurationAvailability | null = null;

    if (this.availabilityRepository && typeof this.configurationRepository.createWithAvailability === 'function') {
      const txResult = await this.configurationRepository.createWithAvailability(
        configCreatePayload,
        availabilityPayload
      );
      configuration = txResult.configuration;
      avRecord = txResult.availability;
    } else {
      configuration = await this.configurationRepository.create(configCreatePayload);
      if (this.availabilityRepository) {
        try {
          avRecord = await this.availabilityRepository.upsert({
            ...availabilityPayload,
            configurationId: configuration.id,
          });
        } catch (avErr) {
          // Compensating rollback so failed availability persistence never leaves a half-created configuration
          await this.configurationRepository.delete(configuration.id).catch(() => {});
          throw avErr;
        }
      }
    }

    return {
      id: configuration.id,
      name: configuration.name,
      bedroomCount: configuration.bedroomCount ?? null,
      typology: resolveConfigurationTypology(configuration.typology, project.propertyType),
      carpetArea: configuration.carpetArea,
      builtUpArea: configuration.builtUpArea,
      superBuiltUpArea: configuration.superBuiltUpArea,
      price: configuration.price,
      priceBasis: configuration.priceBasis,
      priceOnRequest: Boolean(configuration.priceOnRequest),
      effectivePricePerSqft: effectiveRate,
      floorPlanMediaId: configuration.floorPlanMediaId,
      availability: avRecord?.availabilityStatus ?? configuration.availability ?? 'NOT_AVAILABLE',
      ...(avRecord
        ? {
            availabilityRecordId: avRecord.id,
            availabilityLastVerifiedAt: new Date(avRecord.lastVerifiedAt).toISOString(),
            availabilityUpdatedByStaffId: avRecord.updatedByStaffId ?? null,
            availabilityUpdatedByStaffName: avRecord.updatedByStaffName ?? null,
            availabilityInternalNotes: avRecord.internalNotes ?? null,
          }
        : {}),
    };
  }

  /**
   * Retrieves all configurations for a project.
   * Masks hidden prices and effective rates when `isInternalStaff` is false.
   */
  async getConfigurationsByProjectId(
    projectId: string,
    isInternalStaff = false
  ): Promise<PublicProjectConfigurationDto[]> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project with id '${projectId}' not found`);
    }

    const [configs, availabilities] = await Promise.all([
      this.configurationRepository.findByProjectId(projectId),
      this.availabilityRepository ? this.availabilityRepository.findByProjectId(projectId) : Promise.resolve([]),
    ]);
    const availabilityMap = new Map(availabilities.map(a => [a.configurationId, a]));

    return configs.map(c => {
      const isPorForPublic = isConfigurationPriceOnRequest(c, project);
      let effectiveRate = 0;
      if (typeof c.price === 'number' && Number.isFinite(c.price) && c.price > 0) {
        try {
          effectiveRate = calculateEffectivePricePerSqft(c.price, c.priceBasis, {
            carpetArea: c.carpetArea,
            builtUpArea: c.builtUpArea,
            superBuiltUpArea: c.superBuiltUpArea,
          });
        } catch (err: any) {
          if (!isPorForPublic) {
            console.warn(`[getConfigurationsByProjectId] Configuration '${c.name}' rate calculation warning: ${err.message}`);
          }
          effectiveRate = 0;
        }
      }

      const exposedPrice = isInternalStaff ? c.price : isPorForPublic ? 0 : c.price;
      const exposedRate = isInternalStaff ? effectiveRate : isPorForPublic ? 0 : effectiveRate;
      const exposedPor = isInternalStaff ? Boolean(c.priceOnRequest) : isPorForPublic;
      const av = availabilityMap.get(c.id);

      const dto: PublicProjectConfigurationDto = {
        id: c.id,
        name: c.name,
        bedroomCount: c.bedroomCount ?? null,
        typology: resolveConfigurationTypology(c.typology, project.propertyType),
        carpetArea: c.carpetArea,
        builtUpArea: c.builtUpArea,
        superBuiltUpArea: c.superBuiltUpArea,
        price: exposedPrice,
        priceBasis: c.priceBasis,
        priceOnRequest: exposedPor,
        effectivePricePerSqft: exposedRate,
        floorPlanMediaId: c.floorPlanMediaId,
        availability: av?.availabilityStatus ?? c.availability ?? 'NOT_AVAILABLE',
      };

      if (isInternalStaff && av) {
        dto.availabilityRecordId = av.id;
        dto.availabilityLastVerifiedAt = new Date(av.lastVerifiedAt).toISOString();
        dto.availabilityUpdatedByStaffId = av.updatedByStaffId ?? null;
        dto.availabilityUpdatedByStaffName = av.updatedByStaffName ?? null;
        dto.availabilityInternalNotes = av.internalNotes ?? null;
      }

      return dto;
    });
  }

  /**
   * Retrieves all project configurations across all projects with canonical project metadata (admin-only).
   */
  async getAllConfigurationsWithProjects(): Promise<Array<{
    id: string;
    projectId: string;
    projectName: string;
    projectSlug: string;
    projectStatus?: ProjectStatus;
    projectLifecycleStatus?: ProjectLifecycleStatus;
    projectPriceOnRequest?: boolean;
    developerName?: string | null;
    locationName?: string | null;
    projectPropertyType?: PropertyType;
    name: string;
    bedroomCount?: number | null;
    typology: ConfigurationTypology;
    carpetArea?: number | null;
    builtUpArea?: number | null;
    superBuiltUpArea?: number | null;
    price: number;
    priceBasis: PriceBasis;
    priceOnRequest: boolean;
    effectivePricePerSqft: number;
    floorPlanMediaId?: string | null;
    floorPlanCount: number;
    hasFloorPlan: boolean;
    availability: string;
    availabilityRecordId?: string | null;
    availabilityLastVerifiedAt?: string | null;
    availabilityUpdatedByStaffId?: string | null;
    availabilityUpdatedByStaffName?: string | null;
    availabilityInternalNotes?: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>> {
    const [allConfigs, allProjects, allMedia, allDevs, allLocs, allAvailabilities] = await Promise.all([
      this.configurationRepository.findAll(),
      this.projectRepository.findAll(),
      this.mediaRepository.findAll({ category: 'FLOOR_PLANS' }).catch(() => []),
      this.developerRepository.list().catch(() => []),
      this.locationRepository.findAll().catch(() => []),
      this.availabilityRepository ? this.availabilityRepository.findAll() : Promise.resolve([]),
    ]);

    const avByConfigId = new Map(allAvailabilities.map(a => [a.configurationId, a]));

    const projectMap = new Map<string, Project>();
    for (const p of allProjects) {
      projectMap.set(p.id, p);
    }

    const devMap = new Map<string, string>();
    for (const d of allDevs) {
      devMap.set(d.id, d.name);
    }

    const locMap = new Map<string, string>();
    for (const l of allLocs) {
      locMap.set(l.id, l.name);
    }

    // Deduplicate floor plans per configuration so primary floorPlanMediaId is never double-counted
    // when it is already represented in project_media (category = 'FLOOR_PLANS').
    const floorPlanKeysByConfigId = new Map<string, Set<string>>();
    const floorPlanKnownRefsByConfigId = new Map<string, Set<string>>();
    for (const m of allMedia) {
      if (!m.configurationId) continue;
      let keys = floorPlanKeysByConfigId.get(m.configurationId);
      if (!keys) {
        keys = new Set<string>();
        floorPlanKeysByConfigId.set(m.configurationId, keys);
      }
      let refs = floorPlanKnownRefsByConfigId.get(m.configurationId);
      if (!refs) {
        refs = new Set<string>();
        floorPlanKnownRefsByConfigId.set(m.configurationId, refs);
      }
      const canonicalKey = m.mediaId || m.id;
      keys.add(canonicalKey);
      refs.add(m.id);
      if (m.mediaId) refs.add(m.mediaId);
    }

    return allConfigs.map(c => {
      const project = projectMap.get(c.projectId);
      const av = avByConfigId.get(c.id);
      let effectiveRate = 0;
      if (typeof c.price === 'number' && Number.isFinite(c.price) && c.price > 0) {
        try {
          effectiveRate = calculateEffectivePricePerSqft(c.price, c.priceBasis, {
            carpetArea: c.carpetArea,
            builtUpArea: c.builtUpArea,
            superBuiltUpArea: c.superBuiltUpArea,
          });
        } catch {
          effectiveRate = 0;
        }
      }

      const uniqueMediaKeys = floorPlanKeysByConfigId.get(c.id);
      const knownRefs = floorPlanKnownRefsByConfigId.get(c.id);
      const baseCount = uniqueMediaKeys ? uniqueMediaKeys.size : 0;
      const primaryAlreadyCounted = Boolean(c.floorPlanMediaId && knownRefs?.has(c.floorPlanMediaId));
      const fpCount = baseCount + (c.floorPlanMediaId && !primaryAlreadyCounted ? 1 : 0);

      return {
        id: c.id,
        projectId: c.projectId,
        projectName: project?.name || 'Unknown Project',
        projectSlug: project?.slug || '',
        projectStatus: project?.status,
        projectLifecycleStatus: project?.lifecycleStatus,
        projectPriceOnRequest: Boolean(project?.priceOnRequest),
        developerName: project?.developerId ? devMap.get(project.developerId) || null : null,
        locationName: project?.locationId ? locMap.get(project.locationId) || null : null,
        projectPropertyType: project?.propertyType,
        name: c.name,
        bedroomCount: c.bedroomCount ?? null,
        typology: resolveConfigurationTypology(c.typology, project?.propertyType),
        carpetArea: c.carpetArea ?? null,
        builtUpArea: c.builtUpArea ?? null,
        superBuiltUpArea: c.superBuiltUpArea ?? null,
        price: c.price,
        priceBasis: c.priceBasis,
        priceOnRequest: Boolean(c.priceOnRequest),
        effectivePricePerSqft: effectiveRate,
        floorPlanMediaId: c.floorPlanMediaId ?? null,
        floorPlanCount: fpCount,
        hasFloorPlan: fpCount > 0,
        availability: av?.availabilityStatus ?? c.availability ?? 'NOT_AVAILABLE',
        availabilityRecordId: av?.id ?? null,
        availabilityLastVerifiedAt: av?.lastVerifiedAt ? new Date(av.lastVerifiedAt).toISOString() : null,
        availabilityUpdatedByStaffId: av?.updatedByStaffId ?? null,
        availabilityUpdatedByStaffName: av?.updatedByStaffName ?? null,
        availabilityInternalNotes: av?.internalNotes ?? null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });
  }

  /**
   * Retrieves all media for a project.
   */
  async getMediaByProjectId(projectId: string): Promise<ProjectMedia[]> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project with id '${projectId}' not found`);
    }
    const items = await this.mediaRepository.findByProjectId(projectId);
    return items.map((m) => ({
      ...m,
      url: normalizeMediaPublicUrl(m.url) || m.url,
    }));
  }

  /**
   * Checks data consistency for a project across its relational dependencies.
   */
  async checkConsistency(projectId: string): Promise<{
    isConsistent: boolean;
    issues: string[];
  }> {
    const issues: string[] = [];
    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      return { isConsistent: false, issues: [`Project '${projectId}' does not exist.`] };
    }

    const developer = await this.developerRepository.findById(project.developerId);
    if (!developer) {
      issues.push(`Foreign key violation: Developer '${project.developerId}' not found.`);
    }

    const location = await this.locationRepository.findById(project.locationId);
    if (!location) {
      issues.push(`Foreign key violation: Location '${project.locationId}' not found.`);
    }

    const configs = await this.configurationRepository.findByProjectId(projectId);
    for (const c of configs) {
      if (c.priceOnRequest && (!c.price || c.price <= 0)) {
        // Price on Request configuration without an internal price is valid if required basis area exists
        if (!c.carpetArea || c.carpetArea <= 0) {
          issues.push(`Configuration '${c.name}' has invalid area/pricing: Missing or invalid carpet area`);
        } else if (c.priceBasis === 'BUILT_UP_AREA' && (!c.builtUpArea || c.builtUpArea <= 0)) {
          issues.push(`Configuration '${c.name}' has invalid area/pricing: Missing or invalid built-up area for BUILT_UP_AREA price basis`);
        } else if (c.priceBasis === 'SUPER_BUILT_UP_AREA' && (!c.superBuiltUpArea || c.superBuiltUpArea <= 0)) {
          issues.push(`Configuration '${c.name}' has invalid area/pricing: Missing or invalid super built-up area for SUPER_BUILT_UP_AREA price basis`);
        }
        continue;
      }
      try {
        calculateEffectivePricePerSqft(c.price, c.priceBasis, {
          carpetArea: c.carpetArea,
          builtUpArea: c.builtUpArea,
          superBuiltUpArea: c.superBuiltUpArea,
        });
      } catch (err: any) {
        issues.push(`Configuration '${c.name}' has invalid area/pricing: ${err.message}`);
      }
    }

    if (project.reraStatus === 'VERIFIED' && !project.reraRegistrationNumber) {
      issues.push(`RERA inconsistency: Project is marked VERIFIED but has no registration number.`);
    }

    return {
      isConsistent: issues.length === 0,
      issues,
    };
  }

  async updateConfiguration(
    id: string,
    data: UpdateConfigurationInput,
    isInternalStaff = true,
    expectedProjectId?: string,
    staffId?: string | null
  ): Promise<PublicProjectConfigurationDto> {
    if (!isInternalStaff) {
      throw new UnauthorizedError("Forbidden: Only authorized internal staff may update configurations.");
    }

    const existing = await this.configurationRepository.findById(id);
    if (!existing) throw new NotFoundError(`Configuration with id '${id}' not found`);

    if (expectedProjectId && existing.projectId !== expectedProjectId) {
      throw new ValidationError(`Configuration '${id}' does not belong to project '${expectedProjectId}'.`);
    }

    let normalizedName = (existing.name || '').trim();
    if (data.name !== undefined) {
      if (data.name === null) {
        normalizedName = '';
      } else if (typeof data.name !== 'string') {
        throw new ValidationError("Configuration name must be a string");
      } else {
        normalizedName = data.name.trim();
        if (normalizedName.length > 120) {
          throw new ValidationError("Configuration name must be 120 characters or fewer");
        }
      }
    }

    const targetPriceOnRequest =
      data.priceOnRequest !== undefined
        ? Boolean(data.priceOnRequest)
        : Boolean(existing.priceOnRequest);

    let price = existing.price;
    const wantsExplicitPriceClear =
      data.clearPrice === true || (data.price === null && targetPriceOnRequest);

    if (wantsExplicitPriceClear) {
      if (!targetPriceOnRequest) {
        throw new ValidationError(
          "A valid positive price is required before disabling Price on Request."
        );
      }
      price = 0;
    } else if (data.price !== undefined) {
      const rawPrice = data.price as unknown;
      const isBlankOrZero =
        rawPrice === null ||
        (typeof rawPrice === 'string' && rawPrice.trim() === '') ||
        rawPrice === 0 ||
        rawPrice === '0';

      if (isBlankOrZero && targetPriceOnRequest) {
        // Omitting or leaving blank without explicit clearPrice preserves existing internal reference price
        price = existing.price > 0 ? existing.price : 0;
      } else {
        const parsedPrice = parseIndianCurrencyPrice(rawPrice as string | number);
        if (parsedPrice === null || parsedPrice <= 0) {
          throw new ValidationError("Price must be a positive number greater than 0");
        }
        price = parsedPrice;
      }
    }

    if (!targetPriceOnRequest && (!price || !Number.isFinite(price) || price <= 0)) {
      throw new ValidationError(
        "A valid positive price is required before disabling Price on Request."
      );
    }

    let priceBasis = existing.priceBasis;
    if (data.priceBasis !== undefined) {
      if (!VALID_PRICE_BASES.includes(data.priceBasis)) {
        throw new ValidationError(`Invalid price basis. Must be one of: ${VALID_PRICE_BASES.join(', ')}`);
      }
      priceBasis = data.priceBasis;
    }

    // Legacy support: preserve existing NULL carpetArea when carpetArea was NOT modified in this PATCH
    // and priceBasis does not depend on CARPET_AREA. When explicitly modified, validate strictly > 0.
    let carpetArea: number | undefined | null = existing.carpetArea;
    if (data.carpetArea !== undefined) {
      const parsedCarpet = parsePositiveAreaSqft(data.carpetArea);
      if (parsedCarpet === null) {
        throw new ValidationError("Carpet area is mandatory and must be greater than 0.");
      }
      carpetArea = parsedCarpet;
    }

    let builtUpArea: number | undefined | null = existing.builtUpArea;
    if (data.builtUpArea !== undefined) {
      if (
        data.builtUpArea === null ||
        (typeof data.builtUpArea === 'string' && (data.builtUpArea as string).trim() === '')
      ) {
        builtUpArea = null;
      } else {
        const parsedBu = parsePositiveAreaSqft(data.builtUpArea);
        if (parsedBu === null) {
          throw new ValidationError("Built-up area must be greater than 0 if specified.");
        }
        builtUpArea = parsedBu;
      }
    }

    let superBuiltUpArea: number | undefined | null = existing.superBuiltUpArea;
    if (data.superBuiltUpArea !== undefined) {
      if (
        data.superBuiltUpArea === null ||
        (typeof data.superBuiltUpArea === 'string' && (data.superBuiltUpArea as string).trim() === '')
      ) {
        superBuiltUpArea = null;
      } else {
        const parsedSbu = parsePositiveAreaSqft(data.superBuiltUpArea);
        if (parsedSbu === null) {
          throw new ValidationError("Super built-up area must be greater than 0 if specified.");
        }
        superBuiltUpArea = parsedSbu;
      }
    }

    // Area hierarchy check: enforce Carpet <= Built-up <= Super Built-up whenever any area is modified in this PATCH,
    // while allowing unrelated edits (e.g. availability/name) on legacy records with untouched measurements.
    const anyAreaModified =
      data.carpetArea !== undefined ||
      data.builtUpArea !== undefined ||
      data.superBuiltUpArea !== undefined;
    if (anyAreaModified) {
      const areaHierarchy = validateAreaHierarchy({
        carpetArea: carpetArea ?? null,
        builtUpArea: builtUpArea ?? null,
        superBuiltUpArea: superBuiltUpArea ?? null,
      });
      if (!areaHierarchy.valid) {
        throw new ValidationError(areaHierarchy.messages[0]);
      }
    }

    const parentProject = await this.projectRepository.findById(existing.projectId);
    const existingTypology = resolveConfigurationTypology(existing.typology, parentProject?.propertyType);

    let typology: ConfigurationTypology = existingTypology;
    if (data.typology !== undefined) {
      if (data.typology === null || String(data.typology).trim() === '') {
        throw new ValidationError(
          `Typology cannot be blank. Allowed values: ${CONFIGURATION_TYPOLOGIES.join(', ')}.`
        );
      }
      const parsedTypology = parseConfigurationTypology(data.typology);
      if (!parsedTypology) {
        throw new ValidationError(
          `Invalid typology '${String(data.typology)}'. Allowed values: ${CONFIGURATION_TYPOLOGIES.join(', ')}.`
        );
      }
      typology = parsedTypology;
    }

    // Legacy support: preserve untouched legacy NULL bedroomCount when neither bedroomCount nor typology changed.
    let bedroomCount: number | null = existing.bedroomCount ?? null;
    if (data.bedroomCount !== undefined) {
      const bhkValidation = validateBhk(data.bedroomCount, { typology });
      if (!bhkValidation.valid) {
        throw new ValidationError(bhkValidation.error);
      }
      bedroomCount = bhkValidation.value;
    } else if (data.typology !== undefined && typology !== existingTypology) {
      if (typology === 'STUDIO' && bedroomCount != null && bedroomCount > 1) {
        // Switching a multi-bedroom unit to STUDIO without specifying bedroomCount clears BHK to null
        bedroomCount = null;
      } else if (typology !== 'STUDIO' && typology !== 'OTHER' && bedroomCount == null) {
        const bhkValidation = validateBhk(bedroomCount, { typology });
        if (!bhkValidation.valid) {
          throw new ValidationError(bhkValidation.error);
        }
      }
    }

    let nextAvailability: ConfigurationAvailabilityStatus | undefined = undefined;
    if (
      data.availability !== undefined &&
      data.availability !== null &&
      String(data.availability).trim() !== ''
    ) {
      const candidateStatus = String(data.availability).trim();
      if (!isValidConfigurationAvailabilityStatus(candidateStatus)) {
        throw new ValidationError(
          `Invalid availability status '${candidateStatus}'. Allowed values: AVAILABLE, LIMITED, ON_REQUEST, SOLD_OUT, NOT_AVAILABLE.`
        );
      }
      nextAvailability = candidateStatus;
    }

    let nextInternalNotes: string | null | undefined = undefined;
    if (data.availabilityInternalNotes !== undefined) {
      if (data.availabilityInternalNotes === null) {
        nextInternalNotes = null;
      } else if (typeof data.availabilityInternalNotes !== 'string') {
        throw new ValidationError("Internal verification notes must be a string.");
      } else {
        const trimmedNotes = data.availabilityInternalNotes.trim();
        if (trimmedNotes.length > 1000) {
          throw new ValidationError("Internal verification notes must be 1000 characters or fewer.");
        }
        nextInternalNotes = trimmedNotes.length > 0 ? trimmedNotes : null;
      }
    }

    if (priceBasis === 'CARPET_AREA' && (!carpetArea || carpetArea <= 0)) {
      throw new ValidationError("Missing or invalid carpet area for CARPET_AREA price basis");
    }
    if (priceBasis === 'BUILT_UP_AREA' && (!builtUpArea || builtUpArea <= 0)) {
      throw new ValidationError("Missing or invalid built-up area for BUILT_UP_AREA price basis");
    }
    if (priceBasis === 'SUPER_BUILT_UP_AREA' && (!superBuiltUpArea || superBuiltUpArea <= 0)) {
      throw new ValidationError("Missing or invalid super built-up area for SUPER_BUILT_UP_AREA price basis");
    }

    const areas = {
      carpetArea: carpetArea ?? undefined,
      builtUpArea: builtUpArea ?? undefined,
      superBuiltUpArea: superBuiltUpArea ?? undefined,
    };

    const effectiveRate =
      price > 0 ? calculateEffectivePricePerSqft(price, priceBasis, areas) : 0;

    const nameChanged = normalizedName.toLowerCase() !== (existing.name || '').trim().toLowerCase();
    const bhkChanged = (bedroomCount ?? null) !== (existing.bedroomCount ?? null);
    const typologyChanged = typology !== existingTypology;
    if (normalizedName.length > 0 && (nameChanged || bhkChanged || typologyChanged)) {
      const nameMatches = await this.configurationRepository.findDuplicates(
        existing.projectId,
        normalizedName,
        id
      );
      const duplicates = nameMatches.filter((d) => {
        const dTypology = resolveConfigurationTypology(d.typology, parentProject?.propertyType);
        return dTypology === typology && (d.bedroomCount ?? null) === (bedroomCount ?? null);
      });
      if (duplicates.length > 0) {
        const displayLabel = formatStructuredTypologyDisplay({ bedroomCount, typology });
        throw new DuplicateConfigurationError(
          `A ${displayLabel} configuration named '${normalizedName}' already exists in this project.`
        );
      }
    }

    // Explicit allowlist ONLY — never spread untrusted `data` (protects floorPlanMediaId, projectId, id).
    const updatePayload: Partial<ProjectConfiguration> = {};
    if (data.name !== undefined) {
      updatePayload.name = normalizedName;
    }
    if (data.typology !== undefined) {
      updatePayload.typology = typology;
    }
    if (data.bedroomCount !== undefined || bedroomCount !== (existing.bedroomCount ?? null)) {
      updatePayload.bedroomCount = bedroomCount;
    }
    if (data.price !== undefined || wantsExplicitPriceClear) {
      updatePayload.price = price;
    }
    if (data.priceBasis !== undefined) {
      updatePayload.priceBasis = priceBasis;
    }
    if (data.priceOnRequest !== undefined) {
      updatePayload.priceOnRequest = targetPriceOnRequest;
    }
    if (data.carpetArea !== undefined) {
      updatePayload.carpetArea = carpetArea ?? undefined;
    }
    if (data.builtUpArea !== undefined) {
      updatePayload.builtUpArea = (builtUpArea ?? null) as unknown as number | undefined;
    }
    if (data.superBuiltUpArea !== undefined) {
      updatePayload.superBuiltUpArea = (superBuiltUpArea ?? null) as unknown as number | undefined;
    }
    if (nextAvailability !== undefined) {
      updatePayload.availability = nextAvailability;
    }

    const existingAv = this.availabilityRepository
      ? await this.availabilityRepository.findByConfigurationId(id)
      : null;

    const shouldUpsertAvailability =
      Boolean(this.availabilityRepository) &&
      (nextAvailability !== undefined || nextInternalNotes !== undefined) &&
      (
        !existingAv ||
        (nextAvailability !== undefined && existingAv.availabilityStatus !== nextAvailability) ||
        (nextInternalNotes !== undefined && (existingAv.internalNotes ?? null) !== nextInternalNotes)
      );

    const resolvedAvailabilityStatus: ConfigurationAvailabilityStatus =
      nextAvailability ??
      existingAv?.availabilityStatus ??
      (isValidConfigurationAvailabilityStatus(existing.availability || '')
        ? (existing.availability as ConfigurationAvailabilityStatus)
        : 'NOT_AVAILABLE');

    const availabilityUpsertPayload = shouldUpsertAvailability
      ? {
          projectId: existing.projectId,
          availabilityStatus: resolvedAvailabilityStatus,
          lastVerifiedAt: new Date(),
          updatedByStaffId: staffId ?? existingAv?.updatedByStaffId ?? null,
          source: 'CONFIGURATION_UPDATE',
          internalNotes:
            nextInternalNotes !== undefined
              ? nextInternalNotes
              : (existingAv?.internalNotes ?? null),
        }
      : undefined;

    let updated: ProjectConfiguration | null = null;
    let av: ProjectConfigurationAvailability | null = existingAv;

    if (
      this.availabilityRepository &&
      typeof this.configurationRepository.updateWithAvailability === 'function'
    ) {
      const txResult = await this.configurationRepository.updateWithAvailability(
        id,
        updatePayload,
        availabilityUpsertPayload
      );
      updated = txResult.configuration;
      av = txResult.availability ?? existingAv;
    } else {
      updated = await this.configurationRepository.update(id, updatePayload);
      if (!updated) throw new NotFoundError(`Configuration with id '${id}' not found`);

      if (availabilityUpsertPayload && this.availabilityRepository) {
        try {
          av = await this.availabilityRepository.upsert({
            ...availabilityUpsertPayload,
            configurationId: id,
          });
        } catch (avErr) {
          // Compensating rollback to preserve consistency if availability upsert fails in non-transactional stores
          await this.configurationRepository
            .update(id, {
              name: existing.name,
              bedroomCount: existing.bedroomCount ?? null,
              typology: existing.typology,
              carpetArea: existing.carpetArea ?? null,
              builtUpArea: existing.builtUpArea ?? null,
              superBuiltUpArea: existing.superBuiltUpArea ?? null,
              price: existing.price,
              priceBasis: existing.priceBasis,
              priceOnRequest: Boolean(existing.priceOnRequest),
              availability: existing.availability,
            })
            .catch(() => {});
          throw avErr;
        }
      }
    }

    if (!updated) throw new NotFoundError(`Configuration with id '${id}' not found`);

    return {
      id: updated.id,
      name: updated.name,
      bedroomCount: updated.bedroomCount ?? null,
      typology: resolveConfigurationTypology(updated.typology, parentProject?.propertyType),
      carpetArea: updated.carpetArea,
      builtUpArea: updated.builtUpArea,
      superBuiltUpArea: updated.superBuiltUpArea,
      price: updated.price,
      priceBasis: updated.priceBasis,
      priceOnRequest: Boolean(updated.priceOnRequest),
      effectivePricePerSqft: effectiveRate,
      floorPlanMediaId: updated.floorPlanMediaId,
      availability: av?.availabilityStatus ?? updated.availability ?? 'NOT_AVAILABLE',
      ...(av
        ? {
            availabilityRecordId: av.id,
            availabilityLastVerifiedAt: new Date(av.lastVerifiedAt).toISOString(),
            availabilityUpdatedByStaffId: av.updatedByStaffId ?? null,
            availabilityUpdatedByStaffName: av.updatedByStaffName ?? null,
            availabilityInternalNotes: av.internalNotes ?? null,
          }
        : {}),
    };
  }

  async deleteConfiguration(id: string, isInternalStaff = true, expectedProjectId?: string): Promise<boolean> {
    if (!isInternalStaff) {
      throw new UnauthorizedError("Forbidden: Only authorized internal staff may delete configurations.");
    }

    const existing = await this.configurationRepository.findById(id);
    if (!existing) throw new NotFoundError(`Configuration with id '${id}' not found`);

    if (expectedProjectId && existing.projectId !== expectedProjectId) {
      throw new ValidationError(`Configuration '${id}' does not belong to project '${expectedProjectId}'.`);
    }

    return await this.configurationRepository.delete(id);
  }

  async createMedia(projectId: string, data: Omit<ProjectMedia, 'id' | 'createdAt' | 'updatedAt'>, isInternalStaff = false): Promise<ProjectMedia> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    if (!data.url || !data.url.trim()) {
      throw new ValidationError("Media URL is required");
    }

    return await this.mediaRepository.create({
      projectId,
      mediaId: data.mediaId ?? (data as any).id ?? null,
      configurationId: data.configurationId || null,
      mediaType: data.mediaType || 'IMAGE',
      category: data.category,
      url: data.url.trim(),
      altText: data.altText || null,
      caption: data.caption || null,
      sortOrder: data.sortOrder ?? 0,
      isFeatured: data.isFeatured ?? false,
    });
  }

  async updateMedia(mediaId: string, data: Partial<ProjectMedia>, isInternalStaff = false): Promise<ProjectMedia> {
    const updated = await this.mediaRepository.update(mediaId, data);
    if (!updated) throw new NotFoundError(`Media with id '${mediaId}' not found`);
    return updated;
  }

  async deleteMedia(mediaId: string, isInternalStaff = false): Promise<boolean> {
    return await this.mediaRepository.delete(mediaId);
  }

  async createFaq(projectId: string, data: Omit<ProjectFaq, 'id' | 'createdAt' | 'updatedAt'>, isInternalStaff = false): Promise<ProjectFaq> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    if (!data.question || !data.question.trim()) {
      throw new ValidationError("FAQ question is required");
    }
    if (!data.answer || !data.answer.trim()) {
      throw new ValidationError("FAQ answer is required");
    }

    return await this.faqRepository.create({
      projectId,
      question: data.question.trim(),
      answer: data.answer.trim(),
      sortOrder: data.sortOrder ?? 0,
      isPublished: data.isPublished ?? true,
    });
  }

  async updateFaq(faqId: string, data: Partial<ProjectFaq>, isInternalStaff = false): Promise<ProjectFaq> {
    if (data.question !== undefined && (!data.question || !data.question.trim())) {
      throw new ValidationError("FAQ question cannot be empty");
    }
    if (data.answer !== undefined && (!data.answer || !data.answer.trim())) {
      throw new ValidationError("FAQ answer cannot be empty");
    }

    const updated = await this.faqRepository.update(faqId, data);
    if (!updated) throw new NotFoundError(`FAQ with id '${faqId}' not found`);
    return updated;
  }

  async deleteFaq(faqId: string, isInternalStaff = false): Promise<boolean> {
    return await this.faqRepository.delete(faqId);
  }

  async getFaqById(faqId: string): Promise<ProjectFaq | null> {
    return await this.faqRepository.findById(faqId);
  }

  /**
   * Retrieves all project FAQs across all projects enriched with canonical project metadata.
   */
  async getAllFaqsWithProjects(): Promise<ProjectFaqWithProject[]> {
    const [allFaqs, allProjects, allDevs, allLocs] = await Promise.all([
      this.faqRepository.findAll(),
      this.projectRepository.findAll(),
      this.developerRepository.list().catch(() => []),
      this.locationRepository.findAll().catch(() => []),
    ]);

    const projectMap = new Map<string, Project>();
    for (const p of allProjects) {
      projectMap.set(p.id, p);
    }

    const devMap = new Map<string, string>();
    for (const d of allDevs) {
      devMap.set(d.id, d.name);
    }

    const locMap = new Map<string, string>();
    for (const l of allLocs) {
      locMap.set(l.id, l.name);
    }

    return allFaqs.map(faq => {
      const project = projectMap.get(faq.projectId);
      return {
        id: faq.id,
        projectId: faq.projectId,
        projectName: project?.name || 'Unknown Project',
        projectSlug: project?.slug || '',
        developerName: project?.developerId ? devMap.get(project.developerId) || null : null,
        developerId: project?.developerId || null,
        locationName: project?.locationId ? locMap.get(project.locationId) || null : null,
        question: faq.question,
        answer: faq.answer,
        sortOrder: faq.sortOrder ?? 0,
        isPublished: faq.isPublished ?? true,
        createdAt: faq.createdAt,
        updatedAt: faq.updatedAt,
      };
    });
  }

  async getFaqCoverageAnalysis(): Promise<{
    summary: {
      totalPublishedProjects: number;
      projectsWithFaqs: number;
      projectsNeedingAttention: number;
      projectsWithNoFaqs: number;
    };
    projects: Array<{
      projectId: string;
      projectName: string;
      projectSlug: string;
      developerName: string | null;
      developerId: string | null;
      publishedFaqCount: number;
      draftFaqCount: number;
      coverageStatus: 'NO_FAQS' | 'NEEDS_ATTENTION' | 'GOOD_COVERAGE';
      missingTopics: string[];
      coveredTopics: string[];
      applicableTopicsCount: number;
      recommendedAction: string;
    }>;
  }> {
    const [allProjects, allFaqs, allDevs, allConfigs, allAmenities, allRera] = await Promise.all([
      this.projectRepository.findAll(),
      this.faqRepository.findAll(),
      this.developerRepository.list().catch(() => []),
      this.configurationRepository.findAll().catch(() => []),
      this.amenityRepository.findAll().catch(() => []),
      this.reraRepository.findAll().catch(() => []),
    ]);

    const devMap = new Map<string, string>();
    for (const d of allDevs) {
      devMap.set(d.id, d.name);
    }

    const configsByProject = new Map<string, any[]>();
    for (const c of allConfigs) {
      const list = configsByProject.get(c.projectId) || [];
      list.push(c);
      configsByProject.set(c.projectId, list);
    }

    const amenitiesByProject = new Map<string, any[]>();
    for (const a of allAmenities) {
      const list = amenitiesByProject.get(a.projectId) || [];
      list.push(a);
      amenitiesByProject.set(a.projectId, list);
    }

    const reraByProject = new Map<string, any>();
    for (const r of allRera) {
      reraByProject.set(r.projectId, r);
    }

    const faqsByProject = new Map<string, any[]>();
    for (const f of allFaqs) {
      const list = faqsByProject.get(f.projectId) || [];
      list.push(f);
      faqsByProject.set(f.projectId, list);
    }

    const publishedProjects = allProjects.filter(p => {
      const isPub = p.lifecycleStatus ? p.lifecycleStatus === 'PUBLISHED' : p.isPublished !== false;
      return isPub;
    });

    let projectsWithFaqsCount = 0;
    let projectsNeedingAttentionCount = 0;
    let projectsWithNoFaqsCount = 0;

    const projectAnalysis = publishedProjects.map(project => {
      const pFaqs = faqsByProject.get(project.id) || [];
      const publishedFaqs = pFaqs.filter(f => f.isPublished !== false);
      const draftFaqs = pFaqs.filter(f => f.isPublished === false);

      const hasDescription = Boolean(project.description || project.shortDescription);
      const hasConfigs = (configsByProject.get(project.id) || []).length > 0;
      const hasAmenities = (amenitiesByProject.get(project.id) || []).length > 0;
      const hasLocation = Boolean(project.locationId);
      const hasRera = Boolean(reraByProject.get(project.id) || project.reraRegistrationNumber);
      const hasPricing = Boolean(project.startingPrice || hasConfigs);
      const hasPossession = Boolean(project.possession || project.possessionDate);

      const combinedFaqText = publishedFaqs.map(f => `${f.question} ${f.answer}`.toLowerCase()).join(' ');

      const coveredTopics: string[] = [];
      const missingTopics: string[] = [];

      const checkTopic = (topicName: string, isApplicable: boolean, keywords: string[]) => {
        if (!isApplicable) return;
        const covered = keywords.some(kw => combinedFaqText.includes(kw));
        if (covered) {
          coveredTopics.push(topicName);
        } else {
          missingTopics.push(topicName);
        }
      };

      checkTopic('Overview & About', hasDescription, ['overview', 'about', 'project', 'what is', 'builder', 'developer']);
      checkTopic('Configurations & Sizes', hasConfigs, ['bhk', 'bedroom', 'apartment', 'configuration', 'unit', 'size', 'carpet area']);
      checkTopic('Amenities & Facilities', hasAmenities, ['amenity', 'amenities', 'clubhouse', 'pool', 'gym', 'sports', 'facility']);
      checkTopic('Location & Connectivity', hasLocation, ['location', 'connectivity', 'station', 'airport', 'road', 'distance', 'near']);
      checkTopic('RERA Approvals', hasRera, ['rera', 'approval', 'legal', 'registration', 'verified']);
      checkTopic('Pricing & Payment', hasPricing, ['price', 'pricing', 'payment', 'cost', 'sqft', 'budget']);
      checkTopic('Possession Schedule', hasPossession, ['possession', 'completion', 'move-in', 'handover', 'status']);

      const applicableCount = coveredTopics.length + missingTopics.length;

      let coverageStatus: 'NO_FAQS' | 'NEEDS_ATTENTION' | 'GOOD_COVERAGE' = 'GOOD_COVERAGE';
      let recommendedAction = 'Review published FAQ coverage';

      if (publishedFaqs.length === 0) {
        coverageStatus = 'NO_FAQS';
        projectsWithNoFaqsCount++;
        recommendedAction = 'Add baseline project FAQs (Overview, Configs, Location)';
      } else if (publishedFaqs.length < 5 || missingTopics.length > 0) {
        coverageStatus = 'NEEDS_ATTENTION';
        projectsNeedingAttentionCount++;
        recommendedAction = `Add missing FAQs for: ${missingTopics.slice(0, 3).join(', ')}`;
      } else {
        projectsWithFaqsCount++;
      }

      if (publishedFaqs.length > 0 && coverageStatus !== 'NO_FAQS' && coverageStatus !== 'NEEDS_ATTENTION') {
        projectsWithFaqsCount++;
      }

      const devName = project.developerId ? devMap.get(project.developerId) || null : null;

      return {
        projectId: project.id,
        projectName: project.name,
        projectSlug: project.slug,
        developerName: devName,
        developerId: project.developerId || null,
        publishedFaqCount: publishedFaqs.length,
        draftFaqCount: draftFaqs.length,
        coverageStatus,
        missingTopics,
        coveredTopics,
        applicableTopicsCount: applicableCount,
        recommendedAction,
      };
    });

    const statusPriority = { NO_FAQS: 0, NEEDS_ATTENTION: 1, GOOD_COVERAGE: 2 };
    projectAnalysis.sort((a, b) => {
      const pDiff = statusPriority[a.coverageStatus] - statusPriority[b.coverageStatus];
      if (pDiff !== 0) return pDiff;
      return a.projectName.localeCompare(b.projectName);
    });

    return {
      summary: {
        totalPublishedProjects: publishedProjects.length,
        projectsWithFaqs: projectAnalysis.filter(p => p.publishedFaqCount > 0).length,
        projectsNeedingAttention: projectsNeedingAttentionCount,
        projectsWithNoFaqs: projectsWithNoFaqsCount,
      },
      projects: projectAnalysis,
    };
  }

  async upsertRera(projectId: string, data: Partial<ProjectRera>, isInternalStaff = false): Promise<ProjectRera> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    const existingRera = await this.reraRepository.findByProjectId(projectId);
    const status = data.status ?? existingRera?.status ?? 'NOT_PROVIDED';

    if (status === 'VERIFIED' && !isInternalStaff) {
      throw new ValidationError("Unauthorized verification: Only authorized internal staff may mark RERA verified.");
    }

    const locationPath = project.locationId ? await this.resolveLocationPath(project.locationId).catch(() => []) : [];
    const effectiveRegNumber = data.registrationNumber ?? existingRera?.registrationNumber ?? null;
    const resolvedAuthority = resolveReraAuthority({
      explicitAuthority: data.authority ?? existingRera?.authority,
      registrationNumber: effectiveRegNumber,
      locationPath,
    });

    return await this.reraRepository.upsert({
      projectId,
      status,
      authority: resolvedAuthority,
      registrationNumber: effectiveRegNumber,
      verifiedAt: status === 'VERIFIED' ? (existingRera?.verifiedAt || new Date()) : null,
      verifiedBy: status === 'VERIFIED' ? (data.verifiedBy ?? existingRera?.verifiedBy ?? 'staff') : null,
      internalNotes: data.internalNotes !== undefined ? data.internalNotes : existingRera?.internalNotes ?? null,
    });
  }

  async getSeoByProjectId(projectId: string): Promise<ProjectSeo | null> {
    return await this.seoRepository.findByProjectId(projectId);
  }

  async upsertSeo(projectId: string, data: { metaTitle?: string | null; metaDescription?: string | null; canonicalUrl?: string | null }, isInternalStaff = false): Promise<ProjectSeo> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    return await this.seoRepository.upsert({
      projectId,
      metaTitle: data.metaTitle ?? null,
      metaDescription: data.metaDescription ?? null,
      canonicalUrl: data.canonicalUrl ?? null,
    });
  }

  async attachAmenity(projectId: string, amenityId: string, isFeatured = false, sortOrder = 0, isInternalStaff = false): Promise<void> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    const masterAmenity = await this.amenityRepository.findById(amenityId);
    if (!masterAmenity) {
      throw new ValidationError(`Master amenity with id '${amenityId}' does not exist`);
    }

    await this.amenityRepository.associateWithProject(projectId, amenityId, isFeatured, sortOrder);
  }

  async attachAmenitiesBatch(
    projectId: string,
    items: Array<{ amenityId: string; isFeatured?: boolean; sortOrder?: number }>,
    _isInternalStaff = false
  ): Promise<import('@/src/domain/amenities/amenityAssociationBatch').AmenityBatchAttachResult> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    if (typeof this.amenityRepository.associateManyWithProject === 'function') {
      return await this.amenityRepository.associateManyWithProject(projectId, items);
    }

    // Fallback for custom repository mocks
    const attachedIds: string[] = [];
    const results: import('@/src/domain/amenities/amenityAssociationBatch').AmenityBatchItemResult[] = [];
    for (const item of items) {
      await this.amenityRepository.associateWithProject(
        projectId,
        item.amenityId,
        Boolean(item.isFeatured),
        item.sortOrder ?? 0
      );
      attachedIds.push(item.amenityId);
      results.push({ amenityId: item.amenityId, status: 'ATTACHED' });
    }
    return {
      attachedCount: attachedIds.length,
      skippedCount: 0,
      failedCount: 0,
      attachedIds,
      skippedIds: [],
      invalidIds: [],
      results,
    };
  }

  async updateProjectAmenity(
    projectId: string,
    amenityId: string,
    data: { isFeatured?: boolean; sortOrder?: number },
    _isInternalStaff = false
  ): Promise<{ amenityId: string; isFeatured: boolean; sortOrder: number }> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    if (typeof this.amenityRepository.updateProjectAmenity === 'function') {
      const updated = await this.amenityRepository.updateProjectAmenity(projectId, amenityId, data);
      if (!updated) {
        throw new NotFoundError(`Amenity '${amenityId}' is not attached to project '${projectId}'`);
      }
      return updated;
    }

    const existingList = await this.amenityRepository.findByProjectId(projectId);
    const existing = existingList.find((entry) => entry.amenity.id === amenityId);
    if (!existing) {
      throw new NotFoundError(`Amenity '${amenityId}' is not attached to project '${projectId}'`);
    }
    const nextIsFeatured =
      typeof data.isFeatured === 'boolean' ? data.isFeatured : existing.isFeatured;
    const nextSortOrder =
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? Math.max(0, Math.floor(data.sortOrder))
        : existing.sortOrder;

    await this.amenityRepository.associateWithProject(
      projectId,
      amenityId,
      nextIsFeatured,
      nextSortOrder
    );
    return { amenityId, isFeatured: nextIsFeatured, sortOrder: nextSortOrder };
  }

  async removeAmenity(projectId: string, amenityId: string, isInternalStaff = false): Promise<boolean> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    return await this.amenityRepository.dissociateFromProject(projectId, amenityId);
  }

  async publishProject(id: string, isInternalStaff = false): Promise<Project> {
    const project = await this.projectRepository.findById(id);
    if (!project) throw new NotFoundError(`Project with id '${id}' not found`);

    const errors: string[] = [];
    if (!project.name || !project.name.trim()) errors.push("Project name is required.");
    if (!project.slug || !project.slug.trim()) errors.push("Project slug is required.");
    if (!project.developerId) errors.push("Developer association is required.");
    if (!project.locationId) errors.push("Location association is required.");

    const dev = await this.developerRepository.findById(project.developerId);
    if (!dev) errors.push(`Developer with id '${project.developerId}' does not exist.`);
    const loc = await this.locationRepository.findById(project.locationId);
    if (!loc) errors.push(`Location with id '${project.locationId}' does not exist.`);

    const configs = await this.configurationRepository.findByProjectId(id);
    if (configs.length === 0) {
      errors.push("Published project must have at least one configuration.");
    }

    const media = await this.mediaRepository.findByProjectId(id);
    if (media.length === 0) {
      errors.push("Published project must have at least one image/media asset.");
    }

    if (errors.length > 0) {
      throw new ValidationError(`Publication failed with errors: ${errors.join(' ')}`);
    }

    return await this.updateProject(id, { lifecycleStatus: 'PUBLISHED', isPublished: true }, isInternalStaff);
  }

  async getConsiderationsByProjectId(projectId: string): Promise<ProjectConsideration[]> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);
    return await this.considerationRepository.findByProjectId(projectId);
  }

  async createConsideration(
    projectId: string,
    data: { section: ConsiderationSection; title: string; description: string; sortOrder?: number; isVisible?: boolean },
    isInternalStaff = false
  ): Promise<ProjectConsideration> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    if (data.section !== 'WHY_CONSIDER' && data.section !== 'THINGS_TO_KEEP_IN_MIND') {
      throw new ValidationError("Invalid section. Must be WHY_CONSIDER or THINGS_TO_KEEP_IN_MIND");
    }

    const title = data.title ? data.title.trim() : '';
    const description = data.description ? data.description.trim() : '';

    if (!title) throw new ValidationError("Consideration title is required");
    if (title.length > 150) throw new ValidationError("Consideration title must be 150 characters or less");
    if (!description) throw new ValidationError("Consideration description is required");
    if (description.length > 1000) throw new ValidationError("Consideration description must be 1000 characters or less");

    const combined = `${title} ${description}`;
    const FORBIDDEN_INVESTMENT_PATTERNS = [
      /guaranteed\s+appreciation/i,
      /guaranteed\s+returns?/i,
      /\broi\b/i,
      /investment\s+score/i,
      /best\s+investment/i,
      /highest\s+appreciation/i,
      /future\s+price\s+prediction/i,
      /guaranteed\s+rental/i,
      /guaranteed\s+resale/i,
      /market\s+prediction/i,
      /ai\s+score/i,
    ];
    for (const pattern of FORBIDDEN_INVESTMENT_PATTERNS) {
      if (pattern.test(combined)) {
        throw new ValidationError(
          "Editorial content safety violation: Financial/investment guarantees, ROI claims, and speculative market predictions are strictly prohibited."
        );
      }
    }

    return await this.considerationRepository.create({
      projectId,
      section: data.section,
      title,
      description,
      sourceType: 'EDITORIAL',
      sortOrder: data.sortOrder ?? 0,
      isVisible: data.isVisible ?? true,
    });
  }

  async updateConsideration(
    id: string,
    data: { title?: string; description?: string; isVisible?: boolean; sortOrder?: number },
    isInternalStaff = false
  ): Promise<ProjectConsideration> {
    const existing = await this.considerationRepository.findById(id);
    if (!existing) throw new NotFoundError(`Consideration with id '${id}' not found`);

    const title = data.title !== undefined ? data.title.trim() : existing.title;
    const description = data.description !== undefined ? data.description.trim() : existing.description;

    if (!title) throw new ValidationError("Consideration title cannot be empty");
    if (title.length > 150) throw new ValidationError("Consideration title must be 150 characters or less");
    if (!description) throw new ValidationError("Consideration description cannot be empty");
    if (description.length > 1000) throw new ValidationError("Consideration description must be 1000 characters or less");

    const combined = `${title} ${description}`;
    const FORBIDDEN_INVESTMENT_PATTERNS = [
      /guaranteed\s+appreciation/i,
      /guaranteed\s+returns?/i,
      /\broi\b/i,
      /investment\s+score/i,
      /best\s+investment/i,
      /highest\s+appreciation/i,
      /future\s+price\s+prediction/i,
      /guaranteed\s+rental/i,
      /guaranteed\s+resale/i,
      /market\s+prediction/i,
      /ai\s+score/i,
    ];
    for (const pattern of FORBIDDEN_INVESTMENT_PATTERNS) {
      if (pattern.test(combined)) {
        throw new ValidationError(
          "Editorial content safety violation: Financial/investment guarantees, ROI claims, and speculative market predictions are strictly prohibited."
        );
      }
    }

    const updated = await this.considerationRepository.update(id, {
      title,
      description,
      isVisible: data.isVisible !== undefined ? data.isVisible : existing.isVisible,
      sortOrder: data.sortOrder !== undefined ? data.sortOrder : existing.sortOrder,
    });

    if (!updated) throw new NotFoundError(`Consideration with id '${id}' not found`);
    return updated;
  }

  async deleteConsideration(id: string, isInternalStaff = false): Promise<boolean> {
    const existing = await this.considerationRepository.findById(id);
    if (!existing) throw new NotFoundError(`Consideration with id '${id}' not found`);
    return await this.considerationRepository.delete(id);
  }

  async reorderConsiderations(
    projectId: string,
    section: ConsiderationSection,
    orderedIds: string[],
    isInternalStaff = false
  ): Promise<void> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundError(`Project with id '${projectId}' not found`);

    await this.considerationRepository.reorder(projectId, section, orderedIds);
  }
}

// Instantiate and export singleton
import {
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
  projectFaqRepository,
  projectSeoRepository,
  projectConsiderationRepository,
  newBookingAvailabilityRepository,
} from "../../../infrastructure/repositories/projectProvider";
import { developerRepository, developerMediaRepository } from "../../../infrastructure/repositories/developerProvider";
import { locationRepository } from "../../../infrastructure/repositories/locationProvider";

export const projectIntelligenceService = new ProjectIntelligenceService(
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
  projectFaqRepository,
  developerRepository,
  locationRepository,
  projectSeoRepository,
  projectConsiderationRepository,
  newBookingAvailabilityRepository
);
