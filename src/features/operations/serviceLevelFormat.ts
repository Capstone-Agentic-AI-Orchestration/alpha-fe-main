import type { KpiId, KpiUnit, KpiValue } from '@/shared/types/operations';

/** How a measured value reads, in its unit. */
export function formatKpiValue(value: number | null, unit: KpiUnit): string {
  if (value === null || !Number.isFinite(value)) return '—';
  switch (unit) {
    case '%': return `${trim(value, value >= 99 && value < 100 ? 2 : 1)}%`;
    case 'count': return String(Math.round(value));
    case 'minutes': return formatDuration(value);
    case 'score': return `${trim(value, 2)} / 5`;
    case 'rounds': return `${trim(value, 1)} rounds`;
    case 'days': return `${trim(value, 1)} days`;
  }
}

/** "42 min", "3.5 h", "2.1 d". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 1440) return `${trim(minutes / 60, 1)} h`;
  return `${trim(minutes / 1440, 1)} d`;
}

function trim(value: number, digits: number): string {
  return Number(value.toFixed(digits)).toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** A difference in the KPI's unit: points (percentage points) for rates. */
export function formatDifference(value: number, unit: KpiUnit): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
  const size = Math.abs(value);
  switch (unit) {
    case '%': return `${sign}${trim(size, 1)} ${size === 1 ? 'point' : 'points'}`;
    case 'minutes': return `${sign}${formatDuration(size)}`;
    case 'score': return `${sign}${trim(size, 2)}`;
    case 'count': return `${sign}${Math.round(size)}`;
    default: return `${sign}${trim(size, 1)}`;
  }
}

/** "≥ 95%" for higher-is-better, "≤ 30 min" for lower-is-better. */
export function formatTarget(kpi: Pick<KpiValue, 'target' | 'unit' | 'direction'>): string {
  if (kpi.target === null) return 'No target';
  return `${kpi.direction === 'higher' ? '≥' : '≤'} ${formatKpiValue(kpi.target, kpi.unit)}`;
}

/** A change from the week before as an arrow and its size: "▲ 50 pts", "▼ 17.2 h", "▲ 8"; "No change" at zero. */
export function formatChange(change: number, unit: KpiUnit): string {
  if (change === 0) return 'No change';
  const arrow = change > 0 ? '▲' : '▼';
  const size = Math.abs(change);
  return unit === '%' ? `${arrow} ${trim(size, 1)} pts` : `${arrow} ${formatDifference(size, unit).slice(1)}`;
}

/** Where a metric's target comes from, in the same words everywhere: a contract, the company standard, or the built-in default. */
export function targetSourceLabel(source: KpiValue['targetSource']): string | null {
  switch (source) {
    case 'agreed': return 'Contract';
    case 'set': case 'standard': return 'Company standard';
    case 'default': return 'Built-in default';
    default: return null;
  }
}

export type KpiStatus = 'met' | 'missed' | 'unmeasured' | 'no_target';
export function kpiStatus(kpi: Pick<KpiValue, 'value' | 'target' | 'gap'>): KpiStatus {
  if (kpi.value === null) return 'unmeasured';
  if (kpi.target === null || kpi.gap === null) return 'no_target';
  return kpi.gap <= 0 ? 'met' : 'missed';
}
export const STATUS_LABEL: Record<KpiStatus, string> = {
  met: 'Target met', missed: 'Target missed', unmeasured: 'Not measured yet', no_target: 'No target set',
};
export const STATUS_TONE: Record<KpiStatus, string> = {
  met: 'text-status-success', missed: 'text-status-danger', unmeasured: 'text-content-muted', no_target: 'text-content-muted',
};

/** Whether a change is an improvement for this KPI: green when better, red when worse. */
export function changeTone(change: number | null, direction: 'higher' | 'lower'): string {
  if (change === null || change === 0) return 'text-content-muted';
  return (change > 0) === (direction === 'higher') ? 'text-status-success' : 'text-status-danger';
}

/** The gap to target, in words: "2.5 points short" (higher is better), "4 over target" (lower is better). */
export function gapLabel(kpi: Pick<KpiValue, 'gap' | 'unit' | 'value' | 'target' | 'direction'>): string {
  if (kpi.gap === null) return '';
  if (kpi.gap === 0) return 'on target';
  const size = formatDifference(Math.abs(kpi.gap), kpi.unit).replace(/^[+−±]/, '');
  if (kpi.gap < 0) return `${size} better than target`;
  return kpi.direction === 'lower' ? `${size} over target` : `${size} short`;
}

/** Why a metric has no value yet: the data it needs. */
export const EMPTY_HINT: Record<string, string> = {
  availability: 'Starts once a live site is hosted and checked.',
  response_compliance: 'Needs client requests answered in the last 30 days.',
  resolution_compliance: 'Needs client requests closed or marked done in the last 30 days.',
  sla_breaches: 'Needs client requests with a priority.',
  at_risk_tickets: 'Needs client requests with a priority.',
  first_response_minutes: 'Needs client requests answered in the last 30 days.',
  milestone_on_time: 'Needs milestones completed in the last 30 days.',
  sla_attainment: 'Needs projects with service levels recorded in their contract.',
  csat: 'Needs clients to rate a final delivery.',
  mtrs_minutes: 'Needs an outage on a live site that was fixed.',
  change_success: 'Needs finished releases to a live site.',
  uat_first_pass: 'Needs a reviewed first client test round.',
  revision_rounds: 'Needs projects in development.',
  backlog_age_days: 'No open client requests.',
  task_on_time: 'Needs tasks with a due date finished in the last 30 days.',
};

/** What a metric counts, so its sample reads "12 requests" rather than "n = 12". */
const SAMPLE_NOUN: Record<KpiId, string> = {
  availability: 'health check', response_compliance: 'request', resolution_compliance: 'request', sla_breaches: 'request',
  at_risk_tickets: 'request', first_response_minutes: 'request', milestone_on_time: 'milestone', sla_attainment: 'project',
  csat: 'rating', mtrs_minutes: 'outage', change_success: 'release', uat_first_pass: 'project', revision_rounds: 'project',
  backlog_age_days: 'request', task_on_time: 'task',
};
export function sampleLabel(kpi: Pick<KpiValue, 'id' | 'sampleSize'>): string {
  if (kpi.sampleSize === null) return '';
  const noun = SAMPLE_NOUN[kpi.id] ?? 'record';
  return `${kpi.sampleSize.toLocaleString()} ${noun}${kpi.sampleSize === 1 ? '' : 's'}`;
}
