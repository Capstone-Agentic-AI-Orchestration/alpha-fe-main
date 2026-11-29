import './pmTickets.css';
import { PmQueueSelect } from './PmQueueSelect';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, Copy, FolderPlus, Inbox, Rocket, Mail, MessageSquare, PanelLeftClose, PanelLeftOpen, Pencil, RefreshCw, Search, Send, UserRound, XCircle } from 'lucide-react';
import { acceptOutcome, emailConfirmed, handledOutcome, inquiryContact, inquiryFor, inquiryKind, inquiryStatus, shortReference } from './inquiryPresentation';
import { Button } from '@/shared/components/ui/button';
import { Skeleton, SkeletonRegion } from '@/shared/components/ui/skeleton';
import { ApiRequestError } from '@/shared/services/apiService';
import { pmTicketApi, type PmCentralIntakeItem, type PmIntakeProjectChoice, type PmIntakeProjectStart, type PmTicketInvitationReceipt } from './pmApi';
import { secondary } from './ticketUi';
import { InviteClientOption } from './InviteClientOption';
import { InquiryEmailEditor } from './InquiryEmailEditor';
import { inviteClientToPortal, inviteOutcomeText } from './clientInvite';

interface CentralIntakeApi {
  listCentralIntakes(after?: string | null, filter?: 'pending' | 'handled'): ReturnType<typeof pmTicketApi.listCentralIntakes>;
  acceptCentralIntake(intakeId: string, operationId: string): ReturnType<typeof pmTicketApi.acceptCentralIntake>;
  clarifyCentralIntake?(intakeId: string, operationId: string, body: string): ReturnType<typeof pmTicketApi.clarifyCentralIntake>;
  declineCentralIntake(intakeId: string, operationId: string, reason?: string | null): ReturnType<typeof pmTicketApi.declineCentralIntake>;
  startProjectFromIntake?(intakeId: string, operationId: string, project: PmIntakeProjectChoice, clientVisible: boolean): ReturnType<typeof pmTicketApi.startProjectFromIntake>;
  correctCentralIntakeEmail?(intakeId: string, email: string): ReturnType<typeof pmTicketApi.correctCentralIntakeEmail>;
}

/** Invite the sender of an accepted website inquiry from the inbox, e.g. after fixing their email. */
const inviteFromInbox = (ticketId: string) => inviteClientToPortal(pmTicketApi, ticketId);

function inviteError(error: unknown): string {
  if (error instanceof ApiRequestError && (error.status === 409 || error.status === 503) && error.message) return error.message;
  return 'The invitation could not be sent. Check your connection and try again.';
}

function friendlyError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Your sign-in expired. Sign in again to review shared intake.';
    if (error.status === 403) return 'You need PM access in the selected workspace to review or route intake items.';
    if (error.status === 404) return 'This item is no longer available. Refresh the inbox.';
    if (error.status === 409) {
      if (error.code === 'client_access_unavailable') return 'Client access is not enabled for this workspace. Enable client access, then try again.';
      if (error.code === 'central_intake_operation_conflict') return 'The question could not be retried with different text. Refresh the inbox before sending another.';
      return 'This proposal changed while you were reviewing it. Refresh the inbox and check its current status.';
    }
    if (error.status === 429) return 'There were too many requests. Wait a moment, then refresh.';
    if (error.status !== null && error.status >= 500) return 'The shared inquiry service is temporarily unavailable.';
  }
  return 'Could not complete that action. Check your connection and refresh the inbox.';
}

/** The "Add to existing project" picker's value for opening the request with no project yet. */
const REQUEST_ONLY = '__request_only__';

function existingButtonLabel(busy: boolean, choice: string): string {
  if (busy) return 'Adding…';
  return choice === REQUEST_ONLY ? 'Open request' : 'Add to project';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Date unavailable';
}

function formatCompactDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Date unavailable';
}

