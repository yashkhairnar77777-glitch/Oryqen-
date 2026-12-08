import { useState } from 'react';
import type { RevenueSeriesPoint } from '../../data/demoData';
import { formatInr, formatNumber } from '../../lib/formatters';

interface RevenueAreaChartProps {
  data: RevenueSeriesPoint[];
}

export function RevenueAreaChart({ data }: RevenueAreaChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center text-sm text-slate-500">
        No revenue series available.
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 32;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxRev = Math.max(...data.map((d) => d.revenueInr), 1);
  const niceMax = Math.ceil(maxRev / 50000) * 50000 || maxRev;

  const points = data.map((d, i) => {
    const x =
      data.length === 1
        ? padLeft + innerW / 2
        : padLeft + (i / (data.length - 1)) * innerW;
    const y = padTop + innerH - (d.revenueInr / niceMax) * innerH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padTop + innerH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-3">
          <span className="font-medium text-slate-200">{activePoint.label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-blue-400">
            {formatInr(activePoint.revenueInr)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums text-slate-400">
            {formatNumber(activePoint.confirmedPayments)} confirmed payments
          </span>
        </div>
        <span className="text-[11px] text-slate-500">Hover points to inspect period</span>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full select-none"
          role="img"
          aria-label="Revenue trend chart"
        >
          <defs>
            <linearGradient id="oryqenRevFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {gridTicks.map((ratio) => {
            const y = padTop + innerH * (1 - ratio);
            const val = Math.round(niceMax * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="rgba(148,163,184,0.12)"
                  strokeDasharray="3 4"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {val === 0 ? '₹0' : `₹${Math.round(val / 1000)}k`}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="url(#oryqenRevFill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#3B82F6"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {hoveredIdx !== null && (
            <line
              x1={points[hoveredIdx].x}
              y1={padTop}
              x2={points[hoveredIdx].x}
              y2={padTop + innerH}
              stroke="rgba(59,130,246,0.35)"
              strokeWidth="1"
            />
          )}

          {points.map((pt, i) => {
            const isActive = hoveredIdx === i;
            return (
              <g key={pt.label}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 5 : 3.2}
                  fill={isActive ? '#60A5FA' : '#0D1322'}
                  stroke="#3B82F6"
                  strokeWidth="2"
                />
                <text
                  x={pt.x}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-400 font-mono text-[11px]"
                >
                  {pt.label}
                </text>
                <rect
                  x={pt.x - innerW / (data.length * 2)}
                  y={padTop}
                  width={innerW / data.length}
                  height={innerH + 20}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface RegistrationsBarChartProps {
  data: RevenueSeriesPoint[];
}

export function RegistrationsBarChart({ data }: RegistrationsBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  if (data.length === 0) return null;

  const maxReg = Math.max(...data.map((d) => d.registrations), 1);

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between text-xs text-slate-400">
        <span>
          {hoveredIdx !== null ? (
            <>
              <span className="font-medium text-slate-200">{data[hoveredIdx].label}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-blue-400">
                {formatNumber(data[hoveredIdx].registrations)} new student accounts
              </span>
            </>
          ) : (
            <span>Monthly student onboarding velocity</span>
          )}
        </span>
        <span className="font-mono tabular-nums text-slate-300">
          Peak {formatNumber(maxReg)}
        </span>
      </div>

      <div className="flex h-44 items-end gap-3 pt-4">
        {data.map((point, idx) => {
          const pct = Math.max(8, Math.round((point.registrations / maxReg) * 100));
          const isHovered = hoveredIdx === idx;
          return (
            <button
              key={point.label}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              className="group flex flex-1 flex-col items-center gap-2 focus:outline-none"
            >
              <span className="font-mono text-[11px] tabular-nums text-slate-400 transition-colors group-hover:text-white">
                {point.registrations}
              </span>
              <div className="flex h-28 w-full items-end rounded-md bg-white/[0.03] p-1">
                <div
                  style={{ height: `${pct}%` }}
                  className={`w-full rounded-sm transition-colors duration-150 ${
                    isHovered
                      ? 'bg-blue-400'
                      : 'bg-blue-600/80 group-hover:bg-blue-500'
                  }`}
                />
              </div>
              <span className="font-mono text-[11px] text-slate-400">{point.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
