'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  Edit3,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Star,
  Trash2,
} from 'lucide-react';
import type { PortfolioRecommendationTier } from '@/src/domain/portfolios/entities/portfolioEntities';
import type { PortfolioItemDto } from '@/src/domain/portfolios/dto/portfolioDto';
import {
  PORTFOLIO_ITEM_TYPE_LABELS,
  formatInrCurrency,
  formatPropertyTypeLabel,
} from './portfolioFormatters';

interface PortfolioCuratedItemCardProps {
  item: PortfolioItemDto;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  isReadOnly: boolean;
  isSaving: boolean;
  isDragTarget: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onChangeConfiguration: (item: PortfolioItemDto, configurationId: string | null) => Promise<void>;
  onChangeTier: (item: PortfolioItemDto, tier: PortfolioRecommendationTier | null) => Promise<void>;
  onSavePriceOverride: (
    item: PortfolioItemDto,
    payload: { priceOverrideAmount: number; priceOverrideLabel: string | null; priceOverrideNote: string | null }
  ) => Promise<void>;
  onClearPriceOverride: (item: PortfolioItemDto) => Promise<void>;
  onToggleBrochure: (item: PortfolioItemDto, includeBrochureLink: boolean) => Promise<void>;
  onSaveNotes: (item: PortfolioItemDto, notes: string | null) => Promise<void>;
  onOpenPhotoCuration: (item: PortfolioItemDto) => void;
  onRequestRemove: (item: PortfolioItemDto) => void;
  onNotesDirtyChange?: (itemId: string, isDirty: boolean) => void;
}

