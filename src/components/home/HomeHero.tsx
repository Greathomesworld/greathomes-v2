'use client';

import React, { useRef, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { motion, useReducedMotion } from 'motion/react';
import { UniversalSearch } from '../search/UniversalSearch';
import { useSearch } from '@/src/context/SearchContext';
import type { SmartTickerPublicSeed } from '@/src/domain/search/smartSearchTicker';

interface HomeHeroProps {
  popularLocations?: { name: string; slug: string }[];
  tickerSeed?: SmartTickerPublicSeed;
}

const DEFAULT_POPULAR_LOCATIONS = [
  { name: 'Rajarhat', slug: 'rajarhat' },
  { name: 'New Town', slug: 'new-town' },
  { name: 'EM Bypass', slug: 'em-bypass' },
  { name: 'Tollygunge', slug: 'tollygunge' },
  { name: 'Southern Bypass', slug: 'southern-bypass' },
];

export function HomeHero({ popularLocations, tickerSeed }: HomeHeroProps = {}) {
  const prefersReducedMotion = useReducedMotion();
  const { setIsStickyVisible } = useSearch();

  const sentinelRef = useRef<HTMLDivElement>(null);

  const locationsToDisplay =
    popularLocations && popularLocations.length > 0
      ? popularLocations
      : DEFAULT_POPULAR_LOCATIONS;

  // Track hero search exit/entry using IntersectionObserver with zero layout shift
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        const isPastHero = !entry.isIntersecting && entry.boundingClientRect.top <= 100;
        setIsStickyVisible(isPastHero);
      },
      {
        root: null,
        threshold: [0, 1],
        rootMargin: '-70px 0px 0px 0px',
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
      setIsStickyVisible(false);
    };
  }, [setIsStickyVisible]);

  const animateProps = {
    initial: false as const,
    animate: { opacity: 1, y: 0 },
    transition: { duration: prefersReducedMotion ? 0 : 0.45, ease: 'easeOut' as const },
  };

  return (
    <section className="relative z-20 w-full bg-[#FAFAF8] text-[#111111] min-h-[420px] sm:min-h-[470px] lg:min-h-[520px] flex items-center border-b border-neutral-200/80">
      {/* 1. Victoria Memorial Golden Hour Background Image with Soft White Editorial Scrim */}
      <div className="absolute inset-0 z-0 select-none pointer-events-none overflow-hidden">
        <Image
          src="https://images.unsplash.com/photo-1558431382-27e303142255?auto=format&fit=crop&w=2000&q=85"
          alt="Victoria Memorial Kolkata at Golden Hour"
          fill
          priority
          sizes="100vw"
          className="object-cover object-center opacity-80 sm:opacity-85"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/75 via-white/45 to-[#FAFAF8]/95" />
        <div className="absolute inset-0 bg-gradient-to-r from-white/55 via-transparent to-white/55" />
      </div>

      {/* 2. Content & Single Universal Search Bar */}
      <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-9 sm:py-12 lg:py-16 flex flex-col items-center">
        <div className="w-full max-w-3xl text-center space-y-4 sm:space-y-5 flex flex-col items-center">
          {/* 1. Hero Label, 2. Headline, 3. Supporting Description */}
          <motion.div
            {...animateProps}
            className="space-y-2.5 sm:space-y-3 flex flex-col items-center"
          >
            <div className="inline-flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs font-display font-bold uppercase tracking-[0.11em] sm:tracking-[0.18em] text-[#FF5A1F] bg-white/95 backdrop-blur-md px-3 sm:px-3.5 py-1.5 rounded-full border border-neutral-200/90 shadow-2xs whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF5A1F] shrink-0" />
              <span>Kolkata’s Verified Property Platform</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] xl:text-6xl font-editorial font-normal text-[#111111] tracking-tight leading-[1.08] sm:leading-[1.05] text-center text-balance">
              Find Your{' '}
              <span className="text-[#FF5A1F]">Great Place</span>
            </h1>

            <p className="text-xs sm:text-sm lg:text-base text-neutral-700 font-body leading-relaxed max-w-xl font-normal text-center">
              Discover verified homes, residential projects and real property intelligence across Kolkata — and make your next move with confidence.
            </p>
          </motion.div>

          {/* 4. Single Compact Universal Search Bar */}
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.45,
              delay: prefersReducedMotion ? 0 : 0.08,
              ease: 'easeOut',
            }}
            className="w-full max-w-[700px] mx-auto pt-1 sm:pt-1.5 relative z-30"
          >
            <UniversalSearch publicSeed={tickerSeed} />
          </motion.div>

          {/* Observer Sentinel Element immediately below hero search bar */}
          <div
            ref={sentinelRef}
            className="w-full h-1 pointer-events-none opacity-0"
            aria-hidden="true"
          />

          {/* 5. Popular Location Chips (Horizontally scrollable on mobile, centered row on desktop) */}
          <motion.div
            initial={false}
            animate={{ opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.4,
              delay: prefersReducedMotion ? 0 : 0.16,
            }}
            className="w-full max-w-[760px] flex items-center justify-start sm:justify-center gap-2 text-xs font-body overflow-x-auto no-scrollbar py-0.5 px-0.5 sm:flex-wrap"
            aria-label="Popular Kolkata locations"
          >
            <span className="text-neutral-700 font-display font-semibold text-xs whitespace-nowrap shrink-0 mr-0.5">
              Popular Locations:
            </span>
            {locationsToDisplay.map((loc) => (
              <Link
                key={loc.slug}
                href={`/locations/${encodeURIComponent(loc.slug)}`}
                prefetch={false}
                className="px-3 py-1.5 rounded-full bg-white/95 hover:bg-white text-neutral-800 hover:text-[#FF5A1F] border border-neutral-200/90 hover:border-[#FF5A1F]/70 text-xs font-display font-medium shadow-2xs transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0"
              >
                {loc.name}
              </Link>
            ))}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
