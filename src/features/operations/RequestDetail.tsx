import { useEffect, useState } from 'react';
import { Modal } from '@/shared/components/Modal';
import type { OperationsTicket, OperationsTicketMessage } from '@/shared/types/operations';
import { useOperationsApi } from './operationsApi';
import { dateTime, priorityLabel, SlaMetricCell, slaSourceLabel } from './slaCells';

/**
 * One request in full, for the admin: where it stands against its targets, who
 * owns it, and the messages its client can see. The messages are read-only;
 * replies come from the project manager, and their internal notes stay private.
 */

/** "@mara-santos", or a plain note when the project has no recorded project manager. */
export const ownerLabel = (login: string | null | undefined) => (login ? `@${login}` : 'No project manager recorded');

/** Who the request waits on, in words. */
function waitingOn(ticket: OperationsTicket): string {
  if (ticket.closedAt) return 'Finished';
  return ticket.waitingOn === 'client' ? 'The client (timer paused)' : 'Your team';
}

function Fact({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return <div className="min-w-0"><dt className="text-[12px] text-content-muted">{label}</dt><dd className="mt-0.5 truncate text-[14px] text-content">{children}</dd></div>;
}

function Messages({ ticketId }: Readonly<{ ticketId: string }>) {
  const api = useOperationsApi();
  const [messages, setMessages] = useState<OperationsTicketMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setMessages(null);
    setError(null);
    api.getTicketMessages(ticketId)
      .then(result => { if (current) setMessages(result.messages); })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { current = false; };
  }, [api, ticketId]);

  if (error) return <p className="text-[14px] text-status-danger">The messages could not be loaded: {error}</p>;
  if (!messages) return <p className="text-[14px] text-content-muted">Loading messages…</p>;
  if (!messages.length) return <p className="text-[14px] text-content-muted">No messages on this request yet.</p>;
  return <ol className="space-y-3">{messages.map(message => {
    const fromClient = message.authorKind === 'client';
    return <li key={message.id} className={`max-w-[85%] rounded-md border border-divider px-3 py-2 ${fromClient ? '' : 'ml-auto bg-surface-high/50'}`}>
      <div className="flex items-baseline justify-between gap-3 text-[12px] text-content-muted">
        <span className="font-medium text-content-secondary">{fromClient ? 'Client' : 'Project manager'}</span><span>{dateTime(message.createdAt)}</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-[14px] text-content">{message.body}</p>
    </li>;
  })}</ol>;
}

export function RequestDetail({ ticket, showWorkspace, onClose }: Readonly<{ ticket: OperationsTicket | null; showWorkspace: boolean; onClose: () => void }>) {
  return <Modal isOpen={ticket !== null} onClose={onClose} maxWidth="max-w-2xl" title={ticket?.title ?? 'Request'} subtitle={ticket?.reference}>
    {ticket && <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Fact label="Project">{ticket.projectName ?? 'No project'}{showWorkspace && ticket.workspaceName ? ` · ${ticket.workspaceName}` : ''}</Fact>
        <Fact label="Project manager">{ownerLabel(ticket.ownerLogin)}</Fact>
        <Fact label="Waiting on">{waitingOn(ticket)}</Fact>
        <Fact label="Received">{dateTime(ticket.startedAt)}</Fact>
        <Fact label="Priority">{priorityLabel(ticket.priority)} · {slaSourceLabel(ticket)}</Fact>
        <Fact label={ticket.done ? 'Marked done' : 'Closed'}>{ticket.closedAt ? dateTime(ticket.closedAt) : 'Not yet'}</Fact>
      </dl>
      <div className="grid grid-cols-2 gap-6 border-y border-divider py-3">
        <div><div className="mb-1 text-[12px] text-content-muted">First reply</div><SlaMetricCell metric={ticket.response} showDetail /></div>
        <div><div className="mb-1 text-[12px] text-content-muted">Finish</div><SlaMetricCell metric={ticket.resolution} showDetail /></div>
      </div>
      <section aria-labelledby="request-messages">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="request-messages" className="text-[14px] font-semibold text-content">Messages with the client</h3>
          <span className="text-[12px] text-content-muted">Read-only. {ticket.ownerLogin ? `Replies come from ${ownerLabel(ticket.ownerLogin)}.` : 'Replies come from the project manager.'}</span>
        </div>
        <Messages ticketId={ticket.id} />
      </section>
    </div>}
  </Modal>;
}
