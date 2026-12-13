'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, PlusCircle, Eye, Edit3 } from 'lucide-react';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminSearch } from '@/src/components/admin/AdminSearch';
import { AdminFilterBar, type FilterOption } from '@/src/components/admin/AdminFilterBar';
import { AdminTable, type ColumnDef } from '@/src/components/admin/AdminTable';
import { AdminPagination } from '@/src/components/admin/AdminPagination';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { PortfolioAccessGuard } from '@/src/components/admin/portfolios/PortfolioAccessGuard';
import { PortfolioWorkspaceNav } from '@/src/components/admin/portfolios/PortfolioWorkspaceNav';
import { PortfolioClientFormModal } from '@/src/components/admin/portfolios/PortfolioClientFormModal';
import { PortfolioClientDetailDrawer } from '@/src/components/admin/portfolios/PortfolioClientDetailDrawer';
import {
  PORTFOLIO_CAPABLE_ROLES,
  formatBudgetRange,
  formatPortfolioDate,
} from '@/src/components/admin/portfolios/portfolioFormatters';
import type { PortfolioClientDto } from '@/src/domain/portfolios/dto/portfolioDto';

interface StaffOption {
  id: string;
  name: string;
  role: string;
  enabled: boolean;
}

export default function PortfolioClientsPage() {
  const { hasCapability } = useAdminAuth();
  const canCreate = hasCapability('portfolio.create');
  const canUpdate = hasCapability('portfolio.update');
  const canManageAll = hasCapability('portfolio.manageAll');

  const [clients, setClients] = useState<PortfolioClientDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [intent, setIntent] = useState('ALL');
  const [assignedStaffId, setAssignedStaffId] = useState('ALL');
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingClient, setEditingClient] = useState<PortfolioClientDto | null>(null);
  const [selectedClient, setSelectedClient] = useState<PortfolioClientDto | null>(null);

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
      });
      if (search.trim()) params.set('search', search.trim());
      if (intent !== 'ALL') params.set('intent', intent);
      if (canManageAll && assignedStaffId !== 'ALL') {
        params.set('assignedStaffId', assignedStaffId);
      }

      const res = await fetch(`/api/admin/portfolios/clients?${params.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load portfolio clients');
      }
      setClients(Array.isArray(json?.data) ? json.data : []);
      setTotal(typeof json?.total === 'number' ? json.total : 0);
      setTotalPages(typeof json?.totalPages === 'number' ? json.totalPages : 1);
    } catch (err: any) {
      setError(err?.message || 'Unable to load clients.');
    } finally {
      setLoading(false);
    }
  }, [page, search, intent, assignedStaffId, canManageAll]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadClients();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadClients]);

  useEffect(() => {
    if (!canManageAll) return;
    let cancelled = false;
    fetch('/api/admin/staff', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => res.json().catch(() => null))
      .then((json) => {
        if (cancelled) return;
        const rows: StaffOption[] = Array.isArray(json?.data) ? json.data : [];
        setStaffOptions(
          rows.filter((s) => s.enabled !== false && PORTFOLIO_CAPABLE_ROLES.has(s.role))
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canManageAll]);

  const filterOptions: FilterOption[] = [
    {
      key: 'intent',
      label: 'Intent',
      value: intent,
      onChange: (val) => {
        setIntent(val);
        setPage(1);
      },
      options: [
        { label: 'All Intents', value: 'ALL' },
        { label: 'Buy', value: 'BUY' },
        { label: 'Rent', value: 'RENT' },
        { label: 'Invest', value: 'INVEST' },
        { label: 'Buy & Rent', value: 'BOTH' },
      ],
    },
    ...(canManageAll
      ? [
          {
            key: 'assignedStaffId',
            label: 'Executive',
            value: assignedStaffId,
            onChange: (val: string) => {
              setAssignedStaffId(val);
              setPage(1);
            },
            options: [
              { label: 'All Executives', value: 'ALL' },
              ...staffOptions.map((s) => ({
                label: s.name,
                value: s.id,
              })),
            ],
          },
        ]
      : []),
  ];

  const openCreateModal = () => {
    setModalMode('create');
    setEditingClient(null);
    setModalOpen(true);
  };

  const openEditModal = (client: PortfolioClientDto) => {
    setModalMode('edit');
    setEditingClient(client);
    setModalOpen(true);
  };

  const columns: ColumnDef<PortfolioClientDto>[] = [
    {
      header: 'Client',
      cell: (c) => (
        <div className="min-w-0">
          <div className="font-display font-semibold text-neutral-900 truncate max-w-[200px]">
            {c.fullName}
          </div>
          <div className="text-xs text-neutral-500 font-body truncate max-w-[220px]">
            {[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact info'}
          </div>
        </div>
      ),
    },
    {
      header: 'Intent & City',
      cell: (c) => (
        <div className="space-y-1">
          <AdminBadge variant={c.transactionIntent} size="sm" />
          <div className="text-xs text-neutral-500 font-body">{c.city || '—'}</div>
        </div>
      ),
    },
    {
      header: 'Budget & Bedrooms',
      cell: (c) => (
        <div className="tabular-nums">
          <div className="text-xs font-display font-semibold text-neutral-900">
            {formatBudgetRange(c.budgetMin, c.budgetMax)}
          </div>
          <div className="text-xs text-neutral-500 font-body">
            {c.preferredBedrooms && c.preferredBedrooms.length > 0
              ? c.preferredBedrooms.map((b) => `${b} BHK`).join(', ')
              : 'Flexible BHK'}
          </div>
        </div>
      ),
    },
    {
      header: 'Advisor',
      cell: (c) => (
        <div className="text-xs font-body text-neutral-700">
          {c.assignedStaffName || c.createdByStaffName || 'Unassigned'}
        </div>
      ),
    },
    {
      header: 'Portfolios',
      cell: (c) => (
        <span className="font-mono text-xs tabular-nums text-neutral-800">
          {c.portfolioCount ?? 0}
        </span>
      ),
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (c) => (
        <div
          className="inline-flex items-center justify-end gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setSelectedClient(c)}
            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
          >
            <Eye className="w-3.5 h-3.5" />
            View
          </button>
          {canUpdate && (
            <button
              type="button"
              onClick={() => openEditModal(c)}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>
          )}
          {canCreate && (
            <Link
              href={`/admin/portfolios/new?clientId=${encodeURIComponent(c.id)}`}
              className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Portfolio
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <PortfolioAccessGuard>
      <div className="pb-16">
        <AdminPageHeader
          title="Portfolio Clients"
          description="Manage buyer and tenant briefs, preferred micro-markets, and CRM lead links for property portfolios."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Property Portfolios', href: '/admin/portfolios' },
            { label: 'Clients' },
          ]}
          primaryAction={
            canCreate
              ? {
                  label: 'New Client',
                  onClick: openCreateModal,
                  icon: <Plus className="w-4 h-4" />,
                }
              : undefined
          }
          secondaryActions={
            canCreate
              ? [
                  {
                    label: 'Create Portfolio',
                    href: '/admin/portfolios/new',
                    icon: <PlusCircle className="w-4 h-4" />,
                  },
                ]
              : undefined
          }
        />

        <PortfolioWorkspaceNav
          activeSection="clients"
          counts={{ clients: total }}
          isFetching={loading}
        />

        <div className="px-4 sm:px-6 pt-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <AdminSearch
              placeholder="Search client name, phone, email, city, requirements..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
            <AdminFilterBar
              filters={filterOptions}
              onReset={() => {
                setIntent('ALL');
                setAssignedStaffId('ALL');
                setSearch('');
                setPage(1);
              }}
            />
          </div>

          {error && (
            <AdminErrorState
              title="Failed to Load Portfolio Clients"
              error={error}
              onRetry={() => void loadClients()}
            />
          )}

          {/* Desktop Table */}
          <div className="hidden md:block">
            <AdminTable
              columns={columns}
              data={clients}
              keyExtractor={(c) => c.id}
              onRowClick={(c) => setSelectedClient(c)}
              isLoading={loading}
              emptyMessage="No portfolio clients match your current filters."
            />
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden space-y-3">
            {loading ? (
              [1, 2, 3].map((i) => (
                <div key={i} className="h-32 bg-white border border-neutral-200 rounded-xl animate-pulse" />
              ))
            ) : clients.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-xl p-8 text-center text-sm font-body text-neutral-500">
                No portfolio clients match your current filters.
              </div>
            ) : (
              clients.map((c) => (
                <div
                  key={c.id}
                  className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-display font-bold text-neutral-900 truncate">
                        {c.fullName}
                      </h3>
                      <p className="text-xs font-body text-neutral-500 mt-0.5 truncate">
                        {[c.phone, c.city].filter(Boolean).join(' · ') || 'No contact/city'}
                      </p>
                    </div>
                    <AdminBadge variant={c.transactionIntent} size="sm" />
                  </div>

                  <div className="text-xs font-body text-neutral-700 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                    <span className="font-semibold text-neutral-900">
                      {formatBudgetRange(c.budgetMin, c.budgetMax)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{c.portfolioCount ?? 0} portfolios</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatPortfolioDate(c.updatedAt)}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                    <button
                      type="button"
                      onClick={() => setSelectedClient(c)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Details
                    </button>
                    {canUpdate && (
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}
                    {canCreate && (
                      <Link
                        href={`/admin/portfolios/new?clientId=${encodeURIComponent(c.id)}`}
                        className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Portfolio
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <AdminPagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={15}
            onPageChange={setPage}
          />
        </div>
      </div>

      <PortfolioClientFormModal
        isOpen={modalOpen}
        mode={modalMode}
        initialClient={editingClient}
        onClose={() => setModalOpen(false)}
        onSuccess={(saved) => {
          setSelectedClient((prev) => (prev && prev.id === saved.id ? saved : prev));
          void loadClients();
        }}
        onViewExistingClient={(existing) => setSelectedClient(existing)}
      />

      <PortfolioClientDetailDrawer
        client={selectedClient}
        onClose={() => setSelectedClient(null)}
        onEdit={(c) => {
          setSelectedClient(null);
          openEditModal(c);
        }}
      />
    </PortfolioAccessGuard>
  );
}
