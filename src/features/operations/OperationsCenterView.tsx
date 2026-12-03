import { LoadingRows, Skeleton } from '@/shared/components/ui/skeleton';
import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, CalendarClock, CheckCircle2, Clock3, DollarSign,
  ExternalLink, Globe2, RefreshCw, Rocket, Save, Server, ShieldCheck,
  Trash2, XCircle
} from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { DatePicker } from '@/shared/components/ui/date-picker';
import { apiService } from '@/shared/services/apiService';
import { Modal } from '@/shared/components/Modal';
import { ImprovementPanel } from './ImprovementPanel';
import { KpiDetail, ServiceLevelOverview } from './ServiceLevelOverview';
import { ProjectLevels } from './ProjectLevels';
import { RequestMonitor } from './RequestMonitor';
import { dateTime, priorityLabel, SlaMetricCell, slaSourceLabel, StatePill } from './slaCells';
import { useOperationsData } from './useOperationsData';
import type {
  KpiId, OperationsDeployment, OperationsExpense, OperationsIncident, OperationsSnapshot, OperationsTarget,
  OperationsTicket, OperationsTicketPolicy, ServiceLevelReport, TicketPriority
} from '@/shared/types/operations';

type Panel = 'overview' | 'requests' | 'projects' | 'sites' | 'improvement' | 'costs' | 'targets';
const panels: Array<{ id: Panel; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'requests', label: 'Requests' },
  { id: 'projects', label: 'Projects' },
  { id: 'sites', label: 'Live sites & releases' },
  { id: 'improvement', label: 'Improvement' },
  { id: 'costs', label: 'Costs' },
  { id: 'targets', label: 'Targets' },
];
/** Views sized to the window on a desktop or projector (the `fit` screen); the rest scroll. */
const FITS = new Set<Panel>(['overview', 'requests', 'projects']);
/** Metrics with records behind them, listed in their detail view. */
const WITH_RECORDS = new Set<KpiId>(['availability', 'sla_breaches', 'at_risk_tickets', 'milestone_on_time', 'mtrs_minutes', 'change_success',
  'response_compliance', 'resolution_compliance']);
const priorities: TicketPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
const surface = 'rounded-xl border border-divider bg-surface';
const control = 'rounded-lg border border-divider bg-canvas px-3 py-2 text-xs text-content outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/20';

function currency(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unknown';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value);
}

