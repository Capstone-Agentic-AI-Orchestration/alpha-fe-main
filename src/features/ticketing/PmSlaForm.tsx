import { useEffect, useState } from 'react';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import { stageDay } from './stageDates';
import {
  formatMaintenance, formatMinutes, formatSupportHours, SLA_PRIORITIES, SLA_PRIORITY_LABEL, slaProblem, WEEKDAYS,
  type ProjectSla, type SlaPriority, type SlaTerms,
} from './projectSla';
import type { PmStagePanelProps } from './PmStagePanel';

/**
 * The service levels in the development contract. The contract is signed in
 * person; the PM copies what it promises here so the Operations Center can
 * measure the project against it.
 */

const label = 'text-[11.5px] font-medium text-content-secondary';
const select = 'h-8 rounded-md border border-divider bg-canvas px-2 text-[12.5px] text-content outline-none focus:border-focus focus:ring-2 focus:ring-focus/20';
const newOperationId = () => crypto.randomUUID();

/** Used when the workspace's standard can't be loaded. */
export const FALLBACK_SLA: SlaTerms = {
  availabilityTarget: 99.9,
  supportHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', timezone: 'Asia/Manila' },
  maintenanceWindow: null,
  ticketTargets: {
    urgent: { responseMinutes: 60, resolutionMinutes: 480 }, high: { responseMinutes: 240, resolutionMinutes: 1440 },
    medium: { responseMinutes: 480, resolutionMinutes: 2880 }, low: { responseMinutes: 1440, resolutionMinutes: 7200 },
  },
  acceptanceWindowDays: 7,
  contractReference: '',
};

/** Hours shown in the form, minutes sent to the server. */
const hours = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100);
const minutesOf = (value: string) => Math.round(Number(value) * 60);

