import { useState } from 'react';
import type { KpiValue, OperationsSnapshot, ProjectServiceLevel, ProjectStage } from '@/shared/types/operations';
import { formatDuration, formatKpiValue } from './serviceLevelFormat';
import { Pager, pageOf, useFitRows } from './fitRows';
import { dateOnly, dateTime, StatePill } from './slaCells';
import { headRow, linkButton, row, SectionTitle, Segmented, StatusText, table, th } from './ui';

/**
 * Every active project against its agreed service levels, and the dates it was
 * promised: the Projects view. Both lists page to the window instead of scrolling.
 */

export const STAGE_LABEL: Record<ProjectStage, string> = {
  unset: 'Stage not set', poc: 'Proof of concept', contract: 'Proof of concept', development: 'Development', completed: 'Completed',
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The reply and finish targets every project's rates are read against. */
export function requestTargets(kpis: KpiValue[]) {
  return {
    response: kpis.find(kpi => kpi.id === 'response_compliance')?.target ?? null,
    resolution: kpis.find(kpi => kpi.id === 'resolution_compliance')?.target ?? null,
  };
}

/** Which of its targets a project is missing, in words: "Uptime 98.2%", "Replies 50% on time", "2 late requests". */
export function missedTargets(project: ProjectServiceLevel, targets: ReturnType<typeof requestTargets>): string[] {
  const missed: string[] = [];
  if (project.availability !== null && project.availability < project.agreed.availabilityTarget) missed.push(`Uptime ${formatKpiValue(project.availability, '%')}`);
  if (project.responseCompliance !== null && targets.response !== null && project.responseCompliance < targets.response) {
    missed.push(`Replies ${formatKpiValue(project.responseCompliance, '%')} on time`);
  }
  if (project.resolutionCompliance !== null && targets.resolution !== null && project.resolutionCompliance < targets.resolution) {
    missed.push(`Finished ${formatKpiValue(project.resolutionCompliance, '%')} on time`);
  }
  if (project.breaches) missed.push(plural(project.breaches, 'late request'));
  return missed;
}

/** Whether a project met every target it was measured against in the period, naming up to `limit` of what it missed. */
export function AgreementMark({ attained, missed = [], limit = 2 }: Readonly<{ attained: boolean | null; missed?: string[]; limit?: number }>) {
  if (attained === null) return <StatusText tone="muted">Not measured</StatusText>;
  if (attained) return <StatusText tone="success">Meeting targets</StatusText>;
  const shown = missed.slice(0, limit).join(' · ');
  return <span title={missed.join(' · ') || undefined} className="inline-flex min-w-0 max-w-full">
    <StatusText tone="danger" className="min-w-0 max-w-full">
      <span className="truncate">{shown || 'Missing targets'}{missed.length > limit ? ` +${missed.length - limit} more` : ''}</span>
    </StatusText>
  </span>;
}

/** Projects missing targets first, then those not measured, then by overdue tasks and open requests. */
export function byAttention(projects: ProjectServiceLevel[]): ProjectServiceLevel[] {
  const RANK = { false: 0, null: 1, true: 2 } as const;
  const rank = (project: ProjectServiceLevel) => RANK[String(project.attained) as keyof typeof RANK];
  return [...projects].sort((a, b) => rank(a) - rank(b) || (b.tasks?.overdue ?? 0) - (a.tasks?.overdue ?? 0)
    || (b.requests?.open ?? 0) - (a.requests?.open ?? 0) || a.projectName.localeCompare(b.projectName));
}

/** "75% on time of 4 · 2 overdue" */
export function taskCell(tasks: ProjectServiceLevel['tasks']): string {
  if (!tasks) return '—';
  const done = tasks.onTime === null ? 'none finished' : `${formatKpiValue(tasks.onTime, '%')} on time of ${tasks.completed}`;
  return tasks.overdue ? `${done} · ${tasks.overdue} overdue` : done;
}

export function stageLine(project: ProjectServiceLevel, showWorkspace: boolean): string {
  return [showWorkspace ? project.workspaceName : null, project.stage ? STAGE_LABEL[project.stage] : null].filter(Boolean).join(' · ');
}

/** The project and milestone dates behind "Milestones on time" (M7). */
export function deliveryRows(snapshot: Pick<OperationsSnapshot, 'projects' | 'milestones'>) {
  return [
    ...snapshot.projects.map(project => ({ id: `project-${project.projectId}`, title: 'Whole project', projectName: project.projectName,
      targetDate: project.targetDate, completedAt: project.completedAt, performance: project.targetPerformance })),
    ...snapshot.milestones.map(milestone => ({ id: `milestone-${milestone.projectId}-${milestone.id}`, title: milestone.title, projectName: milestone.projectName,
      targetDate: milestone.targetDate as string | null, completedAt: milestone.completedAt ?? null, performance: milestone.targetPerformance })),
  ];
}
export type DeliveryRow = ReturnType<typeof deliveryRows>[number];

const ROW = 64;
const DATE_ROW = 56;

/** Which targets a project is measured against: its contract (and version), or the company standard. */
function agreementLabel(project: ProjectServiceLevel): string {
  if (project.slaSource !== 'contract') return 'Company standard';
  return project.slaVersion ? `Contract v${project.slaVersion}` : 'Contract';
}

function rateTone(value: number | null, target: number | null): string {
  if (value === null || target === null) return 'text-content-muted';
  return value >= target ? 'text-content' : 'text-status-danger';
}

/**
 * Measured projects first, those missing targets at the top. Projects with nothing to measure yet (no live site and
 * no finished requests) are folded into one line under the table, so they do not bury the ones that are.
 */
function LevelsTable({ projects, kpis, showWorkspace }: Readonly<{ projects: ProjectServiceLevel[]; kpis: KpiValue[]; showWorkspace: boolean }>) {
  const [page, setPage] = useState(0);
  const [showUnmeasured, setShowUnmeasured] = useState(false);
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 40 });
  const targets = requestTargets(kpis);
  const unmeasured = projects.filter(project => project.attained === null);
  const listed = byAttention(showUnmeasured ? projects : projects.filter(project => project.attained !== null));
  const shown = pageOf(listed, page, rows);
  const empty = projects.length ? 'No project is measured yet.' : 'No active projects yet.';
  const rate = (value: number | null, target: number | null) => <span className={`tabular-nums ${rateTone(value, target)}`}>{formatKpiValue(value, '%')}</span>;
  return <>
    {unmeasured.length > 0 && <p className="shrink-0 pt-3 text-[14px] text-content-muted">
      <span className="text-content-secondary">{plural(unmeasured.length, 'project')} not measured yet</span> (no live site or finished requests):{' '}
      {unmeasured.map(project => project.projectName).join(', ')}.{' '}
      <button type="button" className={linkButton} onClick={() => { setShowUnmeasured(value => !value); setPage(0); }}>
        {showUnmeasured ? 'Hide them from the table' : 'Show them in the table'}</button>
    </p>}
    <div ref={box} className="mt-3 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      {!listed.length ? <p className="py-6 text-[14px] text-content-muted">{empty}</p> : <table className={`${table} min-w-[860px]`}>
        <thead><tr className={headRow}>
          <th className={th}>Project</th><th className={th}>Live sites up</th>
          <th className={th}>Replied on time{targets.response !== null ? ` · ≥ ${targets.response}%` : ''}</th>
          <th className={th}>Finished on time{targets.resolution !== null ? ` · ≥ ${targets.resolution}%` : ''}</th>
          <th className={th}>Open requests and tasks</th><th className={th}>Result</th>
        </tr></thead>
        <tbody>{shown.visible.map(project => <tr key={project.projectId} className={`${row} h-16`}>
          <td className="max-w-[240px] pr-4"><div className="truncate font-medium text-content">{project.projectName}</div>
            <div className="truncate text-[12px] text-content-muted">{[stageLine(project, showWorkspace), agreementLabel(project)].filter(Boolean).join(' · ')}</div></td>
          <td className="whitespace-nowrap pr-4">{project.availability === null ? <span className="text-content-muted">No live site</span>
            : <>{rate(project.availability, project.agreed.availabilityTarget)}<span className="text-[12px] text-content-muted"> of {project.agreed.availabilityTarget}%</span></>}</td>
          <td className="pr-4">{project.responseCompliance === null ? <span className="text-content-muted">No replies yet</span> : rate(project.responseCompliance, targets.response)}
            {project.firstResponseMinutes !== null && <div className="text-[12px] text-content-muted">first reply avg {formatDuration(project.firstResponseMinutes)}</div>}</td>
          <td className="pr-4">{project.resolutionCompliance === null ? <span className="text-content-muted">None finished</span> : rate(project.resolutionCompliance, targets.resolution)}</td>
          <td className="max-w-[240px] pr-4 text-content-secondary">
            <div className="truncate tabular-nums">{project.requests ? plural(project.requests.open, 'open request') : 'No requests'}
              {project.requests?.atRisk ? <span className="text-status-warning"> · {project.requests.atRisk} due soon</span> : null}</div>
            <div className={`truncate text-[12px] tabular-nums ${project.tasks?.overdue ? 'text-status-warning' : 'text-content-muted'}`}>Tasks: {taskCell(project.tasks)}</div></td>
          <td className="max-w-[240px]"><AgreementMark attained={project.attained} missed={missedTargets(project, targets)} /></td>
        </tr>)}</tbody>
      </table>}
    </div>
    <Pager page={shown.page} pages={shown.pages} size={rows} total={listed.length} noun="projects" onPage={setPage} />
  </>;
}

