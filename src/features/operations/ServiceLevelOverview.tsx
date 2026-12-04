import { useState, type ReactNode } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import type { KpiId, KpiValue, OperationsTicket, ProjectServiceLevel, ServiceLevelReport } from '@/shared/types/operations';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { KpiTrendChart } from './KpiCharts';
import { AgreementMark, byAttention, missedTargets, requestTargets, stageLine } from './ProjectLevels';
import { useFitRows } from './fitRows';
import { clockStatus, isDueSoon, isLate, projectOf, TicketReference, worstClock } from './slaCells';
import {
  changeTone, EMPTY_HINT, targetSourceLabel, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, sampleLabel, STATUS_LABEL, STATUS_TONE, type KpiStatus,
} from './serviceLevelFormat';
import { Dot, linkButton, StatusText, type Tone } from './ui';

/**
 * The Operations Center overview, sized to fit the window: how many service
 * levels are met and what needs attention first, the service levels in one
 * row, the requests and projects to act on, and the supporting indicators
 * behind a toggle. Every metric opens its meaning, trend and records.
 */

const STATUS_DOT: Record<KpiStatus, Tone> = { met: 'success', missed: 'danger', unmeasured: 'muted', no_target: 'muted' };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const quietLink = 'rounded-sm text-[11px] text-content-muted hover:text-content hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/** The service levels in reading order, by subject. Contracts met (M8) sits in the headline; a metric not listed here still shows, at the end. */
const ORDER: KpiId[] = ['availability', 'response_compliance', 'resolution_compliance', 'sla_breaches', 'at_risk_tickets', 'first_response_minutes', 'milestone_on_time', 'csat'];
const HEADLINE: KpiId = 'sla_attainment';

/** One metric: name, value and how it stands against its target. Opens its full story. */
function Stat({ kpi, onOpen, showCode, compact = false }: Readonly<{ kpi: KpiValue; onOpen: (id: KpiId) => void; showCode: boolean; compact?: boolean }>) {
  const status = kpiStatus(kpi);
  const hint = [kpi.summary, kpi.value === null ? EMPTY_HINT[kpi.id] : null].filter(Boolean).join(' ');
  return <button type="button" onClick={() => onOpen(kpi.id)} title={hint || undefined}
    className="group flex w-full min-w-0 flex-col items-start rounded-md px-2 py-1.5 -mx-2 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
    <span className="flex max-w-full items-baseline gap-1.5 text-xs text-content-secondary">
      <span className="truncate">{kpi.label}</span>
      {showCode && <span className="font-mono text-[11px] text-content-muted">{kpi.code}</span>}
    </span>
    <span className={`mt-0.5 ${compact ? 'text-sm' : 'text-xl'} font-semibold tabular-nums tracking-tight text-content`}>{formatKpiValue(kpi.value, kpi.unit)}</span>
    <span className={`mt-0.5 flex items-center gap-1.5 text-[11px] ${STATUS_TONE[status] === 'text-content-muted' ? 'text-content-muted' : 'text-content-secondary'}`}>
      <Dot tone={STATUS_DOT[status]} />
      <span className="sr-only">{STATUS_LABEL[status]}. </span>
      {kpi.target !== null ? <span className="tabular-nums">Target {formatTarget(kpi)}</span> : <span>{STATUS_LABEL[status]}</span>}
    </span>
    {kpi.change !== null && !compact && <span className={`mt-0.5 text-[11px] tabular-nums ${changeTone(kpi.change, kpi.direction)}`}>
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
    {kpi.summary && <p className="text-xs text-content-secondary">{kpi.summary}</p>}
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] text-content-muted">
      <span className="text-2xl font-semibold tabular-nums text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>
      <span className={`inline-flex items-center gap-1.5 ${STATUS_TONE[status]}`}><Dot tone={STATUS_DOT[status]} />{STATUS_LABEL[status]}</span>
      {kpi.target !== null && <span>Target {formatTarget(kpi)}{source}</span>}
      {kpi.gap !== null && kpi.value !== null && <span>· {gapLabel(kpi)}</span>}
      {kpi.change !== null && <span className={changeTone(kpi.change, kpi.direction)}>{formatDifference(kpi.change, kpi.unit)} vs last week</span>}
      {kpi.sampleSize !== null && kpi.value !== null && <span>· {sampleLabel(kpi)}</span>}
    </div>
    {kpi.value === null && EMPTY_HINT[kpi.id] && <p className="text-[11px] text-content-muted">{EMPTY_HINT[kpi.id]}</p>}
    {kpi.series && <div className="max-w-md"><KpiTrendChart points={kpi.series} unit={kpi.unit} target={kpi.target} label={kpi.label} /></div>}
    <p className="text-[11px] text-content-muted">ITIL practice: {kpi.practice}</p>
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
  const big = 'whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight';
  let levelsTone = 'text-status-danger';
  if (!measured) levelsTone = 'text-content-muted';
  else if (met === measured) levelsTone = 'text-status-success';
  return <div className="flex flex-wrap items-end gap-x-12 gap-y-2">
    <div className="py-1">
      <span className="block text-xs text-content-secondary">Service levels met</span>
      <span className="flex items-baseline gap-2">
        <span className={`${big} ${levelsTone}`}>
          {measured ? `${met} of ${measured}` : '—'}</span>
        <span className="text-[11px] text-content-muted">{measured ? (unmeasured ? `${unmeasured} not measured yet` : 'all measured') : 'No service level has been measured against a target yet.'}</span>
      </span>
    </div>
    {contracts && (metContracts === null
      ? <button type="button" onClick={() => onOpen(contracts.id)} title={EMPTY_HINT.sla_attainment} className={`${quietLink} mb-1.5`}>Contracts met: not measured yet</button>
      : <button type="button" onClick={() => onOpen(contracts.id)}
        className="-mx-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <span className="block text-xs text-content-secondary">Contracts met</span>
        <span className="flex items-baseline gap-2">
          <span className={`${big} ${metContracts === projects ? 'text-status-success' : 'text-status-danger'}`}>{metContracts} of {projects}</span>
          <span className="text-[11px] text-content-muted">projects meeting every agreed target</span>
        </span>
      </button>)}
  </div>;
}

