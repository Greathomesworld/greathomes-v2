import type { LucideIcon } from 'lucide-react';
import {
  AMENITY_ICON_COMPONENTS,
  getLucideIconByKey,
} from '@/src/components/amenities/amenityIconRegistry';
import { normalizeAmenityIconKey } from '@/src/domain/amenities/amenityTaxonomy';

export interface AmenityVisualToken {
  icon: LucideIcon;
  circleGradient: string;
  circleShadow: string;
  iconColor: string;
  categoryLabel: string | null;
}

export const FEATURED_CARD_STYLES = {
  cardSurface:
    'bg-gradient-to-br from-amber-50/85 via-white to-orange-50/55 border-amber-200/80 hover:border-amber-300/90 shadow-[0_2px_12px_-4px_rgba(232,93,63,0.10)] hover:shadow-[0_8px_20px_-8px_rgba(232,93,63,0.18)]',
  circleGradient: 'bg-gradient-to-br from-amber-400 via-orange-500 to-[#E85D3F]',
  circleShadow: 'shadow-[0_6px_16px_-4px_rgba(232,93,63,0.42)] ring-2 ring-white/80',
  iconColor: 'text-white',
  categoryText: 'text-[#C84B2E]',
  badgeSurface: 'bg-amber-100/95 border-amber-200/90 text-amber-800',
  washSurface: 'bg-gradient-to-tl from-amber-200/35 via-orange-100/20 to-transparent',
} as const;

type StandardPaletteKey = 'sage' | 'sky' | 'cobalt' | 'indigo' | 'teal' | 'warmNeutral';

const STANDARD_PALETTES: Record<
  StandardPaletteKey,
  { circleGradient: string; circleShadow: string; iconColor: string }
