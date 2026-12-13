import {
  MapProvider,
  MapCoordinates,
  MapMarker,
  MapMarkerCategory,
  MapRouteGeometry,
  StaticMapOptions,
  InteractiveMapConfig,
  MapInstance,
} from '@/src/domain/locations/map/types';
import {
  getPlaceCoordinatePrecisionMeta,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';

const CARTO_SUBDOMAINS = ['a', 'b', 'c', 'd'];
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Validates geographic coordinate boundaries.
 * Latitude must be within [-90, +90].
 * Longitude must be within [-180, +180].
 * Rejects NaN, non-finite numbers, and Null Island (0, 0).
 */
export function validateCartoCoordinates(coords?: MapCoordinates | null): boolean {
  if (
    !coords ||
    typeof coords.latitude !== 'number' ||
    typeof coords.longitude !== 'number' ||
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude)
  ) {
    return false;
  }
  if (coords.latitude === 0 && coords.longitude === 0) {
    return false;
  }
  return (
    coords.latitude >= -90 &&
    coords.latitude <= 90 &&
    coords.longitude >= -180 &&
    coords.longitude <= 180
  );
}

/**
 * Sanitizes untrusted text for safe plain-text rendering in DOM nodes.
 * Always paired with `textContent` (never `innerHTML`).
 */
export function sanitizeMapLabel(raw?: string | null, maxLength = 120): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Projects latitude/longitude to Web Mercator pixel coordinates at a given zoom level.
 */