/** What to act on first, each opening its list or its metric. */
function NeedsAttention({ tickets, projects, kpis, onOpen, onDrill }: Readonly<{
  tickets: OperationsTicket[]; projects: ProjectServiceLevel[]; kpis: KpiValue[];
  onOpen: (view: 'requests' | 'projects') => void; onDrill: (id: KpiId) => void;
}>) {
  const open = tickets.filter(ticket => !ticket.closedAt);
  const late = open.filter(isLate).length;
  const soon = open.filter(isDueSoon).length;
  const missingProjects = projects.filter(project => project.attained === false).length;
  const belowTarget = kpis.filter(kpi => kpi.id !== HEADLINE && kpiStatus(kpi) === 'missed');
  const items: Array<{ id: string; tone: Tone; label: string; view: 'requests' | 'projects' }> = [];
  if (late) items.push({ id: 'late', tone: 'danger', label: plural(late, 'late request'), view: 'requests' });
  if (soon) items.push({ id: 'soon', tone: 'warning', label: `${plural(soon, 'request')} due soon`, view: 'requests' });
  if (missingProjects) items.push({ id: 'projects', tone: 'danger', label: `${missingProjects} of ${plural(projects.length, 'project')} missing targets`, view: 'projects' });
  if (!items.length && !belowTarget.length) return <StatusText tone="success">Nothing needs attention right now</StatusText>;
  const action = 'inline-flex items-center gap-1.5 rounded-sm hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';
  const word: Record<Tone, string> = { danger: 'text-status-danger', warning: 'text-status-warning', success: 'text-content-secondary', muted: 'text-content-muted' };
  return <div role="group" aria-label="Needs attention" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
    <span className="text-content-muted">Needs attention</span>
    {items.map(item => <button key={item.id} type="button" onClick={() => onOpen(item.view)} className={`${action} ${word[item.tone]}`}>
      <Dot tone={item.tone} />{item.label}</button>)}
    {belowTarget.length > 0 && <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <Dot tone="danger" /><span className="text-content-secondary">Below target:</span>
      {belowTarget.map((kpi, index) => <button key={kpi.id} type="button" onClick={() => onDrill(kpi.id)} className={`${action} text-status-danger`}>
        {kpi.label}{index < belowTarget.length - 1 ? ',' : ''}</button>)}
    </span>}
  </div>;
}

function ListHeader({ id, title, meta, action }: Readonly<{ id: string; title: string; meta: ReactNode; action: ReactNode }>) {
  return <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-divider pb-2">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><h2 id={id} className="text-sm font-semibold text-content">{title}</h2>
      <span className="text-[11px] text-content-muted">{meta}</span></div>
    {action}
  </div>;
}

