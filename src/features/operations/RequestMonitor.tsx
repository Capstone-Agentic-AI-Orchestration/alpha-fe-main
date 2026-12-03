import { useMemo, useState } from 'react';
import type { OperationsTicket, TicketPriority } from '@/shared/types/operations';
import { Pager, pageOf, useFitRows } from './fitRows';
import { dateTime, isDueSoon, isLate, priorityLabel, SlaMetricCell, slaSourceLabel, waitingLabel } from './slaCells';

/**
 * Every client request and where it stands against its targets: the Requests
 * view. A row reads like its timeline: received, first reply, finished. It pages
 * to the window instead of scrolling.
 */

type Filter = 'open' | 'due_soon' | 'late' | 'client' | 'finished' | 'all';
const FILTERS: Array<{ id: Filter; label: string; keep: (ticket: OperationsTicket) => boolean }> = [
  { id: 'open', label: 'Open', keep: ticket => !ticket.closedAt },
  { id: 'due_soon', label: 'Due soon', keep: isDueSoon },
  { id: 'late', label: 'Late', keep: isLate },
  { id: 'client', label: 'Waiting on client', keep: ticket => !ticket.closedAt && ticket.waitingOn === 'client' },
  { id: 'finished', label: 'Finished', keep: ticket => Boolean(ticket.closedAt) },
  { id: 'all', label: 'All', keep: () => true },
];
const PRIORITIES: TicketPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
const control = 'rounded-lg border border-divider bg-canvas px-2 py-1 text-xs text-content outline-none focus:border-focus focus:ring-2 focus:ring-focus/20';
const ROW = 56;

/** "Received Dec 2 · First reply Dec 2 · Marked done Dec 3" */
function timeline(ticket: OperationsTicket): string {
  const steps = [`Received ${dateTime(ticket.startedAt)}`];
  if (ticket.firstResponseAt) steps.push(`First reply ${dateTime(ticket.firstResponseAt)}`);
  if (ticket.closedAt) steps.push(`${ticket.done ? 'Marked done' : 'Closed'} ${dateTime(ticket.closedAt)}`);
  return steps.join(' · ');
}

export function RequestMonitor({ tickets, showWorkspace, canManage, onPriorityChange }: Readonly<{
  tickets: OperationsTicket[]; showWorkspace: boolean; canManage: boolean;
  onPriorityChange: (ticketId: string, priority: TicketPriority) => void;
}>) {
  const [filter, setFilter] = useState<Filter>('open');
  const [page, setPage] = useState(0);
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 34 });
  const counts = useMemo(() => new Map(FILTERS.map(item => [item.id, tickets.filter(item.keep).length])), [tickets]);
  const matching = tickets.filter(FILTERS.find(item => item.id === filter)!.keep);
  const shown = pageOf(matching, page, rows);
  return <section aria-labelledby="requests-heading" className="flex flex-col fit:min-h-0 fit:flex-1">
    <h2 id="requests-heading" className="text-sm font-semibold text-content">Client requests</h2>
    <p className="mt-1 text-[11px] text-content-muted">Every request against its reply and finish targets. Time waiting on the client is not counted.
      {' '}Late means a target was missed (an SLA breach); due soon means 80% of the time is used.</p>
    <div role="group" aria-label="Show requests" className="mt-3 flex shrink-0 flex-wrap gap-1.5">
      {FILTERS.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setPage(0); }}
        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${filter === item.id ? 'border-transparent bg-selected text-selected-content' : 'border-divider text-content-secondary hover:bg-surface-high'}`}>
        {item.label} <span className="tabular-nums opacity-70">{counts.get(item.id)}</span></button>)}
    </div>
    <div ref={box} className="mt-3 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      <table className="w-full min-w-[860px] text-left text-xs">
        <thead className="text-[10.5px] text-content-muted">
          <tr className="h-[34px] border-b border-divider">
            <th className="pr-3 font-medium">Request</th><th className="pr-3 font-medium">Project</th>
            <th className="pr-3 font-medium">Priority</th><th className="pr-3 font-medium">Waiting on</th>
            <th className="pr-3 font-medium">First reply</th><th className="font-medium">Finish</th>
          </tr>
        </thead>
        <tbody>
          {shown.visible.map(ticket => <tr key={ticket.id} className="h-14 border-b border-divider last:border-0">
            <td className="max-w-[340px] pr-3">
              <div className="truncate font-medium text-content"><span className="mr-1.5 font-mono text-[11px] text-content-secondary">{ticket.reference}</span>{ticket.title}</div>
              <div className="mt-0.5 truncate text-[10.5px] text-content-muted">{timeline(ticket)}</div>
            </td>
            <td className="max-w-[180px] pr-3 text-content-secondary"><div className="truncate">{ticket.projectName ?? '—'}</div>
              {showWorkspace && ticket.workspaceName && <div className="truncate text-[10.5px] text-content-muted">{ticket.workspaceName}</div>}</td>
            <td className="pr-3">
              {canManage
                ? <select aria-label={`Priority for ${ticket.reference}`} className={control} value={ticket.priority}
                  onChange={event => onPriorityChange(ticket.id, event.target.value as TicketPriority)}>
                  {PRIORITIES.map(priority => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
                </select>
                : <span className="text-content-secondary">{priorityLabel(ticket.priority)}</span>}
              <div className="mt-0.5 text-[10.5px] text-content-muted">Targets: {slaSourceLabel(ticket)}</div>
            </td>
            <td className="pr-3 text-content-secondary">{waitingLabel(ticket)}</td>
            <td className="pr-3"><SlaMetricCell metric={ticket.response} /></td>
            <td><SlaMetricCell metric={ticket.resolution} /></td>
          </tr>)}
        </tbody>
      </table>
      {!matching.length && <p className="py-6 text-xs text-content-muted">No requests here.</p>}
    </div>
    <Pager page={shown.page} pages={shown.pages} size={rows} total={matching.length} noun="requests" onPage={setPage} />
  </section>;
}
