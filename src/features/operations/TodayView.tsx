import type { OperationsDeployment, OperationsSnapshot, OperationsTicket, ServiceLevelReport } from '@/shared/types/operations';
import { deploymentState, type SitesTab } from './LiveSitesView';
import type { ReportsTab } from './ReportsView';
import type { RequestFilter } from './RequestMonitor';
import { ownerLabel } from './RequestDetail';
import { ProjectsList, RequestsList } from './ServiceLevelOverview';
import { compactDuration, isDueSoon, isLate } from './slaCells';
import { Dot, quietButton, StatusText, type Tone } from './ui';

/**
 * Today: what needs the admin now, each item one problem with the action that
 * deals with it, and an "all clear" when there is nothing. Under it, the open
 * requests (most urgent first, each opening in full) and the projects. The
 * service levels themselves are in Reports.
 */

export type TodayAction =
  | { kind: 'ticket'; ticketId: string }
  | { kind: 'requests'; filter: RequestFilter }
  | { kind: 'sites'; tab: SitesTab }
  | { kind: 'reports'; tab: ReportsTab }
  | { kind: 'settings' };

export interface TodayItem {
  id: string; tone: Tone; title: string; detail?: string;
  actions: Array<{ label: string; action: TodayAction }>;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const isAre = (count: number) => (count === 1 ? 'is' : 'are');
const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
const oldestFirst = (a: OperationsTicket, b: OperationsTicket) => Date.parse(a.startedAt ?? '') - Date.parse(b.startedAt ?? '');

/** The latest live release of each project. */
function latestLiveReleases(deployments: OperationsDeployment[]): OperationsDeployment[] {
  const latest = new Map<string, OperationsDeployment>();
  for (const deployment of deployments.filter(item => item.environment === 'production')) {
    const previous = latest.get(deployment.projectId);
    if (!previous || Date.parse(deployment.startedAt) > Date.parse(previous.startedAt)) latest.set(deployment.projectId, deployment);
  }
  return [...latest.values()];
}

/** The requests that need someone: late first, then those close to a target. */
function requestItems(open: OperationsTicket[], now: number): TodayItem[] {
  const items: TodayItem[] = [];
  const late = open.filter(isLate).sort(oldestFirst);
  if (late.length) {
    const oldest = late[0];
    const owners = [...new Set(late.map(ticket => ticket.ownerLogin).filter((login): login is string => Boolean(login)))];
    const waited = oldest.startedAt ? `Oldest received ${compactDuration((now - Date.parse(oldest.startedAt)) / 60_000)} ago` : null;
    items.push({
      id: 'late', tone: 'danger', title: `${plural(late.length, 'request')} ${isAre(late.length)} late`,
      detail: [waited, owners.length ? `Project managers: ${owners.map(ownerLabel).join(', ')}` : null].filter(Boolean).join(' · '),
      actions: [{ label: 'Open oldest', action: { kind: 'ticket', ticketId: oldest.id } }, { label: 'See all late', action: { kind: 'requests', filter: 'late' } }],
    });
  }
  const soon = open.filter(isDueSoon);
  if (soon.length) {
    items.push({ id: 'soon', tone: 'warning', title: `${plural(soon.length, 'request')} ${isAre(soon.length)} due soon`,
      detail: '80% of the time to a reply or finish target is used', actions: [{ label: 'See them', action: { kind: 'requests', filter: 'due_soon' } }] });
  }
  return items;
}

/** Sites down now and live releases that failed. */
function siteItems(snapshot: OperationsSnapshot): TodayItem[] {
  const items: TodayItem[] = [];
  const down = snapshot.incidents.filter(incident => !incident.resolvedAt);
  const liveDown = down.filter(incident => incident.environment === 'production');
  const previewsDown = down.filter(incident => incident.environment !== 'production');
  if (liveDown.length) {
    items.push({ id: 'down', tone: 'danger', title: `${plural(liveDown.length, 'live site')} ${isAre(liveDown.length)} down`,
      detail: liveDown.map(incident => `${host(incident.url)} (${incident.projectName})`).join(', '),
      actions: [{ label: 'Open live sites', action: { kind: 'sites', tab: 'live' } }] });
  }
  if (previewsDown.length) {
    items.push({ id: 'previews', tone: 'warning', title: `${plural(previewsDown.length, 'client preview')} ${isAre(previewsDown.length)} down`,
      detail: `Clients cannot review or approve there: ${previewsDown.map(incident => incident.projectName).join(', ')}`,
      actions: [{ label: 'Open client previews', action: { kind: 'sites', tab: 'previews' } }] });
  }
  const failed = latestLiveReleases(snapshot.deployments).filter(deployment => deploymentState(deployment.status).tone === 'danger');
  if (failed.length) {
    items.push({ id: 'releases', tone: 'danger', title: `The latest live release failed for ${plural(failed.length, 'project')}`,
      detail: failed.map(deployment => deployment.projectName).join(', '), actions: [{ label: 'Open releases', action: { kind: 'sites', tab: 'releases' } }] });
  }
  return items;
}

/** Overdue tasks, missed delivery dates and projects with nothing to measure yet. */
function projectItems(snapshot: OperationsSnapshot, report: ServiceLevelReport | null, now: number): TodayItem[] {
  const items: TodayItem[] = [];
  const withOverdue = (report?.projects ?? []).filter(project => project.tasks?.overdue);
  const overdue = withOverdue.reduce((sum, project) => sum + (project.tasks?.overdue ?? 0), 0);
  if (overdue) {
    items.push({ id: 'tasks', tone: 'warning', title: `${plural(overdue, 'task')} ${isAre(overdue)} overdue`,
      detail: withOverdue.map(project => project.projectName).join(', '), actions: [{ label: 'See projects', action: { kind: 'reports', tab: 'projects' } }] });
  }
  const today = new Date(now).toISOString().slice(0, 10);
  const pastDate = snapshot.milestones.filter(milestone => !milestone.completed && milestone.targetDate && milestone.targetDate.slice(0, 10) < today);
  if (pastDate.length) {
    items.push({ id: 'milestones', tone: 'warning', title: `${plural(pastDate.length, 'milestone')} ${isAre(pastDate.length)} past ${pastDate.length === 1 ? 'its' : 'their'} date`,
      detail: pastDate.map(milestone => `${milestone.title} (${milestone.projectName})`).join(', '),
      actions: [{ label: 'See projects', action: { kind: 'reports', tab: 'projects' } }] });
  }
  const unmeasured = (report?.projects ?? []).filter(project => project.attained === null);
  if (unmeasured.length) {
    items.push({ id: 'unmeasured', tone: 'muted', title: `${plural(unmeasured.length, 'project')} ${isAre(unmeasured.length)} not measured yet`,
      detail: 'No live site or finished requests in the last 30 days. Leave out test and demo projects so they do not count.',
      actions: [{ label: 'Review projects', action: { kind: 'settings' } }] });
  }
  return items;
}

/** Everything on Today, most urgent kind first. */
export function todayItems(snapshot: OperationsSnapshot, report: ServiceLevelReport | null, now = Date.now()): TodayItem[] {
  const open = snapshot.tickets.filter(ticket => !ticket.closedAt);
  return [...requestItems(open, now), ...siteItems(snapshot), ...projectItems(snapshot, report, now)];
}

export function TodayView({ snapshot, report, showWorkspace, onAction, onViewRequests, onViewProjects }: Readonly<{
  snapshot: OperationsSnapshot; report: ServiceLevelReport | null; showWorkspace: boolean;
  onAction: (action: TodayAction) => void; onViewRequests: () => void; onViewProjects: () => void;
}>) {
  const items = todayItems(snapshot, report);
  const needing = items.filter(item => item.tone === 'danger' || item.tone === 'warning').length;
  let heading = 'All clear';
  if (needing) heading = `${needing} ${needing === 1 ? 'thing needs' : 'things need'} your attention`;
  const liveSites = snapshot.targets.filter(target => target.environment === 'production');
  const liveDown = snapshot.incidents.some(incident => !incident.resolvedAt && incident.environment === 'production');
  const owners = new Map(snapshot.projects.map(project => [project.projectId, project.ownerLogin]));
  return <div className="flex flex-col gap-6 fit:min-h-0 fit:flex-1">
    <section aria-labelledby="today-heading" className="shrink-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="today-heading" className="text-sm font-semibold text-content">{heading}</h2>
        {liveSites.length > 0 && !liveDown && <StatusText tone="success">All {plural(liveSites.length, 'live site')} up</StatusText>}
      </div>
      {items.length ? <ul className="mt-2 divide-y divide-divider border-y border-divider">{items.map(item => <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
        <span className="pt-0.5"><Dot tone={item.tone} /></span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-content">{item.title}</div>
          {item.detail && <div className="truncate text-[11px] text-content-muted" title={item.detail}>{item.detail}</div>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">{item.actions.map(({ label, action }) =>
          <button key={label} type="button" className={`${quietButton} h-7`} onClick={() => onAction(action)}>{label}</button>)}</div>
      </li>)}</ul>
        : <p className="mt-2 text-xs text-content-muted">No late requests, sites down, failed releases or missed dates. Everything is on track.</p>}
    </section>

    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] fit:min-h-[168px] fit:flex-1 fit:grid-rows-[minmax(168px,1fr)]">
      <RequestsList tickets={snapshot.tickets} showWorkspace={showWorkspace} onViewAll={onViewRequests}
        onOpenTicket={ticketId => onAction({ kind: 'ticket', ticketId })} />
      {report && <ProjectsList projects={report.projects} kpis={report.kpis} owners={owners} showWorkspace={showWorkspace} onViewAll={onViewProjects} />}
    </div>
  </div>;
}
