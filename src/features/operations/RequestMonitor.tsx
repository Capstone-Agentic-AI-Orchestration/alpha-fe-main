import { Fragment, useMemo, useState } from 'react';
import type { OperationsTicket, TicketPriority } from '@/shared/types/operations';
import { Pager, pageOf, useFitRows } from './fitRows';
import { ownerLabel } from './RequestDetail';
import { dateTime, isDueSoon, isLate, priorityLabel, projectOf, SlaMetricCell, slaSourceLabel, TicketReference } from './slaCells';
import { headRow, linkButton, row, Segmented, table, th, type Tone } from './ui';

/**
 * Every client request and where it stands against its targets: the Requests
 * view. A row names the request, its project (unless the title already says it)
 * and its timeline, then who owns it, its priority and both clocks. Clicking a
 * request opens it in full. When requests are late it starts grouped by project
 * manager, the person the admin follows up with; as one list it pages to the
 * window instead of scrolling.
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
const prioritySelect = 'h-8 rounded-md border border-transparent bg-transparent px-1.5 -ml-1.5 text-[14px] text-content outline-none transition-colors hover:border-divider focus:border-focus focus:ring-2 focus:ring-focus/20';
const ROW = 64;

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

type Layout = 'owner' | 'list';
const ownerKey = (ticket: OperationsTicket) => ticket.ownerLogin ?? null;

/** Requests by project manager: most late first, then most open; requests with no project manager last. */
export function byOwner(tickets: OperationsTicket[]): Array<{ owner: string | null; tickets: OperationsTicket[]; late: number }> {
  const groups = new Map<string | null, OperationsTicket[]>();
  for (const ticket of tickets) groups.set(ownerKey(ticket), [...(groups.get(ownerKey(ticket)) ?? []), ticket]);
  return [...groups.entries()].map(([owner, items]) => ({ owner, tickets: items, late: items.filter(item => !item.closedAt && isLate(item)).length }))
    .sort((a, b) => Number(a.owner === null) - Number(b.owner === null) || b.late - a.late || b.tickets.length - a.tickets.length);
}

