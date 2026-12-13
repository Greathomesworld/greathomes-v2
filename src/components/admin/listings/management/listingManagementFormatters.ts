import { formatIndianPrice } from '@/src/components/discovery/formatters';
import type {
  AdminListingListItemDto,
  AdminListingMode,
  AdminListingTableFilterState,
} from '@/src/domain/projects/adminListingListContract';
import {
  formatBhkAndConfig,
  formatEnumLabel,
  resolveListingDetailHeadline,
} from '../listingDetailFormatters';

export interface ActiveFilterChip {
  key: keyof AdminListingTableFilterState | 'priceRange';
  label: string;
  valueLabel: string;
}

export function formatAdminRowHeadline(item: AdminListingListItemDto): string {
  const resolved = resolveListingDetailHeadline(
    {
      headline: item.headline,
      propertyType: item.propertyType,
      typology: item.typology,
      bedroomCount: item.bedroomCount,
      configuration: item.configuration,
      plotArea: item.plotArea,
      project: item.project ? { name: item.project.name } : null,
      customProjectDisplay: item.customProjectDisplay,
    } as any,
    item.listingKind
  );
  return resolved.primaryHeadline;
}

export function formatAdminRowTypeAndConfig(item: AdminListingListItemDto): {
  typeSummary: string;
  configText: string | null;
} {
  const propLabel = formatEnumLabel(item.propertyType);
  const typoLabel = formatEnumLabel(item.typology);
  const typeSummary =
    item.typology && item.typology !== item.propertyType
      ? `${propLabel} · ${typoLabel}`
      : propLabel;

  const bhkInfo = formatBhkAndConfig({
    propertyType: item.propertyType,
    typology: item.typology,
    bedroomCount: item.bedroomCount,
    configuration: item.configuration,
  } as any);

  if (!bhkInfo.applicable) {
    return {
      typeSummary,
      configText: item.propertyType === 'PLOT' ? 'Land / Plot' : null,
    };
  }

  return {
    typeSummary,
    configText: bhkInfo.combined && bhkInfo.combined !== 'Not specified' ? bhkInfo.combined : null,
  };
}

export function formatAdminRowArea(item: AdminListingListItemDto): {
  primary: string;
  sublabel: string | null;
} {
  const fmt = (n: number) => `${n.toLocaleString('en-IN')} sq.ft.`;

  if (item.propertyType === 'PLOT') {
    if (typeof item.plotArea === 'number' && item.plotArea > 0) {
      return { primary: fmt(item.plotArea), sublabel: 'Plot Area' };
    }
    return { primary: '—', sublabel: 'Plot Area missing' };
  }

  if (typeof item.carpetArea === 'number' && item.carpetArea > 0) {
    return { primary: fmt(item.carpetArea), sublabel: 'Carpet' };
  }
  if (typeof item.builtUpArea === 'number' && item.builtUpArea > 0) {
    return { primary: fmt(item.builtUpArea), sublabel: 'Built-up' };
  }
  if (typeof item.superBuiltUpArea === 'number' && item.superBuiltUpArea > 0) {
    return { primary: fmt(item.superBuiltUpArea), sublabel: 'Super Built-up' };
  }
  if (typeof item.plotArea === 'number' && item.plotArea > 0) {
    return { primary: fmt(item.plotArea), sublabel: 'Plot Area' };
  }

  return { primary: '—', sublabel: null };
}

export function formatAdminRowCommercial(item: AdminListingListItemDto): {
  primary: string;
  secondary: string | null;
} {
  if (item.listingKind === 'RESALE') {
    const primary =
      typeof item.askingPrice === 'number' && Number.isFinite(item.askingPrice)
        ? item.askingPrice === 0
          ? '₹0'
          : formatIndianPrice(item.askingPrice)
        : '—';
    return {
      primary,
      secondary: item.possession ? formatEnumLabel(item.possession) : null,
    };
  }

  const primary =
    typeof item.monthlyRent === 'number' && Number.isFinite(item.monthlyRent)
      ? item.monthlyRent === 0
        ? '₹0 / mo'
        : `${formatIndianPrice(item.monthlyRent)} / mo`
      : '—';

  let secondary: string | null = null;
  if (typeof item.securityDeposit === 'number' && Number.isFinite(item.securityDeposit)) {
    secondary =
      item.securityDeposit === 0
        ? 'Deposit: ₹0'
        : `Deposit: ${formatIndianPrice(item.securityDeposit)}`;
  } else if (typeof item.maintenance === 'number' && Number.isFinite(item.maintenance)) {
    secondary =
      item.maintenance === 0
        ? 'Maint: ₹0/mo'
        : `Maint: ${formatIndianPrice(item.maintenance)}/mo`;
  }

  return { primary, secondary };
}

