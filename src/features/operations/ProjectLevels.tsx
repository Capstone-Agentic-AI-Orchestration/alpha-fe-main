import { useState } from 'react';
import { CheckCircle2, CircleDashed, XCircle } from 'lucide-react';
import type { KpiValue, ProjectServiceLevel, ProjectStage } from '@/shared/types/operations';
import { formatDuration, formatKpiValue } from './serviceLevelFormat';
import { Pager, pageOf, useFitRows } from './fitRows';

/** Every active project against its agreed service levels: the Projects view. It pages to the window instead of scrolling. */

export const STAGE_LABEL: Record<ProjectStage, string> = {
  unset: 'Stage not set', poc: 'Proof of concept', contract: 'Proof of concept', development: 'Development', completed: 'Completed',
};

/** Whether a project met every target it was measured against in the period. */
export function AgreementMark({ attained }: Readonly<{ attained: boolean | null }>) {
  if (attained === null) return <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-content-muted"><CircleDashed className="h-3.5 w-3.5" />Not measured</span>;
  return attained
    ? <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-status-success"><CheckCircle2 className="h-3.5 w-3.5" />Meeting targets</span>
    : <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-status-danger"><XCircle className="h-3.5 w-3.5" />Missing targets</span>;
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

const ROW = 52;

function rateTone(value: number | null, target: number | null): string {
  if (value === null || target === null) return 'text-content-muted';
  return value >= target ? 'text-status-success' : 'text-status-danger';
}

export function ProjectLevels({ projects, kpis, showWorkspace }: Readonly<{ projects: ProjectServiceLevel[]; kpis: KpiValue[]; showWorkspace: boolean }>) {
  const [page, setPage] = useState(0);
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 34 });
  const responseTarget = kpis.find(kpi => kpi.id === 'response_compliance')?.target ?? null;
  const resolutionTarget = kpis.find(kpi => kpi.id === 'resolution_compliance')?.target ?? null;
  const shown = pageOf(byAttention(projects), page, rows);
  const cell = (value: number | null, target: number | null) => <span className={`tabular-nums ${rateTone(value, target)}`}>{formatKpiValue(value, '%')}</span>;
  return <section aria-labelledby="projects-heading" className="flex flex-col fit:min-h-0 fit:flex-1">
    <h2 id="projects-heading" className="text-sm font-semibold text-content">Projects: promised vs actual</h2>
    <p className="mt-1 text-[11px] text-content-muted">Last 30 days. Each project is measured against the targets in its signed contract, or the company standard when it has none.</p>
    <div ref={box} className="mt-3 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      {!projects.length ? <p className="py-6 text-xs text-content-muted">No active projects yet.</p> : <table className="w-full min-w-[900px] text-left text-xs">
        <thead className="text-[10.5px] text-content-muted">
          <tr className="h-[34px] border-b border-divider">
            <th className="pr-3 font-medium">Project</th><th className="pr-3 font-medium">Targets from</th>
            <th className="pr-3 font-medium">Live sites up</th><th className="pr-3 font-medium">Replied on time ≥ {responseTarget ?? '—'}%</th>
            <th className="pr-3 font-medium">Finished on time ≥ {resolutionTarget ?? '—'}%</th><th className="pr-3 font-medium">Late requests</th>
            <th className="pr-3 font-medium">Open requests</th><th className="pr-3 font-medium">Tasks</th><th className="font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {shown.visible.map(project => <tr key={project.projectId} className="h-[52px] border-b border-divider last:border-0">
            <td className="max-w-[220px] pr-3"><div className="truncate font-medium text-content">{project.projectName}</div>
              <div className="truncate text-[10.5px] text-content-muted">{stageLine(project, showWorkspace) || '—'}</div></td>
            <td className="pr-3 text-content-secondary">{project.slaSource === 'contract' ? 'Contract' : 'Company standard'}</td>
            <td className="pr-3">{cell(project.availability, project.agreed.availabilityTarget)}<span className="text-content-muted"> / {project.agreed.availabilityTarget}%</span></td>
            <td className="pr-3">{cell(project.responseCompliance, responseTarget)}
              {project.firstResponseMinutes !== null && <div className="text-[10.5px] text-content-muted">first reply avg {formatDuration(project.firstResponseMinutes)}</div>}</td>
            <td className="pr-3">{cell(project.resolutionCompliance, resolutionTarget)}</td>
            <td className={`pr-3 tabular-nums ${project.breaches ? 'text-status-danger' : 'text-content-secondary'}`}>{project.breaches}</td>
            <td className="pr-3 tabular-nums text-content-secondary">{project.requests ? project.requests.open : '—'}
              {project.requests?.atRisk ? <span className="text-status-warning"> · {project.requests.atRisk} due soon</span> : null}</td>
            <td className={`pr-3 tabular-nums ${project.tasks?.overdue ? 'text-status-warning' : 'text-content-secondary'}`}>{taskCell(project.tasks)}</td>
            <td><AgreementMark attained={project.attained} /></td>
          </tr>)}
        </tbody>
      </table>}
    </div>
    <Pager page={shown.page} pages={shown.pages} size={rows} total={projects.length} noun="projects" onPage={setPage} />
  </section>;
}