function dateOnly(value: string | null | undefined): string {
  if (!value) return 'Not set';
  const time = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(time.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(time);
}

function deploymentState(status: string): { label: string; tone: string; icon: React.ReactNode } {
  const value = status.toLowerCase();
  if (['live', 'ready', 'success', 'succeeded', 'deployed', 'completed'].includes(value)) return { label: 'Ready', tone: 'text-status-success', icon: <CheckCircle2 className="h-3.5 w-3.5" /> };
  // Vercel deactivates a deployment when a newer one replaces it: not a failure.
  if (value === 'deactivated') return { label: 'Replaced', tone: 'text-content-muted', icon: <CheckCircle2 className="h-3.5 w-3.5" /> };
  if (['failed', 'failure', 'canceled', 'cancelled', 'build_failed'].includes(value)) return { label: 'Failed', tone: 'text-status-danger', icon: <XCircle className="h-3.5 w-3.5" /> };
  return { label: status.replace(/_/g, ' '), tone: 'text-status-warning', icon: <Clock3 className="h-3.5 w-3.5" /> };
}

function coverageLabel(target: OperationsTarget): string {
  if (!target.coverageStart) return 'Waiting for the first check';
  const days = Math.max(1, Math.floor((Date.now() - Date.parse(target.coverageStart)) / 86_400_000));
  return days >= 30 ? '30-day window' : `History starts ${dateOnly(target.coverageStart)} · ${days}d observed`;
}

function uptimeTone(value: number | null, target: number | null): string {
  if (value === null) return 'text-content-muted';
  if (target !== null && value < target) return 'text-status-danger';
  return 'text-status-success';
}


const TargetRow: React.FC<{ target: OperationsTarget; targetPercent: number }> = ({ target, targetPercent }) => {
  const recent = (target.recentSamples ?? []).slice(-36);
  return (
    <div className="grid gap-3 border-b border-divider px-4 py-3.5 last:border-0 lg:grid-cols-[minmax(220px,1.35fr)_minmax(170px,1fr)_140px_105px] lg:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {target.kind === 'domain' ? <Globe2 className="h-3.5 w-3.5 flex-shrink-0 text-content-muted" /> : <Server className="h-3.5 w-3.5 flex-shrink-0 text-content-muted" />}
          <a href={target.url} target="_blank" rel="noreferrer" className="truncate text-xs font-medium text-content hover:text-link">{target.url}<ExternalLink className="ml-1 inline h-3 w-3 text-content-muted" /></a>
        </div>
        <div className="mt-1 truncate pl-5 text-[10px] text-content-muted">{target.projectName} · {target.repository} · {target.environment}</div>
      </div>
      <div>
        <div className="flex h-7 items-end gap-[2px]" aria-label={`${recent.length} recent health check results`}>
          {recent.length === 0 ? <span className="text-[10px] text-content-muted">History starts with the first check</span> : recent.map((sample, index) => (
            <span key={`${sample.checkedAt}-${index}`} title={`${dateTime(sample.checkedAt)} · ${sample.ok ? 'Available' : 'Failed'} · ${sample.latencyMs} ms`}
              className={`min-w-[2px] flex-1 rounded-sm ${sample.ok ? 'bg-status-success' : 'bg-status-danger'}`} style={{ height: `${sample.ok ? Math.max(26, Math.min(100, sample.latencyMs / 3)) : 100}%` }} />
          ))}
        </div>
        <div className="mt-1.5 text-[10px] text-content-muted">{coverageLabel(target)} · {target.samples30d.toLocaleString()} checks</div>
      </div>
      <div className={`text-lg font-semibold tabular-nums ${uptimeTone(target.uptimePercent30d, target.targetPercent)}`}>
        {target.uptimePercent30d === null ? 'Unknown' : `${target.uptimePercent30d.toFixed(3)}%`}
        <span className="ml-1 text-[10px] font-normal text-content-muted">30d</span>
      </div>
      <div className="text-xs text-content-secondary">{target.environment === 'production' ? `${targetPercent}% target` : 'No target (not live)'}</div>
    </div>
  );
};

const DeploymentTable: React.FC<{ deployments: OperationsDeployment[] }> = ({ deployments }) => (
  <div className={`${surface} overflow-hidden`}>
    <div className="hidden grid-cols-[minmax(190px,1.35fr)_120px_115px_110px_minmax(150px,1fr)] gap-4 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted md:grid">
      <span>Project / source</span><span>Environment</span><span>Result</span><span>Started</span><span>Commit</span>
    </div>
    {!deployments.length ? <div className="px-5 py-12 text-center"><Rocket className="mx-auto h-5 w-5 text-content-muted" /><p className="mt-3 text-sm font-medium text-content">No releases yet</p><p className="mt-1 text-xs text-content-muted">Releases are imported from the projects' Render and Vercel hosting.</p></div> : deployments.map(deployment => {
      const status = deploymentState(deployment.status);
      return <div key={deployment.id} className="grid gap-2 border-b border-divider px-4 py-3.5 last:border-0 md:grid-cols-[minmax(190px,1.35fr)_120px_115px_110px_minmax(150px,1fr)] md:items-center md:gap-4">
        <div className="min-w-0"><div className="truncate text-xs font-medium text-content">{deployment.projectName}</div><div className="mt-1 truncate font-mono text-[10px] text-content-muted">{deployment.repository} · {deployment.provider}</div></div>
        <span className="w-fit rounded-md bg-surface-raised px-2 py-1 text-[10px] capitalize text-content-secondary">{deployment.environment}</span>
        <span className={`flex items-center gap-1.5 text-xs capitalize ${status.tone}`}>{status.icon}{status.label}</span>
        <span className="text-[11px] text-content-secondary">{dateTime(deployment.startedAt)}</span>
        <div className="min-w-0 text-[10px] text-content-muted">{deployment.commitSha ? <><code>{deployment.commitSha.slice(0, 8)}</code>{deployment.commitMessage && <span className="ml-1 truncate">{deployment.commitMessage}</span>}</> : 'Commit details not provided'}</div>
      </div>;
    })}
  </div>
);

