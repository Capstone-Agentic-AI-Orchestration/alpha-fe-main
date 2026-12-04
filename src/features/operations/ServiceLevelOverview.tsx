import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { KpiId, KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { KpiSparkline, KpiTrendChart } from './KpiCharts';
import { TargetBar } from './SlaCharts';
import {
  changeTone, EMPTY_HINT, formatChange, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, sampleLabel,
  STATUS_LABEL, STATUS_TONE, targetSourceLabel, type KpiStatus,
} from './serviceLevelFormat';
import { Dot, linkButton, type Tone } from './ui';

/**
 * Reports › Service levels, read as a scorecard: one line saying how many
 * targets are met, then one row per measure, missed first, with its 30-day
 * value, a bar against its target (rates and ratings), its change from the week
 * before and, once there are enough weeks, its trend. Measures with no data yet are named on one line.
 * Every measure opens its meaning, trend and records.
 */

const STATUS_DOT: Record<KpiStatus, Tone> = { met: 'success', missed: 'danger', unmeasured: 'muted', no_target: 'muted' };
/** Missed first, then met, then those measured without a target. */
const STATUS_ORDER: Record<KpiStatus, number> = { missed: 0, met: 1, no_target: 2, unmeasured: 3 };
/** Reading order within a status, by subject. A metric not listed here comes last. */
const ORDER: KpiId[] = ['availability', 'response_compliance', 'resolution_compliance', 'sla_breaches', 'at_risk_tickets', 'first_response_minutes',
  'milestone_on_time', 'sla_attainment', 'csat'];
/** Weeks of data a measure needs before its trend is drawn: fewer reads as noise. */
const TREND_WEEKS = 4;
/** The columns on a wider screen: measure, value, target and change, and the trend when any row has one. */
const COLUMNS = 'sm:grid-cols-[minmax(0,1fr)_120px_220px_110px]';
const COLUMNS_WITH_TREND = 'sm:grid-cols-[minmax(0,1fr)_120px_220px_110px_120px]';

const hasTrend = (kpi: KpiValue) => (kpi.series ?? []).filter(point => point.value !== null).length >= TREND_WEEKS;
const orderOf = (id: KpiId) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
const bySubject = (a: KpiValue, b: KpiValue) => orderOf(a.id) - orderOf(b.id);
const byStatus = (a: KpiValue, b: KpiValue) => STATUS_ORDER[kpiStatus(a)] - STATUS_ORDER[kpiStatus(b)] || bySubject(a, b);

/** One measure: status dot and name, value, target, change from last week and trend. Hovering shows what it means; clicking opens it. */
function MeasureRow({ kpi, onOpen, showCode, columns, trend }: Readonly<{
  kpi: KpiValue; onOpen: (id: KpiId) => void; showCode: boolean; columns: string; trend: boolean;
}>) {
  const status = kpiStatus(kpi);
  const target = kpi.target === null ? 'No target' : formatTarget(kpi);
  const bar = <TargetBar kpi={kpi} />;
  const change = kpi.change === null ? null : <span className={changeTone(kpi.change, kpi.direction)}>
    {formatChange(kpi.change, kpi.unit)}<span className="sr-only"> from last week</span></span>;
  return <li className="border-b border-divider last:border-0">
    <button type="button" onClick={() => onOpen(kpi.id)} title={kpi.summary || undefined}
      className={`-mx-2 grid w-[calc(100%+1rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-0.5 rounded-md px-2 py-3 text-left transition-colors hover:bg-surface-high/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${columns}`}>
      <span className="flex min-w-0 items-center gap-2.5">
        <Dot tone={STATUS_DOT[status]} />
        <span className="sr-only">{STATUS_LABEL[status]}. </span>
        <span className="truncate text-[16px] text-content">{kpi.label}</span>
        {showCode && <span className="font-mono text-[12px] text-content-muted">{kpi.code}</span>}
      </span>
      <span className="text-right text-[20px] font-semibold tabular-nums tracking-tight text-content sm:text-left">{formatKpiValue(kpi.value, kpi.unit)}</span>
      <span className="col-span-2 flex items-center gap-2 pl-[18px] text-[12px] tabular-nums text-content-muted sm:hidden">
        <span className="w-16 shrink-0 empty:hidden">{bar}</span>
        <span>{kpi.target === null ? target : `Target ${target}`}{change && <> · {change}</>}</span></span>
      <span className="hidden items-center gap-3 text-[14px] tabular-nums text-content-secondary sm:flex">
        <span className="w-24 shrink-0">{bar}</span>{target}</span>
      <span className="hidden text-[14px] tabular-nums sm:block">{change ?? <span className="text-content-muted">—</span>}</span>
      {trend && <span className="hidden sm:block">{hasTrend(kpi) && <KpiSparkline points={kpi.series!} unit={kpi.unit} label={kpi.label} />}</span>}
    </button>
  </li>;
}

/** Measures with no data yet, on one line. Hovering a name says what starts it; clicking opens it. */
function NotMeasured({ kpis, onOpen }: Readonly<{ kpis: KpiValue[]; onOpen: (id: KpiId) => void }>) {
  if (!kpis.length) return null;
  return <p className="text-[14px] text-content-muted">Not measured yet:{' '}
    {kpis.map((kpi, index) => <Fragment key={kpi.id}>{index > 0 && ', '}
      <button type="button" onClick={() => onOpen(kpi.id)} title={EMPTY_HINT[kpi.id]}
        className="rounded-sm text-content-secondary hover:text-content hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">{kpi.label}</button>
    </Fragment>)}
  </p>;
}

/** A group of measures: the measured ones as rows under one header, then the rest on one line. */
function Scorecard({ kpis, label, periodDays, weeks, onOpen, showCodes }: Readonly<{
  kpis: KpiValue[]; label: string; periodDays: number; weeks: number; onOpen: (id: KpiId) => void; showCodes: boolean;
}>) {
  const measured = kpis.filter(kpi => kpi.value !== null).sort(byStatus);
  const unmeasured = kpis.filter(kpi => kpi.value === null).sort(bySubject);
  const trend = measured.some(hasTrend);
  const columns = trend ? COLUMNS_WITH_TREND : COLUMNS;
  return <div className="space-y-3">
    {measured.length > 0 && <div role="group" aria-label={label}>
      <div aria-hidden="true" className={`hidden gap-x-6 border-b border-divider pb-2 text-[12px] text-content-muted sm:grid ${columns}`}>
        <span>Measure</span><span>Last {periodDays} days</span><span>Target</span><span>From last week</span>{trend && <span>{weeks} weeks</span>}
      </div>
      <ul>{measured.map(kpi => <MeasureRow key={kpi.id} kpi={kpi} onOpen={onOpen} showCode={showCodes} columns={columns} trend={trend} />)}</ul>
    </div>}
    <NotMeasured kpis={unmeasured} onOpen={onOpen} />
  </div>;
}

/** "Missing 3 of 5 targets", "Meeting all 5 targets", or that none is measured yet. */
function headline(kpis: KpiValue[]): { text: string; tone: string } {
  const statuses = kpis.map(kpiStatus);
  const missed = statuses.filter(status => status === 'missed').length;
  const measured = missed + statuses.filter(status => status === 'met').length;
  if (!measured) return { text: 'No target is measured yet', tone: 'text-content-muted' };
  if (!missed) return { text: `Meeting all ${measured} targets`, tone: 'text-status-success' };
  return { text: `Missing ${missed} of ${measured} targets`, tone: 'text-status-danger' };
}

/** What a metric means, where it stands and how it moved: the top of its detail view. */
export function KpiDetail({ kpi }: Readonly<{ kpi: KpiValue }>) {
  const sourceLabel = targetSourceLabel(kpi.targetSource);
  const source = sourceLabel ? ` (${sourceLabel.toLowerCase()})` : '';
  const status = kpiStatus(kpi);
  return <div className="space-y-3">
    {kpi.summary && <p className="text-[14px] text-content-secondary">{kpi.summary}</p>}
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-content-muted">
      <span className="text-[28px] font-semibold tabular-nums text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>
      <span className={`inline-flex items-center gap-1.5 ${STATUS_TONE[status]}`}><Dot tone={STATUS_DOT[status]} />{STATUS_LABEL[status]}</span>
      {kpi.target !== null && <span>Target {formatTarget(kpi)}{source}</span>}
      {kpi.gap !== null && kpi.value !== null && <span>· {gapLabel(kpi)}</span>}
      {kpi.change !== null && <span className={changeTone(kpi.change, kpi.direction)}>{formatDifference(kpi.change, kpi.unit)} vs last week</span>}
      {kpi.sampleSize !== null && kpi.value !== null && <span>· {sampleLabel(kpi)}</span>}
    </div>
    {kpi.value === null && EMPTY_HINT[kpi.id] && <p className="text-[12px] text-content-muted">{EMPTY_HINT[kpi.id]}</p>}
    {kpi.series && <div className="max-w-md"><KpiTrendChart points={kpi.series} unit={kpi.unit} target={kpi.target} label={kpi.label} /></div>}
    <p className="text-[12px] text-content-muted">ITIL practice: {kpi.practice}</p>
  </div>;
}

/** The scorecard's shape while it loads. */
export function SummarySkeleton() {
  return <div className="flex flex-col gap-4" aria-busy="true" aria-label="Measuring service levels">
    <Skeleton className="h-6 w-56" />
    <div className="divide-y divide-divider">{Array.from({ length: 6 }, (_, index) => <div key={index} className="flex items-center justify-between py-4">
      <Skeleton className="h-4 w-48" /><Skeleton className="h-5 w-16" /></div>)}</div>
  </div>;
}

/** Reports › Service levels: how many targets are met, each service level as a row, and the supporting indicators folded underneath. */
export function ServiceLevelSummary({ report, onDrill, showCodes = false, onToggleCodes }: Readonly<{
  report: ServiceLevelReport; onDrill: (id: KpiId) => void;
  /** Whether the ITIL codes show, and the switch for every view (held by the Operations Center). */
  showCodes?: boolean; onToggleCodes?: () => void;
}>) {
  const [showMore, setShowMore] = useState(false);
  const slm = report.kpis.filter(kpi => kpi.group === 'slm');
  const supporting = report.kpis.filter(kpi => kpi.group === 'supporting');
  const summary = headline(slm);
  const shared = { periodDays: report.periodDays, weeks: report.weeks, onOpen: onDrill, showCodes };

  return <div className="flex flex-col gap-8">
    <section aria-labelledby="slm-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="slm-heading" className={`text-[22px] font-semibold tracking-tight ${summary.tone}`}>{summary.text}</h2>
        <div className="flex items-center gap-3 text-[12px] text-content-muted">
          <span>Last {report.periodDays} days</span>
          {onToggleCodes && <button type="button" onClick={onToggleCodes} aria-pressed={showCodes} className={linkButton}>{showCodes ? 'Hide ITIL codes' : 'Show ITIL codes'}</button>}
        </div>
      </div>
      <Scorecard kpis={slm} label="Service levels" {...shared} />
    </section>

    {supporting.length > 0 && <section className="space-y-3">
      <button type="button" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}
        className="inline-flex items-center gap-1.5 rounded-sm text-[16px] font-semibold text-content hover:text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <ChevronRight className={`h-4 w-4 transition-transform ${showMore ? 'rotate-90' : ''}`} aria-hidden="true" />
        More indicators <span className="text-[14px] font-normal tabular-nums text-content-muted">{supporting.length}</span>
      </button>
      {showMore && <Scorecard kpis={supporting} label="More indicators" {...shared} />}
    </section>}
  </div>;
}