function ViewAll({ label, onClick }: Readonly<{ label: string; onClick: () => void }>) {
  return <button type="button" onClick={onClick} className={linkButton}>{label}<ArrowRight className="h-3 w-3" aria-hidden="true" /></button>;
}

/** Open requests, late first, then due soon, then those with the team, then those waiting on the client. */
export function needingAttention(tickets: OperationsTicket[]): OperationsTicket[] {
  const rank = (ticket: OperationsTicket) => {
    if (isLate(ticket)) return 0;
    if (isDueSoon(ticket)) return 1;
    return ticket.waitingOn === 'client' ? 3 : 2;
  };
  const started = (ticket: OperationsTicket) => ticket.startedAt ? Date.parse(ticket.startedAt) : 0;
  return tickets.filter(ticket => !ticket.closedAt).sort((a, b) => rank(a) - rank(b) || started(a) - started(b));
}

const list = 'flex min-w-0 flex-col fit:min-h-[168px] fit:overflow-hidden';

function RequestsList({ tickets, showWorkspace, onViewAll }: Readonly<{ tickets: OperationsTicket[]; showWorkspace: boolean; onViewAll: () => void }>) {
  const [box, rows] = useFitRows<HTMLDivElement>(48, { fallback: 6 });
  const open = needingAttention(tickets);
  return <section aria-labelledby="attention-heading" className={list}>
    <ListHeader id="attention-heading" title="Requests needing attention" meta={`${open.length} open`}
      action={<ViewAll label={`View all ${tickets.length}`} onClick={onViewAll} />} />
    <div ref={box} className="min-h-[96px] overflow-hidden fit:flex-1">
      {open.length ? <ul>{open.slice(0, rows).map(ticket => {
        const clock = worstClock(ticket);
        const status = clockStatus(clock.metric);
        const phrase = clock.metric.state === 'unconfigured' ? 'No target set' : `${clock.name} ${status.text.charAt(0).toLowerCase()}${status.text.slice(1)}`;
        const context = [projectOf(ticket), showWorkspace ? ticket.workspaceName : null,
          ticket.waitingOn === 'client' ? 'Waiting on the client (timer paused)' : null].filter(Boolean).join(' · ');
        return <li key={ticket.id} className="flex h-12 items-center gap-3 border-b border-divider last:border-0">
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs text-content"><TicketReference reference={ticket.reference} className="max-sm:hidden" />{ticket.title}</div>
            {context && <div className="truncate text-[11px] text-content-muted">{context}</div>}
          </div>
          <StatusText tone={status.tone} className="shrink-0">{phrase}</StatusText>
        </li>;
      })}</ul> : <p className="py-6 text-xs text-content-muted">No open client requests.</p>}
    </div>
    {open.length > rows && <button type="button" onClick={onViewAll} className={`${linkButton} shrink-0 self-start pt-1.5`}>+{open.length - rows} more open</button>}
  </section>;
}

function ProjectsList({ projects, kpis, showWorkspace, onViewAll }: Readonly<{ projects: ProjectServiceLevel[]; kpis: KpiValue[]; showWorkspace: boolean; onViewAll: () => void }>) {
  const [box, rows] = useFitRows<HTMLDivElement>(48, { fallback: 6 });
  const sorted = byAttention(projects);
  const targets = requestTargets(kpis);
  return <section aria-labelledby="projects-panel-heading" className={list}>
    <ListHeader id="projects-panel-heading" title="Projects" meta={`${projects.length} active`}
      action={<ViewAll label={`View all ${projects.length}`} onClick={onViewAll} />} />
    <div ref={box} className="min-h-[96px] overflow-hidden fit:flex-1">
      {sorted.length ? <ul>{sorted.slice(0, rows).map(project => <li key={project.projectId} className="flex h-12 items-center gap-3 border-b border-divider last:border-0">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-content">{project.projectName}</div>
          <div className="truncate text-[11px] text-content-muted">{stageLine(project, showWorkspace) || 'Stage not set'}
            {project.requests ? ` · ${plural(project.requests.open, 'open request')}` : ''}
            {project.requests?.atRisk ? <span className="text-status-warning"> · {project.requests.atRisk} due soon</span> : null}
            {project.tasks?.overdue ? <span className="text-status-warning"> · {plural(project.tasks.overdue, 'task')} overdue</span> : null}</div>
        </div>
        <div className="flex min-w-0 max-w-[45%] justify-end"><AgreementMark attained={project.attained} missed={missedTargets(project, targets)} limit={1} /></div>
      </li>)}</ul> : <p className="py-6 text-xs text-content-muted">No active projects yet.</p>}
    </div>
    {sorted.length > rows && <button type="button" onClick={onViewAll} className={`${linkButton} shrink-0 self-start pt-1.5`}>+{sorted.length - rows} more</button>}
  </section>;
}