function IncidentList({ incidents }: { incidents: OperationsIncident[] }) {
  return <div className={`${surface} overflow-hidden`}>
    {incidents.length ? incidents.map(incident => <div key={incident.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-divider px-4 py-3.5 last:border-0">
      <div className="flex min-w-0 items-start gap-2.5"><span className={`mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${incident.resolvedAt ? 'bg-status-success-subtle text-status-success' : 'bg-status-danger-subtle text-status-danger'}`}>
        {incident.resolvedAt ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}</span>
        <div className="min-w-0"><div className="truncate text-xs font-medium text-content">{incident.projectName} · {incident.kind === 'domain' ? 'domain' : 'service'} outage</div><div className="mt-1 truncate text-[10px] text-content-muted">{incident.url} · {incident.lastError ?? 'Back up after 2 passed checks in a row'}</div></div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-2 text-[10px] text-content-muted"><StatePill state={incident.resolvedAt ? 'met' : 'breached'}>{incident.resolvedAt ? 'Fixed' : 'Down now'}</StatePill><span>{dateTime(incident.resolvedAt ?? incident.startedAt)}</span></div>
    </div>) : <div className="px-5 py-10 text-center"><ShieldCheck className="mx-auto h-5 w-5 text-status-success" /><p className="mt-2 text-xs text-content-secondary">No outages in the last 90 days.</p></div>}
  </div>;
}

/** "Default 480" for a priority still on the default targets; "Not set" for one without any. */
function defaultPlaceholder(policies: OperationsTicketPolicy[], priority: TicketPriority, field: 'responseMinutes' | 'resolutionMinutes'): string {
  const policy = policies.find(item => item.priority === priority && item.isDefault);
  return policy ? `Default ${policy[field]}` : 'Not set';
}

/** The records behind one metric: what a number on the overview was measured from. */
function DrillRecords({ target, snapshot, report }: Readonly<{ target: KpiId | null; snapshot: OperationsSnapshot; report: ServiceLevelReport }>) {
  const ticketList = (tickets: OperationsTicket[], empty: string) => tickets.length
    ? <div className="divide-y divide-divider border-y border-divider">{tickets.map(ticket => <div key={ticket.id}
      className="grid gap-2 py-2.5 text-xs md:grid-cols-[110px_minmax(0,1fr)_80px_minmax(140px,1fr)_minmax(140px,1fr)] md:items-center md:gap-3">
      <span className="flex flex-col"><span className="font-mono text-[11px] text-content-secondary">{ticket.reference}</span>
        <span className="text-[10px] text-content-muted">{slaSourceLabel(ticket)}</span></span>
      <span className="truncate text-content">{ticket.title}</span>
      <span className="text-[11px] text-content-secondary">{priorityLabel(ticket.priority)}</span>
      <SlaMetricCell metric={ticket.response} />
      <SlaMetricCell metric={ticket.resolution} />
    </div>)}</div>
    : <p className="py-6 text-xs text-content-muted">{empty}</p>;
  const since = Date.now() - report.periodDays * 86_400_000;
  const stoppedRecently = (stoppedAt: string | null) => stoppedAt !== null && Date.parse(stoppedAt) >= since;
  switch (target) {
    case 'sla_breaches': {
      const ids = new Set(report.breachedTicketIds);
      return ticketList(snapshot.tickets.filter(ticket => ids.has(ticket.id)), 'No request was late in the last 30 days.');
    }
    case 'at_risk_tickets': {
      const ids = new Set(report.atRiskTicketIds);
      return ticketList(snapshot.tickets.filter(ticket => ids.has(ticket.id)), 'No open request is close to its targets.');
    }
    case 'response_compliance':
      return ticketList(snapshot.tickets.filter(ticket => ['met', 'breached'].includes(ticket.response.state) && stoppedRecently(ticket.response.stoppedAt)),
        'No request with a reply target was answered in the last 30 days.');
    case 'resolution_compliance':
      return ticketList(snapshot.tickets.filter(ticket => ['met', 'breached'].includes(ticket.resolution.state) && stoppedRecently(ticket.resolution.stoppedAt)),
        'No request with a finish target was finished in the last 30 days.');
    case 'availability':
      return <div className="space-y-5">
        {snapshot.targets.filter(item => item.environment === 'production').length
          ? <div className={`${surface} overflow-hidden`}>{snapshot.targets.filter(item => item.environment === 'production').map(item =>
            <TargetRow key={item.id} target={item} targetPercent={snapshot.summary.productionTargetPercent} />)}</div>
          : <p className="text-xs text-content-muted">No live site is checked yet. Checks start when an in-progress project is hosted on Render or Vercel.</p>}
        <div><h3 className="mb-2 text-xs font-semibold text-content">Outages</h3><IncidentList incidents={snapshot.incidents} /></div>
      </div>;
    case 'mtrs_minutes':
      return <IncidentList incidents={snapshot.incidents.filter(incident => incident.environment === 'production')} />;
    case 'change_success':
      return <DeploymentTable deployments={snapshot.deployments.filter(deployment => deployment.environment === 'production')} />;
    case 'milestone_on_time': {
      const done = snapshot.milestones.filter(milestone => milestone.completed && milestone.completedAt);
      return done.length ? <div className="divide-y divide-divider border-y border-divider">{done.map(milestone => <div key={`${milestone.projectId}-${milestone.id}`}
        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
        <span className="min-w-0"><span className="font-medium text-content">{milestone.title}</span><span className="text-content-muted"> · {milestone.projectName}</span></span>
        <span className="text-content-secondary">Due {dateOnly(milestone.targetDate)} · done {dateOnly(milestone.completedAt)}{' '}
          <StatePill state={milestone.targetPerformance} /></span>
      </div>)}</div> : <p className="py-6 text-xs text-content-muted">No milestone has been completed yet.</p>;
    }
    default: return null;
  }
}

/** Live and staging sites, their outages and releases: the Live sites & releases view. */
function SitesView({ snapshot, deployments, incidents: timeline }: Readonly<{ snapshot: OperationsSnapshot; deployments: OperationsDeployment[]; incidents: OperationsIncident[] }>) {
  return <>
    <section><div className="mb-2.5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-semibold text-content">Monitored sites</h2><p className="mt-1 text-[11px] text-content-muted">Live and staging sites of in-progress projects, checked every minute</p></div><div className="text-[10px] text-content-muted">Uptime counts recorded checks; a new site shows how long it has been checked.</div></div>
      <div className={surface}><div className="hidden grid-cols-[minmax(220px,1.35fr)_minmax(170px,1fr)_140px_105px] gap-3 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted lg:grid"><span>Site</span><span>Recent checks</span><span>Uptime</span><span>Target</span></div>
        {snapshot.targets.length ? snapshot.targets.map(target => <TargetRow key={target.id} target={target} targetPercent={snapshot.summary.productionTargetPercent} />) : <div className="px-5 py-10 text-center text-xs text-content-muted">No sites are hosted for active projects yet.</div>}</div>
    </section>
    <section><div className="mb-2.5"><h2 className="text-sm font-semibold text-content">Outage history</h2><p className="mt-1 text-[11px] text-content-muted">Last 90 days · an outage opens after 2 failed checks in a row and closes after 2 passed checks</p></div><IncidentList incidents={timeline} /></section>
    <section><div className="mb-2.5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-semibold text-content">Releases</h2><p className="mt-1 text-[11px] text-content-muted">Releases to live and staging sites, imported from Render and Vercel</p></div><div className="text-[10px] text-content-muted">Last imported {dateTime(snapshot.lastDeploymentImportAt)}</div></div>
      <DeploymentTable deployments={deployments} /></section>
  </>;
}

/** Target and finish dates of each project and milestone. */
function DeliveryDates({ snapshot }: Readonly<{ snapshot: OperationsSnapshot }>) {
  return (
    <section><div className="mb-2.5"><h2 className="text-sm font-semibold text-content">Project and milestone target dates</h2><p className="mt-1 text-[11px] text-content-muted">The finish time is recorded when a project or milestone is marked complete.</p></div>
      <div className={`${surface} overflow-hidden`}>
        <div className="hidden grid-cols-[minmax(220px,1fr)_160px_160px_120px] gap-3 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted md:grid"><span>Delivery</span><span>Target date</span><span>Finished</span><span>Result</span></div>
        {[...snapshot.projects.map(project => ({ id: project.projectId, projectName: project.projectName, title: 'Project delivery', targetDate: project.targetDate, completedAt: project.completedAt, targetPerformance: project.targetPerformance })), ...snapshot.milestones.map(milestone => ({ id: milestone.id, projectName: milestone.projectName, title: milestone.title, targetDate: milestone.targetDate, completedAt: milestone.completedAt ?? null, targetPerformance: milestone.targetPerformance }))].map(item => <div key={item.id} className="grid gap-1.5 border-b border-divider px-4 py-3 last:border-0 md:grid-cols-[minmax(220px,1fr)_160px_160px_120px] md:items-center md:gap-3"><div className="min-w-0"><div className="truncate text-xs font-medium text-content">{item.title}</div><div className="truncate text-[10px] text-content-muted">{item.projectName}</div></div><span className="text-[11px] text-content-secondary">{dateOnly(item.targetDate)}</span><span className="text-[11px] text-content-secondary">{item.completedAt ? dateTime(item.completedAt) : 'Not yet'}</span><StatePill state={item.targetPerformance} /></div>)}
        {!snapshot.projects.length && !snapshot.milestones.length && <div className="px-4 py-7 text-xs text-content-muted">No project delivery dates are available.</div>}
      </div>
    </section>
  );
}

/** Waits for the service level report: its error with a retry, or a loading state, then the view. */
function ReportGate({ report, error, label, onRetry, children }: Readonly<{ report: ServiceLevelReport | null; error: string | null; label: string; onRetry: () => void; children: (report: ServiceLevelReport) => React.ReactNode }>) {
  if (report) return <>{children(report)}</>;
  if (error) return <div role="alert" className="flex items-start gap-3 rounded-lg border border-status-danger-border bg-status-danger-subtle p-3.5 text-xs text-status-danger"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /><div className="min-w-0"><div className="font-semibold">Service levels could not be measured</div><div className="mt-1 break-words">{error}</div></div><button type="button" onClick={onRetry} className="ml-auto flex-shrink-0 rounded px-2 py-1 hover:bg-status-danger/10">Retry</button></div>;
  return <LoadingRows label={label} layout="table" rows={4} />;
}

/** Title, scope, live status, workspace filter, refresh and the view tabs. */
function OperationsHeader({ scopeName, live, workspaces, workspace, onWorkspace, refreshing, onRefresh, panel, onPanel }: Readonly<{
  scopeName: string; live: boolean; workspaces: Array<{ id: string; name: string }>; workspace: string; onWorkspace: (id: string) => void;
  refreshing: boolean; onRefresh: () => void; panel: Panel; onPanel: (panel: Panel) => void;
}>) {
  const many = workspaces.length > 1;
  return (
  <header className="shrink-0 bg-canvas px-5 pt-4 lg:px-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-raised text-content-secondary"><Activity className="h-4 w-4" /></span>
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h1 className="text-base font-semibold tracking-tight text-content">Operations Center</h1><span className="rounded bg-surface-raised px-1.5 py-0.5 text-[9px] text-content-muted">ADMIN</span></div><p className="mt-0.5 truncate text-[11px] text-content-muted">{scopeName} · Service levels, client requests, live sites, releases and costs</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 text-[11px] ${live ? 'text-status-success' : 'text-content-muted'}`} title={live ? 'Changes to requests, tasks, stages and outages appear within seconds.' : 'Refreshes every minute.'}>
          <span className={`h-1.5 w-1.5 rounded-full ${live ? 'bg-status-success' : 'bg-content-muted'}`} aria-hidden="true" />{live ? 'Live' : 'Every minute'}</span>
        {many && <label className="sr-only" htmlFor="ops-workspace">Workspace</label>}
        {many && <select id="ops-workspace" className={`${control} py-1.5`} value={workspace} onChange={event => onWorkspace(event.target.value)}>
          <option value="all">All workspaces</option>
          {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>}
        <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex items-center gap-2 rounded-lg border border-divider bg-surface px-3 py-2 text-xs font-medium text-content-secondary transition-colors hover:bg-surface-raised hover:text-content disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />Refresh
        </button>
      </div>
    </div>
    <nav aria-label="Operations views" className="mt-3 flex gap-1 overflow-x-auto border-b border-divider">
      {panels.map(item => <button key={item.id} type="button" aria-current={panel === item.id ? 'page' : undefined} onClick={() => onPanel(item.id)} className={`flex-shrink-0 border-b-2 px-3 py-2 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${panel === item.id ? 'border-action font-medium text-content' : 'border-transparent text-content-muted hover:text-content'}`}>{item.label}</button>)}
    </nav>
  </header>
  );
}

export const OperationsCenterView: React.FC = () => {
  const { role, can, showToast } = useApp();
  const [panel, setPanel] = useState<Panel>('overview');
  // 'all' or one workspace id: the Operations Center covers every workspace its reader oversees.
  const [workspace, setWorkspace] = useState('all');
  const [saving, setSaving] = useState(false);
  const [targetDraft, setTargetDraft] = useState('99.9');
  const [policyDrafts, setPolicyDrafts] = useState<Record<string, { response: string; resolution: string }>>({});
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});
  const [expenseProjectId, setExpenseProjectId] = useState('');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseVendor, setExpenseVendor] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('Infrastructure');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseRecurrence, setExpenseRecurrence] = useState<OperationsExpense['recurrence']>('one_off');
  const [expenseEffectiveAt, setExpenseEffectiveAt] = useState(new Date().toISOString().slice(0, 10));
  const [expenseEndsAt, setExpenseEndsAt] = useState('');
  const [drill, setDrill] = useState<KpiId | null>(null);

  const canView = role === 'admin' && can('view_operations');
  const canManage = can('manage_operations');
  const { snapshot, report, loading, refreshing, error, reportError, live, reload: load } = useOperationsData(workspace, canView);
  const showWorkspace = workspace === 'all' && (snapshot?.workspaces?.length ?? 0) > 1;
  const scopeName = workspace === 'all' ? 'All workspaces' : snapshot?.workspaces?.find(item => item.id === workspace)?.name ?? 'Workspace';

  // The forms start from what was saved: the availability target, each project's budget, and the organisation's own ticket targets.
  useEffect(() => {
    if (!snapshot) return;
    setTargetDraft(String(snapshot.summary.productionTargetPercent));
    setBudgetDrafts(current => Object.fromEntries(snapshot.projects.map(project =>
      [project.projectId, current[project.projectId] ?? (project.budgetUsd == null ? '' : String(project.budgetUsd))])));
    setPolicyDrafts(current => ({ ...Object.fromEntries(snapshot.ticketPolicies.filter(policy => !policy.isDefault).map(policy =>
      [policy.priority, { response: String(policy.responseMinutes), resolution: String(policy.resolutionMinutes) }])), ...current }));
  }, [snapshot]);

  const deployments = useMemo(() => snapshot?.deployments ?? [], [snapshot]);
  const timeline = useMemo(() => [...(snapshot?.incidents ?? [])].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)), [snapshot]);

  if (!canView) return <div className="flex h-full items-center justify-center bg-canvas p-6 text-sm text-content-secondary">The Operations Center is available to workspace admins.</div>;

  const runSave = async (action: () => Promise<unknown>, success: string) => {
    setSaving(true);
    try { await action(); await load(true); showToast(success, undefined, 'success'); }
    catch (cause) { showToast('Could not save operations data', cause instanceof Error ? cause.message : String(cause), 'error'); }
    finally { setSaving(false); }
  };

  const saveUptimeTarget = () => {
    const target = Number(targetDraft);
    if (!Number.isFinite(target) || target < 90 || target > 100) return showToast('Check the uptime target', 'Use a percentage from 90 to 100.', 'error');
    void runSave(() => apiService.setOperationsUptimeTarget(target), 'Live site uptime target saved');
  };

  const savePolicies = () => {
    const values = priorities.flatMap(priority => {
      const row = policyDrafts[priority];
      if (!row?.response.trim() && !row?.resolution.trim()) return [];
      return [{ priority, responseMinutes: Number(row.response), resolutionMinutes: Number(row.resolution) }];
    });
    const removePriorities = priorities.filter(priority => !policyDrafts[priority]?.response.trim() && !policyDrafts[priority]?.resolution.trim());
    if ((!values.length && !removePriorities.length) || values.some(value => !Number.isInteger(value.responseMinutes) || value.responseMinutes < 1 || !Number.isInteger(value.resolutionMinutes) || value.resolutionMinutes < 1)) {
      return showToast('Check the request targets', 'Enter a whole number of minutes for both targets on each priority you set.', 'error');
    }
    void runSave(() => apiService.setOperationsTicketPolicies(values, removePriorities), 'Request targets saved').then(() => {
      setPolicyDrafts(current => {
        const next = { ...current };
        removePriorities.forEach(priority => { next[priority] = { response: '', resolution: '' }; });
        return next;
      });
    });
  };

  const addExpense = (event: FormEvent) => {
    event.preventDefault();
    if (!expenseProjectId) return showToast('Choose a project', 'Select the project this cost belongs to.', 'error');
    void runSave(() => apiService.createProjectExpense(expenseProjectId, {
      description: expenseDescription, vendor: expenseVendor || null, category: expenseCategory,
      amountUsd: Number(expenseAmount), recurrence: expenseRecurrence, effectiveAt: expenseEffectiveAt,
      endsAt: expenseEndsAt || null
    }), 'Expense recorded').then(() => {
      setExpenseDescription(''); setExpenseVendor(''); setExpenseAmount(''); setExpenseEndsAt('');
    });
  };

  const deleteExpense = (expense: OperationsExpense) => {
    void runSave(() => apiService.deleteProjectExpense(expense.projectId, expense.id), 'Expense removed');
  };

  const saveBudget = (projectId: string) => {
    const raw = budgetDrafts[projectId]?.trim() ?? '';
    const amount = raw ? Number(raw) : null;
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return showToast('Invalid budget', 'Enter a non-negative USD amount or leave it blank.', 'error');
    void runSave(() => apiService.setProjectBudget(projectId, amount), 'Project budget saved');
  };

  const fits = FITS.has(panel);
  const drillKpi = report?.kpis.find(kpi => kpi.id === drill) ?? null;
  const setPriority = (ticketId: string, priority: TicketPriority) => void runSave(() => apiService.setOperationsTicketPriority(ticketId, priority), 'Request priority saved');

  return (
    <div className="flex h-full flex-col bg-canvas text-content-secondary select-none">
      <OperationsHeader scopeName={scopeName} live={live} workspaces={snapshot?.workspaces ?? []} workspace={workspace} onWorkspace={setWorkspace}
        refreshing={refreshing} onRefresh={() => void load(true, true)} panel={panel} onPanel={setPanel} />

      <main className={`min-h-0 flex-1 overflow-y-auto px-5 py-4 lg:px-7 ${fits ? 'flex flex-col gap-3 fit:overflow-hidden' : 'space-y-5'}`}>
        {error && <div role="alert" className="flex items-start gap-3 rounded-lg border border-status-danger-border bg-status-danger-subtle p-3.5 text-xs text-status-danger"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /><div className="min-w-0"><div className="font-semibold">Operations data could not be loaded</div><div className="mt-1 break-words">{error}</div></div><button type="button" onClick={() => void load()} className="ml-auto flex-shrink-0 rounded px-2 py-1 hover:bg-status-danger/10">Retry</button></div>}
        {loading && !snapshot ? <div className="min-h-72"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-20 w-full" />)}</div><LoadingRows label="Loading operations" layout="table" rows={4} className="mt-4" /></div> : null}
        {!loading && !snapshot && !error ? <div className={`${surface} p-8 text-center text-xs text-content-muted`}>No operations data is available yet.</div> : null}

        {panel === 'overview' && <ReportGate report={report} error={reportError} label="Measuring service levels" onRetry={() => void load(true)}>
          {measured => <ServiceLevelOverview report={measured} tickets={snapshot?.tickets ?? []} onDrill={setDrill} onOpen={setPanel} showWorkspace={showWorkspace} />}
        </ReportGate>}

        {snapshot && panel === 'requests' && <RequestMonitor tickets={snapshot.tickets} showWorkspace={showWorkspace} canManage={canManage} onPriorityChange={setPriority} />}

        {panel === 'projects' && <ReportGate report={report} error={reportError} label="Measuring projects" onRetry={() => void load(true)}>
          {measured => <ProjectLevels projects={measured.projects} kpis={measured.kpis} showWorkspace={showWorkspace} />}
        </ReportGate>}

        {panel === 'improvement' && <ReportGate report={report} error={reportError} label="Measuring service levels" onRetry={() => void load(true)}>
          {measured => <ImprovementPanel report={measured} canManage={canManage} onSaved={() => load(true)} notify={showToast} />}
        </ReportGate>}

        {snapshot && report && <Modal isOpen={drillKpi !== null} onClose={() => setDrill(null)} maxWidth="max-w-4xl"
          title={drillKpi ? `${drillKpi.code} ${drillKpi.label}` : 'Records'} subtitle={drillKpi?.formula}>
          {drillKpi && <>
            <KpiDetail kpi={drillKpi} />
            {WITH_RECORDS.has(drillKpi.id) && <div className="mt-5"><h3 className="mb-2 text-xs font-semibold text-content">Records</h3>
              <DrillRecords target={drillKpi.id} snapshot={snapshot} report={report} /></div>}
          </>}
        </Modal>}

        {snapshot && panel === 'sites' && <SitesView snapshot={snapshot} deployments={deployments} incidents={timeline} />}

        {snapshot && panel === 'targets' && <>
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.75fr)]">
            <section className={`${surface} p-4`}>
              <div className="flex items-start gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-raised text-content-secondary"><Activity className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold text-content">Live site uptime target</h2><p className="mt-1 text-[11px] text-content-muted">Applies to every live site over a rolling 30 days. A project's contract can agree its own.</p></div></div>
              <div className="mt-4 flex flex-wrap items-center gap-2"><label htmlFor="ops-target" className="sr-only">Live site uptime target percent</label><input id="ops-target" className={`${control} w-28 tabular-nums`} type="number" min="90" max="100" step="0.1" value={targetDraft} onChange={event => setTargetDraft(event.target.value)} disabled={!canManage} /><span className="text-xs text-content-secondary">%</span>
                {canManage && <button type="button" onClick={saveUptimeTarget} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3 py-2 text-xs font-medium text-action-content hover:bg-action-hover disabled:opacity-60"><Save className="h-3.5 w-3.5" />Save target</button>}
                <span className="text-[10px] text-content-muted">Default: 99.9%</span>
              </div>
            </section>
            <section className={`${surface} p-4`}><h2 className="text-sm font-semibold text-content">Health checks</h2><div className="mt-3 grid gap-2 text-[11px] text-content-secondary sm:grid-cols-2 lg:grid-cols-1"><div className="flex items-center gap-2"><Clock3 className="h-3.5 w-3.5 text-content-muted" />Each site is checked every minute</div><div className="flex items-center gap-2"><AlertTriangle className="h-3.5 w-3.5 text-content-muted" />An outage opens after 2 failed checks in a row</div><div className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-content-muted" />It closes after 2 passed checks in a row</div><div className="flex items-center gap-2"><CalendarClock className="h-3.5 w-3.5 text-content-muted" />Check history is kept for 90 days</div></div></section>
          </div>
          <section><div className="mb-2.5"><h2 className="text-sm font-semibold text-content">Reply and finish targets for client requests</h2><p className="mt-1 text-[11px] text-content-muted">One set for the company; a project's contract overrides it. A blank priority uses the built-in default shown. The timer pauses while a request waits on the client or is on hold. Set each request's priority on the Requests view.</p></div>
            <div className={`${surface} overflow-hidden`}>
              <div className="grid grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted"><span>Priority</span><span>First reply · minutes</span><span>Finish · minutes</span></div>
              {priorities.map(priority => <div key={priority} className="grid grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 border-b border-divider px-4 py-2 last:border-0"><span className="text-xs text-content-secondary">{priorityLabel(priority)}</span><input aria-label={`${priorityLabel(priority)} first reply target in minutes`} className={control} type="number" min="1" placeholder={defaultPlaceholder(snapshot.ticketPolicies, priority, 'responseMinutes')} value={policyDrafts[priority]?.response ?? ''} onChange={event => setPolicyDrafts(current => ({ ...current, [priority]: { response: event.target.value, resolution: current[priority]?.resolution ?? '' } }))} disabled={!canManage} /><input aria-label={`${priorityLabel(priority)} finish target in minutes`} className={control} type="number" min="1" placeholder={defaultPlaceholder(snapshot.ticketPolicies, priority, 'resolutionMinutes')} value={policyDrafts[priority]?.resolution ?? ''} onChange={event => setPolicyDrafts(current => ({ ...current, [priority]: { response: current[priority]?.response ?? '', resolution: event.target.value } }))} disabled={!canManage} /></div>)}
              {canManage && <div className="flex justify-end border-t border-divider p-3"><button type="button" onClick={savePolicies} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3 py-2 text-xs font-medium text-action-content hover:bg-action-hover disabled:opacity-60"><Save className="h-3.5 w-3.5" />Save request targets</button></div>}
            </div>
          </section>
          <DeliveryDates snapshot={snapshot} />
        </>}


        {snapshot && panel === 'costs' && <>
          <section className={`${surface} p-4`}><div className="flex items-start gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-raised text-content-secondary"><DollarSign className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold text-content">Workspace project costs</h2><p className="mt-1 text-[11px] text-content-muted">Reported AI run usage plus manually entered one-off, monthly, and annual expenses. Budgets and entries use USD.</p></div></div></section>
          <div className={`${surface} overflow-hidden`}>
            <div className="hidden grid-cols-[minmax(190px,1fr)_130px_130px_130px_minmax(170px,0.8fr)] gap-4 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted lg:grid"><span>Project</span><span>AI run costs</span><span>Expenses to date</span><span>Known total</span><span>Budget · USD</span></div>
            {snapshot.projects.length ? snapshot.projects.map(project => {
              const progress = project.budgetUsd == null || project.budgetUsd <= 0 ? null : Math.min(100, project.totalKnownUsd / project.budgetUsd * 100);
              return <div key={project.projectId} className="grid gap-2 border-b border-divider px-4 py-3.5 last:border-0 lg:grid-cols-[minmax(190px,1fr)_130px_130px_130px_minmax(170px,0.8fr)] lg:items-center lg:gap-4">
                <div className="min-w-0"><div className="truncate text-xs font-medium text-content">{project.projectName}</div><div className="mt-1 text-[10px] text-content-muted">{project.unreportedRunCount ? `${project.unreportedRunCount} run cost${project.unreportedRunCount === 1 ? '' : 's'} unreported` : `${project.reportedRunCount} reported run costs`}</div></div>
                <div className="text-xs tabular-nums text-content-secondary">{currency(project.aiRunCostUsd)}</div><div className="text-xs tabular-nums text-content-secondary">{currency(project.manualExpenseUsd)}</div>
                <div className="text-xs font-semibold tabular-nums text-content">{currency(project.totalKnownUsd)}<span className="ml-1 text-[9px] font-normal text-content-muted">known</span></div>
                <div className="flex items-center gap-2"><label className="sr-only" htmlFor={`budget-${project.projectId}`}>Project budget in USD</label><input id={`budget-${project.projectId}`} className={`${control} min-w-0 flex-1 tabular-nums`} type="number" min="0" step="0.01" placeholder="No budget" value={budgetDrafts[project.projectId] ?? ''} onChange={event => setBudgetDrafts(current => ({ ...current, [project.projectId]: event.target.value }))} disabled={!canManage} /><button type="button" title="Save project budget" onClick={() => saveBudget(project.projectId)} disabled={!canManage || saving} className="rounded-lg border border-divider p-2 text-content-secondary hover:bg-surface-raised disabled:opacity-50"><Save className="h-3.5 w-3.5" /></button></div>
                {progress !== null && <div className="col-span-full -mt-0.5 space-y-1"><div className="h-1.5 overflow-hidden rounded-full bg-surface-raised"><div className={`h-full rounded-full ${progress >= 100 ? 'bg-status-danger' : 'bg-action'}`} style={{ width: `${progress}%` }} /></div><p className="text-[9px] text-content-muted">{project.unreportedRunCount ? 'Known cost floor against budget' : 'Known total against budget'} · {progress.toFixed(1)}%</p></div>}
              </div>;
            }) : <div className="px-5 py-10 text-center text-xs text-content-muted">No projects are available in this workspace.</div>}
          </div>

          {canManage && <section><div className="mb-2.5"><h2 className="text-sm font-semibold text-content">Record an expense</h2><p className="mt-1 text-[11px] text-content-muted">Enter a vendor invoice, service subscription, or other project expense.</p></div>
            <form onSubmit={addExpense} className={`${surface} grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4`}>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Project<select className={control} required value={expenseProjectId} onChange={event => setExpenseProjectId(event.target.value)}><option value="">Choose project</option>{snapshot.projects.map(project => <option key={project.projectId} value={project.projectId}>{project.projectName}</option>)}</select></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Description<input className={control} required maxLength={240} value={expenseDescription} onChange={event => setExpenseDescription(event.target.value)} placeholder="Production database" /></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Vendor<input className={control} maxLength={120} value={expenseVendor} onChange={event => setExpenseVendor(event.target.value)} placeholder="Provider name" /></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Category<input className={control} required maxLength={80} value={expenseCategory} onChange={event => setExpenseCategory(event.target.value)} /></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Amount · USD<input className={control} required type="number" min="0" step="0.01" value={expenseAmount} onChange={event => setExpenseAmount(event.target.value)} placeholder="0.00" /></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Recurrence<select className={control} value={expenseRecurrence} onChange={event => setExpenseRecurrence(event.target.value as OperationsExpense['recurrence'])}><option value="one_off">One-off</option><option value="monthly">Monthly</option><option value="annual">Annual</option></select></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Effective from<DatePicker required aria-label="Effective from date" className="w-full" buttonClassName={`${control} h-9 w-full justify-start text-left`} value={expenseEffectiveAt} onChange={setExpenseEffectiveAt} /></label>
              <label className="grid gap-1.5 text-[10px] text-content-secondary">Ends on · optional<DatePicker aria-label="Expense end date" className="w-full" buttonClassName={`${control} h-9 w-full justify-start text-left`} min={expenseEffectiveAt} value={expenseEndsAt} onChange={setExpenseEndsAt} /></label>
              <div className="flex justify-end sm:col-span-2 xl:col-span-4"><button type="submit" disabled={saving} className="rounded-lg bg-action px-4 py-2 text-xs font-medium text-action-content hover:bg-action-hover disabled:opacity-60">Add expense</button></div>
            </form>
          </section>}

          <section><div className="mb-2.5"><h2 className="text-sm font-semibold text-content">Expense ledger</h2><p className="mt-1 text-[11px] text-content-muted">Recurring entries are counted from their effective date through today or their end date.</p></div>
            <div className={`${surface} overflow-hidden`}>
              <div className="hidden grid-cols-[minmax(190px,1.3fr)_minmax(150px,1fr)_110px_110px_115px_44px] gap-3 border-b border-divider bg-surface-raised px-4 py-2.5 text-[10px] font-medium uppercase tracking-wide text-content-muted lg:grid"><span>Expense</span><span>Project</span><span>Amount</span><span>Recurrence</span><span>Effective</span><span /></div>
              {snapshot.expenses.length ? snapshot.expenses.map(expense => <div key={expense.id} className="grid gap-1.5 border-b border-divider px-4 py-3 last:border-0 lg:grid-cols-[minmax(190px,1.3fr)_minmax(150px,1fr)_110px_110px_115px_44px] lg:items-center lg:gap-3">
                <div className="min-w-0"><div className="truncate text-xs font-medium text-content">{expense.description}</div><div className="truncate text-[10px] text-content-muted">{expense.vendor || expense.category}</div></div>
                <span className="truncate text-[11px] text-content-secondary">{expense.projectName ?? 'Project'}</span><span className="text-xs tabular-nums text-content-secondary">{currency(expense.amountUsd)}</span><span className="text-[10px] capitalize text-content-secondary">{expense.recurrence.replace('_', ' ')}</span><span className="text-[10px] text-content-secondary">{dateOnly(expense.effectiveAt)}</span>
                <button type="button" disabled={!canManage || saving} onClick={() => deleteExpense(expense)} title={`Remove ${expense.description}`} className="w-fit rounded-lg p-2 text-content-muted hover:bg-status-danger-subtle hover:text-status-danger disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>) : <div className="px-5 py-9 text-center text-xs text-content-muted">No manually entered expenses yet.</div>}
            </div>
          </section>
        </>}

        {snapshot && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-divider pt-2 text-[10px] text-content-muted"><span>Covers {scopeName.toLowerCase() === 'all workspaces' ? 'every workspace you oversee' : scopeName}. {live ? 'Updates live as requests, tasks and outages change.' : 'Refreshes every minute while this view is open.'}</span><span>Updated {dateTime(snapshot.generatedAt)}</span></div>}
      </main>
    </div>
  );
};
