'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  Search,
  X,
  Building2,
  Home,
  Key,
  Clock,
  MapPin,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Loader2,
  Users,
  Compass,
  MessageSquare,
  Check,
  Sparkles,
} from 'lucide-react';
import {
  useSearch,
  BHK_OPTIONS,
  PROPERTY_TYPE_OPTIONS,
  HighlightMatch,
  SearchDiscoveryMode,
  SuggestionItem,
} from '@/src/context/SearchContext';
import { useEnquiry } from '@/src/components/enquiry/EnquiryContext';
import { UseCurrentLocationAction } from './UseCurrentLocationAction';
import { UNIVERSAL_SEARCH_PLACEHOLDER } from './UniversalSearch';

const POPULAR_KOLKATA_LOCATIONS = [
  { name: 'Rajarhat', query: 'Rajarhat', slug: 'rajarhat' },
  { name: 'New Town', query: 'New Town', slug: 'new-town' },
  { name: 'EM Bypass', query: 'EM Bypass', slug: 'em-bypass' },
  { name: 'Salt Lake', query: 'Salt Lake', slug: 'salt-lake' },
  { name: 'Action Area II', query: 'Action Area 2', slug: 'action-area-2' },
  { name: 'Tollygunge', query: 'Tollygunge', slug: 'tollygunge' },
];

const FEATURED_KOLKATA_PROJECTS = [
  {
    id: 'merlin-rise',
    type: 'PROJECT' as const,
    title: 'Merlin Rise',
    subtitle: 'Sports Themed City • Rajarhat',
    slug: 'merlin-rise',
    url: '/projects/merlin-rise',
    imageUrl:
      'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=300&q=80',
    priceDisplay: '₹48 L Onwards',
  },
  {
    id: 'merlin-serenia',
    type: 'PROJECT' as const,
    title: 'Merlin Serenia',
    subtitle: 'Premium Residences • New Town',
    slug: 'merlin-serenia',
    url: '/projects/merlin-serenia',
    imageUrl:
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=300&q=80',
    priceDisplay: '₹1.25 Cr Onwards',
  },
  {
    id: 'merlin-the-fourth',
    type: 'PROJECT' as const,
    title: 'Merlin The Fourth',
    subtitle: 'Luxury Golf Residences • New Town',
    slug: 'merlin-the-fourth',
    url: '/projects/merlin-the-fourth',
    imageUrl:
      'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=300&q=80',
    priceDisplay: '₹1.93 Cr Onwards',
  },
];

const INTENT_CHOICES: Array<{
  id: SearchDiscoveryMode;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  viewAllHref: string;
}> = [
  {
    id: 'ALL',
    label: 'All Properties',
    shortLabel: 'All',
    icon: Sparkles,
    viewAllHref: '/projects',
  },
  {
    id: 'PROJECTS',
    label: 'Residential Projects',
    shortLabel: 'Projects',
    icon: Building2,
    viewAllHref: '/projects',
  },
  {
    id: 'BUY',
    label: 'Buy Resale',
    shortLabel: 'Buy Resale',
    icon: Home,
    viewAllHref: '/buy?inventoryType=RESALE',
  },
  {
    id: 'RENT',
    label: 'Rent',
    shortLabel: 'Rent',
    icon: Key,
    viewAllHref: '/rent',
  },
];

type OpenPopover = 'none' | 'propertyType' | 'bhk' | 'budget';

