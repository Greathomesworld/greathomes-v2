export type CustomerWorkspaceTabId =
  | 'overview'
  | 'intent'
  | 'timeline'
  | 'enquiries'
  | 'shortlists'
  | 'location';

export const CUSTOMER_WORKSPACE_TABS: Array<{
  id: CustomerWorkspaceTabId;
  label: string;
}> = [
  { id: 'overview', label: 'Overview & NBA' },
  { id: 'intent', label: 'Buying Intent & Interests' },
  { id: 'timeline', label: 'Unified Timeline' },
  { id: 'enquiries', label: 'Enquiries & Site Visits' },
  { id: 'shortlists', label: 'Shortlists, Watches & Views' },
  { id: 'location', label: 'Location, Sessions & Attribution' },
];

export function formatIndianPrice(amount?: number | null): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '—';
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(1).replace(/\.0$/, '')} L`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export const AREA_BASIS_OPTIONS: Array<{
  value: 'CARPET' | 'BUILT_UP' | 'SUPER_BUILT_UP';
  label: string;
}> = [
  { value: 'CARPET', label: 'Carpet Area' },
  { value: 'BUILT_UP', label: 'Built-Up Area' },
  { value: 'SUPER_BUILT_UP', label: 'Super Built-Up Area' },
];

export function formatAreaBasisLabel(basis?: string | null): string {
  if (!basis) return 'Unspecified Basis';
  if (basis === 'CARPET') return 'Carpet Area';
  if (basis === 'BUILT_UP') return 'Built-Up Area';
  if (basis === 'SUPER_BUILT_UP') return 'Super Built-Up Area';
  return basis.replace(/_/g, ' ');
}

export function formatInterestTypeLabel(type?: string | null): string {
  if (!type) return 'Other';
  return type
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSourceTypeLabel(sourceType?: string | null): string {
  if (sourceType === 'BROWSER_GPS') return 'Browser GPS';
  if (sourceType === 'IP_EDGE') return 'Edge IP Geo';
  if (sourceType === 'IP_FALLBACK') return 'Local IP Geo';
  if (sourceType === 'MANUAL_SELECTION') return 'Manual Selection';
  return sourceType || 'Unknown';
}
