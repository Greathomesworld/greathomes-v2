'use client';

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { User, Bookmark, History, Sliders, LogOut, ChevronDown, Building2 } from 'lucide-react';
import { useCustomerAuth } from './CustomerAuthContext';
import { SkeletonBox } from '../common/Skeleton';

const MOBILE_MEDIA_QUERY = '(max-width: 639px)';
const DEFAULT_MOBILE_HEADER_HEIGHT = 56;
const MOBILE_MENU_TOP_GAP = 8;
const MOBILE_MENU_MAX_WIDTH = 398;
const CARET_HALF_WIDTH = 6;

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface MobileAccountMenuLayout {
  isMobile: boolean;
  headerBottom: number;
  menuTop: number;
  sideMargin: number;
  panelWidth: number;
  caretRight: number;
}

export function computeMobileAccountMenuLayout(params: {
  viewportWidth: number;
  headerBottom?: number | null;
  triggerCenterX?: number | null;
}): MobileAccountMenuLayout {
  const { viewportWidth, headerBottom: rawHeaderBottom, triggerCenterX } = params;
  const isMobile = viewportWidth < 640;
  const headerBottom = Math.max(
    48,
    Math.min(
      Math.round(
        typeof rawHeaderBottom === 'number' && Number.isFinite(rawHeaderBottom) && rawHeaderBottom > 0
          ? rawHeaderBottom
          : DEFAULT_MOBILE_HEADER_HEIGHT
      ),
      96
    )
  );
  const sideMargin = viewportWidth < 360 ? 12 : 16;
  const availableWidth = Math.max(0, viewportWidth - sideMargin * 2);
  const panelWidth = Math.min(MOBILE_MENU_MAX_WIDTH, availableWidth);
  const panelRight = viewportWidth - sideMargin;

  const fallbackCaretRight = Math.min(60, Math.max(20, panelWidth - 32));
  const rawCaretRight =
    typeof triggerCenterX === 'number' && Number.isFinite(triggerCenterX)
      ? Math.round(panelRight - triggerCenterX - CARET_HALF_WIDTH)
      : fallbackCaretRight;
  const caretRight = Math.max(20, Math.min(rawCaretRight, Math.max(20, panelWidth - 32)));

  return {
    isMobile,
    headerBottom,
    menuTop: headerBottom + MOBILE_MENU_TOP_GAP,
    sideMargin,
    panelWidth,
    caretRight,
  };
}

const ACCOUNT_MENU_ITEMS = [
  {
    href: '/my-properties',
    label: 'My Property Submissions',
    icon: Building2,
    emphasize: true,
  },
  {
    href: '/account/saved',
    label: 'Saved Homes & Projects',
    icon: Bookmark,
    emphasize: false,
  },
  {
    href: '/account/recently-viewed',
    label: 'Recently Viewed',
    icon: History,
    emphasize: false,
  },
  {
    href: '/account/preferences',
    label: 'Search Preferences & Alerts',
    icon: Sliders,
    emphasize: false,
  },
  {
    href: '/account/profile',
    label: 'Profile Settings',
    icon: User,
    emphasize: false,
  },
] as const;

export interface CustomerNavControlProps {
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSignInClick?: () => void;
}

