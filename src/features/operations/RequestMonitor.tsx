import { useMemo, useState } from 'react';
import type { OperationsTicket, TicketPriority } from '@/shared/types/operations';
import { dateTime, SlaMetricCell, slaSourceLabel } from './slaCells';

/**
 * Every client request and where it stands against its targets: the request
 * monitor on the Service levels view. A row reads like its timeline: received,
 * first reply, resolved.
 */

type Filter = 'open' | 'at_risk' | 'breached' | 'client' | 'resolved' | 'all';
const atRisk = (ticket: OperationsTicket) => ticket.response.state === 'at_risk' || ticket.resolution.state === 'at_risk';
const breached = (ticket: OperationsTicket) => ticket.response.state === 'breached' || ticket.resolution.state === 'breached';
const FILTERS: Array<{ id: Filter; label: string; keep: (ticket: OperationsTicket) => boolean }> = [
  { id: 'open', label: 'Open', keep: ticket => !ticket.closedAt },
  { id: 'at_risk', label: 'At risk', keep: atRisk },
  { id: 'breached', label: 'Breached', keep: breached },
  { id: 'client', label: 'Waiting on client', keep: ticket => ticket.waitingOn === 'client' },
  { id: 'resolved', label: 'Resolved', keep: ticket => Boolean(ticket.closedAt) },
  { id: 'all', label: 'All', keep: () => true },
];
const PRIORITIES: TicketPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
const control = 'rounded-lg border border-divider bg-canvas px-2 py-1.5 text-xs capitalize text-content outline-none focus:border-focus focus:ring-2 focus:ring-focus/20';

/** "Received Dec 2 · First reply Dec 2 · Done Dec 3" */
function timeline(ticket: OperationsTicket): string {
  const steps = [`Received ${dateTime(ticket.startedAt)}`];
  if (ticket.firstResponseAt) steps.push(`First reply ${dateTime(ticket.firstResponseAt)}`);
  if (ticket.closedAt) steps.push(`${ticket.done ? 'Marked done' : 'Closed'} ${dateTime(ticket.closedAt)}`);
  return steps.join(' · ');
}

function waitingLabel(ticket: OperationsTicket): string {
  if (ticket.closedAt) return 'Resolved';
  return ticket.waitingOn === 'client' ? 'Client · clock paused' : 'Team';
}

export function RequestMonitor({ tickets, showWorkspace, canManage, onPriorityChange }: Readonly<{
  tickets: OperationsTicket[]; showWorkspace: boolean; canManage: boolean;
  onPriorityChange: (ticketId: string, priority: TicketPriority) => void;
}>) {
  const [filter, setFilter] = useState<Filter>('open');
  const counts = useMemo(() => new Map(FILTERS.map(item => [item.id, tickets.filter(item.keep).length])), [tickets]);
  const shown = tickets.filter(FILTERS.find(item => item.id === filter)!.keep);
  return <section aria-labelledby="requests-heading">
    <h2 id="requests-heading" className="text-sm font-semibold text-content">Client requests</h2>
    <p className="mt-1 text-[11px] text-content-muted">Every request against its reply and finish targets. Time waiting on the client is not counted.</p>
    <div role="group" aria-label="Show requests" className="mt-3 flex flex-wrap gap-1.5">
      {FILTERS.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}
        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${filter === item.id ? 'border-transparent bg-selected text-selected-content' : 'border-divider text-content-secondary hover:bg-surface-high'}`}>
        {item.label} <span className="tabular-nums opacity-70">{counts.get(item.id)}</span></button>)}
    </div>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[860px] text-left text-xs">
        <thead className="text-[10.5px] text-content-muted">
          <tr className="border-b border-divider">
            <th className="py-2 pr-3 font-medium">Request</th><th className="py-2 pr-3 font-medium">Project</th>
            <th className="py-2 pr-3 font-medium">Priority</th><th className="py-2 pr-3 font-medium">Waiting on</th>
            <th className="py-2 pr-3 font-medium">First reply</th><th className="py-2 font-medium">Resolution</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(ticket => <tr key={ticket.id} className="border-b border-divider align-top last:border-0">
            <td className="py-2.5 pr-3">
              <div className="font-medium text-content"><span className="mr-1.5 font-mono text-[11px] text-content-secondary">{ticket.reference}</span>{ticket.title}</div>
              <div className="mt-0.5 text-[10.5px] text-content-muted">{timeline(ticket)}</div>
            </td>
            <td className="py-2.5 pr-3 text-content-secondary">{ticket.projectName ?? '—'}
              {showWorkspace && ticket.workspaceName && <div className="text-[10.5px] text-content-muted">{ticket.workspaceName}</div>}</td>
            <td className="py-2.5 pr-3">
              {canManage
                ? <select aria-label={`Priority for ${ticket.reference}`} className={control} value={ticket.priority}
                  onChange={event => onPriorityChange(ticket.id, event.target.value as TicketPriority)}>
                  {PRIORITIES.map(priority => <option key={priority} value={priority}>{priority === 'none' ? 'unset' : priority}</option>)}
                </select>
                : <span className="capitalize text-content-secondary">{ticket.priority === 'none' ? 'unset' : ticket.priority}</span>}
              <div className="mt-1 text-[10.5px] text-content-muted">{slaSourceLabel(ticket)}</div>
            </td>
            <td className="py-2.5 pr-3 text-content-secondary">{waitingLabel(ticket)}</td>
            <td className="py-2.5 pr-3"><SlaMetricCell state={ticket.response.state} elapsed={ticket.response.elapsedMinutes} target={ticket.response.targetMinutes} /></td>
            <td className="py-2.5"><SlaMetricCell state={ticket.resolution.state} elapsed={ticket.resolution.elapsedMinutes} target={ticket.resolution.targetMinutes} /></td>
          </tr>)}
        </tbody>
      </table>
      {!shown.length && <p className="py-6 text-xs text-content-muted">No requests here.</p>}
    </div>
  </section>;
}
