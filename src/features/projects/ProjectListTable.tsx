import { ArrowDown, ArrowUp, Flame, Minus } from 'lucide-react';
import type { Issue, Project, ProjectStatus } from '@/shared/types';

export type ProjectListEntry = Pick<Project, 'id' | 'name'> &
  Partial<Pick<Project, 'icon' | 'status' | 'priority' | 'createdAt' | 'totalIssues' | 'completedIssues'>> & {
    readOnly?: boolean;
  };

const statusColor: Partial<Record<ProjectStatus, string>> = {
  in_progress: 'bg-cyan-400',
  completed: 'bg-emerald-400',
  paused: 'bg-amber-400',
};

function ProjectPriority({ project }: Readonly<{ project: ProjectListEntry }>) {
  switch (project.priority) {
    case 'urgent': return <span className="inline-flex items-center gap-1.5 text-status-danger"><Flame className="h-3.5 w-3.5" aria-hidden="true" />Urgent</span>;
    case 'high': return <span className="text-status-warning">High</span>;
    case 'medium': return <span className="text-status-info">Medium</span>;
    case 'low': return <span className="text-content-secondary">Low</span>;
    default: return project.status
      ? <span className="inline-flex items-center gap-1.5 text-content-muted"><Minus className="h-3.5 w-3.5" aria-hidden="true" />No priority</span>
      : <span className="text-content-muted">—</span>;
  }
}

function ProjectProgress({ done, total }: Readonly<{ done: number; total: number }>) {
  if (!total) return <span className="font-mono text-sm text-content-muted">—</span>;

  const percentage = Math.min(100, Math.round((done / total) * 100));
  const circumference = 2 * Math.PI * 6;
  const offset = circumference - (percentage / 100) * circumference;

  return <div className="flex items-center gap-2">
    <svg aria-hidden="true" className="h-4 w-4 shrink-0 -rotate-90" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="6" className="stroke-gray-700/60" strokeWidth="2" fill="none" />
      <circle cx="8" cy="8" r="6" className="stroke-emerald-400 transition-all duration-300" strokeWidth="2"
        strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" fill="none" />
    </svg>
    <span className="font-mono text-xs text-content-secondary">{done}/{total}</span>
  </div>;
}

export function ProjectListTable({ projects, issues = [], onOpenProject, createdSort, openLabel }: Readonly<{
  projects: readonly ProjectListEntry[];
  issues?: readonly Pick<Issue, 'projectId' | 'status'>[];
  onOpenProject: (projectId: string) => void;
  createdSort?: 'asc' | 'desc';
  openLabel?: (projectName: string) => string;
}>) {
  const progress = new Map<string, { total: number; done: number }>();
  for (const issue of issues) {
    if (!issue.projectId) continue;
    const counts = progress.get(issue.projectId) ?? { total: 0, done: 0 };
    counts.total += 1;
    if (issue.status === 'done') counts.done += 1;
    progress.set(issue.projectId, counts);
  }
  const SortIcon = createdSort === 'asc' ? ArrowUp : ArrowDown;
  const cell = 'px-2 first:pl-4 last:pr-4';

  return <div className="overflow-x-auto">
    <table aria-label="Projects" className="w-full min-w-[40rem] table-fixed text-xs">
      <colgroup><col className="w-5/12" /><col className="w-2/12" /><col className="w-2/12" /><col className="w-[11%]" /><col /></colgroup>
      <thead className="border-b border-divider text-left text-content-muted">
        <tr>
          <th scope="col" className={`${cell} py-2 font-normal`}>Name</th>
          <th scope="col" className={`${cell} py-2 font-normal`}>Status</th>
          <th scope="col" className={`${cell} py-2 font-normal`}>Priority</th>
          <th scope="col" className={`${cell} py-2 font-normal`}>Progress</th>
          <th scope="col" aria-sort={createdSort && (createdSort === 'asc' ? 'ascending' : 'descending')} className={`${cell} py-2 text-right font-normal`}>
            <span className="inline-flex items-center gap-1">Created {createdSort && <SortIcon className="h-3 w-3" aria-hidden="true" />}</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-divider">
        {projects.map(project => {
          const counts = progress.get(project.id);
          const name = <>
            <span className="shrink-0 text-base" aria-hidden="true">{project.icon || '📁'}</span>
            <span className="truncate" title={project.name}>{project.name}</span>
          </>;
          const nameClass = 'flex min-w-0 items-center gap-3 text-left font-medium text-content';
          return <tr key={project.id} className="relative transition-colors focus-within:bg-surface-high hover:bg-surface-high">
            <td className={`${cell} py-3.5`}>
              {project.readOnly ? <span className={nameClass}>{name}</span> : <button type="button"
                onClick={() => onOpenProject(project.id)} aria-label={openLabel?.(project.name)}
                className={`${nameClass} w-full rounded-sm after:absolute after:inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-link`}>
                {name}
              </button>}
            </td>
            <td className={`${cell} text-content-secondary`}>
              {project.status ? <span className="flex items-center gap-1.5 font-mono text-[11px] capitalize">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusColor[project.status] ?? 'bg-gray-500'}`} aria-hidden="true" />
                {project.status.replace('_', ' ')}
              </span> : '—'}
            </td>
            <td className={cell}><ProjectPriority project={project} /></td>
            <td className={cell}><ProjectProgress done={counts?.done ?? project.completedIssues ?? 0} total={counts?.total ?? project.totalIssues ?? 0} /></td>
            <td className={`${cell} text-right tabular-nums text-content-muted`}>
              {project.createdAt ? <time dateTime={project.createdAt}>{new Date(project.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</time> : '—'}
            </td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}
