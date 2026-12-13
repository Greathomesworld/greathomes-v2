import React from 'react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';

interface PropertySpecificationsSectionProps {
  listing: PropertyDetailViewModel;
}

/**
 * PropertySpecificationsSection
 *
 * Single authoritative structured specifications section for both Resale and Rental pages.
 * - Includes Property Type, Typology, BHK/Configuration, all recorded Areas,
 *   all Migration 0021 structural specs (with 0, false, and NULL strictly distinguished),
 *   Facing, Floor Category, Furnishing Status, and Resale Possession.
 * - Omits Plot-irrelevant residential fields on Plots.
 * - Keeps Rental financial & move-in terms strictly in PropertyRentalTermsCard.
 * - Removes duplicate mobile-only "Property Highlights" card strip.
 */
export function PropertySpecificationsSection({
  listing,
}: PropertySpecificationsSectionProps) {
  const isResale = listing.mode === 'RESALE';
  const isPlot = listing.propertyType === 'PLOT';
  const hasAnyArea = Boolean(
    listing.carpetAreaDisplay ||
      listing.builtUpAreaDisplay ||
      listing.superBuiltUpAreaDisplay ||
      listing.plotAreaDisplay
  );

  const specs: { label: string; value: string }[] = [
    { label: 'Property Type', value: listing.propertyTypeDisplay },
    ...(listing.typologyDisplay
      ? [{ label: 'Typology', value: listing.typologyDisplay }]
      : []),
    ...(!isPlot && listing.configuration
      ? [{ label: 'BHK / Configuration', value: listing.configuration }]
      : []),
    ...(!isPlot && listing.carpetAreaDisplay
      ? [{ label: 'Carpet Area', value: listing.carpetAreaDisplay }]
      : []),
    ...(!isPlot && listing.builtUpAreaDisplay
      ? [{ label: 'Built-up Area', value: listing.builtUpAreaDisplay }]
      : []),
    ...(!isPlot && listing.superBuiltUpAreaDisplay
      ? [{ label: 'Super Built-up Area', value: listing.superBuiltUpAreaDisplay }]
      : []),
    ...(listing.plotAreaDisplay
      ? [{ label: 'Plot Area', value: listing.plotAreaDisplay }]
      : []),
    ...(!hasAnyArea
      ? [{ label: isPlot ? 'Plot Area' : 'Area', value: 'Not specified' }]
      : []),
    // Migration 0021 structural specifications (zero and false preserved distinctly from NULL)
    ...(listing.bathroomCountDisplay
      ? [{ label: 'Bathrooms', value: listing.bathroomCountDisplay }]
      : []),
    ...(listing.balconyCountDisplay
      ? [{ label: 'Balconies', value: listing.balconyCountDisplay }]
      : []),
    ...(listing.coveredParkingDisplay
      ? [{ label: 'Covered Parking', value: listing.coveredParkingDisplay }]
      : []),
    ...(listing.openParkingDisplay
      ? [{ label: 'Open Parking', value: listing.openParkingDisplay }]
      : []),
    ...(listing.propertyAgeDisplay
      ? [{ label: 'Property Age', value: listing.propertyAgeDisplay }]
      : []),
    ...(listing.totalFloorsDisplay
      ? [{ label: 'Total Floors', value: listing.totalFloorsDisplay }]
      : []),
    ...(listing.isCornerPlotDisplay
      ? [{ label: 'Corner Plot', value: listing.isCornerPlotDisplay }]
      : []),
    ...(listing.facingDisplay
      ? [{ label: 'Facing', value: listing.facingDisplay }]
      : []),
    // Strictly coarse floor band only — never exact floor number; omit on Plots
    ...(!isPlot && listing.floorCategoryDisplay
      ? [{ label: 'Floor Category', value: listing.floorCategoryDisplay }]
      : []),
    ...(!isPlot && listing.furnishingDisplay
      ? [{ label: 'Furnishing Status', value: listing.furnishingDisplay }]
      : []),
    // Resale possession lives here; Rental move-in & available-from live in PropertyRentalTermsCard
    ...(isResale && listing.possessionDisplay
      ? [{ label: 'Possession', value: listing.possessionDisplay }]
      : []),
    ...(isResale && listing.possessionDateDisplay
      ? [{ label: 'Possession Date', value: listing.possessionDateDisplay }]
      : []),
    { label: 'Listed By', value: listing.listingPartyLabel },
  ];

  return (
    <section
      id="specifications"
      aria-labelledby="property-specifications-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
        <div>
          <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
            Specifications
          </span>
          <h2
            id="property-specifications-heading"
            className="text-base sm:text-lg font-display font-bold text-[#111111]"
          >
            Property Specifications
          </h2>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-8 text-xs sm:text-sm divide-y sm:divide-y-0 divide-[#E6E2DC]/60">
          {specs.map((spec) => (
            <div
              key={spec.label}
              className="flex items-center justify-between gap-4 py-2.5 sm:border-b sm:border-[#E6E2DC]/60"
            >
              <dt className="text-[#111111]/60 font-body">{spec.label}</dt>
              <dd className="font-display font-semibold text-[#111111] tabular-nums text-right">
                {spec.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
