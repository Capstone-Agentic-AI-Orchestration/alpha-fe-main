import { CheckCircle2, ChevronRight, CircleDashed, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { KpiId, KpiValue, ProjectServiceLevel, ProjectStage, ServiceLevelReport } from '@/shared/types/operations';
import { KpiSparkline } from './KpiCharts';
import {
  changeTone, EMPTY_HINT, formatDifference, formatDuration, formatKpiValue, formatTarget, gapLabel, kpiStatus, STATUS_LABEL, STATUS_TONE,
} from './serviceLevelFormat';

/**
 * The Operations Center overview: measurable metrics only. Each tile has a
 * value, its target and gap, the change from last week and an 8-week trend.
 * The records behind a metric (tickets, incidents, deployments, milestones)
 * open from the metric itself.
 */

export type DrillTarget = Extract<KpiId, 'availability' | 'sla_breaches' | 'at_risk_tickets' | 'milestone_on_time' | 'mtrs_minutes' | 'change_success'
  | 'response_compliance' | 'resolution_compliance'>;
const DRILLABLE = new Set<KpiId>(['availability', 'sla_breaches', 'at_risk_tickets', 'milestone_on_time', 'mtrs_minutes', 'change_success',
  'response_compliance', 'resolution_compliance']);

function StatusMark({ kpi }: Readonly<{ kpi: KpiValue }>) {
  const status = kpiStatus(kpi);
  const Icon = status === 'met' ? CheckCircle2 : status === 'missed' ? XCircle : CircleDashed;
  return <span className={`inline-flex items-center gap-1 text-[11px] ${STATUS_TONE[status]}`}>
    <Icon className="h-3.5 w-3.5" aria-hidden="true" />{STATUS_LABEL[status]}</span>;
}

/** One metric as a stat tile. */
function KpiTile({ kpi, onDrill }: Readonly<{ kpi: KpiValue; onDrill?: (id: DrillTarget) => void }>) {
  const drill = onDrill && DRILLABLE.has(kpi.id) ? () => onDrill(kpi.id as DrillTarget) : undefined;
  const body = <>
    <div className="flex items-start justify-between gap-2">
      <span className="text-[12px] font-medium text-content-secondary">{kpi.label}</span>
      <span className="font-mono text-[10px] text-content-muted">{kpi.code}</span>
    </div>
    {kpi.summary && <p className="mt-0.5 text-[10.5px] leading-snug text-content-muted">{kpi.summary}</p>}
    <div className="mt-1.5 flex items-baseline gap-2">
      <span className="text-2xl font-semibold tabular-nums tracking-tight text-content">{formatKpiValue(kpi.value, kpi.unit)}</span>
      {kpi.change !== null && <span className={`text-[11px] tabular-nums ${changeTone(kpi.change, kpi.direction)}`}
        title="Change from the previous week">{formatDifference(kpi.change, kpi.unit)} vs last week</span>}
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-content-muted">
      {kpi.target !== null && <span>{formatTarget(kpi)}{kpi.targetSource === 'agreed' ? ' (agreed)' : kpi.targetSource === 'default' ? ' (default)' : ''}</span>}
      {kpi.gap !== null && kpi.value !== null && <span>· {gapLabel(kpi)}</span>}
      {kpi.sampleSize !== null && kpi.value !== null && <span>{kpi.target !== null ? '· ' : ''}n = {kpi.sampleSize.toLocaleString()}</span>}
    </div>
    <div className="mt-2.5 flex items-end justify-between gap-3">
      <StatusMark kpi={kpi} />
      {kpi.series ? <KpiSparkline points={kpi.series} unit={kpi.unit} label={kpi.label} /> : <span className="text-[10px] text-content-muted">Right now</span>}
    </div>
    {kpi.value === null && EMPTY_HINT[kpi.id] && <p className="mt-2 text-[10.5px] leading-snug text-content-muted">{EMPTY_HINT[kpi.id]}</p>}
  </>;
  return drill
    ? <button type="button" onClick={drill} title={kpi.formula}
      className="group block w-full border-t border-divider py-4 pr-2 text-left transition-colors hover:bg-surface-high/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
      {body}<span className="mt-2 inline-flex items-center text-[10.5px] text-link opacity-80 group-hover:opacity-100">See records<ChevronRight className="h-3 w-3" /></span>
    </button>
    : <div className="border-t border-divider py-4 pr-2" title={kpi.formula}>{body}</div>;
}

const STAGE_LABEL: Record<ProjectStage, string> = {
  unset: 'Not set', poc: 'Proof of concept', contract: 'Proof of concept', development: 'Development', completed: 'Completed',
};

/** "3 on time of 4 · 1 overdue" */
function taskCell(tasks: ProjectServiceLevel['tasks']): string {
  if (!tasks) return '—';
  const done = tasks.onTime === null ? 'none finished' : `${formatKpiValue(tasks.onTime, '%')} on time of ${tasks.completed}`;
  return tasks.overdue ? `${done} · ${tasks.overdue} overdue` : done;
}

/** Agreed vs actual for each project, in the last 30 days. */
function ProjectLevels({ projects, kpis, showWorkspace }: Readonly<{ projects: ProjectServiceLevel[]; kpis: Map<KpiId, KpiValue>; showWorkspace: boolean }>) {
  const responseTarget = kpis.get('response_compliance')?.target ?? null;
  const resolutionTarget = kpis.get('resolution_compliance')?.target ?? null;
  const cell = (value: number | null, target: number | null, unit: '%') => {
    const tone = value === null || target === null ? 'text-content-muted' : value >= target ? 'text-status-success' : 'text-status-danger';
    return <span className={`tabular-nums ${tone}`}>{formatKpiValue(value, unit)}</span>;
  };
  if (!projects.length) return <p className="py-6 text-xs text-content-muted">No active projects yet.</p>;
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[1020px] text-left text-xs">
      <thead className="text-[10.5px] text-content-muted">
        <tr className="border-b border-divider">
          <th className="py-2 pr-3 font-medium">Project</th><th className="py-2 pr-3 font-medium">Stage</th><th className="py-2 pr-3 font-medium">Targets</th>
          <th className="py-2 pr-3 font-medium">Availability (agreed)</th><th className="py-2 pr-3 font-medium">Response ≥ {responseTarget ?? '—'}%</th>
          <th className="py-2 pr-3 font-medium">Resolution ≥ {resolutionTarget ?? '—'}%</th><th className="py-2 pr-3 font-medium">Breaches</th>
          <th className="py-2 pr-3 font-medium">Open requests</th><th className="py-2 pr-3 font-medium">First response</th>
          <th className="py-2 pr-3 font-medium">Tasks</th><th className="py-2 font-medium">Met SLA</th>
        </tr>
      </thead>
      <tbody>
        {projects.map(project => <tr key={project.projectId} className="border-b border-divider last:border-0">
          <td className="py-2.5 pr-3 font-medium text-content">{project.projectName}
            {showWorkspace && project.workspaceName && <div className="text-[10.5px] font-normal text-content-muted">{project.workspaceName}</div>}</td>
          <td className="py-2.5 pr-3 text-content-secondary">{project.stage ? STAGE_LABEL[project.stage] : '—'}</td>
          <td className="py-2.5 pr-3 text-content-secondary">{project.slaSource === 'contract' ? `Contract SLA (v${project.slaVersion})` : 'Organisation standard'}</td>
          <td className="py-2.5 pr-3">{cell(project.availability, project.agreed.availabilityTarget, '%')}
            <span className="text-content-muted"> / {project.agreed.availabilityTarget}%</span></td>
          <td className="py-2.5 pr-3">{cell(project.responseCompliance, responseTarget, '%')}</td>
          <td className="py-2.5 pr-3">{cell(project.resolutionCompliance, resolutionTarget, '%')}</td>
          <td className={`py-2.5 pr-3 tabular-nums ${project.breaches ? 'text-status-danger' : 'text-content-secondary'}`}>{project.breaches}</td>
          <td className="py-2.5 pr-3 tabular-nums text-content-secondary">{project.requests ? project.requests.open : '—'}
            {project.requests?.atRisk ? <span className="text-status-warning"> · {project.requests.atRisk} at risk</span> : null}</td>
          <td className="py-2.5 pr-3 tabular-nums text-content-secondary">{project.firstResponseMinutes === null ? '—' : formatDuration(project.firstResponseMinutes)}</td>
          <td className={`py-2.5 pr-3 tabular-nums ${project.tasks?.overdue ? 'text-status-warning' : 'text-content-secondary'}`}>{taskCell(project.tasks)}</td>
          <td className="py-2.5">{project.attained === null ? <span className="text-content-muted">Not measured</span>
            : project.attained ? <span className="inline-flex items-center gap-1 text-status-success"><CheckCircle2 className="h-3.5 w-3.5" />Yes</span>
              : <span className="inline-flex items-center gap-1 text-status-danger"><XCircle className="h-3.5 w-3.5" />No</span>}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

/** "Service levels met: 4 of 6 measured" over the SLM metrics that have a value and a target. */
function Headline({ kpis }: Readonly<{ kpis: KpiValue[] }>) {
  const statuses = kpis.map(kpiStatus);
  const met = statuses.filter(status => status === 'met').length;
  const measured = met + statuses.filter(status => status === 'missed').length;
  if (!measured) return <p className="mt-3 text-sm text-content-secondary">No service level has been measured against a target yet.</p>;
  return <p className="mt-3 text-sm text-content">
    <span className={`font-semibold ${met === measured ? 'text-status-success' : 'text-status-danger'}`}>Service levels met: {met} of {measured}</span>
    <span className="text-content-muted"> measured in the last 30 days{statuses.length > measured ? ` · ${statuses.length - measured} not measured yet` : ''}</span>
  </p>;
}

export function ServiceLevelOverview({ report, onDrill, requests, showWorkspace = false }: Readonly<{
  report: ServiceLevelReport; onDrill: (id: DrillTarget) => void;
  /** The request monitor, shown between the service levels and the projects. */
  requests?: ReactNode;
  showWorkspace?: boolean;
}>) {
  const byId = new Map(report.kpis.map(kpi => [kpi.id, kpi]));
  const slm = report.kpis.filter(kpi => kpi.group === 'slm');
  const supporting = report.kpis.filter(kpi => kpi.group === 'supporting');
  return <div className="space-y-9">
    <section aria-labelledby="slm-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="slm-heading" className="text-sm font-semibold text-content">Service level management</h2>
          <p className="mt-1 text-[11px] text-content-muted">Last {report.periodDays} days against agreed and target service levels · trends cover {report.weeks} weeks ·
            {' '}M codes are service level measures; S codes are supporting measures from other ITIL practices</p>
        </div>
        <span className="text-[10.5px] text-content-muted">Measured {new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(report.generatedAt))}</span>
      </div>
      <Headline kpis={slm} />
      <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
        {slm.map(kpi => <KpiTile key={kpi.id} kpi={kpi} onDrill={onDrill} />)}
      </div>
    </section>

    {requests}

    <section aria-labelledby="projects-heading">
      <h2 id="projects-heading" className="text-sm font-semibold text-content">Agreed vs actual, by project</h2>
      <p className="mt-1 text-[11px] text-content-muted">Each project is measured against the SLA in its signed contract, or the organisation standard when none was recorded.</p>
      <div className="mt-3"><ProjectLevels projects={report.projects} kpis={byId} showWorkspace={showWorkspace} /></div>
    </section>

    <section aria-labelledby="supporting-heading">
      <h2 id="supporting-heading" className="text-sm font-semibold text-content">Supporting indicators</h2>
      <p className="mt-1 text-[11px] text-content-muted">From other ITIL practices; they explain why a service level was met or missed.</p>
      <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 xl:grid-cols-5">
        {supporting.map(kpi => <div key={kpi.id}>
          <KpiTile kpi={kpi} onDrill={onDrill} />
          <p className="-mt-2 pb-2 text-[10px] text-content-muted">{kpi.practice}</p>
        </div>)}
      </div>
    </section>
  </div>;
}
