'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { X, Search, UserCheck, MessageSquare, Lock, CheckCircle2 } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';
import { AdminBadge } from '../AdminBadge';
import { formatBudgetRange, formatPortfolioDate } from './portfolioFormatters';
import type { PortfolioTransactionIntent } from '@/src/domain/portfolios/entities/portfolioEntities';
import { ALLOWED_CLIENT_PROPERTY_TYPES } from '@/src/domain/portfolios/validation/portfolioValidation';

export interface CrmPrefillPayload {
  customerId: string | null;
  sourceEnquiryId: string | null;
  sourceLabel: string;
  fullName?: string;
  phone?: string;
  whatsappNumber?: string;
  email?: string;
  city?: string;
  transactionIntent?: PortfolioTransactionIntent;
  budgetMin?: number | null;
  budgetMax?: number | null;
  preferredBedrooms?: number[];
  preferredLocations?: string[];
  preferredPropertyTypes?: string[];
  requirementSummary?: string;
}

interface EnquiryRecord {
  id: string;
  referenceNumber?: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string | null;
  propertyName?: string | null;
  propertyType?: string | null;
  configuration?: string | null;
  priceDisplay?: string | null;
  locationName?: string | null;
  contextType?: string;
  customerId?: string | null;
  message?: string | null;
  status: string;
  createdAt: string;
}

interface CustomerRecord {
  id: string;
  name: string;
  phone: string | null;
  email: string;
  preferredMode: string;
  preferredLocations: string[];
  preferredBhk: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  enquiryCount: number;
  siteVisitCount: number;
  lastActiveAt: string;
  topInterest?: { title: string } | null;
}

interface CrmLeadImportPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (payload: CrmPrefillPayload) => void;
}

function parseBedroomsFromStrings(values: Array<string | null | undefined>): number[] {
  const nums = new Set<number>();
  for (const val of values) {
    if (!val) continue;
    const matches = val.match(/\d+/g);
    if (matches) {
      for (const m of matches) {
        const n = Number.parseInt(m, 10);
        if (n >= 1 && n <= 10) nums.add(n);
      }
    }
  }
  return Array.from(nums).sort((a, b) => a - b);
}

function mapPropertyType(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const upper = raw.trim().toUpperCase().replace(/\s+/g, '_');
  return (ALLOWED_CLIENT_PROPERTY_TYPES as readonly string[]).includes(upper) ? [upper] : [];
}

function mapTransactionIntent(raw: string | null | undefined): PortfolioTransactionIntent {
  if (!raw) return 'BUY';
  const upper = raw.trim().toUpperCase();
  if (upper === 'RENT' || upper === 'RENTAL') return 'RENT';
  if (upper === 'INVEST') return 'INVEST';
  if (upper === 'BOTH') return 'BOTH';
  return 'BUY';
}

