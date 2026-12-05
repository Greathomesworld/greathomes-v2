'use client';

import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  useSearch,
  SearchDiscoveryMode,
} from '@/src/context/SearchContext';
import type { SmartTickerPublicSeed } from '@/src/domain/search/smartSearchTicker';
import { useSmartSearchTicker } from './useSmartSearchTicker';
import { UseCurrentLocationAction } from './UseCurrentLocationAction';

export type { SearchDiscoveryMode };

export const UNIVERSAL_SEARCH_PLACEHOLDER =
  'Search projects, properties, locations or developers...';

interface UniversalSearchProps {
  placeholder?: string;
  className?: string;
  defaultMode?: SearchDiscoveryMode;
  showDiscoveryModes?: boolean;
  onModeChange?: (mode: SearchDiscoveryMode) => void;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  publicSeed?: SmartTickerPublicSeed | null;
}

/**
 * Single Universal Search Bar for the Great Homes homepage hero.
 * Preserves the compact, minimal white bar geometry (h-12 sm:h-[54px]) while upgrading
 * the idle placeholder into a privacy-safe, behaviour-aware Smart Search Ticker.
 * The rotating ticker text is strictly an animated placeholder/example and never prefills
 * or executes a search query.
 */
export function UniversalSearch({
  placeholder = UNIVERSAL_SEARCH_PLACEHOLDER,
  className = '',
  publicSeed,
}: UniversalSearchProps) {
  const {
    query,
    isSearchModalOpen,
    openSearchModal,
    executeNearbySearch,
  } = useSearch();

  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  // When the modal closes, clear transient hover/focus pause flags so the ticker
  // resumes smoothly from the exact same suggestion that was visible before opening.
  useEffect(() => {
    if (!isSearchModalOpen) {
      setIsFocused(false);
      setIsHovered(false);
    }
  }, [isSearchModalOpen]);

  const hasUserText = query.trim().length > 0;
  const { activeSuggestion, prefersReducedMotion } = useSmartSearchTicker({
    publicSeed,
    isPausedByUi: isHovered || isFocused,
  });

  const handleOpenPopup = () => {
    openSearchModal('ALL');
  };

  const displayLabel = activeSuggestion?.displayText || placeholder;

  return (
    <div
      className={`w-full relative ${className}`}
      data-testid="hero-universal-search"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="w-full h-12 sm:h-[54px] flex items-center bg-white rounded-xl sm:rounded-2xl border border-neutral-200/95 hover:border-neutral-300 focus-within:border-[#FF5A1F] focus-within:ring-4 focus-within:ring-[#FF5A1F]/12 shadow-[0_8px_24px_rgba(17,17,17,0.07)] hover:shadow-[0_10px_28px_rgba(17,17,17,0.1)] transition-all duration-150">
        {/* Left Search Icon + Majority-Width Universal Input Trigger */}
        <button
          type="button"
          onClick={handleOpenPopup}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) {
              setIsFocused(true);
            }
          }}
          onBlur={() => setIsFocused(false)}
          data-testid="hero-universal-search-trigger"
          data-ticker-source={hasUserText ? 'USER_QUERY' : activeSuggestion?.source || 'PUBLIC_INVENTORY'}
          aria-label={placeholder}
          className="flex-1 min-w-0 h-full flex items-center gap-2.5 sm:gap-3 pl-3.5 sm:pl-4.5 pr-2 text-left cursor-pointer focus-visible:outline-none rounded-l-xl sm:rounded-l-2xl group"
        >
          <Search
            className="w-[18px] h-[18px] sm:w-5 sm:h-5 text-neutral-500 group-hover:text-[#FF5A1F] group-focus-visible:text-[#FF5A1F] transition-colors shrink-0"
            aria-hidden="true"
          />

          {hasUserText ? (
            <span
              data-testid="hero-search-user-text"
              className="flex-1 min-w-0 text-[13px] sm:text-[15px] font-body truncate text-[#111111] font-medium"
            >
              {query.trim()}
            </span>
          ) : (
            <span
              className="relative flex-1 min-w-0 h-6 overflow-hidden flex items-center"
              aria-hidden="true"
            >
              {prefersReducedMotion ? (
                <span
                  data-testid="hero-search-ticker-text"
                  className="block w-full text-[13px] sm:text-[15px] font-body truncate text-neutral-500"
                >
                  {displayLabel}
                </span>
              ) : (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={activeSuggestion?.id || 'default'}
                    data-testid="hero-search-ticker-text"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="block w-full text-[13px] sm:text-[15px] font-body truncate text-neutral-500"
                  >
                    {displayLabel}
                  </motion.span>
                </AnimatePresence>
              )}
            </span>
          )}
        </button>

        {/* Subtle Vertical Divider */}
        <div
          className="h-6 w-px bg-neutral-200/90 shrink-0"
          aria-hidden="true"
        />

        {/* Right Current-Location / GPS Icon */}
        <div className="px-1 sm:px-1.5 flex items-center shrink-0">
          <UseCurrentLocationAction
            variant="inline-icon"
            triggerContext="SEARCH_BAR"
            onLocationResolved={(outcome) => executeNearbySearch(outcome.mode)}
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl"
          />
        </div>
      </div>
    </div>
  );
}
