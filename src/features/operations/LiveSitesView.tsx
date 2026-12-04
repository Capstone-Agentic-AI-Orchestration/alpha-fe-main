import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { OperationsDeployment, OperationsIncident, OperationsSnapshot, OperationsTarget } from '@/shared/types/operations';
import { CustomDomainSites } from './CustomDomainSites';
import { compactDuration, dateOnly, dateTime } from './slaCells';
import { headRow, row, SectionTitle, Segmented, StatusText, table, th, type Tone } from './ui';

/**
 * Live and staging sites, their outages and their releases: the "Live sites &
 * releases" view. Live (production, main) sites come first: a live site down now
 * is a red alert above the tabs, and the first tab is the live sites with their
 * outages. The UAT sites are client previews, where clients review work and
 * approve a release: checked every 5 minutes, not counted toward uptime, a
 * preview down now is an amber notice, and they have their own tab. Releases
 * show live ones unless the reader includes the previews.
 */

function deploymentState(status: string): { label: string; tone: Tone } {
  const value = status.toLowerCase();
  if (['live', 'ready', 'success', 'succeeded', 'deployed', 'completed'].includes(value)) return { label: 'Ready', tone: 'success' };
  // Vercel deactivates a deployment when a newer one replaces it: not a failure.
  if (value === 'deactivated') return { label: 'Replaced', tone: 'muted' };
  if (['failed', 'failure', 'canceled', 'cancelled', 'build_failed'].includes(value)) return { label: 'Failed', tone: 'danger' };
  return { label: status.replace(/_/g, ' '), tone: 'warning' };
}

function coverageLabel(target: OperationsTarget): string {
  if (!target.coverageStart) return 'Waiting for the first check';
  const days = Math.max(1, Math.floor((Date.now() - Date.parse(target.coverageStart)) / 86_400_000));
  return days >= 30 ? `${target.samples30d.toLocaleString()} checks in 30 days` : `Checked since ${dateOnly(target.coverageStart)} (${days}d)`;
}

const minutesBetween = (from: string, to: string | null) => Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 60_000));
const uptime = (value: number | null) => value === null ? '—' : `${value.toFixed(2)}%`;

/** The last checks as a strip: passes neutral, failures red and full height. */
function CheckStrip({ target }: Readonly<{ target: OperationsTarget }>) {
  const recent = (target.recentSamples ?? []).slice(-36);
  if (!recent.length) return <span className="text-[11px] text-content-muted">History starts with the first check</span>;
  const failed = recent.filter(sample => !sample.ok).length;
  return <div className="flex h-5 w-full max-w-[180px] items-end gap-[2px]" role="img"
    aria-label={`${recent.length} recent checks, ${failed ? `${failed} failed` : 'all passed'}`}>
    {recent.map((sample, index) => <span key={`${sample.checkedAt}-${index}`} title={`${dateTime(sample.checkedAt)} · ${sample.ok ? 'Up' : 'Failed'} · ${sample.latencyMs} ms`}
      className={`min-w-[2px] flex-1 rounded-[1px] ${sample.ok ? 'bg-content-muted/45' : 'bg-status-danger'}`}
      style={{ height: `${sample.ok ? Math.max(35, Math.min(100, sample.latencyMs / 3)) : 100}%` }} />)}
  </div>;
}

