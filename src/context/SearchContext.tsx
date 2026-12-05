'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { searchParser } from '@/src/domain/search/searchParser';
import type { SearchIntent } from '@/src/domain/search/searchIntent';
import { useVisitorTelemetry } from '@/src/components/telemetry/VisitorTelemetryProvider';
import {
  BROWSER_HISTORY_CLEARED_EVENT,
  isClientPrivacyOptedOut,
  readRecentSearchesFromStorage,
  writeRecentSearchesToStorage,
} from '@/src/lib/browserDiscoveryStorage';
import {
  buildDirectSearchTelemetryPayload,
  type DirectSearchMatchedEntity,
} from '@/src/domain/visitorIntelligence/searchTelemetry';

export type SearchDiscoveryMode = 'ALL' | 'PROJECTS' | 'BUY' | 'RENT';

export interface SuggestionItem {
  id: string;
  type: 'PROJECT' | 'DEVELOPER' | 'LOCATION' | 'RESALE' | 'RENTAL';
  title: string;
  subtitle?: string;
  slug: string;
  url: string;
  imageUrl?: string;
  priceDisplay?: string;
}

export interface SuggestionsGrouped {
  projects: SuggestionItem[];
  locations: SuggestionItem[];
  developers: SuggestionItem[];
  resales?: SuggestionItem[];
  rentals?: SuggestionItem[];
}

export interface BudgetOption {
  label: string;
  min: string;
  max: string;
}

export const BHK_OPTIONS = [
  { label: 'All BHK', value: '' },
  { label: '1 BHK', value: '1' },
  { label: '2 BHK', value: '2' },
  { label: '3 BHK', value: '3' },
  { label: '4 BHK', value: '4' },
  { label: '5+ BHK', value: '5' },
];

export const PROPERTY_TYPE_OPTIONS = [
  { label: 'All Residential', value: '' },
  { label: 'Apartment', value: 'APARTMENT' },
  { label: 'Villa', value: 'VILLA' },
  { label: 'Penthouse', value: 'PENTHOUSE' },
  { label: 'Duplex', value: 'DUPLEX' },
  { label: 'Independent House', value: 'INDEPENDENT_HOUSE' },
  { label: 'Studio', value: 'STUDIO' },
  { label: 'Plot', value: 'PLOT' },
];

export const BUY_BUDGET_OPTIONS: BudgetOption[] = [
  { label: 'Any Budget', min: '', max: '' },
  { label: 'Under ₹50 L', min: '', max: '5000000' },
  { label: '₹50 L – ₹1 Cr', min: '5000000', max: '10000000' },
  { label: '₹1 Cr – ₹2 Cr', min: '10000000', max: '20000000' },
  { label: '₹2 Cr – ₹5 Cr', min: '20000000', max: '50000000' },
  { label: 'Above ₹5 Cr', min: '50000000', max: '' },
];

export const RENT_BUDGET_OPTIONS: BudgetOption[] = [
  { label: 'Any Rent', min: '', max: '' },
  { label: 'Under ₹20,000', min: '', max: '20000' },
  { label: '₹20k – ₹40k', min: '20000', max: '40000' },
  { label: '₹40k – ₹75k', min: '40000', max: '75000' },
  { label: '₹75k – ₹1.5 L', min: '75000', max: '150000' },
  { label: 'Above ₹1.5 L', min: '150000', max: '' },
];

/**
 * Pure helper to resolve a universal or mode-scoped search submission into its destination URL
 * using the existing SearchParser intent analysis and live suggestion matches.
 */