function RequestRow({ ticket, showWorkspace, showOwner, canManage, onOpen, onPriorityChange }: Readonly<{
  ticket: OperationsTicket; showWorkspace: boolean; canManage: boolean;
  /** The project manager column, left out when the rows sit under their project manager's heading. */
  showOwner: boolean;
  onOpen: (ticketId: string) => void; onPriorityChange: (ticketId: string, priority: TicketPriority) => void;
}>) {
  return <tr className={`${row} h-16 cursor-pointer transition-colors hover:bg-surface-high/40`} onClick={() => onOpen(ticket.id)}>
    <td className="max-w-[480px] pr-4">
      <button type="button" onClick={event => { event.stopPropagation(); onOpen(ticket.id); }}
        className="block max-w-full truncate text-left font-medium text-content hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <TicketReference reference={ticket.reference} />{ticket.title}</button>
      <div className="mt-0.5 truncate text-[12px] text-content-muted">{context(ticket, showWorkspace)}</div>
    </td>
    {showOwner && <td className="max-w-[180px] truncate pr-4 text-content-secondary">{ownerLabel(ticket.ownerLogin)}</td>}
    <td className="pr-4" onClick={event => event.stopPropagation()}>
      {canManage && !priorityLocked(ticket)
        ? <select aria-label={`Priority for ${ticket.title}`} className={prioritySelect} value={ticket.priority}
          onChange={event => onPriorityChange(ticket.id, event.target.value as TicketPriority)}>
          {PRIORITIES.map(priority => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
        </select>
        : <span className="text-content" title={canManage ? priorityLocked(ticket) ?? undefined : undefined}>{priorityLabel(ticket.priority)}</span>}
      {ticket.slaSource === 'contract' && <div className="text-[12px] text-content-muted">Targets: {slaSourceLabel(ticket)}</div>}
    </td>
    <td className="pr-4"><SlaMetricCell metric={ticket.response} /></td>
    <td><SlaMetricCell metric={ticket.resolution} /></td>
  </tr>;
}

export function RequestMonitor({ tickets, showWorkspace, canManage, onPriorityChange, onOpen, filter, onFilter, owner, onClearOwner }: Readonly<{
  tickets: OperationsTicket[]; showWorkspace: boolean; canManage: boolean;
  onPriorityChange: (ticketId: string, priority: TicketPriority) => void;
  /** Opens a request in full. */
  onOpen: (ticketId: string) => void;
  /** The list shown, held by the Operations Center so Today can open Requests on Late or Due soon. */
  filter: RequestFilter; onFilter: (filter: RequestFilter) => void;
  /** One project manager's requests only (null: those with none); undefined shows everyone's. */
  owner?: string | null; onClearOwner: () => void;
}>) {
  const [page, setPage] = useState(0);
  const [layout, setLayout] = useState<Layout>(() => (tickets.some(ticket => !ticket.closedAt && isLate(ticket)) ? 'owner' : 'list'));
  const [box, rows] = useFitRows<HTMLDivElement>(ROW, { reserved: 40 });
  const mine = owner === undefined ? tickets : tickets.filter(ticket => ownerKey(ticket) === owner);
  const counts = useMemo(() => new Map(FILTERS.map(item => [item.id, mine.filter(item.keep).length])), [mine]);
  const matching = mine.filter(FILTERS.find(item => item.id === filter)!.keep);
  const grouped = layout === 'owner' && owner === undefined;
  const shown = pageOf(matching, page, rows);
  const rowProps = { showWorkspace, canManage, onOpen, onPriorityChange, showOwner: !grouped };
  return <section aria-label="Client requests" className="flex flex-col fit:min-h-0 fit:flex-1">
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <Segmented label="Show requests" value={filter} onChange={id => { onFilter(id); setPage(0); }}
        options={FILTERS.map(item => ({ id: item.id, label: item.label, count: counts.get(item.id) ?? 0, tone: item.tone }))} />
      {owner === undefined && <Segmented label="Arrange requests" value={layout} onChange={setLayout}
        options={[{ id: 'owner', label: 'By project manager' }, { id: 'list', label: 'One list' }]} />}
    </div>
    <p className="mt-2 text-[12px] text-content-muted">
      {owner !== undefined && <><span className="text-content-secondary">Showing {owner ? `${ownerLabel(owner)}'s requests` : 'requests with no project manager'}.</span>{' '}
        <button type="button" className={linkButton} onClick={onClearOwner}>Show everyone's</button>{' · '}</>}
      Late means an open request missed its reply or finish target; due soon means 80% of the time is used. Time waiting on the client is not counted.
    </p>
    <div ref={box} className={`mt-1 overflow-x-auto fit:min-h-0 fit:flex-1 ${grouped ? 'overflow-y-auto' : 'overflow-y-hidden'}`}>
      <table className={`${table} min-w-[860px]`}>
        <thead><tr className={headRow}>
          <th className={th}>Request</th>{!grouped && <th className={th}>Project manager</th>}<th className={th}>Priority</th><th className={th}>First reply</th><th className={th}>Finish</th>
        </tr></thead>
        <tbody>
          {grouped
            ? byOwner(matching).map(group => <Fragment key={group.owner ?? 'none'}>
              <tr className="border-b border-divider bg-surface-high/30">
                <td colSpan={4} className="px-2 py-2.5">
                  <span className="text-[16px] font-semibold text-content">{group.owner ? ownerLabel(group.owner) : 'No project manager'}</span>
                  <span className="ml-3 text-[14px] text-content-muted">{group.tickets.length} {group.tickets.length === 1 ? 'request' : 'requests'}</span>
                  {group.late > 0 && <span className="ml-2 text-[14px] text-status-danger">· {group.late} late</span>}
                </td>
              </tr>
              {group.tickets.map(ticket => <RequestRow key={ticket.id} ticket={ticket} {...rowProps} />)}
            </Fragment>)
            : shown.visible.map(ticket => <RequestRow key={ticket.id} ticket={ticket} {...rowProps} />)}
        </tbody>
      </table>
      {!matching.length && <p className="py-6 text-[14px] text-content-muted">No requests here.</p>}
    </div>
    {!grouped && <Pager page={shown.page} pages={shown.pages} size={rows} total={matching.length} noun="requests" onPage={setPage} />}
  </section>;
}
