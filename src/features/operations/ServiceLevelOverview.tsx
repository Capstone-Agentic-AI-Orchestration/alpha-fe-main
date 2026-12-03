import { ArrowRight, CheckCircle2, CircleDashed, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { KpiId, KpiValue, OperationsTicket, ProjectServiceLevel, ServiceLevelReport } from '@/shared/types/operations';
import { KpiTrendChart } from './KpiCharts';
import { AgreementMark, byAttention, stageLine } from './ProjectLevels';
import { useFitRows } from './fitRows';
import { isDueSoon, isLate, SlaMetricCell, worstClock } from './slaCells';
import {
  changeTone, EMPTY_HINT, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, sampleLabel, STATUS_LABEL, STATUS_TONE,
} from './serviceLevelFormat';

/**
 * The Operations Center overview, sized to fit the window: the service levels
 * as compact cards, what needs attention now (requests and projects), and the
 * supporting indicators. A card opens its meaning, trend and records; the
 * full lists live on the Requests and Projects views.
 */

const STATUS_ICON = { met: CheckCircle2, missed: XCircle, unmeasured: CircleDashed, no_target: CircleDashed } as const;
const TARGET_SOURCE: Record<string, string> = { agreed: ' (agreed in contracts)', default: ' (built-in default)' };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function StatusMark({ kpi, iconOnly = false }: Readonly<{ kpi: KpiValue; iconOnly?: boolean }>) {
  const status = kpiStatus(kpi);
  const Icon = STATUS_ICON[status];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap ${STATUS_TONE[status]}`} title={iconOnly ? STATUS_LABEL[status] : undefined}>
    <Icon className="h-3.5 w-3.5" aria-hidden="true" />{iconOnly ? <span className="sr-only">{STATUS_LABEL[status]}</span> : STATUS_LABEL[status]}</span>;
}

/** One metric as a compact card. The full story opens from it. Small cards (supporting indicators) fit on two lines. */
function KpiCard({ kpi, onOpen, small = false }: Readonly<{ kpi: KpiValue; onOpen: (id: KpiId) => void; small?: boolean }>) {
  const hint = [kpi.summary, kpi.value === null ? EMPTY_HINT[kpi.id] : null].filter(Boolean).join(' ');
  const target = kpi.target !== null && <span className="truncate text-content-muted">{formatTarget(kpi)}</span>;
  const change = kpi.change !== null && <span className={`text-[10px] tabular-nums ${changeTone(kpi.change, kpi.direction)}`} title="Change from last week">{formatDifference(kpi.change, kpi.unit)}</span>;
  return <button type="button" onClick={() => onOpen(kpi.id)} title={hint || undefined}
    className="flex min-w-0 flex-col rounded-lg border border-divider bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
    <span className="flex w-full items-start justify-between gap-2">
      <span className="truncate text-[11.5px] font-medium text-content-secondary">{kpi.label}</span>
      <span className="font-mono text-[9.5px] text-content-muted">{kpi.code}</span>
    </span>
    {small
      ? <span className="mt-0.5 flex w-full items-center gap-1.5 text-[10.5px]">
        <span className="text-base font-semibold tabular-nums tracking-tight text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>{change}
        <span className="ml-auto flex min-w-0 items-center gap-1.5"><StatusMark kpi={kpi} iconOnly />{target}</span>
      </span>
      : <>
        <span className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-xl font-semibold tabular-nums tracking-tight text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>{change}
        </span>
        <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-[10.5px]"><StatusMark kpi={kpi} />{target}</span>
      </>}
  </button>;
}

/** What a metric means, where it stands and how it moved: the top of its detail view. */
export function KpiDetail({ kpi }: Readonly<{ kpi: KpiValue }>) {
  const source = TARGET_SOURCE[kpi.targetSource ?? ''] ?? '';
  return <div className="space-y-3">
    {kpi.summary && <p className="text-xs text-content-secondary">{kpi.summary}</p>}
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] text-content-muted">
      <span className="text-2xl font-semibold tabular-nums text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>
      <StatusMark kpi={kpi} />
      {kpi.target !== null && <span>Target {formatTarget(kpi)}{source}</span>}
      {kpi.gap !== null && kpi.value !== null && <span>· {gapLabel(kpi)}</span>}
      {kpi.change !== null && <span className={changeTone(kpi.change, kpi.direction)}>{formatDifference(kpi.change, kpi.unit)} vs last week</span>}
      {kpi.sampleSize !== null && kpi.value !== null && <span>· {sampleLabel(kpi)}</span>}
    </div>
    {kpi.value === null && EMPTY_HINT[kpi.id] && <p className="text-[11px] text-content-muted">{EMPTY_HINT[kpi.id]}</p>}
    {kpi.series && <KpiTrendChart points={kpi.series} unit={kpi.unit} target={kpi.target} label={kpi.label} />}
    <p className="text-[10.5px] text-content-muted">ITIL practice: {kpi.practice}</p>
  </div>;
}

/** "Service levels met: 4 of 6" over the SLM metrics that have a value and a target. */
function Headline({ kpis }: Readonly<{ kpis: KpiValue[] }>) {
  const statuses = kpis.map(kpiStatus);
  const met = statuses.filter(status => status === 'met').length;
  const measured = met + statuses.filter(status => status === 'missed').length;
  if (!measured) return <span className="text-xs text-content-secondary">No service level has been measured against a target yet.</span>;
  return <span className="text-xs">
    <span className={`font-semibold ${met === measured ? 'text-status-success' : 'text-status-danger'}`}>Service levels met: {met} of {measured}</span>
    {statuses.length > measured && <span className="text-content-muted"> · {statuses.length - measured} not measured yet</span>}
  </span>;
}

function CodesNote() {
  return <details className="relative">
    <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-content [&::-webkit-details-marker]:hidden"><Info className="h-3 w-3" aria-hidden="true" />M and S codes</summary>
    <div className="absolute right-0 z-30 mt-1 w-72 rounded-lg border border-divider bg-surface-raised p-3 text-[11px] leading-snug text-content-secondary shadow-lg">
      M1–M9 measure service levels (ITIL Service Level Management). S1–S6 are supporting measures from other ITIL practices;
      they explain why a service level was met or missed. Open a card for its meaning, formula, trend and records.
    </div>
  </details>;
}

const panel = 'flex flex-col overflow-hidden rounded-xl border border-divider bg-surface fit:min-h-0';

function PanelHeader({ id, title, meta, action }: Readonly<{ id: string; title: string; meta: ReactNode; action: ReactNode }>) {
  return <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-divider px-3 py-2">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><h2 id={id} className="text-xs font-semibold text-content">{title}</h2>
      <span className="text-[10.5px] text-content-muted">{meta}</span></div>
    {action}
  </div>;
}

function ViewAll({ label, onClick }: Readonly<{ label: string; onClick: () => void }>) {
  return <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-[10.5px] text-link hover:underline">{label}<ArrowRight className="h-3 w-3" /></button>;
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

function RequestsPanel({ tickets, showWorkspace, onViewAll }: Readonly<{ tickets: OperationsTicket[]; showWorkspace: boolean; onViewAll: () => void }>) {
  const [box, rows] = useFitRows<HTMLDivElement>(48, { fallback: 6 });
  const open = needingAttention(tickets);
  const late = open.filter(isLate).length;
  const soon = open.filter(isDueSoon).length;
  return <section aria-labelledby="attention-heading" className={panel}>
    <PanelHeader id="attention-heading" title="Requests needing attention"
      meta={<><span className={late ? 'text-status-danger' : ''}>{late} late</span> · <span className={soon ? 'text-status-warning' : ''}>{soon} due soon</span> · {open.length} open</>}
      action={<ViewAll label={`View all ${tickets.length}`} onClick={onViewAll} />} />
    <div ref={box} className="min-h-[96px] overflow-hidden fit:flex-1">
      {open.length ? <ul>{open.slice(0, rows).map(ticket => {
        const clock = worstClock(ticket);
        return <li key={ticket.id} className="flex h-12 items-center gap-3 border-b border-divider px-3 last:border-0">
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs text-content"><span className="mr-1.5 font-mono text-[10.5px] text-content-secondary">{ticket.reference}</span>{ticket.title}</div>
            <div className="truncate text-[10.5px] text-content-muted">{[ticket.projectName, showWorkspace ? ticket.workspaceName : null].filter(Boolean).join(' · ')}
              {' · '}{ticket.waitingOn === 'client' ? 'waiting on the client (timer paused)' : 'waiting on your team'}</div>
          </div>
          <div className="flex shrink-0 items-center gap-2"><span className="text-[10px] text-content-muted">{clock.name}</span><SlaMetricCell metric={clock.metric} /></div>
        </li>;
      })}</ul> : <p className="px-3 py-6 text-xs text-content-muted">No open client requests.</p>}
    </div>
    {open.length > rows && <p className="shrink-0 border-t border-divider px-3 py-1.5 text-[10.5px] text-content-muted">+{open.length - rows} more open</p>}
  </section>;
}

function ProjectsPanel({ projects, showWorkspace, onViewAll }: Readonly<{ projects: ProjectServiceLevel[]; showWorkspace: boolean; onViewAll: () => void }>) {
  const [box, rows] = useFitRows<HTMLDivElement>(48, { fallback: 6 });
  const sorted = byAttention(projects);
  const missing = projects.filter(project => project.attained === false).length;
  return <section aria-labelledby="projects-panel-heading" className={panel}>
    <PanelHeader id="projects-panel-heading" title="Projects"
      meta={<><span className={missing ? 'text-status-danger' : ''}>{missing} missing targets</span> · {projects.length} active</>}
      action={<ViewAll label={`View all ${projects.length}`} onClick={onViewAll} />} />
    <div ref={box} className="min-h-[96px] overflow-hidden fit:flex-1">
      {sorted.length ? <ul>{sorted.slice(0, rows).map(project => <li key={project.projectId} className="flex h-12 items-center gap-3 border-b border-divider px-3 last:border-0">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-content">{project.projectName}</div>
          <div className="truncate text-[10.5px] text-content-muted">{stageLine(project, showWorkspace) || 'Stage not set'}
            {project.requests ? ` · ${plural(project.requests.open, 'open request')}` : ''}
            {project.requests?.atRisk ? <span className="text-status-warning"> · {project.requests.atRisk} due soon</span> : null}
            {project.tasks?.overdue ? <span className="text-status-warning"> · {plural(project.tasks.overdue, 'task')} overdue</span> : null}</div>
        </div>
        <AgreementMark attained={project.attained} />
      </li>)}</ul> : <p className="px-3 py-6 text-xs text-content-muted">No active projects yet.</p>}
    </div>
    {sorted.length > rows && <p className="shrink-0 border-t border-divider px-3 py-1.5 text-[10.5px] text-content-muted">+{sorted.length - rows} more</p>}
  </section>;
}

export function ServiceLevelOverview({ report, tickets, onDrill, onOpen, showWorkspace = false }: Readonly<{
  report: ServiceLevelReport; tickets: OperationsTicket[];
  onDrill: (id: KpiId) => void;
  /** Opens the full Requests or Projects view. */
  onOpen: (view: 'requests' | 'projects') => void;
  showWorkspace?: boolean;
}>) {
  const slm = report.kpis.filter(kpi => kpi.group === 'slm');
  const supporting = report.kpis.filter(kpi => kpi.group === 'supporting');
  return <div className="flex flex-col gap-3 fit:min-h-0 fit:flex-1">
    <section aria-labelledby="slm-heading" className="shrink-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="slm-heading" className="text-sm font-semibold text-content">Service level management</h2>
          <Headline kpis={slm} />
        </div>
        <div className="flex items-center gap-3 text-[10.5px] text-content-muted">
          <CodesNote />
          <span>Last {report.periodDays} days · measured {new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(report.generatedAt))}</span>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
        {slm.map(kpi => <KpiCard key={kpi.id} kpi={kpi} onOpen={onDrill} />)}
      </div>
    </section>

    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] fit:min-h-0 fit:flex-1 fit:grid-rows-[minmax(0,1fr)]">
      <RequestsPanel tickets={tickets} showWorkspace={showWorkspace} onViewAll={() => onOpen('requests')} />
      <ProjectsPanel projects={report.projects} showWorkspace={showWorkspace} onViewAll={() => onOpen('projects')} />
    </div>

    {supporting.length > 0 && <section aria-labelledby="supporting-heading" className="shrink-0">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id="supporting-heading" className="text-xs font-semibold text-content">Supporting indicators</h2>
        <span className="text-[10.5px] text-content-muted">From other ITIL practices; they explain why a service level was met or missed.</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {supporting.map(kpi => <KpiCard key={kpi.id} kpi={kpi} onOpen={onDrill} small />)}
      </div>
    </section>}
  </div>;
}