export function resolveUniversalSearchDestination(options: {
  query: string;
  mode: SearchDiscoveryMode;
  selectedBhk?: string;
  selectedPropertyType?: string;
  budgetMin?: string;
  budgetMax?: string;
  suggestions?: SuggestionsGrouped;
}): {
  href: string;
  resolvedMode: SearchDiscoveryMode;
  intent: SearchIntent;
  matchedEntity?: DirectSearchMatchedEntity;
} {
  const searchTerm = options.query.trim();
  const intent = searchParser.parse(searchTerm, options.mode);

  // 1. Direct entity match when submitting an exact project, developer, or locality in universal mode
  if (
    options.mode === 'ALL' &&
    searchTerm &&
    !options.selectedBhk &&
    !options.selectedPropertyType &&
    !options.budgetMin &&
    !options.budgetMax &&
    options.suggestions
  ) {
    const lower = searchTerm.toLowerCase();
    const exactProject = options.suggestions.projects?.find(
      (p) => p.title.toLowerCase() === lower
    );
    if (exactProject) {
      return {
        href: exactProject.url,
        resolvedMode: 'PROJECTS',
        intent,
        matchedEntity: {
          type: 'PROJECT',
          id: exactProject.id,
          slug: exactProject.slug,
          title: exactProject.title,
        },
      };
    }

    const exactDeveloper = options.suggestions.developers?.find(
      (d) =>
        d.title.toLowerCase() === lower ||
        (intent.developerQuery &&
          lower === `projects by ${d.title.toLowerCase()}`)
    );
    if (exactDeveloper && intent.transactionIntent !== 'BUY' && intent.transactionIntent !== 'RENT') {
      return {
        href: exactDeveloper.url,
        resolvedMode: 'PROJECTS',
        intent,
        matchedEntity: {
          type: 'DEVELOPER',
          id: exactDeveloper.id,
          slug: exactDeveloper.slug,
          title: exactDeveloper.title,
        },
      };
    }

    const isPureLocationQuery =
      intent.transactionIntent === 'UNKNOWN' &&
      intent.bhk.length === 0 &&
      !intent.bhkMin &&
      !intent.budgetMin &&
      !intent.budgetMax &&
      intent.propertyTypes.length === 0 &&
      !intent.developerQuery &&
      !intent.projectQuery;

    if (isPureLocationQuery) {
      const exactLocation = options.suggestions.locations?.find(
        (l) => l.title.toLowerCase() === lower
      );
      if (exactLocation && exactLocation.slug) {
        return {
          href: `/locations/${encodeURIComponent(exactLocation.slug)}`,
          resolvedMode: 'ALL',
          intent,
          matchedEntity: {
            type: 'LOCATION',
            id: exactLocation.id,
            slug: exactLocation.slug,
            title: exactLocation.title,
          },
        };
      }
    }
  }

  // 2. Determine resolved discovery route from explicit mode or parsed natural-language intent
  const effectiveMode: SearchDiscoveryMode =
    options.mode !== 'ALL'
      ? options.mode
      : intent.mode === 'RENT'
        ? 'RENT'
        : intent.mode === 'BUY'
          ? 'BUY'
          : 'PROJECTS';

  const params = new URLSearchParams();
  if (searchTerm) {
    params.set('q', searchTerm);
  }

  const effectiveBhk =
    options.selectedBhk ||
    (intent.bhk.length === 1 ? String(intent.bhk[0]) : '');
  if (effectiveBhk) {
    params.set('bhk', effectiveBhk);
  }

  const parsedTypology = intent.propertyTypes.find((t) => t !== 'FLAT') || '';
  const effectivePropertyType = options.selectedPropertyType || parsedTypology;
  if (effectivePropertyType) {
    params.set('propertyType', effectivePropertyType);
  }

  const effectiveMin =
    options.budgetMin || (intent.budgetMin ? String(intent.budgetMin) : '');
  const effectiveMax =
    options.budgetMax || (intent.budgetMax ? String(intent.budgetMax) : '');

  if (effectiveMin) {
    params.set('minPrice', effectiveMin);
  }
  if (effectiveMax) {
    params.set('maxPrice', effectiveMax);
  }

  let basePath = '/projects';
  if (effectiveMode === 'BUY') {
    basePath = '/buy';
    params.set('inventoryType', 'RESALE');
  } else if (effectiveMode === 'RENT') {
    basePath = '/rent';
  }

  const queryString = params.toString();
  return {
    href: queryString ? `${basePath}?${queryString}` : basePath,
    resolvedMode: effectiveMode,
    intent,
  };
}

