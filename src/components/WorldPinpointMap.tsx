import React from 'react';
import type { MessageOrigin, VerdictType } from '../types';

interface TracedPoint {
  ipAddress: string;
  locationName: string;
  latitude: number;
  longitude: number;
  asn: string;
  isp: string;
}

interface WorldPinpointMapProps {
  origins: MessageOrigin[];
  selectedOriginId: string | null;
  onSelectOrigin: (id: string) => void;
  tracedPoint?: TracedPoint | null;
}

function projectLon(lon: number): number {
  return ((lon + 180) / 360) * 1000;
}

function projectLat(lat: number): number {
  return ((90 - lat) / 180) * 500;
}

function verdictColor(verdict: VerdictType): string {
  switch (verdict) {
    case 'Confirmed Scam':
      return '#dc2626';
    case 'High-Risk Phishing':
      return '#d97706';
    case 'Suspicious Mass':
      return '#0284c7';
    case 'Legitimate':
      return '#16a34a';
  }
}

// Simplified clean world continent silhouettes in Equirectangular projection (1000x500)
const CONTINENT_PATHS = [
  // North America
  'M 92,72 L 155,62 L 245,58 L 315,75 L 330,108 L 288,132 L 265,165 L 242,195 L 222,212 L 208,236 L 190,224 L 175,198 L 145,172 L 122,135 L 82,110 Z',
  // Greenland
  'M 342,35 L 408,28 L 422,55 L 385,82 L 348,74 Z',
  // South America
  'M 235,244 L 278,248 L 330,278 L 342,315 L 315,368 L 288,415 L 268,448 L 254,432 L 250,382 L 236,335 L 224,282 Z',
  // Europe
  'M 458,76 L 520,62 L 585,68 L 605,98 L 575,126 L 538,138 L 495,142 L 468,125 L 452,102 Z',
  // Africa
  'M 462,155 L 522,150 L 572,168 L 602,208 L 615,245 L 588,295 L 568,358 L 542,382 L 522,352 L 512,302 L 485,265 L 450,232 L 444,188 Z',
  // Madagascar
  'M 612,312 L 626,308 L 624,344 L 608,348 Z',
  // Asia
  'M 588,62 L 685,52 L 815,58 L 912,82 L 892,126 L 845,152 L 828,188 L 788,218 L 758,242 L 732,216 L 705,245 L 682,212 L 635,204 L 598,176 L 578,132 Z',
  // SE Asia / Indonesia Islands
  'M 762,256 L 802,254 L 828,268 L 785,274 Z',
  'M 835,168 L 856,162 L 862,188 L 842,192 Z',
  // Australia
  'M 782,315 L 855,305 L 892,332 L 885,378 L 845,392 L 792,374 L 775,342 Z',
  // New Zealand
  'M 922,382 L 942,372 L 938,405 L 918,412 Z',
];