export function ImmersiveSearchModal() {
  const {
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
    isSearchModalOpen,
    closeSearchModal,
    recentSearches,
    deleteRecentSearch,
    clearAllRecentSearches,
    executeSearch,
    executeNearbySearch,
    selectSuggestion,
  } = useSearch();

  const { openEnquiry } = useEnquiry();

  const [openPopover, setOpenPopover] = useState<OpenPopover>('none');

  const inputRef = useRef<HTMLInputElement>(null);
  const filtersContainerRef = useRef<HTMLDivElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isSearchModalOpen) {
      setOpenPopover('none');
      return;
    }

    previousActiveElementRef.current = document.activeElement as HTMLElement | null;

    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    const timer = setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
      if (
        previousActiveElementRef.current &&
        typeof previousActiveElementRef.current.focus === 'function'
      ) {
        previousActiveElementRef.current.focus();
      }
    };
  }, [isSearchModalOpen]);

  useEffect(() => {
    if (openPopover === 'none') return;
    function handleClickOutside(e: MouseEvent) {
      if (
        filtersContainerRef.current &&
        !filtersContainerRef.current.contains(e.target as Node)
      ) {
        setOpenPopover('none');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openPopover]);

  if (!isSearchModalOpen) return null;

  const activeIntentMeta =
    INTENT_CHOICES.find((item) => item.id === activeMode) || INTENT_CHOICES[0];
  const currentPropertyTypeLabel =
    PROPERTY_TYPE_OPTIONS.find((opt) => opt.value === selectedPropertyType)?.label ||
    'All Residential';
  const currentBudgetLabel =
    currentBudgetOptions[selectedBudgetIndex]?.label || 'Any Budget';
  const currentBhkLabel =
    BHK_OPTIONS.find((b) => b.value === selectedBhk)?.label || 'All BHK';

  const trimmedQuery = query.trim();
  const hasAnyResults =
    (suggestions.projects && suggestions.projects.length > 0) ||
    (suggestions.resales && suggestions.resales.length > 0) ||
    (suggestions.rentals && suggestions.rentals.length > 0) ||
    (suggestions.locations && suggestions.locations.length > 0) ||
    (suggestions.developers && suggestions.developers.length > 0);

  const isAmbiguousUniversalQuery =
    activeMode === 'ALL' &&
    trimmedQuery.length >= 2 &&
    parsedIntent.transactionIntent === 'UNKNOWN';

  const handleIntentChoiceChange = (mode: SearchDiscoveryMode) => {
    setActiveMode(mode);
    setOpenPopover('none');
    inputRef.current?.focus();
  };

  const handleLocationChipClick = (loc: { name: string; query: string; slug: string }) => {
    if (activeMode === 'ALL' && !selectedBhk && !selectedPropertyType && selectedBudgetIndex === 0) {
      selectSuggestion({
        id: loc.slug,
        type: 'LOCATION',
        title: loc.name,
        slug: loc.slug,
        url: `/locations/${loc.slug}`,
      });
      return;
    }
    setQuery(loc.query);
    executeSearch(loc.query);
  };

  const handleRecentSearchClick = (term: string) => {
    setQuery(term);
    executeSearch(term);
  };

  const handleOpenAssistance = () => {
    closeSearchModal();
    setTimeout(() => {
      openEnquiry({
        contextType: 'GENERAL',
        title: 'Assisted Property Shortlisting',
        subtitle:
          'Connect with a verified Kolkata residential advisor for matching properties.',
      });
    }, 150);
  };

  const togglePopover = (target: Exclude<OpenPopover, 'none'>) => {
    setOpenPopover((prev) => (prev === target ? 'none' : target));
  };

  const primarySearchCtaLabel =
    activeMode === 'ALL'
      ? parsedIntent.mode === 'RENT'
        ? 'Search Rentals'
        : parsedIntent.mode === 'BUY'
          ? 'Search Resale'
          : 'Search Kolkata'
      : `Search ${activeIntentMeta.shortLabel}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-modal-title"
      data-testid="immersive-search-modal"
      className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-[#111111]/60 backdrop-blur-sm md:p-5 lg:p-6 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSearchModal();
      }}
    >
      <div
        data-testid="immersive-search-modal-surface"
        className="relative w-full h-[100dvh] md:h-auto md:max-h-[88vh] md:max-w-[920px] bg-white rounded-none md:rounded-3xl shadow-[0_32px_96px_rgba(17,17,17,0.28)] border-0 md:border md:border-neutral-200/80 flex flex-col overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER & COMPACT UNIVERSAL SEARCH CONTROLS */}
        <div
          ref={filtersContainerRef}
          className="px-4 sm:px-6 pt-3.5 sm:pt-5 pb-3.5 border-b border-neutral-100 bg-white shrink-0"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Image
                  src="/assets/GH_logo.svg"
                  alt="Great Homes"
                  width={118}
                  height={19}
                  className="h-[18px] sm:h-5 w-auto object-contain"
                />
                <span className="inline-flex items-center text-[10px] font-bold tracking-[0.14em] uppercase text-[#6E6A65] bg-[#F4F1EA] border border-[#E5E0D8] px-2 py-0.5 rounded-full font-display">
                  Kolkata
                </span>
              </div>
              <h2
                id="search-modal-title"
                className="text-lg sm:text-[22px] font-display font-bold text-[#111111] tracking-tight leading-snug"
              >
                Find Your Next Home in{' '}
                <span className="text-[#FF5A1F]">Kolkata</span>
              </h2>
            </div>

            <button
              type="button"
              onClick={closeSearchModal}
              aria-label="Close property search dialog"
              data-testid="search-modal-close-btn"
              className="w-11 h-11 md:w-9 md:h-9 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-600 hover:text-[#111111] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* UNIVERSAL SEARCH INPUT + FILTERS ROW */}
          <div className="mt-3 flex flex-col md:flex-row md:items-center gap-2">
            <div className="flex-1 min-w-0 min-h-[46px] md:min-h-[44px] flex items-center bg-white border border-neutral-300 md:border-neutral-200 rounded-xl px-3 focus-within:border-[#FF5A1F] focus-within:ring-3 focus-within:ring-[#FF5A1F]/15 transition-all">
              <Search className="w-4 h-4 text-[#FF5A1F] shrink-0 mr-2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    executeSearch();
                  }
                }}
                placeholder={UNIVERSAL_SEARCH_PLACEHOLDER}
                className="w-full min-w-0 text-sm text-[#111111] placeholder:text-neutral-400 outline-none bg-transparent font-body"
                aria-label="Universal property search input"
                data-testid="modal-universal-search-input"
              />

              {loading && (
                <Loader2 className="w-4 h-4 text-[#FF5A1F] animate-spin shrink-0 ml-1.5" />
              )}

              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search input"
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full hover:bg-neutral-100 transition-colors ml-1 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <div className="h-5 w-px bg-neutral-200 mx-1 shrink-0" aria-hidden="true" />
              <UseCurrentLocationAction
                variant="inline-icon"
                triggerContext="SEARCH_BAR"
                onLocationResolved={(outcome) => executeNearbySearch(outcome.mode)}
                className="w-9 h-9 md:w-8 md:h-8"
              />
            </div>

            <div className="grid grid-cols-3 md:flex md:items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Property Type Filter */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => togglePopover('propertyType')}
                  aria-expanded={openPopover === 'propertyType'}
                  aria-haspopup="listbox"
                  data-testid="modal-property-type-btn"
                  className={`w-full md:w-auto min-h-[40px] md:min-h-[44px] flex items-center justify-between gap-1 px-2.5 sm:px-3 rounded-xl border text-xs font-display font-medium transition-colors cursor-pointer ${
                    selectedPropertyType || openPopover === 'propertyType'
                      ? 'border-[#FF5A1F]/70 bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                      : 'border-neutral-200 bg-[#FAFAF8] text-neutral-700 hover:border-neutral-300'
                  }`}
                >
                  <span className="truncate sm:hidden">
                    {selectedPropertyType ? currentPropertyTypeLabel : 'All Types'}
                  </span>
                  <span className="hidden sm:inline truncate">{currentPropertyTypeLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                </button>

                {openPopover === 'propertyType' && (
                  <div
                    role="listbox"
                    aria-label="Property type"
                    className="absolute left-0 top-full mt-1.5 w-48 bg-white border border-neutral-200 rounded-xl shadow-xl py-1.5 z-50 animate-fade-in"
                  >
                    {PROPERTY_TYPE_OPTIONS.map((opt) => {
                      const isSelected = selectedPropertyType === opt.value;
                      return (
                        <button
                          key={opt.value || 'all'}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setSelectedPropertyType(opt.value);
                            setOpenPopover('none');
                          }}
                          className={`w-full text-left px-3.5 py-2 text-xs font-display transition-colors cursor-pointer flex items-center justify-between ${
                            isSelected
                              ? 'bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                              : 'text-neutral-700 hover:bg-neutral-50'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* BHK Filter */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => togglePopover('bhk')}
                  aria-expanded={openPopover === 'bhk'}
                  aria-haspopup="listbox"
                  data-testid="modal-bhk-btn"
                  className={`w-full md:w-auto min-h-[40px] md:min-h-[44px] flex items-center justify-between gap-1 px-2.5 sm:px-3 rounded-xl border text-xs font-display font-medium transition-colors cursor-pointer ${
                    selectedBhk || openPopover === 'bhk'
                      ? 'border-[#FF5A1F]/70 bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                      : 'border-neutral-200 bg-[#FAFAF8] text-neutral-700 hover:border-neutral-300'
                  }`}
                >
                  <span className="truncate">{currentBhkLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                </button>

                {openPopover === 'bhk' && (
                  <div
                    role="listbox"
                    aria-label="BHK configuration"
                    className="absolute left-1/2 -translate-x-1/2 md:translate-x-0 md:left-auto md:right-0 top-full mt-1.5 w-40 bg-white border border-neutral-200 rounded-xl shadow-xl py-1.5 z-50 animate-fade-in"
                  >
                    {BHK_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={selectedBhk === opt.value}
                        onClick={() => {
                          setSelectedBhk(opt.value);
                          setOpenPopover('none');
                        }}
                        className={`w-full text-left px-3.5 py-2 text-xs font-display transition-colors cursor-pointer flex items-center justify-between ${
                          selectedBhk === opt.value
                            ? 'bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                            : 'text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selectedBhk === opt.value && (
                          <Check className="w-3.5 h-3.5 text-[#FF5A1F]" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Budget Filter */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => togglePopover('budget')}
                  aria-expanded={openPopover === 'budget'}
                  aria-haspopup="listbox"
                  data-testid="modal-budget-btn"
                  className={`w-full md:w-auto min-h-[40px] md:min-h-[44px] flex items-center justify-between gap-1 px-2.5 sm:px-3 rounded-xl border text-xs font-display font-medium transition-colors cursor-pointer ${
                    selectedBudgetIndex > 0 || openPopover === 'budget'
                      ? 'border-[#FF5A1F]/70 bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                      : 'border-neutral-200 bg-[#FAFAF8] text-neutral-700 hover:border-neutral-300'
                  }`}
                >
                  <span className="truncate">{currentBudgetLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                </button>

                {openPopover === 'budget' && (
                  <div
                    role="listbox"
                    aria-label="Budget range"
                    className="absolute right-0 top-full mt-1.5 w-48 bg-white border border-neutral-200 rounded-xl shadow-xl py-1.5 z-50 animate-fade-in"
                  >
                    {currentBudgetOptions.map((opt, idx) => (
                      <button
                        key={opt.label}
                        type="button"
                        role="option"
                        aria-selected={selectedBudgetIndex === idx}
                        onClick={() => {
                          setSelectedBudgetIndex(idx);
                          setOpenPopover('none');
                        }}
                        className={`w-full text-left px-3.5 py-2 text-xs font-display transition-colors cursor-pointer flex items-center justify-between ${
                          selectedBudgetIndex === idx
                            ? 'bg-[#FFF5F0] text-[#FF5A1F] font-semibold'
                            : 'text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selectedBudgetIndex === idx && (
                          <Check className="w-3.5 h-3.5 text-[#FF5A1F]" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Desktop Primary Orange Search Button */}
              <button
                type="button"
                onClick={() => executeSearch()}
                data-testid="modal-search-submit-desktop"
                className="hidden md:inline-flex items-center justify-center gap-1.5 h-[44px] px-5 rounded-xl bg-[#FF5A1F] hover:bg-[#E54B14] text-white text-sm font-display font-semibold shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Search</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Contextual Search Intent Choices + Visible GPS Discovery Row */}
          <div className="mt-2.5 flex flex-col gap-2">
            <div
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
              role="group"
              aria-label="Filter search by category intent"
            >
              <span className="hidden sm:inline text-[11px] font-display font-semibold text-neutral-500 whitespace-nowrap shrink-0 mr-0.5">
                Explore:
              </span>
              {INTENT_CHOICES.map((choice) => {
                const Icon = choice.icon;
                const isActive = activeMode === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    aria-pressed={isActive}
                    data-testid={`modal-intent-${choice.id.toLowerCase()}`}
                    onClick={() => handleIntentChoiceChange(choice.id)}
                    className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-display font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                      isActive
                        ? 'bg-[#FFF5F0] text-[#FF5A1F] border border-[#FF5A1F]/45 font-semibold'
                        : 'bg-[#FAFAF8] text-neutral-700 border border-neutral-200/90 hover:border-neutral-300 hover:text-[#111111]'
                    }`}
                  >
                    <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{choice.label}</span>
                    <span className="sm:hidden">{choice.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden md:block">
              <UseCurrentLocationAction
                variant="bar"
                triggerContext="SEARCH_BAR"
                onLocationResolved={(outcome) => executeNearbySearch(outcome.mode)}
              />
            </div>
            <div className="md:hidden">
              <UseCurrentLocationAction
                variant="mobile-row"
                triggerContext="SEARCH_BAR"
                onLocationResolved={(outcome) => executeNearbySearch(outcome.mode)}
              />
            </div>
          </div>
        </div>

        {/* MAIN DISCOVERY BODY */}
        <div
          data-testid="search-modal-body"
          className="flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-neutral-100">
            {/* LEFT COLUMN: Recent Searches & Popular Locations */}
            <div className="md:col-span-5 p-4 sm:p-5 space-y-4 sm:space-y-5 bg-[#FAFAF8]/70">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display">
                    <Clock className="w-3.5 h-3.5 text-[#FF5A1F]" />
                    <span>Recent Searches</span>
                  </div>
                  {recentSearches.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllRecentSearches}
                      className="text-xs text-[#FF5A1F] hover:underline font-display font-medium cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {recentSearches.length > 0 ? (
                  <div className="flex flex-wrap md:flex-col gap-1.5">
                    {recentSearches.slice(0, 4).map((term) => (
                      <div
                        key={term}
                        className="group flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-white border border-neutral-200/80 hover:border-neutral-300 transition-all text-xs sm:text-[13px]"
                      >
                        <button
                          type="button"
                          onClick={() => handleRecentSearchClick(term)}
                          className="flex items-center gap-1.5 text-neutral-700 hover:text-[#FF5A1F] font-body font-medium text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">{term}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteRecentSearch(term);
                          }}
                          aria-label={`Remove recent search ${term}`}
                          className="p-0.5 text-neutral-400 hover:text-neutral-700 rounded transition-colors cursor-pointer shrink-0 ml-1.5"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-500 font-body">
                    Your recent property searches will appear here.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display mb-2.5">
                  <MapPin className="w-3.5 h-3.5 text-[#FF5A1F]" />
                  <span>Popular Locations</span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:flex-wrap md:overflow-visible">
                  {POPULAR_KOLKATA_LOCATIONS.map((loc) => (
                    <button
                      key={loc.slug}
                      type="button"
                      onClick={() => handleLocationChipClick(loc)}
                      className="px-3 py-1.5 rounded-full bg-white hover:bg-[#FFF5F0] text-neutral-800 hover:text-[#FF5A1F] border border-neutral-200 hover:border-[#FF5A1F]/60 text-xs font-display font-medium transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {loc.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Live Universal Autocomplete or Featured Verified Projects */}
            <div className="md:col-span-7 p-4 sm:p-5">
              {trimmedQuery.length >= 2 ? (
                <div className="space-y-4">
                  {isAmbiguousUniversalQuery && (
                    <div
                      data-testid="modal-ambiguous-intent-bar"
                      className="p-2.5 rounded-xl bg-[#FAFAF8] border border-neutral-200/80 flex flex-wrap items-center gap-1.5 text-xs"
                    >
                      <span className="text-neutral-600 font-body mr-1">
                        Search &ldquo;{trimmedQuery}&rdquo; in:
                      </span>
                      <button
                        type="button"
                        onClick={() => executeSearch(trimmedQuery, 'PROJECTS')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFF5F0] border border-neutral-200 hover:border-[#FF5A1F]/50 text-[#111111] hover:text-[#FF5A1F] font-display font-semibold transition-colors cursor-pointer"
                      >
                        <Building2 className="w-3 h-3 text-[#FF5A1F]" />
                        <span>Residential Projects</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => executeSearch(trimmedQuery, 'BUY')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFF5F0] border border-neutral-200 hover:border-[#FF5A1F]/50 text-[#111111] hover:text-[#FF5A1F] font-display font-semibold transition-colors cursor-pointer"
                      >
                        <Home className="w-3 h-3 text-[#FF5A1F]" />
                        <span>Buy Resale</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => executeSearch(trimmedQuery, 'RENT')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFF5F0] border border-neutral-200 hover:border-[#FF5A1F]/50 text-[#111111] hover:text-[#FF5A1F] font-display font-semibold transition-colors cursor-pointer"
                      >
                        <Key className="w-3 h-3 text-[#FF5A1F]" />
                        <span>Rent</span>
                      </button>
                    </div>
                  )}

                  {loading && !hasAnyResults ? (
                    <div className="space-y-2.5">
                      {[1, 2, 3].map((i) => (
                        <div
                          key={i}
                          className="flex items-center gap-3 p-2.5 bg-neutral-50 rounded-xl animate-pulse"
                        >
                          <div className="w-14 h-11 bg-neutral-200 rounded-lg shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-3.5 bg-neutral-200 rounded w-1/2" />
                            <div className="h-3 bg-neutral-200 rounded w-1/3" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : hasAnyResults ? (
                    <div className="space-y-4">
                      {suggestions.locations && suggestions.locations.length > 0 && (
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display mb-2">
                            <MapPin className="w-3.5 h-3.5 text-[#FF5A1F]" />
                            <span>Locations ({suggestions.locations.length})</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {suggestions.locations.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectSuggestion(item)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAFAF8] hover:bg-[#FFF5F0] border border-neutral-200 hover:border-[#FF5A1F]/50 text-xs font-display font-medium text-neutral-800 hover:text-[#FF5A1F] transition-colors cursor-pointer"
                              >
                                <MapPin className="w-3 h-3 text-[#FF5A1F] shrink-0" />
                                <HighlightMatch text={item.title} query={query} />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {suggestions.projects && suggestions.projects.length > 0 && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display">
                              <Building2 className="w-3.5 h-3.5 text-[#FF5A1F]" />
                              <span>Projects ({suggestions.projects.length})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => executeSearch(trimmedQuery, 'PROJECTS')}
                              className="text-xs text-[#FF5A1F] hover:underline font-display font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              <span>View all</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {suggestions.projects.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectSuggestion(item)}
                                className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-neutral-50 transition-colors border border-transparent hover:border-neutral-200/70 group text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="relative w-14 h-11 rounded-lg overflow-hidden bg-neutral-100 shrink-0 border border-neutral-100">
                                    {item.imageUrl ? (
                                      <Image
                                        src={item.imageUrl}
                                        alt={item.title}
                                        fill
                                        sizes="56px"
                                        className="object-cover group-hover:scale-105 transition-transform"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                        <Building2 className="w-4 h-4" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-sm font-semibold text-[#111111] group-hover:text-[#FF5A1F] transition-colors font-display truncate">
                                        <HighlightMatch text={item.title} query={query} />
                                      </p>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-100 shrink-0" />
                                    </div>
                                    {item.subtitle && (
                                      <p className="text-xs text-neutral-500 font-body truncate">
                                        {item.subtitle}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {item.priceDisplay && (
                                  <div className="text-right shrink-0 ml-3">
                                    <span className="text-xs sm:text-sm font-bold font-display text-[#111111] block">
                                      {item.priceDisplay}
                                    </span>
                                    <span className="text-[10px] text-neutral-400 font-body">
                                      Onwards
                                    </span>
                                  </div>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {suggestions.resales && suggestions.resales.length > 0 && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display">
                              <Home className="w-3.5 h-3.5 text-[#FF5A1F]" />
                              <span>Buy Resale ({suggestions.resales.length})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => executeSearch(trimmedQuery, 'BUY')}
                              className="text-xs text-[#FF5A1F] hover:underline font-display font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              <span>View all</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {suggestions.resales.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectSuggestion(item)}
                                className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-neutral-50 transition-colors border border-transparent hover:border-neutral-200/70 group text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="relative w-14 h-11 rounded-lg overflow-hidden bg-neutral-100 shrink-0 border border-neutral-100">
                                    {item.imageUrl ? (
                                      <Image
                                        src={item.imageUrl}
                                        alt={item.title}
                                        fill
                                        sizes="56px"
                                        className="object-cover group-hover:scale-105 transition-transform"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                        <Home className="w-4 h-4" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-sm font-semibold text-[#111111] group-hover:text-[#FF5A1F] transition-colors font-display truncate">
                                        <HighlightMatch text={item.title} query={query} />
                                      </p>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-100 shrink-0" />
                                    </div>
                                    {item.subtitle && (
                                      <p className="text-xs text-neutral-500 font-body truncate">
                                        {item.subtitle}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {item.priceDisplay && (
                                  <div className="text-right shrink-0 ml-3">
                                    <span className="text-xs sm:text-sm font-bold font-display text-[#111111] block">
                                      {item.priceDisplay}
                                    </span>
                                  </div>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {suggestions.rentals && suggestions.rentals.length > 0 && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display">
                              <Key className="w-3.5 h-3.5 text-[#FF5A1F]" />
                              <span>Rentals ({suggestions.rentals.length})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => executeSearch(trimmedQuery, 'RENT')}
                              className="text-xs text-[#FF5A1F] hover:underline font-display font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              <span>View all</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {suggestions.rentals.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectSuggestion(item)}
                                className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-neutral-50 transition-colors border border-transparent hover:border-neutral-200/70 group text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="relative w-14 h-11 rounded-lg overflow-hidden bg-neutral-100 shrink-0 border border-neutral-100">
                                    {item.imageUrl ? (
                                      <Image
                                        src={item.imageUrl}
                                        alt={item.title}
                                        fill
                                        sizes="56px"
                                        className="object-cover group-hover:scale-105 transition-transform"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                        <Key className="w-4 h-4" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-sm font-semibold text-[#111111] group-hover:text-[#FF5A1F] transition-colors font-display truncate">
                                        <HighlightMatch text={item.title} query={query} />
                                      </p>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-100 shrink-0" />
                                    </div>
                                    {item.subtitle && (
                                      <p className="text-xs text-neutral-500 font-body truncate">
                                        {item.subtitle}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {item.priceDisplay && (
                                  <div className="text-right shrink-0 ml-3">
                                    <span className="text-xs sm:text-sm font-bold font-display text-[#111111] block">
                                      {item.priceDisplay}
                                    </span>
                                  </div>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {suggestions.developers && suggestions.developers.length > 0 && (
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display mb-2">
                            <Users className="w-3.5 h-3.5 text-[#FF5A1F]" />
                            <span>Developers ({suggestions.developers.length})</span>
                          </div>

                          <div className="space-y-1.5">
                            {suggestions.developers.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectSuggestion(item)}
                                className="w-full flex items-center justify-between p-2.5 rounded-xl border border-neutral-200/80 hover:border-neutral-300 hover:bg-neutral-50 transition-all group text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-9 rounded-lg bg-neutral-100 flex items-center justify-center font-bold text-neutral-800 text-xs font-display shrink-0 border border-neutral-200">
                                    {item.title.substring(0, 2).toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-sm font-semibold text-[#111111] group-hover:text-[#FF5A1F] transition-colors font-display truncate">
                                        <HighlightMatch text={item.title} query={query} />
                                      </p>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-100 shrink-0" />
                                    </div>
                                    <p className="text-xs text-neutral-500 font-body truncate">
                                      Verified Developer • Kolkata
                                    </p>
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-[#FF5A1F] shrink-0 transition-colors" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center py-8 px-4">
                      <div className="w-11 h-11 rounded-full bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto mb-2.5">
                        <Search className="w-5 h-5" />
                      </div>
                      <h4 className="text-sm sm:text-base font-semibold text-[#111111] font-display">
                        No properties found for &ldquo;{query}&rdquo;
                      </h4>
                      <p className="mt-1 text-xs text-neutral-500 font-body max-w-sm mx-auto">
                        Try searching by major micro-market (e.g. Rajarhat, New Town, EM Bypass), developer name, or check your spelling.
                      </p>
                      <button
                        type="button"
                        onClick={() => executeSearch()}
                        className="mt-3 inline-flex items-center gap-1.5 text-xs sm:text-sm font-display font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
                      >
                        <span>Explore all available listings</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700 font-display">
                      <Compass className="w-3.5 h-3.5 text-[#FF5A1F]" />
                      <span>Featured Verified Projects</span>
                    </div>
                    <Link
                      href={activeIntentMeta.viewAllHref}
                      onClick={closeSearchModal}
                      className="text-xs text-[#FF5A1F] hover:underline font-display font-semibold flex items-center gap-0.5"
                    >
                      <span>View All</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>

                  <div className="space-y-2">
                    {FEATURED_KOLKATA_PROJECTS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectSuggestion(item as SuggestionItem)}
                        className="w-full flex items-center justify-between p-2 rounded-xl bg-white hover:bg-[#FAFAF8] transition-colors border border-neutral-100 hover:border-neutral-200 group text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-14 h-11 rounded-lg overflow-hidden bg-neutral-100 shrink-0 border border-neutral-100">
                            <Image
                              src={item.imageUrl}
                              alt={item.title}
                              fill
                              sizes="56px"
                              className="object-cover group-hover:scale-105 transition-transform"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-[13px] sm:text-sm font-semibold text-[#111111] group-hover:text-[#FF5A1F] transition-colors font-display truncate">
                                {item.title}
                              </p>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-100 shrink-0" />
                            </div>
                            <p className="text-xs text-neutral-500 font-body truncate">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 ml-3">
                          <span className="text-xs sm:text-[13px] font-bold font-display text-[#111111] block whitespace-nowrap">
                            {item.priceDisplay}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER */}
        <div className="px-4 sm:px-6 py-3 bg-[#FAFAF8] border-t border-neutral-200/80 shrink-0">
          <div className="md:hidden space-y-2">
            <button
              type="button"
              onClick={() => executeSearch()}
              data-testid="modal-search-submit-mobile"
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-[#FF5A1F] hover:bg-[#E54B14] active:scale-[0.99] text-white text-sm font-display font-semibold shadow-sm transition-all cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>{primarySearchCtaLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="flex items-center justify-between text-[11px] text-neutral-500 font-body">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span>Verified Kolkata Intelligence</span>
              </span>
              <button
                type="button"
                onClick={handleOpenAssistance}
                className="text-[#FF5A1F] font-display font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Talk to an Advisor</span>
              </button>
            </div>
          </div>

          <div className="hidden md:flex items-center justify-between gap-2 text-xs text-neutral-500 font-body">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span>100% Verified Real Estate Intelligence in Kolkata</span>
            </div>
            <button
              type="button"
              onClick={handleOpenAssistance}
              className="text-[#FF5A1F] font-display font-semibold hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Need shortlisting help? Talk to an Advisor</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