> = {
  sage: {
    circleGradient: 'bg-gradient-to-br from-[#68B684] via-emerald-500 to-emerald-600',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(16,185,129,0.36)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
  sky: {
    circleGradient: 'bg-gradient-to-br from-sky-400 via-sky-500 to-cyan-600',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(14,165,233,0.36)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
  cobalt: {
    circleGradient: 'bg-gradient-to-br from-sky-500 via-blue-500 to-indigo-600',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(59,130,246,0.36)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
  indigo: {
    circleGradient: 'bg-gradient-to-br from-indigo-400 via-indigo-500 to-indigo-700',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(99,102,241,0.34)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
  teal: {
    circleGradient: 'bg-gradient-to-br from-teal-400 via-teal-500 to-emerald-600',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(20,184,166,0.36)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
  warmNeutral: {
    circleGradient: 'bg-gradient-to-br from-[#B59B7C] via-[#967D60] to-[#745F48]',
    circleShadow: 'shadow-[0_6px_14px_-4px_rgba(116,95,72,0.34)] ring-2 ring-white/85',
    iconColor: 'text-white',
  },
};

function resolveIconByKeyword(text: string): LucideIcon | null {
  const lower = text.toLowerCase();

  // High-precision disambiguation guards first (prevents false substring matches)
  if (lower.includes('billiard') || lower.includes('snooker') || lower.includes('bowling') || lower.includes('table tennis')) {
    return AMENITY_ICON_COMPONENTS['circle-dot'];
  }
  if (lower.includes('carrom') || lower.includes('chess') || /\bcards?\b/.test(lower) || lower.includes('board game')) {
    return AMENITY_ICON_COMPONENTS['dices'];
  }
  if (lower.includes('daycare') || lower.includes('elderly') || lower.includes('senior')) {
    return AMENITY_ICON_COMPONENTS['heart-handshake'];
  }
  if (lower.includes('nursing') || lower.includes('toddler') || lower.includes('creche') || lower.includes('sandpit') || lower.includes('trampoline')) {
    return AMENITY_ICON_COMPONENTS['baby'];
  }
  if (lower.includes('sunken') || lower.includes('sit-out') || lower.includes('waiting lounge')) {
    return AMENITY_ICON_COMPONENTS['armchair'];
  }
  if (lower.includes('pet') || lower.includes('dog')) {
    return AMENITY_ICON_COMPONENTS['paw-print'];
  }
  if (lower.includes('co-working') || lower.includes('coworking')) {
    return AMENITY_ICON_COMPONENTS['laptop'];
  }
  if (lower.includes('jacuzzi') || lower.includes('hydrotherapy')) {
    return AMENITY_ICON_COMPONENTS['bath'];
  }
  if (lower.includes('steam') || lower.includes('sauna') || lower.includes('temperature')) {
    return AMENITY_ICON_COMPONENTS['thermometer'];
  }
  if (lower.includes('swim') || /\bpool\b/.test(lower) || lower.includes('splash') || lower.includes('aqua')) {
    return AMENITY_ICON_COMPONENTS['waves'];
  }
  if (lower.includes('gym') || lower.includes('fitness') || lower.includes('crossfit') || lower.includes('calisthenics')) {
    return AMENITY_ICON_COMPONENTS['dumbbell'];
  }
  if (lower.includes('yoga') || lower.includes('pilates') || lower.includes('aerobics') || lower.includes('zumba')) {
    return AMENITY_ICON_COMPONENTS['activity'];
  }
  if (lower.includes('cycl') || lower.includes('bicycle') || lower.includes('bike')) {
    return AMENITY_ICON_COMPONENTS['bike'];
  }
  if (lower.includes('jog') || lower.includes('walk') || lower.includes('acupressure') || lower.includes('pathway')) {
    return AMENITY_ICON_COMPONENTS['footprints'];
  }
  if (lower.includes('ev charging') || /\bev\b/.test(lower)) {
    return AMENITY_ICON_COMPONENTS['battery-charging'];
  }
  if (lower.includes('parking') || lower.includes('garage') || lower.includes('car wash') || lower.includes('anpr')) {
    return AMENITY_ICON_COMPONENTS['car'];
  }
  if (lower.includes('cctv') || lower.includes('surveillance')) {
    return AMENITY_ICON_COMPONENTS['cctv'];
  }
  if (lower.includes('biometric')) {
    return AMENITY_ICON_COMPONENTS['fingerprint'];
  }
  if (lower.includes('fire') || lower.includes('bonfire') || lower.includes('barbeque') || lower.includes('gas')) {
    return AMENITY_ICON_COMPONENTS['flame'];
  }
  if (lower.includes('intercom') || lower.includes('door phone')) {
    return AMENITY_ICON_COMPONENTS['phone'];
  }
  if (lower.includes('security') || lower.includes('guard') || lower.includes('gated')) {
    return AMENITY_ICON_COMPONENTS['shield-check'];
  }
  if (lower.includes('lift') || lower.includes('elevator')) {
    return AMENITY_ICON_COMPONENTS['arrow-up-down'];
  }
  if (lower.includes('power') || lower.includes('backup') || lower.includes('generator')) {
    return AMENITY_ICON_COMPONENTS['zap'];
  }
  if (lower.includes('solar')) {
    return AMENITY_ICON_COMPONENTS['sun'];
  }
  if (lower.includes('rainwater') || lower.includes('greywater') || lower.includes('water treatment')) {
    return AMENITY_ICON_COMPONENTS['droplets'];
  }
  if (lower.includes('sewage') || lower.includes('waste') || lower.includes('compost')) {
    return AMENITY_ICON_COMPONENTS['recycle'];
  }
  if (lower.includes('wifi') || lower.includes('wi-fi') || lower.includes('broadband')) {
    return AMENITY_ICON_COMPONENTS['wifi'];
  }
  if (lower.includes('garden') || /\bparks?\b/.test(lower) || lower.includes('landscape') || lower.includes('lawn')) {
    return AMENITY_ICON_COMPONENTS['trees'];
  }
  if (lower.includes('club') || lower.includes('banquet') || lower.includes('hall')) {
    return AMENITY_ICON_COMPONENTS['building-2'];
  }
  if (lower.includes('library') || lower.includes('reading') || lower.includes('study')) {
    return AMENITY_ICON_COMPONENTS['book-open'];
  }
  if (lower.includes('theatre') || lower.includes('theater') || lower.includes('cinema')) {
    return AMENITY_ICON_COMPONENTS['film'];
  }
  if (lower.includes('coffee') || lower.includes('cafe')) {
    return AMENITY_ICON_COMPONENTS['coffee'];
  }
  if (lower.includes('play') || lower.includes('kid') || lower.includes('child')) {
    return AMENITY_ICON_COMPONENTS['baby'];
  }
  if (lower.includes('game') || lower.includes('esports') || lower.includes('arcade')) {
    return AMENITY_ICON_COMPONENTS['gamepad-2'];
  }
  if (lower.includes('spa') || lower.includes('massage') || lower.includes('salon') || lower.includes('luxury')) {
    return AMENITY_ICON_COMPONENTS['sparkles'];
  }
  return null;
}

function resolveIconByCategory(category?: string | null): LucideIcon | null {
  if (!category) return null;
  const upper = category.toUpperCase().trim();
  switch (upper) {
    case 'FITNESS':
    case 'SPORTS':
      return AMENITY_ICON_COMPONENTS['dumbbell'];
    case 'WELLNESS':
      return AMENITY_ICON_COMPONENTS['waves'];
    case 'OUTDOOR':
      return AMENITY_ICON_COMPONENTS['trees'];
    case 'ECO':
      return AMENITY_ICON_COMPONENTS['leaf'];
    case 'SECURITY':
    case 'SAFETY':
      return AMENITY_ICON_COMPONENTS['shield-check'];
    case 'CLUBHOUSE':
    case 'COMMUNITY':
    case 'LIFESTYLE':
      return AMENITY_ICON_COMPONENTS['building-2'];
    case 'INDOOR':
    case 'RECREATION':
      return AMENITY_ICON_COMPONENTS['gamepad-2'];
    case 'PARKING':
      return AMENITY_ICON_COMPONENTS['car'];
    default:
      return null;
  }
}

export function resolveAmenityIcon(item: {
  icon?: string | null;
  slug?: string | null;
  name: string;
  category?: string | null;
  isFeatured?: boolean;
}): LucideIcon {
  if (item.icon) {
    const normalized = normalizeAmenityIconKey(item.icon);
    if (normalized && normalized !== 'check-circle-2') {
      const explicitIcon = getLucideIconByKey(normalized);
      if (explicitIcon) return explicitIcon;
    }
  }

  const fromNameOrSlug = resolveIconByKeyword(`${item.name} ${item.slug || ''}`);
  if (fromNameOrSlug) return fromNameOrSlug;

  if (item.icon) {
    const fallbackExplicit = getLucideIconByKey(item.icon);
    if (fallbackExplicit) return fallbackExplicit;
  }

  const fromCategory = resolveIconByCategory(item.category);
  if (fromCategory) return fromCategory;

  return item.isFeatured ? AMENITY_ICON_COMPONENTS['sparkles'] : AMENITY_ICON_COMPONENTS['check-circle-2'];
}

function resolveStandardPaletteKey(item: {
  category?: string | null;
  name: string;
  slug?: string | null;
  icon?: string | null;
}): StandardPaletteKey {
  const cat = (item.category || '').toUpperCase().trim();

  if (cat === 'OUTDOOR' || cat === 'ECO') return 'sage';
  if (cat === 'WELLNESS') return 'sky';
  if (cat === 'FITNESS' || cat === 'SPORTS') return 'cobalt';
  if (cat === 'COMMUNITY' || cat === 'CLUBHOUSE' || cat === 'INDOOR' || cat === 'LIFESTYLE' || cat === 'RECREATION') {
    return 'indigo';
  }
  if (cat === 'SECURITY' || cat === 'SAFETY') return 'teal';
  if (cat === 'PARKING' || cat === 'UTILITY' || cat === 'CONVENIENCE' || cat === 'ACCESS' || cat === 'ESSENTIAL') {
    return 'warmNeutral';
  }

  // Smart semantic fallback for GENERAL or uncategorized amenities
  const probe = `${item.name} ${item.slug || ''} ${item.icon || ''}`.toLowerCase();
  if (
    probe.includes('parking') ||
    probe.includes('garage') ||
    probe.includes('power') ||
    probe.includes('backup') ||
    probe.includes('elevator') ||
    probe.includes('lift')
  ) {
    return 'warmNeutral';
  }
  if (
    probe.includes('garden') ||
    /\bparks?\b/.test(probe) ||
    probe.includes('eco') ||
    probe.includes('rainwater') ||
    probe.includes('solar')
  ) {
    return 'sage';
  }
  if (probe.includes('pool') || probe.includes('swim') || probe.includes('spa')) {
    return 'sky';
  }
  if (probe.includes('gym') || probe.includes('fitness') || probe.includes('jog') || probe.includes('sport')) {
    return 'cobalt';
  }
  if (probe.includes('security') || probe.includes('cctv') || probe.includes('intercom') || probe.includes('fire')) {
    return 'teal';
  }
  if (probe.includes('club') || probe.includes('lounge') || probe.includes('play') || probe.includes('game') || probe.includes('wifi')) {
    return 'indigo';
  }

  return 'warmNeutral';
}

export function formatAmenityCategoryLabel(category?: string | null): string | null {
  if (!category) return null;
  const trimmed = category.trim();
  if (!trimmed) return null;
  return trimmed.replace(/[_-]+/g, ' ');
}

export function resolveAmenityVisual(item: {
  icon?: string | null;
  slug?: string | null;
  name: string;
  category?: string | null;
  isFeatured?: boolean;
}): AmenityVisualToken {
  const icon = resolveAmenityIcon(item);
  const categoryLabel = formatAmenityCategoryLabel(item.category);

  if (item.isFeatured) {
    return {
      icon,
      circleGradient: FEATURED_CARD_STYLES.circleGradient,
      circleShadow: FEATURED_CARD_STYLES.circleShadow,
      iconColor: FEATURED_CARD_STYLES.iconColor,
      categoryLabel,
    };
  }

  const paletteKey = resolveStandardPaletteKey(item);
  const palette = STANDARD_PALETTES[paletteKey];

  return {
    icon,
    circleGradient: palette.circleGradient,
    circleShadow: palette.circleShadow,
    iconColor: palette.iconColor,
    categoryLabel,
  };
}
