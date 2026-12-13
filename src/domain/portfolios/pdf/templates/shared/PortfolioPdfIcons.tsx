import React from 'react';
import { Circle, Defs, Line, LinearGradient, Path, Polyline, Rect, Stop, Svg } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';

export type PortfolioPdfIconName =
  | 'home'
  | 'coins'
  | 'key'
  | 'building'
  | 'pin'
  | 'document'
  | 'user'
  | 'calendar'
  | 'star'
  | 'checkCircle'
  | 'check'
  | 'info'
  | 'bulb'
  | 'bed'
  | 'bath'
  | 'sofa'
  | 'car'
  | 'compass'
  | 'layers'
  | 'area'
  | 'pool'
  | 'clubhouse'
  | 'gym'
  | 'garden'
  | 'ev'
  | 'shield'
  | 'spark'
  | 'phone'
  | 'mail'
  | 'globe'
  | 'downloadDoc'
  | 'floorPlan'
  | 'chevronRight'
  | 'photoStack';

export interface PortfolioPdfIconProps {
  readonly name: PortfolioPdfIconName;
  readonly size?: number;
  readonly color?: string;
  readonly strokeWidth?: number;
}

/**
 * Pure vector outline icons rendered natively inside `@react-pdf/renderer` `<Svg>`.
 * Crisp at any print DPI or mobile zoom with zero raster assets or external dependencies.
 */
