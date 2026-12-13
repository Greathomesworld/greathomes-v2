import { isPublicCanonicalLocation } from './locationRegionMapper';

export type LocationSearchMatchType =
  | 'FEATURED'
  | 'EXACT_NAME'
  | 'EXACT_ALIAS'
  | 'PREFIX'
  | 'PARTIAL'
  | 'FUZZY'
  | 'PROJECT_HINT';

export interface SearchableLocationInput {
  id: string;
  name: string;
  slug: string;
  type: string;
  parentId?: string | null;
  status?: string;
  featured?: boolean;
}

export interface SearchableProjectHintInput {
  id: string;
  name: string;
  locationId: string;
  status?: string;
}

export interface CanonicalLocationSearchResult {
  id: string;
  name: string;
  slug: string;
  type: string;
  parentId: string | null;
  parentName: string | null;
  regionLabel: string;
  displayLabel: string;
  matchType: LocationSearchMatchType;
  matchedAlias?: string | null;
  matchedViaProject?: string | null;
}

export interface CanonicalLocationSearchOptions {
  limit?: number;
  projects?: readonly SearchableProjectHintInput[];
}

const EXCLUDED_SELECTABLE_TYPES = new Set(['STATE', 'CITY', 'DISTRICT', 'DISCOVERY_REGION']);

/**
 * Curated, factual alternate spellings, Roman/Arabic numeral equivalents, and official local
 * road/municipality aliases mapped strictly to real canonical slugs in the Great Homes catalogue.
 * Distinct localities are never equated.
 */
export const CURATED_LOCATION_SEARCH_ALIASES: Record<string, readonly string[]> = {
  'new-town': ['Newtown', 'New Town Kolkata', 'Newtown Kolkata'],
  'salt-lake': ['Bidhannagar', 'Salt Lake City', 'Saltlake', 'Saltlake City'],
  'sector-i': ['Salt Lake Sector 1', 'Sector 1', 'Sector 1 Salt Lake', 'Salt Lake Sec 1'],
  'sector-ii': ['Salt Lake Sector 2', 'Sector 2', 'Sector 2 Salt Lake', 'Salt Lake Sec 2'],
  'sector-iii': ['Salt Lake Sector 3', 'Sector 3', 'Sector 3 Salt Lake', 'Salt Lake Sec 3'],
  'sector-iv': ['Salt Lake Sector 4', 'Sector 4', 'Sector 4 Salt Lake', 'Salt Lake Sec 4'],
  'sector-v': [
    'Salt Lake Sector 5',
    'Sector 5',
    'Sector 5 Salt Lake',
    'Salt Lake Sec 5',
    'Salt Lake IT Hub',
  ],
  'action-area-1': ['Action Area 1', 'New Town Action Area 1', 'AA1', 'AA 1', 'AA I'],
  'action-area-1a': ['Action Area 1A', 'AA 1A', 'AA1A'],
  'action-area-1b': ['Action Area 1B', 'AA 1B', 'AA1B'],
  'action-area-1c': ['Action Area 1C', 'AA 1C', 'AA1C'],
  'action-area-1d': ['Action Area 1D', 'AA 1D', 'AA1D'],
  'action-area-2': ['Action Area 2', 'New Town Action Area 2', 'AA2', 'AA 2', 'AA II'],
  'action-area-2a': ['Action Area 2A', 'AA 2A', 'AA2A'],
  'action-area-2b': ['Action Area 2B', 'AA 2B', 'AA2B'],
  'action-area-2c': ['Action Area 2C', 'AA 2C', 'AA2C'],
  'action-area-2d': ['Action Area 2D', 'AA 2D', 'AA2D'],
  'action-area-2e': ['Action Area 2E', 'AA 2E', 'AA2E'],
  'action-area-3': ['Action Area 3', 'New Town Action Area 3', 'AA3', 'AA 3', 'AA III'],
  'action-area-3a': ['Action Area 3A', 'AA 3A', 'AA3A'],
  'action-area-3b': ['Action Area 3B', 'AA 3B', 'AA3B'],
  'action-area-3c': ['Action Area 3C', 'AA 3C', 'AA3C'],
  'action-area-3e': ['Action Area 3E', 'AA 3E', 'AA3E'],
  'action-area-3g': ['Action Area 3G', 'AA 3G', 'AA3G'],
  'dlf-2-it-park-belt': ['DLF 2', 'DLF II', 'New Town IT Park'],
  'city-centre-salt-lake': ['City Centre 1', 'CC1'],
  keshtopur: ['Kestopur', 'Krishnapur'],
  bhowanipore: ['Bhawanipore', 'Bhawanipur', 'Bhabanipur', 'Bhowanipur'],
  ballygunge: ['Ballygunj', 'Baliganj', 'Ballyganj'],
  alipore: ['Alipur'],
  'new-alipore': ['New Alipur'],
  'em-bypass': ['E.M. Bypass', 'Eastern Metropolitan Bypass', 'EM By Pass'],
  'dum-dum': ['Dumdum', 'Dum-Dum'],
  'lake-town': ['Laketown'],
  tollygunge: ['Tollygunj', 'Tollyganj', 'Tolly'],
  gariahat: ['Gariyahat'],
  kidderpore: ['Khidderpore', 'Khidirpur', 'Kidderpur'],
  'bbd-bagh': ['BBD Bagh', 'Dalhousie', 'Dalhousie Square'],
  'theatre-road': ['Shakespeare Sarani'],
  'camac-street': ['Abanindranath Thakur Sarani'],
  'park-street': ['Mother Teresa Sarani'],
  rashbehari: ['Rashbehari Crossing', 'Rash Behari'],
  'rashbehari-avenue': ['Rash Behari Avenue'],
  baghajatin: ['Bagha Jatin'],
  shukhobrishti: ['Sukhobrishti'],
  tangra: ['Chinatown', 'China Town'],
  'rajarhat-chowmatha': ['Rajarhat Main Road', 'Rajarhat Crossing'],
  'vip-road': ['V.I.P. Road', 'Kazi Nazrul Islam Avenue'],
};

