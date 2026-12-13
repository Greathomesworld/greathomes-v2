'use client';

import React from 'react';
import Link from 'next/link';
import { Briefcase, Users, PlusCircle, History } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';

export type PortfolioSectionId = 'overview' | 'clients' | 'create' | 'history';

export interface PortfolioNavSection {
  id: PortfolioSectionId;
  label: string;
  href: string;
  requiresCreate?: boolean;
}

const PORTFOLIO_NAV_SECTIONS: PortfolioNavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    href: '/admin/portfolios',
  },
  {
    id: 'clients',
    label: 'Clients',
    href: '/admin/portfolios/clients',
  },
  {
    id: 'create',
    label: 'Create Portfolio',
    href: '/admin/portfolios/new',
    requiresCreate: true,
  },
  {
    id: 'history',
    label: 'History',
    href: '/admin/portfolios/history',
  },
];

const SECTION_ICONS: Record<PortfolioSectionId, React.ReactNode> = {
  overview: <Briefcase className="w-4 h-4 shrink-0" />,
  clients: <Users className="w-4 h-4 shrink-0" />,
  create: <PlusCircle className="w-4 h-4 shrink-0" />,
  history: <History className="w-4 h-4 shrink-0" />,
};

interface PortfolioWorkspaceNavProps {
  activeSection?: PortfolioSectionId | null;
  counts?: Partial<Record<PortfolioSectionId, number>>;
  isFetching?: boolean;
}

export function PortfolioWorkspaceNav({
  activeSection = null,
  counts,
  isFetching = false,
}: PortfolioWorkspaceNavProps) {
  const { hasCapability } = useAdminAuth();
  const canCreate = hasCapability('portfolio.create');

  const visibleSections = PORTFOLIO_NAV_SECTIONS.filter(
    (sec) => !sec.requiresCreate || canCreate
  );

  return (
    <div className="relative bg-white border-b border-neutral-200 px-4 sm:px-6">
      <nav
        aria-label="Property portfolio workspace sections"
        data-testid="portfolio-workspace-nav"
        className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
      >
        {visibleSections.map((section) => {
          const isActive = section.id === activeSection;
          const badgeCount = counts?.[section.id];

          return (
            <Link
              key={section.id}
              href={section.href}
              prefetch={true}
              aria-current={isActive ? 'page' : undefined}
              data-testid={`portfolio-nav-${section.id}`}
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
          aria-label="Refreshing portfolio workspace"
          className="absolute bottom-0 left-0 right-0 h-0.5 bg-neutral-100 overflow-hidden"
        >
          <div className="h-full w-1/3 bg-[#E85D3F] animate-pulse" />
        </div>
      )}
    </div>
  );
}