export function PortfolioCuratedItemCard({
  item,
  index,
  isFirst,
  isLast,
  isReadOnly,
  isSaving,
  isDragTarget,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onChangeConfiguration,
  onChangeTier,
  onSavePriceOverride,
  onClearPriceOverride,
  onToggleBrochure,
  onSaveNotes,
  onOpenPhotoCuration,
  onRequestRemove,
  onNotesDirtyChange,
}: PortfolioCuratedItemCardProps) {
  const preview = item.preview || null;
  const isProject = item.itemType === 'PROJECT';
  const isRental = item.itemType === 'RENTAL_LISTING';
  const isPor = Boolean(preview?.sourcePriceOnRequest);
  const canEditPriceOverride = isPor || (item.priceOverrideAmount !== null && !preview);

  const [notesDraft, setNotesDraft] = useState(item.advisorNotes || '');
  const [priceEditorOpen, setPriceEditorOpen] = useState(false);
  const [priceAmountInput, setPriceAmountInput] = useState(
    item.priceOverrideAmount !== null ? String(item.priceOverrideAmount) : ''
  );
  const [priceLabelInput, setPriceLabelInput] = useState(item.priceOverrideLabel || '');
  const [priceNoteInput, setPriceNoteInput] = useState(item.priceOverrideNote || '');
  const [priceFormError, setPriceFormError] = useState<string | null>(null);

  useEffect(() => {
    setNotesDraft(item.advisorNotes || '');
  }, [item.id, item.advisorNotes]);

  useEffect(() => {
    setPriceAmountInput(item.priceOverrideAmount !== null ? String(item.priceOverrideAmount) : '');
    setPriceLabelInput(item.priceOverrideLabel || '');
    setPriceNoteInput(item.priceOverrideNote || '');
    setPriceFormError(null);
  }, [item.id, item.priceOverrideAmount, item.priceOverrideLabel, item.priceOverrideNote]);

  const notesDirty = (notesDraft.trim() || null) !== (item.advisorNotes?.trim() || null);

  useEffect(() => {
    if (!onNotesDirtyChange) return;
    onNotesDirtyChange(item.id, notesDirty);
    return () => {
      onNotesDirtyChange(item.id, false);
    };
  }, [onNotesDirtyChange, item.id, notesDirty]);
  const activeTier: PortfolioRecommendationTier | null =
    item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null);

  const availablePhotos = preview?.availableMedia || preview?.media || [];
  const curatedPhotos = preview?.media || [];
  const curatedCount =
    item.curatedMediaIds && item.curatedMediaIds.length > 0
      ? curatedPhotos.length
      : Math.min(availablePhotos.length, curatedPhotos.length);

  const handlePriceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPriceFormError(null);
    const amountNum = Number(priceAmountInput);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setPriceFormError('Enter a positive indicative amount in INR.');
      return;
    }
    await onSavePriceOverride(item, {
      priceOverrideAmount: amountNum,
      priceOverrideLabel: priceLabelInput.trim() || null,
      priceOverrideNote: priceNoteInput.trim() || null,
    });
    setPriceEditorOpen(false);
  };

  return (
    <div
      draggable={!isReadOnly && !isSaving}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      data-testid={`portfolio-curated-item-${item.id}`}
      className={`rounded-xl border bg-white transition-all overflow-hidden ${
        isDragTarget
          ? 'border-[#E85D3F] ring-2 ring-[#E85D3F]/25'
          : activeTier === 'BEST_MATCH'
          ? 'border-[#E85D3F]/45 shadow-xs'
          : 'border-neutral-200'
      }`}
    >
      {/* Top Bar: Reorder + Identity + Remove */}
      <div className="px-4 py-3 bg-[#FAFAF8] border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!isReadOnly && (
            <span
              className="cursor-grab active:cursor-grabbing text-neutral-400 hover:text-neutral-700"
              title="Drag to reorder"
              aria-hidden="true"
            >
              <GripVertical className="w-4 h-4" />
            </span>
          )}
          <span className="px-2 py-0.5 rounded bg-neutral-900 text-white text-[11px] font-mono font-bold tabular-nums">
            #{index + 1}
          </span>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-display font-bold uppercase tracking-wide border ${
              item.itemType === 'PROJECT'
                ? 'bg-neutral-100 text-neutral-800 border-neutral-300'
                : item.itemType === 'RESALE_LISTING'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-sky-50 text-sky-800 border-sky-200'
            }`}
          >
            {PORTFOLIO_ITEM_TYPE_LABELS[item.itemType]}
          </span>
          {activeTier === 'BEST_MATCH' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E85D3F]/10 border border-[#E85D3F]/25 text-[11px] font-display font-bold text-[#C94429]">
              <Star className="w-3 h-3 fill-[#E85D3F] text-[#E85D3F]" />
              Best Match
            </span>
          )}
          {activeTier === 'ALTERNATIVE' && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[11px] font-display font-semibold text-sky-800">
              Alternative
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E85D3F] mr-1" />}
          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={onMoveUp}
                disabled={isFirst || isSaving}
                aria-label={`Move ${preview?.title || 'property'} up`}
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-35"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={isLast || isSaving}
                aria-label={`Move ${preview?.title || 'property'} down`}
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-35"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRequestRemove(item)}
                disabled={isSaving}
                aria-label={`Remove ${preview?.title || 'property'}`}
                className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-xs font-display font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            </>
          )}
        </div>
      </div>

      {/* Warning banner if source became ineligible */}
      {item.eligibilityWarning && (
        <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex items-start gap-2 text-xs font-body text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>{item.eligibilityWarning}</span>
        </div>
      )}

      <div className="p-4 space-y-4">
        {/* Main Header Info + Price */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-20 h-16 rounded-lg overflow-hidden border border-neutral-200 bg-neutral-100 shrink-0 flex items-center justify-center">
              {curatedPhotos[0]?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={curatedPhotos[0].url}
                  alt={preview?.title || 'Property'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Building2 className="w-5 h-5 text-neutral-400" />
              )}
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-display font-bold text-neutral-900 leading-snug">
                {preview?.title || `${PORTFOLIO_ITEM_TYPE_LABELS[item.itemType]} (${item.id.slice(0, 8)})`}
              </h4>
              <p className="text-xs font-body text-neutral-600 mt-0.5">
                {[
                  preview?.localityName,
                  preview?.cityName,
                  preview?.propertyType ? formatPropertyTypeLabel(preview.propertyType) : null,
                  preview?.configurationSummary,
                  preview?.areaSummary,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Source summary unavailable'}
              </p>
              {preview?.canonicalPublicUrl && (
                <div className="text-[11px] font-mono text-neutral-400 mt-0.5">
                  {preview.canonicalPublicUrl}
                </div>
              )}
            </div>
          </div>

          <div className="sm:text-right shrink-0 space-y-1">
            <div className="text-base font-display font-bold text-neutral-900 tabular-nums">
              {preview?.displayedPriceLabel || item.priceOverrideLabel || 'Price on Request'}
            </div>
            {preview?.isPriceOverride && (
              <div className="text-[11px] font-display font-semibold text-[#C94429]">
                Advisor Indicative Override
              </div>
            )}
            {isRental && (preview?.securityDepositAmount || preview?.maintenanceAmount) && (
              <div className="text-[11px] font-body text-neutral-600 tabular-nums">
                {preview.securityDepositAmount
                  ? `Deposit: ${formatInrCurrency(preview.securityDepositAmount)}`
                  : ''}
                {preview.securityDepositAmount && preview.maintenanceAmount ? ' · ' : ''}
                {preview.maintenanceAmount
                  ? `Maint: ${formatInrCurrency(preview.maintenanceAmount)}/mo`
                  : ''}
              </div>
            )}
          </div>
        </div>

        {/* Tier Segmented Control + Project Configuration */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-neutral-100">
          <div className="space-y-1">
            <label className="block text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              Recommendation Tier
            </label>
            <div className="inline-flex rounded-lg border border-neutral-300 bg-[#FAFAF8] p-0.5">
              {(
                [
                  { value: 'BEST_MATCH', label: 'Best Match' },
                  { value: 'ALTERNATIVE', label: 'Alternative' },
                  { value: null, label: 'Standard' },
                ] as Array<{ value: PortfolioRecommendationTier | null; label: string }>
              ).map((opt) => {
                const active = activeTier === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    disabled={isReadOnly || isSaving}
                    onClick={() => void onChangeTier(item, opt.value)}
                    className={`min-h-[30px] px-2.5 py-1 text-xs font-display font-semibold rounded-md transition-colors ${
                      active
                        ? opt.value === 'BEST_MATCH'
                          ? 'bg-[#E85D3F] text-white'
                          : opt.value === 'ALTERNATIVE'
                          ? 'bg-sky-700 text-white'
                          : 'bg-neutral-800 text-white'
                        : 'text-neutral-700 hover:bg-white disabled:opacity-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {isProject && preview && preview.availableConfigurations.length > 0 && (
            <div className="space-y-1">
              <label
                htmlFor={`cfg-${item.id}`}
                className="block text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500"
              >
                Selected Configuration
              </label>
              <select
                id={`cfg-${item.id}`}
                value={item.projectConfigurationId || ''}
                disabled={isReadOnly || isSaving}
                onChange={(e) =>
                  void onChangeConfiguration(item, e.target.value ? e.target.value : null)
                }
                className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800 disabled:opacity-60"
              >
                <option value="">Project Overview (All configs)</option>
                {preview.availableConfigurations.map((cfg) => (
                  <option key={cfg.id} value={cfg.id}>
                    {cfg.name}
                    {cfg.price && !cfg.priceOnRequest
                      ? ` · ${formatInrCurrency(cfg.price)}`
                      : ' · Price on Request'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* PoR Indicative Price Override (ONLY for sourcePriceOnRequest === true) */}
        {canEditPriceOverride && !isReadOnly && (
          <div className="p-3 rounded-xl bg-[#FAFAF8] border border-neutral-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-body text-neutral-700">
                <span className="font-display font-semibold text-neutral-900">
                  Price on Request Override
                </span>
                <span className="text-neutral-500 ml-1.5">
                  {item.priceOverrideAmount !== null
                    ? `Active: ${formatInrCurrency(item.priceOverrideAmount)}`
                    : 'Set an advisor indicative price for this portfolio only (source inventory stays Price on Request).'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {item.priceOverrideAmount !== null && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void onClearPriceOverride(item)}
                    className="min-h-[30px] px-2.5 py-1 text-xs font-display font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 disabled:opacity-50"
                  >
                    Clear Override
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setPriceEditorOpen((prev) => !prev)}
                  className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
                >
                  <Edit3 className="w-3 h-3" />
                  {item.priceOverrideAmount !== null ? 'Edit Price' : 'Set Indicative Price'}
                </button>
              </div>
            </div>

            {priceEditorOpen && (
              <form onSubmit={(e) => void handlePriceSubmit(e)} className="space-y-2.5 pt-2 border-t border-neutral-200">
                {priceFormError && (
                  <p className="text-xs font-body text-rose-700">{priceFormError}</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-display font-semibold text-neutral-700 mb-1">
                      Indicative Amount (INR) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={priceAmountInput}
                      onChange={(e) => setPriceAmountInput(e.target.value)}
                      placeholder="e.g. 14500000"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-display font-semibold text-neutral-700 mb-1">
                      Display Label (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={priceLabelInput}
                      onChange={(e) => setPriceLabelInput(e.target.value)}
                      placeholder="e.g. ₹1.45 Cr (Indicative)"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-display font-semibold text-neutral-700 mb-1">
                      Advisor Pricing Note (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      value={priceNoteInput}
                      onChange={(e) => setPriceNoteInput(e.target.value)}
                      placeholder="Floor rise & payment plan basis..."
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPriceEditorOpen(false)}
                    className="min-h-[32px] px-3 py-1 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="min-h-[32px] px-3 py-1 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D44E32] disabled:opacity-50"
                  >
                    Save Indicative Price
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Photographs + Brochure Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
          <div className="flex flex-wrap items-center gap-2.5">
            {curatedPhotos.slice(0, 4).map((photo) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={photo.url}
                alt={photo.altText || 'Curated'}
                className="w-10 h-8 rounded object-cover border border-neutral-200 bg-neutral-100"
              />
            ))}
            <button
              type="button"
              disabled={isReadOnly || !preview}
              onClick={() => onOpenPhotoCuration(item)}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#E85D3F]" />
              Select Photos ({curatedCount} of {availablePhotos.length})
            </button>
          </div>

          {/* Project-only Brochure Toggle (never shown for Resale or Rental) */}
          {isProject && (
            <div className="flex items-center gap-2">
              <label
                className={`inline-flex items-center gap-2 text-xs font-body select-none ${
                  !preview?.brochureAvailable || isReadOnly
                    ? 'text-neutral-400 cursor-not-allowed'
                    : 'text-neutral-800 cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.includeBrochureLink}
                  disabled={isReadOnly || isSaving || !preview?.brochureAvailable}
                  onChange={(e) => void onToggleBrochure(item, e.target.checked)}
                  className="rounded border-neutral-300 text-[#E85D3F] focus:ring-[#E85D3F]"
                />
                <FileText className="w-3.5 h-3.5" />
                <span className="font-display font-semibold">Include Brochure Link</span>
              </label>
              {!preview?.brochureAvailable && (
                <span className="text-[11px] font-body text-neutral-400">
                  (No active brochure on project)
                </span>
              )}
            </div>
          )}
        </div>

        {/* Advisor Notes (max 2000 chars) */}
        <div className="space-y-1.5 pt-2 border-t border-neutral-100">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`notes-${item.id}`}
              className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500"
            >
              Advisor Notes for Client
            </label>
            <span className="text-[11px] font-mono tabular-nums text-neutral-400">
              {notesDraft.length} / 2000
            </span>
          </div>
          <textarea
            id={`notes-${item.id}`}
            rows={2}
            maxLength={2000}
            value={notesDraft}
            readOnly={isReadOnly}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Add context on layout, floor rise, negotiation room, or fit with client brief..."
            className="w-full px-3 py-2 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/30 focus:border-[#E85D3F] read-only:bg-neutral-50"
          />
          {!isReadOnly && notesDirty && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setNotesDraft(item.advisorNotes || '')}
                className="min-h-[30px] px-2.5 py-1 text-xs font-display font-semibold text-neutral-600 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void onSaveNotes(item, notesDraft.trim() || null)}
                className="min-h-[30px] px-3 py-1 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 disabled:opacity-50"
              >
                Save Note
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
