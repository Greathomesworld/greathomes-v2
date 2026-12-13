import React from 'react';
import {
  PropertyDetailAmenityViewModel,
  resolveSeparateAmenityGroups,
} from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { AmenitiesShowcase, AmenityShowcaseItem } from '@/src/components/amenities/AmenitiesShowcase';

interface PropertyAmenitiesSectionProps {
  amenities: PropertyDetailAmenityViewModel[];
  projectAmenities?: PropertyDetailAmenityViewModel[];
  mode: 'RESALE' | 'RENTAL';
  projectName?: string | null;
}

/**
 * PropertyAmenitiesSection
 *
 * Displays canonical Project-level amenities ("Amenities in This Project") and
 * Listing-level amenities ("Amenities in This Property") separately, with strict
 * deduplication so no amenity ever appears twice across the two sections.
 *
 * Strict accuracy & separation guarantees:
 * - Project amenities come strictly from the parent project's canonical amenity records.
 * - Listing amenities remain strictly separate and are never overwritten with project amenities.
 * - Hides "Amenities in This Project" when there is no parent project or no recorded project amenities.
 * - Hides "Amenities in This Property" when no unique listing-level amenities exist.
 * - Returns null when both sections are empty (never fabricates facilities).
 */
export function PropertyAmenitiesSection({
  amenities,
  projectAmenities = [],
  mode,
  projectName,
}: PropertyAmenitiesSectionProps) {
  const {
    projectAmenities: dedupedProjectAmenities,
    propertyAmenities: dedupedPropertyAmenities,
  } = resolveSeparateAmenityGroups(amenities, projectAmenities);

  const hasProjectAmenities = dedupedProjectAmenities.length > 0;
  const hasPropertyAmenities = dedupedPropertyAmenities.length > 0;

  if (!hasProjectAmenities && !hasPropertyAmenities) {
    return null;
  }

  const accentTone = mode === 'RENTAL' ? 'emerald' : 'coral';

  const featuredProjectItems: AmenityShowcaseItem[] = dedupedProjectAmenities.filter(
    (a) => Boolean(a.isFeatured)
  );
  const standardProjectItems: AmenityShowcaseItem[] =
    featuredProjectItems.length > 0
      ? dedupedProjectAmenities.filter((a) => !a.isFeatured)
      : dedupedProjectAmenities;

  const projectSubtitle = projectName
    ? `Shared lifestyle and community facilities available at ${projectName}.`
    : 'Shared lifestyle and community facilities available within this project.';

  if (hasProjectAmenities && hasPropertyAmenities) {
    return (
      <div id="amenities" className="scroll-mt-32 space-y-5">
        <AmenitiesShowcase
          sectionId="project-amenities"
          headingId="project-amenities-heading"
          eyebrow={projectName || 'Parent Project'}
          title="Amenities in This Project"
          subtitle={projectSubtitle}
          countBadge={`${dedupedProjectAmenities.length} ${
            dedupedProjectAmenities.length === 1 ? 'Amenity' : 'Amenities'
          }`}
          featuredItems={featuredProjectItems}
          standardItems={standardProjectItems}
          featuredHeading={
            featuredProjectItems.length > 0
              ? `Key Project Highlights (${featuredProjectItems.length})`
              : undefined
          }
          standardHeading={
            featuredProjectItems.length > 0 && standardProjectItems.length > 0
              ? `All Project Amenities (${standardProjectItems.length})`
              : undefined
          }
          initialStandardCount={6}
          accentTone={accentTone}
          surfaceVariant="card"
        />

        <AmenitiesShowcase
          sectionId="property-amenities"
          headingId="property-amenities-heading"
          eyebrow="Property-Level Facilities"
          title="Amenities in This Property"
          subtitle="Additional facilities recorded specifically for this property."
          countBadge={`${dedupedPropertyAmenities.length} ${
            dedupedPropertyAmenities.length === 1 ? 'Amenity' : 'Amenities'
          }`}
          standardItems={dedupedPropertyAmenities}
          initialStandardCount={6}
          accentTone={accentTone}
          surfaceVariant="card"
        />
      </div>
    );
  }

  if (hasProjectAmenities) {
    return (
      <AmenitiesShowcase
        sectionId="amenities"
        headingId="project-amenities-heading"
        eyebrow={projectName || 'Parent Project'}
        title="Amenities in This Project"
        subtitle={projectSubtitle}
        countBadge={`${dedupedProjectAmenities.length} ${
          dedupedProjectAmenities.length === 1 ? 'Amenity' : 'Amenities'
        }`}
        featuredItems={featuredProjectItems}
        standardItems={standardProjectItems}
        featuredHeading={
          featuredProjectItems.length > 0
            ? `Key Project Highlights (${featuredProjectItems.length})`
            : undefined
        }
        standardHeading={
          featuredProjectItems.length > 0 && standardProjectItems.length > 0
            ? `All Project Amenities (${standardProjectItems.length})`
            : undefined
        }
        initialStandardCount={6}
        accentTone={accentTone}
        surfaceVariant="card"
      />
    );
  }

  return (
    <AmenitiesShowcase
      sectionId="amenities"
      headingId="property-amenities-heading"
      eyebrow="Property-Level Facilities"
      title="Amenities in This Property"
      subtitle="Facilities recorded specifically for this property."
      countBadge={`${dedupedPropertyAmenities.length} ${
        dedupedPropertyAmenities.length === 1 ? 'Amenity' : 'Amenities'
      }`}
      standardItems={dedupedPropertyAmenities}
      initialStandardCount={6}
      accentTone={accentTone}
      surfaceVariant="card"
    />
  );
}
