'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, UserPlus, Sparkles } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';
import { PortfolioClientFormModal } from './PortfolioClientFormModal';
import { PORTFOLIO_CAPABLE_ROLES } from './portfolioFormatters';
import type {
  PortfolioClientDto,
  PortfolioDetailDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

export interface PortfolioFormStaffOption {
  id: string;
  name: string;
  role: string;
  enabled: boolean;
}

interface PortfolioFormProps {
  mode: 'create' | 'edit';
  initialClientId?: string | null;
  initialPortfolio?: PortfolioDetailDto | null;
  onSuccess: (portfolio: PortfolioDetailDto) => void;
  onCancel?: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
  prefetchedClients?: PortfolioClientDto[] | null;
  prefetchedClientsLoading?: boolean;
  prefetchedStaff?: PortfolioFormStaffOption[] | null;
}

export function PortfolioForm({
  mode,
  initialClientId,
  initialPortfolio,
  onSuccess,
  onCancel,
  onDirtyChange,
  prefetchedClients,
  prefetchedClientsLoading,
  prefetchedStaff,
}: PortfolioFormProps) {
  const { hasCapability } = useAdminAuth();
  const canManageAll = hasCapability('portfolio.manageAll');
  const canCreateClient = hasCapability('portfolio.create');

  const isArchived = mode === 'edit' && initialPortfolio?.status === 'ARCHIVED';

  const [clientId, setClientId] = useState(
    mode === 'edit' ? initialPortfolio?.clientId || '' : initialClientId || ''
  );
  const [title, setTitle] = useState(mode === 'edit' ? initialPortfolio?.title || '' : '');
  const [subtitle, setSubtitle] = useState(mode === 'edit' ? initialPortfolio?.subtitle || '' : '');
  const [advisorIntroNote, setAdvisorIntroNote] = useState(
    mode === 'edit' ? initialPortfolio?.advisorIntroNote || '' : ''
  );
  const [showComparisonMatrix, setShowComparisonMatrix] = useState(
    mode === 'edit' ? Boolean(initialPortfolio?.showComparisonMatrix ?? true) : true
  );
  const [defaultShareExpiryDays, setDefaultShareExpiryDays] = useState(
    String(mode === 'edit' ? initialPortfolio?.defaultShareExpiryDays ?? 30 : 30)
  );
  const [defaultBrochureExpiryDays, setDefaultBrochureExpiryDays] = useState(
    String(mode === 'edit' ? initialPortfolio?.defaultBrochureExpiryDays ?? 30 : 30)
  );
  const [assignedStaffId, setAssignedStaffId] = useState(
    mode === 'edit' ? initialPortfolio?.assignedStaffId || '' : ''
  );

  const [showOverrides, setShowOverrides] = useState(
    Boolean(
      initialPortfolio?.advisorNameOverride ||
        initialPortfolio?.advisorRoleOverride ||
        initialPortfolio?.advisorPhoneOverride ||
        initialPortfolio?.advisorWhatsappOverride ||
        initialPortfolio?.advisorEmailOverride
    )
  );
  const [advisorNameOverride, setAdvisorNameOverride] = useState(
    mode === 'edit' ? initialPortfolio?.advisorNameOverride || '' : ''
  );
  const [advisorRoleOverride, setAdvisorRoleOverride] = useState(
    mode === 'edit' ? initialPortfolio?.advisorRoleOverride || '' : ''
  );
  const [advisorPhoneOverride, setAdvisorPhoneOverride] = useState(
    mode === 'edit' ? initialPortfolio?.advisorPhoneOverride || '' : ''
  );
  const [advisorWhatsappOverride, setAdvisorWhatsappOverride] = useState(
    mode === 'edit' ? initialPortfolio?.advisorWhatsappOverride || '' : ''
  );
  const [advisorEmailOverride, setAdvisorEmailOverride] = useState(
    mode === 'edit' ? initialPortfolio?.advisorEmailOverride || '' : ''
  );

  const hasPrefetchedClients = prefetchedClients !== undefined || prefetchedClientsLoading !== undefined;
  const hasPrefetchedStaff = prefetchedStaff !== undefined;

  const [clients, setClients] = useState<PortfolioClientDto[]>(() => {
    const base = Array.isArray(prefetchedClients) ? prefetchedClients : [];
    if (
      mode === 'edit' &&
      initialPortfolio?.client &&
      !base.some((c) => c.id === initialPortfolio.client!.id)
    ) {
      return [initialPortfolio.client, ...base];
    }
    return base;
  });
  const [loadingClients, setLoadingClients] = useState(
    hasPrefetchedClients ? Boolean(prefetchedClientsLoading) : true
  );
  const [staffOptions, setStaffOptions] = useState<PortfolioFormStaffOption[]>(
    Array.isArray(prefetchedStaff) ? prefetchedStaff : []
  );
  const [clientModalOpen, setClientModalOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'create' && initialClientId) {
      setClientId(initialClientId);
    }
  }, [mode, initialClientId]);

  useEffect(() => {
    if (mode === 'edit' && initialPortfolio) {
      setClientId(initialPortfolio.clientId);
      setTitle(initialPortfolio.title);
      setSubtitle(initialPortfolio.subtitle || '');
      setAdvisorIntroNote(initialPortfolio.advisorIntroNote || '');
      setShowComparisonMatrix(Boolean(initialPortfolio.showComparisonMatrix));
      setDefaultShareExpiryDays(String(initialPortfolio.defaultShareExpiryDays));
      setDefaultBrochureExpiryDays(String(initialPortfolio.defaultBrochureExpiryDays));
      setAssignedStaffId(initialPortfolio.assignedStaffId || '');
      setAdvisorNameOverride(initialPortfolio.advisorNameOverride || '');
      setAdvisorRoleOverride(initialPortfolio.advisorRoleOverride || '');
      setAdvisorPhoneOverride(initialPortfolio.advisorPhoneOverride || '');
      setAdvisorWhatsappOverride(initialPortfolio.advisorWhatsappOverride || '');
      setAdvisorEmailOverride(initialPortfolio.advisorEmailOverride || '');
    }
  }, [mode, initialPortfolio]);

  useEffect(() => {
    if (!onDirtyChange) return;
    if (mode !== 'edit' || !initialPortfolio) {
      onDirtyChange(false);
      return;
    }
    const dirty =
      clientId !== initialPortfolio.clientId ||
      title.trim() !== initialPortfolio.title.trim() ||
      (subtitle.trim() || '') !== (initialPortfolio.subtitle?.trim() || '') ||
      (advisorIntroNote.trim() || '') !== (initialPortfolio.advisorIntroNote?.trim() || '') ||
      showComparisonMatrix !== Boolean(initialPortfolio.showComparisonMatrix) ||
      defaultShareExpiryDays.trim() !== String(initialPortfolio.defaultShareExpiryDays) ||
      defaultBrochureExpiryDays.trim() !== String(initialPortfolio.defaultBrochureExpiryDays) ||
      (canManageAll && (assignedStaffId.trim() || '') !== (initialPortfolio.assignedStaffId || '')) ||
      (advisorNameOverride.trim() || '') !== (initialPortfolio.advisorNameOverride?.trim() || '') ||
      (advisorRoleOverride.trim() || '') !== (initialPortfolio.advisorRoleOverride?.trim() || '') ||
      (advisorPhoneOverride.trim() || '') !== (initialPortfolio.advisorPhoneOverride?.trim() || '') ||
      (advisorWhatsappOverride.trim() || '') !==
        (initialPortfolio.advisorWhatsappOverride?.trim() || '') ||
      (advisorEmailOverride.trim() || '') !== (initialPortfolio.advisorEmailOverride?.trim() || '');
    onDirtyChange(dirty);
  }, [
    onDirtyChange,
    mode,
    initialPortfolio,
    canManageAll,
    clientId,
    title,
    subtitle,
    advisorIntroNote,
    showComparisonMatrix,
    defaultShareExpiryDays,
    defaultBrochureExpiryDays,
    assignedStaffId,
    advisorNameOverride,
    advisorRoleOverride,
    advisorPhoneOverride,
    advisorWhatsappOverride,
    advisorEmailOverride,
  ]);

  useEffect(() => {
    if (!hasPrefetchedClients) return;
    setLoadingClients(Boolean(prefetchedClientsLoading));
    if (Array.isArray(prefetchedClients)) {
      let list = prefetchedClients;
      if (
        mode === 'edit' &&
        initialPortfolio?.client &&
        !list.some((c) => c.id === initialPortfolio.client!.id)
      ) {
        list = [initialPortfolio.client, ...list];
      }
      setClients(list);
    }
  }, [hasPrefetchedClients, prefetchedClients, prefetchedClientsLoading, mode, initialPortfolio?.client]);

  useEffect(() => {
    if (hasPrefetchedClients) return;
    let cancelled = false;
    async function fetchClients() {
      setLoadingClients(true);
      try {
        const res = await fetch('/api/admin/portfolios/clients?limit=100', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        let list: PortfolioClientDto[] = Array.isArray(json?.data) ? json.data : [];

        const preselectedId = mode === 'edit' ? initialPortfolio?.clientId : initialClientId;
        if (preselectedId && !list.some((c) => c.id === preselectedId)) {
          if (mode === 'edit' && initialPortfolio?.client && initialPortfolio.client.id === preselectedId) {
            list = [initialPortfolio.client, ...list];
          } else {
            const singleRes = await fetch(
              `/api/admin/portfolios/clients/${encodeURIComponent(preselectedId)}`,
              { credentials: 'same-origin', cache: 'no-store' }
            );
            if (singleRes.ok) {
              const singleJson = await singleRes.json().catch(() => null);
              if (singleJson?.data) {
                list = [singleJson.data as PortfolioClientDto, ...list];
              }
            }
          }
        }
        if (!cancelled) {
          setClients(list);
        }
      } catch {
        if (!cancelled) setClients([]);
      } finally {
        if (!cancelled) setLoadingClients(false);
      }
    }
    void fetchClients();
    return () => {
      cancelled = true;
    };
  }, [hasPrefetchedClients, mode, initialClientId, initialPortfolio?.clientId, initialPortfolio?.client]);

  useEffect(() => {
    if (!hasPrefetchedStaff) return;
    if (Array.isArray(prefetchedStaff)) {
      setStaffOptions(prefetchedStaff);
    }
  }, [hasPrefetchedStaff, prefetchedStaff]);

  useEffect(() => {
    if (hasPrefetchedStaff || !canManageAll) return;
    let cancelled = false;
    fetch('/api/admin/staff', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => res.json().catch(() => null))
      .then((json) => {
        if (cancelled) return;
        const rows: PortfolioFormStaffOption[] = Array.isArray(json?.data) ? json.data : [];
        setStaffOptions(
          rows.filter((s) => s.enabled !== false && PORTFOLIO_CAPABLE_ROLES.has(s.role))
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasPrefetchedStaff, canManageAll]);

  const selectedClient = clients.find((c) => c.id === clientId) || null;

  const suggestTitleForSelectedClient = () => {
    if (!selectedClient) return;
    const intentWord =
      selectedClient.transactionIntent === 'RENT'
        ? 'Rental'
        : selectedClient.transactionIntent === 'INVEST'
        ? 'Investment'
        : 'Residential';
    const cityPart = selectedClient.city ? ` — ${selectedClient.city}` : '';
    setTitle(`${selectedClient.fullName} Curated ${intentWord} Shortlist${cityPart}`.slice(0, 180));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchived) return;
    setError(null);

    if (!clientId) {
      setError('Please select or create a portfolio client.');
      return;
    }
    if (title.trim().length < 3) {
      setError('Portfolio title must be at least 3 characters.');
      return;
    }

    const shareDays = Number.parseInt(defaultShareExpiryDays, 10);
    const brochureDays = Number.parseInt(defaultBrochureExpiryDays, 10);
    if (!Number.isFinite(shareDays) || shareDays < 1 || shareDays > 365) {
      setError('Default share expiry must be between 1 and 365 days.');
      return;
    }
    if (!Number.isFinite(brochureDays) || brochureDays < 1 || brochureDays > 365) {
      setError('Default brochure access expiry must be between 1 and 365 days.');
      return;
    }

    const payload: Record<string, unknown> = {
      clientId,
      title: title.trim(),
      subtitle: subtitle.trim() || null,
      advisorIntroNote: advisorIntroNote.trim() || null,
      showComparisonMatrix,
      defaultShareExpiryDays: shareDays,
      defaultBrochureExpiryDays: brochureDays,
      advisorNameOverride: advisorNameOverride.trim() || null,
      advisorRoleOverride: advisorRoleOverride.trim() || null,
      advisorPhoneOverride: advisorPhoneOverride.trim() || null,
      advisorWhatsappOverride: advisorWhatsappOverride.trim() || null,
      advisorEmailOverride: advisorEmailOverride.trim() || null,
    };

    if (canManageAll) {
      payload.assignedStaffId = assignedStaffId.trim() || null;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === 'edit' && initialPortfolio
          ? `/api/admin/portfolios/${encodeURIComponent(initialPortfolio.id)}`
          : '/api/admin/portfolios';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(
          json?.error || `Failed to ${mode === 'edit' ? 'update' : 'create'} portfolio.`
        );
      }
      onSuccess(json.data as PortfolioDetailDto);
    } catch (err: any) {
      setError(err?.message || 'Unable to save portfolio.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6">
        {isArchived && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-body text-amber-900">
            This portfolio is currently archived. Restore it to Draft or Ready before editing metadata or settings.
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Client Selection + Inline Creation */}
          <div className="md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-display font-semibold text-neutral-700">
                Client <span className="text-rose-600">*</span>
              </label>
              {canCreateClient && !isArchived && (
                <button
                  type="button"
                  onClick={() => setClientModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-[#C94429] hover:underline"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  + New Client
                </button>
              )}
            </div>

            <select
              required
              disabled={isArchived || loadingClients}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
            >
              <option value="">
                {loadingClients ? 'Loading clients...' : 'Select a portfolio client'}
              </option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                  {c.city ? ` · ${c.city}` : ''}
                  {` (${c.transactionIntent})`}
                </option>
              ))}
            </select>

            {selectedClient && (
              <p className="mt-1.5 text-xs font-body text-neutral-500">
                {[
                  selectedClient.phone,
                  selectedClient.email,
                  selectedClient.preferredLocations?.length
                    ? `Preferred: ${selectedClient.preferredLocations.join(', ')}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Client selected'}
              </p>
            )}
          </div>

          <div className="md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-display font-semibold text-neutral-700">
                Portfolio Title <span className="text-rose-600">*</span>
              </label>
              {selectedClient && !isArchived && (
                <button
                  type="button"
                  onClick={suggestTitleForSelectedClient}
                  className="inline-flex items-center gap-1 text-xs font-display font-semibold text-neutral-600 hover:text-neutral-900"
                >
                  <Sparkles className="w-3 h-3 text-[#E85D3F]" />
                  Suggest from client brief
                </button>
              )}
            </div>
            <input
              type="text"
              required
              disabled={isArchived}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Ballygunge & EM Bypass 3BHK Shortlist"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
              Subtitle / Cover Tagline
            </label>
            <input
              type="text"
              disabled={isArchived}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="e.g. Curated ready-to-move and near-possession residences"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
              Advisor Introduction Note
            </label>
            <textarea
              rows={3}
              disabled={isArchived}
              value={advisorIntroNote}
              onChange={(e) => setAdvisorIntroNote(e.target.value)}
              placeholder="Personalised cover letter included in the portfolio presentation..."
              className="w-full px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
            />
          </div>

          {canManageAll && (
            <div>
              <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                Assigned Executive
              </label>
              <select
                disabled={isArchived}
                value={assignedStaffId}
                onChange={(e) => setAssignedStaffId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
              >
                <option value="">Default (Owner / Creator)</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.name} ({staff.role.replace(/_/g, ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={canManageAll ? '' : 'md:col-span-2'}>
            <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
              Comparison Matrix
            </label>
            <label className="min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-lg border border-neutral-300 bg-white cursor-pointer">
              <input
                type="checkbox"
                disabled={isArchived}
                checked={showComparisonMatrix}
                onChange={(e) => setShowComparisonMatrix(e.target.checked)}
                className="h-4 w-4 accent-neutral-900 rounded"
              />
              <span className="text-sm font-body text-neutral-800">
                Include side-by-side comparison matrix in portfolio PDF
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
              Default Share Link Expiry (Days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              disabled={isArchived}
              value={defaultShareExpiryDays}
              onChange={(e) => setDefaultShareExpiryDays(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 tabular-nums disabled:bg-neutral-50"
            />
          </div>

          <div>
            <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
              Default Brochure Access Expiry (Days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              disabled={isArchived}
              value={defaultBrochureExpiryDays}
              onChange={(e) => setDefaultBrochureExpiryDays(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 tabular-nums disabled:bg-neutral-50"
            />
          </div>
        </div>

        {/* Collapsible Advisor Branding Overrides */}
        <div className="border border-neutral-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowOverrides((prev) => !prev)}
            className="w-full min-h-[44px] px-4 py-3 bg-[#FAFAF8] flex items-center justify-between text-left hover:bg-neutral-100/70 transition-colors"
          >
            <div>
              <span className="text-xs font-display font-bold text-neutral-900">
                Advisor Contact &amp; Signature Overrides (Optional)
              </span>
              <p className="text-[11px] font-body text-neutral-500 mt-0.5">
                Leave blank to use the assigned advisor&apos;s default Great Homes profile details.
              </p>
            </div>
            {showOverrides ? (
              <ChevronUp className="w-4 h-4 text-neutral-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-neutral-500 shrink-0" />
            )}
          </button>

          {showOverrides && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white border-t border-neutral-200">
              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Advisor Name Override
                </label>
                <input
                  type="text"
                  disabled={isArchived}
                  value={advisorNameOverride}
                  onChange={(e) => setAdvisorNameOverride(e.target.value)}
                  placeholder="Default advisor name"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Advisor Role / Title Override
                </label>
                <input
                  type="text"
                  disabled={isArchived}
                  value={advisorRoleOverride}
                  onChange={(e) => setAdvisorRoleOverride(e.target.value)}
                  placeholder="e.g. Senior Property Advisor"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Phone Override
                </label>
                <input
                  type="tel"
                  disabled={isArchived}
                  value={advisorPhoneOverride}
                  onChange={(e) => setAdvisorPhoneOverride(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  WhatsApp Override
                </label>
                <input
                  type="tel"
                  disabled={isArchived}
                  value={advisorWhatsappOverride}
                  onChange={(e) => setAdvisorWhatsappOverride(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Email Override
                </label>
                <input
                  type="email"
                  disabled={isArchived}
                  value={advisorEmailOverride}
                  onChange={(e) => setAdvisorEmailOverride(e.target.value)}
                  placeholder="advisor@greathomes.in"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="min-h-[44px] px-4 py-2 text-sm font-display font-medium text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting || isArchived}
            className="min-h-[44px] px-5 py-2 text-sm font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? mode === 'edit'
                ? 'Saving Changes...'
                : 'Creating Draft Portfolio...'
              : mode === 'edit'
              ? 'Save Portfolio Settings'
              : 'Create Draft Portfolio'}
          </button>
        </div>
      </form>

      <PortfolioClientFormModal
        isOpen={clientModalOpen}
        mode="create"
        onClose={() => setClientModalOpen(false)}
        onSuccess={(created) => {
          setClients((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
          setClientId(created.id);
        }}
      />
    </>
  );
}
