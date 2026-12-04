import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { OperationsDeployment, OperationsIncident, OperationsSnapshot, OperationsTarget } from '@/shared/types/operations';
import { CustomDomainSites } from './CustomDomainSites';
import { compactDuration, dateOnly, dateTime } from './slaCells';
import { headRow, row, SectionTitle, Segmented, StatusText, table, th, type Tone } from './ui';

/**
 * Live and staging sites, their outages and their releases: the "Live sites &
 * releases" view. Anything down right now is said first, above three tabs:
 * the sites with their outage history, the releases, and custom domain setup.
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
            <div className="truncate text-[11px] text-content-muted">{[target.projectName, showWorkspace ? target.workspaceName : null, live ? 'Live' : 'Staging'].filter(Boolean).join(' · ')}</div>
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

export function OutageList({ incidents, showWorkspace }: Readonly<{ incidents: OperationsIncident[]; showWorkspace: boolean }>) {
  if (!incidents.length) return <p className="py-6 text-xs text-content-muted">No outages in the last 90 days.</p>;
  return <ul>{incidents.map(incident => <li key={incident.id} className={`${row} flex flex-wrap items-center gap-x-6 gap-y-1 py-2.5`}>
    <StatusText tone={incident.resolvedAt ? 'muted' : 'danger'} className="w-24">{incident.resolvedAt ? 'Fixed' : 'Down now'}</StatusText>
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
          <td className="pr-4 text-content-secondary">{deployment.environment === 'production' ? 'Live' : 'Staging'}</td>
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

type Tab = 'sites' | 'releases' | 'domains';

export function LiveSitesView({ snapshot, showWorkspace }: Readonly<{ snapshot: OperationsSnapshot; showWorkspace: boolean }>) {
  const [tab, setTab] = useState<Tab>('sites');
  const incidents = [...snapshot.incidents].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const down = incidents.filter(incident => !incident.resolvedAt);
  return <div className="space-y-6">
    {down.length > 0 && <section role="alert" aria-labelledby="down-heading" className="rounded-md border border-status-danger-border bg-status-danger-subtle px-4 py-3">
      <h2 id="down-heading" className="text-xs font-semibold text-status-danger">{down.length === 1 ? '1 site is down now' : `${down.length} sites are down now`}</h2>
      <ul className="mt-1 space-y-0.5 text-xs text-content">{down.map(incident => <li key={incident.id}>
        {incident.url.replace(/^https?:\/\//, '')}<span className="text-content-secondary"> · {incident.projectName} · down for {compactDuration(minutesBetween(incident.startedAt, null))}</span></li>)}</ul>
    </section>}

    <Segmented label="Live sites view" value={tab} onChange={setTab} options={[
      { id: 'sites', label: 'Sites and outages', count: snapshot.targets.length },
      { id: 'releases', label: 'Releases', count: snapshot.deployments.length },
      { id: 'domains', label: 'Custom domains' },
    ]} />

    {tab === 'sites' && <>
      <section aria-labelledby="sites-heading" className="space-y-2">
        <SectionTitle id="sites-heading" title="Monitored sites" description="Live and staging sites of projects in progress, checked every minute. Only live sites count toward uptime." />
        <SitesTable targets={snapshot.targets} targetPercent={snapshot.summary.productionTargetPercent} showWorkspace={showWorkspace} />
      </section>

      <section aria-labelledby="outages-heading" className="space-y-2">
        <SectionTitle id="outages-heading" title="Outage history" description="Last 90 days. An outage opens after 2 failed checks in a row and closes after 2 passed checks." />
        <OutageList incidents={incidents} showWorkspace={showWorkspace} />
      </section>
    </>}

    {tab === 'domains' && <section aria-labelledby="domains-heading" className="space-y-2">
      <SectionTitle id="domains-heading" title="Custom domains"
        description="Connect a domain the client bought, such as one from Z.com, to a live frontend. Alpha shows the DNS records to add and moves the site to the domain once it is live." />
      <CustomDomainSites targets={snapshot.targets} showWorkspace={showWorkspace} />
    </section>}

    {tab === 'releases' && <section aria-labelledby="releases-heading" className="space-y-2">
      <SectionTitle id="releases-heading" title="Releases" description="Imported from Render and Vercel."
        actions={<span className="text-[11px] text-content-muted">Last imported {dateTime(snapshot.lastDeploymentImportAt)}</span>} />
      <ReleaseTable deployments={snapshot.deployments} showWorkspace={showWorkspace} />
    </section>}
  </div>;
}
