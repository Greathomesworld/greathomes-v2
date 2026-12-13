import type { LucideIcon } from 'lucide-react';
import {
  AirVent,
  Archive,
  Armchair,
  Bath,
  BatteryCharging,
  BedDouble,
  Blinds,
  ChefHat,
  Coffee,
  DoorClosed,
  Droplets,
  Fan,
  Flame,
  Footprints,
  Frame,
  Grid2x2,
  Home,
  LampDesk,
  Layers,
  LayoutGrid,
  Lightbulb,
  Lock,
  Microwave,
  Monitor,
  Package,
  PanelLeft,
  Plug,
  Refrigerator,
  ShowerHead,
  Snowflake,
  Sofa,
  Sparkles,
  SquareUser,
  Table2,
  Thermometer,
  ToggleRight,
  Tv,
  Utensils,
  Wallpaper,
  WashingMachine,
  Wind,
} from 'lucide-react';
import type { TenantFriendlyFurnishingCategoryKey } from '@/src/domain/projects/formatters/publicPropertyFormatters';

/**
 * Maps canonical furnishing icon keys (Migration 0020) to crisp Lucide icons.
 */
const ICON_KEY_MAP: Record<string, LucideIcon> = {
  'door-closed': DoorClosed,
  'bed-double': BedDouble,
  sofa: Sofa,
  utensils: Utensils,
  armchair: Armchair,
  'lamp-desk': LampDesk,
  footprints: Footprints,
  'square-user': SquareUser,
  monitor: Monitor,
  table: Table2,
  coffee: Coffee,
  archive: Archive,
  snowflake: Snowflake,
  refrigerator: Refrigerator,
  'washing-machine': WashingMachine,
  microwave: Microwave,
  tv: Tv,
  droplets: Droplets,
  sparkles: Sparkles,
  fan: Fan,
  wind: Wind,
  thermometer: Thermometer,
  lightbulb: Lightbulb,
  'toggle-right': ToggleRight,
  'battery-charging': BatteryCharging,
  lock: Lock,
  'chef-hat': ChefHat,
  'air-vent': AirVent,
  flame: Flame,
  'shower-head': ShowerHead,
  bath: Bath,
  frame: Frame,
  'grid-2x2': Grid2x2,
  layers: Layers,
  'panel-left': PanelLeft,
  blinds: Blinds,
  'layout-grid': LayoutGrid,
  wallpaper: Wallpaper,
  plug: Plug,
  home: Home,
};

const SLUG_ICON_MAP: Record<string, LucideIcon> = {
  wardrobe: DoorClosed,
  bed: BedDouble,
  sofa: Sofa,
  'dining-table': Utensils,
  chairs: Armchair,
  'study-table': LampDesk,
  'shoe-rack': Footprints,
  'dressing-table': SquareUser,
  'tv-unit': Monitor,
  'center-table': Coffee,
  'crockery-unit': Archive,
  'air-conditioner': Snowflake,
  'split-ac': Snowflake,
  refrigerator: Refrigerator,
  'washing-machine': WashingMachine,
  microwave: Microwave,
  television: Tv,
  'water-purifier': Droplets,
  dishwasher: Sparkles,
  'ceiling-fan': Fan,
  'exhaust-fan': Wind,
  geyser: Thermometer,
  'lights-and-fixtures': Lightbulb,
  'modular-switches': ToggleRight,
  'inverter-backup': BatteryCharging,
  'smart-door-lock': Lock,
  'modular-kitchen': ChefHat,
  'kitchen-chimney': AirVent,
  'built-in-hob': Flame,
  'bathroom-fittings': ShowerHead,
  'bathroom-vanity': Bath,
  'shower-enclosure': Grid2x2,
  'false-ceiling': Layers,
  curtains: PanelLeft,
  blinds: Blinds,
  'wall-panels': LayoutGrid,
  'wallpaper-accent-finish': Wallpaper,
};