export function projectLatLng(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSinLat = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const y = (0.5 - Math.log((1 + clampedSinLat) / (1 - clampedSinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Unprojects Web Mercator pixel coordinates to latitude/longitude at a given zoom level.
 */
export function unprojectPixels(
  x: number,
  y: number,
  zoom: number
): { latitude: number; longitude: number } {
  const scale = 256 * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { latitude: lat, longitude: lng };
}

/**
 * Computes optimal center and zoom level to fit a set of coordinates inside a viewport.
 */
export function computeFitViewport(
  points: MapCoordinates[],
  width: number,
  height: number,
  options?: { minZoom?: number; maxZoom?: number; paddingPx?: number }
): { center: MapCoordinates; zoom: number } | null {
  const validPoints = points.filter(validateCartoCoordinates);
  if (validPoints.length === 0) return null;

  const minZoom = options?.minZoom ?? 10;
  const maxZoom = options?.maxZoom ?? 16;
  const paddingPx = options?.paddingPx ?? 56;

  if (validPoints.length === 1) {
    return {
      center: { ...validPoints[0] },
      zoom: Math.min(maxZoom, 15),
    };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const pt of validPoints) {
    if (pt.latitude < minLat) minLat = pt.latitude;
    if (pt.latitude > maxLat) maxLat = pt.latitude;
    if (pt.longitude < minLng) minLng = pt.longitude;
    if (pt.longitude > maxLng) maxLng = pt.longitude;
  }

  const center: MapCoordinates = {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
  };

  const availW = Math.max(80, width - paddingPx * 2);
  const availH = Math.max(80, height - paddingPx * 2);

  let chosenZoom = minZoom;
  for (let z = maxZoom; z >= minZoom; z--) {
    const sw = projectLatLng(minLat, minLng, z);
    const ne = projectLatLng(maxLat, maxLng, z);
    const spanX = Math.abs(ne.x - sw.x);
    const spanY = Math.abs(sw.y - ne.y);
    if (spanX <= availW && spanY <= availH) {
      chosenZoom = z;
      break;
    }
  }

  return { center, zoom: chosenZoom };
}

function getCategoryAccent(category?: MapMarkerCategory): { bg: string; border: string; label: string } {
  switch (category) {
    case 'METRO':
      return { bg: '#1D4ED8', border: '#93C5FD', label: 'M' };
    case 'AIRPORT':
      return { bg: '#0F766E', border: '#99F6E4', label: 'A' };
    case 'TRANSIT':
      return { bg: '#0369A1', border: '#BAE6FD', label: 'T' };
    case 'HEALTHCARE':
    case 'HOSPITAL':
      return { bg: '#DC2626', border: '#FCA5A5', label: '+' };
    case 'EDUCATION':
    case 'SCHOOL':
      return { bg: '#7C3AED', border: '#DDD6FE', label: 'E' };
    case 'COMMERCIAL':
      return { bg: '#334155', border: '#CBD5E1', label: 'B' };
    case 'RETAIL':
    case 'SHOPPING':
      return { bg: '#C2410C', border: '#FDBA74', label: 'S' };
    case 'RECREATION':
      return { bg: '#15803D', border: '#86EFAC', label: 'P' };
    case 'DAILY_CONVENIENCE':
      return { bg: '#0D9488', border: '#99F6E4', label: 'C' };
    case 'LANDMARK':
    default:
      return { bg: '#111111', border: '#D4D4D8', label: '•' };
  }
}

/**
 * Builds the project pin DOM element using safe DOM APIs only (zero innerHTML).
 */
function createProjectMarkerElement(title?: string, draggable = false): HTMLElement {
  const root = document.createElement('div');
  root.className = draggable
    ? 'carto-project-marker absolute z-30 flex flex-col items-center pointer-events-auto cursor-grab active:cursor-grabbing'
    : 'carto-project-marker absolute z-30 flex flex-col items-center pointer-events-auto';
  root.dataset.draggable = draggable ? 'true' : 'false';

  const pinWrap = document.createElement('div');
  pinWrap.className = 'relative flex items-center justify-center';

  const circle = document.createElement('div');
  circle.className = draggable
    ? 'w-10 h-10 rounded-full bg-white shadow-lg border-2 border-[#E85D3F] ring-4 ring-[#E85D3F]/20 flex items-center justify-center text-[#E85D3F] transition-transform hover:scale-105'
    : 'w-9 h-9 rounded-full bg-white shadow-md border-2 border-[#E85D3F] flex items-center justify-center text-[#E85D3F]';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z'
  );
  svg.appendChild(path);
  circle.appendChild(svg);
  pinWrap.appendChild(circle);
  root.appendChild(pinWrap);

  const safeTitle = sanitizeMapLabel(title);
  if (safeTitle) {
    const label = document.createElement('div');
    label.className =
      'mt-1 px-2.5 py-0.5 rounded bg-white/95 text-[11px] font-semibold text-[#111111] shadow-xs border border-gray-200 whitespace-nowrap max-w-[220px] truncate pointer-events-none';
    label.textContent = safeTitle;
    root.appendChild(label);
  }

  return root;
}

/**
 * Builds a distinct non-draggable locality-centroid reference marker (safe DOM only).
 * Visually distinct from the coral project pin so admins never mistake the locality
 * reference centroid for a verified project coordinate.
 */
function createReferenceMarkerElement(title?: string): HTMLElement {
  const root = document.createElement('div');
  root.className =
    'carto-reference-marker absolute z-15 flex flex-col items-center pointer-events-none select-none';
  root.dataset.referenceMarker = 'true';

  const ring = document.createElement('div');
  ring.className =
    'w-8 h-8 rounded-full border-2 border-dashed border-indigo-600 bg-indigo-500/15 flex items-center justify-center';

  const dot = document.createElement('div');
  dot.className = 'w-2.5 h-2.5 rounded-full bg-indigo-600 ring-2 ring-white';
  ring.appendChild(dot);
  root.appendChild(ring);

  const safeTitle = sanitizeMapLabel(title || 'Locality Centroid (Reference)');
  if (safeTitle) {
    const label = document.createElement('div');
    label.className =
      'mt-1 px-2 py-0.5 rounded bg-indigo-950/90 text-[10px] font-medium text-white shadow-xs whitespace-nowrap max-w-[210px] truncate';
    label.textContent = safeTitle;
    root.appendChild(label);
  }

  return root;
}

/**
 * Builds an interactive nearby POI marker DOM element using safe DOM APIs only (zero innerHTML).
 */
function createNearbyMarkerElement(
  marker: MapMarker,
  isSelected: boolean,
  onSelect?: (m: MapMarker) => void
): HTMLElement {
  const accent = getCategoryAccent(marker.category);
  const precisionStatus = resolvePlaceCoordinatePrecisionStatus(marker.coordinatePrecisionStatus);
  const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
  const resolvedPrecisionLabel = marker.precisionLabel || precisionMeta.shortLabel;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.markerId = marker.id;
  btn.dataset.selected = isSelected ? 'true' : 'false';
  btn.dataset.precisionStatus = precisionStatus;
  btn.className = `carto-nearby-marker absolute ${
    isSelected ? 'z-25' : 'z-15'
  } flex flex-col items-center pointer-events-auto cursor-pointer group focus:outline-hidden`;

  const rawTitle = sanitizeMapLabel(marker.title);
  const safeTitle = rawTitle
    ? rawTitle.toLowerCase().includes(resolvedPrecisionLabel.toLowerCase())
      ? rawTitle
      : sanitizeMapLabel(`${rawTitle} · ${resolvedPrecisionLabel}`, 140)
    : resolvedPrecisionLabel;

  if (safeTitle) {
    btn.setAttribute('aria-label', safeTitle);
    btn.setAttribute('title', safeTitle);
  }

  const shapeClass =
    precisionStatus === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE' ||
    precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
      ? 'rounded-md'
      : 'rounded-full';
  const borderStyleClass =
    precisionStatus === 'UNVERIFIED_LEGACY_COORDINATE' ||
    precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
      ? 'border border-dashed'
      : precisionStatus === 'VERIFIED_ENTRANCE'
        ? 'border-2'
        : 'border';

  const badge = document.createElement('div');
  badge.className = isSelected
    ? `relative w-7 h-7 ${shapeClass} shadow-md flex items-center justify-center text-[10px] font-bold text-white ring-4 ring-[#E85D3F]/30 scale-110 transition-transform`
    : `relative w-6 h-6 ${shapeClass} bg-white shadow-xs ${borderStyleClass} flex items-center justify-center text-[10px] font-bold transition-transform group-hover:scale-110`;
  badge.style.backgroundColor = isSelected ? '#E85D3F' : '#FFFFFF';
  badge.style.borderColor = isSelected
    ? '#FFFFFF'
    : precisionStatus === 'VERIFIED_ENTRANCE'
      ? '#218C5A'
      : precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
        ? '#D97706'
        : precisionStatus === 'UNVERIFIED_LEGACY_COORDINATE'
          ? '#A8A29E'
          : accent.border;
  badge.style.color = isSelected ? '#FFFFFF' : accent.bg;
  badge.textContent = accent.label;

  if (precisionStatus === 'VERIFIED_ENTRANCE') {
    const dot = document.createElement('span');
    dot.className =
      'absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#218C5A] ring-1 ring-white pointer-events-none';
    dot.setAttribute('aria-hidden', 'true');
    badge.appendChild(dot);
  }

  btn.appendChild(badge);

  if (safeTitle) {
    const tooltip = document.createElement('div');
    tooltip.className = isSelected
      ? 'opacity-100 absolute bottom-full mb-1.5 px-2.5 py-1 rounded-md bg-[#111111] text-[10px] font-medium text-white shadow-md whitespace-nowrap max-w-[260px] truncate pointer-events-none'
      : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity absolute bottom-full mb-1 px-2 py-0.5 rounded bg-black/85 text-[10px] text-white whitespace-nowrap max-w-[260px] truncate pointer-events-none';
    tooltip.textContent = safeTitle;
    btn.appendChild(tooltip);
  }

  // Stop map drag when tapping/clicking a marker
  btn.addEventListener('pointerdown', e => {
    e.stopPropagation();
  });
  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (onSelect) {
      onSelect(marker);
    }
  });

  return btn;
}

/**
 * CARTO Map Provider Implementation
 *
 * Implements the provider-neutral MapProvider domain interface using CARTO Voyager
 * raster tiles with zero external SDK bloat, safe plain-text DOM rendering,
 * interactive category markers, SVG driving route polylines, and viewport auto-fit.
 */
export class CartoMapProvider implements MapProvider {
  readonly id = 'carto';
  readonly providerType = 'CARTO' as const;

  private getApiKey(): string {
    if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_CARTO_API_KEY) {
      return process.env.NEXT_PUBLIC_CARTO_API_KEY;
    }
    return '';
  }

  validateCoordinates(coords: MapCoordinates): boolean {
    return validateCartoCoordinates(coords);
  }

  getTileUrl(
    x: number,
    y: number,
    z: number,
    options?: { theme?: 'light' | 'dark'; retina?: boolean }
  ): string {
    const maxTile = Math.pow(2, z);
    const normalizedX = ((x % maxTile) + maxTile) % maxTile;
    if (y < 0 || y >= maxTile) {
      return '';
    }

    const sub = CARTO_SUBDOMAINS[Math.abs(normalizedX + y) % CARTO_SUBDOMAINS.length];
    const isDark = options?.theme === 'dark';
    const style = isDark ? 'dark_all' : 'rastertiles/voyager';
    const retinaSuffix = options?.retina ? '@2x' : '';
    const apiKey = this.getApiKey();
    const query = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';

    return `https://${sub}.basemaps.cartocdn.com/${style}/${z}/${normalizedX}/${y}${retinaSuffix}.png${query}`;
  }

  getAttribution(): string {
    return '© OpenStreetMap contributors, © CARTO';
  }

  getStaticMapUrl(options: StaticMapOptions): string {
    if (!this.validateCoordinates(options.center)) {
      return '';
    }
    const centerTile = projectLatLng(options.center.latitude, options.center.longitude, options.zoom);
    const tileX = Math.floor(centerTile.x / 256);
    const tileY = Math.floor(centerTile.y / 256);
    return this.getTileUrl(tileX, tileY, options.zoom, { retina: options.retina });
  }

  createInteractiveMap(config: InteractiveMapConfig): MapInstance {
    const minZoom = config.minZoom ?? 10;
    const maxZoom = config.maxZoom ?? 18;
    let currentCenter = { ...config.initialViewport.center };
    let currentZoom = Math.max(minZoom, Math.min(maxZoom, config.initialViewport.zoom));
    let currentMarker: MapMarker | null =
      config.marker && validateCartoCoordinates(config.marker.coordinates)
        ? { ...config.marker }
        : null;
    let referenceMarker: MapMarker | null =
      config.referenceMarker && validateCartoCoordinates(config.referenceMarker.coordinates)
        ? { ...config.referenceMarker }
        : null;
    const isMarkerDraggable = Boolean(config.draggableMarker);
    let nearbyMarkers: MapMarker[] = (config.nearbyMarkers || []).filter(m =>
      validateCartoCoordinates(m?.coordinates)
    );
    let selectedMarkerId: string | null = config.selectedMarkerId ?? null;
    let routeGeometry: MapRouteGeometry | null = config.routeGeometry ?? null;

    let destroyed = false;
    let isDragging = false;
    let isDraggingMarker = false;
    let startPointerX = 0;
    let startPointerY = 0;
    let startCenterPixels = { x: 0, y: 0 };
    let startMarkerPixels = { x: 0, y: 0 };

    const container = config.container;
    container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.style.touchAction = 'none';
    container.style.userSelect = 'none';

    // 1. Tile Layer
    const tileContainer = document.createElement('div');
    tileContainer.className = 'carto-tile-container absolute inset-0 pointer-events-none';
    tileContainer.style.position = 'absolute';
    tileContainer.style.inset = '0';
    container.appendChild(tileContainer);

    // 2. Vector Route Polyline Layer (SVG)
    const routeSvg = document.createElementNS(SVG_NS, 'svg');
    routeSvg.setAttribute('class', 'carto-route-layer absolute inset-0 w-full h-full pointer-events-none z-10');
    routeSvg.setAttribute('aria-hidden', 'true');
    container.appendChild(routeSvg);

    // 3. Marker Layer
    const markerContainer = document.createElement('div');
    markerContainer.className = 'carto-marker-container absolute inset-0 pointer-events-none z-20';
    markerContainer.style.position = 'absolute';
    markerContainer.style.inset = '0';
    container.appendChild(markerContainer);

    // 4. Attribution (plain text only)
    const attrEl = document.createElement('div');
    attrEl.className =
      'carto-attribution absolute bottom-1.5 left-2 z-30 text-[10px] text-[#111111]/60 bg-white/80 px-1.5 py-0.5 rounded backdrop-blur-xs pointer-events-none select-none';
    attrEl.textContent = this.getAttribution();
    container.appendChild(attrEl);

    const loadedTiles = new Map<string, HTMLImageElement>();
    let nearbyDomDirty = true;
    let projectMarkerDomDirty = true;
    let referenceMarkerDomDirty = true;

    const rebuildNearbyMarkerDom = () => {
      const existingGroup = markerContainer.querySelector('.carto-nearby-markers-group');
      if (existingGroup) {
        existingGroup.remove();
      }
      if (nearbyMarkers.length === 0) {
        nearbyDomDirty = false;
        return;
      }

      const group = document.createElement('div');
      group.className = 'carto-nearby-markers-group absolute inset-0 pointer-events-none';

      for (const m of nearbyMarkers) {
        const isSelected = Boolean(selectedMarkerId && m.id === selectedMarkerId);
        const el = createNearbyMarkerElement(m, isSelected, clicked => {
          selectedMarkerId = clicked.id;
          nearbyDomDirty = true;
          render();
          if (config.onMarkerClick) {
            config.onMarkerClick(clicked);
          }
        });
        group.appendChild(el);
      }

      markerContainer.appendChild(group);
      nearbyDomDirty = false;
    };

    const renderRoutePolyline = (minX: number, minY: number, width: number, height: number) => {
      while (routeSvg.firstChild) {
        routeSvg.removeChild(routeSvg.firstChild);
      }
      routeSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      if (
        !routeGeometry ||
        routeGeometry.type !== 'LineString' ||
        !Array.isArray(routeGeometry.coordinates) ||
        routeGeometry.coordinates.length < 2
      ) {
        return;
      }

      const pixelPoints: Array<{ x: number; y: number }> = [];
      for (const coord of routeGeometry.coordinates) {
        if (!Array.isArray(coord) || coord.length < 2) continue;
        const [lng, lat] = coord;
        if (!validateCartoCoordinates({ latitude: lat, longitude: lng })) continue;
        const projected = projectLatLng(lat, lng, currentZoom);
        pixelPoints.push({ x: projected.x - minX, y: projected.y - minY });
      }

      if (pixelPoints.length < 2) return;

      const pointsAttr = pixelPoints
        .map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');

      // White halo casing for legibility over Voyager roads
      const halo = document.createElementNS(SVG_NS, 'polyline');
      halo.setAttribute('points', pointsAttr);
      halo.setAttribute('fill', 'none');
      halo.setAttribute('stroke', '#FFFFFF');
      halo.setAttribute('stroke-width', '7');
      halo.setAttribute('stroke-linecap', 'round');
      halo.setAttribute('stroke-linejoin', 'round');
      halo.setAttribute('stroke-opacity', '0.92');
      routeSvg.appendChild(halo);

      // Primary Great Homes coral driving route polyline
      const line = document.createElementNS(SVG_NS, 'polyline');
      line.setAttribute('points', pointsAttr);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#E85D3F');
      line.setAttribute('stroke-width', '4');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      line.setAttribute('data-route-polyline', 'true');
      routeSvg.appendChild(line);

      // Start & destination anchor circles
      const startPt = pixelPoints[0];
      const endPt = pixelPoints[pixelPoints.length - 1];
      for (const [idx, pt] of [startPt, endPt].entries()) {
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', pt.x.toFixed(1));
        dot.setAttribute('cy', pt.y.toFixed(1));
        dot.setAttribute('r', '5');
        dot.setAttribute('fill', idx === 0 ? '#218C5A' : '#E85D3F');
        dot.setAttribute('stroke', '#FFFFFF');
        dot.setAttribute('stroke-width', '2');
        routeSvg.appendChild(dot);
      }
    };

    const render = () => {
      if (destroyed) return;
      const width = container.clientWidth || 600;
      const height = container.clientHeight || 340;
      const centerPixels = projectLatLng(currentCenter.latitude, currentCenter.longitude, currentZoom);

      const minX = centerPixels.x - width / 2;
      const maxX = centerPixels.x + width / 2;
      const minY = centerPixels.y - height / 2;
      const maxY = centerPixels.y + height / 2;

      const minTileX = Math.floor(minX / 256);
      const maxTileX = Math.floor(maxX / 256);
      const minTileY = Math.max(0, Math.floor(minY / 256));
      const maxTileY = Math.min(Math.pow(2, currentZoom) - 1, Math.floor(maxY / 256));

      const visibleKeys = new Set<string>();

      for (let tx = minTileX; tx <= maxTileX; tx++) {
        for (let ty = minTileY; ty <= maxTileY; ty++) {
          const key = `${currentZoom}/${tx}/${ty}`;
          visibleKeys.add(key);

          const left = tx * 256 - minX;
          const top = ty * 256 - minY;

          let img = loadedTiles.get(key);
          if (!img) {
            img = new Image();
            img.decoding = 'async';
            img.alt = 'Map tile';
            img.style.position = 'absolute';
            img.style.width = '256px';
            img.style.height = '256px';
            img.style.pointerEvents = 'none';
            img.src = this.getTileUrl(tx, ty, currentZoom, { theme: config.theme });

            img.onerror = () => {
              if (config.onError && !destroyed) {
                config.onError(new Error(`Failed to load tile: ${key}`));
              }
            };

            loadedTiles.set(key, img);
            tileContainer.appendChild(img);
          }

          img.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        }
      }

      for (const [key, img] of loadedTiles.entries()) {
        if (!visibleKeys.has(key)) {
          if (img.parentElement) {
            img.parentElement.removeChild(img);
          }
          loadedTiles.delete(key);
        }
      }

      // Render driving route vector polyline
      renderRoutePolyline(minX, minY, width, height);

      // Render distinct locality-centroid reference marker (non-draggable, safe DOM only)
      if (referenceMarker && validateCartoCoordinates(referenceMarker.coordinates)) {
        if (referenceMarkerDomDirty || !markerContainer.querySelector('.carto-reference-marker')) {
          const existingRef = markerContainer.querySelector('.carto-reference-marker');
          if (existingRef) existingRef.remove();
          markerContainer.appendChild(createReferenceMarkerElement(referenceMarker.title));
          referenceMarkerDomDirty = false;
        }
        const refEl = markerContainer.querySelector('.carto-reference-marker') as HTMLElement | null;
        if (refEl) {
          const refPixels = projectLatLng(
            referenceMarker.coordinates.latitude,
            referenceMarker.coordinates.longitude,
            currentZoom
          );
          const refLeft = refPixels.x - minX;
          const refTop = refPixels.y - minY;
          refEl.style.transform = `translate3d(${Math.round(refLeft)}px, ${Math.round(refTop)}px, 0) translate(-50%, -50%)`;
        }
      } else {
        const refEl = markerContainer.querySelector('.carto-reference-marker');
        if (refEl) refEl.remove();
        referenceMarkerDomDirty = false;
      }

      // Render project marker (safe DOM only, optionally draggable)
      if (currentMarker && validateCartoCoordinates(currentMarker.coordinates)) {
        if (projectMarkerDomDirty || !markerContainer.querySelector('.carto-project-marker')) {
          const existing = markerContainer.querySelector('.carto-project-marker');
          if (existing) existing.remove();
          const newEl = createProjectMarkerElement(currentMarker.title, isMarkerDraggable);
          if (isMarkerDraggable) {
            newEl.addEventListener('pointerdown', e => {
              if (destroyed || e.button !== 0 || !currentMarker) return;
              e.stopPropagation();
              isDraggingMarker = true;
              startPointerX = e.clientX;
              startPointerY = e.clientY;
              startMarkerPixels = projectLatLng(
                currentMarker.coordinates.latitude,
                currentMarker.coordinates.longitude,
                currentZoom
              );
              try {
                container.setPointerCapture(e.pointerId);
              } catch {
                // Safe ignore
              }
              container.style.cursor = 'grabbing';
            });
          }
          markerContainer.appendChild(newEl);
          projectMarkerDomDirty = false;
        }
        const markerEl = markerContainer.querySelector('.carto-project-marker') as HTMLElement | null;
        if (markerEl) {
          const markerPixels = projectLatLng(
            currentMarker.coordinates.latitude,
            currentMarker.coordinates.longitude,
            currentZoom
          );
          const markerLeft = markerPixels.x - minX;
          const markerTop = markerPixels.y - minY;
          markerEl.style.transform = `translate3d(${Math.round(markerLeft)}px, ${Math.round(markerTop)}px, 0) translate(-50%, -100%)`;
        }
      } else {
        const markerEl = markerContainer.querySelector('.carto-project-marker');
        if (markerEl) markerEl.remove();
        projectMarkerDomDirty = false;
      }

      // Render nearby markers (safe DOM only)
      if (nearbyDomDirty) {
        rebuildNearbyMarkerDom();
      }
      const nearbyGroup = markerContainer.querySelector('.carto-nearby-markers-group');
      if (nearbyGroup) {
        const markerEls = nearbyGroup.children;
        for (let i = 0; i < nearbyMarkers.length; i++) {
          const m = nearbyMarkers[i];
          const el = markerEls[i] as HTMLElement | undefined;
          if (el) {
            const p = projectLatLng(m.coordinates.latitude, m.coordinates.longitude, currentZoom);
            const left = p.x - minX;
            const top = p.y - minY;
            el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) translate(-50%, -50%)`;
          }
        }
      }
    };

    const fitBoundsInternal = (points: MapCoordinates[], paddingPx = 64) => {
      if (destroyed) return;
      const width = container.clientWidth || 600;
      const height = container.clientHeight || 340;
      const fitted = computeFitViewport(points, width, height, {
        minZoom,
        maxZoom: Math.min(maxZoom, 16),
        paddingPx,
      });
      if (!fitted) return;
      currentCenter = fitted.center;
      currentZoom = fitted.zoom;
      render();
      if (config.onViewportChange) {
        config.onViewportChange({ center: currentCenter, zoom: currentZoom });
      }
    };

    // Pointer events for panning
    const onPointerDown = (e: PointerEvent) => {
      if (destroyed || e.button !== 0) return;
      isDragging = true;
      startPointerX = e.clientX;
      startPointerY = e.clientY;
      startCenterPixels = projectLatLng(currentCenter.latitude, currentCenter.longitude, currentZoom);
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Safe ignore
      }
      container.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (destroyed) return;
      if (isDraggingMarker && currentMarker) {
        const dx = e.clientX - startPointerX;
        const dy = e.clientY - startPointerY;
        const nextCoords = unprojectPixels(
          startMarkerPixels.x + dx,
          startMarkerPixels.y + dy,
          currentZoom
        );
        currentMarker = {
          ...currentMarker,
          coordinates: nextCoords,
        };
        render();
        return;
      }
      if (!isDragging) return;
      const dx = e.clientX - startPointerX;
      const dy = e.clientY - startPointerY;
      const newCenterPixels = {
        x: startCenterPixels.x - dx,
        y: startCenterPixels.y - dy,
      };
      currentCenter = unprojectPixels(newCenterPixels.x, newCenterPixels.y, currentZoom);
      render();
      if (config.onViewportChange) {
        config.onViewportChange({ center: currentCenter, zoom: currentZoom });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDraggingMarker) {
        isDraggingMarker = false;
        try {
          container.releasePointerCapture(e.pointerId);
        } catch {
          // Safe ignore
        }
        container.style.cursor = 'grab';
        if (currentMarker && config.onMarkerDragEnd) {
          config.onMarkerDragEnd({ ...currentMarker.coordinates });
        }
        return;
      }
      if (!isDragging) return;
      isDragging = false;
      try {
        container.releasePointerCapture(e.pointerId);
      } catch {
        // Safe ignore
      }
      container.style.cursor = 'grab';

      if (Math.hypot(e.clientX - startPointerX, e.clientY - startPointerY) < 6 && config.onClick) {
        const rect = container.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const clickY = e.clientY - rect.top;
        const width = container.clientWidth || 600;
        const height = container.clientHeight || 340;
        const centerPixels = projectLatLng(currentCenter.latitude, currentCenter.longitude, currentZoom);
        const minX = centerPixels.x - width / 2;
        const minY = centerPixels.y - height / 2;
        const clickedPixels = { x: minX + clickX, y: minY + clickY };
        const clickedCoords = unprojectPixels(clickedPixels.x, clickedPixels.y, currentZoom);
        config.onClick(clickedCoords);
      }
    };

    container.style.cursor = 'grab';
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('pointercancel', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!destroyed) render();
    });
    resizeObserver.observe(container);

    requestAnimationFrame(() => {
      if (!destroyed) {
        if (config.autoFitMarkers && currentMarker && nearbyMarkers.length > 0) {
          fitBoundsInternal([
            currentMarker.coordinates,
            ...nearbyMarkers.slice(0, 8).map(m => m.coordinates),
          ]);
        } else {
          render();
        }
        if (config.onLoad) config.onLoad();
      }
    });

    return {
      setCenter: (coords: MapCoordinates, zoom?: number) => {
        if (!validateCartoCoordinates(coords)) return;
        currentCenter = { ...coords };
        if (typeof zoom === 'number') {
          currentZoom = Math.max(minZoom, Math.min(maxZoom, zoom));
        }
        render();
        if (config.onViewportChange) {
          config.onViewportChange({ center: currentCenter, zoom: currentZoom });
        }
      },
      setZoom: (zoom: number) => {
        currentZoom = Math.max(minZoom, Math.min(maxZoom, zoom));
        render();
        if (config.onViewportChange) {
          config.onViewportChange({ center: currentCenter, zoom: currentZoom });
        }
      },
      getZoom: () => currentZoom,
      getCenter: () => ({ ...currentCenter }),
      setMarker: (marker: MapMarker | null) => {
        currentMarker =
          marker && validateCartoCoordinates(marker.coordinates) ? { ...marker } : null;
        projectMarkerDomDirty = true;
        render();
      },
      setReferenceMarker: (marker: MapMarker | null) => {
        referenceMarker =
          marker && validateCartoCoordinates(marker.coordinates) ? { ...marker } : null;
        referenceMarkerDomDirty = true;
        render();
      },
      setNearbyMarkers: (markers: MapMarker[]) => {
        nearbyMarkers = (markers || []).filter(m => validateCartoCoordinates(m?.coordinates));
        nearbyDomDirty = true;
        render();
      },
      setSelectedMarker: (markerId: string | null) => {
        selectedMarkerId = markerId;
        nearbyDomDirty = true;
        render();
      },
      setRouteGeometry: (route: MapRouteGeometry | null) => {
        routeGeometry = route;
        render();
      },
      fitBounds: (points: MapCoordinates[], paddingPx?: number) => {
        fitBoundsInternal(points, paddingPx);
      },
      resize: () => {
        if (!destroyed) render();
      },
      destroy: () => {
        destroyed = true;
        resizeObserver.disconnect();
        container.removeEventListener('pointerdown', onPointerDown);
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerup', onPointerUp);
        container.removeEventListener('pointercancel', onPointerUp);
        while (tileContainer.firstChild) tileContainer.removeChild(tileContainer.firstChild);
        while (markerContainer.firstChild) markerContainer.removeChild(markerContainer.firstChild);
        while (routeSvg.firstChild) routeSvg.removeChild(routeSvg.firstChild);
        attrEl.remove();
        tileContainer.remove();
        routeSvg.remove();
        markerContainer.remove();
        loadedTiles.clear();
      },
    };
  }
}

export const cartoMapProvider = new CartoMapProvider();