export function SitesTable({ targets, targetPercent, showWorkspace }: Readonly<{ targets: OperationsTarget[]; targetPercent: number; showWorkspace: boolean }>) {
  if (!targets.length) return <p className="py-6 text-xs text-content-muted">No sites are hosted for active projects yet.</p>;
  return <div className="overflow-x-auto">
    <table className={`${table} min-w-[720px]`}>
      <thead><tr className={headRow}><th className={th}>Site</th><th className={th}>Last checks</th><th className={th}>Up, last 30 days</th><th className={th}>Checks</th></tr></thead>
      <tbody>{targets.map(target => {
        const live = target.environment === 'production';
        const below = live && target.uptimePercent30d !== null && target.uptimePercent30d < targetPercent;
        return <tr key={target.id} className={`${row} h-14`}>
          <td className="max-w-[320px] pr-4">
            <a href={target.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate font-medium text-content hover:text-link">
              <span className="truncate">{target.url.replace(/^https?:\/\//, '')}</span><ExternalLink className="h-3 w-3 shrink-0 text-content-muted" aria-hidden="true" /></a>
          <div className="truncate text-[11px] text-content-muted">{[target.projectName, showWorkspace ? target.workspaceName : null, live ? 'Live' : 'Client preview'].filter(Boolean).join(' · ')}</div>
          </td>
          <td className="w-[200px] pr-4"><CheckStrip target={target} /></td>
          <td className="pr-4 tabular-nums">
            <span className={below ? 'text-status-danger' : 'text-content'}>{uptime(target.uptimePercent30d)}</span>
            <span className="text-[11px] text-content-muted">{live ? ` of ${targetPercent}%` : ' · not counted'}</span>
          </td>
          <td className="text-[11px] text-content-muted">{coverageLabel(target)}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

/** Outages, newest first. One still open reads "Down now" in red, or amber for client previews (`downTone`). */
export function OutageList({ incidents, showWorkspace, downTone = 'danger' }: Readonly<{ incidents: OperationsIncident[]; showWorkspace: boolean; downTone?: Tone }>) {
  if (!incidents.length) return <p className="py-6 text-xs text-content-muted">No outages in the last 90 days.</p>;
  return <ul>{incidents.map(incident => <li key={incident.id} className={`${row} flex flex-wrap items-center gap-x-6 gap-y-1 py-2.5`}>
    <StatusText tone={incident.resolvedAt ? 'muted' : downTone} className="w-24">{incident.resolvedAt ? 'Fixed' : 'Down now'}</StatusText>
    <div className="min-w-0 flex-1">
      <div className="truncate text-content">{incident.url.replace(/^https?:\/\//, '')}</div>
      <div className="truncate text-[11px] text-content-muted">{[incident.projectName, showWorkspace ? incident.workspaceName : null, incident.lastError].filter(Boolean).join(' · ')}</div>
    </div>
    <div className="text-right text-[11px] tabular-nums text-content-muted">
      <div>{dateTime(incident.startedAt)}</div>
      <div>{incident.resolvedAt ? `Down ${compactDuration(minutesBetween(incident.startedAt, incident.resolvedAt))}` : `Down for ${compactDuration(minutesBetween(incident.startedAt, null))}`}</div>
    </div>
  </li>)}</ul>;
}

export function ReleaseTable({ deployments, showWorkspace }: Readonly<{ deployments: OperationsDeployment[]; showWorkspace: boolean }>) {
  if (!deployments.length) return <p className="py-6 text-xs text-content-muted">No releases yet. They are imported from the projects' Render and Vercel hosting.</p>;
  return <div className="overflow-x-auto">
    <table className={`${table} min-w-[720px]`}>
      <thead><tr className={headRow}><th className={th}>Project</th><th className={th}>Site</th><th className={th}>Result</th><th className={th}>Started</th><th className={th}>Commit</th></tr></thead>
      <tbody>{deployments.map(deployment => {
        const state = deploymentState(deployment.status);
        return <tr key={deployment.id} className={`${row} h-12`}>
          <td className="max-w-[260px] pr-4"><div className="truncate font-medium text-content">{deployment.projectName}</div>
            <div className="truncate text-[11px] text-content-muted">{[showWorkspace ? deployment.workspaceName : null, `${deployment.repository} · ${deployment.provider === 'render' ? 'Render' : 'Vercel'}`].filter(Boolean).join(' · ')}</div></td>
          <td className="pr-4 text-content-secondary">{deployment.environment === 'production' ? 'Live' : 'Client preview'}</td>
          <td className="pr-4"><StatusText tone={state.tone}>{state.label}</StatusText></td>
          <td className="whitespace-nowrap pr-4 text-content-secondary">{dateTime(deployment.startedAt)}</td>
          <td className="max-w-[260px] truncate text-[11px] text-content-muted">{deployment.commitSha
            ? <><code className="font-mono text-content-secondary">{deployment.commitSha.slice(0, 7)}</code>{deployment.commitMessage ? ` ${deployment.commitMessage}` : ''}</>
            : 'No commit details'}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

type Tab = 'live' | 'previews' | 'releases' | 'domains';

const isLive = (item: { environment: string }) => item.environment === 'production';
const downFor = (incident: OperationsIncident) => compactDuration(minutesBetween(incident.startedAt, null));

export function LiveSitesView({ snapshot, showWorkspace }: Readonly<{ snapshot: OperationsSnapshot; showWorkspace: boolean }>) {
  const [tab, setTab] = useState<Tab>('live');
  const [withPreviews, setWithPreviews] = useState(false);
  const incidents = [...snapshot.incidents].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const down = incidents.filter(incident => !incident.resolvedAt && isLive(incident));
  const previewsDown = incidents.filter(incident => !incident.resolvedAt && !isLive(incident));
  const liveTargets = snapshot.targets.filter(isLive);
  const previewTargets = snapshot.targets.filter(target => !isLive(target));
  const releases = withPreviews ? snapshot.deployments : snapshot.deployments.filter(isLive);
  return <div className="space-y-6">
    {down.length > 0 && <section role="alert" aria-labelledby="down-heading" className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3">
      <h2 id="down-heading" className="text-xs font-semibold text-status-danger">{down.length === 1 ? '1 live site is down now' : `${down.length} live sites are down now`}</h2>
      <ul className="mt-1 space-y-0.5 text-xs text-content">{down.map(incident => <li key={incident.id}>
        {incident.url.replace(/^https?:\/\//, '')}<span className="text-content-secondary"> · {incident.projectName} · down for {downFor(incident)}</span></li>)}</ul>
    </section>}

    {previewsDown.length > 0 && <section role="status" aria-labelledby="previews-down-heading" className="rounded-md border border-status-warning-border bg-status-warning-subtle px-4 py-2.5">
      <h2 id="previews-down-heading" className="text-xs font-semibold text-status-warning">
        {previewsDown.length === 1 ? 'A client preview is down' : `${previewsDown.length} client previews are down`}
        <span className="font-normal text-content-secondary"> · clients cannot review work or approve a release there until it is back</span></h2>
      <ul className="mt-1 space-y-0.5 text-xs text-content">{previewsDown.map(incident => <li key={incident.id}>
        {incident.url.replace(/^https?:\/\//, '')}<span className="text-content-secondary"> · {incident.projectName} · down for {downFor(incident)}</span></li>)}</ul>
    </section>}

    <Segmented label="Live sites view" value={tab} onChange={setTab} options={[
      { id: 'live', label: 'Live sites', count: liveTargets.length, tone: down.length ? 'danger' : undefined },
      { id: 'previews', label: 'Client previews (UAT)', count: previewTargets.length, tone: previewsDown.length ? 'warning' : undefined },
      { id: 'releases', label: 'Releases', count: releases.length },
      { id: 'domains', label: 'Custom domains' },
    ]} />

    {tab === 'live' && <>
      <section aria-labelledby="sites-heading" className="space-y-2">
        <SectionTitle id="sites-heading" title="Live sites" description="The production sites of projects in progress, from the main branch. Checked every minute; they count toward uptime." />
        <SitesTable targets={liveTargets} targetPercent={snapshot.summary.productionTargetPercent} showWorkspace={showWorkspace} />
      </section>

      <section aria-labelledby="outages-heading" className="space-y-2">
        <SectionTitle id="outages-heading" title="Outage history" description="Live sites, last 90 days. An outage opens after 2 failed checks in a row and closes after 2 passed checks." />
        <OutageList incidents={incidents.filter(isLive)} showWorkspace={showWorkspace} />
      </section>
    </>}

    {tab === 'previews' && <>
      <section aria-labelledby="previews-heading" className="space-y-2">
        <SectionTitle id="previews-heading" title="Client previews"
          description="The UAT sites clients open to review work and approve a release. Checked every 5 minutes; they do not count toward uptime." />
        <SitesTable targets={previewTargets} targetPercent={snapshot.summary.productionTargetPercent} showWorkspace={showWorkspace} />
      </section>

      <section aria-labelledby="preview-outages-heading" className="space-y-2">
        <SectionTitle id="preview-outages-heading" title="Preview outages" description="Last 90 days. An outage opens after 2 failed checks in a row (about 10 minutes) and closes after 2 passed checks." />
        <OutageList incidents={incidents.filter(incident => !isLive(incident))} showWorkspace={showWorkspace} downTone="warning" />
      </section>
    </>}

    {tab === 'domains' && <section aria-labelledby="domains-heading" className="space-y-2">
      <SectionTitle id="domains-heading" title="Custom domains"
        description="Connect a domain the client bought, such as one from Z.com, to a live frontend. Alpha shows the DNS records to add and moves the site to the domain once it is live." />
      <CustomDomainSites targets={snapshot.targets} showWorkspace={showWorkspace} />
    </section>}

    {tab === 'releases' && <section aria-labelledby="releases-heading" className="space-y-2">
      <SectionTitle id="releases-heading" title="Releases" description="Imported from Render and Vercel."
        actions={<>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-content-secondary">
            <input type="checkbox" checked={withPreviews} onChange={event => setWithPreviews(event.target.checked)} className="h-3.5 w-3.5 accent-brand-500" />
            Include client previews (UAT)
          </label>
          <span className="text-[11px] text-content-muted">Last imported {dateTime(snapshot.lastDeploymentImportAt)}</span>
        </>} />
      <ReleaseTable deployments={releases} showWorkspace={showWorkspace} />
    </section>}
  </div>;
}
