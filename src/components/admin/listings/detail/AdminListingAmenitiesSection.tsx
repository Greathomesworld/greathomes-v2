'use client';

import React, { useState } from 'react';
import { CheckCircle2, Settings2, Sparkles, ChevronUp } from 'lucide-react';
import { AdminEntityAmenitiesManager } from '@/src/components/admin/amenities/AdminEntityAmenitiesManager';
import type { AttachedAmenityItem } from '@/src/components/admin/amenities/AdminSelectedAmenitiesPanel';
import type { SelectableAmenityItem } from '@/src/components/admin/amenities/AdminAmenitySelector';
import { groupAmenitiesByCategory } from '../listingDetailFormatters';

interface AdminListingAmenitiesSectionProps {
  entityLabel: 'Resale Listing' | 'Rental Listing';
  attachedAmenities: AttachedAmenityItem[];
  allMasterAmenities: SelectableAmenityItem[];
  canManageAmenities: boolean;
  onAttachMany: (
    amenityIds: string[]
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onRemoveOne: (
    amenityId: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

export function AdminListingAmenitiesSection({
  entityLabel,
  attachedAmenities,
  allMasterAmenities,
  canManageAmenities,
  onAttachMany,
  onRemoveOne,
}: AdminListingAmenitiesSectionProps) {
  const [manageOpen, setManageOpen] = useState(false);
  const grouped = groupAmenitiesByCategory(attachedAmenities);

  return (
    <section
      aria-label="Amenities"
      className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
        <div>
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-accent shrink-0" />
            <h3 className="font-display text-base font-bold text-neutral-900">
              Amenities ({attachedAmenities.length})
            </h3>
          </div>
          <p className="font-body text-xs text-neutral-500 mt-0.5">
            Community, building, and project amenities linked from the master catalogue. Separate from in-unit furnishings.
          </p>
        </div>

        {canManageAmenities && (
          <button
            type="button"
            onClick={() => setManageOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {manageOpen ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Hide Manager</span>
              </>
            ) : (
              <>
                <Settings2 className="h-3.5 w-3.5" />
                <span>Manage Amenities</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Read-Only Structured Category Display */}
      {grouped.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-200 bg-[#FAFAF8] p-6 text-center space-y-1">
          <p className="font-display text-sm font-semibold text-neutral-700">
            No community amenities linked
          </p>
          <p className="font-body text-xs text-neutral-500">
            Amenities from the master catalogue have not been attached to this {entityLabel.toLowerCase()} yet.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <div key={group.categoryKey} className="space-y-2">
              <h4 className="font-display text-xs font-semibold text-neutral-500">
                {group.categoryLabel}
              </h4>
              <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {group.items.map((amenity) => (
                  <li
                    key={amenity.id}
                    className="flex items-center gap-2 rounded-lg bg-[#FAFAF8] border border-neutral-200/70 px-3 py-2 text-xs font-body text-neutral-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                    <span className="truncate font-medium">{amenity.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Optional Capability-Gated Inline Amenity Manager */}
      {canManageAmenities && manageOpen && (
        <div className="pt-4 border-t border-neutral-200/80">
          <AdminEntityAmenitiesManager
            entityLabel={entityLabel}
            attachedAmenities={attachedAmenities}
            allMasterAmenities={allMasterAmenities}
            accentColor={entityLabel === 'Resale Listing' ? 'blue' : 'teal'}
            supportsFeatured={false}
            showSortOrder={false}
            onAttachMany={onAttachMany}
            onRemoveOne={onRemoveOne}
          />
        </div>
      )}
    </section>
  );
}