/**
 * Normalizes a locality query or canonical name for accent/punctuation/case-insensitive matching.
 */
export function normalizeLocationText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[._\-\/,()'"`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function compactLocationText(normalized: string): string {
  return normalized.replace(/\s+/g, '');
}

/**
 * Computes Optimal String Alignment (restricted Damerau-Levenshtein) edit distance
 * so single-character insertions, deletions, substitutions, and adjacent transpositions
 * (e.g. "Newtwon" -> "Newtown", "Salte" -> "Salt", "Rajarht" -> "Rajarhat") are caught accurately.
 */
export function damerauLevenshteinDistance(a: string, b: string, maxLimit = 3): number {
  const lenA = a.length;
  const lenB = b.length;
  if (a === b) return 0;
  if (Math.abs(lenA - lenB) > maxLimit) return maxLimit + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0)
  );
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxLimit + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1); // adjacent transposition
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxLimit) {
      return maxLimit + 1;
    }
  }

  return dp[lenA][lenB];
}

function isConservativeFuzzyMatch(queryTerm: string, candidateTerm: string): number | null {
  if (!queryTerm || !candidateTerm) return null;
  if (queryTerm.length < 4 || candidateTerm.length < 4) return null;

  const maxLen = Math.max(queryTerm.length, candidateTerm.length);
  const allowedDistance = maxLen <= 6 ? 1 : 2;

  if (Math.abs(queryTerm.length - candidateTerm.length) > allowedDistance) {
    return null;
  }

  // Guard against wildly unrelated words by requiring matching start char or transposed first 2 chars
  const firstCharMatches =
    queryTerm[0] === candidateTerm[0] ||
    (queryTerm.length >= 2 &&
      candidateTerm.length >= 2 &&
      queryTerm[0] === candidateTerm[1] &&
      queryTerm[1] === candidateTerm[0]);
  if (!firstCharMatches) {
    return null;
  }

  const dist = damerauLevenshteinDistance(queryTerm, candidateTerm, allowedDistance);
  if (dist > allowedDistance) return null;
  if (dist / maxLen > 0.28) return null;

  return dist;
}