export function CustomerNavControl({
  isOpen: controlledOpen,
  onOpenChange,
  onSignInClick,
}: CustomerNavControlProps = {}) {
  const { customer, loading, openAuthModal, logout } = useCustomerAuth();
  const [internalOpen, setInternalOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [mobileLayout, setMobileLayout] = useState<MobileAccountMenuLayout>(() =>
    computeMobileAccountMenuLayout({ viewportWidth: 375 })
  );

  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const mobileBackdropRef = useRef<HTMLDivElement>(null);

  const isControlled = controlledOpen !== undefined && typeof onOpenChange === 'function';
  const isOpen = isControlled ? controlledOpen : internalOpen;

  const setMenuOpen = useCallback(
    (next: boolean) => {
      if (isControlled) {
        onOpenChange(next);
      } else {
        setInternalOpen(next);
      }
    },
    [isControlled, onOpenChange]
  );

  // Track responsive breakpoint (< 640px mobile vs >= 640px desktop)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(MOBILE_MEDIA_QUERY);
    const updateViewport = () => setIsMobileViewport(media.matches);
    updateViewport();
    media.addEventListener('change', updateViewport);
    return () => media.removeEventListener('change', updateViewport);
  }, []);

  // Measure header bottom and trigger horizontal center when mobile account menu is open
  const syncMobileLayout = useCallback(() => {
    if (typeof window === 'undefined') return;
    const headerEl = menuRef.current?.closest('header');
    const triggerRect = triggerRef.current?.getBoundingClientRect();
    const headerBottom = headerEl
      ? headerEl.getBoundingClientRect().bottom
      : triggerRect
        ? triggerRect.bottom + 4
        : DEFAULT_MOBILE_HEADER_HEIGHT;
    const triggerCenterX = triggerRect ? triggerRect.left + triggerRect.width / 2 : null;

    setMobileLayout(
      computeMobileAccountMenuLayout({
        viewportWidth: window.innerWidth,
        headerBottom,
        triggerCenterX,
      })
    );
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen || !isMobileViewport) return;
    syncMobileLayout();

    window.addEventListener('resize', syncMobileLayout);
    window.addEventListener('scroll', syncMobileLayout, { passive: true });
    return () => {
      window.removeEventListener('resize', syncMobileLayout);
      window.removeEventListener('scroll', syncMobileLayout);
    };
  }, [isOpen, isMobileViewport, syncMobileLayout]);

  // Prevent background page scroll on mobile while account menu overlay is open
  useEffect(() => {
    if (!isOpen || !isMobileViewport) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isMobileViewport]);

  // Close Account Menu if customer becomes unauthenticated or session is cleared
  useEffect(() => {
    if (!customer && isOpen) {
      setMenuOpen(false);
    }
  }, [customer, isOpen, setMenuOpen]);

  // Single outside-click and Escape handler covering both desktop inline and mobile portal panels
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      const insideTrigger = menuRef.current?.contains(target) ?? false;
      const insideMobilePanel = mobilePanelRef.current?.contains(target) ?? false;
      const insideMobileBackdrop = mobileBackdropRef.current?.contains(target) ?? false;
      if (!insideTrigger && !insideMobilePanel && !insideMobileBackdrop) {
        setMenuOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, setMenuOpen]);

  if (loading) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Checking account status"
        className="inline-flex items-center justify-end min-w-[86px] sm:min-w-[124px] h-9 sm:h-10 shrink-0"
      >
        <span className="sr-only">Checking account status</span>
        <SkeletonBox className="h-8 sm:h-9 w-[86px] sm:w-[124px] rounded-xl" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="inline-flex items-center justify-end min-w-[86px] sm:min-w-[124px] h-9 sm:h-10 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSignInClick?.();
            openAuthModal('login');
          }}
          className="w-full sm:w-[124px] flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-xl transition-all shadow-2xs font-display shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
        >
          <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-600 shrink-0" />
          <span>Sign In</span>
        </button>
      </div>
    );
  }

  const initials = customer.name
    ? customer.name
        .split(' ')
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'U';

  const firstName = customer.name ? customer.name.split(' ')[0] : 'My Account';

  const menuContent = (
    <>
      <div className="px-4 py-2.5 border-b border-slate-100">
        <p className="text-sm font-semibold text-slate-900 font-display truncate">
          {customer.name || 'Valued Customer'}
        </p>
        <p className="text-xs text-slate-500 font-body truncate mt-0.5">
          {customer.email || 'Great Homes Account'}
        </p>
      </div>

      <div className="py-1">
        {ACCOUNT_MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className={`group flex items-center gap-3 px-4 min-h-[44px] sm:min-h-0 py-2.5 text-sm leading-snug ${
                item.emphasize ? 'font-medium text-slate-800' : 'font-normal sm:font-normal text-slate-700'
              } hover:text-[#E85D3F] hover:bg-slate-50 active:bg-slate-100/80 transition-colors font-display focus-visible:outline-none focus-visible:bg-slate-50 focus-visible:text-[#E85D3F]`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-colors ${
                  item.emphasize
                    ? 'text-slate-500 group-hover:text-[#E85D3F]'
                    : 'text-slate-400 group-hover:text-[#E85D3F]'
                }`}
              />
              <span className="min-w-0 whitespace-normal">{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="border-t border-slate-100 pt-1.5 mt-1">
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            logout();
          }}
          role="menuitem"
          className="flex items-center gap-3 w-full px-4 min-h-[44px] sm:min-h-0 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 active:bg-red-100/70 transition-colors font-display text-left cursor-pointer focus-visible:outline-none focus-visible:bg-red-50"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </>
  );

  return (
    <div
      className="relative inline-flex items-center justify-end min-w-[44px] sm:min-w-[124px] h-9 sm:h-10 shrink-0"
      ref={menuRef}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen(!isOpen)}
        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center sm:justify-end gap-1.5 sm:gap-2 px-1.5 py-1 sm:p-1.5 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F] cursor-pointer max-w-full"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={isOpen ? menuId : undefined}
        aria-label="Customer account menu"
      >
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold font-display shadow-2xs shrink-0">
          {initials}
        </div>
        <span className="text-xs sm:text-sm font-semibold text-slate-800 hidden sm:inline-block font-display max-w-[72px] xl:max-w-[84px] truncate">
          {firstName}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Desktop (>= 640px): Inline dropdown anchored directly below trigger */}
      {isOpen && !isMobileViewport && (
        <div
          id={menuId}
          role="menu"
          aria-label="Customer account options"
          className="hidden sm:block absolute top-full right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 shadow-2xl rounded-2xl py-2 z-50 animate-fade-in"
        >
          {menuContent}
        </div>
      )}

      {/* Mobile (< 640px): Portal below sticky header to avoid backdrop-filter fixed-position trap */}
      {isOpen &&
        isMobileViewport &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              ref={mobileBackdropRef}
              aria-hidden="true"
              style={{ top: `${mobileLayout.headerBottom}px` }}
              className="fixed inset-x-0 bottom-0 z-50 bg-slate-950/20 backdrop-blur-[1px] sm:hidden animate-fade-in"
              onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen(false);
              }}
            />
            <div
              ref={mobilePanelRef}
              id={menuId}
              role="menu"
              aria-label="Customer account options"
              style={{ top: `${mobileLayout.menuTop}px` }}
              className="fixed z-[60] left-3 right-3 min-[360px]:left-4 min-[360px]:right-4 max-w-[398px] ml-auto bg-white border border-slate-200/95 shadow-[0_18px_40px_-12px_rgba(15,23,42,0.22)] rounded-2xl sm:hidden animate-fade-in"
            >
              <span
                aria-hidden="true"
                style={{ right: `${mobileLayout.caretRight}px` }}
                className="pointer-events-none absolute -top-[6px] w-3 h-3 rotate-45 bg-white border-t border-l border-slate-200/95 rounded-tl-[2px]"
              />
              <div className="py-1.5 max-h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain rounded-2xl">
                {menuContent}
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
}


