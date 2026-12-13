'use client';

import React, { useMemo, useState } from 'react';
import {
  Plus,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  RotateCcw,
  Star,
  ListChecks,
} from 'lucide-react';
import {
  AdminAmenitySelector,
  type SelectableAmenityItem,
} from './AdminAmenitySelector';
import {
  AdminSelectedAmenitiesPanel,
  type AttachedAmenityItem,
} from './AdminSelectedAmenitiesPanel';

interface AdminEntityAmenitiesManagerProps {
  entityLabel: 'Project' | 'Resale Listing' | 'Rental Listing';
  attachedAmenities: AttachedAmenityItem[];
  allMasterAmenities: SelectableAmenityItem[];
  accentColor?: 'indigo' | 'blue' | 'teal';
  supportsFeatured?: boolean;
  showSortOrder?: boolean;
  onAttachMany: (
    amenityIds: string[],
    options?: { isFeatured?: boolean }
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onRemoveOne: (
    amenityId: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onToggleFeatured?: (
    amenity: AttachedAmenityItem
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  selectedPanelTitle?: string;
  selectedPanelSubtitle?: string;
}

const ACCENT_BUTTON = {
  indigo: 'bg-indigo-600 hover:bg-indigo-700',
  blue: 'bg-blue-600 hover:bg-blue-700',
  teal: 'bg-teal-600 hover:bg-teal-700',
} as const;

export function AdminEntityAmenitiesManager({
  entityLabel,
  attachedAmenities,
  allMasterAmenities,
  accentColor = 'indigo',
  supportsFeatured = false,
  onAttachMany,
  onRemoveOne,
  selectedPanelTitle,
}: AdminEntityAmenitiesManagerProps) {
  const [stagedIds, setStagedIds] = useState<string[]>([]);
  const [attachAsFeatured, setAttachAsFeatured] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const attachedIds = useMemo(
    () => attachedAmenities.map((a) => a.id),
    [attachedAmenities]
  );

  const attachedIdSet = useMemo(() => new Set(attachedIds), [attachedIds]);

  const effectiveStagedIds = useMemo(
    () => Array.from(new Set(stagedIds.filter((id) => !attachedIdSet.has(id)))),
    [stagedIds, attachedIdSet]
  );

  const handleAttachSelected = async () => {
    if (effectiveStagedIds.length === 0 || attaching) return;
    setAttaching(true);
    setFeedback(null);
    try {
      const result = await onAttachMany(
        effectiveStagedIds,
        supportsFeatured ? { isFeatured: attachAsFeatured } : undefined
      );
      if (result.ok) {
        setStagedIds([]);
        setAttachAsFeatured(false);
        setFeedback({
          type: 'success',
          message:
            result.message ||
            `Attached ${effectiveStagedIds.length} amenity association(s) to this ${entityLabel.toLowerCase()}.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: result.error || 'Failed to attach selected amenities.',
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to attach selected amenities.',
      });
    } finally {
      setAttaching(false);
    }
  };

  const handleRemove = async (amenityId: string) => {
    if (removingId) return;
    const target = attachedAmenities.find((a) => a.id === amenityId);
    setRemovingId(amenityId);
    setFeedback(null);
    try {
      const result = await onRemoveOne(amenityId);
      if (result.ok) {
        setFeedback({
          type: 'success',
          message:
            result.message ||
            `Removed "${target?.name || 'amenity'}" from this ${entityLabel.toLowerCase()}.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: result.error || 'Failed to remove amenity association.',
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to remove amenity association.',
      });
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-6 font-body">
      {/* Inline Success / Error Feedback */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* PANEL 1: SELECTED / ATTACHED AMENITIES */}
      <AdminSelectedAmenitiesPanel
        title={selectedPanelTitle || 'Selected Amenities'}
        amenities={attachedAmenities}
        removingAmenityId={removingId}
        disabled={attaching}
        emptyTitle={`No amenities attached to this ${entityLabel.toLowerCase()} yet.`}
        onRemove={handleRemove}
      />

      {/* PANEL 2: AVAILABLE MASTER AMENITIES (MULTI-SELECT) */}
      <div className="bg-white border border-neutral-200/80 rounded-xl p-5 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-neutral-100">
          <div className="flex items-start gap-2.5">
            <ListChecks className="h-4 w-4 mt-0.5 text-neutral-700 shrink-0" />
            <div>
              <h4 className="text-sm font-bold text-neutral-900 font-display">
                Available Master Amenities (Multi-Select)
              </h4>
              <p className="text-xs text-neutral-500 mt-0.5">
                Select multiple unattached amenities below without closing the list, then attach them together in one action.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-neutral-500 bg-neutral-100 border border-neutral-200 rounded-lg px-2.5 py-1">
            {Math.max(0, allMasterAmenities.length - attachedIds.length)} Available
          </span>
        </div>

        <AdminAmenitySelector
          amenities={allMasterAmenities}
          mode="multi"
          selectedIds={effectiveStagedIds}
          excludeIds={attachedIds}
          onChangeMulti={setStagedIds}
          accentColor={accentColor}
          showInlineChips={true}
          maxHeightClass="max-h-96"
          disabled={attaching}
          placeholder="Search unattached master amenities by name, slug, or category..."
        />

        {/* Batch Action Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-neutral-100">
          <div className="flex flex-wrap items-center gap-3">
            {supportsFeatured && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-700 font-display cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={attachAsFeatured}
                  onChange={(e) => setAttachAsFeatured(e.target.checked)}
                  disabled={attaching}
                  className="h-4 w-4 rounded border-neutral-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                />
                <Star className="h-3.5 w-3.5 text-amber-500" />
                <span>Mark attached amenities as Featured Highlights</span>
              </label>
            )}
            {!supportsFeatured && (
              <span className="text-xs text-neutral-500">
                {effectiveStagedIds.length > 0
                  ? `${effectiveStagedIds.length} amenity selection(s) ready to attach.`
                  : 'Select one or more amenities above to attach.'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {effectiveStagedIds.length > 0 && (
              <button
                type="button"
                disabled={attaching}
                onClick={() => setStagedIds([])}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-neutral-700 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors font-display min-h-[42px] cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear Selection</span>
              </button>
            )}
            <button
              type="button"
              disabled={attaching || effectiveStagedIds.length === 0}
              onClick={() => void handleAttachSelected()}
              className={`inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white rounded-lg transition-colors font-display min-h-[42px] cursor-pointer disabled:bg-neutral-300 disabled:cursor-not-allowed ${ACCENT_BUTTON[accentColor]}`}
            >
              {attaching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Attaching...</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>
                    Attach Selected
                    {effectiveStagedIds.length > 0 ? ` (${effectiveStagedIds.length})` : ''}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