interface SearchContextValue {
  activeMode: SearchDiscoveryMode;
  setActiveMode: (mode: SearchDiscoveryMode) => void;
  query: string;
  setQuery: (q: string) => void;
  parsedIntent: SearchIntent;
  selectedBhk: string;
  setSelectedBhk: (bhk: string) => void;
  selectedPropertyType: string;
  setSelectedPropertyType: (propertyType: string) => void;
  selectedBudgetIndex: number;
  setSelectedBudgetIndex: (idx: number) => void;
  currentBudgetOptions: BudgetOption[];
  suggestions: SuggestionsGrouped;
  loading: boolean;
  activeSuggestionsList: SuggestionItem[];
  highlightedIndex: number;
  setHighlightedIndex: (idx: number | ((prev: number) => number)) => void;
  isDropdownOpen: boolean;
  setIsDropdownOpen: (open: boolean) => void;
  isMobileSheetOpen: boolean;
  setIsMobileSheetOpen: (open: boolean) => void;
  isSearchModalOpen: boolean;
  setIsSearchModalOpen: (open: boolean) => void;
  openSearchModal: (initialMode?: SearchDiscoveryMode) => void;
  closeSearchModal: () => void;
  isStickyVisible: boolean;
  setIsStickyVisible: (visible: boolean) => void;
  recentSearches: string[];
  deleteRecentSearch: (term: string) => void;
  clearAllRecentSearches: () => void;
  executeSearch: (overrideQuery?: string, overrideMode?: SearchDiscoveryMode) => void;
  executeNearbySearch: (locationMode?: 'GPS' | 'APPROXIMATE') => void;
  selectSuggestion: (item: SuggestionItem) => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

const SUGGESTIONS_CACHE = new Map<string, SuggestionsGrouped>();
const MAX_CACHE_ENTRIES = 50;

function setCachedSuggestions(key: string, data: SuggestionsGrouped) {
  if (SUGGESTIONS_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = SUGGESTIONS_CACHE.keys().next().value;
    if (oldestKey) SUGGESTIONS_CACHE.delete(oldestKey);
  }
  SUGGESTIONS_CACHE.set(key, data);
}

export function SearchProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { optedOut, trackEvent, markSearchNavigationAttributed } = useVisitorTelemetry();

  const [activeMode, setActiveModeState] = useState<SearchDiscoveryMode>('ALL');
  const [query, setQueryState] = useState('');
  const [selectedBhk, setSelectedBhk] = useState('');
  const [selectedPropertyType, setSelectedPropertyType] = useState('');
  const [selectedBudgetIndex, setSelectedBudgetIndex] = useState(0);

