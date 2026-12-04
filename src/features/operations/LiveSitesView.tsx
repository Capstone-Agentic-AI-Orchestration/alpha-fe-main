import { Fragment, useState } from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';
import type { OperationsDeployment, OperationsIncident, OperationsSnapshot, OperationsTarget } from '@/shared/types/operations';
import { CustomDomainSites } from './CustomDomainSites';
import { compactDuration, dateOnly, dateTime } from './slaCells';
import { Dot, headRow, row, SectionTitle, Segmented, StatusText, table, th, type Tone } from './ui';

/**
 * Live and staging sites, their outages and their releases: the "Live sites &
 * releases" view. Live (production, main) sites come first: a live site down now
 * is a red alert above the tabs, and the first tab is the live sites with their
 * outages. The UAT sites are client previews, where clients review work and
 * approve a release: checked every 5 minutes, not counted toward uptime, a
 * preview down now is an amber notice, and they have their own tab. Sites are
 * grouped by project: a project with every site up folds into one line, one with
 * a problem opens. Releases show live ones unless the reader includes the previews.
 */

/** A release's result in words: Ready, Replaced, Failed, or the provider's own word while it runs. */
export function deploymentState(status: string): { label: string; tone: Tone } {
  const value = status.toLowerCase();
  if (['live', 'ready', 'success', 'succeeded', 'deployed', 'completed'].includes(value)) return { label: 'Ready', tone: 'success' };
  // Vercel deactivates a deployment when a newer one replaces it: not a failure.
  if (value === 'deactivated') return { label: 'Replaced', tone: 'muted' };
  if (['failed', 'failure', 'canceled', 'cancelled', 'build_failed'].includes(value)) return { label: 'Failed', tone: 'danger' };
  return { label: status.replace(/_/g, ' '), tone: 'warning' };
}

function coverageLabel(target: OperationsTarget): string {
  if (!target.coverageStart) return 'Waiting for the first check';
  const days = Math.max(1, Math.round((Date.now() - Date.parse(target.coverageStart)) / 86_400_000));
  return days >= 30 ? `${target.samples30d.toLocaleString()} checks in 30 days` : `Checked since ${dateOnly(target.coverageStart)} (${days}d)`;
}

const minutesBetween = (from: string, to: string | null) => Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 60_000));
const uptime = (value: number | null) => value === null ? '—' : `${value.toFixed(2)}%`;

/** The last checks as a strip: passes neutral, failures red and full height. */
function CheckStrip({ target }: Readonly<{ target: OperationsTarget }>) {
  const recent = (target.recentSamples ?? []).slice(-36);
  if (!recent.length) return <span className="text-[12px] text-content-muted">History starts with the first check</span>;
  const failed = recent.filter(sample => !sample.ok).length;
  return <div className="flex h-5 w-full max-w-[180px] items-end gap-[2px]" role="img"
    aria-label={`${recent.length} recent checks, ${failed ? `${failed} failed` : 'all passed'}`}>
    {recent.map((sample, index) => <span key={`${sample.checkedAt}-${index}`} title={`${dateTime(sample.checkedAt)} · ${sample.ok ? 'Up' : 'Failed'} · ${sample.latencyMs} ms`}
      className={`min-w-[2px] flex-1 rounded-[1px] ${sample.ok ? 'bg-content-muted/45' : 'bg-status-danger'}`}
      style={{ height: `${sample.ok ? Math.max(35, Math.min(100, sample.latencyMs / 3)) : 100}%` }} />)}
  </div>;
}

const isBelow = (target: OperationsTarget, targetPercent: number) =>
  target.environment === 'production' && target.uptimePercent30d !== null && target.uptimePercent30d < targetPercent;
const siteHead = <thead><tr className={headRow}><th className={th}>Site</th><th className={th}>Last checks</th><th className={th}>Up, last 30 days</th><th className={th}>Checks</th></tr></thead>;

