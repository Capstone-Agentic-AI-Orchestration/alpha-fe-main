import { useId, useState } from 'react';
import type { KpiPoint, KpiUnit } from '@/shared/types/operations';
import { formatKpiValue } from './serviceLevelFormat';

/**
 * Single-series charts for the service-level metrics. One series needs no
 * legend: the title names it. The line is 2px, markers ≥ 8px, the grid is
 * recessive, and the target is a dashed reference line (its value is in the chart caption, so it never collides).
 * The trend chart labels the top and bottom of its scale, so a small dip does not read as a cliff.
 * Every point has a hover tooltip with its week and value.
 */

const weekLabel = (point: KpiPoint) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(point.from));

interface Padding { left: number; right: number; top: number; bottom: number }
interface Scale { x: (index: number) => number; y: (value: number) => number; min: number; max: number }

/** A round step for a span: 1, 2 or 5 times a power of ten, for about four intervals. Times step in whole hours once the span is two hours or more. */
function roundStep(span: number, unit: KpiUnit): number {
  if (unit === 'minutes' && span >= 120) return roundStep(span / 60, 'count') * 60;
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find(candidate => raw / power <= candidate) ?? 10) * power;
}

function scale(points: KpiPoint[], target: number | null, unit: KpiUnit, width: number, height: number, pad: Padding): Scale {
  const values = points.map(point => point.value).filter((value): value is number => value !== null);
  if (target !== null) values.push(target);
  let min = Math.min(...values); let max = Math.max(...values);
  if (!values.length) { min = 0; max = 1; }
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  min -= span * 0.12; max += span * 0.12;
  // Round ends, so the scale reads 0%–100% or 0–15 rather than 26.5%–96.8%.
  const tick = roundStep(max - min, unit);
  min = Math.floor(min / tick) * tick; max = Math.ceil(max / tick) * tick;
  // The scale stays within what the unit allows: no negative counts or times, no rate above 100%.
  if (values.every(value => value >= 0)) min = Math.max(0, min);
  if (unit === '%') max = Math.min(100, max);
  const step = points.length > 1 ? (width - pad.left - pad.right) / (points.length - 1) : 0;
  return {
    x: index => pad.left + index * step,
    y: value => pad.top + (1 - (value - min) / (max - min)) * (height - pad.top - pad.bottom),
    min, max,
  };
}

/** Joins measured weeks; a week with no data breaks the line rather than inventing a value. */
function paths(points: KpiPoint[], s: Scale): string[] {
  const segments: string[] = [];
  let current = '';
  points.forEach((point, index) => {
    if (point.value === null) { if (current) segments.push(current); current = ''; return; }
    current += `${current ? 'L' : 'M'}${s.x(index).toFixed(1)},${s.y(point.value).toFixed(1)}`;
  });
  if (current) segments.push(current);
  return segments;
}

