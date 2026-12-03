import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { KpiValue, OperationsSnapshot, OperationsTicketPolicy, TicketPriority } from '@/shared/types/operations';
import { useOperationsApi } from './operationsApi';
import { formatKpiValue, formatTarget, targetSourceLabel } from './serviceLevelFormat';
import { priorityLabel } from './slaCells';
import { control, headRow, primaryButton, quietButton, row, table, th } from './ui';

/**
 * Every target the Operations Center measures against, in one form with one
 * Save: the live-site uptime target, the reply and finish times per request
 * priority, and each metric's target. A project's contract overrides the
 * uptime and request targets for that project.
 */

const PRIORITIES: TicketPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
type PolicyDrafts = Record<string, { response: string; resolution: string }>;
const savedKpiTarget = (kpi: KpiValue) => (kpi.targetSource === 'set' && kpi.target !== null ? String(kpi.target) : '');
const savedPolicies = (policies: OperationsTicketPolicy[]): PolicyDrafts => Object.fromEntries(PRIORITIES.map(priority => {
  const policy = policies.find(item => item.priority === priority && !item.isDefault);
  return [priority, { response: policy ? String(policy.responseMinutes) : '', resolution: policy ? String(policy.resolutionMinutes) : '' }];
}));

/** "Default 480" for a priority still on the built-in targets; "Not set" for one without any. */
function placeholder(policies: OperationsTicketPolicy[], priority: TicketPriority, field: 'responseMinutes' | 'resolutionMinutes'): string {
  const policy = policies.find(item => item.priority === priority && item.isDefault);
  return policy ? `Default ${policy[field]}` : 'Not set';
}

function FormRow({ title, description, children }: Readonly<{ title: string; description: string; children: ReactNode }>) {
  return <section className="grid gap-x-10 gap-y-3 border-t border-divider py-6 first:border-0 first:pt-0 lg:grid-cols-[260px_minmax(0,1fr)]">
    <div><h2 className="text-sm font-semibold text-content">{title}</h2><p className="mt-1 text-[11px] text-content-muted">{description}</p></div>
    <div className="min-w-0">{children}</div>
  </section>;
}

