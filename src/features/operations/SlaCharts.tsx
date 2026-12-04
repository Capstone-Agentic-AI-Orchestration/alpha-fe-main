import type { KpiUnit, KpiValue, OperationsDailyChecks, OperationsIncident, OperationsTarget, OperationsTicket } from '@/shared/types/operations';
import { ownerLabel } from './RequestDetail';
import { formatDuration, kpiStatus, type KpiStatus } from './serviceLevelFormat';
import { isDueSoon, isLate } from './slaCells';
import { SectionTitle } from './ui';

/**
 * The Operations Center's small charts, each readable without its numbers:
 * a rate against its target as one bar, a site's last 30 days as one strip of
 * days, how much of a site's allowed downtime is used, and each project
 * manager's open requests split by where they stand.
 */

const DAY_MS = 86_400_000;
const MONTH_MINUTES = 30 * 1440;

/** The full value of a bar: rates out of 100%, ratings out of 5. Other units have no natural full bar. */
const SCALE: Partial<Record<KpiUnit, number>> = { '%': 100, score: 5 };
const BAR_FILL: Record<KpiStatus, string> = {
  missed: 'bg-status-danger', met: 'bg-status-success', unmeasured: 'bg-content-muted', no_target: 'bg-content-muted',
};

/** A rate or rating as a bar filled to its value, with a line at its target. Nothing for other units, or before it is measured. */
export function TargetBar({ kpi }: Readonly<{ kpi: KpiValue }>) {
  const full = SCALE[kpi.unit];
  if (full === undefined || kpi.value === null) return null;
  const fill = Math.min(100, Math.max(0, (kpi.value / full) * 100));
  const target = kpi.target === null ? null : Math.min(100, Math.max(0, (kpi.target / full) * 100));
  return <span aria-hidden="true" className="relative block h-2 w-full rounded-full bg-surface-high">
    <span className={`absolute inset-y-0 left-0 rounded-full ${BAR_FILL[kpiStatus(kpi)]}`} style={{ width: `${fill}%` }} />
    {target !== null && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-content" style={{ left: `calc(${target}% - 1px)` }} />}
  </span>;
}

/** The last 30 UTC calendar days, oldest first, as "2026-12-04": the days the backend counts checks by. */
function lastDays(now: number): string[] {
  return Array.from({ length: 30 }, (_, index) => new Date(now - (29 - index) * DAY_MS).toISOString().slice(0, 10));
}

/** Several sites' checks per day added together, for a project's strip. */
export function sumDays(sites: ReadonlyArray<Pick<OperationsTarget, 'dailyChecks'>>): OperationsDailyChecks[] {
  const byDay = new Map<string, OperationsDailyChecks>();
  for (const day of sites.flatMap(site => site.dailyChecks ?? [])) {
    const total = byDay.get(day.day) ?? { day: day.day, checks: 0, passed: 0 };
    byDay.set(day.day, { day: day.day, checks: total.checks + day.checks, passed: total.passed + day.passed });
  }
  return [...byDay.values()];
}

type DayTone = 'none' | 'up' | 'dip' | 'down';
const DAY_CLASS: Record<DayTone, string> = { none: 'bg-divider', up: 'bg-status-success/70', dip: 'bg-status-warning', down: 'bg-status-danger' };
const dayLabel = (day: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** A day is up when every check passed, a dip when some failed but it stayed at or above the target, down below it. */
function dayTone(day: OperationsDailyChecks | undefined, targetPercent: number | null): DayTone {
  if (!day?.checks) return 'none';
  if (day.passed === day.checks) return 'up';
  return targetPercent !== null && (day.passed / day.checks) * 100 < targetPercent ? 'down' : 'dip';
}

function dayTitle(key: string, day: OperationsDailyChecks | undefined): string {
  if (!day?.checks) return `${dayLabel(key)}: not checked`;
  const failed = day.checks - day.passed;
  const failedNote = failed ? ` · ${failed} failed checks` : '';
  return `${dayLabel(key)}: ${((day.passed / day.checks) * 100).toFixed(2)}% up${failedNote}`;
}

/** The last 30 days as one bar per day, like a status page: green when up all day, amber for a dip, red below the target. */
export function DailyUptimeStrip({ days, targetPercent, label, now = Date.now() }: Readonly<{
  days: OperationsDailyChecks[]; targetPercent: number | null; label: string; now?: number;
}>) {
  const byDay = new Map(days.map(day => [day.day, day]));
  const slots = lastDays(now).map(key => ({ key, day: byDay.get(key), tone: dayTone(byDay.get(key), targetPercent) }));
  const checked = slots.filter(slot => slot.tone !== 'none').length;
  const troubled = slots.filter(slot => slot.tone === 'dip' || slot.tone === 'down').length;
  const state = troubled ? `${troubled} with failed checks` : 'all up';
  const summary = checked ? `${checked} days checked, ${state}` : 'not checked yet';
  return <div role="img" aria-label={`${label}, last 30 days: ${summary}`} className="flex h-6 w-full max-w-[260px] items-stretch gap-[2px]">
    {slots.map(slot => <span key={slot.key} title={dayTitle(slot.key, slot.day)} className={`min-w-[3px] flex-1 rounded-[1px] ${DAY_CLASS[slot.tone]}`} />)}
  </div>;
}

/** Minutes of an outage inside the last 30 days; one still going counts up to now. */
function outageMinutesInMonth(incident: OperationsIncident, now: number): number {
  const start = Math.max(Date.parse(incident.startedAt), now - 30 * DAY_MS);
  const end = incident.resolvedAt ? Date.parse(incident.resolvedAt) : now;
  return Math.max(0, (end - start) / 60_000);
}

/** Each live site that was down in the last 30 days: minutes down, against the minutes its uptime target allows in 30 days. */
export function downtimeUse(targets: OperationsTarget[], incidents: OperationsIncident[], fleetTarget: number, now = Date.now()) {
  return targets.filter(target => target.environment === 'production').map(target => {
    const allowed = ((100 - (target.targetPercent ?? fleetTarget)) / 100) * MONTH_MINUTES;
    const used = incidents.filter(incident => incident.environment === 'production' && incident.url === target.url)
      .reduce((sum, incident) => sum + outageMinutesInMonth(incident, now), 0);
    return { target, allowed, used, share: allowed > 0 ? used / allowed : Number(used > 0) };
  }).filter(site => site.used > 0).sort((a, b) => b.share - a.share);
}

const shareTone = (share: number) => {
  if (share >= 1) return 'bg-status-danger';
  return share >= 0.75 ? 'bg-status-warning' : 'bg-status-success';
};

/**
 * How much of its allowed downtime each live site used in the last 30 days: the error budget a site's uptime target
 * sets. At 99.9% a site may be down about 43 minutes in 30 days; a full bar means the target is missed.
 */
export function DowntimeAllowance({ targets, incidents, fleetTarget }: Readonly<{ targets: OperationsTarget[]; incidents: OperationsIncident[]; fleetTarget: number }>) {
  const sites = downtimeUse(targets, incidents, fleetTarget);
  const allowed = ((100 - fleetTarget) / 100) * MONTH_MINUTES;
  return <section aria-labelledby="allowance-heading" className="space-y-2">
    <SectionTitle id="allowance-heading" title="Downtime allowance, last 30 days"
      info={`How long a live site may be down in 30 days and still meet its uptime target. At ${fleetTarget}%, that is ${formatDuration(allowed)}.`} />
    {sites.length ? <ul className="divide-y divide-divider border-y border-divider">{sites.map(site => <li key={site.target.id}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_220px_150px]">
      <span className="min-w-0"><span className="block truncate text-[14px] text-content">{site.target.url.replace(/^https?:\/\//, '')}</span>
        <span className="block truncate text-[12px] text-content-muted">{site.target.projectName}</span></span>
      <span className="col-span-2 block h-2 rounded-full bg-surface-high sm:col-span-1 sm:col-start-2 sm:row-start-1" aria-hidden="true">
        <span className={`block h-full rounded-full ${shareTone(site.share)}`} style={{ width: `${Math.min(100, Math.max(2, site.share * 100))}%` }} /></span>
      <span className="row-start-1 text-right text-[14px] tabular-nums text-content-secondary sm:col-start-3">
        {formatDuration(site.used)} <span className="text-content-muted">of {formatDuration(site.allowed)}</span></span>
    </li>)}</ul>
      : <p className="text-[14px] text-content-muted">No downtime in the last 30 days. Each site may be down {formatDuration(allowed)}.</p>}
  </section>;
}

/** One project manager's open requests by where they stand. */
interface OwnerLoad { owner: string | null; late: number; soon: number; waiting: number; onTrack: number; total: number }

/** Open requests by project manager, most late first, then most open; requests with no project manager last. */
export function ownerLoad(tickets: OperationsTicket[]): OwnerLoad[] {
  const byOwner = new Map<string | null, OwnerLoad>();
  for (const ticket of tickets.filter(item => !item.closedAt)) {
    const owner = ticket.ownerLogin ?? null;
    const load = byOwner.get(owner) ?? { owner, late: 0, soon: 0, waiting: 0, onTrack: 0, total: 0 };
    if (isLate(ticket)) load.late += 1;
    else if (isDueSoon(ticket)) load.soon += 1;
    else if (ticket.waitingOn === 'client') load.waiting += 1;
    else load.onTrack += 1;
    load.total += 1;
    byOwner.set(owner, load);
  }
  return [...byOwner.values()].sort((a, b) => Number(a.owner === null) - Number(b.owner === null) || b.late - a.late || b.total - a.total);
}

const SEGMENTS: ReadonlyArray<{ key: 'late' | 'soon' | 'waiting' | 'onTrack'; word: string; className: string }> = [
  { key: 'late', word: 'late', className: 'bg-status-danger' },
  { key: 'soon', word: 'due soon', className: 'bg-status-warning' },
  { key: 'waiting', word: 'waiting on client', className: 'bg-content-muted/50' },
  { key: 'onTrack', word: 'on track', className: 'bg-status-success/60' },
];

/** Each project manager's open requests as one bar, split into late, due soon, waiting on the client and on track. Clicking a bar opens their requests. */
export function OwnerLoadChart({ tickets, onOwner }: Readonly<{ tickets: OperationsTicket[]; onOwner: (owner: string | null) => void }>) {
  const rows = ownerLoad(tickets);
  if (!rows.length) return null;
  const most = Math.max(...rows.map(item => item.total));
  return <section aria-labelledby="owner-load-heading" className="space-y-2">
    <SectionTitle id="owner-load-heading" title="Open requests by project manager" />
    <ul>{rows.map(item => {
      const summary = SEGMENTS.filter(segment => item[segment.key] > 0).map(segment => `${item[segment.key]} ${segment.word}`).join(' · ');
      const name = item.owner ? ownerLabel(item.owner) : 'No project manager';
      return <li key={item.owner ?? 'none'}>
        <button type="button" onClick={() => onOwner(item.owner)} aria-label={`${name}: ${summary}. Show their requests.`}
          className="-mx-2 grid w-[calc(100%+1rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-md px-2 py-2 text-left transition-colors hover:bg-surface-high/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:grid-cols-[180px_minmax(0,1fr)_220px]">
          <span className="truncate text-[14px] font-medium text-content">{name}</span>
          <span className="col-span-2 row-start-2 block sm:col-span-1 sm:col-start-2 sm:row-start-1">
            <span className="flex h-3 overflow-hidden rounded-sm" style={{ width: `${(item.total / most) * 100}%` }}>
              {SEGMENTS.map(segment => item[segment.key] > 0 && <span key={segment.key} className={segment.className} style={{ flexGrow: item[segment.key] }} />)}
            </span>
          </span>
          <span className="truncate text-right text-[12px] tabular-nums text-content-muted sm:text-left">{summary}</span>
        </button>
      </li>;
    })}</ul>
  </section>;
}
