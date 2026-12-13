import React from 'react';
import { PublicProjectAmenityDto } from '@/src/domain/projects/dto/projectDto';
import { getEligibleAmenities } from '@/src/domain/projects/viewModels/projectSectionEligibility';
import { AmenitiesShowcase } from '@/src/components/amenities/AmenitiesShowcase';

export { getEligibleAmenities };

interface ProjectAmenitiesProps {
  amenities: PublicProjectAmenityDto[];
}

export function ProjectAmenities({ amenities }: ProjectAmenitiesProps) {
  const eligibleAmenities = getEligibleAmenities(amenities);
  if (eligibleAmenities.length === 0) return null;

  const featuredHighlights = eligibleAmenities.filter((a) => a.isFeatured);
  const standardAmenities =
    featuredHighlights.length > 0
      ? eligibleAmenities.filter((a) => !a.isFeatured)
      : eligibleAmenities;

  return (
    <AmenitiesShowcase
      sectionId="amenities"
      headingId="project-amenities-heading"
      title="Features & Curated Amenities"
      subtitle="Lifestyle, wellness, and recreational amenities verified for this residential enclave."
      featuredItems={featuredHighlights}
      standardItems={standardAmenities}
      featuredHeading={
        featuredHighlights.length > 0
          ? `Key Project Highlights (${featuredHighlights.length})`
          : undefined
      }
      standardHeading={
        featuredHighlights.length > 0 && standardAmenities.length > 0
          ? `All Verified Enclave Amenities (${standardAmenities.length})`
          : undefined
      }
      initialStandardCount={6}
      accentTone="coral"
      surfaceVariant="section"
    />
  );
}