export function TargetsView({ snapshot, kpis, canManage, onSaved, notify }: Readonly<{
  snapshot: OperationsSnapshot; kpis: KpiValue[] | null; canManage: boolean;
  onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
}>) {
  const api = useOperationsApi();
  const savedUptime = String(snapshot.summary.productionTargetPercent);
  const [uptime, setUptime] = useState(savedUptime);
  const [policies, setPolicies] = useState<PolicyDrafts>(() => savedPolicies(snapshot.ticketPolicies));
  const [kpiDrafts, setKpiDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // The form starts from what was saved, and follows a save made elsewhere.
  useEffect(() => { setUptime(savedUptime); }, [savedUptime]);
  useEffect(() => { setPolicies(savedPolicies(snapshot.ticketPolicies)); }, [snapshot.ticketPolicies]);
  useEffect(() => { if (kpis) setKpiDrafts(Object.fromEntries(kpis.map(kpi => [kpi.id, savedKpiTarget(kpi)]))); }, [kpis]);

  const saved = useMemo(() => savedPolicies(snapshot.ticketPolicies), [snapshot.ticketPolicies]);
  const uptimeChanged = uptime.trim() !== savedUptime;
  const policiesChanged = PRIORITIES.filter(priority => policies[priority]?.response !== saved[priority]?.response || policies[priority]?.resolution !== saved[priority]?.resolution);
  // Availability's target is the live site uptime target above; it has no second target here.
  const metricKpis = (kpis ?? []).filter(kpi => kpi.id !== 'availability');
  const kpisChanged = metricKpis.filter(kpi => (kpiDrafts[kpi.id] ?? '') !== savedKpiTarget(kpi));
  const changes = (uptimeChanged ? 1 : 0) + policiesChanged.length + kpisChanged.length;

  const discard = () => {
    setUptime(savedUptime);
    setPolicies(saved);
    setKpiDrafts(Object.fromEntries(metricKpis.map(kpi => [kpi.id, savedKpiTarget(kpi)])));
  };

  const save = async () => {
    const target = Number(uptime);
    if (uptimeChanged && (!Number.isFinite(target) || target < 90 || target > 100)) return notify('Check the uptime target', 'Use a percentage from 90 to 100.', 'error');
    const values = PRIORITIES.flatMap(priority => {
      const draft = policies[priority];
      if (!draft?.response.trim() && !draft?.resolution.trim()) return [];
      return [{ priority, responseMinutes: Number(draft.response), resolutionMinutes: Number(draft.resolution) }];
    });
    if (policiesChanged.length && values.some(value => !Number.isInteger(value.responseMinutes) || value.responseMinutes < 1 || !Number.isInteger(value.resolutionMinutes) || value.resolutionMinutes < 1)) {
      return notify('Check the request targets', 'Enter a whole number of minutes for both targets on each priority you set.', 'error');
    }
    const kpiValues = kpisChanged.map(kpi => ({ kpi: kpi.id, value: kpiDrafts[kpi.id]?.trim() ? Number(kpiDrafts[kpi.id]) : null }));
    if (kpiValues.some(item => item.value !== null && (!Number.isFinite(item.value) || item.value < 0))) return notify('Check the metric targets', 'Use a number of 0 or more, or leave it empty.', 'error');
    setSaving(true);
    try {
      if (uptimeChanged) await api.setUptimeTarget(target);
      if (policiesChanged.length) {
        const removed = PRIORITIES.filter(priority => !policies[priority]?.response.trim() && !policies[priority]?.resolution.trim());
        await api.setTicketPolicies(values, removed);
      }
      if (kpiValues.length) await api.setKpiTargets(kpiValues);
      await onSaved();
      notify(changes === 1 ? 'Target saved' : `${changes} targets saved`, undefined, 'success');
    } catch (cause) {
      notify('Targets were not saved', cause instanceof Error ? cause.message : String(cause), 'error');
    } finally { setSaving(false); }
  };

  const disabled = !canManage || saving;
  return <div className="pb-16">
    {!canManage && <p className="mb-6 text-[11px] text-content-muted">Only workspace managers can change targets.</p>}

    <FormRow title="Live site uptime" description="For every live site over a rolling 30 days. A project's contract can agree its own.">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="ops-target" className="sr-only">Live site uptime target, percent</label>
        <input id="ops-target" className={`${control} w-24 tabular-nums`} type="number" min="90" max="100" step="0.1" value={uptime}
          onChange={event => setUptime(event.target.value)} disabled={disabled} />
        <span className="text-xs text-content-secondary">%</span>
        <span className="text-[11px] text-content-muted">Default 99.9%</span>
      </div>
      <p className="mt-3 text-[11px] text-content-muted">Each site is checked every minute. An outage opens after 2 failed checks in a row and closes after 2 passes; 90 days of checks are kept.</p>
    </FormRow>

    <FormRow title="Request reply and finish times" description="In minutes, for the whole company; a project's contract overrides them. A blank priority uses the default shown. The timer pauses while a request waits on the client.">
      <div className="overflow-x-auto">
        <table className={`${table} min-w-[420px] max-w-xl`}>
          <thead><tr className={headRow}><th className={th}>Priority</th><th className={th}>First reply</th><th className={th}>Finish</th></tr></thead>
          <tbody>{PRIORITIES.map(priority => <tr key={priority} className={`${row} h-11`}>
            <td className="pr-4 text-content-secondary">{priorityLabel(priority)}</td>
            {(['response', 'resolution'] as const).map(field => <td key={field} className="pr-4 last:pr-0">
              <input aria-label={`${priorityLabel(priority)} ${field === 'response' ? 'first reply' : 'finish'} target in minutes`} className={`${control} w-32 tabular-nums`}
                type="number" min="1" disabled={disabled}
                placeholder={placeholder(snapshot.ticketPolicies, priority, field === 'response' ? 'responseMinutes' : 'resolutionMinutes')}
                value={policies[priority]?.[field] ?? ''}
                onChange={event => setPolicies(current => ({ ...current, [priority]: { response: current[priority]?.response ?? '', resolution: current[priority]?.resolution ?? '', [field]: event.target.value } }))} />
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-content-muted">Each request's priority is set on the Requests view.</p>
    </FormRow>

    <FormRow title="Metric targets" description="What each service level and supporting indicator should reach, for every workspace. Leave one empty to use the built-in default shown. Live sites up uses the uptime target above.">
      {!kpis ? <p className="text-xs text-content-muted">Measuring service levels…</p> : <div className="overflow-x-auto">
        <table className={`${table} min-w-[560px]`}>
          <thead><tr className={headRow}><th className={th}>Metric</th><th className={th}>Last 30 days</th><th className={th}>Target in use</th><th className={th}>Your target</th></tr></thead>
          <tbody>{metricKpis.map(kpi => <tr key={kpi.id} className={`${row} h-11`}>
            <td className="pr-4"><span className="text-content">{kpi.label}</span> <span className="font-mono text-[11px] text-content-muted">{kpi.code}</span></td>
            <td className="pr-4 tabular-nums text-content-secondary">{formatKpiValue(kpi.value, kpi.unit)}</td>
            <td className="pr-4 text-content-secondary">{formatTarget(kpi)}{targetSourceLabel(kpi.targetSource) ? <span className="text-[11px] text-content-muted"> · {targetSourceLabel(kpi.targetSource)}</span> : null}</td>
            <td><input type="number" min={0} step="any" inputMode="decimal" aria-label={`Target for ${kpi.label}`} disabled={disabled}
              placeholder={kpi.target === null ? 'No target' : `Uses ${kpi.target}`} value={kpiDrafts[kpi.id] ?? ''}
              onChange={event => setKpiDrafts(current => ({ ...current, [kpi.id]: event.target.value }))} className={`${control} w-32 tabular-nums`} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </FormRow>

    <FormRow title="Delivery dates" description="Projects and milestones are measured against these dates. They are set on each project.">
      <p className="text-xs text-content-secondary">{snapshot.milestones.length} milestones across {snapshot.projects.length} projects. See them, with whether each was on time, under Projects › Milestone dates.</p>
    </FormRow>

    {canManage && <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center justify-end gap-3 border-t border-divider bg-canvas/95 px-5 py-3 backdrop-blur lg:-mx-7 lg:px-7">
      <span className="mr-auto text-[11px] text-content-muted" aria-live="polite">{changes ? `${changes} unsaved ${changes === 1 ? 'change' : 'changes'}` : 'All targets saved'}</span>
      <button type="button" className={quietButton} disabled={!changes || saving} onClick={discard}>Discard</button>
      <button type="button" className={primaryButton} disabled={!changes || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save targets'}</button>
    </div>}
  </div>;
}
