import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { KpiId, KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { KpiTrendChart } from './KpiCharts';
import {
  changeTone, EMPTY_HINT, targetSourceLabel, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, sampleLabel, STATUS_LABEL, STATUS_TONE, type KpiStatus,
} from './serviceLevelFormat';
import { Dot, linkButton, type Tone } from './ui';

/**
 * The service levels: the first tab of Reports. How many service levels are
 * met, the service levels in one row and the supporting indicators behind a
 * toggle; every metric opens its meaning, trend and records.
 */

const STATUS_DOT: Record<KpiStatus, Tone> = { met: 'success', missed: 'danger', unmeasured: 'muted', no_target: 'muted' };
const quietLink = 'rounded-sm text-[12px] text-content-muted hover:text-content hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** The service levels in reading order, by subject. Contracts met (M8) sits in the headline; a metric not listed here still shows, at the end. */
const ORDER: KpiId[] = ['availability', 'response_compliance', 'resolution_compliance', 'sla_breaches', 'at_risk_tickets', 'first_response_minutes', 'milestone_on_time', 'csat'];
const HEADLINE: KpiId = 'sla_attainment';

/** One metric: name, value and how it stands against its target. Opens its full story. */
function Stat({ kpi, onOpen, showCode, compact = false }: Readonly<{ kpi: KpiValue; onOpen: (id: KpiId) => void; showCode: boolean; compact?: boolean }>) {
  const status = kpiStatus(kpi);
  const hint = [kpi.summary, kpi.value === null ? EMPTY_HINT[kpi.id] : null].filter(Boolean).join(' ');
  return <button type="button" onClick={() => onOpen(kpi.id)} title={hint || undefined}
    className="group flex w-full min-w-0 flex-col items-start rounded-md px-2 py-1.5 -mx-2 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
    <span className="flex max-w-full items-baseline gap-1.5 text-[14px] text-content-secondary">
      <span className="truncate">{kpi.label}</span>
      {showCode && <span className="font-mono text-[12px] text-content-muted">{kpi.code}</span>}
    </span>
    <span className={`mt-0.5 ${compact ? 'text-[16px]' : 'text-[22px]'} font-semibold tabular-nums tracking-tight text-content`}>{formatKpiValue(kpi.value, kpi.unit)}</span>
    <span className={`mt-0.5 flex items-center gap-1.5 text-[12px] ${STATUS_TONE[status] === 'text-content-muted' ? 'text-content-muted' : 'text-content-secondary'}`}>
      <Dot tone={STATUS_DOT[status]} />
      <span className="sr-only">{STATUS_LABEL[status]}. </span>
      {kpi.target !== null ? <span className="tabular-nums">Target {formatTarget(kpi)}</span> : <span>{STATUS_LABEL[status]}</span>}
    </span>
    {kpi.change !== null && !compact && <span className={`mt-0.5 text-[12px] tabular-nums ${changeTone(kpi.change, kpi.direction)}`}>
      {formatDifference(kpi.change, kpi.unit)} this week</span>}
    {hint && <span className="sr-only">{hint}</span>}
  </button>;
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

/** "Service levels met 4 of 6" over the service-level metrics that have a value and a target. Contracts met is its own headline, so it is not counted again. */
function levelsMet(kpis: KpiValue[]) {
  const statuses = kpis.filter(kpi => kpi.id !== HEADLINE).map(kpiStatus);
  const met = statuses.filter(status => status === 'met').length;
  const measured = met + statuses.filter(status => status === 'missed').length;
  return { met, measured, unmeasured: statuses.length - measured };
}

/** The two answers the dashboard exists for. Contracts met stays a quiet link until a contract records service levels. */
function Headline({ kpis, contracts, onOpen }: Readonly<{ kpis: KpiValue[]; contracts: KpiValue | undefined; onOpen: (id: KpiId) => void }>) {
  const { met, measured, unmeasured } = levelsMet(kpis);
  const projects = contracts?.sampleSize ?? 0;
  const metContracts = contracts?.value !== null && contracts?.value !== undefined && projects ? Math.round(contracts.value * projects / 100) : null;
  const big = 'whitespace-nowrap text-[28px] font-semibold tabular-nums tracking-tight';
  let levelsTone = 'text-status-danger';
  if (!measured) levelsTone = 'text-content-muted';
  let measuredNote = 'No service level has been measured against a target yet.';
  if (measured) measuredNote = unmeasured ? `${unmeasured} not measured yet` : 'all measured';
  else if (met === measured) levelsTone = 'text-status-success';
  return <div className="flex flex-wrap items-end gap-x-12 gap-y-2">
    <div className="py-1">
      <span className="block text-[14px] text-content-secondary">Service levels met</span>
      <span className="flex items-baseline gap-2">
        <span className={`${big} ${levelsTone}`}>
          {measured ? `${met} of ${measured}` : '—'}</span>
        <span className="text-[12px] text-content-muted">{measuredNote}</span>
      </span>
    </div>
    {contracts && (metContracts === null
      ? <button type="button" onClick={() => onOpen(contracts.id)} title={EMPTY_HINT.sla_attainment} className={`${quietLink} mb-1.5`}>Contracts met: not measured yet</button>
      : <button type="button" onClick={() => onOpen(contracts.id)}
        className="-mx-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <span className="block text-[14px] text-content-secondary">Contracts met</span>
        <span className="flex items-baseline gap-2">
          <span className={`${big} ${metContracts === projects ? 'text-status-success' : 'text-status-danger'}`}>{metContracts} of {projects}</span>
          <span className="text-[12px] text-content-muted">projects meeting every agreed target</span>
        </span>
      </button>)}
  </div>;
}


/** The service levels' shape while they load. */
export function SummarySkeleton() {
  return <div className="flex flex-col gap-6" aria-busy="true" aria-label="Measuring service levels">
    <div className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-32" /></div>
    <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 xl:grid-cols-8">{Array.from({ length: 8 }, (_, index) => <div key={index} className="space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-6 w-16" /><Skeleton className="h-3 w-14" /></div>)}</div>
  </div>;
}

/** Reports › Service levels: how many are met, each one with its target, and the supporting indicators behind a toggle. */
export function ServiceLevelSummary({ report, onDrill, showCodes = false, onToggleCodes }: Readonly<{
  report: ServiceLevelReport; onDrill: (id: KpiId) => void;
  /** Whether the ITIL codes show, and the switch for every view (held by the Operations Center). */
  showCodes?: boolean; onToggleCodes?: () => void;
}>) {
  const [showMore, setShowMore] = useState(false);
  const slm = report.kpis.filter(kpi => kpi.group === 'slm');
  const supporting = report.kpis.filter(kpi => kpi.group === 'supporting');
  const contracts = slm.find(kpi => kpi.id === HEADLINE);
  const levels = [...ORDER.flatMap(id => slm.filter(kpi => kpi.id === id)), ...slm.filter(kpi => kpi.id !== HEADLINE && !ORDER.includes(kpi.id))];

  return <div className="flex flex-col gap-5">
    <section aria-labelledby="slm-heading" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id="slm-heading" className="sr-only">Service level management</h2>
          <Headline kpis={slm} contracts={contracts} onOpen={onDrill} />
        </div>
        <div className="flex items-center gap-3 text-[12px] text-content-muted">
          <span>Last {report.periodDays} days</span>
          {onToggleCodes && <button type="button" onClick={onToggleCodes} aria-pressed={showCodes} className={linkButton}>{showCodes ? 'Hide ITIL codes' : 'Show ITIL codes'}</button>}
        </div>
      </div>
      {showCodes && <p className="text-[12px] text-content-muted">M1–M9 measure service levels (ITIL Service Level Management). S1–S6 are supporting measures from other ITIL practices; they explain why a service level was met or missed. Open any metric for its formula, trend and records.</p>}
      <div role="group" aria-label="Service levels" className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-6 gap-y-3 border-y border-divider py-3">
        {levels.map(kpi => <div key={kpi.id} className="min-w-0"><Stat kpi={kpi} onOpen={onDrill} showCode={showCodes} /></div>)}
      </div>
    </section>

    {supporting.length > 0 && <section>
      <button type="button" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}
        className="inline-flex items-center gap-1 rounded-sm text-[14px] font-semibold text-content hover:text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showMore ? 'rotate-90' : ''}`} aria-hidden="true" />
        More indicators <span className="font-normal tabular-nums text-content-muted">{supporting.length}</span>
      </button>
      {showMore && <>
        <p className="mt-1 text-[12px] text-content-muted">From other ITIL practices; they explain why a service level was met or missed.</p>
        <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-5 gap-y-1">
          {supporting.map(kpi => <Stat key={kpi.id} kpi={kpi} onOpen={onDrill} showCode={showCodes} compact />)}
        </div>
      </>}
    </section>}
  </div>;
}
