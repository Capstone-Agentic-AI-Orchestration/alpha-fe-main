import React from 'react';
import type { OperationsTicket, OperationsTicketSlaMetric, TicketPriority, TicketSlaState } from '@/shared/types/operations';
import { StatusText, type Tone } from './ui';

/** Shared pieces of the Operations Center's request tables, in everyday words. */

export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
}

/** A calendar date ("Dec 4, 2026"), read in local time so a due date never shifts a day. */
export function dateOnly(value: string | null | undefined): string {
  if (!value) return 'Not set';
  const time = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(time.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(time);
}

export function compactDuration(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  return days ? `${days}d ${hours % 24}h` : `${hours}h ${minutes % 60}m`;
}

const STATE_TONE: Record<string, Tone> = {
  breached: 'danger', late: 'danger', at_risk: 'warning', met: 'success', on_track: 'success', upcoming: 'muted', unconfigured: 'muted',
};
export const stateTone = (state: string): Tone => STATE_TONE[state] ?? 'muted';

/**
 * The states in plain words. "Late" is what ITIL calls an SLA breach; "Due soon"
 * is at risk: 80% of the target time used.
 */
const STATE_LABEL: Record<string, string> = {
  breached: 'Late', late: 'Late', at_risk: 'Due soon', met: 'On time', on_track: 'On track', upcoming: 'Upcoming', unconfigured: 'No target',
};

/** A state as a dot and a word: late in red, due soon in amber, on time and on track green. */
export function StatePill({ state, children }: { state: string; children?: React.ReactNode }) {
  return <StatusText tone={stateTone(state)}>{children ?? STATE_LABEL[state] ?? state.replace(/_/g, ' ')}</StatusText>;
}

/** One request clock: its state, and the time used against the target ("2h 10m / 8h"). Past its target it is Overdue while it runs, Late once stopped. */
export const SlaMetricCell: React.FC<{ metric: OperationsTicketSlaMetric }> = ({ metric }) => (
  <div className="flex flex-col gap-0.5">
    <StatePill state={metric.state}>{metric.state === 'breached' && metric.stoppedAt === null ? 'Overdue' : undefined}</StatePill>
    <span className="pl-3 text-[11px] tabular-nums text-content-muted">{compactDuration(metric.elapsedMinutes)}{metric.targetMinutes ? ` / ${compactDuration(metric.targetMinutes)}` : ''}</span>
  </div>
);

/** Past a reply or finish target (an SLA breach). */
export const isLate = (ticket: OperationsTicket) => ticket.response.state === 'breached' || ticket.resolution.state === 'breached';
/** Close to a target (80% used) and not yet late. */
export const isDueSoon = (ticket: OperationsTicket) => !isLate(ticket) && (ticket.response.state === 'at_risk' || ticket.resolution.state === 'at_risk');

const SEVERITY: Record<TicketSlaState, number> = { breached: 3, at_risk: 2, on_track: 1, met: 0, unconfigured: -1 };
/** The clock that most needs attention on a request: its reply or its finish. */
export function worstClock(ticket: OperationsTicket): { name: 'Reply' | 'Finish'; metric: OperationsTicketSlaMetric } {
  return SEVERITY[ticket.resolution.state] > SEVERITY[ticket.response.state]
    ? { name: 'Finish', metric: ticket.resolution } : { name: 'Reply', metric: ticket.response };
}

/** Who a request waits on. The clock stops while it waits on the client. */
export function waitingLabel(ticket: Pick<OperationsTicket, 'closedAt' | 'waitingOn'>): string {
  if (ticket.closedAt) return 'Finished';
  return ticket.waitingOn === 'client' ? 'Client (timer paused)' : 'Your team';
}

export function priorityLabel(priority: TicketPriority): string {
  return priority === 'none' ? 'No priority' : priority.charAt(0).toUpperCase() + priority.slice(1);
}

/** Which targets a request is measured against, in words. */
export function slaSourceLabel(ticket: Pick<OperationsTicket, 'slaSource' | 'slaVersion'>): string {
  switch (ticket.slaSource) {
    case 'contract': return ticket.slaVersion ? `Contract v${ticket.slaVersion}` : 'Contract';
    case 'default': return 'Built-in default';
    case 'none': return 'No priority';
    default: return 'Company standard';
  }
}