export function formatShortListingId(id: string): string {
  if (!id) return '—';
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

export function formatCompactAdminDate(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatLifecycleActionLabel(
  targetStatus: string,
  mode: AdminListingMode
): string {
  switch (targetStatus) {
    case 'SUBMITTED':
      return 'Submit for Review';
    case 'UNDER_REVIEW':
      return 'Move to Under Review';
    case 'APPROVED':
      return 'Approve Listing';
    case 'PUBLISHED':
      return 'Publish Live';
    case 'PAUSED':
      return 'Pause Listing';
    case 'SOLD_RENTED':
      return mode === 'RESALE' ? 'Mark as Sold' : 'Mark as Rented';
    case 'ARCHIVED':
      return 'Archive Listing';
    case 'DRAFT':
      return 'Return to Draft';
    default:
      return formatEnumLabel(targetStatus);
  }
}

export function getActiveFilterChips(
  state: AdminListingTableFilterState,
  mode: AdminListingMode,
  lookups: {
    locations: Array<{ id: string; name: string }>;
    projects: Array<{ id: string; name: string }>;
  }
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  if (state.search.trim()) {
    chips.push({ key: 'search', label: 'Search', valueLabel: `“${state.search.trim()}”` });
  }
  if (state.lifecycleStatus !== 'ALL') {
    chips.push({
      key: 'lifecycleStatus',
      label: 'Status',
      valueLabel:
        state.lifecycleStatus === 'SOLD_RENTED'
          ? mode === 'RESALE'
            ? 'Sold'
            : 'Rented'
          : formatEnumLabel(state.lifecycleStatus),
    });
  }
  if (state.verificationStatus !== 'ALL') {
    chips.push({
      key: 'verificationStatus',
      label: 'Verification',
      valueLabel: formatEnumLabel(state.verificationStatus),
    });
  }
  if (state.propertyType !== 'ALL') {
    chips.push({
      key: 'propertyType',
      label: 'Property Type',
      valueLabel: formatEnumLabel(state.propertyType),
    });
  }
  if (state.typology !== 'ALL') {
    chips.push({
      key: 'typology',
      label: 'Typology',
      valueLabel: formatEnumLabel(state.typology),
    });
  }
  if (state.bhk !== 'ALL') {
    chips.push({
      key: 'bhk',
      label: 'BHK',
      valueLabel: state.bhk === '5+' ? '5+ BHK' : `${state.bhk} BHK`,
    });
  }
  if (state.furnishing !== 'ALL') {
    chips.push({
      key: 'furnishing',
      label: 'Furnishing',
      valueLabel: formatEnumLabel(state.furnishing),
    });
  }
  if (state.listingPartyType !== 'ALL') {
    chips.push({
      key: 'listingPartyType',
      label: 'Party',
      valueLabel: state.listingPartyType === 'OWNER' ? 'Owner Listed' : 'Listing Partner',
    });
  }
  if (state.locationId !== 'ALL') {
    const loc = lookups.locations.find((l) => l.id === state.locationId);
    chips.push({
      key: 'locationId',
      label: 'Locality',
      valueLabel: loc ? loc.name : state.locationId,
    });
  }
  if (state.projectId !== 'ALL') {
    const proj = lookups.projects.find((p) => p.id === state.projectId);
    chips.push({
      key: 'projectId',
      label: 'Project',
      valueLabel: proj ? proj.name : state.projectId,
    });
  }
  if (state.projectLink !== 'ALL') {
    chips.push({
      key: 'projectLink',
      label: 'Linkage',
      valueLabel: state.projectLink === 'LINKED' ? 'Linked to Project' : 'Standalone',
    });
  }
  if (state.minAmount.trim() !== '' || state.maxAmount.trim() !== '') {
    const minNum = Number(state.minAmount);
    const maxNum = Number(state.maxAmount);
    const minText =
      state.minAmount.trim() !== '' && Number.isFinite(minNum)
        ? formatIndianPrice(minNum)
        : 'Any';
    const maxText =
      state.maxAmount.trim() !== '' && Number.isFinite(maxNum)
        ? formatIndianPrice(maxNum)
        : 'Any';
    chips.push({
      key: 'priceRange',
      label: mode === 'RESALE' ? 'Price' : 'Rent',
      valueLabel: `${minText} – ${maxText}`,
    });
  }

  return chips;
}
