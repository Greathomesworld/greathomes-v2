'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import type { AdminLocationIntelligenceOverviewDto } from '@/src/domain/locationIntelligence/entities';

interface KolkataCorridorSvgMapProps {
  corridors: AdminLocationIntelligenceOverviewDto['corridorDemand'];
}

// Bounding box covering Greater Kolkata Metropolitan Area (Howrah to New Town, Joka to Dum Dum)
const MIN_LAT = 22.42;
const MAX_LAT = 22.68;
const MIN_LNG = 88.24;
const MAX_LNG = 88.54;

const SVG_W = 600;
const SVG_H = 380;
const PAD_X = 48;
const PAD_Y = 34;

function projectToSvg(lat: number, lng: number): { x: number; y: number } {
  const nx = (lng - MIN_LNG) / (MAX_LNG - MIN_LNG);
  const ny = (MAX_LAT - lat) / (MAX_LAT - MIN_LAT);
  const clampedX = Math.max(0.04, Math.min(0.96, nx));
  const clampedY = Math.max(0.06, Math.min(0.94, ny));
  return {
    x: Number((PAD_X + clampedX * (SVG_W - PAD_X * 2)).toFixed(1)),
    y: Number((PAD_Y + clampedY * (SVG_H - PAD_Y * 2)).toFixed(1)),
  };
}

// Reference points for Hooghly River & EM Bypass subtle cartographic orientation
const HOOGHLY_POINTS: Array<[number, number]> = [
  [22.675, 88.362],
  [22.645, 88.361],
  [22.615, 88.365],
  [22.585, 88.348],
  [22.565, 88.338],
  [22.548, 88.322],
  [22.525, 88.295],
  [22.495, 88.268],
  [22.455, 88.252],
];

const EM_BYPASS_POINTS: Array<[number, number]> = [
  [22.615, 88.405],
  [22.585, 88.404],
  [22.555, 88.401],
  [22.525, 88.401],
  [22.495, 88.399],
  [22.468, 88.397],
];

function buildSvgPolyline(coords: Array<[number, number]>): string {
  return coords
    .map(([lat, lng]) => {
      const p = projectToSvg(lat, lng);
      return `${p.x},${p.y}`;
    })
    .join(' ');
}