export const WorldPinpointMap: React.FC<WorldPinpointMapProps> = ({
  origins,
  selectedOriginId,
  onSelectOrigin,
  tracedPoint,
}) => {
  const selectedOrigin = origins.find((o) => o.id === selectedOriginId) ?? null;
  const focusLat = tracedPoint ? tracedPoint.latitude : selectedOrigin?.latitude ?? null;
  const focusLon = tracedPoint ? tracedPoint.longitude : selectedOrigin?.longitude ?? null;

  const focusX = focusLon !== null ? projectLon(focusLon) : null;
  const focusY = focusLat !== null ? projectLat(focusLat) : null;

  return (
    <div className="relative w-full bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/95 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span className="font-medium text-white">Global IP Origin & Blast Radius</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-slate-400 tabular-nums">
              {origins.length} tracked {origins.length === 1 ? 'origin' : 'origins'}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
              Confirmed Scam
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              High-Risk Phishing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              Legitimate
            </span>
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Pinpoints each sender IP&apos;s geographic coordinates and recipient reach; click any marker to inspect its method and protection status.
        </p>
      </div>

      <div className="relative w-full aspect-[2/1] max-h-[380px]">
        <svg
          viewBox="0 0 1000 500"
          className="w-full h-full block select-none"
          role="img"
          aria-label="World map plotting tracked message origin IP coordinates"
        >
          <rect x="0" y="0" width="1000" height="500" fill="#0f172a" />

          {/* Graticule Grid (30-degree intervals) */}
          <g stroke="#1e293b" strokeWidth="0.75">
            {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => {
              const x = projectLon(lon);
              return <line key={`lon-${lon}`} x1={x} y1={0} x2={x} y2={500} />;
            })}
            {[-60, -30, 0, 30, 60].map((lat) => {
              const y = projectLat(lat);
              return (
                <line
                  key={`lat-${lat}`}
                  x1={0}
                  y1={y}
                  x2={1000}
                  y2={y}
                  strokeDasharray={lat === 0 ? undefined : '3 3'}
                />
              );
            })}
          </g>

          {/* Landmass Silhouettes */}
          <g fill="#1e293b" stroke="#334155" strokeWidth="1">
            {CONTINENT_PATHS.map((d, idx) => (
              <path key={idx} d={d} />
            ))}
          </g>

          {/* Active Crosshair for Selected Origin or Traced IP */}
          {focusX !== null && focusY !== null && (
            <g pointerEvents="none">
              <line
                x1={focusX}
                y1={0}
                x2={focusX}
                y2={500}
                stroke="#38bdf8"
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity="0.65"
              />
              <line
                x1={0}
                y1={focusY}
                x2={1000}
                y2={focusY}
                stroke="#38bdf8"
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity="0.65"
              />
              <circle
                cx={focusX}
                cy={focusY}
                r="22"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.25"
                opacity="0.8"
              />
            </g>
          )}

          {/* Tracked Origins */}
          {origins.map((origin) => {
            const cx = projectLon(origin.longitude);
            const cy = projectLat(origin.latitude);
            const color = verdictColor(origin.verdict);
            const isSelected = origin.id === selectedOriginId && !tracedPoint;
            const radius = Math.max(5.5, Math.min(16, 4 + Math.sqrt(origin.recipientsReached) * 0.35));

            return (
              <g
                key={origin.id}
                className="cursor-pointer"
                onClick={() => onSelectOrigin(origin.id)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius + 6}
                  fill={color}
                  opacity={isSelected ? 0.28 : 0.14}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill={color}
                  stroke={isSelected ? '#ffffff' : '#0f172a'}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                <title>
                  {`${origin.label} (${origin.ipAddress}) · ${origin.locationName} · ${origin.recipientsReached} recipients`}
                </title>
              </g>
            );
          })}

          {/* Traced IP Pinpoint Marker */}
          {tracedPoint && (
            <g pointerEvents="none">
              <circle
                cx={projectLon(tracedPoint.longitude)}
                cy={projectLat(tracedPoint.latitude)}
                r="10"
                fill="#38bdf8"
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <circle
                cx={projectLon(tracedPoint.longitude)}
                cy={projectLat(tracedPoint.latitude)}
                r="3"
                fill="#0f172a"
              />
            </g>
          )}
        </svg>

        {/* Bottom Coordinate Bar Overlay */}
        {(tracedPoint || selectedOrigin) && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-xl bg-slate-950/90 backdrop-blur-sm border border-slate-700/80 rounded-lg px-3.5 py-2.5 text-xs text-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-mono font-semibold text-sky-400">
              {tracedPoint ? tracedPoint.ipAddress : selectedOrigin?.ipAddress}
            </span>
            <span className="text-slate-300">
              {tracedPoint ? tracedPoint.locationName : selectedOrigin?.locationName}
            </span>
            <span className="font-mono text-slate-400 tabular-nums">
              {focusLat?.toFixed(4)}°, {focusLon?.toFixed(4)}°
            </span>
            <span className="text-slate-400 truncate max-w-[220px]">
              {tracedPoint ? `${tracedPoint.asn} · ${tracedPoint.isp}` : `${selectedOrigin?.asn} · ${selectedOrigin?.isp}`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
