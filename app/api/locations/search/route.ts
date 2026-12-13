import { NextRequest, NextResponse } from 'next/server';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { projectRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { getDb } from '@/src/db/client';
import {
  searchCanonicalLocations,
  type CanonicalLocationSearchResult,
  type SearchableProjectHintInput,
} from '@/src/domain/locations/locationSearch';

const MAX_QUERY_LENGTH = 100;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;

// Lightweight in-memory TTL cache for published project hints (avoids DB queries per keystroke)
let cachedProjects: SearchableProjectHintInput[] | null = null;
let cachedProjectsAt = 0;
const PROJECT_HINT_CACHE_TTL_MS = 15_000;

async function getPublishedProjectHints(): Promise<SearchableProjectHintInput[]> {
  const now = Date.now();
  if (cachedProjects && now - cachedProjectsAt < PROJECT_HINT_CACHE_TTL_MS) {
    return cachedProjects;
  }
  try {
    const allProjects = await projectRepository.findAll();
    const published = allProjects
      .filter((p) => String(p.status || '').toUpperCase() === 'PUBLISHED' && Boolean(p.locationId))
      .map((p) => ({
        id: p.id,
        name: p.name,
        locationId: p.locationId,
        status: p.status,
      }));
    cachedProjects = published;
    cachedProjectsAt = now;
    return published;
  } catch {
    return cachedProjects || [];
  }
}

export interface ExecuteLocationSearchResponse {
  query: string;
  count: number;
  locations: CanonicalLocationSearchResult[];
}

export async function executeLocationSearchQuery(params: {
  q?: string | null;
  limit?: string | number | null;
}): Promise<ExecuteLocationSearchResponse> {
  const db = getDb();
  if (!db) {
    await ensureSeedData();
  }

  const rawQuery = typeof params.q === 'string' ? params.q.trim().slice(0, MAX_QUERY_LENGTH) : '';
  const parsedLimit = Number(params.limit ?? DEFAULT_LIMIT);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(MAX_LIMIT, Math.max(1, Math.floor(parsedLimit)))
    : DEFAULT_LIMIT;

  const allLocations = await locationRepository.findAll();
  const projectHints = rawQuery.length >= 2 ? await getPublishedProjectHints() : [];

  const results = searchCanonicalLocations(allLocations, rawQuery, {
    limit,
    projects: projectHints,
  });

  return {
    query: rawQuery,
    count: results.length,
    locations: results,
  };
}

/**
 * GET /api/locations/search?q=<query>&limit=<1..25>
 *
 * Read-only canonical location autocomplete endpoint.
 * - Searches published canonical locations in the Great Homes `locations` catalogue.
 * - Supports exact name, curated aliases, prefix, partial/token, fuzzy typo tolerance,
 *   and published project-to-location reference hints.
 * - Never creates new canonical locations from search queries.
 * - Never leaks draft, archived, or non-canonical test locations.
 */
export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get('q') ?? '';
    const limitParam = request.nextUrl.searchParams.get('limit');

    if (q.length > MAX_QUERY_LENGTH) {
      return NextResponse.json(
        { error: `Search query cannot exceed ${MAX_QUERY_LENGTH} characters.` },
        { status: 400 }
      );
    }

    const payload = await executeLocationSearchQuery({
      q,
      limit: limitParam,
    });

    const response = NextResponse.json(payload);
    response.headers.set(
      'Cache-Control',
      'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
    );
    return response;
  } catch (error: any) {
    console.error('[Locations Search GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { error: 'Unable to search locations right now.' },
      { status: 500 }
    );
  }
}
