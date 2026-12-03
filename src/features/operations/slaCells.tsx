import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { OperationsTicket, TicketSlaState } from '@/shared/types/operations';

/** Shared pieces of the Operations Center's request tables. */

export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
}

export function compactDuration(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  return days ? `${days}d ${hours % 24}h` : `${hours}h ${minutes % 60}m`;
}

const PILL_STYLE: Record<string, string> = {
  breached: 'bg-status-danger-subtle text-status-danger border-status-danger-border',
  late: 'bg-status-danger-subtle text-status-danger border-status-danger-border',
  at_risk: 'bg-status-warning-subtle text-status-warning border-status-warning-border',
  met: 'bg-status-success-subtle text-status-success border-status-success-border',
  on_track: 'bg-status-success-subtle text-status-success border-status-success-border',
  upcoming: 'bg-surface-raised text-content-secondary border-divider',
};

/** A state as a small coloured label: breached and late in red, at risk in amber, met and on track in green. */
export function StatePill({ state, children }: { state: string; children?: React.ReactNode }) {
  const style = PILL_STYLE[state] ?? 'bg-surface-raised text-content-muted border-divider';
  const label = children ?? (state === 'unconfigured' ? 'no target' : state.replace(/_/g, ' '));
  const bad = state === 'breached' || state === 'late';
  const good = state === 'met' || state === 'on_track';
  return <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium capitalize ${style}`}>
    {bad && <XCircle className="h-3 w-3" />}{good && <CheckCircle2 className="h-3 w-3" />}
    {label}
  </span>;
}

/** One SLA clock: its state, and the time used against the target ("2h 10m / 8h"). */
export const SlaMetricCell: React.FC<{ state: TicketSlaState; elapsed: number | null; target: number | null }> = ({ state, elapsed, target }) => (
  <div className="flex flex-wrap items-center gap-2"><StatePill state={state} />
    <span className="text-[10px] tabular-nums text-content-secondary">{compactDuration(elapsed)}{target ? ` / ${compactDuration(target)}` : ''}</span>
  </div>
);

/** Which targets a request is measured against, in words. */
export function slaSourceLabel(ticket: Pick<OperationsTicket, 'slaSource' | 'slaVersion'>): string {
  switch (ticket.slaSource) {
    case 'contract': return `Contract SLA (v${ticket.slaVersion ?? 1})`;
    case 'default': return 'Default targets';
    case 'none': return 'No priority set';
    default: return 'Organisation standard';
  }
}