export function KolkataCorridorSvgMap({ corridors }: KolkataCorridorSvgMapProps) {
  const plotted = corridors.filter(
    (c) => c.latitude !== null && c.longitude !== null
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    plotted[0]?.locationId || null
  );

  const maxHits = Math.max(1, ...plotted.map((c) => c.visitorHits));
  const selected =
    plotted.find((c) => c.locationId === selectedId) || plotted[0] || null;

  const hooghlyPath = buildSvgPolyline(HOOGHLY_POINTS);
  const bypassPath = buildSvgPolyline(EM_BYPASS_POINTS);

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl border border-neutral-200 bg-[#FAFAF8] overflow-hidden">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Kolkata Metropolitan Area Residential Corridor Demand Map"
        >
          {/* Subtle architectural graticule */}
          {[0.25, 0.5, 0.75].map((frac) => (
            <g key={frac}>
              <line
                x1={PAD_X + frac * (SVG_W - PAD_X * 2)}
                y1={PAD_Y}
                x2={PAD_X + frac * (SVG_W - PAD_X * 2)}
                y2={SVG_H - PAD_Y}
                stroke="#E5E5E0"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <line
                x1={PAD_X}
                y1={PAD_Y + frac * (SVG_H - PAD_Y * 2)}
                x2={SVG_W - PAD_X}
                y2={PAD_Y + frac * (SVG_H - PAD_Y * 2)}
                stroke="#E5E5E0"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
            </g>
          ))}

          {/* Hooghly River */}
          <polyline
            points={hooghlyPath}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="164"
            y="214"
            fill="#94A3B8"
            fontSize="9"
            fontWeight="600"
            letterSpacing="1.4"
            transform="rotate(-48 164 214)"
          >
            HOOGHLY RIVER
          </text>

          {/* EM Bypass Arterial */}
          <polyline
            points={bypassPath}
            fill="none"
            stroke="#D6D3D1"
            strokeWidth="2.5"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
          <text
            x="332"
            y="246"
            fill="#A8A29E"
            fontSize="8.5"
            fontWeight="600"
            letterSpacing="1"
            transform="rotate(88 332 246)"
          >
            EM BYPASS
          </text>

          {/* Plotted Corridor Nodes */}
          {plotted.map((corridor) => {
            const { x, y } = projectToSvg(corridor.latitude!, corridor.longitude!);
            const intensity = corridor.visitorHits / maxHits;
            const radius = 6 + intensity * 12;
            const isSelected = selected?.locationId === corridor.locationId;
            const hasGps = corridor.gpsHits > 0;

            return (
              <g
                key={corridor.locationId || corridor.locationName}
                className="cursor-pointer"
                onMouseEnter={() => setSelectedId(corridor.locationId)}
                onClick={() => setSelectedId(corridor.locationId)}
              >
                {/* Outer Demand Halo */}
                <circle
                  cx={x}
                  cy={y}
                  r={radius + (isSelected ? 5 : 2)}
                  fill={hasGps ? 'rgba(232, 93, 63, 0.16)' : 'rgba(17, 17, 17, 0.08)'}
                  stroke={isSelected ? '#E85D3F' : 'none'}
                  strokeWidth={isSelected ? 1.5 : 0}
                />
                {/* Core Marker */}
                <circle
                  cx={x}
                  cy={y}
                  r={Math.max(4.5, radius * 0.58)}
                  fill={hasGps ? '#E85D3F' : '#111111'}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                {/* Corridor Label */}
                <text
                  x={x}
                  y={y - radius - 5}
                  textAnchor="middle"
                  fill={isSelected ? '#111111' : '#525252'}
                  fontSize={isSelected ? '10.5' : '9.5'}
                  fontWeight={isSelected ? '700' : '600'}
                >
                  {corridor.locationName}
                </text>
              </g>
            );
          })}

          {/* Corner Scale & Projection Note */}
          <text x="14" y="20" fill="#737373" fontSize="9.5" fontWeight="600">
            KOLKATA METROPOLITAN CORRIDORS (FIRST-PARTY SVG)
          </text>
          <text x="586" y="366" textAnchor="end" fill="#A3A3A3" fontSize="8.5">
            22.42°N – 22.68°N · 88.24°E – 88.54°E
          </text>
        </svg>
      </div>

      {/* Selected Corridor Summary Strip & Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-neutral-50 border border-neutral-200 text-xs">
        {selected ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-display font-bold text-neutral-900">
              {selected.locationName}
            </span>
            <span className="text-neutral-600 tabular-nums">
              <strong className="text-neutral-900">{selected.visitorHits}</strong> geo hits
            </span>
            <span className="text-neutral-600 tabular-nums">
              <strong className="text-[#E85D3F]">{selected.gpsHits}</strong> GPS hits
            </span>
            <span className="text-neutral-600 tabular-nums">
              <strong className="text-emerald-700">{selected.activeInterestsCount ?? 0}</strong> active interests
            </span>
            <span className="text-neutral-600 tabular-nums">
              <strong className="text-neutral-900">{selected.publishedProjectsCount}</strong> projects
            </span>
            {selected.avgDistanceKm !== null && (
              <span className="text-neutral-500 tabular-nums">
                Avg {selected.avgDistanceKm.toFixed(1)} km
              </span>
            )}
            <Link
              href={`/admin/intelligence/customers?preferredLocation=${encodeURIComponent(
                selected.locationName
              )}`}
              className="font-display font-semibold text-[#E85D3F] hover:underline"
            >
              View Buyers →
            </Link>
          </div>
        ) : (
          <span className="text-neutral-500">
            Corridor nodes populate as visitors browse Kolkata micro-markets.
          </span>
        )}

        <div className="flex items-center gap-3 text-[11px] text-neutral-500 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E85D3F] inline-block" />
            GPS + IP Demand
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#111111] inline-block" />
            IP / Inventory Node
          </span>
        </div>
      </div>
    </div>
  );
}
