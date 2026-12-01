'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { User, Bookmark, History, Sliders, LogOut, ChevronDown, Building2 } from 'lucide-react';
import { useCustomerAuth } from './CustomerAuthContext';
import { SkeletonBox } from '../common/Skeleton';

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
  const menuRef = useRef<HTMLDivElement>(null);

  const isControlled = controlledOpen !== undefined && typeof onOpenChange === 'function';
  const isOpen = isControlled ? controlledOpen : internalOpen;

  const setMenuOpen = (next: boolean) => {
    if (isControlled) {
      onOpenChange(next);
    } else {
      setInternalOpen(next);
    }
  };

  // Close Account Menu if customer becomes unauthenticated or session is cleared
  useEffect(() => {
    if (!customer && isOpen) {
      if (isControlled) {
        onOpenChange(false);
      } else {
        setInternalOpen(false);
      }
    }
  }, [customer, isOpen, isControlled, onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        if (isControlled) {
          onOpenChange(false);
        } else {
          setInternalOpen(false);
        }
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (isControlled) {
          onOpenChange(false);
        } else {
          setInternalOpen(false);
        }
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, isControlled, onOpenChange]);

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

  return (
    <div className="relative inline-flex items-center justify-end min-w-[86px] sm:min-w-[124px] h-9 sm:h-10 shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => setMenuOpen(!isOpen)}
        className="flex items-center justify-end gap-2 p-1 sm:p-1.5 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F] cursor-pointer max-w-full"
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-label="Customer account menu"
      >
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold font-display shadow-2xs shrink-0">
          {initials}
        </div>
        <span className="text-xs sm:text-sm font-semibold text-slate-800 hidden sm:inline-block font-display max-w-[72px] xl:max-w-[84px] truncate">
          {firstName}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 shadow-2xl rounded-2xl py-2 z-50 animate-fade-in"
        >
          <div className="px-4 py-2.5 border-b border-slate-100">
            <p className="text-sm font-semibold text-slate-900 font-display truncate">
              {customer.name || 'Valued Customer'}
            </p>
            {customer.email ? (
              <p className="text-xs text-slate-500 font-body truncate mt-0.5">
                {customer.email}
              </p>
            ) : (
              <p className="text-xs text-slate-500 font-body truncate mt-0.5">
                Great Homes Account
              </p>
            )}
          </div>

          <div className="py-1">
            <Link
              href="/my-properties"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className="flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-800 hover:text-[#E85D3F] hover:bg-slate-50 transition-colors font-body"
            >
              <Building2 className="w-4 h-4 text-slate-500" />
              <span>My Property Submissions</span>
            </Link>

            <Link
              href="/account/saved"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className="flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm text-slate-700 hover:text-[#E85D3F] hover:bg-slate-50 transition-colors font-body"
            >
              <Bookmark className="w-4 h-4 text-slate-400" />
              <span>Saved Homes & Projects</span>
            </Link>

            <Link
              href="/account/recently-viewed"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className="flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm text-slate-700 hover:text-[#E85D3F] hover:bg-slate-50 transition-colors font-body"
            >
              <History className="w-4 h-4 text-slate-400" />
              <span>Recently Viewed</span>
            </Link>

            <Link
              href="/account/preferences"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className="flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm text-slate-700 hover:text-[#E85D3F] hover:bg-slate-50 transition-colors font-body"
            >
              <Sliders className="w-4 h-4 text-slate-400" />
              <span>Search Preferences & Alerts</span>
            </Link>

            <Link
              href="/account/profile"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
              className="flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm text-slate-700 hover:text-[#E85D3F] hover:bg-slate-50 transition-colors font-body"
            >
              <User className="w-4 h-4 text-slate-400" />
              <span>Profile Settings</span>
            </Link>
          </div>

          <div className="border-t border-slate-100 pt-1 mt-1">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                logout();
              }}
              role="menuitem"
              className="flex items-center gap-3 w-full px-4 py-2.5 text-xs sm:text-sm text-red-600 hover:bg-red-50 transition-colors font-body cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