const CATEGORY_FALLBACK_ICON: Record<TenantFriendlyFurnishingCategoryKey, LucideIcon> = {
  FURNITURE: Armchair,
  APPLIANCES: Plug,
  BEDROOM: BedDouble,
  KITCHEN: ChefHat,
  BATHROOM: Bath,
  OTHER: Home,
};

function resolveIconByNameKeyword(name: string): LucideIcon | null {
  const lower = name.toLowerCase();
  if (lower.includes('sofa') || lower.includes('couch') || lower.includes('sectional')) return Sofa;
  if (lower.includes('bed') || lower.includes('mattress')) return BedDouble;
  if (lower.includes('wardrobe') || lower.includes('almirah') || lower.includes('cupboard')) return DoorClosed;
  if (lower.includes('dining')) return Utensils;
  if (lower.includes('chair')) return Armchair;
  if (lower.includes('study') || lower.includes('desk')) return LampDesk;
  if (lower.includes('coffee') || lower.includes('center table')) return Coffee;
  if (lower.includes('tv unit') || lower.includes('media console')) return Monitor;
  if (lower.includes('air conditioner') || /\bac\b/.test(lower)) return Snowflake;
  if (lower.includes('refrigerator') || lower.includes('fridge')) return Refrigerator;
  if (lower.includes('washing machine') || lower.includes('washer')) return WashingMachine;
  if (lower.includes('microwave') || lower.includes('oven')) return Microwave;
  if (lower.includes('television') || /\btv\b/.test(lower)) return Tv;
  if (lower.includes('water purifier') || /\bro\b/.test(lower)) return Droplets;
  if (lower.includes('dishwasher')) return Sparkles;
  if (lower.includes('ceiling fan')) return Fan;
  if (lower.includes('exhaust fan')) return Wind;
  if (lower.includes('geyser') || lower.includes('water heater')) return Thermometer;
  if (lower.includes('light') || lower.includes('chandelier')) return Lightbulb;
  if (lower.includes('switch')) return ToggleRight;
  if (lower.includes('inverter') || lower.includes('battery')) return BatteryCharging;
  if (lower.includes('lock') || lower.includes('door phone')) return Lock;
  if (lower.includes('chimney')) return AirVent;
  if (lower.includes('hob') || lower.includes('stove') || lower.includes('cooktop')) return Flame;
  if (lower.includes('kitchen')) return ChefHat;
  if (lower.includes('shower')) return ShowerHead;
  if (lower.includes('vanity') || lower.includes('bath')) return Bath;
  if (lower.includes('curtain')) return PanelLeft;
  if (lower.includes('blind')) return Blinds;
  if (lower.includes('ceiling')) return Layers;
  if (lower.includes('wallpaper')) return Wallpaper;
  return null;
}

/**
 * Resolves a consistent Lucide icon for any furnishing item with deterministic
 * slug, icon-key, keyword, and category-aware fallbacks.
 */
export function resolveFurnishingIcon(item: {
  icon?: string | null;
  slug?: string | null;
  name?: string | null;
  categoryKey?: TenantFriendlyFurnishingCategoryKey;
}): LucideIcon {
  const normalizedSlug = (item.slug || '').trim().toLowerCase();
  if (normalizedSlug && SLUG_ICON_MAP[normalizedSlug]) {
    return SLUG_ICON_MAP[normalizedSlug];
  }

  const normalizedIconKey = (item.icon || '').trim().toLowerCase();
  if (normalizedIconKey && ICON_KEY_MAP[normalizedIconKey]) {
    return ICON_KEY_MAP[normalizedIconKey];
  }

  if (item.name) {
    const byKeyword = resolveIconByNameKeyword(item.name);
    if (byKeyword) return byKeyword;
  }

  if (item.categoryKey && CATEGORY_FALLBACK_ICON[item.categoryKey]) {
    return CATEGORY_FALLBACK_ICON[item.categoryKey];
  }

  return Package;
}
