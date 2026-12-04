import { useMemo, useState } from 'react';
import type { OperationsTicket, TicketPriority } from '@/shared/types/operations';
import { Pager, pageOf, useFitRows } from './fitRows';
import { ownerLabel } from './RequestDetail';
import { dateTime, isDueSoon, isLate, priorityLabel, projectOf, SlaMetricCell, slaSourceLabel, TicketReference } from './slaCells';
import { headRow, row, SectionTitle, Segmented, table, th, type Tone } from './ui';

/**
 * Every client request and where it stands against its targets: the Requests
 * view. A row names the request, its project (unless the title already says it)
 * and its timeline, then who owns it, its priority and both clocks. Clicking a
 * request opens it in full. It pages to the window instead of scrolling.
 */

export type RequestFilter = 'open' | 'due_soon' | 'late' | 'client' | 'finished' | 'all';
/** Late and due soon list open requests only: a finished request that was late stays under Finished, marked late. */
const FILTERS: Array<{ id: RequestFilter; label: string; tone?: Tone; keep: (ticket: OperationsTicket) => boolean }> = [
  { id: 'open', label: 'Open', keep: ticket => !ticket.closedAt },
  { id: 'late', label: 'Late', tone: 'danger', keep: ticket => !ticket.closedAt && isLate(ticket) },
  { id: 'due_soon', label: 'Due soon', tone: 'warning', keep: ticket => !ticket.closedAt && isDueSoon(ticket) },
  { id: 'client', label: 'Waiting on client', keep: ticket => !ticket.closedAt && ticket.waitingOn === 'client' },
  { id: 'finished', label: 'Finished', keep: ticket => Boolean(ticket.closedAt) },
  { id: 'all', label: 'All', keep: () => true },
];
const PRIORITIES: TicketPriority[] = ['urgent', 'high', 'medium', 'low', 'none'];
// Borderless until hovered or focused, so a column of selects reads as text.
const prioritySelect = 'h-7 rounded-md border border-transparent bg-transparent px-1.5 -ml-1.5 text-xs text-content outline-none transition-colors hover:border-divider focus:border-focus focus:ring-2 focus:ring-focus/20';
const ROW = 56;

/**
 * Why a request's priority is fixed, or null when it can change. Its targets come from its priority, so a
 * finished request, or one that already missed a target, keeps the priority it was measured with.
 */
export function priorityLocked(ticket: OperationsTicket): string | null {
  if (ticket.closedAt || ticket.done) return 'Finished, so its priority stays as it was measured.';
  if (ticket.response.state === 'breached' || ticket.resolution.state === 'breached') return 'Already missed a target, so its priority stays as it was measured.';
  return null;
}

/** "Shop · Waiting on the client (timer paused) · Received Dec 2 · First reply Dec 2 · Marked done Dec 3" */
function context(ticket: OperationsTicket, showWorkspace: boolean): string {
  const steps = [
    ticket.projectName ? projectOf(ticket) : 'No project',
    showWorkspace ? ticket.workspaceName : null,
    !ticket.closedAt && ticket.waitingOn === 'client' ? 'Waiting on the client (timer paused)' : null,
    `Received ${dateTime(ticket.startedAt)}`,
  ].filter((step): step is string => Boolean(step));
  if (ticket.firstResponseAt) steps.push(`First reply ${dateTime(ticket.firstResponseAt)}`);
  if (ticket.closedAt) steps.push(`${ticket.done ? 'Marked done' : 'Closed'} ${dateTime(ticket.closedAt)}`);
  return steps.join(' · ');
}

export function RequestMonitor({ tickets, showWorkspace, canManage, onPriorityChange, onOpen, filter, onFilter }: Readonly<{
  tickets: OperationsTicket[]; showWorkspace: boolean; canManage: boolean;
  onPriorityChange: (ticketId: string, priority: TicketPriority) => void;
  /** Opens a request in full. */
  onOpen: (ticketId: string) => void;
  /** The list shown, held by the Operations Center so Today can open Requests on Late or Due soon. */
  filter: RequestFilter; onFilter: (filter: RequestFilter) => void;
}>) {
  const [page, setPage] = useState(0);
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 36 });
  const counts = useMemo(() => new Map(FILTERS.map(item => [item.id, tickets.filter(item.keep).length])), [tickets]);
  const matching = tickets.filter(FILTERS.find(item => item.id === filter)!.keep);
  const shown = pageOf(matching, page, rows);
  return <section aria-labelledby="requests-heading" className="flex flex-col fit:min-h-0 fit:flex-1">
    <SectionTitle id="requests-heading" title="Client requests"
      description="Each request against its reply and finish targets. Time waiting on the client is not counted. Late means an open request missed a target (an SLA breach); due soon means 80% of the time is used." />
    <div className="mt-3">
      <Segmented label="Show requests" value={filter} onChange={id => { onFilter(id); setPage(0); }}
        options={FILTERS.map(item => ({ id: item.id, label: item.label, count: counts.get(item.id) ?? 0, tone: item.tone }))} />
    </div>
    <div ref={box} className="mt-1 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      <table className={`${table} min-w-[820px]`}>
        <thead><tr className={headRow}>
          <th className={th}>Request</th><th className={th}>Project manager</th><th className={th}>Priority</th><th className={th}>First reply</th><th className={th}>Finish</th>
        </tr></thead>
        <tbody>
          {shown.visible.map(ticket => <tr key={ticket.id} className={`${row} h-14 cursor-pointer transition-colors hover:bg-surface-high/40`} onClick={() => onOpen(ticket.id)}>
            <td className="max-w-[480px] pr-4">
              <button type="button" onClick={event => { event.stopPropagation(); onOpen(ticket.id); }}
                className="block max-w-full truncate text-left font-medium text-content hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                <TicketReference reference={ticket.reference} />{ticket.title}</button>
              <div className="mt-0.5 truncate text-[11px] text-content-muted">{context(ticket, showWorkspace)}</div>
            </td>
            <td className="max-w-[160px] truncate pr-4 text-content-secondary">{ownerLabel(ticket.ownerLogin)}</td>
            <td className="pr-4" onClick={event => event.stopPropagation()}>
              {canManage && !priorityLocked(ticket)
                ? <select aria-label={`Priority for ${ticket.title}`} className={prioritySelect} value={ticket.priority}
                  onChange={event => onPriorityChange(ticket.id, event.target.value as TicketPriority)}>
                  {PRIORITIES.map(priority => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
                </select>
                : <span className="text-content" title={canManage ? priorityLocked(ticket) ?? undefined : undefined}>{priorityLabel(ticket.priority)}</span>}
              {ticket.slaSource === 'contract' && <div className="text-[11px] text-content-muted">Targets: {slaSourceLabel(ticket)}</div>}
            </td>
            <td className="pr-4"><SlaMetricCell metric={ticket.response} /></td>
            <td><SlaMetricCell metric={ticket.resolution} /></td>
          </tr>)}
        </tbody>
      </table>
      {!matching.length && <p className="py-6 text-xs text-content-muted">No requests here.</p>}
    </div>
    <Pager page={shown.page} pages={shown.pages} size={rows} total={matching.length} noun="requests" onPage={setPage} />
  </section>;
}