/** The trend in a stat tile: earlier weeks in the de-emphasis ink, the latest week in the accent. */
export function KpiSparkline({ points, unit, label }: Readonly<{ points: KpiPoint[]; unit: KpiUnit; label: string }>) {
  const width = 112; const height = 28;
  const measured = points.filter(point => point.value !== null);
  if (measured.length < 2) return <span className="text-[10px] text-content-muted">{measured.length ? 'One week measured' : 'No weekly history yet'}</span>;
  const s = scale(points, null, unit, width, height, { left: 4, right: 4, top: 4, bottom: 4 });
  const lastIndex = points.map(point => point.value !== null).lastIndexOf(true);
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" className="overflow-visible"
    aria-label={`${label}, last ${points.length} weeks: ${points.map(point => formatKpiValue(point.value, unit)).join(', ')}`}>
    {paths(points, s).map((d, index) => <path key={index} d={d} fill="none" stroke="rgb(var(--ui-text-muted))" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" opacity={0.7} />)}
    {points.map((point, index) => point.value === null ? null : <g key={point.from}>
      <circle cx={s.x(index)} cy={s.y(point.value)} r={index === lastIndex ? 3 : 0} fill="rgb(var(--ui-action))"
        stroke="rgb(var(--ui-surface))" strokeWidth={1.5} />
      <circle cx={s.x(index)} cy={s.y(point.value)} r={7} fill="transparent">
        <title>{`Week of ${weekLabel(point)}: ${formatKpiValue(point.value, unit)}`}</title>
      </circle>
    </g>)}
  </svg>;
}

/** An 8-week trend with the target as a reference line, and a hover tooltip per week. */
export function KpiTrendChart({ points, unit, target, label }: Readonly<{ points: KpiPoint[]; unit: KpiUnit; target: number | null; label: string }>) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const width = 320; const height = 120;
  const pad = { left: 44, right: 10, top: 10, bottom: 22 };
  const s = scale(points, target, unit, width, height, pad);
  const plotWidth = width - pad.left - pad.right;
  const measured = points.some(point => point.value !== null);
  const active = hover === null ? null : points[hover] ?? null;
  return <div className="relative">
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full overflow-visible" role="img" aria-labelledby={id}
      onMouseLeave={() => setHover(null)}>
      <title id={id}>{`${label} by week: ${points.map(point => `${weekLabel(point)} ${formatKpiValue(point.value, unit)}`).join('; ')}`
        + (target !== null ? `; target ${formatKpiValue(target, unit)}` : '')}</title>
      <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} stroke="rgb(var(--ui-divider))" strokeWidth={1} />
      {measured && [s.max, s.min].map(value => <text key={value} x={pad.left - 6} y={s.y(value) + 3} textAnchor="end" className="fill-content-muted" fontSize={9}>
        {formatKpiValue(value, unit)}</text>)}
      {target !== null && <g>
        <line x1={pad.left} x2={width - pad.right} y1={s.y(target)} y2={s.y(target)} stroke="rgb(var(--ui-text-muted))" strokeWidth={1} strokeDasharray="4 4" />
      </g>}
      {measured && paths(points, s).map((d, index) => <path key={index} d={d} fill="none" stroke="rgb(var(--ui-action))" strokeWidth={2}
        strokeLinecap="round" strokeLinejoin="round" />)}
      {active && <line x1={s.x(hover!)} x2={s.x(hover!)} y1={pad.top} y2={height - pad.bottom} stroke="rgb(var(--ui-divider))" strokeWidth={1} />}
      {points.map((point, index) => <g key={point.from}>
        {point.value !== null && <circle cx={s.x(index)} cy={s.y(point.value)} r={hover === index ? 4.5 : 3} fill="rgb(var(--ui-action))"
          stroke="rgb(var(--ui-surface))" strokeWidth={2} />}
        {(points.length - 1 - index) % 2 === 0 && <text x={s.x(index)} y={height - 6} textAnchor="middle"
          className="fill-content-muted" fontSize={9}>{weekLabel(point)}</text>}
        <rect x={s.x(index) - plotWidth / (points.length * 2)} y={0} width={plotWidth / points.length} height={height}
          fill="transparent" onMouseEnter={() => setHover(index)} />
      </g>)}
      {!measured && <text x={width / 2} y={height / 2} textAnchor="middle" className="fill-content-muted" fontSize={11}>No weekly data yet</text>}
    </svg>
    {active && <div role="status" className="pointer-events-none absolute top-0 rounded-md border border-divider bg-surface px-2 py-1 text-[11px] shadow-sm"
      style={{ left: `${Math.min(70, Math.max(0, (s.x(hover!) / width) * 100 - 15))}%` }}>
      <div className="text-content-muted">Week of {weekLabel(active)}</div>
      <div className="font-semibold tabular-nums text-content">{formatKpiValue(active.value, unit)}</div>
    </div>}
  </div>;
}