function SiteRow({ target, targetPercent, showWorkspace, down = false, indent = false }: Readonly<{
  target: OperationsTarget; targetPercent: number; showWorkspace: boolean; down?: boolean; indent?: boolean;
}>) {
  const live = target.environment === 'production';
  return <tr className={`${row} h-16`}>
    <td className={`max-w-[320px] pr-4 ${indent ? 'pl-6' : ''}`}>
      <a href={target.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate font-medium text-content hover:text-link">
        <span className="truncate">{target.url.replace(/^https?:\/\//, '')}</span><ExternalLink className="h-3 w-3 shrink-0 text-content-muted" aria-hidden="true" /></a>
      <div className="truncate text-[12px] text-content-muted">{[indent ? null : target.projectName, showWorkspace && !indent ? target.workspaceName : null,
        live ? 'Live' : 'Client preview', down ? 'Down now' : null].filter(Boolean).join(' · ')}</div>
    </td>
    <td className="w-[200px] pr-4"><CheckStrip target={target} /></td>
    <td className="whitespace-nowrap pr-4 tabular-nums">
      <span className={isBelow(target, targetPercent) ? 'text-status-danger' : 'text-content'}>{uptime(target.uptimePercent30d)}</span>
      <span className="text-[12px] text-content-muted">{live ? ` of ${targetPercent}%` : ' · not counted'}</span>
    </td>
    <td className="text-[12px] text-content-muted">{coverageLabel(target)}</td>
  </tr>;
}

export function SitesTable({ targets, targetPercent, showWorkspace }: Readonly<{ targets: OperationsTarget[]; targetPercent: number; showWorkspace: boolean }>) {
  if (!targets.length) return <p className="py-6 text-[14px] text-content-muted">No sites are hosted for active projects yet.</p>;
  return <div className="overflow-x-auto">
    <table className={`${table} min-w-[720px]`}>
      {siteHead}
      <tbody>{targets.map(target => <SiteRow key={target.id} target={target} targetPercent={targetPercent} showWorkspace={showWorkspace} />)}</tbody>
    </table>
  </div>;
}

/** A project's sites and whether any needs a look: down now, or a live site below its uptime target. */
export function siteGroups(targets: OperationsTarget[], incidents: OperationsIncident[], targetPercent: number) {
  const downUrls = new Set(incidents.filter(incident => !incident.resolvedAt).map(incident => `${incident.environment}|${incident.url}`));
  const byProject = new Map<string, OperationsTarget[]>();
  for (const target of targets) byProject.set(target.projectId, [...(byProject.get(target.projectId) ?? []), target]);
  return [...byProject.entries()].map(([projectId, sites]) => {
    const down = sites.filter(site => downUrls.has(`${site.environment}|${site.url}`)).map(site => site.id);
    const below = sites.filter(site => isBelow(site, targetPercent)).length;
    return { projectId, projectName: sites[0].projectName, workspaceName: sites[0].workspaceName ?? null, sites, down, below, problem: down.length > 0 || below > 0 };
  }).sort((a, b) => Number(b.problem) - Number(a.problem) || a.projectName.localeCompare(b.projectName));
}

/** Sites grouped by project: a project with a problem is open, the rest fold into one line each until opened. */
function ProjectSites({ targets, incidents, targetPercent, showWorkspace, problemTone = 'danger' }: Readonly<{
  targets: OperationsTarget[]; incidents: OperationsIncident[]; targetPercent: number; showWorkspace: boolean;
  /** How a project with a problem reads: red for live sites, amber for client previews. */
  problemTone?: Tone;
}>) {
  const groups = siteGroups(targets, incidents, targetPercent);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  if (!groups.length) return <p className="py-6 text-[14px] text-content-muted">No sites are hosted for active projects yet.</p>;
  const toggle = (projectId: string) => setToggled(current => {
    const next = new Set(current);
    if (next.has(projectId)) next.delete(projectId); else next.add(projectId);
    return next;
  });
  return <div className="overflow-x-auto">
    <table className={`${table} min-w-[720px]`}>
      {siteHead}
      <tbody>{groups.map(group => {
        // A project with a problem starts open; clicking flips whichever way it started.
        const open = group.problem !== toggled.has(group.projectId);
        let status = 'All up';
        if (group.down.length) status = `${group.down.length} down now`;
        else if (group.below) status = `${group.below} below the uptime target`;
        return <Fragment key={group.projectId}>
          <tr className={`${row} h-14 cursor-pointer hover:bg-surface-high/40`} onClick={() => toggle(group.projectId)}>
            <td colSpan={4} className="pr-4">
              <button type="button" aria-expanded={open} onClick={event => { event.stopPropagation(); toggle(group.projectId); }}
                className="flex w-full items-center gap-2 rounded-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-content-muted transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
                <span className="truncate font-medium text-content">{group.projectName}</span>
                <span className="truncate text-[12px] text-content-muted">{[showWorkspace ? group.workspaceName : null, `${group.sites.length} ${group.sites.length === 1 ? 'site' : 'sites'}`].filter(Boolean).join(' · ')}</span>
                <StatusText tone={group.problem ? problemTone : 'success'} className="ml-auto">{status}</StatusText>
              </button>
            </td>
          </tr>
          {open && group.sites.map(site => <SiteRow key={site.id} target={site} targetPercent={targetPercent} showWorkspace={showWorkspace}
            down={group.down.includes(site.id)} indent />)}
        </Fragment>;
      })}</tbody>
    </table>
  </div>;
}

/** Outages, newest first. One still open reads "Down now" in red, or amber for client previews (`downTone`). */
export function OutageList({ incidents, showWorkspace, downTone = 'danger' }: Readonly<{ incidents: OperationsIncident[]; showWorkspace: boolean; downTone?: Tone }>) {
  if (!incidents.length) return <p className="py-6 text-[14px] text-content-muted">No outages in the last 90 days.</p>;
  return <ul>{incidents.map(incident => <li key={incident.id} className={`${row} flex flex-wrap items-center gap-x-6 gap-y-1 py-2.5`}>
    <StatusText tone={incident.resolvedAt ? 'muted' : downTone} className="w-24">{incident.resolvedAt ? 'Fixed' : 'Down now'}</StatusText>
    <div className="min-w-0 flex-1">
      <div className="truncate text-content">{incident.url.replace(/^https?:\/\//, '')}</div>
      <div className="truncate text-[12px] text-content-muted">{[incident.projectName, showWorkspace ? incident.workspaceName : null, incident.lastError].filter(Boolean).join(' · ')}</div>
    </div>
    <div className="text-right text-[12px] tabular-nums text-content-muted">
      <div>{dateTime(incident.startedAt)}</div>
      <div>{incident.resolvedAt ? `Down ${compactDuration(minutesBetween(incident.startedAt, incident.resolvedAt))}` : `Down for ${compactDuration(minutesBetween(incident.startedAt, null))}`}</div>
    </div>
  </li>)}</ul>;
}

export function ReleaseTable({ deployments, showWorkspace }: Readonly<{ deployments: OperationsDeployment[]; showWorkspace: boolean }>) {
  if (!deployments.length) return <p className="py-6 text-[14px] text-content-muted">No releases yet. They are imported from the projects' Render and Vercel hosting.</p>;
  return <div className="overflow-x-auto">
    <table className={`${table} min-w-[720px]`}>
      <thead><tr className={headRow}><th className={th}>Project</th><th className={th}>Site</th><th className={th}>Result</th><th className={th}>Started</th><th className={th}>Commit</th></tr></thead>
      <tbody>{deployments.map(deployment => {
        const state = deploymentState(deployment.status);
        return <tr key={deployment.id} className={`${row} h-14`}>
          <td className="max-w-[260px] pr-4"><div className="truncate font-medium text-content">{deployment.projectName}</div>
            <div className="truncate text-[12px] text-content-muted">{[showWorkspace ? deployment.workspaceName : null, `${deployment.repository} · ${deployment.provider === 'render' ? 'Render' : 'Vercel'}`].filter(Boolean).join(' · ')}</div></td>
          <td className="pr-4 text-content-secondary">{deployment.environment === 'production' ? 'Live' : 'Client preview'}</td>
          <td className="pr-4"><StatusText tone={state.tone}>{state.label}</StatusText></td>
          <td className="whitespace-nowrap pr-4 text-content-secondary">{dateTime(deployment.startedAt)}</td>
          <td className="max-w-[260px] truncate text-[12px] text-content-muted">{deployment.commitSha
            ? <><code className="font-mono text-content-secondary">{deployment.commitSha.slice(0, 7)}</code>{deployment.commitMessage ? ` ${deployment.commitMessage}` : ''}</>
            : 'No commit details'}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export type SitesTab = 'live' | 'previews' | 'releases' | 'domains';

/** Past outages behind a toggle, so they do not crowd out the sites; open from the start while one is still going on. */
function OutageHistory({ id, title, description, incidents, showWorkspace, downTone = 'danger' }: Readonly<{
  id: string; title: string; description: string; incidents: OperationsIncident[]; showWorkspace: boolean; downTone?: Tone;
}>) {
  const [open, setOpen] = useState(() => incidents.some(incident => !incident.resolvedAt));
  return <section aria-labelledby={id} className="space-y-2 border-t border-divider pt-4">
    <button id={id} type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}
      className="inline-flex items-center gap-1.5 rounded-sm text-[16px] font-semibold text-content hover:text-link focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
      <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
      {title} <span className="text-[14px] font-normal tabular-nums text-content-muted">{incidents.length}</span>
    </button>
    {open && <>
      <p className="text-[12px] text-content-muted">{description}</p>
      <OutageList incidents={incidents} showWorkspace={showWorkspace} downTone={downTone} />
    </>}
  </section>;
}

const isLive = (item: { environment: string }) => item.environment === 'production';
const downFor = (incident: OperationsIncident) => compactDuration(minutesBetween(incident.startedAt, null));

export function LiveSitesView({ snapshot, showWorkspace, tab, onTab }: Readonly<{
  snapshot: OperationsSnapshot; showWorkspace: boolean;
  /** The tab shown, held by the Operations Center so Today can open Live sites on a tab. */
  tab: SitesTab; onTab: (tab: SitesTab) => void;
}>) {
  const [withPreviews, setWithPreviews] = useState(false);
  const incidents = [...snapshot.incidents].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const down = incidents.filter(incident => !incident.resolvedAt && isLive(incident));
  const previewsDown = incidents.filter(incident => !incident.resolvedAt && !isLive(incident));
  const liveTargets = snapshot.targets.filter(isLive);
  const previewTargets = snapshot.targets.filter(target => !isLive(target));
  const releases = withPreviews ? snapshot.deployments : snapshot.deployments.filter(isLive);
  return <div className="space-y-6">
    {down.length > 0 && <section role="alert" aria-labelledby="down-heading" className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3">
      <h2 id="down-heading" className="text-[14px] font-semibold text-status-danger">{down.length === 1 ? '1 live site is down now' : `${down.length} live sites are down now`}</h2>
      <ul className="mt-1 space-y-0.5 text-[14px] text-content">{down.map(incident => <li key={incident.id}>
        {incident.url.replace(/^https?:\/\//, '')}<span className="text-content-secondary"> · {incident.projectName} · down for {downFor(incident)}</span></li>)}</ul>
    </section>}

    {previewsDown.length > 0 && <section role="status" aria-labelledby="previews-down-heading" className="rounded-md border border-status-warning-border bg-status-warning-subtle px-4 py-2.5">
      <h2 id="previews-down-heading" className="text-[14px] font-semibold text-status-warning">
        {previewsDown.length === 1 ? 'A client preview is down' : `${previewsDown.length} client previews are down`}
        <span className="font-normal text-content-secondary"> · clients cannot review work or approve a release there until it is back</span></h2>
      <ul className="mt-1 space-y-0.5 text-[14px] text-content">{previewsDown.map(incident => <li key={incident.id}>
        {incident.url.replace(/^https?:\/\//, '')}<span className="text-content-secondary"> · {incident.projectName} · down for {downFor(incident)}</span></li>)}</ul>
    </section>}

    <Segmented label="Live sites view" value={tab} onChange={onTab} options={[
      { id: 'live', label: 'Live sites', count: liveTargets.length, tone: down.length ? 'danger' : undefined },
      { id: 'previews', label: 'Client previews (UAT)', count: previewTargets.length, tone: previewsDown.length ? 'warning' : undefined },
      { id: 'releases', label: 'Releases', count: releases.length },
      { id: 'domains', label: 'Custom domains' },
    ]} />

    {tab === 'live' && <>
      {!down.length && liveTargets.length > 0 && <p className="flex items-center gap-2.5 text-[20px] font-semibold text-content">
        <Dot tone="success" />All {liveTargets.length} live {liveTargets.length === 1 ? 'site is' : 'sites are'} up</p>}
      <section aria-labelledby="sites-heading" className="space-y-2">
        <SectionTitle id="sites-heading" title="Live sites by project" description="Production sites from the main branch, checked every minute; they count toward uptime. Open a project to see its sites." />
        <ProjectSites targets={liveTargets} incidents={incidents.filter(isLive)} targetPercent={snapshot.summary.productionTargetPercent} showWorkspace={showWorkspace} />
      </section>

      <OutageHistory id="outages-heading" title="Outage history" incidents={incidents.filter(isLive)} showWorkspace={showWorkspace}
        description="Live sites, last 90 days. An outage opens after 2 failed checks in a row and closes after 2 passed checks." />
    </>}

    {tab === 'previews' && <>
      {!previewsDown.length && previewTargets.length > 0 && <p className="flex items-center gap-2.5 text-[20px] font-semibold text-content">
        <Dot tone="success" />All {previewTargets.length} client {previewTargets.length === 1 ? 'preview is' : 'previews are'} up</p>}
      <section aria-labelledby="previews-heading" className="space-y-2">
        <SectionTitle id="previews-heading" title="Client previews by project"
          description="The UAT sites clients open to review work and approve a release. Checked every 5 minutes; they do not count toward uptime." />
        <ProjectSites targets={previewTargets} incidents={incidents.filter(incident => !isLive(incident))} targetPercent={snapshot.summary.productionTargetPercent}
          showWorkspace={showWorkspace} problemTone="warning" />
      </section>

      <OutageHistory id="preview-outages-heading" title="Preview outage history" incidents={incidents.filter(incident => !isLive(incident))} showWorkspace={showWorkspace}
        downTone="warning" description="Last 90 days. An outage opens after 2 failed checks in a row (about 10 minutes) and closes after 2 passed checks." />
    </>}

    {tab === 'domains' && <section aria-labelledby="domains-heading" className="space-y-2">
      <SectionTitle id="domains-heading" title="Custom domains"
        description="Connect a domain the client bought, such as one from Z.com, to a live frontend. Alpha shows the DNS records to add and moves the site to the domain once it is live." />
      <CustomDomainSites targets={snapshot.targets} showWorkspace={showWorkspace} />
    </section>}

    {tab === 'releases' && <section aria-labelledby="releases-heading" className="space-y-2">
      <SectionTitle id="releases-heading" title="Releases" description="Imported from Render and Vercel."
        actions={<>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-content-secondary">
            <input type="checkbox" checked={withPreviews} onChange={event => setWithPreviews(event.target.checked)} className="h-3.5 w-3.5 accent-brand-500" />
            Include client previews (UAT)
          </label>
          <span className="text-[12px] text-content-muted">Last imported {dateTime(snapshot.lastDeploymentImportAt)}</span>
        </>} />
      <ReleaseTable deployments={releases} showWorkspace={showWorkspace} />
    </section>}
  </div>;
}