// eslint-disable-next-line sonarjs/cognitive-complexity -- existing inbox; this change adds the initial selection and moves display rules into inquiryPresentation
export function PmCentralIntakeInbox({ workspaceName, workspaceId, workspaceCanReview, onAccepted, api = pmTicketApi, refreshToken, initialSelection = null,
  onStartNewProject, projects = [], onProjectStarted, onOpenTicket, onOpenProject, sendInvitation = inviteFromInbox }: {
  workspaceName: string | null;
  workspaceId: string | null;
  workspaceCanReview: boolean;
  /** Called with the new request's reference and id, so the page can open it. */
  onAccepted: (reference: string, ticketId: string) => void;
  api?: CentralIntakeApi;
  /** Reload after a project or client invitation is created by the page. */
  refreshToken?: number;
  /** Open this inquiry once it loads, e.g. from a client's Proposals tab. */
  initialSelection?: { id: string; view: 'pending' | 'handled' } | null;
  /** Open the new-project form for this inquiry. Without it, only "Add to existing project" is offered. */
  onStartNewProject?: (item: PmCentralIntakeItem) => void;
  /** This workspace's projects, to add an inquiry to one. */
  projects?: readonly { id: string; name: string; key: string }[];
  /** An inquiry became a request in a project; `invite` asks the page to invite its sender to the client portal. */
  onProjectStarted?: (result: PmIntakeProjectStart, item: PmCentralIntakeItem, invite: boolean) => void;
  /** Open what a handled inquiry became. */
  onOpenTicket?: (ticketId: string, reference?: string) => void;
  onOpenProject?: (projectId: string) => void;
  /** Invite an accepted website inquiry's sender to the client portal. */
  sendInvitation?: (ticketId: string) => Promise<PmTicketInvitationReceipt>;
}) {
  const [items, setItems] = useState<PmCentralIntakeItem[]>([]);
  const [filter, setFilter] = useState<'pending' | 'handled'>(initialSelection?.view ?? 'pending');
  const pendingSelection = useRef<string | null>(initialSelection?.id ?? null);
  const loadGeneration = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [clarificationDraft, setClarificationDraft] = useState('');
  const [sendingClarification, setSendingClarification] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [choosingExisting, setChoosingExisting] = useState(false);
  const [existingChoice, setExistingChoice] = useState('');
  // Off by default: a website inquiry's email is unverified, so the PM checks it before inviting.
  const [inviteClient, setInviteClient] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);
  const [emailNotice, setEmailNotice] = useState('');
  const [inviting, setInviting] = useState(false);
  const startOperations = useRef(new Map<string, string>());
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [navigationCollapsed, setNavigationCollapsed] = useState(false);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const itemsRef = useRef<PmCentralIntakeItem[]>([]);
  const operationIds = useRef(new Map<string, string>());
  const declineOperationIds = useRef(new Map<string, string>());
  const clarificationOperations = useRef(new Map<string, { operationId: string; body: string }>());
  const initialized = useRef(false);
  const selected = items.find(item => item.id === selectedId) ?? null;
  const selectedClarificationMessages = selected?.clarificationMessages ?? [];
  const selectedContact = selected ? inquiryContact(selected) : null;
  const proposalHeading = filter === 'pending' ? 'Discovery' : 'What the client wants';
  const descriptionHeading = selected?.kind === 'project_proposal' ? proposalHeading : 'What they need';
  /** Which one thing the decision area shows for a pending inquiry. */
  const decisionMode = ((): 'waiting' | 'ask' | 'decline' | 'existing' | 'choose' => {
    const proposal = selected?.kind === 'project_proposal';
    if (proposal && selected?.status === 'awaiting_client') return 'waiting';
    if (proposal && clarifying) return 'ask';
    if (confirmingDecline) return 'decline';
    if (choosingExisting) return 'existing';
    return 'choose';
  })();
  const visibleItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(item => [item.title, item.fullName, item.email, item.company ?? '', item.publicReference ?? '']
      .some(value => value.toLowerCase().includes(needle)));
  }, [items, search]);

  const load = useCallback(async (after: string | null = null) => {
    if (!workspaceId || !workspaceCanReview) return;
    const generation = ++loadGeneration.current;
    if (after) setLoadingMore(true); else setLoading(true);
    setError('');
    try {
      const page = await api.listCentralIntakes(after, filter);
      if (generation !== loadGeneration.current) return;
      if (after) {
        setItems(current => {
          const combined = [...current, ...page.items];
          itemsRef.current = combined;
          return combined;
        });
      } else {
        if (initialized.current && filter === 'pending') {
          const currentIds = new Set(itemsRef.current.map(item => item.id));
          const fresh = page.items.filter(item => !currentIds.has(item.id)).map(item => item.id);
          if (fresh.length) setNewIds(current => new Set([...current, ...fresh]));
        }
        initialized.current = true;
        itemsRef.current = page.items;
        setItems(page.items);
        const wanted = pendingSelection.current;
        if (wanted) pendingSelection.current = null;
        const listed = (id: string | null) => (id && page.items.some(item => item.id === id) ? id : null);
        // An inquiry asked for from another page wins once; otherwise keep the current one if it is still listed.
        setSelectedId(current => listed(wanted) ?? listed(current));
      }
      setNextCursor(page.nextCursor);
    } catch (loadError) {
      if (generation === loadGeneration.current) setError(friendlyError(loadError));
    } finally {
      if (generation === loadGeneration.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [api, workspaceCanReview, workspaceId, filter]);

  useEffect(() => {
    setItems([]);
    itemsRef.current = [];
    setSelectedId(null);
    setNextCursor(null);
    setDeclineReason(''); setNewIds(new Set()); initialized.current = false;
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load, refreshToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!workspaceId || !workspaceCanReview) return;
    const refreshIfVisible = () => { if (document.visibilityState === 'visible' && !accepting && !declining && !sendingClarification) void load(); };
    const timer = window.setInterval(refreshIfVisible, 30_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshIfVisible); };
  }, [load, workspaceCanReview, workspaceId, accepting, declining, sendingClarification]);

  const accept = async () => {
    if (!selected || !workspaceId || accepting || declining || filter !== 'pending') return;
    const generation = ++loadGeneration.current;
    setLoading(false); setLoadingMore(false);
    let operationId = operationIds.current.get(selected.id);
    if (!operationId) {
      operationId = crypto.randomUUID();
      operationIds.current.set(selected.id, operationId);
    }
    setAccepting(true);
    setError('');
    try {
      const result = await api.acceptCentralIntake(selected.id, operationId);
      if (generation !== loadGeneration.current) return;
      if (result.workspaceId !== workspaceId) throw new Error('The inquiry was accepted into a different workspace.');
      operationIds.current.delete(selected.id);
      onAccepted(result.reference, result.ticketId);
    } catch (acceptError) {
      // Retain the same operation key after an uncertain response so a retry
      // safely reconciles the original acceptance rather than creating twice.
      if (!(acceptError instanceof ApiRequestError) || (acceptError.status !== null && acceptError.status < 500)) {
        operationIds.current.delete(selected.id);
      }
      setError(friendlyError(acceptError));
    } finally {
      setAccepting(false);
    }
  };

  const decline = async () => {
    if (!selected || !workspaceId || declining || accepting || filter !== 'pending') return;
    const generation = ++loadGeneration.current;
    setLoading(false); setLoadingMore(false);
    let operationId = declineOperationIds.current.get(selected.id);
    if (!operationId) {
      operationId = crypto.randomUUID();
      declineOperationIds.current.set(selected.id, operationId);
    }
    setDeclining(true);
    setError('');
    try {
      await api.declineCentralIntake(selected.id, operationId, declineReason.trim() || null);
      if (generation !== loadGeneration.current) return;
      declineOperationIds.current.delete(selected.id);
      setNewIds(current => { const next = new Set(current); next.delete(selected.id); return next; });
      const remaining = items.filter(item => item.id !== selected.id);
      itemsRef.current = remaining;
      setItems(remaining);
      setSelectedId(null);
      setDeclineReason(''); setConfirmingDecline(false);
    } catch (declineError) {
      if (!(declineError instanceof ApiRequestError) || (declineError.status !== null && declineError.status < 500)) {
        declineOperationIds.current.delete(selected.id);
      }
      setError(friendlyError(declineError));
    } finally {
      setDeclining(false);
    }
  };

  const sendClarification = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || selected.kind !== 'project_proposal' || !api.clarifyCentralIntake || selected.status === 'awaiting_client'
      || !workspaceId || sendingClarification || accepting || declining || !clarificationDraft.trim()) return;
    const body = clarificationDraft.trim();
    let operation = clarificationOperations.current.get(selected.id);
    if (!operation || operation.body !== body) {
      operation = { operationId: crypto.randomUUID(), body };
      clarificationOperations.current.set(selected.id, operation);
    }
    const generation = ++loadGeneration.current;
    setLoading(false); setLoadingMore(false); setSendingClarification(true); setError('');
    try {
      await api.clarifyCentralIntake(selected.id, operation.operationId, operation.body);
      if (generation !== loadGeneration.current) return;
      clarificationOperations.current.delete(selected.id);
      setClarificationDraft(''); setClarifying(false);
      void load();
    } catch (clarificationError) {
      if (!(clarificationError instanceof ApiRequestError)
        || (clarificationError.status !== null && clarificationError.status < 500 && !clarificationError.reconciliationRequired)) {
        clarificationOperations.current.delete(selected.id);
      }
      setError(friendlyError(clarificationError));
    } finally { setSendingClarification(false); }
  };

  const selectInquiry = (id: string) => {
    setSelectedId(id);
    setNavigationCollapsed(false);
    setNewIds(current => { const next = new Set(current); next.delete(id); return next; });
    // Ticked only for an address the sender confirmed with the emailed code.
    setDeclineReason(''); setConfirmingDecline(false); setChoosingExisting(false); setExistingChoice('');
    setInviteClient(Boolean(items.find(item => item.id === id)?.emailConfirmedAt));
    setClarifying(false); setClarificationDraft(''); setEditingEmail(false); setEmailNotice('');
  };

  /** Fix a mistyped address; the list shows the new one at once. Errors are shown by the editor. */
  const correctEmail = async (email: string) => {
    if (!selected || !api.correctCentralIntakeEmail) return;
    const result = await api.correctCentralIntakeEmail(selected.id, email);
    setItems(current => {
      // A PM-typed address has not been confirmed by the sender.
      const next = current.map(item => item.id === result.intakeId ? { ...item, email: result.email, emailConfirmedAt: null } : item);
      itemsRef.current = next;
      return next;
    });
    setEditingEmail(false);
    setEmailNotice(result.invitationCancelled
      ? `Email changed to ${result.email}. The invitation to the old address was cancelled; send a new one below.`
      : `Email changed to ${result.email}.`);
  };

  const inviteSender = async () => {
    if (!selected?.acceptedTicketId || inviting) return;
    setInviting(true); setError('');
    try {
      const sent = await sendInvitation(selected.acceptedTicketId);
      setEmailNotice(inviteOutcomeText(selected.email, { sent }));
    } catch (sendError) { setError(inviteError(sendError)); }
    finally { setInviting(false); }
  };

  /** Add the inquiry to a project that exists, or open its request with no project yet. */
  const addToExisting = async () => {
    if (!selected || !existingChoice || accepting || declining || filter !== 'pending') return;
    if (existingChoice === REQUEST_ONLY || !api.startProjectFromIntake) { await accept(); return; }
    // One operation per inquiry until it succeeds, so a retry finishes instead of repeating.
    let operationId = startOperations.current.get(selected.id);
    if (!operationId) { operationId = crypto.randomUUID(); startOperations.current.set(selected.id, operationId); }
    const invite = selected.kind !== 'project_proposal' && inviteClient;
    setAccepting(true); setError('');
    try {
      const result = await api.startProjectFromIntake(selected.id, operationId, { existingProjectId: existingChoice }, selected.kind === 'project_proposal' || invite);
      startOperations.current.delete(selected.id);
      setChoosingExisting(false); setExistingChoice('');
      onProjectStarted?.(result, selected, invite);
      void load();
    } catch (startError) {
      if (!(startError instanceof ApiRequestError) || (startError.status !== null && startError.status < 500)) startOperations.current.delete(selected.id);
      setError(friendlyError(startError));
    } finally { setAccepting(false); }
  };

  const renderInquiryItem = (item: PmCentralIntakeItem, variant: 'queue' | 'sidebar') => {
    const statusText = inquiryStatus(item, filter);
    const statusTone = filter === 'pending' ? 'pending' : item.status;
    const contact = inquiryContact(item);
    const kindLine = [inquiryKind(item), shortReference(item.publicReference)].filter(Boolean).join(' · ');
    if (variant === 'queue') return <tr key={item.id} className="cursor-pointer border-b border-divider hover:bg-surface-high/40 aria-disabled:cursor-default"
          onClick={event => { if (!(event.target instanceof Element && event.target.closest('button, a'))) selectInquiry(item.id); }}>
      <td className="max-w-0 py-2.5 pr-3">
        <button type="button" onClick={() => selectInquiry(item.id)} className="flex w-full min-w-0 items-center gap-2.5 text-left hover:text-link">
          <span className="pm-queue-table__icon"><Inbox size={14} aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block truncate font-medium" title={item.title}>{item.title}</span>
            <span className="block truncate text-[11px] text-content-muted" title={item.publicReference}>{kindLine}</span>
          </span>
        </button>
      </td>
      <td className="hidden max-w-0 py-2.5 pr-3 sm:table-cell">
        <span className="block truncate font-medium" title={item.email}>{contact.name}</span>
        {contact.detail && <span className="block truncate text-[11px] text-content-muted">{contact.detail}</span>}
      </td>
      <td className="max-w-0 py-2.5 pr-3">
        <span className="block truncate font-medium" title={statusText}>{statusText}</span>
        <span className="block truncate text-[11px] text-content-muted">{newIds.has(item.id) ? 'New · ' : ''}{inquiryFor(item)}</span>
      </td>
      <td className="whitespace-nowrap py-2.5 text-right tabular-nums text-content-muted">
        <time dateTime={item.submittedAt}>{formatCompactDate(item.submittedAt)}</time>
      </td>
    </tr>;
    return <button key={item.id} type="button" onClick={() => selectInquiry(item.id)} aria-pressed={selected?.id === item.id}
      className={`pm-inquiries__list-item pm-inquiries__list-item--${variant}${selected?.id === item.id ? ' is-selected' : ''}`}>
      <span className="pm-inquiries__item-request"><strong>{item.title}</strong><small title={item.publicReference}>{kindLine}</small></span>
      <span className="pm-inquiries__item-client"><strong title={item.email}>{contact.name}</strong>{contact.detail && <small>{contact.detail}</small>}</span>
      <span className={`pm-inquiries__item-status pm-inquiries__item-status--${statusTone}`}><strong>{statusText}</strong><small>{inquiryFor(item)}</small></span>
      <time dateTime={item.submittedAt}>{formatCompactDate(item.submittedAt)}</time>
      {newIds.has(item.id) && <span className="pm-inquiries__new-marker">New</span>}
    </button>;
  };

  const refreshAction = <Button variant="outline" size="icon" className="h-[34px] w-[34px] shrink-0"
    aria-label="Refresh inquiries" title="Refresh inquiries" disabled={loading || loadingMore || accepting || declining || sendingClarification}
    onClick={() => void load()}>
    <RefreshCw size={14} aria-hidden="true" className={loading ? 'motion-safe:animate-spin' : undefined} />
  </Button>;

  const statusControls = (className: string) => <div className={`pm-inquiries__status-toggle ${className}`} role="group" aria-label="Inquiry status">
    {(['pending', 'handled'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
      disabled={accepting || declining} onClick={() => setFilter(value)} className={filter === value ? 'is-active' : ''}>
      {value === 'pending' ? 'Pending review' : 'Handled'}
    </button>)}
  </div>;

  const loadingRows = <SkeletonRegion label="Loading inquiries" className="pm-inquiries__skeleton-list">
    {Array.from({ length: 4 }, (_, index) => <div key={index} className="pm-inquiries__skeleton-row">
      <Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-1/4" /><Skeleton className="h-2.5 w-1/5" />
    </div>)}
  </SkeletonRegion>;

  return <section className={`pm-inquiries${selected ? ' pm-inquiries--selected' : ''}${navigationCollapsed ? ' is-navigation-collapsed' : ''}`} aria-label="Shared PM intake inbox">
    <p className="sr-only">Review new client inquiries and project proposals, then route accepted items into the selected workspace.{workspaceName ? ` Accept destination: ${workspaceName}.` : ''}</p>
    {!workspaceId ? <div className="pm-inquiries__notice rounded-xl border border-status-warning-border bg-status-warning-subtle p-4 text-sm text-status-warning">
      Select a PM workspace to review inquiries.
    </div> : !workspaceCanReview ? <div className="pm-inquiries__notice rounded-xl border border-status-warning-border bg-status-warning-subtle p-4 text-sm text-status-warning">
      PM access is required to review inquiries.
    </div> : <div className="pm-inquiries__shell">
      {selected && <aside className="pm-inquiries__navigation" aria-label="Inquiry views" title={navigationCollapsed ? 'Show the inquiry list' : undefined}
        // Collapsing is the button's job; a click anywhere on the slim rail opens it again.
        onClick={event => {
          if (!navigationCollapsed || (event.target instanceof Element && event.target.closest('button, a, select, input, textarea'))) return;
          setNavigationCollapsed(false);
        }}>
        <header className="pm-inquiries__navigation-heading">
          <div className="pm-inquiries__navigation-title"><Inbox size={17} aria-hidden="true" /><span>Inquiries</span></div>
          <button type="button" className="pm-inquiries__navigation-toggle" aria-expanded={!navigationCollapsed}
            aria-label={navigationCollapsed ? 'Show the inquiry list' : 'Hide the inquiry list'}
            title={navigationCollapsed ? 'Show the inquiry list' : 'Hide the inquiry list'}
            onClick={event => { event.stopPropagation(); setNavigationCollapsed(value => !value); }}>
            {navigationCollapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
          </button>
        </header>
        {statusControls('pm-inquiries__status-toggle--sidebar')}
        <nav className="pm-inquiries__chat-list" aria-label="Inquiry conversations">
          <div className="pm-inquiries__list-summary">{visibleItems.length} {visibleItems.length === 1 ? 'inquiry' : 'inquiries'} · {filter === 'pending' ? 'Pending review' : 'Handled'}</div>
          <div className="pm-inquiries__list-scroll">
            {loading && items.length === 0 ? loadingRows : visibleItems.length === 0 ? <p className="pm-inquiries__empty-copy">{search ? 'No inquiries match your search.' : 'No inquiries in this view.'}</p> : visibleItems.map(item => renderInquiryItem(item, 'sidebar'))}
          </div>
          {nextCursor && <button type="button" className={`${secondary} pm-inquiries__load-more`} onClick={() => void load(nextCursor)} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
        </nav>
      </aside>}

      <div className="pm-inquiries__main">
        {!selected && <header className="pm-inquiries__queue-header">
          <div className="pm-inquiries__view-heading"><h1>Inquiries</h1><span>{visibleItems.length}</span></div>
          <div className="pm-inquiries__queue-actions">
            <label className="pm-inquiries__search"><Search size={15} aria-hidden="true" /><span className="sr-only">Search inquiries</span>
              <input value={searchInput} disabled={loading && items.length === 0} onChange={event => setSearchInput(event.target.value)} placeholder="Search inquiries…" /></label>
            <PmQueueSelect label="Inquiry status" value={filter} onChange={setFilter} disabled={accepting || declining}
              options={[{ value: 'pending', label: 'Pending review', tone: 'attention' }, { value: 'handled', label: 'Handled', tone: 'complete' }]} />
            {refreshAction}
          </div>
        </header>}

        {selected && <header className="pm-inquiries__detail-header">
          <div className="pm-inquiries__detail-heading">
            <button type="button" className="pm-inquiries__detail-back" aria-label="Back to inquiries" title="Back to inquiries" onClick={() => setSelectedId(null)}>
              <ArrowLeft size={17} aria-hidden="true" /><span className="sr-only">Back to inquiries</span>
            </button>
            <div className="pm-inquiries__detail-heading-copy">
              <div className="pm-inquiries__detail-meta">
                <div className="pm-inquiries__detail-identity"><Inbox size={16} aria-hidden="true" /><span>{inquiryKind(selected)}</span>
                  {selected.publicReference && <button type="button" title={`Copy ${selected.publicReference}`} aria-label={`Copy reference ${selected.publicReference}`}
                    onClick={() => void navigator.clipboard?.writeText(selected.publicReference!).catch(() => undefined)}
                    className="inline-flex items-center gap-1 rounded px-1 font-mono text-[11px] text-content-muted hover:bg-surface-high hover:text-content">
                    {shortReference(selected.publicReference)}<Copy size={11} aria-hidden="true" />
                  </button>}
                  <span className={`pm-inquiries__detail-status pm-inquiries__detail-status--${filter === 'pending' ? 'pending' : selected.status}`}>{inquiryStatus(selected, filter)}</span></div>
                <span>Submitted {formatCompactDate(selected.submittedAt)}</span>
              </div>
              <h2>{selected.title}</h2>
              <p>{selectedContact?.name}{selectedContact?.detail && <><span>·</span>{selectedContact.detail}</>}<span>·</span>{inquiryFor(selected)}</p>
            </div>
            {refreshAction}
          </div>
        </header>}

        {error && <p role="alert" className="pm-inquiries__error"><AlertCircle size={15} aria-hidden="true" />{error}</p>}

        {selected ? <div className="pm-inquiries__detail-content">
          {/* One readable column: the facts on a single line, then what they asked for, then the conversation. No boxes. */}
          <div className="pm-inquiries__body">
            <ul className="pm-inquiries__facts" aria-label="Inquiry details">
              <li title={selected.kind === 'project_proposal' ? 'Signed-in client account' : 'Sent from the public website form'}>
                <Mail size={13} aria-hidden="true" />{selected.email}
                <span className={emailConfirmed(selected) ? 'is-verified' : 'is-unverified'}
                  title={selected.kind === 'public_inquiry' && selected.emailConfirmedAt ? 'The sender entered the code emailed to this address' : undefined}>
                  {selected.kind === 'project_proposal' ? 'Verified' : selected.emailConfirmedAt ? 'Email confirmed' : 'Not verified'}</span>
                {selected.kind === 'public_inquiry' && selected.status !== 'declined' && api.correctCentralIntakeEmail && !editingEmail
                  && <button type="button" onClick={() => { setEditingEmail(true); setEmailNotice(''); }} disabled={accepting || declining || inviting}
                    className="inline-flex items-center gap-1 rounded px-1 text-[11px] font-medium text-link hover:underline disabled:opacity-50">
                    <Pencil size={11} aria-hidden="true" />Change</button>}
              </li>
              {selected.company && <li><UserRound size={13} aria-hidden="true" />{selected.company}</li>}
              <li><CalendarDays size={13} aria-hidden="true" />{selected.requestedDeadline ? `Target ${selected.requestedDeadline}` : 'No target date'}</li>
            </ul>
            {editingEmail && <InquiryEmailEditor key={selected.id} email={selected.email} accepted={selected.status === 'accepted'}
              onSave={correctEmail} onCancel={() => setEditingEmail(false)} />}
            {emailNotice && <p role="status" className="text-xs text-content-secondary">{emailNotice}</p>}
            <section className="pm-inquiries__section" aria-label={descriptionHeading}>
              <h3>{descriptionHeading}</h3>
              <p className="pm-inquiries__description">{selected.description}</p>
            </section>
            {selected.kind === 'project_proposal' && selectedClarificationMessages.length > 0 && <section className="pm-inquiries__section" aria-label="Conversation with the client">
              <h3>Conversation</h3>
              <ol className="pm-inquiries__thread">
                {selectedClarificationMessages.map(message => <li key={message.id} className={message.author === 'pm' ? 'is-pm' : ''}>
                  <div><strong>{message.author === 'pm' ? 'You' : 'Client'}</strong><time dateTime={message.createdAt} title={formatDate(message.createdAt)}>{formatCompactDate(message.createdAt)}</time></div>
                  <p>{message.body}</p>
                </li>)}
              </ol>
            </section>}
          </div>
          {filter === 'pending' ? <div className={`pm-inquiries__decision${selected.status === 'awaiting_client' ? ' pm-inquiries__decision--waiting' : ''}`}>
            {decisionMode === 'waiting' && <p className="pm-inquiries__decision-copy">Waiting for the client to reply. It stays open, and you can accept or decline it once they answer.</p>}
            {decisionMode === 'ask' && <form className="pm-inquiries__clarification-form" onSubmit={event => void sendClarification(event)}>
              <div><h3>Ask the client</h3><p>Ask for the details you need to review the proposal.</p></div>
              <label><span className="sr-only">Question for the client</span><textarea maxLength={4000} rows={3} value={clarificationDraft}
                disabled={sendingClarification} onChange={event => setClarificationDraft(event.target.value)}
                placeholder="What would you like the client to clarify?" required /></label>
              <p className="pm-inquiries__decision-copy">The proposal will stay open while you wait for the client's reply.</p>
            <div className="pm-inquiries__decision-actions"><button type="button" onClick={() => { setClarifying(false); setClarificationDraft(''); }} disabled={sendingClarification}
                className="pm-inquiries__clarification-action">Cancel</button>
                <button type="submit" disabled={sendingClarification || !clarificationDraft.trim() || !api.clarifyCentralIntake}
                  className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50">
                  {sendingClarification ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />}{sendingClarification ? 'Sending…' : 'Send question'}
                </button></div>
            </form>}
            {decisionMode === 'decline' && <div className="pm-inquiries__clarification-form">
              <div><h3>Decline this {selected.kind === 'project_proposal' ? 'request' : 'inquiry'}?</h3>
                <p>{selected.kind === 'project_proposal' ? 'The client sees that it is not moving forward. No request or project is created.' : 'The sender is emailed that it is not moving forward. No request is created.'}</p></div>
              <label className="pm-inquiries__decline-note"><span>Internal note (optional, never shown to the client)</span><textarea maxLength={1000} rows={2} value={declineReason} disabled={declining} onChange={event => setDeclineReason(event.target.value)} placeholder="Why it was declined, for your team" /></label>
              <div className="pm-inquiries__decision-actions"><button type="button" onClick={() => { setConfirmingDecline(false); setDeclineReason(''); }} disabled={declining}
                className="pm-inquiries__clarification-action">Cancel</button>
                <button type="button" onClick={() => void decline()} disabled={declining || !workspaceName}
                  className="inline-flex items-center gap-2 rounded-lg border border-status-danger-border px-4 py-2.5 text-sm font-medium text-status-danger hover:bg-status-danger-subtle disabled:cursor-not-allowed disabled:opacity-50">
                  {declining ? <RefreshCw size={15} className="animate-spin" /> : <XCircle size={15} />}{declining ? 'Declining…' : 'Decline'}
                </button></div>
            </div>}
            {decisionMode === 'choose' && <>
            <div className="pm-inquiries__next-step" aria-label="Next step">
              <p className="pm-inquiries__eyebrow">Next step</p>
              <p className="pm-inquiries__decision-copy">{acceptOutcome(selected, workspaceName)}</p>
            </div>
            <div className="pm-inquiries__decision-actions">{selected.kind === 'project_proposal' && <button type="button" onClick={() => setClarifying(true)} disabled={declining || accepting || sendingClarification || !api.clarifyCentralIntake}
              className="pm-inquiries__clarification-action">
              <MessageSquare size={15} />Ask the client
            </button>}<button type="button" onClick={() => setConfirmingDecline(true)} disabled={declining || accepting || !workspaceName}
              className="inline-flex items-center gap-2 rounded-lg border border-status-danger-border px-4 py-2.5 text-sm font-medium text-status-danger hover:bg-status-danger-subtle disabled:cursor-not-allowed disabled:opacity-50">
              <XCircle size={15} />Decline…
            </button><span className="flex-1" aria-hidden="true" /><button type="button" onClick={() => setChoosingExisting(true)} disabled={accepting || declining || !workspaceName}
              className="pm-inquiries__clarification-action">
              <FolderPlus size={15} />Add to existing project
            </button>{onStartNewProject && <button type="button" onClick={() => onStartNewProject(selected)} disabled={accepting || declining || !workspaceName}
              className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50">
              <Rocket size={15} />Start new project
            </button>}</div></>}
            {decisionMode === 'existing' && <div className="pm-inquiries__clarification-form">
              <div><h3>Add to an existing project</h3><p>The request opens in that project{selected.kind === 'project_proposal' ? ', and the client can see it there' : ''}.</p></div>
              <label className="pm-inquiries__decline-note"><span>Project</span>
                <select value={existingChoice} disabled={accepting} onChange={event => setExistingChoice(event.target.value)}
                  className="w-full rounded-lg border border-control bg-surface px-3 py-2 text-sm text-content">
                  <option value="" disabled>Choose a project…</option>
                  {projects.map(project => <option key={project.id} value={project.id}>{project.name} ({project.key})</option>)}
                  <option value={REQUEST_ONLY}>No project yet: open the request only</option>
                </select></label>
              {selected.kind !== 'project_proposal' && existingChoice && existingChoice !== REQUEST_ONLY
                && <InviteClientOption email={selected.email} confirmed={Boolean(selected.emailConfirmedAt)} checked={inviteClient} onChange={setInviteClient} disabled={accepting} />}
              <div className="pm-inquiries__decision-actions"><button type="button" onClick={() => { setChoosingExisting(false); setExistingChoice(''); }} disabled={accepting}
                className="pm-inquiries__clarification-action">Cancel</button>
                <button type="button" onClick={() => void addToExisting()} disabled={accepting || !existingChoice}
                  className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50">
                  {accepting ? <RefreshCw size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}{existingButtonLabel(accepting, existingChoice)}
                </button></div>
            </div>}
          </div> : <div className="pm-inquiries__decision pm-inquiries__decision--handled">
            {selected.handledAt && <p>Handled {formatDate(selected.handledAt)}</p>}
            <p>{handledOutcome(selected)}</p>
            {(selected.acceptedTicketId || selected.acceptedProjectId) && <p className="flex flex-wrap gap-3">
              {selected.acceptedTicketId && onOpenTicket && <button type="button" onClick={() => onOpenTicket(selected.acceptedTicketId!, selected.acceptedTicketReference ?? undefined)} className="font-medium text-link hover:underline">Open request</button>}
              {selected.acceptedProjectId && onOpenProject && <button type="button" onClick={() => onOpenProject(selected.acceptedProjectId!)} className="font-medium text-link hover:underline">Open project</button>}
              {selected.kind === 'public_inquiry' && selected.acceptedTicketId && <button type="button" onClick={() => void inviteSender()} disabled={inviting || editingEmail}
                className="inline-flex items-center gap-1 font-medium text-link hover:underline disabled:opacity-50">
                {inviting ? <RefreshCw size={12} className="animate-spin" aria-hidden="true" /> : <Send size={12} aria-hidden="true" />}
                {inviting ? 'Sending invitation…' : `Invite ${selected.email} to the client portal`}</button>}
            </p>}
            {selected.status === 'declined' && selected.kind === 'public_inquiry' && <p>{selected.outcomeEmailStatus === 'delivered'
              ? 'Outcome email accepted by the provider; inbox delivery is not confirmed.'
              : selected.outcomeEmailStatus === 'dead' ? 'Outcome email could not be sent. Contact the client directly.'
                : selected.outcomeEmailStatus ? 'Outcome email queued. The internal note is kept private.' : 'No outcome email was recorded for this older inquiry.'}</p>}
          </div>}
        </div> : <div className="pm-inquiries__queue-panel">
          <div className="pm-inquiries__queue-toolbar"><span>{visibleItems.length} {visibleItems.length === 1 ? 'inquiry' : 'inquiries'} · {filter === 'pending' ? 'Pending review' : 'Handled'}{newIds.size > 0 ? ` · ${newIds.size} new` : ''}</span><span>Open an inquiry to review</span></div>
          <div className="pm-inquiries__queue-scroll pm-table-scroll">
            {loading && items.length === 0 ? loadingRows : visibleItems.length === 0 ? <div className="pm-inquiries__empty"><Inbox size={20} aria-hidden="true" /><p>{search ? 'No inquiries match your search.' : filter === 'pending' ? 'No inquiries waiting for review' : 'No handled inquiries yet'}</p></div> : <table aria-label="Client inquiries" className="pm-queue-table pm-date-table w-full text-left text-[13px]">
              <thead className="text-[10.5px] font-semibold uppercase tracking-wide text-content-muted">
                <tr className="border-b border-divider">
                  <th scope="col" className="w-1/2 py-2 pr-3 font-semibold sm:w-2/5">Inquiry</th>
                  <th scope="col" className="hidden py-2 pr-3 font-semibold sm:table-cell">Client</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">Status</th>
                  <th scope="col" className="py-2 text-right font-semibold">Submitted</th>
                </tr>
              </thead>
              <tbody>{visibleItems.map(item => renderInquiryItem(item, 'queue'))}</tbody>
            </table>}
          </div>
          {nextCursor && <button type="button" className={`${secondary} pm-inquiries__queue-load-more`} onClick={() => void load(nextCursor)} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
        </div>}
      </div>
    </div>}
  </section>;
}