/** The overview's shape while it loads. */
export function OverviewSkeleton() {
  return <div className="flex flex-col gap-6" aria-busy="true" aria-label="Measuring service levels">
    <div className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-32" /><Skeleton className="h-3 w-80" /></div>
    <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 xl:grid-cols-8">{Array.from({ length: 8 }, (_, index) => <div key={index} className="space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-6 w-16" /><Skeleton className="h-3 w-14" /></div>)}</div>
    <div className="grid gap-8 lg:grid-cols-2">{[0, 1].map(index => <div key={index} className="space-y-3"><Skeleton className="h-4 w-48" />{Array.from({ length: 4 }, (_, row) => <Skeleton key={row} className="h-9 w-full" />)}</div>)}</div>
  </div>;
}

export function ServiceLevelOverview({ report, tickets, onDrill, onOpen, showWorkspace = false, showCodes = false, onToggleCodes }: Readonly<{
  report: ServiceLevelReport; tickets: OperationsTicket[];
  onDrill: (id: KpiId) => void;
  /** Opens the full Requests or Projects view. */
  onOpen: (view: 'requests' | 'projects') => void;
  showWorkspace?: boolean;
  /** Whether the ITIL codes show, and the switch for every view (held by the Operations Center). */
  showCodes?: boolean; onToggleCodes?: () => void;
}>) {
  const [showMore, setShowMore] = useState(false);
  const slm = report.kpis.filter(kpi => kpi.group === 'slm');
  const supporting = report.kpis.filter(kpi => kpi.group === 'supporting');
  const contracts = slm.find(kpi => kpi.id === HEADLINE);
  const levels = [...ORDER.flatMap(id => slm.filter(kpi => kpi.id === id)), ...slm.filter(kpi => kpi.id !== HEADLINE && !ORDER.includes(kpi.id))];

  return <div className="flex flex-col gap-5 fit:min-h-0 fit:flex-1">
    <section aria-labelledby="slm-heading" className="shrink-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id="slm-heading" className="sr-only">Service level management</h2>
          <Headline kpis={slm} contracts={contracts} onOpen={onDrill} />
        </div>
        <div className="flex items-center gap-3 text-[11px] text-content-muted">
          <span>Last {report.periodDays} days</span>
          {onToggleCodes && <button type="button" onClick={onToggleCodes} aria-pressed={showCodes} className={linkButton}>{showCodes ? 'Hide ITIL codes' : 'Show ITIL codes'}</button>}
        </div>
      </div>
      <NeedsAttention tickets={tickets} projects={report.projects} kpis={slm} onOpen={onOpen} onDrill={onDrill} />
      {showCodes && <p className="text-[11px] text-content-muted">M1–M9 measure service levels (ITIL Service Level Management). S1–S6 are supporting measures from other ITIL practices; they explain why a service level was met or missed. Open any metric for its formula, trend and records.</p>}
      <div role="group" aria-label="Service levels" className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-6 gap-y-3 border-y border-divider py-3">
        {levels.map(kpi => <div key={kpi.id} className="min-w-0"><Stat kpi={kpi} onOpen={onDrill} showCode={showCodes} /></div>)}
      </div>
    </section>

    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] fit:min-h-[168px] fit:flex-1 fit:grid-rows-[minmax(168px,1fr)]">
      <RequestsList tickets={tickets} showWorkspace={showWorkspace} onViewAll={() => onOpen('requests')} />
      <ProjectsList projects={report.projects} kpis={report.kpis} showWorkspace={showWorkspace} onViewAll={() => onOpen('projects')} />
    </div>

    {supporting.length > 0 && <section className="shrink-0 border-t border-divider pt-3">
      <button type="button" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}
        className="inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-content hover:text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <ChevronRight className={`h-3.5 w-3.5 transition-transform ${showMore ? 'rotate-90' : ''}`} aria-hidden="true" />
        More indicators <span className="font-normal tabular-nums text-content-muted">{supporting.length}</span>
      </button>
      {showMore && <>
        <p className="mt-1 text-[11px] text-content-muted">From other ITIL practices; they explain why a service level was met or missed.</p>
        <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-5 gap-y-1">
          {supporting.map(kpi => <Stat key={kpi.id} kpi={kpi} onOpen={onDrill} showCode={showCodes} compact />)}
        </div>
      </>}
    </section>}
  </div>;
}
