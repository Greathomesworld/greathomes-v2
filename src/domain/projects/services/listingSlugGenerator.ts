import { formatBhkNumber, type ConfigurationTypology } from '../typology';

export async function generateNewListingSlug(params: {
  projectName?: string | null;
  projectSlug?: string | null;
  locationName?: string | null;
  locationSlug?: string | null;
  bedroomCount?: number | null;
  propertyType?: string | null;
  typology?: ConfigurationTypology | string | null;
  plotArea?: number | null;
  listingType: 'resale' | 'rental';
  checkExists: (slug: string) => Promise<boolean>;
}): Promise<string> {
  const baseSource =
    params.projectSlug ||
    (params.projectName ? params.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : null) ||
    params.locationSlug ||
    (params.locationName ? params.locationName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : null) ||
    'residence';

  const propTypeUpper = (params.propertyType || '').toUpperCase();
  const typologyUpper = (params.typology || '').toUpperCase();
  const formattedBhk = formatBhkNumber(params.bedroomCount);
  const bhkSlugToken = formattedBhk ? formattedBhk.replace(/\./g, '-') : null;

  const unitPart =
    propTypeUpper === 'PLOT'
      ? params.plotArea && params.plotArea > 0
        ? `plot-${Math.round(params.plotArea)}sqft`
        : 'plot'
      : typologyUpper === 'STUDIO'
      ? 'studio'
      : propTypeUpper === 'INDEPENDENT_HOUSE'
      ? `${bhkSlugToken ? `${bhkSlugToken}bhk-` : ''}house`
      : `${bhkSlugToken || '1'}bhk`;
  const typePart = params.listingType === 'resale' ? 'resale' : 'rental';

  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = Math.random().toString(36).substring(2, 7);
    const candidate = `${baseSource}-${unitPart}-${typePart}-${suffix}`.toLowerCase();
    const exists = await params.checkExists(candidate);
    if (!exists) {
      return candidate;
    }
  }

  const fallbackSuffix = Date.now().toString(36).substring(4).toLowerCase();
  return `${baseSource}-${unitPart}-${typePart}-${fallbackSuffix}`.toLowerCase();
}
