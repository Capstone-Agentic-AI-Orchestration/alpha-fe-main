import React, { useEffect, useId, useRef, useState } from 'react';
import { addDays, endOfMonth, format } from 'date-fns';
import { ChevronDown, Sparkles, X } from 'lucide-react';
import { useApp, useTabSessionState } from '@/app/AppContext';
import type { IssuePriority, IssueStatus, SystemProposal } from '@/shared/types';
import { apiService } from '@/shared/services/apiService';
import { isDesktop } from '@/shared/desktop';
import { Modal } from '@/shared/components/Modal';
import { TASK_PRIORITIES, TASK_STATUSES, visibleLabels } from './taskFlow';
import { assigneeOptions, assignsOthers } from './assignment';
import { DatePicker } from '@/shared/components/ui/date-picker';
import { pmTicketApi, type PmOpenRequest } from '@/features/ticketing/pmApi';
import { LINKED_REQUEST_KEY, PROJECT_LOCKED_KEY, linkSavedTaskToRequest, type LinkedRequestDraft } from '@/features/ticketing/requestTaskLink';

interface CreateIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional context supplied by a project execution view. */
  initialProjectId?: string;
  /** Free text to start from: its first line becomes the title, the rest the description. */
  initialPrompt?: string;
  initialTitle?: string;
  initialDescription?: string;
}

interface DraftSubtask {
  key: string;
  title: string;
  keep: boolean;
}

/** Offered after the labels the workspace already uses on its tasks. */
const DEFAULT_LABELS = ['frontend', 'backend', 'UI/UX', 'bug', 'feature', 'performance', 'core', 'runtime'];
const MAX_STEP_SUGGESTION_CHARS = 4_000;

/** One-click due dates beside the calendar, each counted from today. */
const DUE_DATE_SHORTCUTS: Array<{ label: string; date: () => Date }> = [
  { label: 'Today', date: () => new Date() },
  { label: 'Tomorrow', date: () => addDays(new Date(), 1) },
  { label: 'Next week', date: () => addDays(new Date(), 7) },
  { label: 'Month end', date: () => endOfMonth(new Date()) }
];

/** Why the task can't be created yet, or how to create it. A due date is required so the timeline and calendar can place it. */
function submitHintFor(hasProject: boolean, title: string, dueDate: string): string {
  if (!hasProject) return 'Create a project before creating a task.';
  if (!title.trim()) return 'Enter a task name first.';
  if (!dueDate) return 'Choose a due date.';
  return 'Create task (Ctrl or Cmd + Enter)';
}
const fieldClass = 'h-9 w-full rounded-md border border-control bg-well px-2.5 text-[13px] text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';
const labelClass = 'block text-[12px] font-medium text-content-secondary';
const requiredMark = <span className="font-normal text-status-danger" aria-hidden="true">*</span>;
const chipClass = (on: boolean) =>
  `h-7 rounded-md border border-divider px-2.5 text-xs font-medium transition-colors ${on ? 'bg-selected text-selected-content' : 'text-content-secondary hover:bg-surface-high hover:text-content'}`;
