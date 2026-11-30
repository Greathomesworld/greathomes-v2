import { ProjectConsiderationRepository } from "@/src/domain/repositories/projectRepository";
import {
  NewBookingAvailabilityRepository,
  NewBookingAvailabilityRepositoryMemory,
} from "@/src/domain/projects/repositories/newBookingRepository";
import { ProjectConsiderationRepositoryPostgres } from "./postgres/projectConsiderationRepositoryPostgres";
import { ProjectConsiderationRepositoryMemory } from "./memory/projectConsiderationRepositoryMemory";
import { NewBookingAvailabilityRepositoryPostgres } from "./postgres/newBookingRepositoryPostgres";

export {
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
  projectFaqRepository,
  projectSeoRepository,
} from "./memory/projectRepositoryMemory";

import { createDualPersistenceRepository } from "@/src/lib/persistenceGuard";

export const projectConsiderationRepository: ProjectConsiderationRepository = createDualPersistenceRepository<ProjectConsiderationRepository>({
  key: 'projectConsideration',
  createPostgres: () => new ProjectConsiderationRepositoryPostgres(),
  createMemory: () => new ProjectConsiderationRepositoryMemory(),
});

export const newBookingAvailabilityRepository: NewBookingAvailabilityRepository = createDualPersistenceRepository<NewBookingAvailabilityRepository>({
  key: 'newBookingAvailability',
  createPostgres: () => new NewBookingAvailabilityRepositoryPostgres(),
  createMemory: () => new NewBookingAvailabilityRepositoryMemory(),
});

