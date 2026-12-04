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

/** A moment as a short date for a list: "Nov 29". */
export function shortDate(value: string | null | undefined): string {
  if (!value) return '—';
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(time);
}

/** "45m", "8h", "1h 25m", "2d", "4d 15h": the smaller unit only when it is not zero. */
export function compactDuration(minutes: number | null): string {
  if (minutes === null) return '—';
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole}m`;
  const hours = Math.floor(whole / 60);
  const days = Math.floor(hours / 24);
  if (days) return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
  return whole % 60 ? `${hours}h ${whole % 60}m` : `${hours}h`;
}

/**
 * A request code short enough to read in a list: "TKT-1D5533CE" for the stored
 * "TKT-" and 32 characters. Shorter codes are kept as they are.
 */
export function shortReference(reference: string): string {
  return /^[A-Z]+-[A-F0-9]{16,}$/.test(reference) ? reference.slice(0, reference.indexOf('-') + 9) : reference;
}

/** A request's short code. Hovering shows the full code, and copying the short code copies the full one. */
export function TicketReference({ reference, className = '' }: Readonly<{ reference: string; className?: string }>) {
  const short = shortReference(reference);
  const copyFull = (event: React.ClipboardEvent) => {
    if (short === reference || window.getSelection()?.toString().trim() !== short) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', reference);
  };
  return <span title={reference} onCopy={copyFull} className={`mr-1.5 font-mono text-[12px] font-normal text-content-muted ${className}`}>{short}</span>;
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

/**
 * One request clock in words: "Overdue by 4d 15h" while it runs past its target,
 * "Late by 2h" once stopped past it, "Due in 3h" before it, "On time" when met.
 * The detail is the target, or how long a met clock took.
 */
export function clockStatus(metric: OperationsTicketSlaMetric): { text: string; detail: string | null; tone: Tone } {
  const { elapsedMinutes: elapsed, targetMinutes: target } = metric;
  const difference = elapsed !== null && target !== null ? compactDuration(Math.abs(elapsed - target)) : null;
  const targetText = target !== null ? `Target ${compactDuration(target)}` : null;
  switch (metric.state) {
    case 'breached': {
      const word = metric.stoppedAt === null ? 'Overdue' : 'Late';
      return { text: difference ? `${word} by ${difference}` : word, detail: targetText, tone: 'danger' };
    }
    case 'at_risk': return { text: difference ? `Due in ${difference}` : 'Due soon', detail: targetText, tone: 'warning' };
    case 'on_track': return { text: difference ? `Due in ${difference}` : 'On track', detail: targetText, tone: 'success' };
    case 'met': return { text: 'On time', detail: elapsed !== null && target !== null ? `Took ${compactDuration(elapsed)} of ${compactDuration(target)}` : targetText, tone: 'success' };
    default: return { text: 'No target', detail: null, tone: 'muted' };
  }
}

/**
 * One request clock: its state in words. The target (or how long a met clock took) shows underneath with
 * `showDetail`, and on hover otherwise, so a list does not repeat it on every row.
 */
export const SlaMetricCell: React.FC<{ metric: OperationsTicketSlaMetric; showDetail?: boolean }> = ({ metric, showDetail = false }) => {
  const clock = clockStatus(metric);
  return <div className="flex flex-col gap-0.5" title={showDetail ? undefined : clock.detail ?? undefined}>
    <StatusText tone={clock.tone}>{clock.text}</StatusText>
    {showDetail && clock.detail && <span className="pl-3 text-[12px] tabular-nums text-content-muted">{clock.detail}</span>}
  </div>;
};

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

export function priorityLabel(priority: TicketPriority): string {
  return priority === 'none' ? 'No priority' : priority.charAt(0).toUpperCase() + priority.slice(1);
}

/** The project a request belongs to, or null when it has none or its name only repeats the request's title. */
export function projectOf(ticket: Pick<OperationsTicket, 'projectName' | 'title'>): string | null {
  const project = ticket.projectName?.trim();
  if (!project || project.toLowerCase() === ticket.title.trim().toLowerCase()) return null;
  return project;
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
