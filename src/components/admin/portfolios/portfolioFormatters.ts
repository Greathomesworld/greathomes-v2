import type {
  PortfolioItemType,
  PortfolioRecommendationTier,
  PortfolioStatus,
  PortfolioTransactionIntent,
} from '@/src/domain/portfolios/entities/portfolioEntities';
import type { PortfolioHistoryCategory } from '@/src/domain/portfolios/dto/portfolioDto';

export const PORTFOLIO_CAPABLE_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'SALES_MANAGER',
  'SALES_EXECUTIVE',
  'SALES',
]);

export const PROPERTY_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'APARTMENT', label: 'Apartment' },
  { value: 'FLAT', label: 'Flat' },
  { value: 'VILLA', label: 'Villa' },
  { value: 'INDEPENDENT_HOUSE', label: 'Independent House' },
  { value: 'DUPLEX', label: 'Duplex' },
  { value: 'PENTHOUSE', label: 'Penthouse' },
  { value: 'PLOT', label: 'Residential Plot' },
];

export const BEDROOM_OPTIONS = [1, 2, 3, 4, 5, 6];

export const TRANSACTION_INTENT_LABELS: Record<PortfolioTransactionIntent, string> = {
  BUY: 'Buy',
  RENT: 'Rent',
  INVEST: 'Invest',
  BOTH: 'Buy & Rent',
};

export const PORTFOLIO_STATUS_LABELS: Record<PortfolioStatus, string> = {
  DRAFT: 'Draft',
  READY: 'Ready',
  SHARED: 'Shared',
  ARCHIVED: 'Archived',
};

export const PORTFOLIO_ITEM_TYPE_LABELS: Record<PortfolioItemType, string> = {
  PROJECT: 'Project',
  RESALE_LISTING: 'Resale',
  RENTAL_LISTING: 'Rental',
};

export const RECOMMENDATION_TIER_LABELS: Record<PortfolioRecommendationTier, string> = {
  BEST_MATCH: 'Best Match',
  ALTERNATIVE: 'Alternative',
};

export const PROJECT_STAGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'NEW_LAUNCH', label: 'New Launch' },
  { value: 'UNDER_CONSTRUCTION', label: 'Under Construction' },
  { value: 'READY_TO_MOVE', label: 'Ready to Move' },
  { value: 'COMPLETED', label: 'Completed' },
];

export const FURNISHING_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'UNFURNISHED', label: 'Unfurnished' },
  { value: 'SEMI_FURNISHED', label: 'Semi-Furnished' },
  { value: 'FULLY_FURNISHED', label: 'Fully Furnished' },
];

export const HISTORY_CATEGORY_LABELS: Record<PortfolioHistoryCategory | 'ALL', string> = {
  ALL: 'All Activity',
  PORTFOLIO: 'Portfolio',
  CLIENT: 'Client',
  VERSION: 'Version',
  SHARING: 'Sharing',
};

export function formatInrCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10000000) {
    const cr = abs / 10000000;
    const formatted = Number.isInteger(cr) ? cr.toFixed(0) : cr.toFixed(2).replace(/\.?0+$/, '');
    return `${sign}₹${formatted} Cr`;
  }
  if (abs >= 100000) {
    const lakh = abs / 100000;
    const formatted = Number.isInteger(lakh) ? lakh.toFixed(0) : lakh.toFixed(2).replace(/\.?0+$/, '');
    return `${sign}₹${formatted} L`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export function formatBudgetRange(
  min: number | null | undefined,
  max: number | null | undefined
): string {
  if ((min === null || min === undefined) && (max === null || max === undefined)) {
    return 'Budget flexible';
  }
  if (min !== null && min !== undefined && max !== null && max !== undefined) {
    if (min === max) return formatInrCurrency(min);
    return `${formatInrCurrency(min)} – ${formatInrCurrency(max)}`;
  }
  if (min !== null && min !== undefined) {
    return `From ${formatInrCurrency(min)}`;
  }
  return `Up to ${formatInrCurrency(max)}`;
}

export function formatPortfolioDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatPortfolioDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizePhoneLast10(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function formatPropertyTypeLabel(value: string): string {
  const found = PROPERTY_TYPE_OPTIONS.find((opt) => opt.value === value);
  return found ? found.label : value.replace(/_/g, ' ');
}

export function formatProjectStageLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const found = PROJECT_STAGE_OPTIONS.find((opt) => opt.value === value);
  return found ? found.label : value.replace(/_/g, ' ');
}

export function formatFurnishingLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const found = FURNISHING_OPTIONS.find((opt) => opt.value === value);
  return found ? found.label : value.replace(/_/g, ' ');
}