function buildLocationDisplayMeta(
  loc: SearchableLocationInput,
  byId: Map<string, SearchableLocationInput>,
  nameCounts: Map<string, number>
): { parentName: string | null; regionLabel: string; displayLabel: string } {
  const baseName = String(loc.name || '').trim();
  const parent = loc.parentId ? byId.get(String(loc.parentId)) : null;
  const parentName = parent ? String(parent.name || '').trim() : null;
  const parentType = String(parent?.type || '').toUpperCase();
  const locType = String(loc.type || '').toUpperCase();
  const isAmbiguous = (nameCounts.get(baseName.toLowerCase()) || 0) > 1;

  const grandParent = parent?.parentId ? byId.get(String(parent.parentId)) : null;
  const grandParentName = grandParent ? String(grandParent.name || '').trim() : null;
  const grandParentType = String(grandParent?.type || '').toUpperCase();

  const cityName =
    parentType === 'CITY'
      ? parentName
      : grandParentType === 'CITY'
        ? grandParentName
        : 'Kolkata';

  const parentIsLocality =
    Boolean(parentName) &&
    parentType !== 'STATE' &&
    parentType !== 'CITY' &&
    parentType !== 'DISTRICT' &&
    !baseName.toLowerCase().includes(parentName!.toLowerCase());

  const regionLabel = parentIsLocality
    ? cityName && cityName.toLowerCase() !== parentName!.toLowerCase()
      ? `${parentName} · ${cityName}`
      : parentName!
    : cityName || 'Kolkata';

  const displayLabel =
    (locType === 'NEIGHBOURHOOD' || isAmbiguous) && parentIsLocality
      ? `${baseName} (${parentName})`
      : baseName;

  return {
    parentName: parentIsLocality ? parentName : cityName,
    regionLabel,
    displayLabel,
  };
}

interface ScoredCandidate {
  result: CanonicalLocationSearchResult;
  score: number;
  featured: boolean;
  isArea: boolean;
}

/**
 * Searches published canonical locations using a deterministic 5-tier ranking strategy:
 *   1. Exact canonical name match
 *   2. Exact curated alias / slug match
 *   3. Prefix match (canonical name, alias, or word-start)
 *   4. Partial / multi-token match (including parent locality context)
 *   5. Conservative typo-tolerant fuzzy match (Damerau-Levenshtein)
 * Plus optional published project-name hints mapped to their canonical `locationId`.
 *
 * Strictly read-only: NEVER creates or mutates canonical locations.
 */
