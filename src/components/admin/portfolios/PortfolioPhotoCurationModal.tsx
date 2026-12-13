'use client';

import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Image as ImageIcon, RotateCcw, Sparkles, X } from 'lucide-react';
import { MAX_CURATED_MEDIA_PER_ITEM } from '@/src/domain/portfolios/validation/portfolioValidation';
import type { CuratedMediaItemDto, PortfolioItemDto } from '@/src/domain/portfolios/dto/portfolioDto';

interface PortfolioPhotoCurationModalProps {
  portfolioId: string;
  item: PortfolioItemDto | null;
  onClose: () => void;
  onSaved: (updatedItem: PortfolioItemDto) => void;
}

export function PortfolioPhotoCurationModal({
  portfolioId,
  item,
  onClose,
  onSaved,
}: PortfolioPhotoCurationModalProps) {
  const isOpen = Boolean(item);
  const availableMedia: CuratedMediaItemDto[] = item?.preview?.availableMedia || item?.preview?.media || [];

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setError(null);
    const eligibleSet = new Set(availableMedia.map((m) => m.id));
    if (item.curatedMediaIds && item.curatedMediaIds.length > 0) {
      const initial = item.curatedMediaIds.filter((id) => eligibleSet.has(id)).slice(0, MAX_CURATED_MEDIA_PER_ITEM);
      setSelectedIds(initial);
    } else {
      // Pre-select up to 5 featured/top eligible photos so the advisor can refine quickly
      setSelectedIds(availableMedia.slice(0, 5).map((m) => m.id));
    }
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, saving, onClose]);

  if (!isOpen || !item) return null;

  const mediaById = new Map(availableMedia.map((m) => [m.id, m]));
  const selectedMedia = selectedIds
    .map((id) => mediaById.get(id))
    .filter((m): m is CuratedMediaItemDto => Boolean(m));

  const toggleSelect = (mediaId: string) => {
    setError(null);
    setSelectedIds((prev) => {
      if (prev.includes(mediaId)) {
        return prev.filter((id) => id !== mediaId);
      }
      if (prev.length >= MAX_CURATED_MEDIA_PER_ITEM) {
        setError(`You can select up to ${MAX_CURATED_MEDIA_PER_ITEM} photographs per property.`);
        return prev;
      }
      return [...prev, mediaId];
    });
  };

  const moveSelected = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= selectedIds.length) return;
    setSelectedIds((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/portfolios/${encodeURIComponent(portfolioId)}/items/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            curatedMediaIds: selectedIds.length > 0 ? selectedIds : null,
          }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(json?.error || 'Failed to save curated photograph selection.');
      }
      onSaved(json.data as PortfolioItemDto);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save curated photographs.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Curate Property Photographs"
      data-testid="portfolio-photo-curation-modal"
    >
      <div
        className="bg-white border border-neutral-200 rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-display font-bold text-neutral-900">
              Curate Photographs — {item.preview?.title || 'Property'}
            </h3>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Only approved first-party property photographs are eligible. Floor plans, master plans, location maps, videos, and brochures are excluded automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close photograph curation"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
              {error}
            </div>
          )}

          {/* Selection guidance bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#FAFAF8] border border-neutral-200">
            <div className="text-xs font-body text-neutral-700">
              <span className="font-display font-semibold text-neutral-900">
                {selectedIds.length} of {availableMedia.length} selected
              </span>
              <span className="text-neutral-500 ml-2">
                (Recommended: 3–5 photographs · max {MAX_CURATED_MEDIA_PER_ITEM})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSelectedIds(availableMedia.slice(0, Math.min(4, availableMedia.length)).map((m) => m.id));
                }}
                disabled={availableMedia.length === 0 || saving}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E85D3F]" />
                Select Top {Math.min(4, availableMedia.length)}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSelectedIds([]);
                }}
                disabled={selectedIds.length === 0 || saving}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-display font-semibold text-neutral-600 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear Selection
              </button>
            </div>
          </div>

          {/* Selected Display Order Strip */}
          {selectedMedia.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                Display Order in Portfolio ({selectedMedia.length})
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {selectedMedia.map((media, idx) => (
                  <div
                    key={media.id}
                    className="p-2 rounded-xl border border-[#E85D3F]/30 bg-[#FFFDFB] flex items-center gap-2.5"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={media.url}
                      alt={media.altText || media.caption || `Selected photo ${idx + 1}`}
                      className="w-14 h-12 rounded-lg object-cover border border-neutral-200 shrink-0 bg-neutral-100"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-mono font-bold text-[#C94429]">
                        #{idx + 1} {idx === 0 ? '· Cover' : ''}
                      </div>
                      <div className="text-[11px] font-body text-neutral-600 truncate">
                        {media.category.replace(/_/g, ' ')}
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveSelected(idx, -1)}
                        disabled={idx === 0 || saving}
                        aria-label={`Move photo ${idx + 1} up`}
                        className="p-1 rounded hover:bg-neutral-100 text-neutral-600 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSelected(idx, 1)}
                        disabled={idx === selectedMedia.length - 1 || saving}
                        aria-label={`Move photo ${idx + 1} down`}
                        className="p-1 rounded hover:bg-neutral-100 text-neutral-600 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Available Eligible Photos Grid */}
          <div className="space-y-2">
            <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
              All Eligible Property Photographs ({availableMedia.length})
            </h4>

            {availableMedia.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-neutral-300 bg-[#FAFAF8] text-center space-y-1.5">
                <ImageIcon className="w-7 h-7 text-neutral-400 mx-auto" />
                <p className="text-sm font-display font-semibold text-neutral-800">
                  No eligible photographs available for this property
                </p>
                <p className="text-xs font-body text-neutral-500">
                  Placeholders, floor plans, location maps, videos, and external stock images are filtered out automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {availableMedia.map((media) => {
                  const selectedIndex = selectedIds.indexOf(media.id);
                  const isSelected = selectedIndex !== -1;
                  return (
                    <button
                      key={media.id}
                      type="button"
                      onClick={() => toggleSelect(media.id)}
                      disabled={saving}
                      className={`group relative text-left rounded-xl overflow-hidden border transition-all focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/40 ${
                        isSelected
                          ? 'border-[#E85D3F] ring-2 ring-[#E85D3F]/20 bg-[#FFFDFB]'
                          : 'border-neutral-200 hover:border-neutral-300 bg-white'
                      }`}
                    >
                      <div className="aspect-[4/3] bg-neutral-100 relative overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={media.url}
                          alt={media.altText || media.caption || 'Property photograph'}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                        />
                        <div
                          className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono font-bold shadow-xs ${
                            isSelected
                              ? 'bg-[#E85D3F] text-white'
                              : 'bg-white/90 text-neutral-600 border border-neutral-300'
                          }`}
                        >
                          {isSelected ? selectedIndex + 1 : <Check className="w-3.5 h-3.5 opacity-40" />}
                        </div>
                        {media.isFeatured && (
                          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-neutral-900/75 text-[10px] font-display font-semibold text-white">
                            Featured
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="text-[11px] font-display font-semibold text-neutral-800 truncate">
                          {media.category.replace(/_/g, ' ')}
                        </div>
                        {media.caption && (
                          <div className="text-[11px] font-body text-neutral-500 truncate mt-0.5">
                            {media.caption}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-neutral-200 bg-[#FAFAF8] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-body text-neutral-500">
            {selectedIds.length === 0
              ? 'Saving with 0 selected uses default property photo order.'
              : `${selectedIds.length} photograph${selectedIds.length === 1 ? '' : 's'} curated.`}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-[40px] px-4 py-2 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || availableMedia.length === 0}
              className="min-h-[40px] px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D44E32] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Photo Selection'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
