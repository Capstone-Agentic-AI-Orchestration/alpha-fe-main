import type { OperationsDeployment, OperationsSnapshot, OperationsTicket, ServiceLevelReport } from '@/shared/types/operations';
import { deploymentState, type SitesTab } from './LiveSitesView';
import type { ReportsTab } from './ReportsView';
import type { RequestFilter } from './RequestMonitor';
import { ownerLabel } from './RequestDetail';
import { compactDuration, isDueSoon, isLate } from './slaCells';
import { Dot, quietButton, StatusText, type Tone } from './ui';

/**
 * Today: what needs the admin now, one line per problem with the action that
 * deals with it, and "All clear" when there is nothing. Late requests are
 * grouped by project manager, because the admin's next step is with the person
 * who owns them. Lists and measures live on Requests, Live sites and Reports.
 */

export type TodayAction =
  | { kind: 'ticket'; ticketId: string }
  /** `owner`: one project manager's requests; null for requests with none; left out for everyone's. */
  | { kind: 'requests'; filter: RequestFilter; owner?: string | null }
  | { kind: 'sites'; tab: SitesTab }
  | { kind: 'reports'; tab: ReportsTab };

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

/** Late requests, one line per project manager (most late first), then those due soon. */
function requestItems(open: OperationsTicket[], now: number): TodayItem[] {
  const byOwner = new Map<string | null, OperationsTicket[]>();
  for (const ticket of open.filter(isLate).sort(oldestFirst)) {
    const owner = ticket.ownerLogin ?? null;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), ticket]);
  }
  const items: TodayItem[] = [...byOwner.entries()].sort((a, b) => b[1].length - a[1].length).map(([owner, tickets]) => {
    const oldest = tickets[0];
    const count = tickets.length;
    const verb = count === 1 ? 'has' : 'have';
    const waited = oldest.startedAt ? `Oldest received ${compactDuration((now - Date.parse(oldest.startedAt)) / 60_000)} ago` : null;
    const titles = tickets.slice(0, 3).map(ticket => ticket.title).join(', ') + (count > 3 ? ` and ${count - 3} more` : '');
    const actions: TodayItem['actions'] = [{ label: 'Open oldest', action: { kind: 'ticket', ticketId: oldest.id } }];
    if (count > 1) actions.push({ label: 'See them', action: { kind: 'requests', filter: 'late', owner } });
    return {
      id: `late-${owner ?? 'none'}`, tone: 'danger',
      title: owner ? `${ownerLabel(owner)} has ${plural(count, 'late request')}` : `${plural(count, 'late request')} ${verb} no project manager`,
      detail: [waited, titles].filter(Boolean).join(' · '), actions,
    };
  });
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

/** Overdue tasks and missed delivery dates. */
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
  return items;
}

/** Everything on Today, most urgent kind first. */
export function todayItems(snapshot: OperationsSnapshot, report: ServiceLevelReport | null, now = Date.now()): TodayItem[] {
  const open = snapshot.tickets.filter(ticket => !ticket.closedAt);
  return [...requestItems(open, now), ...siteItems(snapshot), ...projectItems(snapshot, report, now)];
}

export function TodayView({ snapshot, report, onAction }: Readonly<{
  snapshot: OperationsSnapshot; report: ServiceLevelReport | null; onAction: (action: TodayAction) => void;
}>) {
  const items = todayItems(snapshot, report);
  const liveSites = snapshot.targets.filter(target => target.environment === 'production');
  const liveDown = snapshot.incidents.some(incident => !incident.resolvedAt && incident.environment === 'production');
  let heading = 'All clear';
  if (items.length) heading = `${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} your attention`;
  return <section aria-labelledby="today-heading">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="today-heading" className="text-[18px] font-semibold text-content">{heading}</h2>
      {liveSites.length > 0 && !liveDown && <StatusText tone="success">All {plural(liveSites.length, 'live site')} up</StatusText>}
    </div>
    {items.length ? <ul className="mt-3 divide-y divide-divider border-y border-divider">{items.map(item => <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
      <Dot tone={item.tone} />
      <div className="min-w-0 flex-1">
        <div className="text-[16px] font-medium text-content">{item.title}</div>
        {item.detail && <div className="mt-0.5 truncate text-[14px] text-content-muted" title={item.detail}>{item.detail}</div>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">{item.actions.map(({ label, action }) =>
        <button key={label} type="button" className={quietButton} onClick={() => onAction(action)}>{label}</button>)}</div>
    </li>)}</ul>
      : <p className="mt-3 text-[16px] text-content-secondary">No late requests, sites down, failed releases or missed dates. Everything is on track.</p>}
  </section>;
}
