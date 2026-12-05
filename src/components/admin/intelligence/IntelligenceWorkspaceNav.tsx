'use client';

import React from 'react';
import Link from 'next/link';
import {
  LayoutGrid,
  Activity,
  Users,
  MapPin,
  Target,
  BarChart3,
} from 'lucide-react';

export type IntelligenceSectionId =
  | 'overview'
  | 'visitors'
  | 'customers'
  | 'locations'
  | 'buying-intent'
  | 'reports';

export interface IntelligenceNavSection {
  id: IntelligenceSectionId;
  label: string;
  href: string;
  description: string;
}

export const INTELLIGENCE_NAV_SECTIONS: IntelligenceNavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    href: '/admin/intelligence',
    description: 'Executive summary across visitors, customers, location corridors, and buying intent.',
  },
  {
    id: 'visitors',
    label: 'Visitors 360',
    href: '/admin/intelligence/customers?tab=VISITORS',
    description: 'First-party anonymous and linked visitor sessions and journeys.',
  },
  {
    id: 'customers',
    label: 'Customers 360',
    href: '/admin/intelligence/customers?tab=CUSTOMERS',
    description: 'OTP-verified customer directory and individual 6-tab Customer 360 profiles.',
  },
  {
    id: 'locations',
    label: 'Location Intelligence',
    href: '/admin/intelligence/locations',
    description: 'IP origin, explicit GPS proximity, session movement, and Kolkata corridor demand.',
  },
  {
    id: 'buying-intent',
    label: 'Buying Intent',
    href: '/admin/intelligence/buying-intent',
    description: 'Structured buying interests, priority signals, and Next Best Action follow-ups.',
  },
  {
    id: 'reports',
    label: 'Reports & Insights',
    href: '/admin/intelligence/reports',
    description: 'Conversion funnel, geographic origin, consent rates, and retention insights.',
  },
];

const UNIFIED_INTELLIGENCE_PREFIXES = [
  '/admin/intelligence/customers',
  '/admin/intelligence/customer-detail',
  '/admin/intelligence/locations',
  '/admin/intelligence/buying-intent',
  '/admin/intelligence/reports',
];

/**
 * Matches only Unified Intelligence Workspace routes so Project Intelligence
 * routes (/admin/intelligence/configurations, /rera, /media, /amenities, /faqs)
 * never trigger a false active state on the Intelligence sidebar item.
 */
export function isUnifiedIntelligencePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (pathname === '/admin/intelligence' || pathname === '/admin/intelligence/') {
    return true;
  }
  return UNIFIED_INTELLIGENCE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

const SECTION_ICONS: Record<IntelligenceSectionId, React.ReactNode> = {
  overview: <LayoutGrid className="w-4 h-4 shrink-0" />,
  visitors: <Activity className="w-4 h-4 shrink-0" />,
  customers: <Users className="w-4 h-4 shrink-0" />,
  locations: <MapPin className="w-4 h-4 shrink-0" />,
  'buying-intent': <Target className="w-4 h-4 shrink-0" />,
  reports: <BarChart3 className="w-4 h-4 shrink-0" />,
};

interface IntelligenceWorkspaceNavProps {
  activeSection: IntelligenceSectionId;
  counts?: Partial<Record<IntelligenceSectionId, number>>;
  isFetching?: boolean;
}

export function IntelligenceWorkspaceNav({
  activeSection,
  counts,
  isFetching = false,
}: IntelligenceWorkspaceNavProps) {
  return (
    <div className="relative bg-white border-b border-neutral-200 px-4 sm:px-6">
      <nav
        aria-label="Intelligence workspace sections"
        data-testid="intelligence-workspace-nav"
        className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
      >
        {INTELLIGENCE_NAV_SECTIONS.map((section) => {
          const isActive = section.id === activeSection;
          const badgeCount = counts?.[section.id];

          return (
            <Link
              key={section.id}
              href={section.href}
              prefetch={true}
              aria-current={isActive ? 'page' : undefined}
              data-testid={`intelligence-nav-${section.id}`}
              className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-display font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                isActive
                  ? 'border-[#E85D3F] text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 hover:border-neutral-300'
              }`}
            >
              <span className={isActive ? 'text-[#E85D3F]' : 'text-neutral-400'}>
                {SECTION_ICONS[section.id]}
              </span>
              <span>{section.label}</span>
              {typeof badgeCount === 'number' && (
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                    isActive
                      ? 'bg-neutral-900 text-white'
                      : 'bg-neutral-100 text-neutral-600'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      {isFetching && (
        <div
          role="progressbar"
          aria-label="Refreshing intelligence data"
          className="absolute bottom-0 left-0 right-0 h-0.5 bg-neutral-100 overflow-hidden"
        >
          <div className="h-full w-1/3 bg-[#E85D3F] animate-pulse" />
        </div>
      )}
    </div>
  );
}