/** Loads the workspace standard once, as the starting point for a new SLA. */
export function useSlaDraft(props: Pick<PmStagePanelProps, 'api' | 'projectId' | 'clientId'>, open: boolean, start: SlaTerms | null) {
  const [draft, setDraft] = useState<SlaTerms | null>(start);
  useEffect(() => {
    if (!open) return;
    if (start) { setDraft(start); return; }
    let cancelled = false;
    setDraft(null);
    props.api.getSlaDefaults(props.projectId, props.clientId)
      .then(defaults => { if (!cancelled) setDraft(defaults); })
      .catch(() => { if (!cancelled) setDraft(FALLBACK_SLA); });
    return () => { cancelled = true; };
    // The draft resets each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return [draft, setDraft] as const;
}

/** The SLA fields. Everything the contract promises, in the units people agree them in. */
export function SlaFields({ value, onChange, disabled }: Readonly<{ value: SlaTerms; onChange: (next: SlaTerms) => void; disabled: boolean }>) {
  const set = (patch: Partial<SlaTerms>) => onChange({ ...value, ...patch });
  const setTarget = (priority: SlaPriority, field: 'responseMinutes' | 'resolutionMinutes', input: string) =>
    set({ ticketTargets: { ...value.ticketTargets, [priority]: { ...value.ticketTargets[priority], [field]: minutesOf(input) } } });
  const toggleDay = (day: number) => {
    const days = value.supportHours.days.includes(day) ? value.supportHours.days.filter(item => item !== day) : [...value.supportHours.days, day];
    set({ supportHours: { ...value.supportHours, days: days.sort((a, b) => a - b) } });
  };
  const window = value.maintenanceWindow;
  // Only the uptime promise and the contract number are asked up front; everything else
  // keeps the workspace standard unless the PM opens "Other terms".
  return <div className="space-y-5 text-[12.5px]">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="space-y-1"><span className={label}>Uptime promised for the live site (%)</span>
        <Input type="number" min={90} max={100} step={0.1} value={value.availabilityTarget} disabled={disabled} className="h-8"
          onChange={event => set({ availabilityTarget: Number(event.target.value) })} /></label>
      <label className="space-y-1"><span className={label}>Contract number (optional)</span>
        <Input value={value.contractReference} disabled={disabled} maxLength={200} className="h-8" placeholder="From the signed copy"
          onChange={event => set({ contractReference: event.target.value })} /></label>
    </div>
    <p className="text-[11.5px] text-content-muted">
      Support hours: {formatSupportHours(value.supportHours)}. Urgent tickets: reply within {formatMinutes(value.ticketTargets.urgent.responseMinutes)}.
      {' '}Client accepts deliveries within {value.acceptanceWindowDays} days.
    </p>

    <details className="group space-y-4">
      <summary className="cursor-pointer select-none text-[12px] font-medium text-content-secondary hover:text-content">
        Other terms — only change these if the contract says something different</summary>
    <div className="space-y-5 pt-3">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="space-y-1"><span className={label}>Days the client has to accept a delivery</span>
        <Input type="number" min={1} max={90} value={value.acceptanceWindowDays} disabled={disabled} className="h-8"
          onChange={event => set({ acceptanceWindowDays: Math.round(Number(event.target.value)) })} /></label>
    </div>

    <fieldset className="space-y-2">
      <legend className={label}>Support hours</legend>
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAYS.map(day => {
          const on = value.supportHours.days.includes(day.day);
          return <button key={day.day} type="button" disabled={disabled} aria-pressed={on} onClick={() => toggleDay(day.day)}
            className={`h-7 rounded-md border px-2.5 text-[12px] ${on ? 'border-action bg-action text-white' : 'border-divider text-content-secondary hover:bg-surface-high'}`}>
            {day.short}</button>;
        })}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1"><span className={label}>From</span>
          <Input type="time" value={value.supportHours.start} disabled={disabled} className="h-8 w-28"
            onChange={event => set({ supportHours: { ...value.supportHours, start: event.target.value } })} /></label>
        <label className="space-y-1"><span className={label}>To</span>
          <Input type="time" value={value.supportHours.end} disabled={disabled} className="h-8 w-28"
            onChange={event => set({ supportHours: { ...value.supportHours, end: event.target.value } })} /></label>
        <label className="min-w-40 flex-1 space-y-1"><span className={label}>Time zone</span>
          <Input value={value.supportHours.timezone} disabled={disabled} className="h-8" maxLength={64}
            onChange={event => set({ supportHours: { ...value.supportHours, timezone: event.target.value.trim() } })} /></label>
      </div>
    </fieldset>

    <fieldset className="space-y-2">
      <legend className={label}>Response and resolution targets, in hours</legend>
      <div className="grid grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <span />
        <span className="text-[11px] text-content-muted">First response</span>
        <span className="text-[11px] text-content-muted">Resolution</span>
        {SLA_PRIORITIES.map(priority => <div key={priority} className="contents">
          <span className="text-content">{SLA_PRIORITY_LABEL[priority]}</span>
          <Input type="number" min={0.25} step={0.25} value={hours(value.ticketTargets[priority].responseMinutes)} disabled={disabled} className="h-8"
            aria-label={`${SLA_PRIORITY_LABEL[priority]} first response, hours`} onChange={event => setTarget(priority, 'responseMinutes', event.target.value)} />
          <Input type="number" min={0.25} step={0.25} value={hours(value.ticketTargets[priority].resolutionMinutes)} disabled={disabled} className="h-8"
            aria-label={`${SLA_PRIORITY_LABEL[priority]} resolution, hours`} onChange={event => setTarget(priority, 'resolutionMinutes', event.target.value)} />
        </div>)}
      </div>
      <p className="text-[11.5px] text-content-muted">Clocks pause while a ticket waits on the client.</p>
    </fieldset>

    <fieldset className="space-y-2">
      <label className="flex items-center gap-2 text-content">
        <input type="checkbox" checked={window !== null} disabled={disabled}
          onChange={event => set({ maintenanceWindow: event.target.checked ? { day: 7, start: '02:00', durationMinutes: 120 } : null })} />
        A weekly maintenance window
      </label>
      {window && <div className="flex flex-wrap items-end gap-3 pl-6">
        <label className="space-y-1"><span className={label}>Day</span>
          <select className={select} value={window.day} disabled={disabled}
            onChange={event => set({ maintenanceWindow: { ...window, day: Number(event.target.value) } })}>
            {WEEKDAYS.map(day => <option key={day.day} value={day.day}>{day.long}</option>)}
          </select></label>
        <label className="space-y-1"><span className={label}>Starts</span>
          <Input type="time" value={window.start} disabled={disabled} className="h-8 w-28"
            onChange={event => set({ maintenanceWindow: { ...window, start: event.target.value } })} /></label>
        <label className="space-y-1"><span className={label}>Minutes</span>
          <Input type="number" min={15} max={720} step={15} value={window.durationMinutes} disabled={disabled} className="h-8 w-24"
            onChange={event => set({ maintenanceWindow: { ...window, durationMinutes: Math.round(Number(event.target.value)) } })} /></label>
      </div>}
    </fieldset>
    </div>
    </details>
  </div>;
}

/** The agreed service levels, read-only, with a way to record an amendment. */
export function PmSlaSummary(props: Readonly<PmStagePanelProps>) {
  const { summary, api, projectId, clientId, busy, actionError, run } = props;
  const sla = summary.sla;
  const [amending, setAmending] = useState(false);
  const [draft, setDraft] = useSlaDraft(props, amending, sla);
  const problem = draft ? slaProblem(draft) : null;
  const save = async () => {
    if (!draft || problem) return;
    const done = await run(() => api.amendSla(projectId, clientId, { operationId: newOperationId(), sla: draft }), 'The service levels were not saved. Try again.');
    if (done) setAmending(false);
  };
  const close = () => { if (!busy) setAmending(false); };
  return <section className="space-y-2">
    <h3 className="text-[13px] font-semibold text-content">Service levels in the contract</h3>
    {sla ? <SlaLines sla={sla} /> : <p className="text-[12px] text-content-muted">
      None recorded. This project is measured against the workspace standard until you record what its contract promises.</p>}
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAmending(true)}>{sla ? 'Record an amendment' : 'Record service levels'}</Button>
    <Modal isOpen={amending} onClose={close} title={sla ? 'Amend service levels' : 'Record service levels'} maxWidth="max-w-2xl"
      subtitle="Copy what the signed contract (or its signed amendment) promises. It applies from now; earlier tickets keep the targets they started with."
      footer={<div className="flex items-center justify-end gap-2">
        {problem && <span className="mr-auto text-[12px] text-status-danger">{problem}</span>}
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="button" disabled={busy || !draft || Boolean(problem)} onClick={() => void save()}>Save version {(sla?.version ?? 0) + 1}</Button>
      </div>}>
      {draft ? <SlaFields value={draft} onChange={setDraft} disabled={busy} /> : <p className="text-content-muted">Loading the workspace standard…</p>}
      {actionError && <p role="alert" className="mt-3 text-xs text-status-danger">{actionError}</p>}
    </Modal>
  </section>;
}

/** One line per promise, for the PM. */
function SlaLines({ sla }: Readonly<{ sla: ProjectSla }>) {
  // Label over value: this sits in the narrow stage column beside the conversation.
  const rows: Array<[string, string]> = [
    ['Availability', `${sla.availabilityTarget}%`],
    ['Support hours', formatSupportHours(sla.supportHours)],
    ...SLA_PRIORITIES.map((priority): [string, string] => [`${SLA_PRIORITY_LABEL[priority]} tickets`,
      `Reply within ${formatMinutes(sla.ticketTargets[priority].responseMinutes)}, resolve within ${formatMinutes(sla.ticketTargets[priority].resolutionMinutes)}`]),
    ['Maintenance', formatMaintenance(sla.maintenanceWindow)],
    ['Acceptance window', `${sla.acceptanceWindowDays} days`],
    ['Version', `${sla.version}, in force since ${stageDay(sla.effectiveFrom)}${sla.contractReference ? ` · ${sla.contractReference}` : ''}`],
  ];
  return <dl className="space-y-2 text-[12px]">
    {rows.map(([term, value]) => <div key={term}>
      <dt className="text-[11px] text-content-muted">{term}</dt><dd className="text-content">{value}</dd>
    </div>)}
  </dl>;
}