export function PortfolioPdfIcon({
  name,
  size = 14,
  color = PORTFOLIO_PDF_THEME.colors.brandAccent,
  strokeWidth = 1.65,
}: PortfolioPdfIconProps): React.ReactElement {
  const common = {
    stroke: color,
    strokeWidth,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  let elements: React.ReactNode;
  switch (name) {
    case 'home':
      elements = (
        <>
          <Path d="M3 10.5L12 3.5L21 10.5" {...common} />
          <Path d="M5.5 9.5V20H18.5V9.5" {...common} />
          <Path d="M9.5 20V14H14.5V20" {...common} />
        </>
      );
      break;
    case 'coins':
      elements = (
        <>
          <Path d="M5 7C5 5.34 8.13 4 12 4C15.87 4 19 5.34 19 7C19 8.66 15.87 10 12 10C8.13 10 5 8.66 5 7Z" {...common} />
          <Path d="M5 7V12C5 13.66 8.13 15 12 15C15.87 15 19 13.66 19 12V7" {...common} />
          <Path d="M5 12V17C5 18.66 8.13 20 12 20C15.87 20 19 18.66 19 17V12" {...common} />
        </>
      );
      break;
    case 'key':
      elements = (
        <>
          <Circle cx="8.5" cy="15.5" r="4.2" {...common} />
          <Path d="M11.6 12.4L19.5 4.5" {...common} />
          <Path d="M16.5 7.5L19 10" {...common} />
          <Path d="M18.5 5.5L20.5 7.5" {...common} />
        </>
      );
      break;
    case 'building':
      elements = (
        <>
          <Rect x="4.5" y="3.5" width="10" height="17" rx="1" {...common} />
          <Path d="M14.5 9H19.5V20.5H14.5" {...common} />
          <Line x1="7.5" y1="7" x2="8.5" y2="7" {...common} />
          <Line x1="11" y1="7" x2="12" y2="7" {...common} />
          <Line x1="7.5" y1="10.5" x2="8.5" y2="10.5" {...common} />
          <Line x1="11" y1="10.5" x2="12" y2="10.5" {...common} />
          <Line x1="7.5" y1="14" x2="8.5" y2="14" {...common} />
          <Line x1="11" y1="14" x2="12" y2="14" {...common} />
          <Line x1="16.8" y1="13" x2="17.4" y2="13" {...common} />
          <Line x1="16.8" y1="16.5" x2="17.4" y2="16.5" {...common} />
        </>
      );
      break;
    case 'pin':
      elements = (
        <>
          <Path d="M12 21C12 21 18.5 15.2 18.5 10C18.5 6.41 15.59 3.5 12 3.5C8.41 3.5 5.5 6.41 5.5 10C5.5 15.2 12 21 12 21Z" {...common} />
          <Circle cx="12" cy="10" r="2.3" {...common} />
        </>
      );
      break;
    case 'document':
      elements = (
        <>
          <Path d="M6 3.5H14.5L18.5 7.5V20.5H6V3.5Z" {...common} />
          <Path d="M14.5 3.5V7.5H18.5" {...common} />
          <Line x1="9" y1="11.5" x2="15.5" y2="11.5" {...common} />
          <Line x1="9" y1="15" x2="15.5" y2="15" {...common} />
          <Line x1="9" y1="18" x2="13" y2="18" {...common} />
        </>
      );
      break;
    case 'user':
      elements = (
        <>
          <Circle cx="12" cy="8" r="3.6" {...common} />
          <Path d="M5 20C5.6 16.4 8.4 14.5 12 14.5C15.6 14.5 18.4 16.4 19 20" {...common} />
        </>
      );
      break;
    case 'calendar':
      elements = (
        <>
          <Rect x="3.5" y="5.5" width="17" height="15" rx="2" {...common} />
          <Line x1="3.5" y1="10" x2="20.5" y2="10" {...common} />
          <Line x1="8" y1="3.5" x2="8" y2="7" {...common} />
          <Line x1="16" y1="3.5" x2="16" y2="7" {...common} />
          <Line x1="8" y1="14" x2="10" y2="14" {...common} />
          <Line x1="14" y1="14" x2="16" y2="14" {...common} />
          <Line x1="8" y1="17.2" x2="10" y2="17.2" {...common} />
        </>
      );
      break;
    case 'star':
      elements = (
        <Path
          d="M12 3.2L14.65 8.6L20.6 9.45L16.3 13.65L17.3 19.6L12 16.8L6.7 19.6L7.7 13.65L3.4 9.45L9.35 8.6L12 3.2Z"
          {...common}
        />
      );
      break;
    case 'checkCircle':
      elements = (
        <>
          <Circle cx="12" cy="12" r="8.5" {...common} />
          <Polyline points="8.4,12.2 10.9,14.7 15.8,9.6" {...common} />
        </>
      );
      break;
    case 'check':
      elements = <Polyline points="5.5,12.5 10,17 18.5,7.5" {...common} />;
      break;
    case 'info':
      elements = (
        <>
          <Circle cx="12" cy="12" r="8.5" {...common} />
          <Line x1="12" y1="11" x2="12" y2="16" {...common} />
          <Line x1="12" y1="8" x2="12.01" y2="8" {...common} strokeWidth={strokeWidth + 0.6} />
        </>
      );
      break;
    case 'bulb':
      elements = (
        <>
          <Path d="M9 17.5H15" {...common} />
          <Path d="M10 20.5H14" {...common} />
          <Path d="M12 3.5C8.6 3.5 6 6.1 6 9.4C6 11.6 7.2 13.4 8.8 14.5C9.3 14.9 9.6 15.5 9.6 16.1H14.4C14.4 15.5 14.7 14.9 15.2 14.5C16.8 13.4 18 11.6 18 9.4C18 6.1 15.4 3.5 12 3.5Z" {...common} />
        </>
      );
      break;
    case 'bed':
      elements = (
        <>
          <Path d="M3.5 18V8.5M20.5 18V12.5C20.5 11.4 19.6 10.5 18.5 10.5H3.5" {...common} />
          <Line x1="3.5" y1="15.5" x2="20.5" y2="15.5" {...common} />
          <Rect x="6" y="7.8" width="4.2" height="2.7" rx="0.8" {...common} />
        </>
      );
      break;
    case 'bath':
      elements = (
        <>
          <Path d="M4 12.5H20V15C20 17.2 18.2 19 16 19H8C5.8 19 4 17.2 4 15V12.5Z" {...common} />
          <Path d="M6.5 12.5V6.5C6.5 5.4 7.4 4.5 8.5 4.5C9.6 4.5 10.5 5.4 10.5 6.5" {...common} />
          <Line x1="7" y1="19" x2="6" y2="21" {...common} />
          <Line x1="17" y1="19" x2="18" y2="21" {...common} />
        </>
      );
      break;
    case 'sofa':
      elements = (
        <>
          <Path d="M5 11V8C5 6.9 5.9 6 7 6H17C18.1 6 19 6.9 19 8V11" {...common} />
          <Path d="M3.5 12.5C3.5 11.4 4.4 10.5 5.5 10.5H7V14H17V10.5H18.5C19.6 10.5 20.5 11.4 20.5 12.5V17H3.5V12.5Z" {...common} />
          <Line x1="5.5" y1="17" x2="5.5" y2="19.5" {...common} />
          <Line x1="18.5" y1="17" x2="18.5" y2="19.5" {...common} />
        </>
      );
      break;
    case 'car':
      elements = (
        <>
          <Path d="M4.5 14L6.3 8.8C6.6 7.9 7.4 7.3 8.3 7.3H15.7C16.6 7.3 17.4 7.9 17.7 8.8L19.5 14" {...common} />
          <Rect x="3.5" y="13.5" width="17" height="4.5" rx="1.2" {...common} />
          <Circle cx="7.2" cy="18.2" r="1.4" {...common} />
          <Circle cx="16.8" cy="18.2" r="1.4" {...common} />
        </>
      );
      break;
    case 'compass':
      elements = (
        <>
          <Circle cx="12" cy="12" r="8.5" {...common} />
          <Path d="M15.2 8.8L13.5 13.5L8.8 15.2L10.5 10.5L15.2 8.8Z" {...common} />
        </>
      );
      break;
    case 'layers':
      elements = (
        <>
          <Path d="M12 4L3.5 8.5L12 13L20.5 8.5L12 4Z" {...common} />
          <Path d="M3.5 12.8L12 17.2L20.5 12.8" {...common} />
          <Path d="M3.5 16.8L12 20.8L20.5 16.8" {...common} />
        </>
      );
      break;
    case 'area':
      elements = (
        <>
          <Rect x="4.5" y="4.5" width="15" height="15" rx="1.5" {...common} />
          <Path d="M8.5 8.5H11.5M8.5 8.5V11.5" {...common} />
          <Path d="M15.5 15.5H12.5M15.5 15.5V12.5" {...common} />
          <Line x1="8.8" y1="8.8" x2="15.2" y2="15.2" {...common} />
        </>
      );
      break;
    case 'pool':
      elements = (
        <>
          <Path d="M4 16.5C5.6 15.3 7.2 15.3 8.8 16.5C10.4 17.7 12 17.7 13.6 16.5C15.2 15.3 16.8 15.3 18.4 16.5C19.2 17.1 19.9 17.3 20.5 17.2" {...common} />
          <Path d="M4 20C5.6 18.8 7.2 18.8 8.8 20C10.4 21.2 12 21.2 13.6 20C15.2 18.8 16.8 18.8 18.4 20" {...common} />
          <Path d="M8.5 13.5V6.5C8.5 5.4 9.4 4.5 10.5 4.5" {...common} />
          <Path d="M14.5 13.5V6.5C14.5 5.4 15.4 4.5 16.5 4.5" {...common} />
          <Line x1="8.5" y1="9" x2="14.5" y2="9" {...common} />
          <Line x1="8.5" y1="12" x2="14.5" y2="12" {...common} />
        </>
      );
      break;
    case 'clubhouse':
      elements = (
        <>
          <Path d="M3.5 10L12 4.5L20.5 10" {...common} />
          <Path d="M5.5 10V19.5H18.5V10" {...common} />
          <Path d="M9.5 19.5V14.5C9.5 13.4 10.4 12.5 11.5 12.5H12.5C13.6 12.5 14.5 13.4 14.5 14.5V19.5" {...common} />
        </>
      );
      break;
    case 'gym':
      elements = (
        <>
          <Line x1="7" y1="12" x2="17" y2="12" {...common} />
          <Rect x="4.5" y="8.2" width="2.5" height="7.6" rx="0.8" {...common} />
          <Rect x="17" y="8.2" width="2.5" height="7.6" rx="0.8" {...common} />
          <Line x1="3" y1="10" x2="3" y2="14" {...common} />
          <Line x1="21" y1="10" x2="21" y2="14" {...common} />
        </>
      );
      break;
    case 'garden':
      elements = (
        <>
          <Circle cx="9" cy="9.5" r="3.5" {...common} />
          <Circle cx="15" cy="9.5" r="3.5" {...common} />
          <Line x1="9" y1="13" x2="9" y2="19.5" {...common} />
          <Line x1="15" y1="13" x2="15" y2="19.5" {...common} />
          <Line x1="5" y1="19.5" x2="19" y2="19.5" {...common} />
        </>
      );
      break;
    case 'ev':
      elements = (
        <>
          <Rect x="5.5" y="4.5" width="9" height="15" rx="1.5" {...common} />
          <Path d="M14.5 8.5H17C18.1 8.5 19 9.4 19 10.5V15.5C19 16.6 18.1 17.5 17 17.5" {...common} />
          <Path d="M10.5 8.2L8.4 12H11.6L9.5 15.8" {...common} />
        </>
      );
      break;
    case 'shield':
      elements = (
        <>
          <Path d="M12 3.5L19 6.2V11.8C19 16 15.9 19.3 12 20.5C8.1 19.3 5 16 5 11.8V6.2L12 3.5Z" {...common} />
          <Polyline points="9,12 11.2,14.2 15.4,9.8" {...common} />
        </>
      );
      break;
    case 'phone':
      elements = (
        <Path
          d="M6.8 4.5H9.6L11 8.4L9.2 9.8C10.2 11.9 12.1 13.8 14.2 14.8L15.6 13L19.5 14.4V17.2C19.5 18.5 18.4 19.5 17.1 19.4C10.5 18.9 5.1 13.5 4.6 6.9C4.5 5.6 5.5 4.5 6.8 4.5Z"
          {...common}
        />
      );
      break;
    case 'mail':
      elements = (
        <>
          <Rect x="3.5" y="5.5" width="17" height="13" rx="1.8" {...common} />
          <Polyline points="4.5,6.8 12,12.5 19.5,6.8" {...common} />
        </>
      );
      break;
    case 'globe':
      elements = (
        <>
          <Circle cx="12" cy="12" r="8.5" {...common} />
          <Line x1="3.5" y1="12" x2="20.5" y2="12" {...common} />
          <Path d="M12 3.5C14.5 6.2 15.5 9 15.5 12C15.5 15 14.5 17.8 12 20.5C9.5 17.8 8.5 15 8.5 12C8.5 9 9.5 6.2 12 3.5Z" {...common} />
        </>
      );
      break;
    case 'downloadDoc':
      elements = (
        <>
          <Path d="M6.5 3.5H14L18.5 8V20.5H6.5V3.5Z" {...common} />
          <Path d="M14 3.5V8H18.5" {...common} />
          <Line x1="12.5" y1="10.5" x2="12.5" y2="16.5" {...common} />
          <Polyline points="9.8,14 12.5,16.8 15.2,14" {...common} />
        </>
      );
      break;
    case 'floorPlan':
      elements = (
        <>
          <Rect x="3.5" y="4" width="17" height="16" rx="1.6" {...common} />
          <Line x1="12" y1="4" x2="12" y2="11.5" {...common} />
          <Line x1="12" y1="15.5" x2="12" y2="20" {...common} />
          <Line x1="3.5" y1="12" x2="9" y2="12" {...common} />
          <Line x1="15" y1="12" x2="20.5" y2="12" {...common} />
          <Line x1="9" y1="12" x2="15" y2="12" {...common} strokeWidth={strokeWidth * 0.75} />
        </>
      );
      break;
    case 'chevronRight':
      elements = <Polyline points="9,6.5 15,12 9,17.5" {...common} />;
      break;
    case 'photoStack':
      elements = (
        <>
          <Rect x="3.5" y="5.5" width="17" height="13" rx="1.8" {...common} />
          <Circle cx="9" cy="10" r="1.4" {...common} />
          <Polyline points="4.5,16.5 9.5,12.2 13.5,15.5 16.2,13.2 19.5,16.5" {...common} />
        </>
      );
      break;
    case 'spark':
    default:
      elements = (
        <Path
          d="M12 3.5L13.9 9.1L19.5 11L13.9 12.9L12 18.5L10.1 12.9L4.5 11L10.1 9.1L12 3.5Z"
          {...common}
        />
      );
      break;
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {elements}
    </Svg>
  );
}

/**
 * Maps an amenity name deterministically to an appropriate outline vector icon.
 */
export function resolveAmenityIconName(name: string): PortfolioPdfIconName {
  const lower = name.toLowerCase();
  if (/pool|swim|aqua|water/.test(lower)) return 'pool';
  if (/club|lounge|banquet|hall|amphitheatre|community/.test(lower)) return 'clubhouse';
  if (/gym|fit|yoga|workout|jog|track|sport|tennis|badminton/.test(lower)) return 'gym';
  if (/garden|park|green|landscape|courtyard|lawn|tree|nature/.test(lower)) return 'garden';
  if (/ev|charg|electric|power|backup|solar/.test(lower)) return 'ev';
  if (/secur|cctv|guard|gated|fire|intercom|access/.test(lower)) return 'shield';
  if (/park|garage|car/.test(lower)) return 'car';
  return 'spark';
}

/**
 * Maps a property spec label deterministically to an outline vector icon.
 */
export function resolveSpecIconName(label: string): PortfolioPdfIconName {
  const lower = label.toLowerCase();
  if (/developer|builder/.test(lower)) return 'user';
  if (/type/.test(lower)) return 'building';
  if (/unit/.test(lower)) return 'home';
  if (/tower/.test(lower)) return 'building';
  if (/floor/.test(lower)) return 'layers';
  if (/status|stage/.test(lower)) return 'checkCircle';
  if (/possession|date|availab|tenure|lease|age/.test(lower)) return 'calendar';
  if (/bed|bhk|config/.test(lower)) return 'bed';
  if (/bath/.test(lower)) return 'bath';
  if (/furnish/.test(lower)) return 'sofa';
  if (/park/.test(lower)) return 'car';
  if (/facing|orient/.test(lower)) return 'compass';
  if (/balcon/.test(lower)) return 'building';
  if (/area|sqft|carpet|plot/.test(lower)) return 'area';
  if (/notice/.test(lower)) return 'document';
  if (/rera/.test(lower)) return 'shield';
  return 'info';
}

/**
 * Subtle warm-coral architectural city skyline line-art matching the Cover,
 * Requirements, and Next Steps pages of the approved Desktop & Mobile references.
 */
export function CitySkylineVector({
  width = 210,
  height = 52,
  color = PORTFOLIO_PDF_THEME.colors.skylineStroke,
}: {
  readonly width?: number;
  readonly height?: number;
  readonly color?: string;
}): React.ReactElement {
  return (
    <Svg width={width} height={height} viewBox="0 0 280 72">
      <Path
        d="M2 70 H278 M16 70 V44 H38 V70 M44 70 V30 H68 V70 M50 30 V24 H62 V30 M74 70 V48 H94 V70 M100 70 V18 H128 V70 M114 18 V10 M134 70 V38 H154 V70 M160 70 V26 H188 V70 M194 70 V14 H222 V70 M208 14 V6 M228 70 V36 H252 V70 M256 70 V46 H270 V70"
        stroke={color}
        strokeWidth={1.35}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M22 52 H32 M22 58 H32 M50 38 H62 M50 45 H62 M50 52 H62 M107 26 H121 M107 34 H121 M107 42 H121 M107 50 H121 M167 34 H181 M167 42 H181 M167 50 H181 M201 22 H215 M201 30 H215 M201 38 H215 M201 46 H215 M234 44 H246 M234 52 H246"
        stroke={color}
        strokeWidth={1}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * Soft coral/peach architectural radial arc accent used behind the top-right edge
 * of the cover hero photograph (matching both approved references).
 */
export function CoverAccentArc({
  width = 160,
  height = 180,
}: {
  readonly width?: number;
  readonly height?: number;
}): React.ReactElement {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 180">
      <Defs>
        <LinearGradient id="ghCoverArc" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#F8A893" stopOpacity={0.62} />
          <Stop offset="55%" stopColor="#E85D3F" stopOpacity={0.34} />
          <Stop offset="100%" stopColor="#FDF5F1" stopOpacity={0.05} />
        </LinearGradient>
      </Defs>
      <Circle cx="132" cy="94" r="88" fill="url(#ghCoverArc)" />
    </Svg>
  );
}
