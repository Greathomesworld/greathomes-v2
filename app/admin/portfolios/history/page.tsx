'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminSearch } from '@/src/components/admin/AdminSearch';
import { AdminFilterBar, type FilterOption } from '@/src/components/admin/AdminFilterBar';
import { AdminPagination } from '@/src/components/admin/AdminPagination';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { PortfolioAccessGuard } from '@/src/components/admin/portfolios/PortfolioAccessGuard';
import { PortfolioWorkspaceNav } from '@/src/components/admin/portfolios/PortfolioWorkspaceNav';
import { PortfolioHistoryTimeline } from '@/src/components/admin/portfolios/PortfolioHistoryTimeline';
import { PortfolioVersionInspectorModal } from '@/src/components/admin/portfolios/PortfolioVersionInspectorModal';
import type {
  PortfolioHistoryEventDto,
  PortfolioSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

export default function PortfolioHistoryPage() {
  const [events, setEvents] = useState<PortfolioHistoryEventDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [category, setCategory] = useState('ALL');
  const [portfolioId, setPortfolioId] = useState('ALL');
  const [search, setSearch] = useState('');
  const [portfolios, setPortfolios] = useState<PortfolioSummaryDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inspectingVersion, setInspectingVersion] = useState<{
    portfolioId: string;
    versionId: string;
  } | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (category !== 'ALL') params.set('category', category);
      if (portfolioId !== 'ALL') params.set('portfolioId', portfolioId);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/admin/portfolios/history?${params.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load portfolio history');
      }
      setEvents(Array.isArray(json?.data) ? json.data : []);
      setTotal(typeof json?.total === 'number' ? json.total : 0);
      setTotalPages(typeof json?.totalPages === 'number' ? json.totalPages : 1);
    } catch (err: any) {
      setError(err?.message || 'Unable to load portfolio history.');
    } finally {
      setLoading(false);
    }
  }, [page, category, portfolioId, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHistory();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadHistory]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/portfolios?limit=100', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => res.json().catch(() => null))
      .then((json) => {
        if (!cancelled && Array.isArray(json?.data)) {
          setPortfolios(json.data);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const filterOptions: FilterOption[] = [
    {
      key: 'category',
      label: 'Category',
      value: category,
      onChange: (val) => {
        setCategory(val);
        setPage(1);
      },
      options: [
        { label: 'All Activity', value: 'ALL' },
        { label: 'Portfolio', value: 'PORTFOLIO' },
        { label: 'Client', value: 'CLIENT' },
        { label: 'Version', value: 'VERSION' },
        { label: 'Sharing', value: 'SHARING' },
      ],
    },
    {
      key: 'portfolioId',
      label: 'Portfolio',
      value: portfolioId,
      onChange: (val) => {
        setPortfolioId(val);
        setPage(1);
      },
      options: [
        { label: 'All Portfolios', value: 'ALL' },
        ...portfolios.map((p) => ({
          label: `${p.portfolioCode} — ${p.title}`,
          value: p.id,
        })),
      ],
    },
  ];

  return (
    <PortfolioAccessGuard>
      <div className="pb-16">
        <AdminPageHeader
          title="Portfolio History & Version Log"
          description="Chronological audit trail of client briefs, portfolio updates, prepared version snapshots, and sharing activity."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Property Portfolios', href: '/admin/portfolios' },
            { label: 'History' },
          ]}
          secondaryActions={[
            {
              label: 'Back to Overview',
              href: '/admin/portfolios',
            },
          ]}
        />

        <PortfolioWorkspaceNav
          activeSection="history"
          counts={{ history: total }}
          isFetching={loading}
        />

        <div className="px-4 sm:px-6 pt-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <AdminSearch
              placeholder="Search activity, portfolio code, client, or advisor..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
            <AdminFilterBar
              filters={filterOptions}
              onReset={() => {
                setCategory('ALL');
                setPortfolioId('ALL');
                setSearch('');
                setPage(1);
              }}
            />
          </div>

          {error && (
            <AdminErrorState
              title="Failed to Load Portfolio History"
              error={error}
              onRetry={() => void loadHistory()}
            />
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-20 bg-white border border-neutral-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : (
            <PortfolioHistoryTimeline
              events={events}
              emptyMessage="No portfolio history events match your filters."
              onInspectVersion={(pId, vId) =>
                setInspectingVersion({ portfolioId: pId, versionId: vId })
              }
            />
          )}

          <AdminPagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={20}
            onPageChange={setPage}
          />
        </div>
      </div>

      <PortfolioVersionInspectorModal
        portfolioId={inspectingVersion?.portfolioId || null}
        versionId={inspectingVersion?.versionId || null}
        onClose={() => setInspectingVersion(null)}
      />
    </PortfolioAccessGuard>
  );
}
