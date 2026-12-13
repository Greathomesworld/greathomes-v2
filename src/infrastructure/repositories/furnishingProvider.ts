import {
  MemoryFurnishingRepository,
  type FurnishingRepository,
} from '@/src/domain/furnishings/repositories/furnishingRepository';
import { FurnishingRepositoryPostgres } from './postgres/furnishingRepositoryPostgres';
import { createDualPersistenceRepository } from '@/src/lib/persistenceGuard';

export const furnishingRepository: FurnishingRepository =
  createDualPersistenceRepository<FurnishingRepository>({
    key: 'furnishings',
    createPostgres: () => new FurnishingRepositoryPostgres(),
    createMemory: () => new MemoryFurnishingRepository(),
  });