export function CrmLeadImportPicker({ isOpen, onClose, onSelect }: CrmLeadImportPickerProps) {
  const { hasCapability } = useAdminAuth();
  const canReadEnquiries = hasCapability('VIEW_ENQUIRIES') || hasCapability('enquiry.read');
  const canReadCustomers = hasCapability('customer_intelligence.read');

  const [activeTab, setActiveTab] = useState<'enquiries' | 'customers'>(
    canReadEnquiries ? 'enquiries' : 'customers'
  );
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [canViewPii, setCanViewPii] = useState(true);

  const loadRecords = useCallback(async () => {
    if (!isOpen) return;
    if (activeTab === 'enquiries' && !canReadEnquiries) return;
    if (activeTab === 'customers' && !canReadCustomers) return;

    setLoading(true);
    setError(null);
    try {
      const q = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : '';
      if (activeTab === 'enquiries') {
        const res = await fetch(`/api/admin/enquiries?limit=15${q}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to load enquiries');
        }
        setEnquiries(Array.isArray(json?.data) ? json.data : []);
      } else {
        const res = await fetch(`/api/admin/customer-intelligence/customers?limit=15${q}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to load Customer 360 records');
        }
        setCustomers(Array.isArray(json?.items) ? json.items : []);
        setCanViewPii(json?.canViewPii !== false);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load CRM leads');
    } finally {
      setLoading(false);
    }
  }, [isOpen, activeTab, search, canReadEnquiries, canReadCustomers]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      void loadRecords();
    }, 200);
    return () => clearTimeout(timer);
  }, [isOpen, loadRecords]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePickEnquiry = (enq: EnquiryRecord) => {
    const summaryParts = [
      enq.propertyName ? `Enquired on ${enq.propertyName}` : null,
      enq.configuration || null,
      enq.priceDisplay || null,
      enq.message || null,
    ].filter(Boolean);

    onSelect({
      customerId: enq.customerId || null,
      sourceEnquiryId: enq.id,
      sourceLabel: `Enquiry ${enq.referenceNumber || enq.id.slice(0, 8)}`,
      fullName: enq.buyerName || '',
      phone: enq.buyerPhone || '',
      whatsappNumber: enq.buyerPhone || '',
      email: enq.buyerEmail || '',
      transactionIntent: mapTransactionIntent(enq.contextType),
      preferredBedrooms: parseBedroomsFromStrings([enq.configuration]),
      preferredLocations: enq.locationName ? [enq.locationName] : [],
      preferredPropertyTypes: mapPropertyType(enq.propertyType),
      requirementSummary: summaryParts.join(' · ').slice(0, 900),
    });
    onClose();
  };

  const handlePickCustomer = (cust: CustomerRecord) => {
    const cleanPhone =
      canViewPii && cust.phone && !cust.phone.includes('*') ? cust.phone : undefined;
    const cleanEmail =
      canViewPii && cust.email && !cust.email.includes('*') ? cust.email : undefined;
    const cleanName =
      canViewPii && cust.name && !cust.name.includes('*') ? cust.name : undefined;

    const summary =
      cust.topInterest?.title ||
      (cust.preferredLocations?.length
        ? `Exploring ${cust.preferredLocations.slice(0, 3).join(', ')}`
        : '');

    onSelect({
      customerId: cust.id,
      sourceEnquiryId: null,
      sourceLabel: `Customer 360 (${cleanName || cust.id.slice(0, 8)})`,
      fullName: cleanName,
      phone: cleanPhone,
      whatsappNumber: cleanPhone,
      email: cleanEmail,
      transactionIntent: mapTransactionIntent(cust.preferredMode),
      budgetMin: cust.budgetMin,
      budgetMax: cust.budgetMax,
      preferredBedrooms: parseBedroomsFromStrings(cust.preferredBhk || []),
      preferredLocations: cust.preferredLocations || [],
      requirementSummary: summary,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Link or Prefill from CRM"
    >
      <div
        className="bg-white border border-neutral-200 rounded-xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold text-neutral-900">
              Link or Prefill from CRM
            </h3>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Select an existing Enquiry or Customer 360 profile to prefill client fields without modifying CRM records.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close CRM lead picker"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 bg-neutral-50/50">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('enquiries')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold rounded-md transition-colors ${
                activeTab === 'enquiries'
                  ? 'bg-white text-neutral-900 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Enquiries
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('customers')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold rounded-md transition-colors ${
                activeTab === 'customers'
                  ? 'bg-white text-neutral-900 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              Customer 360
            </button>
          </div>

          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'enquiries'
                  ? 'Search buyer name, phone, property...'
                  : 'Search customer name, location...'
              }
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {activeTab === 'enquiries' && !canReadEnquiries && (
            <div className="p-6 text-center text-xs font-body text-neutral-600 space-y-2">
              <Lock className="w-5 h-5 mx-auto text-amber-600" />
              <p>Your role does not have permission to view CRM enquiries.</p>
            </div>
          )}

          {activeTab === 'customers' && !canReadCustomers && (
            <div className="p-6 text-center text-xs font-body text-neutral-600 space-y-2">
              <Lock className="w-5 h-5 mx-auto text-amber-600" />
              <p>Your role does not have permission to view Customer 360 directory.</p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-16 rounded-lg bg-neutral-100 animate-pulse" />
              ))}
            </div>
          ) : activeTab === 'enquiries' && canReadEnquiries ? (
            enquiries.length === 0 ? (
              <p className="py-8 text-center text-xs font-body text-neutral-500">
                No matching enquiries found in your accessible scope.
              </p>
            ) : (
              enquiries.map((enq) => (
                <div
                  key={enq.id}
                  className="p-3.5 rounded-lg border border-neutral-200 hover:border-neutral-400 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-display font-semibold text-neutral-900 truncate">
                        {enq.buyerName}
                      </span>
                      <AdminBadge variant={enq.status} size="sm" />
                      {enq.referenceNumber && (
                        <span className="text-[11px] font-mono text-neutral-500">
                          {enq.referenceNumber}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-body text-neutral-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{enq.buyerPhone}</span>
                      {enq.buyerEmail && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{enq.buyerEmail}</span>
                        </>
                      )}
                      {enq.propertyName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate text-neutral-800 font-medium">
                            {enq.propertyName}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] font-body text-neutral-500">
                      {[enq.configuration, enq.locationName, enq.priceDisplay, formatPortfolioDate(enq.createdAt)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePickEnquiry(enq)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Prefill from Enquiry
                  </button>
                </div>
              ))
            )
          ) : activeTab === 'customers' && canReadCustomers ? (
            customers.length === 0 ? (
              <p className="py-8 text-center text-xs font-body text-neutral-500">
                No matching Customer 360 records found.
              </p>
            ) : (
              <>
                {!canViewPii && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs font-body text-amber-800">
                    Contact PII is masked for your role. Selecting a customer links the profile ID and prefills preferences without copying masked strings.
                  </div>
                )}
                {customers.map((cust) => (
                  <div
                    key={cust.id}
                    className="p-3.5 rounded-lg border border-neutral-200 hover:border-neutral-400 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-display font-semibold text-neutral-900 truncate">
                          {cust.name}
                        </span>
                        <AdminBadge variant={mapTransactionIntent(cust.preferredMode)} size="sm" />
                      </div>
                      <div className="text-xs font-body text-neutral-600 flex flex-wrap items-center gap-x-2">
                        {cust.phone && <span>{cust.phone}</span>}
                        {cust.email && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{cust.email}</span>
                          </>
                        )}
                      </div>
                      <div className="text-[11px] font-body text-neutral-500 tabular-nums">
                        {formatBudgetRange(cust.budgetMin, cust.budgetMax)}
                        {cust.preferredLocations?.length
                          ? ` · ${cust.preferredLocations.slice(0, 3).join(', ')}`
                          : ''}
                        {` · ${cust.enquiryCount} enq`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePickCustomer(cust)}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Prefill from Customer
                    </button>
                  </div>
                ))}
              </>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