const countOf = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** One form: the name, outcome and due date first, then status, priority and assignee; labels and checklist open on request. */
export const CreateIssueModal: React.FC<CreateIssueModalProps> = ({
  isOpen,
  onClose,
  initialProjectId,
  initialPrompt,
  initialTitle,
  initialDescription
}) => {
  const { createIssue, projects, issues, identity, can, visibleTabs, showToast, role, users } = useApp();
  const ids = useId();
  const canRunBuilds = can('run_builds');
  const canSuggestSteps = isDesktop && canRunBuilds && can('manage_chat');

  const [title, setTitle] = useTabSessionState<string>('issueModal.title', initialTitle ?? '');
  const [description, setDescription] = useTabSessionState<string>('issueModal.description', initialDescription ?? '');
  const [selectedProjectId, setSelectedProjectId] = useTabSessionState<string>('issueModal.project', initialProjectId || projects[0]?.id || '');
  const [dueDate, setDueDate] = useTabSessionState<string>('issueModal.dueDate', '');
  const [status, setStatus] = useTabSessionState<IssueStatus>('issueModal.status', 'todo');
  const [priority, setPriority] = useTabSessionState<IssuePriority>('issueModal.priority', 'medium');
  const [assignee, setAssignee] = useTabSessionState<string>('issueModal.assignee', '');
  const [labels, setLabels] = useTabSessionState<string[]>('issueModal.labels', []);
  const [newLabel, setNewLabel] = useState('');
  const [subtasks, setSubtasks] = useTabSessionState<DraftSubtask[]>('issueModal.subtasks', []);
  const [newSubtask, setNewSubtask] = useTabSessionState<string>('issueModal.newSubtask', '');
  const [showExtras, setShowExtras] = useTabSessionState<boolean>('issueModal.showExtras', false);
  // The client request this task is for, chosen here or set by "Create task" in a client conversation.
  const [linkedRequest, setLinkedRequest] = useTabSessionState<LinkedRequestDraft | null>(LINKED_REQUEST_KEY, null);
  // Opened from a project's conversation: the project is fixed, and a request from there fixes the link too.
  const [projectLocked, setProjectLocked] = useTabSessionState<boolean>(PROJECT_LOCKED_KEY, false);
  const requestFixed = linkedRequest?.source === 'conversation';
  /** The client's own description of the request, offered for the task but not copied in by default. */
  const clientWording = linkedRequest?.description?.trim() ?? '';
  const [openRequests, setOpenRequests] = useState<PmOpenRequest[] | null>(null);
  const canLinkRequests = (visibleTabs ?? []).includes('clients');
  const [suggestingSteps, setSuggestingSteps] = useState(false);
  const [stepSuggestionError, setStepSuggestionError] = useState('');
  const [stepProposal, setStepProposal] = useState<SystemProposal | null>(null);
  const [selectedSteps, setSelectedSteps] = useState<Set<number>>(new Set());
  const suggestionRequest = useRef(0);

  // The modal can mount before the daemon hydrates projects; move to a real
  // project before submit so creation cannot hit a foreign-key error.
  useEffect(() => {
    if (projects.length > 0 && !projects.some(project => project.id === selectedProjectId)) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialProjectId) setSelectedProjectId(initialProjectId);
    if (initialPrompt !== undefined) {
      const [firstLine = '', ...rest] = initialPrompt.trim().split('\n');
      setTitle(firstLine.slice(0, 120));
      setDescription(rest.join('\n').trim() || initialPrompt.trim());
    }
    if (initialTitle !== undefined) setTitle(initialTitle);
    if (initialDescription !== undefined) setDescription(initialDescription);
  }, [initialDescription, initialProjectId, initialPrompt, initialTitle, isOpen]);

  useEffect(() => {
    if (isOpen) return;
    suggestionRequest.current += 1;
    setSuggestingSteps(false);
    setStepSuggestionError('');
    setStepProposal(null);
    setSelectedSteps(new Set());
  }, [isOpen]);

  const requestProjectId = (projects.find(project => project.id === selectedProjectId) || projects[0])?.id ?? '';
  useEffect(() => {
    setOpenRequests(null);
    if (!isOpen || !canLinkRequests || !requestProjectId) return;
    let current = true;
    // Ticketing may be off or unreachable; then the picker simply does not show.
    void pmTicketApi.listOpenRequests(requestProjectId).then(result => { if (current) setOpenRequests(result.items); })
      .catch(() => { if (current) setOpenRequests(null); });
    return () => { current = false; };
  }, [isOpen, canLinkRequests, requestProjectId]);

  if (!isOpen) return null;

  const activeProject = projects.find(project => project.id === selectedProjectId) || projects[0];
  const showProjectSelect = !initialProjectId && !projectLocked && !requestFixed && projects.length > 1;
  const kept = subtasks.filter(subtask => subtask.keep);
  // Building is entered only by the explicit Orchestrator run command. A
  // stale tab-session value must not let an old draft create a task in it.
  const safeStatus: IssueStatus = status === 'agent_running' ? 'todo' : status;
  // Every task gets a due date, so the timeline and calendar can place it.
  const canSubmit = Boolean(title.trim() && activeProject && dueDate);
  const submitHint = submitHintFor(Boolean(activeProject), title, dueDate);
  // The workspace's own labels come first, then the defaults, then any typed here.
  const labelChoices = [...new Set([...issues.flatMap(issue => visibleLabels(issue.labels)), ...DEFAULT_LABELS, ...labels])];
  // Collapsed, the toggle still says what is chosen inside, so nothing is picked out of sight.
  const extrasSummary = [
    labels.length > 0 && countOf(labels.length, 'label'),
    subtasks.length > 0 && countOf(subtasks.length, 'checklist item')
  ].filter(Boolean).join(' · ');

  const reset = () => {
    setLinkedRequest(null);
    setProjectLocked(false);
    setTitle('');
    setDescription('');
    setDueDate('');
    setStatus('todo');
    setPriority('medium');
    setSubtasks([]);
    setNewSubtask('');
    setLabels([]);
    setNewLabel('');
    setShowExtras(false);
    setAssignee('');
    setStepProposal(null);
    setSelectedSteps(new Set());
    setStepSuggestionError('');
  };

  const suggestSteps = async () => {
    if (!activeProject || !title.trim() || suggestingSteps) return;
    const requestId = ++suggestionRequest.current;
    setSuggestingSteps(true);
    setStepSuggestionError('');
    setStepProposal(null);
    const request = [
      `Parent task: ${title.trim()}`,
      description.trim() ? `Description: ${description.trim()}` : 'No additional description was provided.',
      'Break this task into a short, ordered set of child tasks that together complete the parent. Stay within the parent task scope.'
    ].join('\n\n');
    try {
      if (request.length > MAX_STEP_SUGGESTION_CHARS) {
        throw new Error('Shorten the task description before asking Alpha to suggest steps.');
      }
      const proposal = await apiService.proposeSystemEpics(activeProject.id, request);
      if (requestId !== suggestionRequest.current) return;
      setStepProposal(proposal);
      setSelectedSteps(new Set(proposal.epics.map((_epic, index) => index)));
    } catch (error) {
      if (requestId === suggestionRequest.current) {
        setStepSuggestionError(error instanceof Error ? error.message : 'Alpha could not suggest steps. Try again.');
      }
    } finally {
      if (requestId === suggestionRequest.current) setSuggestingSteps(false);
    }
  };

  const addSubtask = () => {
    const text = newSubtask.trim();
    if (!text) return;
    setSubtasks(prev => [...prev, { key: `m-${Date.now()}`, title: text, keep: true }]);
    setNewSubtask('');
  };

  const toggleLabel = (label: string) =>
    setLabels(prev => (prev.includes(label) ? prev.filter(item => item !== label) : [...prev, label]));

  const addLabel = () => {
    const label = newLabel.trim();
    if (!label) return;
    setLabels(prev => (prev.includes(label) ? prev : [...prev, label]));
    setNewLabel('');
  };

  const handleSubmit = () => {
    if (!canSubmit || !activeProject || suggestingSteps) return;
    const stepsToCreate = stepProposal?.epics.filter((_epic, index) => selectedSteps.has(index)) ?? [];
    const request = linkedRequest;
    const linkToRequest = (saved: { id: string }, quiet = false) => {
      if (!request) return;
      void linkSavedTaskToRequest(request.ticketId, saved.id, request.source)
        .then(() => { if (!quiet) showToast('Task linked', `Linked to the client request “${request.title}”.`, 'success'); })
        .catch(error => showToast('The task was created but not linked',
          `${error instanceof Error ? error.message : 'Try linking it from the client conversation.'}`, 'error'));
    };
    const created = createIssue(
      {
        title: title.trim(),
        description: description.trim(),
        dueDate: dueDate || undefined,
        projectId: activeProject.id,
        priority,
        status: safeStatus,
        labels,
        assignedHuman: assignee || undefined,
        subtasks: kept.map(subtask => subtask.title)
      },
      stepsToCreate.length > 0 || request
        ? {
            onSaved: savedParent => {
              linkToRequest(savedParent);
              // Each step is part of the same request, so the client follows the steps too.
              stepsToCreate.forEach(step => {
                createIssue({
                  title: step.title,
                  description: step.outcome + (step.personas.length ? `\n\nFor: ${step.personas.join(', ')}` : ''),
                  projectId: savedParent.projectId,
                  parentIssueId: savedParent.id,
                  priority: savedParent.priority,
                  status: 'backlog',
                  dueDate: savedParent.dueDate,
                  labels: savedParent.labels,
                  assignedHuman: savedParent.assignedHuman
                }, request ? { onSaved: savedStep => linkToRequest(savedStep, true) } : undefined);
              });
            }
          }
        : undefined
    );
    if (!created) return;
    reset();
    onClose();
  };

  // A request link is for this one task: closing without creating forgets it.
  const dismiss = () => { setLinkedRequest(null); setProjectLocked(false); onClose(); };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      handleSubmit();
    }
  };

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {!canSubmit && <p id={`${ids}-submit-hint`} className="text-xs text-content-muted" role="status">{submitHint}</p>}
      <div className="ml-auto flex items-center justify-end gap-2">
        <button type="button" onClick={dismiss} className="h-9 rounded-md border border-divider px-3 text-[13px] font-medium text-content-secondary hover:bg-surface-high hover:text-content">
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit || suggestingSteps}
          title={submitHint}
          aria-describedby={!canSubmit ? `${ids}-submit-hint` : undefined}
          className="inline-flex h-9 items-center rounded-md bg-action px-3.5 text-[13px] font-semibold text-on-action hover:bg-action-hover disabled:cursor-default disabled:bg-surface-high disabled:text-content-muted"
        >
          Create task
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={dismiss}
      title="New task"
      subtitle={activeProject ? `In ${activeProject.name}` : 'Create a project first'}
      maxWidth="max-w-xl"
      footer={footer}
    >
      <div className="space-y-5" onKeyDown={onKeyDown}>
        <div className="space-y-4">
          <label htmlFor={`${ids}-title`} className="block">
            <span className={`mb-2 ${labelClass}`}>Task name {requiredMark}</span>
            <input
              id={`${ids}-title`}
              aria-label="Task title"
              autoFocus
              value={title}
              disabled={suggestingSteps}
          onChange={event => { setTitle(event.target.value); setStepProposal(null); setSelectedSteps(new Set()); setStepSuggestionError(''); }}
              placeholder={linkedRequest ? 'One piece of the request, e.g. Service rates page' : 'What needs to happen?'}
              required
              aria-required="true"
              aria-invalid={!title.trim()}
              className="w-full border-b border-control bg-transparent pb-2 text-xl font-semibold tracking-tight text-content placeholder-content-muted focus:border-link focus:outline-none"
            />
          </label>

          <div>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <label htmlFor={`${ids}-description`} className={labelClass}>What should be true when this is finished? <span className="font-normal text-content-muted">Optional</span></label>
            {clientWording && description.trim() !== clientWording && <button type="button" disabled={suggestingSteps}
              onClick={() => { setDescription(clientWording); setStepProposal(null); setSelectedSteps(new Set()); setStepSuggestionError(''); }}
              className="shrink-0 text-[11.5px] font-medium text-link hover:text-link-hover disabled:opacity-50">
              Use the client’s wording
            </button>}
          </div>
            <textarea
              id={`${ids}-description`}
              aria-label="Description"
              rows={3}
              value={description}
              disabled={suggestingSteps}
              onChange={event => { setDescription(event.target.value); setStepProposal(null); setSelectedSteps(new Set()); setStepSuggestionError(''); }}
              placeholder="Describe the result in a sentence or two."
              className="w-full resize-y rounded-md border border-control bg-well px-3 py-2.5 text-[13px] leading-relaxed text-content placeholder-content-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          </div>
        </div>

        {showProjectSelect && (
          <label className="block space-y-1.5">
            <span className={labelClass}>Project</span>
            <select value={activeProject?.id ?? ''} disabled={suggestingSteps} onChange={event => { setSelectedProjectId(event.target.value); setLinkedRequest(null); setStepProposal(null); setSelectedSteps(new Set()); setStepSuggestionError(''); }} className={fieldClass}>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
        )}

        <div className="space-y-1.5">
          <span className={labelClass}>Due date {requiredMark}</span>
          <div className="flex flex-wrap items-center gap-1">
            <DatePicker
              value={dueDate}
              onChange={setDueDate}
              required
              buttonClassName={`${fieldClass} h-9 text-xs`}
              className="w-full sm:w-48"
              aria-label="Task due date"
            />
            {DUE_DATE_SHORTCUTS.map(shortcut => {
              const value = format(shortcut.date(), 'yyyy-MM-dd');
              return (
                <button key={shortcut.label} type="button" aria-pressed={dueDate === value} onClick={() => setDueDate(value)} className={chipClass(dueDate === value)}>
                  {shortcut.label}
                </button>
              );
            })}
          </div>
        </div>

        {canSuggestSteps && (
          <section className="space-y-2 rounded-md border border-divider p-3" aria-label="Optional task breakdown">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void suggestSteps()}
                disabled={!title.trim() || !activeProject || suggestingSteps}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-divider px-2.5 text-[12px] font-medium text-content-secondary hover:bg-surface-high hover:text-content disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-link" />
                {suggestingSteps ? 'Thinking…' : stepProposal ? 'Suggest again' : 'Suggest steps with Alpha'}
              </button>
              {!stepProposal && <span className="text-[11.5px] text-content-muted">Optional</span>}
            </div>
            {stepSuggestionError && <p role="alert" className="text-xs text-status-danger">{stepSuggestionError}</p>}
            {suggestingSteps && <p role="status" className="text-xs text-content-muted">Alpha is drafting steps for you to review.</p>}
            {stepProposal && (
              <div className="space-y-2">
                <p className="text-[11.5px] text-content-secondary">Choose the steps to create as linked tasks. They will wait in Backlog until someone moves them forward.</p>
                <ul className="space-y-1.5">
                  {stepProposal.epics.map((step, index) => (
                    <li key={`${step.title}-${index}`}>
                      <label className="flex cursor-pointer gap-2.5 rounded-md border border-divider p-2.5 hover:bg-surface-high">
                        <input
                          type="checkbox"
                          checked={selectedSteps.has(index)}
                          onChange={() => setSelectedSteps(current => {
                            const next = new Set(current);
                            if (next.has(index)) next.delete(index); else next.add(index);
                            return next;
                          })}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-brand-500"
                        />
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-medium text-content">{step.title}</span>
                          <span className="mt-0.5 block text-[11.5px] leading-relaxed text-content-secondary">{step.outcome}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <div className="border-t border-divider pt-4">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1.5">
                <span className={labelClass}>Status</span>
                <select value={safeStatus} onChange={event => setStatus(event.target.value as IssueStatus)} className={fieldClass}>
                  {TASK_STATUSES.filter(item => item.id !== 'agent_running').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>Priority</span>
                <select value={priority} onChange={event => setPriority(event.target.value as IssuePriority)} className={fieldClass}>
                  {TASK_PRIORITIES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>Assignee</span>
                <select value={assignee} onChange={event => setAssignee(event.target.value)} className={fieldClass}>
                  <option value="">Unassigned</option>
                  {assignsOthers(role)
                    // Project managers and admins hand out work to anyone in the workspace.
                    ? assigneeOptions(users, assignee).map(option => <option key={option.login} value={option.login}>{option.label}</option>)
                    : identity && <option value={identity.login}>Me ({identity.login})</option>}
                </select>
              </label>
            </div>

            {canLinkRequests && requestFixed && linkedRequest && <div className="space-y-1">
              <span className={labelClass}>Client request</span>
              <p className="truncate text-[13px] text-content">
                {linkedRequest.reference && <span className="mr-1.5 font-mono text-[12px] text-content-secondary">{linkedRequest.reference}</span>}
                {linkedRequest.title}
              </p>
              <span className="block text-[11.5px] text-content-muted">The client follows this task’s progress on their request.</span>
            </div>}

            {canLinkRequests && !requestFixed && (linkedRequest || (openRequests && openRequests.length > 0)) && <label className="block space-y-1.5">
              <span className={labelClass}>Client request <span className="font-normal text-content-muted">Optional</span></span>
              <select value={linkedRequest?.ticketId ?? ''} className={fieldClass}
                onChange={event => {
                  const picked = openRequests?.find(item => item.ticketId === event.target.value);
                  setLinkedRequest(picked ? { ticketId: picked.ticketId, title: picked.title, source: 'task_dialog' } : null);
                }}>
                <option value="">Not for a client request</option>
                {linkedRequest && !openRequests?.some(item => item.ticketId === linkedRequest.ticketId)
                  && <option value={linkedRequest.ticketId}>{linkedRequest.title}</option>}
                {(openRequests ?? []).map(item => <option key={item.ticketId} value={item.ticketId}>
                  {item.title}{item.clientName ? ` · ${item.clientName}` : ''}
                </option>)}
              </select>
              <span className="block text-[11.5px] text-content-muted">Link it when the client asked for this work: they follow the task’s progress on their request.</span>
            </label>}

            <button
              type="button"
              aria-expanded={showExtras}
              aria-controls={`${ids}-extras`}
              onClick={() => setShowExtras(!showExtras)}
              className="flex items-center gap-1.5 text-[12px] font-medium text-content-secondary hover:text-content"
            >
              <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${showExtras ? '' : '-rotate-90'}`} />
              Labels and checklist
              {extrasSummary && <span className="font-normal text-content-muted">· {extrasSummary}</span>}
            </button>

            {showExtras && <div id={`${ids}-extras`} className="space-y-4">
              <fieldset>
                <legend className={`mb-1.5 ${labelClass}`}>Labels</legend>
                <div className="flex flex-wrap gap-1.5">
                  {labelChoices.map(label => (
                    <button key={label} type="button" aria-pressed={labels.includes(label)} onClick={() => toggleLabel(label)} className={chipClass(labels.includes(label))}>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex h-8 items-center gap-2 rounded-md border border-dashed border-divider px-2.5">
                  <label htmlFor={`${ids}-new-label`} className="sr-only">New label</label>
                  <input
                    id={`${ids}-new-label`}
                    value={newLabel}
                    onChange={event => setNewLabel(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                        event.preventDefault();
                        addLabel();
                      }
                    }}
                    placeholder="Add your own label"
                    className="min-w-0 flex-1 bg-transparent text-[12.5px] text-content placeholder-content-muted focus:outline-none"
                  />
                  <button type="button" onClick={addLabel} disabled={!newLabel.trim()} className="text-xs font-semibold text-link disabled:opacity-40">
                    Add
                  </button>
                </div>
              </fieldset>

              <section aria-labelledby={`${ids}-subtasks`} className="space-y-2">
                <div className="flex items-center gap-2">
                  <h4 id={`${ids}-subtasks`} className={labelClass}>Checklist items</h4>
                  {subtasks.length > 0 && <span className="text-xs tabular-nums text-content-muted">{kept.length} of {subtasks.length} kept</span>}
                </div>
                {subtasks.length > 0 && (
                  <ul className="space-y-0.5">
                    {subtasks.map(subtask => (
                      <li key={subtask.key} className="flex min-h-8 items-center gap-2.5 rounded-md px-2 hover:bg-surface-high">
                        <input
                          id={`${ids}-${subtask.key}`}
                          type="checkbox"
                          checked={subtask.keep}
                          onChange={() => setSubtasks(prev => prev.map(item => (item.key === subtask.key ? { ...item, keep: !item.keep } : item)))}
                          className="h-3.5 w-3.5 accent-brand-500"
                        />
                        <label htmlFor={`${ids}-${subtask.key}`} className={`flex-1 cursor-pointer text-[13px] ${subtask.keep ? 'text-content' : 'text-content-muted line-through'}`}>
                          {subtask.title}
                        </label>
                        <button type="button" aria-label={`Remove ${subtask.title}`} onClick={() => setSubtasks(prev => prev.filter(item => item.key !== subtask.key))} className="rounded p-1 text-content-muted hover:text-content">
                          <X aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex h-9 items-center gap-2 rounded-md border border-dashed border-divider px-2.5">
                  <label htmlFor={`${ids}-new-subtask`} className="sr-only">New checklist item</label>
                  <input
                    id={`${ids}-new-subtask`}
                    value={newSubtask}
                    onChange={event => setNewSubtask(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                        event.preventDefault();
                        addSubtask();
                      }
                    }}
                    placeholder="Add a checklist item"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-content placeholder-content-muted focus:outline-none"
                  />
                  <button type="button" onClick={addSubtask} disabled={!newSubtask.trim()} className="text-xs font-semibold text-link disabled:opacity-40">
                    Add
                  </button>
                </div>
              </section>
            </div>}
          </div>
        </div>
      </div>
    </Modal>
  );
};