function DatesTable({ deliveries }: Readonly<{ deliveries: DeliveryRow[] }>) {
  const [page, setPage] = useState(0);
  const [box, rows] = useFitRows<HTMLDivElement>(DATE_ROW, { reserved: 40 });
  const shown = pageOf(deliveries, page, rows);
  return <>
    <div ref={box} className="mt-3 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      {!deliveries.length ? <p className="py-6 text-[14px] text-content-muted">No project or milestone has a target date yet. Dates are set on each project.</p> : <table className={`${table} min-w-[720px]`}>
        <thead><tr className={headRow}><th className={th}>Delivery</th><th className={th}>Project</th><th className={th}>Target date</th><th className={th}>Finished</th><th className={th}>Result</th></tr></thead>
        <tbody>{shown.visible.map(item => <tr key={item.id} className={`${row} h-14`}>
          <td className="max-w-[260px] truncate pr-4 font-medium text-content">{item.title}</td>
          <td className="max-w-[220px] truncate pr-4 text-content-secondary">{item.projectName}</td>
          <td className="whitespace-nowrap pr-4 text-content-secondary">{dateOnly(item.targetDate)}</td>
          <td className="whitespace-nowrap pr-4 text-content-secondary">{item.completedAt ? dateTime(item.completedAt) : 'Not yet'}</td>
          <td><StatePill state={item.performance} /></td>
        </tr>)}</tbody>
      </table>}
    </div>
    <Pager page={shown.page} pages={shown.pages} size={rows} total={deliveries.length} noun="dates" onPage={setPage} />
  </>;
}

export function ProjectLevels({ projects, kpis, showWorkspace, deliveries }: Readonly<{
  projects: ProjectServiceLevel[]; kpis: KpiValue[]; showWorkspace: boolean;
  /** Project and milestone dates; when given, the view offers them beside the service levels. */
  deliveries?: DeliveryRow[];
}>) {
  const [view, setView] = useState<'levels' | 'dates'>('levels');
  const late = deliveries?.filter(item => item.performance === 'late').length ?? 0;
  return <section aria-labelledby="projects-heading" className="flex flex-col fit:min-h-0 fit:flex-1">
    <SectionTitle id="projects-heading" title="Projects: promised vs actual"
      description="Last 30 days. Each project is measured against the targets in its signed contract, or the company standard when it has none." />
    {deliveries && <div className="mt-3"><Segmented label="Projects view" value={view} onChange={setView} options={[
      { id: 'levels', label: 'Service levels', count: projects.length },
      { id: 'dates', label: late ? `Milestone dates · ${late} late` : 'Milestone dates' },
    ]} /></div>}
    {view === 'dates' && deliveries ? <DatesTable deliveries={deliveries} /> : <LevelsTable projects={projects} kpis={kpis} showWorkspace={showWorkspace} />}
  </section>;
}
