'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  CheckCircle2,
  MapPin,
  Building2,
  Image as ImageIcon,
  Play,
} from 'lucide-react';
import { PropertyDetailMediaViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';

interface PropertyDetailGalleryProps {
  media: PropertyDetailMediaViewModel[];
  title: string;
  mode: 'RESALE' | 'RENTAL';
  isVerified: boolean;
  listingPartyLabel?: string;
  projectName?: string | null;
  locationDisplay: string;
}

function isVideoMediaItem(item: PropertyDetailMediaViewModel): boolean {
  const mediaType = (item.mediaType || '').toUpperCase();
  const category = (item.category || '').toUpperCase();
  if (mediaType === 'VIDEO' || category === 'WALKTHROUGH') return true;
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(item.url || '');
}

export function PropertyDetailGallery({
  media,
  title,
  mode,
  isVerified,
  projectName,
  locationDisplay,
}: PropertyDetailGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const lightboxThumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mobileThumbRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const validMedia = media.filter((m) => Boolean(m.url) && !failedUrls[m.url]);
  const totalItems = validMedia.length;
  const hasVideos = validMedia.some(isVideoMediaItem);
  const safeActiveIndex = totalItems > 0 ? Math.min(activeIndex, totalItems - 1) : 0;

  const handleImageError = useCallback((url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const handlePrev = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (totalItems <= 1) return;
      setActiveIndex((prev) => {
        const current = Math.min(prev, totalItems - 1);
        return (current - 1 + totalItems) % totalItems;
      });
    },
    [totalItems]
  );

  const handleNext = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (totalItems <= 1) return;
      setActiveIndex((prev) => {
        const current = Math.min(prev, totalItems - 1);
        return (current + 1) % totalItems;
      });
    },
    [totalItems]
  );

  const openLightboxAt = useCallback((index: number) => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    setActiveIndex(index);
    setLightboxOpen(true);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false);
    if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => target.focus());
      } else {
        target.focus();
      }
    }
  }, []);

  // Safely close lightbox if all images become unavailable
  useEffect(() => {
    if (lightboxOpen && totalItems === 0) {
      setLightboxOpen(false);
    }
  }, [lightboxOpen, totalItems]);

  // Keep lightbox keyboard navigation, body scroll lock, and initial focus accessible
  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'Home' && totalItems > 0) {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End' && totalItems > 0) {
        e.preventDefault();
        setActiveIndex(totalItems - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [lightboxOpen, totalItems, handleNext, handlePrev, closeLightbox]);

  // Keep active thumbnail visible in lightbox and mobile scrollable strips
  useEffect(() => {
    if (lightboxOpen) {
      const thumbEl = lightboxThumbRefs.current[safeActiveIndex];
      if (thumbEl && typeof thumbEl.scrollIntoView === 'function') {
        thumbEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }
  }, [lightboxOpen, safeActiveIndex]);

  useEffect(() => {
    const thumbEl = mobileThumbRefs.current[safeActiveIndex];
    if (thumbEl && typeof thumbEl.scrollIntoView === 'function') {
      thumbEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [safeActiveIndex]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || totalItems <= 1) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      // Only treat predominantly horizontal gestures as gallery swipes
      if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
        if (deltaX < 0) handleNext();
        else handlePrev();
      }
    },
    [totalItems, handleNext, handlePrev]
  );

  const modeBadgeLabel = mode === 'RESALE' ? 'Resale' : 'For Rent';
  const modeBadgeClass =
    mode === 'RESALE'
      ? 'bg-[#E85D3F] text-white'
      : 'bg-[#218C5A] text-white';

  // 0-Media / All-Images-Unavailable Neutral Branded Fallback (fixed height prevents layout shift)
  if (totalItems === 0) {
    return (
      <div
        role="region"
        aria-label="Property gallery placeholder"
        className="relative w-full h-[240px] sm:h-[340px] lg:h-[400px] rounded-2xl bg-gradient-to-br from-[#F5F2EB] via-[#EDE7DC] to-[#E3DDD0] border border-[#DFD8CA] overflow-hidden flex flex-col justify-between p-5 sm:p-7 text-[#111111]"
      >
        <div className="flex flex-wrap items-center gap-2 z-10">
          <span
            className={`px-3 py-1 rounded-md text-[11px] font-display font-bold tracking-wide shadow-2xs ${modeBadgeClass}`}
          >
            {modeBadgeLabel}
          </span>
          {isVerified && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-[11px] font-display font-semibold bg-[#1E8E5A] text-white shadow-2xs">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Verified Listing</span>
            </span>
          )}
        </div>

        <div className="my-auto flex flex-col items-center justify-center text-center space-y-2.5 py-4">
          <div className="w-12 h-12 rounded-xl bg-white/90 border border-[#DFD8CA] shadow-2xs flex items-center justify-center text-[#E85D3F]">
            <Building2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <p className="text-base sm:text-lg font-serif text-[#111111] max-w-md text-balance">
            {title}
          </p>
          <p className="text-xs text-[#111111]/70 font-body flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
            <span>Property photography available during assisted inspection</span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-[#111111]/75 font-body truncate">
          <MapPin className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
          <span className="truncate">
            {projectName ? `${projectName} · ${locationDisplay}` : locationDisplay}
          </span>
        </div>
      </div>
    );
  }

  const currentMedia = validMedia[safeActiveIndex];
  const currentIsVideo = isVideoMediaItem(currentMedia);
  const counterUnit = hasVideos ? 'Media' : totalItems === 1 ? 'Photo' : 'Photos';

  // Keep a stable 3-slot desktop thumbnail window around the active item so thumbnails don't jump
  const desktopWindowStart =
    totalItems <= 3 ? 0 : Math.min(Math.max(0, safeActiveIndex - 1), totalItems - 3);
  const desktopSideThumbnails =
    totalItems > 1
      ? validMedia
          .slice(desktopWindowStart, desktopWindowStart + 3)
          .map((item, offset) => ({ item, idx: desktopWindowStart + offset }))
      : [];
  const remainingDesktopCount = Math.max(0, totalItems - (desktopWindowStart + desktopSideThumbnails.length));

  return (
    <>
      {/* DESKTOP GALLERY (md and up) */}
      <div className="hidden md:grid md:grid-cols-12 gap-3" role="region" aria-label={`${title} media gallery`}>
        {/* Main Hero Stage */}
        <div
          className={`${
            totalItems === 1 ? 'md:col-span-12' : 'md:col-span-9'
          } relative h-[380px] lg:h-[420px] rounded-2xl overflow-hidden bg-[#EFECE6] border border-[#E6E2DC] group ${
            currentIsVideo ? '' : 'cursor-pointer'
          }`}
          onClick={() => {
            if (!currentIsVideo) openLightboxAt(safeActiveIndex);
          }}
        >
          {currentIsVideo ? (
            <video
              key={currentMedia.id}
              src={currentMedia.url}
              controls
              playsInline
              preload="metadata"
              aria-label={currentMedia.altText || `${title} video walkthrough`}
              className="w-full h-full object-cover bg-black"
            />
          ) : (
            <img
              src={currentMedia.url}
              alt={currentMedia.altText || title}
              referrerPolicy="no-referrer"
              onError={() => handleImageError(currentMedia.url)}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
            />
          )}

          {!currentIsVideo && (
            <>
              <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/50 via-black/15 to-transparent pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 via-black/15 to-transparent pointer-events-none" />
            </>
          )}

          {/* Top-Left Overlay Status (Max 2: Mode + Verified when genuinely verified) */}
          <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-2 z-10 pointer-events-none">
            <span
              className={`px-3 py-1 rounded-md text-[11px] font-display font-bold tracking-wide shadow-sm ${modeBadgeClass}`}
            >
              {modeBadgeLabel}
            </span>
            {isVerified && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-[11px] font-display font-semibold bg-[#1E8E5A] text-white shadow-sm">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Verified Listing</span>
              </span>
            )}
            {currentIsVideo && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-display font-semibold bg-[#111111]/85 text-white shadow-sm">
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Video Walkthrough</span>
              </span>
            )}
          </div>

          {/* Inline Prev / Next Controls */}
          {totalItems > 1 && (
            <>
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous property photo"
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white text-[#111111] shadow-md flex items-center justify-center transition-transform hover:scale-105 cursor-pointer z-10"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next property photo"
                className="absolute right-3.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white text-[#111111] shadow-md flex items-center justify-center transition-transform hover:scale-105 cursor-pointer z-10"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Bottom-Left Counter */}
          {!currentIsVideo && (
            <div className="absolute bottom-3.5 left-3.5 z-10">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#111111]/85 backdrop-blur-md text-white text-xs font-display font-semibold tabular-nums shadow-sm">
                <span>
                  {safeActiveIndex + 1} / {totalItems}
                </span>
                <span>{counterUnit}</span>
              </span>
            </div>
          )}

          {/* Fullscreen Expand Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openLightboxAt(safeActiveIndex);
            }}
            aria-label="Open fullscreen gallery"
            className={`absolute ${
              currentIsVideo ? 'top-3.5 right-3.5' : 'bottom-3.5 right-3.5'
            } w-10 h-10 rounded-full bg-[#111111]/80 hover:bg-[#111111] backdrop-blur-md text-white flex items-center justify-center transition-colors shadow-sm cursor-pointer z-10`}
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {/* Right Thumbnail Column */}
        {totalItems > 1 && (
          <div className="md:col-span-3 flex flex-col gap-3 h-[380px] lg:h-[420px]">
            {desktopSideThumbnails.map(({ item, idx }, stackPos) => {
              const isSelected = idx === safeActiveIndex;
              const isLastSlot = stackPos === desktopSideThumbnails.length - 1;
              const showMoreOverlay = isLastSlot && remainingDesktopCount > 0;
              const thumbIsVideo = isVideoMediaItem(item);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (showMoreOverlay) {
                      openLightboxAt(idx);
                    } else {
                      setActiveIndex(idx);
                    }
                  }}
                  aria-current={isSelected ? 'true' : undefined}
                  aria-label={
                    showMoreOverlay
                      ? `View all ${totalItems} property media items`
                      : thumbIsVideo
                        ? `Play video walkthrough ${idx + 1}`
                        : `Select property photo ${idx + 1}`
                  }
                  className={`relative flex-1 w-full rounded-xl overflow-hidden bg-[#EFECE6] group cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] transition-all ${
                    isSelected
                      ? 'ring-2 ring-[#E85D3F] border border-[#E85D3F]'
                      : 'border border-[#E6E2DC] opacity-90 hover:opacity-100'
                  }`}
                >
                  {thumbIsVideo ? (
                    <div className="w-full h-full bg-[#18181B] flex flex-col items-center justify-center gap-1 text-white">
                      <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      </span>
                      <span className="text-[11px] font-display font-semibold">Walkthrough</span>
                    </div>
                  ) : (
                    <img
                      src={item.url}
                      alt={item.altText || `${title} thumbnail ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      onError={() => handleImageError(item.url)}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  {showMoreOverlay ? (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex flex-col items-center justify-center transition-colors group-hover:bg-black/70">
                      <span className="text-xl lg:text-2xl font-display font-bold text-white tracking-tight tabular-nums">
                        +{remainingDesktopCount}
                      </span>
                      <span className="text-[10px] font-display font-medium text-white/85">
                        View all {totalItems}
                      </span>
                    </div>
                  ) : (
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* MOBILE GALLERY (below md) */}
      <div className="md:hidden space-y-2.5" role="region" aria-label={`${title} mobile gallery`}>
        <div
          className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-[#EFECE6] border border-[#E6E2DC] touch-pan-y"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onClick={() => {
            if (!currentIsVideo) openLightboxAt(safeActiveIndex);
          }}
        >
          {currentIsVideo ? (
            <video
              key={currentMedia.id}
              src={currentMedia.url}
              controls
              playsInline
              preload="metadata"
              aria-label={currentMedia.altText || `${title} video walkthrough`}
              className="w-full h-full object-cover bg-black"
            />
          ) : (
            <img
              src={currentMedia.url}
              alt={currentMedia.altText || title}
              referrerPolicy="no-referrer"
              onError={() => handleImageError(currentMedia.url)}
              className="w-full h-full object-cover"
            />
          )}

          {!currentIsVideo && (
            <>
              <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/50 via-black/15 to-transparent pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 via-black/10 to-transparent pointer-events-none" />
            </>
          )}

          {/* Top-Left Mode & Verified Status */}
          <div className="absolute top-2.5 left-2.5 right-16 flex flex-wrap items-center gap-1.5 z-10 pointer-events-none">
            <span
              className={`px-2.5 py-0.5 rounded-md text-[10px] font-display font-bold tracking-wide shadow-xs ${modeBadgeClass}`}
            >
              {modeBadgeLabel}
            </span>
            {isVerified && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-display font-semibold bg-[#1E8E5A] text-white shadow-xs">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>Verified Listing</span>
              </span>
            )}
            {currentIsVideo && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-display font-semibold bg-[#111111]/85 text-white shadow-xs">
                <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                <span>Video Walkthrough</span>
              </span>
            )}
          </div>

          {/* Top-Right Counter */}
          <div className="absolute top-2.5 right-2.5 z-10 pointer-events-none">
            <span className="px-2.5 py-0.5 rounded-md bg-[#111111]/85 backdrop-blur-md text-white text-[11px] font-display font-semibold tabular-nums">
              {safeActiveIndex + 1} / {totalItems}
            </span>
          </div>

          {/* Mobile Prev / Next Tap Buttons (when > 1 item) */}
          {totalItems > 1 && !currentIsVideo && (
            <>
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous property photo"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-[#111111] shadow-md flex items-center justify-center z-10 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next property photo"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-[#111111] shadow-md flex items-center justify-center z-10 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Bottom-Right Fullscreen Trigger (40x40 touch target) */}
          {!currentIsVideo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openLightboxAt(safeActiveIndex);
              }}
              aria-label="Open fullscreen gallery"
              className="absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-[#111111]/80 backdrop-blur-md text-white flex items-center justify-center z-10 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Mobile Thumbnail Strip */}
        {totalItems > 1 && (
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
              {validMedia.map((item, idx) => {
                const isSelected = idx === safeActiveIndex;
                const thumbIsVideo = isVideoMediaItem(item);

                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      mobileThumbRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-current={isSelected ? 'true' : undefined}
                    aria-label={
                      thumbIsVideo
                        ? `Play video walkthrough ${idx + 1}`
                        : `View photo ${idx + 1}`
                    }
                    className={`relative w-20 aspect-[16/10] rounded-xl overflow-hidden bg-[#EFECE6] shrink-0 transition-all cursor-pointer ${
                      isSelected
                        ? 'ring-2 ring-[#E85D3F] ring-offset-1 opacity-100'
                        : 'opacity-80 hover:opacity-100 border border-[#E6E2DC]'
                    }`}
                  >
                    {thumbIsVideo ? (
                      <div className="w-full h-full bg-[#18181B] flex items-center justify-center text-white">
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      </div>
                    ) : (
                      <img
                        src={item.url}
                        alt={item.altText || `${title} thumbnail ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() => handleImageError(item.url)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {totalItems > 4 && (
              <button
                type="button"
                onClick={() => openLightboxAt(safeActiveIndex)}
                aria-label={`View all ${totalItems} property photos`}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#E6E2DC] text-[11px] font-display font-semibold text-[#111111] shrink-0 cursor-pointer"
              >
                All {totalItems}
              </button>
            )}
          </div>
        )}
      </div>

      {/* FULLSCREEN LIGHTBOX MODAL */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} photo gallery`}
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col justify-between p-4 sm:p-6 select-none animate-in fade-in duration-150"
          onClick={closeLightbox}
        >
          <div
            className="flex items-center justify-between gap-3 text-white max-w-7xl w-full mx-auto z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="px-3 py-1 rounded-md bg-white/10 border border-white/15 font-display text-xs font-semibold tabular-nums shrink-0">
                {safeActiveIndex + 1} / {totalItems}
              </span>
              <span className="text-xs sm:text-sm font-body text-white/80 truncate">
                {currentMedia.caption || currentMedia.altText || title}
              </span>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={closeLightbox}
              aria-label="Close fullscreen gallery"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-4 max-w-6xl w-full mx-auto overflow-hidden touch-pan-y"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {totalItems > 1 && (
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous photo"
                className="absolute left-2 sm:left-4 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            {currentIsVideo ? (
              <video
                key={currentMedia.id}
                src={currentMedia.url}
                controls
                playsInline
                aria-label={currentMedia.altText || `${title} video walkthrough`}
                className="max-h-[72vh] max-w-full rounded-lg shadow-2xl bg-black"
              />
            ) : (
              <img
                src={currentMedia.url}
                alt={currentMedia.altText || title}
                referrerPolicy="no-referrer"
                onError={() => handleImageError(currentMedia.url)}
                className="max-h-[72vh] max-w-full object-contain rounded-lg shadow-2xl"
              />
            )}

            {totalItems > 1 && (
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next photo"
                className="absolute right-2 sm:right-4 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {totalItems > 1 && (
            <div
              className="max-w-4xl w-full mx-auto overflow-x-auto no-scrollbar py-2 flex items-center justify-start sm:justify-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              {validMedia.map((item, idx) => {
                const thumbIsVideo = isVideoMediaItem(item);
                const isSelected = idx === safeActiveIndex;
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      lightboxThumbRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-current={isSelected ? 'true' : undefined}
                    aria-label={
                      thumbIsVideo
                        ? `Play video walkthrough ${idx + 1}`
                        : `View photo ${idx + 1}`
                    }
                    className={`relative w-16 h-12 sm:w-20 sm:h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#E85D3F] scale-105 opacity-100'
                        : 'border-transparent opacity-50 hover:opacity-80'
                    }`}
                  >
                    {thumbIsVideo ? (
                      <div className="w-full h-full bg-[#18181B] flex items-center justify-center text-white">
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      </div>
                    ) : (
                      <img
                        src={item.url}
                        alt={item.altText || `Photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() => handleImageError(item.url)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}
