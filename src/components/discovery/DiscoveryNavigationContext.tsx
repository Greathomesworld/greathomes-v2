'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export type DiscoveryNavigationSource = 'filter' | 'sort' | 'pagination';

export interface DiscoveryNavigateOptions {
  source?: DiscoveryNavigationSource;
  targetPage?: number | null;
  scroll?: boolean;
}

export interface DiscoveryNavigationContextValue {
  isPending: boolean;
  showDelayedPending: boolean;
  pendingSource: DiscoveryNavigationSource | null;
  pendingPage: number | null;
  pendingTargetUrl: string | null;
  activeSearch: string;
  activeSearchParams: URLSearchParams;
  navigate: (url: string, options?: DiscoveryNavigateOptions) => void;
}

const DiscoveryNavigationContext =
  createContext<DiscoveryNavigationContextValue | null>(null);

const PENDING_INDICATOR_DELAY_MS = 120;

function extractSearchString(url: string): string {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return '';
  const hashIndex = url.indexOf('#', qIndex);
  return hashIndex === -1 ? url.slice(qIndex + 1) : url.slice(qIndex + 1, hashIndex);
}

function useDiscoveryNavigationState(enabled: boolean): DiscoveryNavigationContextValue {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const committedSearch = searchParams.toString();

  const [isPending, startTransition] = useTransition();
  const [optimisticSearch, setOptimisticSearch] = useOptimistic(committedSearch);
  const [pendingSource, setPendingSource] = useState<DiscoveryNavigationSource | null>(null);
  const [pendingPage, setPendingPage] = useState<number | null>(null);
  const [showDelayedPending, setShowDelayedPending] = useState(false);

  const pendingTargetUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    if (!isPending) {
      pendingTargetUrlRef.current = null;
      setPendingSource(null);
      setPendingPage(null);
      setShowDelayedPending(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setShowDelayedPending(true);
    }, PENDING_INDICATOR_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [enabled, isPending]);

  const activeSearchParams = useMemo(
    () => new URLSearchParams(optimisticSearch),
    [optimisticSearch]
  );

  const navigate = useCallback(
    (targetUrl: string, options?: DiscoveryNavigateOptions) => {
      const currentUrl = committedSearch ? `${pathname}?${committedSearch}` : pathname;
      const nextSearch = extractSearchString(targetUrl);

      // Avoid redundant navigation to the exact URL already committed or already in-flight
      if (targetUrl === currentUrl && !isPending) {
        return;
      }
      if (isPending && pendingTargetUrlRef.current === targetUrl) {
        return;
      }

      const source = options?.source ?? 'filter';
      const shouldScroll = options?.scroll ?? source === 'pagination';

      pendingTargetUrlRef.current = targetUrl;
      setPendingSource(source);
      setPendingPage(options?.targetPage ?? null);

      startTransition(() => {
        setOptimisticSearch(nextSearch);
        router.push(targetUrl, { scroll: shouldScroll });
      });
    },
    [committedSearch, isPending, pathname, router, setOptimisticSearch]
  );

  return {
    isPending,
    showDelayedPending,
    pendingSource,
    pendingPage,
    pendingTargetUrl: isPending ? pendingTargetUrlRef.current : null,
    activeSearch: optimisticSearch,
    activeSearchParams,
    navigate,
  };
}

/**
 * Coordinates React useTransition + useOptimistic pending feedback across
 * DiscoveryHeader (sort), DiscoveryFilterBar, ActiveFilterChips, Results Grid,
 * and DiscoveryPagination without altering SSR data fetching or URL semantics.
 */
export function DiscoveryNavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const value = useDiscoveryNavigationState(true);

  return (
    <DiscoveryNavigationContext.Provider value={value}>
      {children}
    </DiscoveryNavigationContext.Provider>
  );
}

/**
 * Reads shared discovery navigation state when inside DiscoveryNavigationProvider,
 * or falls back gracefully to a local transition state when used standalone
 * (e.g., DiscoveryPagination on project resale/rent sub-pages).
 */
export function useDiscoveryNavigation(): DiscoveryNavigationContextValue {
  const ctx = useContext(DiscoveryNavigationContext);
  const local = useDiscoveryNavigationState(ctx === null);
  return ctx ?? local;
}

/**
 * Non-blocking visual feedback wrapper around discovery results.
 * Preserves exact vertical geometry (zero layout shift) while displaying
 * a subtle hairline progress indicator and gentle opacity transition during pending updates.
 */
export function DiscoveryResultsFrame({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isPending, showDelayedPending } = useDiscoveryNavigation();

  return (
    <div className="relative" aria-busy={isPending || undefined}>
      {/* Hairline progress bar positioned inside existing vertical gap (zero layout shift) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-3 left-0 right-0 h-[2px] rounded-full transition-opacity duration-200 ${
          showDelayedPending ? 'opacity-100 gh-progress-track' : 'opacity-0'
        }`}
      >
        {showDelayedPending && (
          <div className="gh-progress-indicator rounded-full" />
        )}
      </div>

      <div
        className={`transition-opacity duration-200 ${
          showDelayedPending ? 'opacity-60' : 'opacity-100'
        }`}
      >
        {children}
      </div>
    </div>
  );
}
