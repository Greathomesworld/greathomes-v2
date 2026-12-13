'use client';

import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  ImageOff,
  Play,
  Plus,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  type AdminDetailMediaInput,
  type NormalizedDetailMediaItem,
  normalizeMediaGalleryItems,
} from '../listingDetailFormatters';

interface AdminListingMediaGallerySectionProps {
  media?: AdminDetailMediaInput[] | null;
  listingLabel: string;
  canManageMedia: boolean;
  actionLoading: boolean;
  onOpenAddMedia: () => void;
  onMoveMedia: (index: number, direction: 'left' | 'right') => void;
  onSetFeaturedMedia: (mediaId: string) => void;
  onRemoveMedia: (mediaId: string) => void;
}

export function AdminListingMediaGallerySection({
  media,
  listingLabel,
  canManageMedia,
  actionLoading,
  onOpenAddMedia,
  onMoveMedia,
  onSetFeaturedMedia,
  onRemoveMedia,
}: AdminListingMediaGallerySectionProps) {
  const items = normalizeMediaGalleryItems(media);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [previewItem, setPreviewItem] = useState<NormalizedDetailMediaItem | null>(null);

  const imageCount = items.filter((m) => !m.isVideo).length;
  const videoCount = items.filter((m) => m.isVideo).length;
  const featuredItem = items.find((m) => m.isFeatured) || null;

  const markFailed = (id: string) => {
    setFailedIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  return (
    <section
      aria-label="Media Gallery"
      className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
        <div>
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-5 w-5 text-accent shrink-0" />
            <h3 className="font-display text-base font-bold text-neutral-900">
              Media Gallery ({items.length})
            </h3>
          </div>
          <p className="font-body text-xs text-neutral-500 mt-0.5 tabular-nums">
            {items.length === 0
              ? 'No media assets attached.'
              : `${imageCount} ${imageCount === 1 ? 'image' : 'images'}${
                  videoCount > 0 ? ` · ${videoCount} ${videoCount === 1 ? 'video' : 'videos'}` : ''
                }${featuredItem ? ' · Featured cover selected' : ''}`}
          </p>
        </div>

        {canManageMedia && (
          <button
            type="button"
            onClick={onOpenAddMedia}
            disabled={actionLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display bg-neutral-900 text-white hover:bg-neutral-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Media</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-200 bg-[#FAFAF8] p-8 text-center space-y-2">
          <ImageOff className="h-7 w-7 text-neutral-300 mx-auto" />
          <p className="font-display text-sm font-semibold text-neutral-700">
            No images or videos uploaded
          </p>
          <p className="font-body text-xs text-neutral-500 max-w-md mx-auto">
            Upload verified property photography for this {listingLabel.toLowerCase()} before publishing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item, idx) => {
            const isBroken = Boolean(failedIds[item.id]);
            const thumbSrc = item.isVideo ? item.videoThumbnail : item.url;

            return (
              <div
                key={item.id}
                className={`group rounded-xl border overflow-hidden bg-white flex flex-col justify-between transition-colors ${
                  item.isFeatured
                    ? 'border-accent ring-1 ring-accent/25'
                    : 'border-neutral-200/90 hover:border-neutral-300'
                }`}
              >
                {/* Visual Preview Area */}
                <div className="relative aspect-[4/3] bg-[#F2EFEA] overflow-hidden">
                  {item.isVideo ? (
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="relative w-full h-full flex flex-col items-center justify-center bg-neutral-900 text-white cursor-pointer"
                      title="Inspect video media"
                    >
                      {thumbSrc && !isBroken ? (
                        <img
                          src={thumbSrc}
                          alt={item.altText || item.caption || `${listingLabel} video ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onError={() => markFailed(item.id)}
                          className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : null}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex flex-col items-center justify-center gap-1.5">
                        <span className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center">
                          <Play className="h-4 w-4 fill-white ml-0.5" />
                        </span>
                        <span className="font-display text-[11px] font-semibold text-white">
                          {item.videoProviderLabel || 'Video'}
                        </span>
                      </div>
                    </button>
                  ) : isBroken ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-4 text-center bg-[#FAFAF8]">
                      <ImageOff className="h-6 w-6 text-neutral-400" />
                      <span className="font-display text-xs font-semibold text-neutral-600">
                        Image unavailable
                      </span>
                      <span className="font-body text-[11px] text-neutral-400">
                        {item.categoryLabel}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="w-full h-full block cursor-pointer"
                      title="Inspect full image"
                    >
                      <img
                        src={item.url}
                        alt={item.altText || item.caption || `${listingLabel} photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() => markFailed(item.id)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </button>
                  )}

                  {/* Order index */}
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono font-semibold tabular-nums">
                    #{idx + 1}
                  </span>

                  {/* Featured or Video label */}
                  {item.isFeatured && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent text-white text-[10px] font-display font-semibold">
                      <Star className="h-3 w-3 fill-white" />
                      <span>Featured Cover</span>
                    </span>
                  )}
                  {!item.isFeatured && item.isVideo && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-900/85 text-white text-[10px] font-display font-semibold">
                      <Video className="h-3 w-3" />
                      <span>Video</span>
                    </span>
                  )}

                  {/* Quick open / remove */}
                  <div className="absolute top-2 right-2 flex items-center gap-1">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 bg-black/65 text-white rounded-md hover:bg-neutral-900 transition-colors"
                      title="Open original media in new tab"
                      aria-label="Open media in new tab"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    {canManageMedia && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => onRemoveMedia(item.id)}
                        className="p-1.5 bg-black/65 text-white rounded-md hover:bg-rose-600 transition-colors cursor-pointer disabled:opacity-50"
                        title="Remove media"
                        aria-label="Remove media"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Metadata & Controls Footer */}
                <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between bg-white">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-display font-semibold text-neutral-800 truncate">
                        {item.categoryLabel}
                      </span>
                      <span className="font-mono text-[10px] text-neutral-400 shrink-0">
                        {item.mediaType}
                      </span>
                    </div>
                    {item.caption && (
                      <p className="font-body text-xs text-neutral-600 line-clamp-2">
                        {item.caption}
                      </p>
                    )}
                  </div>

                  {canManageMedia && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0 || actionLoading}
                          onClick={() => onMoveMedia(idx, 'left')}
                          className="p-1 rounded border border-neutral-200 text-neutral-600 hover:bg-neutral-100 disabled:opacity-35 cursor-pointer"
                          title="Move earlier"
                          aria-label="Move media earlier"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1 || actionLoading}
                          onClick={() => onMoveMedia(idx, 'right')}
                          className="p-1 rounded border border-neutral-200 text-neutral-600 hover:bg-neutral-100 disabled:opacity-35 cursor-pointer"
                          title="Move later"
                          aria-label="Move media later"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {!item.isFeatured && !item.isVideo && (
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => onSetFeaturedMedia(item.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-200 text-[11px] font-display font-semibold text-neutral-700 hover:bg-accent/10 hover:border-accent/40 hover:text-accent transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Star className="h-3 w-3" />
                          <span>Set Featured</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightweight Media Lightbox Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Media Preview"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden border border-neutral-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-100">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-neutral-900 truncate">
                  {previewItem.categoryLabel}
                  {previewItem.isFeatured ? ' · Featured Cover' : ''}
                </p>
                {previewItem.caption && (
                  <p className="font-body text-xs text-neutral-500 truncate">
                    {previewItem.caption}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-neutral-950 flex items-center justify-center max-h-[70vh] overflow-hidden">
              {previewItem.isVideo ? (
                <div className="p-10 text-center space-y-3 text-white">
                  <Video className="h-10 w-10 text-accent mx-auto" />
                  <p className="font-display text-sm font-semibold">
                    {previewItem.videoProviderLabel || 'Video Walkthrough'}
                  </p>
                  <a
                    href={previewItem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white font-display text-xs font-semibold hover:opacity-90"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Video Source</span>
                  </a>
                </div>
              ) : (
                <img
                  src={previewItem.url}
                  alt={previewItem.altText || previewItem.caption || listingLabel}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
