'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Layers, Lock, AlertCircle, CheckCircle2 } from 'lucide-react';
import { MAX_PORTFOLIO_ITEMS, type PortfolioRecommendationTier } from '@/src/domain/portfolios/entities/portfolioEntities';
import type {
  PortfolioDetailDto,
  PortfolioInventorySearchCandidateDto,
  PortfolioInventorySearchResultDto,
  PortfolioItemDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import { AdminConfirmDialog } from '../AdminConfirmDialog';
import { PortfolioInventorySearchPanel } from './PortfolioInventorySearchPanel';
import { PortfolioCuratedItemCard } from './PortfolioCuratedItemCard';
import { PortfolioComparisonPreview } from './PortfolioComparisonPreview';
import { TRANSACTION_INTENT_LABELS, formatBudgetRange } from './portfolioFormatters';

const PortfolioPhotoCurationModal = dynamic(
  () =>
    import('./PortfolioPhotoCurationModal').then((mod) => mod.PortfolioPhotoCurationModal),
  { ssr: false }
);

interface PortfolioBuilderWorkspaceProps {
  portfolio: PortfolioDetailDto;
  canUpdate: boolean;
  onPortfolioMutated: () => Promise<void> | void;
  onUnsavedNotesChange?: (hasUnsavedNotes: boolean) => void;
  initialSearchResult?: PortfolioInventorySearchResultDto | null;
  initialSearchLoading?: boolean;
  initialSearchError?: string | null;
}

export function PortfolioBuilderWorkspace({
  portfolio,
  canUpdate,
  onPortfolioMutated,
  onUnsavedNotesChange,
  initialSearchResult,
  initialSearchLoading,
  initialSearchError,
}: PortfolioBuilderWorkspaceProps) {
  const [items, setItems] = useState<PortfolioItemDto[]>(portfolio.items);
  const [dirtyNoteItemIds, setDirtyNoteItemIds] = useState<Record<string, boolean>>({});
  const [addingSourceKey, setAddingSourceKey] = useState<string | null>(null);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [searchRefreshSignal, setSearchRefreshSignal] = useState(0);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragTargetItemId, setDragTargetItemId] = useState<string | null>(null);

  const [photoModalItem, setPhotoModalItem] = useState<PortfolioItemDto | null>(null);
  const [removingItem, setRemovingItem] = useState<PortfolioItemDto | null>(null);
  const [removeLoading, setRemoveLoading] = useState(false);

  const [bestMatchConfirm, setBestMatchConfirm] = useState<{
    targetItem: PortfolioItemDto;
    existingBestTitle: string;
  } | null>(null);
  const [bestMatchConfirmLoading, setBestMatchConfirmLoading] = useState(false);

  useEffect(() => {
    setItems(portfolio.items);
  }, [portfolio.items]);

  const handleNotesDirtyChange = React.useCallback((itemId: string, dirty: boolean) => {
    setDirtyNoteItemIds((prev) => {
      const current = Boolean(prev[itemId]);
      if (current === dirty) return prev;
      if (!dirty) {
        const next = { ...prev };
        delete next[itemId];
        return next;
      }
      return { ...prev, [itemId]: true };
    });
  }, []);

  useEffect(() => {
    if (!onUnsavedNotesChange) return;
    onUnsavedNotesChange(Object.keys(dirtyNoteItemIds).length > 0);
  }, [dirtyNoteItemIds, onUnsavedNotesChange]);

  const isArchived = portfolio.status === 'ARCHIVED';
  const isReadOnly = !canUpdate || isArchived;

  const showSuccess = (msg: string) => {
    setError(null);
    setFeedback(msg);
  };

  const handleAddCandidate = async (
    candidate: PortfolioInventorySearchCandidateDto,
    projectConfigurationId: string | null
  ) => {
    if (isReadOnly) return;
    const key = `${candidate.itemType}:${candidate.sourceId}`;
    setAddingSourceKey(key);
    setError(null);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        itemType: candidate.itemType,
      };
      if (candidate.itemType === 'PROJECT') {
        payload.projectId = candidate.sourceId;
        if (projectConfigurationId) {
          payload.projectConfigurationId = projectConfigurationId;
        }
      } else if (candidate.itemType === 'RESALE_LISTING') {
        payload.resaleListingId = candidate.sourceId;
      } else {
        payload.rentalListingId = candidate.sourceId;
      }

      const res = await fetch(
        `/api/admin/portfolios/${encodeURIComponent(portfolio.id)}/items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(json?.error || 'Failed to add property to portfolio.');
      }
      const created = json.data as PortfolioItemDto;
      setItems((prev) => [...prev, created]);
      setSearchRefreshSignal((n) => n + 1);
      showSuccess(`Added "${candidate.title}" to portfolio shortlist.`);
      await onPortfolioMutated();
    } catch (err: any) {
      setError(err?.message || 'Unable to add property.');
    } finally {
      setAddingSourceKey(null);
    }
  };

  const patchItem = async (
    itemId: string,
    payload: Record<string, unknown>,
    successMessage: string
  ) => {
    setSavingItemId(itemId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/portfolios/${encodeURIComponent(portfolio.id)}/items/${encodeURIComponent(itemId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        const err = new Error(json?.error || 'Failed to update portfolio property.') as Error & {
          code?: string;
        };
        err.code = json?.code;
        throw err;
      }
      const updated = json.data as PortfolioItemDto;
      setItems((prev) =>
        prev.map((row) => {
          if (row.id === updated.id) return updated;
          if (
            updated.recommendationTier === 'BEST_MATCH' &&
            (row.recommendationTier === 'BEST_MATCH' || row.advisorRecommended)
          ) {
            return {
              ...row,
              recommendationTier:
                row.recommendationTier === 'ALTERNATIVE' ? 'ALTERNATIVE' : null,
              advisorRecommended: row.recommendationTier === 'ALTERNATIVE',
            };
          }
          return row;
        })
      );
      showSuccess(successMessage);
      await onPortfolioMutated();
    } catch (err: any) {
      setError(err?.message || 'Unable to update portfolio property.');
      throw err;
    } finally {
      setSavingItemId(null);
    }
  };

  const handleChangeTier = async (
    targetItem: PortfolioItemDto,
    nextTier: PortfolioRecommendationTier | null
  ) => {
    if (isReadOnly) return;
    if (nextTier === 'BEST_MATCH') {
      const existingBest = items.find(
        (i) =>
          i.id !== targetItem.id &&
          (i.recommendationTier === 'BEST_MATCH' ||
            (i.recommendationTier === null && i.advisorRecommended))
      );
      if (existingBest) {
        setBestMatchConfirm({
          targetItem,
          existingBestTitle: existingBest.preview?.title || `#${existingBest.sortOrder + 1}`,
        });
        return;
      }
    }

    await patchItem(
      targetItem.id,
      { recommendationTier: nextTier },
      nextTier === 'BEST_MATCH'
        ? 'Marked property as Best Match.'
        : nextTier === 'ALTERNATIVE'
        ? 'Marked property as Alternative.'
        : 'Cleared recommendation tier.'
    ).catch(() => undefined);
  };

  const handleConfirmReplaceBestMatch = async () => {
    if (!bestMatchConfirm) return;
    setBestMatchConfirmLoading(true);
    try {
      await patchItem(
        bestMatchConfirm.targetItem.id,
        {
          recommendationTier: 'BEST_MATCH',
          replaceExistingBestMatch: true,
        },
        `Updated Best Match to "${bestMatchConfirm.targetItem.preview?.title || 'selected property'}".`
      );
      setBestMatchConfirm(null);
    } catch {
      // error already displayed in banner
    } finally {
      setBestMatchConfirmLoading(false);
    }
  };

  const commitReorder = async (nextItems: PortfolioItemDto[], previousItems: PortfolioItemDto[]) => {
    setReordering(true);
    setError(null);
    setFeedback(null);
    const reindexed = nextItems.map((it, idx) => ({ ...it, sortOrder: idx }));
    setItems(reindexed);

    try {
      const res = await fetch(
        `/api/admin/portfolios/${encodeURIComponent(portfolio.id)}/items`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            itemIds: reindexed.map((it) => it.id),
          }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(json?.data)) {
        throw new Error(json?.error || 'Failed to reorder portfolio properties.');
      }
      setItems(json.data as PortfolioItemDto[]);
      showSuccess('Shortlist display order updated.');
      await onPortfolioMutated();
    } catch (err: any) {
      setItems(previousItems);
      setError(err?.message || 'Unable to save new property order.');
    } finally {
      setReordering(false);
    }
  };

  const moveItemByDelta = async (index: number, delta: -1 | 1) => {
    if (isReadOnly || reordering) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const prev = [...items];
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    await commitReorder(next, prev);
  };

  const handleDropOnItem = async (targetItemId: string) => {
    const sourceId = draggingItemId;
    setDraggingItemId(null);
    setDragTargetItemId(null);
    if (!sourceId || sourceId === targetItemId || isReadOnly || reordering) return;

    const fromIdx = items.findIndex((i) => i.id === sourceId);
    const toIdx = items.findIndex((i) => i.id === targetItemId);
    if (fromIdx === -1 || toIdx === -1) return;

    const prev = [...items];
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await commitReorder(next, prev);
  };

  const handleConfirmRemove = async () => {
    if (!removingItem) return;
    setRemoveLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/portfolios/${encodeURIComponent(portfolio.id)}/items/${encodeURIComponent(removingItem.id)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to remove property from portfolio.');
      }
      const removedTitle = removingItem.preview?.title || 'Property';
      setItems((prev) =>
        prev
          .filter((i) => i.id !== removingItem.id)
          .map((i, idx) => ({ ...i, sortOrder: idx }))
      );
      setRemovingItem(null);
      setSearchRefreshSignal((n) => n + 1);
      showSuccess(`Removed "${removedTitle}" from shortlist.`);
      await onPortfolioMutated();
    } catch (err: any) {
      setError(err?.message || 'Unable to remove property.');
    } finally {
      setRemoveLoading(false);
    }
  };

  const client = portfolio.client;

  return (
    <section
      id="portfolio-builder"
      data-testid="portfolio-builder-workspace"
      className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5"
    >
      {/* Header + Capacity Bar + Brief Reference */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#E85D3F]" />
            <h2 className="text-base font-display font-bold text-neutral-900">
              Portfolio Builder &amp; Curated Shortlist
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-xs font-mono font-bold tabular-nums text-neutral-800">
              {items.length} / {MAX_PORTFOLIO_ITEMS} properties
            </span>
          </div>
          {client && (
            <p className="text-xs font-body text-neutral-600">
              Client Brief: <span className="font-semibold text-neutral-800">{client.fullName}</span>
              {' · '}
              {TRANSACTION_INTENT_LABELS[client.transactionIntent]}
              {' · '}
              {formatBudgetRange(client.budgetMin, client.budgetMax)}
              {client.preferredBedrooms?.length
                ? ` · ${client.preferredBedrooms.map((b) => `${b} BHK`).join(', ')}`
                : ''}
              {client.preferredLocations?.length
                ? ` · ${client.preferredLocations.join(', ')}`
                : ''}
            </p>
          )}
        </div>

        {/* Capacity Progress Bar */}
        <div className="w-full lg:w-56 space-y-1 shrink-0">
          <div className="flex justify-between text-[11px] font-mono tabular-nums text-neutral-600">
            <span>Shortlist Capacity</span>
            <span>{Math.round((items.length / MAX_PORTFOLIO_ITEMS) * 100)}%</span>
          </div>
          <div className="h-2 rounded-full bg-neutral-100 overflow-hidden border border-neutral-200">
            <div
              className={`h-full transition-all ${
                items.length >= MAX_PORTFOLIO_ITEMS ? 'bg-amber-500' : 'bg-[#E85D3F]'
              }`}
              style={{ width: `${Math.min(100, (items.length / MAX_PORTFOLIO_ITEMS) * 100)}%` }}
            />
          </div>
        </div>
      </div>

      {isArchived && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs font-body text-amber-900">
          <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            This portfolio is archived and locked for editing. Restore it to Draft or Ready to add, reorder, or curate properties.
          </span>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs font-body text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs font-body text-rose-700">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Inventory Search Panel */}
        <div className="xl:col-span-5">
          <PortfolioInventorySearchPanel
            portfolioId={portfolio.id}
            client={portfolio.client}
            portfolioItemCount={items.length}
            maxItems={MAX_PORTFOLIO_ITEMS}
            isReadOnly={isReadOnly}
            refreshSignal={searchRefreshSignal}
            addingSourceKey={addingSourceKey}
            onAddCandidate={handleAddCandidate}
          />
        </div>

        {/* Right: Curated Shortlist */}
        <div className="xl:col-span-7 space-y-3" data-testid="portfolio-curated-shortlist">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-neutral-900">
                Curated Shortlist ({items.length})
              </h3>
              <p className="text-xs font-body text-neutral-500">
                Drag cards or use arrows to arrange final portfolio order. Mix Projects, Resale, and Rental properties freely.
              </p>
            </div>
            {reordering && (
              <span className="text-xs font-display font-semibold text-[#C94429]">
                Saving order...
              </span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-neutral-300 bg-[#FAFAF8] text-center space-y-2">
              <Layers className="w-7 h-7 text-neutral-400 mx-auto" />
              <p className="text-sm font-display font-semibold text-neutral-800">
                Your portfolio shortlist is empty
              </p>
              <p className="text-xs font-body text-neutral-500 max-w-md mx-auto">
                Search published Projects, Resale, and Rental listings on the left and click Add to start curating up to 12 properties.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item, idx) => (
                <PortfolioCuratedItemCard
                  key={item.id}
                  item={item}
                  index={idx}
                  isFirst={idx === 0}
                  isLast={idx === items.length - 1}
                  isReadOnly={isReadOnly}
                  isSaving={savingItemId === item.id || reordering}
                  isDragTarget={dragTargetItemId === item.id && draggingItemId !== item.id}
                  onMoveUp={() => void moveItemByDelta(idx, -1)}
                  onMoveDown={() => void moveItemByDelta(idx, 1)}
                  onDragStart={() => setDraggingItemId(item.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragTargetItemId !== item.id) {
                      setDragTargetItemId(item.id);
                    }
                  }}
                  onDrop={() => void handleDropOnItem(item.id)}
                  onDragEnd={() => {
                    setDraggingItemId(null);
                    setDragTargetItemId(null);
                  }}
                  onChangeConfiguration={async (target, configId) => {
                    await patchItem(
                      target.id,
                      { projectConfigurationId: configId },
                      'Updated selected project configuration.'
                    ).catch(() => undefined);
                  }}
                  onChangeTier={handleChangeTier}
                  onSavePriceOverride={async (target, pricePayload) => {
                    await patchItem(
                      target.id,
                      pricePayload,
                      'Saved indicative price override.'
                    ).catch(() => undefined);
                  }}
                  onClearPriceOverride={async (target) => {
                    await patchItem(
                      target.id,
                      { clearPriceOverride: true },
                      'Cleared indicative price override.'
                    ).catch(() => undefined);
                  }}
                  onToggleBrochure={async (target, includeBrochureLink) => {
                    await patchItem(
                      target.id,
                      { includeBrochureLink },
                      includeBrochureLink
                        ? 'Brochure link enabled for this project.'
                        : 'Brochure link disabled for this project.'
                    ).catch(() => undefined);
                  }}
                  onSaveNotes={async (target, notes) => {
                    await patchItem(
                      target.id,
                      { advisorNotes: notes },
                      'Advisor notes saved.'
                    ).catch(() => undefined);
                  }}
                  onOpenPhotoCuration={(target) => setPhotoModalItem(target)}
                  onRequestRemove={(target) => setRemovingItem(target)}
                  onNotesDirtyChange={handleNotesDirtyChange}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Comparison Matrix Preview */}
      {portfolio.showComparisonMatrix && <PortfolioComparisonPreview items={items} />}

      {/* Lazy-mounted Photo Curation Modal */}
      {photoModalItem && (
        <PortfolioPhotoCurationModal
          portfolioId={portfolio.id}
          item={photoModalItem}
          onClose={() => setPhotoModalItem(null)}
          onSaved={(updatedItem) => {
            setItems((prev) =>
              prev.map((row) => (row.id === updatedItem.id ? updatedItem : row))
            );
            showSuccess('Updated curated photographs.');
            void onPortfolioMutated();
          }}
        />
      )}

      {/* Best Match Replacement Confirmation */}
      <AdminConfirmDialog
        isOpen={Boolean(bestMatchConfirm)}
        title="Replace Existing Best Match"
        message={
          bestMatchConfirm
            ? `"${bestMatchConfirm.existingBestTitle}" is currently marked as Best Match. Only one property per portfolio can hold Best Match. Replace it with "${bestMatchConfirm.targetItem.preview?.title || 'this property'}"?`
            : ''
        }
        confirmLabel="Replace Best Match"
        isLoading={bestMatchConfirmLoading}
        onCancel={() => setBestMatchConfirm(null)}
        onConfirm={handleConfirmReplaceBestMatch}
      />

      {/* Remove Item Confirmation */}
      <AdminConfirmDialog
        isOpen={Boolean(removingItem)}
        title="Remove Property from Shortlist"
        message={`Remove "${removingItem?.preview?.title || 'this property'}" from ${portfolio.portfolioCode}? Remaining properties will reorder automatically.`}
        confirmLabel="Remove Property"
        isDestructive
        isLoading={removeLoading}
        onCancel={() => setRemovingItem(null)}
        onConfirm={handleConfirmRemove}
      />
    </section>
  );
}
