import { useMemo, useState } from 'react';
import type { OperationsTicket, TicketPriority } from '@/shared/types/operations';
import { Pager, pageOf, useFitRows } from './fitRows';
import { dateTime, isDueSoon, isLate, priorityLabel, SlaMetricCell, slaSourceLabel, waitingLabel } from './slaCells';
import { headRow, row, SectionTitle, Segmented, table, th, type Tone } from './ui';

/**
 * Every client request and where it stands against its targets: the Requests
 * view. A row reads like its timeline: received, first reply, finished. It pages
 * to the window instead of scrolling.
 */

type Filter = 'open' | 'due_soon' | 'late' | 'client' | 'finished' | 'all';
const FILTERS: Array<{ id: Filter; label: string; tone?: Tone; keep: (ticket: OperationsTicket) => boolean }> = [
  { id: 'open', label: 'Open', keep: ticket => !ticket.closedAt },
  { id: 'late', label: 'Late', tone: 'danger', keep: isLate },
  { id: 'due_soon', label: 'Due soon', tone: 'warning', keep: isDueSoon },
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
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 36 });
  const counts = useMemo(() => new Map(FILTERS.map(item => [item.id, tickets.filter(item.keep).length])), [tickets]);
  const matching = tickets.filter(FILTERS.find(item => item.id === filter)!.keep);
  const shown = pageOf(matching, page, rows);
  return <section aria-labelledby="requests-heading" className="flex flex-col fit:min-h-0 fit:flex-1">
    <SectionTitle id="requests-heading" title="Client requests"
      description="Each request against its reply and finish targets. Time waiting on the client is not counted. Late means a target was missed (an SLA breach); due soon means 80% of the time is used." />
    <div className="mt-3">
      <Segmented label="Show requests" value={filter} onChange={id => { setFilter(id); setPage(0); }}
        options={FILTERS.map(item => ({ id: item.id, label: item.label, count: counts.get(item.id) ?? 0, tone: item.tone }))} />
    </div>
    <div ref={box} className="mt-1 overflow-x-auto overflow-y-hidden fit:min-h-0 fit:flex-1">
      <table className={`${table} min-w-[860px]`}>
        <thead><tr className={headRow}>
          <th className={th}>Request</th><th className={th}>Project</th><th className={th}>Priority</th>
          <th className={th}>Waiting on</th><th className={th}>First reply</th><th className={th}>Finish</th>
        </tr></thead>
        <tbody>
          {shown.visible.map(ticket => <tr key={ticket.id} className={`${row} h-14`}>
            <td className="max-w-[360px] pr-4">
              <div className="truncate font-medium text-content"><span className="mr-1.5 font-mono text-[11px] font-normal text-content-muted">{ticket.reference}</span>{ticket.title}</div>
              <div className="mt-0.5 truncate text-[11px] text-content-muted">{timeline(ticket)}</div>
            </td>
            <td className="max-w-[200px] pr-4 text-content-secondary"><div className="truncate">{ticket.projectName ?? '—'}</div>
              {showWorkspace && ticket.workspaceName && <div className="truncate text-[11px] text-content-muted">{ticket.workspaceName}</div>}</td>
            <td className="pr-4">
              {canManage && !priorityLocked(ticket)
                ? <select aria-label={`Priority for ${ticket.reference}`} className={prioritySelect} value={ticket.priority}
                  onChange={event => onPriorityChange(ticket.id, event.target.value as TicketPriority)}>
                  {PRIORITIES.map(priority => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
                </select>
                : <span className="text-content" title={canManage ? priorityLocked(ticket) ?? undefined : undefined}>{priorityLabel(ticket.priority)}</span>}
              <div className="text-[11px] text-content-muted">Targets: {slaSourceLabel(ticket)}</div>
            </td>
            <td className="pr-4 text-content-secondary">{waitingLabel(ticket)}</td>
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
