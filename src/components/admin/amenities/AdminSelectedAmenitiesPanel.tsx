'use client';

import React from 'react';
import { X, Loader2 } from 'lucide-react';

export interface AttachedAmenityItem {
  id: string;
  name: string;
  slug?: string;
  category?: string;
  icon?: string | null;
  isFeatured?: boolean;
  sortOrder?: number;
}

interface AdminSelectedAmenitiesPanelProps {
  title?: string;
  subtitle?: string;
  amenities: AttachedAmenityItem[];
  supportsFeatured?: boolean;
  showSortOrder?: boolean;
  accentColor?: 'indigo' | 'blue' | 'teal';
  removingAmenityId?: string | null;
  togglingFeaturedId?: string | null;
  disabled?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onRemove?: (amenityId: string) => void;
  onToggleFeatured?: (amenity: AttachedAmenityItem) => void;
  headerRightSlot?: React.ReactNode;
}

export function AdminSelectedAmenitiesPanel({
  title = 'Selected Amenities',
  amenities,
  removingAmenityId = null,
  disabled = false,
  emptyTitle = 'No amenities selected yet.',
  emptyDescription,
  onRemove,
  headerRightSlot,
}: AdminSelectedAmenitiesPanelProps) {
  return (
    <div className="bg-white border border-neutral-200/80 rounded-xl p-4 sm:p-5 space-y-3 shadow-2xs font-body">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-bold text-neutral-900 font-display">
          {title} ({amenities.length})
        </h4>
        {headerRightSlot}
      </div>

      {amenities.length === 0 ? (
        <p className="text-xs text-neutral-500 font-body py-1.5">
          {emptyDescription || emptyTitle}
        </p>
      ) : (
        <div
          className="flex flex-wrap items-center gap-2"
          role="list"
          aria-label={title}
        >
          {amenities.map((item) => {
            const isRemoving = removingAmenityId === item.id;

            return (
              <span
                key={item.id}
                role="listitem"
                className={`inline-flex items-center gap-1.5 max-w-full rounded-full bg-neutral-50/90 hover:bg-neutral-100/90 border border-neutral-200/90 hover:border-neutral-300 text-xs font-medium text-neutral-800 font-display transition-colors ${
                  onRemove ? 'pl-3 pr-1.5 py-1' : 'px-3 py-1'
                }`}
              >
                <span className="min-w-0 break-words whitespace-normal text-left leading-snug">
                  {item.name}
                </span>

                {onRemove && (
                  <button
                    type="button"
                    disabled={disabled || isRemoving}
                    onClick={() => onRemove(item.id)}
                    className="inline-flex items-center justify-center h-5 w-5 rounded-full text-neutral-400 hover:text-rose-600 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title={`Remove ${item.name}`}
                    aria-label={`Remove ${item.name}`}
                  >
                    {isRemoving ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <X className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
