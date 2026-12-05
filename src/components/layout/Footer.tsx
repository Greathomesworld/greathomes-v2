'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCustomerAuth } from '../customer/CustomerAuthContext';
import { useVisitorTelemetry } from '../telemetry/VisitorTelemetryProvider';
import { useLocationIntelligence } from '../location/LocationIntelligenceContext';

export function Footer() {
  const pathname = usePathname();
  const { customer, openAuthModal } = useCustomerAuth();
  const { optedOut, setOptOut } = useVisitorTelemetry();
  const { context: locationContext, activeCoords, openGpsConsentModal, revokeGps } =
    useLocationIntelligence();

  if (pathname?.startsWith('/admin')) {
    return null;
  }

  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-[#111111] text-white border-t border-white/10 pt-16 pb-36 md:pb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-12">
          {/* Column 1: DISCOVER */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white/50 font-display mb-4">
              Discover
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm font-body text-white/80">
              <li>
                <Link href="/projects" prefetch={false} className="hover:text-white transition-colors">
                  All Projects
                </Link>
              </li>
              <li>
                <Link href="/buy" prefetch={false} className="hover:text-white transition-colors">
                  Buy &amp; Resale Homes
                </Link>
              </li>
              <li>
                <Link href="/rent" prefetch={false} className="hover:text-white transition-colors">
                  Rentals in Kolkata
                </Link>
              </li>
              <li>
                <Link href="/post-property" prefetch={false} className="hover:text-white transition-colors">
                  Post Property Free
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 2: EXPLORE */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white/50 font-display mb-4">
              Explore
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm font-body text-white/80">
              <li>
                <Link href="/locations" prefetch={false} className="hover:text-white transition-colors">
                  Kolkata Locations
                </Link>
              </li>
              <li>
                <Link href="/developers" prefetch={false} className="hover:text-white transition-colors">
                  Verified Developers
                </Link>
              </li>
              <li>
                <Link href="/reviews" prefetch={false} className="hover:text-white transition-colors">
                  Project Reviews
                </Link>
              </li>
              <li>
                <Link href="/guides" prefetch={false} className="hover:text-white transition-colors">
                  Homebuyer Guides
                </Link>
              </li>
              <li>
                <Link href="/market" prefetch={false} className="hover:text-white transition-colors">
                  Market Intelligence
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: POPULAR SEARCHES (Curated Canonical BHK Landing Pages) */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white/50 font-display mb-4">
              Popular Searches
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm font-body text-white/80">
              <li>
                <Link href="/buy/2-bhk-flats-in-kolkata" prefetch={false} className="hover:text-white transition-colors">
                  2 BHK Flats in Kolkata
                </Link>
              </li>
              <li>
                <Link href="/buy/3-bhk-flats-in-kolkata" prefetch={false} className="hover:text-white transition-colors">
                  3 BHK Flats in Kolkata
                </Link>
              </li>
              <li>
                <Link href="/buy/3-bhk-flats-in-rajarhat" prefetch={false} className="hover:text-white transition-colors">
                  3 BHK Flats in Rajarhat
                </Link>
              </li>
              <li>
                <Link href="/buy/3-bhk-flats-in-new-town" prefetch={false} className="hover:text-white transition-colors">
                  3 BHK Flats in New Town
                </Link>
              </li>
              <li>
                <Link href="/buy/3-bhk-flats-in-em-bypass" prefetch={false} className="hover:text-white transition-colors">
                  3 BHK Flats in EM Bypass
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4: GREAT HOMES & ACCOUNT */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white/50 font-display mb-4">
              Great Homes
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm font-body text-white/80">
              <li>
                <Link href="/#why-great-homes" prefetch={false} className="hover:text-white transition-colors">
                  About Great Homes
                </Link>
              </li>
              {customer ? (
                <>
                  <li>
                    <Link href="/account/profile" prefetch={false} className="hover:text-white transition-colors">
                      My Account ({customer.name.split(' ')[0]})
                    </Link>
                  </li>
                  <li>
                    <Link href="/account/saved" prefetch={false} className="hover:text-white transition-colors">
                      Saved Homes
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/account/recently-viewed"
                      prefetch={false}
                      className="hover:text-white transition-colors"
                    >
                      Recently Viewed
                    </Link>
                  </li>
                </>
              ) : (
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="hover:text-white transition-colors text-left font-body cursor-pointer"
                  >
                    Sign In / Saved Homes
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => setOptOut(!optedOut)}
                  className="hover:text-white transition-colors text-left font-body cursor-pointer text-white/70"
                  title="Toggle first-party property discovery analytics"
                >
                  {optedOut ? 'Discovery Analytics: Off' : 'Discovery Analytics: On'}
                </button>
              </li>
              <li>
                {optedOut ? (
                  <Link
                    href="/nearby"
                    prefetch={false}
                    className="hover:text-white transition-colors text-white/70"
                  >
                    Nearby Properties (Area Mode)
                  </Link>
                ) : activeCoords || locationContext?.gpsConsent?.status === 'GRANTED' ? (
                  <button
                    type="button"
                    data-testid="footer-location-manage-btn"
                    onClick={() => revokeGps('ACCOUNT_PREFERENCES')}
                    className="hover:text-white transition-colors text-left font-body cursor-pointer text-white/70"
                    title="Stop sharing browser GPS and clear stored precise coordinates"
                  >
                    Location: GPS Active (Turn Off)
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="footer-location-enable-btn"
                    onClick={() => openGpsConsentModal('FIND_NEAR_ME')}
                    className="hover:text-white transition-colors text-left font-body cursor-pointer text-white/70"
                    title="Enable browser GPS to rank nearby Kolkata properties"
                  >
                    Location: Enable Nearby GPS
                  </button>
                )}
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/50 font-body">
          <div className="flex items-center gap-2">
            <span className="text-base font-serif font-bold text-white tracking-tight">
              Great Homes
            </span>
            <span>· Verified Kolkata Residential Property Discovery</span>
          </div>
          <p suppressHydrationWarning>© {currentYear} Great Homes. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
