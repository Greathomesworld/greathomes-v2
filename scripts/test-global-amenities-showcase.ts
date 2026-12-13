import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProjectAmenities, getEligibleAmenities } from '@/src/components/projects/ProjectAmenities';
import { PropertyAmenitiesSection } from '@/src/components/properties/detail/PropertyAmenitiesSection';
import { resolveAmenityVisual, FEATURED_CARD_STYLES } from '@/src/components/amenities/amenityIcons';
import { PublicProjectAmenityDto } from '@/src/domain/projects/dto/projectDto';
import {
  toResaleListingDetailViewModel,
  toRentalListingDetailViewModel,
} from '@/src/domain/projects/viewModels/listingDetailViewModel';

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function makeProjectAmenity(
  id: string,
  name: string,
  category: string,
  icon: string | null,
  isFeatured: boolean,
  sortOrder: number
): PublicProjectAmenityDto {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    category,
    icon,
    isFeatured,
    sortOrder,
  };
}

async function run() {
  console.log('=== GLOBAL AMENITIES SHOWCASE VERIFICATION ===');

  // 1. Icon & category gradient resolution
  const featuredVisual = resolveAmenityVisual({
    name: 'State-of-the-Art Fitness Center',
    category: 'FITNESS',
    icon: 'dumbbell',
    isFeatured: true,
  });
  assert.equal(
    featuredVisual.circleGradient,
    FEATURED_CARD_STYLES.circleGradient,
    'Featured amenities must use warm amber-orange-coral circular gradient'
  );
  assert.ok(
    featuredVisual.circleGradient.includes('from-amber-400') &&
      featuredVisual.circleGradient.includes('via-orange-500') &&
      featuredVisual.circleGradient.includes('to-[#E85D3F]'),
    'Featured circular gradient must combine amber, orange, and coral'
  );

  const outdoorVisual = resolveAmenityVisual({
    name: 'Landscaped Reflexology Gardens',
    category: 'OUTDOOR',
    icon: 'trees',
    isFeatured: false,
  });
  assert.ok(outdoorVisual.circleGradient.includes('emerald'), 'OUTDOOR must use sage/emerald gradient');

  const wellnessVisual = resolveAmenityVisual({
    name: 'Temperature-Controlled Swimming Pool',
    category: 'WELLNESS',
    icon: 'waves',
    isFeatured: false,
  });
  assert.ok(wellnessVisual.circleGradient.includes('sky'), 'WELLNESS must use sky gradient');

  const securityVisual = resolveAmenityVisual({
    name: '24x7 Security & CCTV',
    category: 'SECURITY',
    icon: 'shield-check',
    isFeatured: false,
  });
  assert.ok(securityVisual.circleGradient.includes('teal'), 'SECURITY must use teal gradient');

  const communityVisual = resolveAmenityVisual({
    name: 'Luxury Clubhouse',
    category: 'COMMUNITY',
    icon: 'building',
    isFeatured: false,
  });
  assert.ok(communityVisual.circleGradient.includes('indigo'), 'COMMUNITY must use indigo gradient');

  const utilityVisual = resolveAmenityVisual({
    name: 'Covered Visitor Parking',
    category: 'GENERAL',
    icon: 'car',
    isFeatured: false,
  });
  assert.ok(utilityVisual.circleGradient.includes('#967D60'), 'GENERAL utility must use warm neutral gradient');

  const nullIconLift = resolveAmenityVisual({
    name: 'High-Speed Elevators',
    category: 'INDOOR',
    icon: null,
  });
  assert.ok(nullIconLift.icon, 'Keyword fallback icon must resolve when icon is null');

  console.log('1. Icon & category gradient resolution: PASSED');

  // 2. ProjectAmenities — empty state
  assert.equal(getEligibleAmenities([]).length, 0);
  const emptyHtml = renderToStaticMarkup(React.createElement(ProjectAmenities, { amenities: [] }));
  assert.equal(emptyHtml, '', 'ProjectAmenities must render nothing when empty');

  // 3. ProjectAmenities — Option B sections + 6-item cap + expansion toggle
  const tenAmenities: PublicProjectAmenityDto[] = [
    makeProjectAmenity('f1', 'State-of-the-Art Fitness Center', 'FITNESS', 'dumbbell', true, 1),
    makeProjectAmenity('f2', 'Temperature-Controlled Infinity Swimming Pool', 'WELLNESS', 'waves', true, 2),
    makeProjectAmenity('s1', 'Luxury Clubhouse', 'COMMUNITY', 'building', false, 3),
    makeProjectAmenity('s2', 'Landscaped Reflexology Gardens', 'OUTDOOR', 'trees', false, 4),
    makeProjectAmenity('s3', "Children's Play Area", 'OUTDOOR', 'baby', false, 5),
    makeProjectAmenity('s4', 'Jogging & Cycling Track', 'FITNESS', 'footprints', false, 6),
    makeProjectAmenity('s5', 'Covered Multi-Level Parking', 'GENERAL', 'car', false, 7),
    makeProjectAmenity('s6', '24x7 Security & CCTV Surveillance', 'SECURITY', 'shield-check', false, 8),
    makeProjectAmenity('s7', 'Rainwater Harvesting System', 'ECO', 'droplets', false, 9),
    makeProjectAmenity('s8', 'Rooftop Solar Power Backup', 'ECO', 'sun', false, 10),
  ];

  const projectHtml = renderToStaticMarkup(
    React.createElement(ProjectAmenities, { amenities: tenAmenities })
  );

  assert.ok(projectHtml.includes('id="amenities"'), 'Must preserve #amenities anchor');
  assert.ok(projectHtml.includes('Key Project Highlights (2)'), 'Must preserve Key Project Highlights heading');
  assert.ok(
    projectHtml.includes('All Verified Enclave Amenities (8)'),
    'Must preserve All Verified Enclave Amenities heading with standard count'
  );
  assert.equal(
    countOccurrences(projectHtml, 'State-of-the-Art Fitness Center'),
    1,
    'Featured item must appear exactly once and never be duplicated into standard list'
  );
  assert.ok(projectHtml.includes('Showing 6 of 8'), 'Must display Showing 6 of 8 count indicator');
  assert.ok(projectHtml.includes('Show all 8 amenities'), 'Must render Show all 8 amenities button');
  assert.ok(projectHtml.includes('aria-expanded="false"'), 'Toggle button must expose aria-expanded="false"');
  assert.ok(projectHtml.includes('aria-controls="amenities-standard-grid-'), 'Toggle button must reference grid via aria-controls');
  assert.ok(projectHtml.includes('Rainwater Harvesting System'), 'Overflow amenity must remain in SSR HTML');
  assert.ok(projectHtml.includes('hidden=""'), 'Overflow amenity cards must have hidden attribute initially');
  assert.ok(projectHtml.includes('grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3'), 'Responsive 2-col mobile / 1-col narrow / 3-col desktop grid');
  assert.ok(!projectHtml.includes('<h4'), 'Heading hierarchy must not skip to h4');
  assert.ok(projectHtml.includes('<h2') && projectHtml.includes('<h3'), 'Heading hierarchy must use h2 -> h3');

  // 4. ProjectAmenities — <= 6 standard items should NOT show toggle button
  const smallHtml = renderToStaticMarkup(
    React.createElement(ProjectAmenities, { amenities: tenAmenities.slice(0, 6) })
  );
  assert.ok(!smallHtml.includes('Show all'), 'Must not render Show all toggle when <= 6 standard items');

  console.log('2. ProjectAmenities (Option B, 6-item cap, a11y, SSR): PASSED');

  // 5. PropertyAmenitiesSection — RESALE fallback (single DOM, 6 fallback items when projectName present)
  const resaleFallbackHtml = renderToStaticMarkup(
    React.createElement(PropertyAmenitiesSection, {
      amenities: [],
      mode: 'RESALE',
      projectName: 'Merlin Rise',
    })
  );
  assert.ok(resaleFallbackHtml.includes('id="amenities"'), 'Resale must preserve #amenities anchor');
  assert.ok(resaleFallbackHtml.includes('text-[#E85D3F]'), 'Resale must preserve coral accent');
  assert.equal(
    countOccurrences(resaleFallbackHtml, '>24x7 Security<'),
    1,
    'Single-DOM grid must render each amenity exactly once (no duplicate mobile/desktop DOM)'
  );
  assert.equal(
    countOccurrences(resaleFallbackHtml, '>Fitness Center<'),
    1,
    '6th fallback amenity must be rendered cleanly'
  );
  assert.ok(!resaleFallbackHtml.includes('Show all'), '6 fallback items must not trigger Show all toggle');

  // 6. PropertyAmenitiesSection — RENTAL with 8 amenities (emerald accent + Show All toggle)
  const rentalAmenities = tenAmenities.slice(2).map((a) => ({
    id: a.id,
    name: a.name,
    slug: a.slug,
    category: a.category,
    icon: a.icon,
  }));
  const rentalHtml = renderToStaticMarkup(
    React.createElement(PropertyAmenitiesSection, {
      amenities: rentalAmenities,
      mode: 'RENTAL',
      projectName: 'Siddha Serena',
    })
  );
  assert.ok(rentalHtml.includes('text-[#218C5A]'), 'Rental must preserve emerald accent');
  assert.ok(rentalHtml.includes('8 Amenities'), 'Rental must show amenity count badge');
  assert.ok(rentalHtml.includes('Showing 6 of 8'), 'Rental must show 6 of 8 initially');
  assert.ok(rentalHtml.includes('Show all 8 amenities'), 'Rental must render Show all button');
  assert.ok(rentalHtml.includes('border-[#218C5A]/45'), 'Rental toggle button must use emerald accent');
  assert.ok(!rentalHtml.includes('<h4'), 'Rental heading hierarchy must not skip to h4');

  console.log('3. PropertyAmenitiesSection (Resale/Rental tones, single DOM, fallback, toggle): PASSED');

  // 7. Resale & Rental DTO -> ViewModel DB icon passthrough
  const resaleVm = toResaleListingDetailViewModel({
    id: 'r1',
    slug: 'test-resale',
    projectId: null,
    project: null,
    location: { id: 'l1', name: 'New Town', slug: 'new-town', type: 'AREA' },
    propertyType: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1200,
    builtUpArea: 1450,
    superBuiltUpArea: 1650,
    plotArea: null,
    askingPrice: 9500000,
    priceNegotiable: false,
    furnishing: 'SEMI_FURNISHED',
    facing: 'SOUTH',
    floorCategory: 'MID',
    possession: 'READY_TO_MOVE',
    propertyAgeYears: 2,
    ownershipType: 'FREEHOLD',
    description: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: null,
    amenities: [
      { id: 'a1', name: 'Swimming Pool', slug: 'swimming-pool', category: 'WELLNESS', icon: 'waves' },
    ],
    media: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as any);
  assert.equal(resaleVm.amenities[0].icon, 'waves', 'Resale VM must preserve DB icon');
  assert.equal(resaleVm.amenities[0].slug, 'swimming-pool', 'Resale VM must preserve DB slug');

  const rentalVm = toRentalListingDetailViewModel({
    id: 'rn1',
    slug: 'test-rental',
    projectId: null,
    project: null,
    location: { id: 'l1', name: 'New Town', slug: 'new-town', type: 'AREA' },
    propertyType: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1200,
    builtUpArea: 1450,
    superBuiltUpArea: 1650,
    plotArea: null,
    monthlyRent: 35000,
    maintenance: 4000,
    securityDeposit: 70000,
    furnishing: 'FULLY_FURNISHED',
    facing: 'EAST',
    floorCategory: 'HIGH',
    possession: 'READY_TO_MOVE',
    availabilityDate: null,
    leaseDuration: '11 Months',
    noticePeriod: '1 Month',
    description: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: null,
    amenities: [
      {
        id: 'a2',
        name: 'State-of-the-Art Fitness Center',
        slug: 'fitness-center',
        category: 'FITNESS',
        icon: 'dumbbell',
      },
    ],
    media: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as any);
  assert.equal(rentalVm.amenities[0].icon, 'dumbbell', 'Rental VM must preserve DB icon');
  assert.equal(rentalVm.amenities[0].slug, 'fitness-center', 'Rental VM must preserve DB slug');
  console.log('4. Resale & Rental DTO -> ViewModel DB icon passthrough: PASSED');

  console.log('\nALL GLOBAL AMENITIES SHOWCASE TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