export function searchCanonicalLocations(
  rawLocations: readonly SearchableLocationInput[],
  rawQuery: string,
  options?: CanonicalLocationSearchOptions
): CanonicalLocationSearchResult[] {
  const limit = Math.min(25, Math.max(1, Math.floor(options?.limit ?? 10)));
  if (!Array.isArray(rawLocations) || rawLocations.length === 0) {
    return [];
  }

  const canonicalAll = rawLocations.filter((loc) => isPublicCanonicalLocation(loc as any));
  const byId = new Map<string, SearchableLocationInput>(
    canonicalAll.map((loc) => [String(loc.id), loc])
  );

  const selectable = canonicalAll.filter(
    (loc) => !EXCLUDED_SELECTABLE_TYPES.has(String(loc.type || '').toUpperCase())
  );

  const nameCounts = new Map<string, number>();
  for (const loc of selectable) {
    const key = String(loc.name || '').trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }

  const normalizedQuery = normalizeLocationText(rawQuery || '');
  const compactQuery = compactLocationText(normalizedQuery);

  // Empty query -> return popular/featured canonical AREA locations first
  if (!normalizedQuery) {
    return selectable
      .map((loc) => {
        const meta = buildLocationDisplayMeta(loc, byId, nameCounts);
        const isArea = String(loc.type || '').toUpperCase() === 'AREA';
        return {
          loc,
          meta,
          isArea,
          featured: Boolean(loc.featured),
        };
      })
      .sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        if (a.isArea !== b.isArea) return a.isArea ? -1 : 1;
        return a.meta.displayLabel.localeCompare(b.meta.displayLabel);
      })
      .slice(0, limit)
      .map(({ loc, meta }) => ({
        id: String(loc.id),
        name: String(loc.name).trim(),
        slug: String(loc.slug || ''),
        type: String(loc.type || 'AREA'),
        parentId: loc.parentId ? String(loc.parentId) : null,
        parentName: meta.parentName,
        regionLabel: meta.regionLabel,
        displayLabel: meta.displayLabel,
        matchType: 'FEATURED' as const,
        matchedAlias: null,
        matchedViaProject: null,
      }));
  }

  const queryTokens = normalizedQuery.split(' ').filter(Boolean);
  const scoredById = new Map<string, ScoredCandidate>();

  for (const loc of selectable) {
    const slug = String(loc.slug || '').trim().toLowerCase();
    const baseName = String(loc.name || '').trim();
    const normName = normalizeLocationText(baseName);
    const compactName = compactLocationText(normName);
    const nameTokens = normName.split(' ').filter(Boolean);
    const meta = buildLocationDisplayMeta(loc, byId, nameCounts);
    const normParent = meta.parentName ? normalizeLocationText(meta.parentName) : '';
    const compositeText = normParent ? `${normName} ${normParent}` : normName;
    const compositeTokens = compositeText.split(' ').filter(Boolean);

    const aliases = CURATED_LOCATION_SEARCH_ALIASES[slug] || [];
    const normalizedAliases = aliases.map((alias) => ({
      raw: alias,
      norm: normalizeLocationText(alias),
      compact: compactLocationText(normalizeLocationText(alias)),
    }));

    const isArea = String(loc.type || '').toUpperCase() === 'AREA';
    const featured = Boolean(loc.featured);
    const hierarchyBonus = (isArea ? 18 : 0) + (featured ? 8 : 0);

    let bestScore = 0;
    let matchType: LocationSearchMatchType | null = null;
    let matchedAlias: string | null = null;

    // Tier 1: Exact canonical name match
    if (normName === normalizedQuery || compactName === compactQuery) {
      bestScore = 1000 + hierarchyBonus;
      matchType = 'EXACT_NAME';
    }

    // Tier 2: Exact alias or slug match
    if (!matchType) {
      const exactAlias = normalizedAliases.find(
        (a) => a.norm === normalizedQuery || a.compact === compactQuery
      );
      if (exactAlias) {
        bestScore = 920 + hierarchyBonus;
        matchType = 'EXACT_ALIAS';
        matchedAlias = exactAlias.raw;
      } else if (slug === normalizedQuery || normalizeLocationText(slug) === normalizedQuery) {
        bestScore = 910 + hierarchyBonus;
        matchType = 'EXACT_ALIAS';
      }
    }

    // Tier 3: Prefix match (full name prefix, alias prefix, or word-start prefix)
    if (!matchType) {
      if (normName.startsWith(normalizedQuery) || compactName.startsWith(compactQuery)) {
        const lengthTightness = Math.max(0, 20 - Math.min(20, normName.length - normalizedQuery.length));
        bestScore = 820 + hierarchyBonus + lengthTightness;
        matchType = 'PREFIX';
      } else {
        const prefixAlias = normalizedAliases.find(
          (a) => a.norm.startsWith(normalizedQuery) || a.compact.startsWith(compactQuery)
        );
        if (prefixAlias) {
          bestScore = 795 + hierarchyBonus;
          matchType = 'PREFIX';
          matchedAlias = prefixAlias.raw;
        } else if (nameTokens.some((tok) => tok.startsWith(normalizedQuery))) {
          bestScore = 770 + hierarchyBonus;
          matchType = 'PREFIX';
        }
      }
    }

    // Tier 4: Partial / multi-token match (including parent locality context)
    if (!matchType && normalizedQuery.length >= 2) {
      if (queryTokens.length > 1) {
        const allTokensInComposite = queryTokens.every((qt) =>
          compositeTokens.some((ct) => ct.startsWith(qt) || ct.includes(qt))
        );
        const allTokensInAlias = normalizedAliases.find((a) => {
          const aTokens = a.norm.split(' ').filter(Boolean);
          return queryTokens.every((qt) =>
            aTokens.some((at) => at.startsWith(qt) || at.includes(qt))
          );
        });
        if (allTokensInComposite) {
          // Prefer matches where tokens match the locality name directly vs mostly parent
          const directHits = queryTokens.filter((qt) =>
            nameTokens.some((nt) => nt.startsWith(qt) || nt.includes(qt))
          ).length;
          if (directHits > 0) {
            bestScore = 680 + directHits * 12 + hierarchyBonus;
            matchType = 'PARTIAL';
          }
        } else if (allTokensInAlias) {
          bestScore = 665 + hierarchyBonus;
          matchType = 'PARTIAL';
          matchedAlias = allTokensInAlias.raw;
        }
      } else {
        if (normName.includes(normalizedQuery) || compactName.includes(compactQuery)) {
          bestScore = 660 + hierarchyBonus;
          matchType = 'PARTIAL';
        } else {
          const partialAlias = normalizedAliases.find(
            (a) => a.norm.includes(normalizedQuery) || a.compact.includes(compactQuery)
          );
          if (partialAlias) {
            bestScore = 640 + hierarchyBonus;
            matchType = 'PARTIAL';
            matchedAlias = partialAlias.raw;
          }
        }
      }
    }

    // Tier 5: Conservative typo-tolerant fuzzy match
    if (!matchType && compactQuery.length >= 4) {
      let minDist: number | null = null;
      let fuzzyAlias: string | null = null;

      const fullDist = isConservativeFuzzyMatch(compactQuery, compactName);
      if (fullDist !== null) {
        minDist = fullDist;
      }

      // Check individual name tokens for single-token queries
      if (queryTokens.length === 1) {
        for (const tok of nameTokens) {
          const d = isConservativeFuzzyMatch(queryTokens[0], tok);
          if (d !== null && (minDist === null || d < minDist)) {
            minDist = d;
          }
        }
      }

      // Check curated aliases for typo tolerance (e.g. "Bidhanagar" -> "Bidhannagar" -> Salt Lake)
      for (const a of normalizedAliases) {
        const d = isConservativeFuzzyMatch(compactQuery, a.compact);
        if (d !== null && (minDist === null || d < minDist)) {
          minDist = d;
          fuzzyAlias = a.raw;
        }
      }

      // Check multi-token fuzzy (e.g., "Salte Lake" -> "Salt Lake", "New twon" -> "New Town")
      if (minDist === null && queryTokens.length > 1 && queryTokens.length === nameTokens.length) {
        let totalDist = 0;
        let allMatched = true;
        for (let i = 0; i < queryTokens.length; i++) {
          const qt = queryTokens[i];
          const nt = nameTokens[i];
          if (qt === nt || nt.startsWith(qt)) continue;
          const d = isConservativeFuzzyMatch(qt, nt);
          if (d === null) {
            allMatched = false;
            break;
          }
          totalDist += d;
        }
        if (allMatched && totalDist > 0 && totalDist <= 2) {
          minDist = totalDist;
        }
      }

      if (minDist !== null) {
        bestScore = 520 - minDist * 35 + hierarchyBonus;
        matchType = 'FUZZY';
        matchedAlias = fuzzyAlias;
      }
    }

    if (matchType && bestScore > 0) {
      scoredById.set(String(loc.id), {
        result: {
          id: String(loc.id),
          name: baseName,
          slug: String(loc.slug || ''),
          type: String(loc.type || 'AREA'),
          parentId: loc.parentId ? String(loc.parentId) : null,
          parentName: meta.parentName,
          regionLabel: meta.regionLabel,
          displayLabel: meta.displayLabel,
          matchType,
          matchedAlias,
          matchedViaProject: null,
        },
        score: bestScore,
        featured,
        isArea,
      });
    }
  }

  // Optional Project/Building-to-Location reference hints (never fabricates new locations)
  if (
    options?.projects &&
    options.projects.length > 0 &&
    normalizedQuery.length >= 2
  ) {
    for (const proj of options.projects) {
      if (proj.status && String(proj.status).toUpperCase() !== 'PUBLISHED') {
        continue;
      }
      if (!proj.locationId || !proj.name) continue;
      const targetLoc = byId.get(String(proj.locationId));
      if (
        !targetLoc ||
        EXCLUDED_SELECTABLE_TYPES.has(String(targetLoc.type || '').toUpperCase())
      ) {
        continue;
      }

      const normProj = normalizeLocationText(proj.name);
      const compactProj = compactLocationText(normProj);
      const projTokens = normProj.split(' ').filter(Boolean);

      let projScore = 0;
      if (normProj === normalizedQuery || compactProj === compactQuery) {
        projScore = 620;
      } else if (normProj.startsWith(normalizedQuery) || compactProj.startsWith(compactQuery)) {
        projScore = 600;
      } else if (
        queryTokens.length > 1
          ? queryTokens.every((qt) => projTokens.some((pt) => pt.startsWith(qt) || pt.includes(qt)))
          : normProj.includes(normalizedQuery)
      ) {
        projScore = 580;
      }

      if (projScore > 0) {
        const existing = scoredById.get(String(targetLoc.id));
        if (!existing || projScore > existing.score) {
          const meta = buildLocationDisplayMeta(targetLoc, byId, nameCounts);
          scoredById.set(String(targetLoc.id), {
            result: {
              id: String(targetLoc.id),
              name: String(targetLoc.name).trim(),
              slug: String(targetLoc.slug || ''),
              type: String(targetLoc.type || 'AREA'),
              parentId: targetLoc.parentId ? String(targetLoc.parentId) : null,
              parentName: meta.parentName,
              regionLabel: meta.regionLabel,
              displayLabel: meta.displayLabel,
              matchType: 'PROJECT_HINT',
              matchedAlias: null,
              matchedViaProject: String(proj.name).trim(),
            },
            score: projScore,
            featured: Boolean(targetLoc.featured),
            isArea: String(targetLoc.type || '').toUpperCase() === 'AREA',
          });
        }
      }
    }
  }

  return Array.from(scoredById.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.isArea !== b.isArea) return a.isArea ? -1 : 1;
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return a.result.displayLabel.localeCompare(b.result.displayLabel);
    })
    .slice(0, limit)
    .map((entry) => entry.result);
}
