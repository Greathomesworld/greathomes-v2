'use client';

import React, { useEffect, useState } from 'react';
import { X, AlertTriangle, Sparkles, Link2 } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';
import {
  BEDROOM_OPTIONS,
  PORTFOLIO_CAPABLE_ROLES,
  PROPERTY_TYPE_OPTIONS,
  normalizePhoneLast10,
} from './portfolioFormatters';
import { CrmLeadImportPicker, type CrmPrefillPayload } from './CrmLeadImportPicker';
import type { PortfolioClientDto } from '@/src/domain/portfolios/dto/portfolioDto';
import {
  PORTFOLIO_TRANSACTION_INTENTS,
  type PortfolioTransactionIntent,
} from '@/src/domain/portfolios/entities/portfolioEntities';

interface StaffOption {
  id: string;
  name: string;
  role: string;
  enabled: boolean;
}

interface PortfolioClientFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialClient?: PortfolioClientDto | null;
  onClose: () => void;
  onSuccess: (client: PortfolioClientDto) => void;
  onViewExistingClient?: (client: PortfolioClientDto) => void;
}

export function PortfolioClientFormModal({
  isOpen,
  mode,
  initialClient,
  onClose,
  onSuccess,
  onViewExistingClient,
}: PortfolioClientFormModalProps) {
  const { hasCapability } = useAdminAuth();
  const canManageAll = hasCapability('portfolio.manageAll');
  const canImportCrm =
    hasCapability('VIEW_ENQUIRIES') ||
    hasCapability('enquiry.read') ||
    hasCapability('customer_intelligence.read');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [transactionIntent, setTransactionIntent] = useState<PortfolioTransactionIntent>('BUY');
  const [budgetMinStr, setBudgetMinStr] = useState('');
  const [budgetMaxStr, setBudgetMaxStr] = useState('');
  const [preferredBedrooms, setPreferredBedrooms] = useState<number[]>([]);
  const [preferredPropertyTypes, setPreferredPropertyTypes] = useState<string[]>([]);
  const [preferredLocationsStr, setPreferredLocationsStr] = useState('');
  const [requirementSummary, setRequirementSummary] = useState('');
  const [notes, setNotes] = useState('');
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [sourceEnquiryId, setSourceEnquiryId] = useState<string | null>(null);
  const [crmSourceLabel, setCrmSourceLabel] = useState<string | null>(null);

  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [duplicateMatches, setDuplicateMatches] = useState<PortfolioClientDto[]>([]);
  const [crmPickerOpen, setCrmPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setDuplicateMatches([]);
    setCrmSourceLabel(null);
    if (mode === 'edit' && initialClient) {
      setFullName(initialClient.fullName || '');
      setPhone(initialClient.phone || '');
      setWhatsappNumber(initialClient.whatsappNumber || '');
      setEmail(initialClient.email || '');
      setCity(initialClient.city || '');
      setTransactionIntent(initialClient.transactionIntent || 'BUY');
      setBudgetMinStr(
        initialClient.budgetMin !== null && initialClient.budgetMin !== undefined
          ? String(initialClient.budgetMin)
          : ''
      );
      setBudgetMaxStr(
        initialClient.budgetMax !== null && initialClient.budgetMax !== undefined
          ? String(initialClient.budgetMax)
          : ''
      );
      setPreferredBedrooms(initialClient.preferredBedrooms || []);
      setPreferredPropertyTypes(initialClient.preferredPropertyTypes || []);
      setPreferredLocationsStr((initialClient.preferredLocations || []).join(', '));
      setRequirementSummary(initialClient.requirementSummary || '');
      setNotes(initialClient.notes || '');
      setAssignedStaffId(initialClient.assignedStaffId || '');
      setCustomerId(initialClient.customerId || null);
      setSourceEnquiryId(initialClient.sourceEnquiryId || null);
    } else {
      setFullName('');
      setPhone('');
      setWhatsappNumber('');
      setEmail('');
      setCity('');
      setTransactionIntent('BUY');
      setBudgetMinStr('');
      setBudgetMaxStr('');
      setPreferredBedrooms([]);
      setPreferredPropertyTypes([]);
      setPreferredLocationsStr('');
      setRequirementSummary('');
      setNotes('');
      setAssignedStaffId('');
      setCustomerId(null);
      setSourceEnquiryId(null);
    }
  }, [isOpen, mode, initialClient]);

  useEffect(() => {
    if (!isOpen || !canManageAll) return;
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
  }, [isOpen, canManageAll]);

  // Soft non-blocking duplicate detection on customerId, normalized phone, or email
  useEffect(() => {
    if (!isOpen) return;
    const normPhone = normalizePhoneLast10(phone);
    const normEmail = email.trim().toLowerCase();
    const shouldCheck = Boolean(customerId || normPhone || (normEmail && normEmail.includes('@')));
    if (!shouldCheck) {
      setDuplicateMatches([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const requests: Promise<PortfolioClientDto[]>[] = [];
        if (customerId) {
          requests.push(
            fetch(`/api/admin/portfolios/clients?customerId=${encodeURIComponent(customerId)}&limit=5`, {
              credentials: 'same-origin',
              cache: 'no-store',
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (Array.isArray(j?.data) ? j.data : []))
              .catch(() => [])
          );
        }
        if (normPhone) {
          requests.push(
            fetch(`/api/admin/portfolios/clients?search=${encodeURIComponent(normPhone)}&limit=5`, {
              credentials: 'same-origin',
              cache: 'no-store',
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (Array.isArray(j?.data) ? j.data : []))
              .catch(() => [])
          );
        }
        if (normEmail && normEmail.includes('@')) {
          requests.push(
            fetch(`/api/admin/portfolios/clients?search=${encodeURIComponent(normEmail)}&limit=5`, {
              credentials: 'same-origin',
              cache: 'no-store',
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (Array.isArray(j?.data) ? j.data : []))
              .catch(() => [])
          );
        }

        const results = await Promise.all(requests);
        if (cancelled) return;

        const merged = new Map<string, PortfolioClientDto>();
        for (const list of results) {
          for (const item of list) {
            if (mode === 'edit' && initialClient && item.id === initialClient.id) continue;
            const sameCustomer = Boolean(customerId && item.customerId === customerId);
            const itemPhone = normalizePhoneLast10(item.phone);
            const itemWa = normalizePhoneLast10(item.whatsappNumber);
            const samePhone = Boolean(normPhone && (itemPhone === normPhone || itemWa === normPhone));
            const sameEmail = Boolean(normEmail && item.email?.trim().toLowerCase() === normEmail);
            if (sameCustomer || samePhone || sameEmail) {
              merged.set(item.id, item);
            }
          }
        }
        setDuplicateMatches(Array.from(merged.values()));
      } catch {
        if (!cancelled) setDuplicateMatches([]);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, mode, initialClient, customerId, phone, email]);

  useEffect(() => {
    if (!isOpen || crmPickerOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, crmPickerOpen, submitting, onClose]);

  if (!isOpen) return null;

  const toggleBedroom = (bhk: number) => {
    setPreferredBedrooms((prev) =>
      prev.includes(bhk) ? prev.filter((x) => x !== bhk) : [...prev, bhk].sort((a, b) => a - b)
    );
  };

  const togglePropertyType = (pt: string) => {
    setPreferredPropertyTypes((prev) =>
      prev.includes(pt) ? prev.filter((x) => x !== pt) : [...prev, pt]
    );
  };

  const handleApplyCrmPrefill = (payload: CrmPrefillPayload) => {
    if (payload.customerId) setCustomerId(payload.customerId);
    if (payload.sourceEnquiryId) setSourceEnquiryId(payload.sourceEnquiryId);
    setCrmSourceLabel(payload.sourceLabel);

    if (payload.fullName && !fullName.trim()) setFullName(payload.fullName);
    else if (payload.fullName && mode === 'create') setFullName(payload.fullName);

    if (payload.phone) setPhone(payload.phone);
    if (payload.whatsappNumber) setWhatsappNumber(payload.whatsappNumber);
    if (payload.email) setEmail(payload.email);
    if (payload.city) setCity(payload.city);
    if (payload.transactionIntent) setTransactionIntent(payload.transactionIntent);
    if (payload.budgetMin !== null && payload.budgetMin !== undefined) {
      setBudgetMinStr(String(payload.budgetMin));
    }
    if (payload.budgetMax !== null && payload.budgetMax !== undefined) {
      setBudgetMaxStr(String(payload.budgetMax));
    }
    if (payload.preferredBedrooms && payload.preferredBedrooms.length > 0) {
      setPreferredBedrooms(payload.preferredBedrooms);
    }
    if (payload.preferredLocations && payload.preferredLocations.length > 0) {
      setPreferredLocationsStr(payload.preferredLocations.join(', '));
    }
    if (payload.preferredPropertyTypes && payload.preferredPropertyTypes.length > 0) {
      setPreferredPropertyTypes(payload.preferredPropertyTypes);
    }
    if (payload.requirementSummary) {
      setRequirementSummary(payload.requirementSummary);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Client full name must be at least 2 characters.');
      return;
    }

    const budgetMin = budgetMinStr.trim() ? Number(budgetMinStr.trim()) : null;
    const budgetMax = budgetMaxStr.trim() ? Number(budgetMaxStr.trim()) : null;
    if (budgetMin !== null && (!Number.isFinite(budgetMin) || budgetMin < 0)) {
      setError('Minimum budget must be a valid non-negative number.');
      return;
    }
    if (budgetMax !== null && (!Number.isFinite(budgetMax) || budgetMax < 0)) {
      setError('Maximum budget must be a valid non-negative number.');
      return;
    }
    if (budgetMin !== null && budgetMax !== null && budgetMax < budgetMin) {
      setError('Maximum budget must be greater than or equal to minimum budget.');
      return;
    }

    const preferredLocations = preferredLocationsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const payload: Record<string, unknown> = {
      customerId: customerId || null,
      sourceEnquiryId: sourceEnquiryId || null,
      fullName: fullName.trim(),
      phone: phone.trim() || null,
      whatsappNumber: whatsappNumber.trim() || null,
      email: email.trim() || null,
      city: city.trim() || null,
      transactionIntent,
      budgetMin,
      budgetMax,
      preferredBedrooms: preferredBedrooms.length > 0 ? preferredBedrooms : null,
      preferredPropertyTypes: preferredPropertyTypes.length > 0 ? preferredPropertyTypes : null,
      preferredLocations: preferredLocations.length > 0 ? preferredLocations : null,
      requirementSummary: requirementSummary.trim() || null,
      notes: notes.trim() || null,
    };

    if (canManageAll) {
      payload.assignedStaffId = assignedStaffId.trim() || null;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === 'edit' && initialClient
          ? `/api/admin/portfolios/clients/${encodeURIComponent(initialClient.id)}`
          : '/api/admin/portfolios/clients';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(json?.error || `Failed to ${mode === 'edit' ? 'update' : 'create'} client.`);
      }
      onSuccess(json.data as PortfolioClientDto);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save portfolio client.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        onClick={() => {
          if (!submitting) onClose();
        }}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'edit' ? 'Edit Portfolio Client' : 'Create Portfolio Client'}
      >
        <div
          className="bg-white border border-neutral-200 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0">
            <div>
              <h2 className="text-lg font-display font-bold text-neutral-900">
                {mode === 'edit' ? 'Edit Portfolio Client' : 'New Portfolio Client'}
              </h2>
              <p className="text-xs font-body text-neutral-500 mt-0.5">
                Capture client preferences and budget for tailored property portfolios.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close modal"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
            {canImportCrm && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#FAFAF8] border border-neutral-200">
                <div className="text-xs font-body text-neutral-700 space-y-0.5">
                  <div className="font-display font-semibold text-neutral-900 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#E85D3F]" />
                    CRM Lead Linking (Optional)
                  </div>
                  <p className="text-neutral-500">
                    {crmSourceLabel
                      ? `Prefilled from ${crmSourceLabel}.`
                      : customerId || sourceEnquiryId
                      ? `Linked (${customerId ? 'Customer 360' : ''}${customerId && sourceEnquiryId ? ' & ' : ''}${sourceEnquiryId ? 'Enquiry' : ''})`
                      : 'Import contact and buying requirements from an Enquiry or Customer 360 profile.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(customerId || sourceEnquiryId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerId(null);
                        setSourceEnquiryId(null);
                        setCrmSourceLabel(null);
                      }}
                      className="min-h-[36px] px-2.5 py-1 text-xs font-display font-medium text-neutral-600 hover:text-neutral-900"
                    >
                      Unlink
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCrmPickerOpen(true)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold text-neutral-900 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E85D3F]" />
                    Link or Prefill from CRM
                  </button>
                </div>
              </div>
            )}

            {duplicateMatches.length > 0 && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-body text-amber-900 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <p className="font-display font-semibold">
                      Possible existing portfolio client match detected
                    </p>
                    <p className="text-amber-800">
                      You may continue saving, or open the existing record to avoid duplicates:
                    </p>
                    <div className="space-y-1 pt-1">
                      {duplicateMatches.map((match) => (
                        <div
                          key={match.id}
                          className="flex items-center justify-between gap-2 bg-white/80 px-2.5 py-1.5 rounded border border-amber-200"
                        >
                          <span className="truncate font-medium">
                            {match.fullName}
                            {match.phone ? ` · ${match.phone}` : ''}
                            {match.email ? ` · ${match.email}` : ''}
                          </span>
                          {onViewExistingClient && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onViewExistingClient(match);
                              }}
                              className="text-xs font-display font-semibold text-[#C94429] hover:underline shrink-0"
                            >
                              View Existing Client
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Client Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Anirban Sen"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98300 00000"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  WhatsApp Number
                </label>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="Optional if same as phone"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@example.com"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  City
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Kolkata"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Transaction Intent
                </label>
                <select
                  value={transactionIntent}
                  onChange={(e) => setTransactionIntent(e.target.value as PortfolioTransactionIntent)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                >
                  {PORTFOLIO_TRANSACTION_INTENTS.map((intentOpt) => (
                    <option key={intentOpt} value={intentOpt}>
                      {intentOpt === 'BOTH' ? 'Buy & Rent' : intentOpt.charAt(0) + intentOpt.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>

              {canManageAll && (
                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Assigned Executive
                  </label>
                  <select
                    value={assignedStaffId}
                    onChange={(e) => setAssignedStaffId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Default (Creator / Unassigned)</option>
                    {staffOptions.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.name} ({staff.role.replace(/_/g, ' ')})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Minimum Budget (INR ₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={budgetMinStr}
                  onChange={(e) => setBudgetMinStr(e.target.value)}
                  placeholder="e.g. 9000000"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Maximum Budget (INR ₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={budgetMaxStr}
                  onChange={(e) => setBudgetMaxStr(e.target.value)}
                  placeholder="e.g. 15000000"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900 tabular-nums"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-display font-semibold text-neutral-700 mb-2">
                  Preferred Bedrooms (BHK)
                </span>
                <div className="flex flex-wrap gap-2">
                  {BEDROOM_OPTIONS.map((bhk) => {
                    const active = preferredBedrooms.includes(bhk);
                    return (
                      <button
                        key={bhk}
                        type="button"
                        onClick={() => toggleBedroom(bhk)}
                        aria-pressed={active}
                        className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold border transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-500'
                        }`}
                      >
                        {bhk === 6 ? '6+ BHK' : `${bhk} BHK`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-display font-semibold text-neutral-700 mb-2">
                  Preferred Property Types
                </span>
                <div className="flex flex-wrap gap-2">
                  {PROPERTY_TYPE_OPTIONS.map((opt) => {
                    const active = preferredPropertyTypes.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => togglePropertyType(opt.value)}
                        aria-pressed={active}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-display font-semibold border transition-colors ${
                          active
                            ? 'bg-[#E85D3F] text-white border-[#E85D3F]'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Preferred Locations (comma-separated)
                </label>
                <input
                  type="text"
                  value={preferredLocationsStr}
                  onChange={(e) => setPreferredLocationsStr(e.target.value)}
                  placeholder="e.g. New Town, EM Bypass, Ballygunge"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Requirement Summary
                </label>
                <textarea
                  rows={2}
                  value={requirementSummary}
                  onChange={(e) => setRequirementSummary(e.target.value)}
                  placeholder="Key buyer brief, possession horizon, school/office proximity..."
                  className="w-full px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                  Internal Advisor Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Private advisory context (not included in client deliverables)"
                  className="w-full px-3 py-2 text-sm font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-200">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 text-sm font-display font-medium text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-5 py-2 text-sm font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
              >
                {submitting
                  ? 'Saving...'
                  : mode === 'edit'
                  ? 'Save Client Changes'
                  : 'Create Portfolio Client'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <CrmLeadImportPicker
        isOpen={crmPickerOpen}
        onClose={() => setCrmPickerOpen(false)}
        onSelect={handleApplyCrmPrefill}
      />
    </>
  );
}