  const [suggestions, setSuggestions] = useState<SuggestionsGrouped>({
    projects: [],
    locations: [],
    developers: [],
    resales: [],
    rentals: [],
  });
  const [loading, setLoading] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isStickyVisible, setIsStickyVisible] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const parsedIntent = useMemo(
    () => searchParser.parse(query, activeMode),
    [query, activeMode]
  );

  const currentBudgetOptions =
    activeMode === 'RENT' || (activeMode === 'ALL' && parsedIntent.mode === 'RENT')
      ? RENT_BUDGET_OPTIONS
      : BUY_BUDGET_OPTIONS;

  const openSearchModal = useCallback((initialMode?: SearchDiscoveryMode) => {
    if (initialMode) {
      setActiveModeState(initialMode);
      setSelectedBudgetIndex(0);
    }
    // The search modal must always open with an empty input — the homepage ticker
    // is strictly an animated placeholder and is never copied into the query.
    setQueryState('');
    setHighlightedIndex(-1);
    setIsDropdownOpen(false);
    setIsMobileSheetOpen(false);
    setIsSearchModalOpen(true);
  }, []);

  const closeSearchModal = useCallback(() => {
    setIsSearchModalOpen(false);
    setQueryState('');
    setHighlightedIndex(-1);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isEditable =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          (activeEl as HTMLElement).isContentEditable);

      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (isSearchModalOpen) {
          closeSearchModal();
        } else {
          openSearchModal('ALL');
        }
        return;
      }

      if (e.key === '/' && !isEditable && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openSearchModal('ALL');
        return;
      }

      if (e.key === 'Escape' && isSearchModalOpen) {
        e.preventDefault();
        closeSearchModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchModalOpen, openSearchModal, closeSearchModal]);

  useEffect(() => {
    if (optedOut || isClientPrivacyOptedOut()) {
      setRecentSearches([]);
    } else {
      setRecentSearches(readRecentSearchesFromStorage(false));
    }

    const handleCleared = () => {
      setRecentSearches([]);
    };
    window.addEventListener(BROWSER_HISTORY_CLEARED_EVENT, handleCleared);
    return () => window.removeEventListener(BROWSER_HISTORY_CLEARED_EVENT, handleCleared);
  }, [optedOut]);

  const setActiveMode = useCallback((mode: SearchDiscoveryMode) => {
    setActiveModeState(mode);
    setSelectedBudgetIndex(0);
    setHighlightedIndex(-1);
  }, []);

  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    setHighlightedIndex(-1);
  }, []);

  const deleteRecentSearch = useCallback(
    (term: string) => {
      setRecentSearches((prev) => {
        const updated = prev.filter((s) => s !== term);
        writeRecentSearchesToStorage(updated, optedOut);
        return updated;
      });
    },
    [optedOut]
  );

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('gh_recent_searches');
    } catch {}
  }, []);

  const activeSuggestionsList: SuggestionItem[] = useMemo(() => {
    const list: SuggestionItem[] = [];
    if ((activeMode === 'ALL' || activeMode === 'PROJECTS') && suggestions.projects?.length) {
      list.push(...suggestions.projects);
    }
    if ((activeMode === 'ALL' || activeMode === 'BUY') && suggestions.resales?.length) {
      list.push(...suggestions.resales);
    }
    if ((activeMode === 'ALL' || activeMode === 'RENT') && suggestions.rentals?.length) {
      list.push(...suggestions.rentals);
    }
    if (suggestions.locations?.length) {
      list.push(...suggestions.locations);
    }
    if ((activeMode === 'ALL' || activeMode === 'PROJECTS') && suggestions.developers?.length) {
      list.push(...suggestions.developers);
    }
    return list;
  }, [activeMode, suggestions]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      setSuggestions({ projects: [], locations: [], developers: [], resales: [], rentals: [] });
      setLoading(false);
      setHighlightedIndex(-1);
      return;
    }

    const cacheKey = `${trimmed.toLowerCase()}|${activeMode}`;
    if (SUGGESTIONS_CACHE.has(cacheKey)) {
      setSuggestions(SUGGESTIONS_CACHE.get(cacheKey)!);
      setLoading(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/search/suggestions?q=${encodeURIComponent(trimmed)}&mode=${encodeURIComponent(activeMode)}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.success && data.suggestions) {
          setSuggestions(data.suggestions);
          setCachedSuggestions(cacheKey, data.suggestions);
        }
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Failed to fetch search suggestions:', err);
        }
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, activeMode]);

  const executeSearch = useCallback(
    (overrideQuery?: string, overrideMode?: SearchDiscoveryMode) => {
      const searchTerm = (overrideQuery !== undefined ? overrideQuery : query).trim();
      const targetMode = overrideMode !== undefined ? overrideMode : activeMode;

      if (searchTerm && !optedOut && !isClientPrivacyOptedOut()) {
        setRecentSearches((prev) => {
          const updated = [
            searchTerm,
            ...prev.filter((s) => s.toLowerCase() !== searchTerm.toLowerCase()),
          ].slice(0, 5);
          writeRecentSearchesToStorage(updated, optedOut);
          return updated;
        });
      }

      const budget = currentBudgetOptions[selectedBudgetIndex];
      const { href, resolvedMode, intent, matchedEntity } = resolveUniversalSearchDestination({
        query: searchTerm,
        mode: targetMode,
        selectedBhk,
        selectedPropertyType,
        budgetMin: budget?.min,
        budgetMax: budget?.max,
        suggestions,
      });

      const hasMeaningfulSearch = Boolean(
        searchTerm ||
          selectedBhk ||
          selectedPropertyType ||
          budget?.min ||
          budget?.max ||
          matchedEntity
      );

      if (hasMeaningfulSearch && !optedOut && !isClientPrivacyOptedOut()) {
        const { attributedFilterKey, event } = buildDirectSearchTelemetryPayload({
          href,
          mode: targetMode,
          resolvedMode,
          rawQuery: searchTerm,
          intent,
          selectedBhk,
          selectedPropertyType,
          budgetMin: budget?.min,
          budgetMax: budget?.max,
          matchedEntity,
          interaction: 'UNIVERSAL_SEARCH_SUBMITTED',
        });
        markSearchNavigationAttributed(attributedFilterKey);
        void trackEvent(event);
      }

      setIsDropdownOpen(false);
      setIsMobileSheetOpen(false);
      setIsSearchModalOpen(false);
      setQueryState('');
      setHighlightedIndex(-1);

      router.push(href);
    },
    [
      query,
      activeMode,
      optedOut,
      selectedBhk,
      selectedPropertyType,
      selectedBudgetIndex,
      currentBudgetOptions,
      suggestions,
      router,
      trackEvent,
      markSearchNavigationAttributed,
    ]
  );

  const executeNearbySearch = useCallback(
    (locationMode: 'GPS' | 'APPROXIMATE' = 'GPS') => {
      setIsDropdownOpen(false);
      setIsMobileSheetOpen(false);
      setIsSearchModalOpen(false);
      setHighlightedIndex(-1);

      const params = new URLSearchParams();
      params.set('nearMe', locationMode === 'APPROXIMATE' ? 'approx' : 'true');
      params.set('sort', 'NEAREST');

      if (selectedBhk) {
        params.set('bhk', selectedBhk);
      }
      if (selectedPropertyType) {
        params.set('propertyType', selectedPropertyType);
      }
      const budget = currentBudgetOptions[selectedBudgetIndex];
      if (budget?.min) {
        params.set('minPrice', budget.min);
      }
      if (budget?.max) {
        params.set('maxPrice', budget.max);
      }

      let basePath = '/nearby';
      if (activeMode === 'PROJECTS') {
        basePath = '/projects';
      } else if (activeMode === 'BUY') {
        basePath = '/buy';
        params.set('inventoryType', 'RESALE');
      } else if (activeMode === 'RENT') {
        basePath = '/rent';
      }

      const targetUrl = `${basePath}?${params.toString()}`;
      if (!optedOut && !isClientPrivacyOptedOut()) {
        const { attributedFilterKey, event } = buildDirectSearchTelemetryPayload({
          href: targetUrl,
          mode: activeMode,
          resolvedMode: activeMode,
          selectedBhk,
          selectedPropertyType,
          budgetMin: budget?.min,
          budgetMax: budget?.max,
          nearMeMode: locationMode,
          interaction: 'NEARBY_SEARCH_SUBMITTED',
        });
        markSearchNavigationAttributed(attributedFilterKey);
        void trackEvent(event);
      }

      router.push(targetUrl);
    },
    [
      selectedBhk,
      selectedPropertyType,
      selectedBudgetIndex,
      currentBudgetOptions,
      activeMode,
      optedOut,
      router,
      trackEvent,
      markSearchNavigationAttributed,
    ]
  );

  const selectSuggestion = useCallback(
    (item: SuggestionItem) => {
      setIsDropdownOpen(false);
      setIsMobileSheetOpen(false);
      setIsSearchModalOpen(false);
      setQueryState('');
      setHighlightedIndex(-1);

      const title = item.title;
      const isPrivacyOptedOut = optedOut || isClientPrivacyOptedOut();
      if (title && !isPrivacyOptedOut) {
        setRecentSearches((prev) => {
          const updated = [
            title,
            ...prev.filter((s) => s.toLowerCase() !== title.toLowerCase()),
          ].slice(0, 5);
          writeRecentSearchesToStorage(updated, optedOut);
          return updated;
        });
      }

      let targetUrl = item.url;
      if (item.type === 'LOCATION' && item.slug) {
        if (activeMode === 'BUY') {
          targetUrl = `/buy?inventoryType=RESALE&location=${encodeURIComponent(item.slug)}`;
        } else if (activeMode === 'RENT') {
          targetUrl = `/rent?location=${encodeURIComponent(item.slug)}`;
        } else if (activeMode === 'ALL') {
          targetUrl = `/locations/${encodeURIComponent(item.slug)}`;
        }
      }

      if (!isPrivacyOptedOut) {
        const { attributedFilterKey, event } = buildDirectSearchTelemetryPayload({
          href: targetUrl,
          mode: activeMode,
          rawQuery: title,
          matchedEntity: {
            type: item.type,
            id: item.id,
            slug: item.slug,
            title: item.title,
          },
          interaction: 'MODAL_SUGGESTION_SELECTED',
        });
        markSearchNavigationAttributed(attributedFilterKey);
        void trackEvent(event);
      }

      router.push(targetUrl);
    },
    [activeMode, optedOut, router, trackEvent, markSearchNavigationAttributed]
  );

  return (
    <SearchContext.Provider
      value={{
        activeMode,
        setActiveMode,
        query,
        setQuery,
        parsedIntent,
        selectedBhk,
        setSelectedBhk,
        selectedPropertyType,
        setSelectedPropertyType,
        selectedBudgetIndex,
        setSelectedBudgetIndex,
        currentBudgetOptions,
        suggestions,
        loading,
        activeSuggestionsList,
        highlightedIndex,
        setHighlightedIndex,
        isDropdownOpen,
        setIsDropdownOpen,
        isMobileSheetOpen,
        setIsMobileSheetOpen,
        isSearchModalOpen,
        setIsSearchModalOpen,
        openSearchModal,
        closeSearchModal,
        isStickyVisible,
        setIsStickyVisible,
        recentSearches,
        deleteRecentSearch,
        clearAllRecentSearches,
        executeSearch,
        executeNearbySearch,
        selectSuggestion,
      }}
    >
      {children}
    </SearchContext.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const context = useContext(SearchContext);
  if (!context) {
    throw new Error('useSearch must be used within a SearchProvider');
  }
  return context;
}

export function HighlightMatch({ text, query }: { text?: string; query?: string }) {
  if (!text) return null;
  if (!query || !query.trim()) return <>{text}</>;
  const trimmed = query.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <span key={i} className="text-[#FF5A1F] font-bold">
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}
