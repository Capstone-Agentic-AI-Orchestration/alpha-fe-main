import type { Issue, IssuePriority, IssueStatus } from '@/shared/types';
import { ACTIVE_BUILD_STATUSES } from './BuildChip';
import type { Assignment } from './assignment';

/**
 * The board's lifecycle, in the order a task moves through it.
 *
 * The details drawer draws this as a track you can click, so the order here is
 * the order people read left to right.
 */
export const TASK_STATUSES: { id: IssueStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'Todo' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'agent_running', label: 'Building' },
  { id: 'review', label: 'In review' },
  { id: 'done', label: 'Done' }
];

export const TASK_PRIORITIES: { id: IssuePriority; label: string }[] = [
  { id: 'urgent', label: 'Urgent' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
  { id: 'none', label: 'No priority' }
];

export const statusLabel = (status: IssueStatus) =>
  TASK_STATUSES.find(item => item.id === status)?.label ?? status;

export const priorityLabel = (priority: IssuePriority) =>
  TASK_PRIORITIES.find(item => item.id === priority)?.label ?? priority;

function withoutTrailingPunctuation(value: string, punctuation: string): string {
  let end = value.length;
  while (end > 0 && punctuation.includes(value[end - 1])) end--;
  return value.slice(0, end);
}

/** Build states in which the build, not the person, is what the task waits on. */
export const BUILD_DECISION_STATUSES = new Set(['awaiting_plan_approval', 'awaiting_approval', 'blocked', 'recovery_required']);

/** The backend's stop reason for a build whose working copy, and its unpublished commits, are gone. */
export const BUILD_WORKSPACE_LOST_PREFIX = 'Build working copy lost:';

/** The plain sentence inside a lost-working-copy reason or error, or undefined for anything else. */
export function lostWorkingCopyText(message: string | undefined): string | undefined {
  const at = message?.indexOf(BUILD_WORKSPACE_LOST_PREFIX) ?? -1;
  return at < 0 ? undefined : message!.slice(at + BUILD_WORKSPACE_LOST_PREFIX.length).trim();
}

export interface TaskStage {
  /** The column the task sits in on the list, the board, the calendar and the details panel. */
  column: IssueStatus;
  /** The build is waiting on a person: a plan to approve, work to review, or a recovery to choose. */
  needsYou: boolean;
  /** A build holds the task, so its status follows the build and cannot be moved by hand. */
  buildOwned: boolean;
}

/**
 * Where a task is, worked out once for every view.
 *
 * A task's stored status and its build's status are separate values. Each view
 * used to pick its own winner, so one task read Todo in the list, Building on the
 * board and "Ready for your review" in its panel. Every view now asks this.
 */
export function taskStage(issue: Pick<Issue, 'status'>, buildStatus?: string, workspaceLost = false): TaskStage {
  const buildOwned = ACTIVE_BUILD_STATUSES.has(buildStatus ?? '');
  if (issue.status === 'done' || !buildOwned) return { column: issue.status, needsYou: false, buildOwned };
  // Nothing left to review: the build can only be stopped, so it is not "In review".
  if (workspaceLost) return { column: 'agent_running', needsYou: true, buildOwned };
  return { ...buildStage(buildStatus as string), buildOwned };
}

/**
 * The column and attention flag for a task whose build is still active.
 *
 * Called only with a status from ACTIVE_BUILD_STATUSES:
 *   planning, executing, validating, publishing, cancelling  (agents are working)
 *   awaiting_plan_approval, paused, blocked, recovery_required  (waiting on a person, not finished)
 *   awaiting_approval  (finished, waiting for final review)
 */
function buildStage(buildStatus: string): Omit<TaskStage, 'buildOwned'> {
  switch (buildStatus) {
    // The work is done and only the person's approval is missing: that is a review.
    case 'awaiting_approval':
      return { column: 'review', needsYou: true };
    // Unfinished work stopped on a person: still Building, but flagged.
    case 'awaiting_plan_approval':
    case 'paused':
    case 'blocked':
    case 'recovery_required':
      return { column: 'agent_running', needsYou: true };
    // Agents are working, or the build is stopping by itself.
    default:
      return { column: 'agent_running', needsYou: false };
  }
}

/** Labels people chose. Labels starting with `alpha:` are Alpha's own bookkeeping. */
export function visibleLabels(labels: readonly string[]): string[] {
  return labels.filter(label => !label.startsWith('alpha:'));
}

/**
 * Subtasks suggested from what the author already wrote.
 *
 * Only the description is used: bullet or numbered lines become one subtask
 * each, otherwise each sentence does. Nothing is invented, which is the point —
 * the old "agent" mode added three fixed subtasks to every task whatever it
 * said, and nobody could tell them from real work.
 */
export function suggestSubtasks(description: string, limit = 6): string[] {
  const text = description.trim();
  if (!text) return [];
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const listed = lines
    .filter(line => /^([-*•]|\d+[.)])\s+/.test(line))
    .map(line => line.replace(/^([-*•]|\d+[.)])\s+/, ''));
  const pieces = listed.length
    ? listed
    : text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of pieces) {
    const cleaned = withoutTrailingPunctuation(raw.trim(), '.;:!?');
    if (cleaned.split(/\s+/).length < 3) continue;
    const sentence = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    const key = sentence.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence);
    if (result.length >= limit) break;
  }
  return result;
}

/** The message a developer's chat opens with when they pick a task up from the board. */
export function taskHandoffMessage(issue: Pick<Issue, 'identifier' | 'title'>): string {
  return `Please work on ${issue.identifier}: ${withoutTrailingPunctuation(issue.title.trim(), '.!?')}.`;
}

/**
 * What the agent receives with a hand-off: the typed message, then the task.
 *
 * The person sees and edits only their own sentence; the task's description and
 * open subtasks travel with it so the agent does not have to ask for them.
 */
export function taskHandoffContext(issue: Pick<Issue, 'identifier' | 'title' | 'description' | 'subtasks'>): string {
  const parts = [`Task ${issue.identifier}: ${issue.title.trim()}`];
  const description = issue.description?.trim();
  if (description) parts.push(description.slice(0, 3_500));
  const open = issue.subtasks.filter(subtask => !subtask.completed).map(subtask => `- ${subtask.title}`);
  if (open.length) parts.push(`Open subtasks:\n${open.join('\n')}`);
  return parts.join('\n\n');
}

export type NextStepAction =
  | 'open_chat'
  | 'handoff_chat'
  | 'assign_me'
  | 'move_todo'
  | 'move_review'
  | 'mark_done'
  | 'request_changes'
  | 'reopen'
  | 'open_pr';

export interface NextStep {
  title: string;
  text: string;
  primary?: { label: string; action: NextStepAction };
  secondary?: { label: string; action: NextStepAction };
}

export interface NextStepInput {
  blocker?: { identifier?: string; status: string };
  fresh?: boolean;
  requestStatus?: string;
  status: IssueStatus;
  /** Latest Orchestrator build status for the task, if any. */
  buildStatus?: string;
  /** The build's working copy and its unpublished work are gone: it can only be stopped. */
  buildLost?: boolean;
  buildActive: boolean;
  canManageIssues: boolean;
  /** Whose task this is for the reader. Only the assignee starts work on it, in chat. */
  assignment: Assignment;
  /** Who it is assigned to, when it is someone else. */
  assigneeName?: string;
  /** The reader may take this task while it is unassigned. */
  canTakeTask: boolean;
  /** The task's pull request, once a build has opened one. */
  prUrl?: string;
  /** The role can use project chat, so a task can be handed to it. */
  canHandOffToChat: boolean;
  /** A chat thread already exists for this task's build. */
  hasBuildChat: boolean;
}

/**
 * The one thing to do next on a task, for this person.
 *
 * Builds start and are decided in chat; the task panel only says where the
 * work stands and opens that chat. Only the person a task is assigned to is
 * offered to start work on it.
 */
export function nextStepFor(input: NextStepInput): NextStep {
  if (input.fresh === false) return { title: 'Build status unavailable', text: 'Reconnect or refresh before changing the build.' };
  const openChat = (label: string) => input.hasBuildChat ? { label, action: 'open_chat' as const } : undefined;
  if (input.blocker && !input.buildActive) return { title: `Waiting for ${input.blocker.identifier ?? 'another build'}`, text: 'A selected repository is reserved. Queue the plan from the task chat when you are ready.', primary: openChat('Open task chat') };
  if (['waiting', 'planning'].includes(input.requestStatus ?? '') && !input.buildActive) return { title: input.requestStatus === 'waiting' ? 'Plan queued' : 'Preparing plan', text: 'Follow the queued plan in its task chat.', primary: openChat('Open task chat') };
  if (input.buildActive && input.buildLost) {
    return { title: 'This build can no longer be approved', text: 'Its working copy was deleted with the project folder, so the reviewed changes cannot be published. Review the saved result and stop the build from chat.', primary: openChat('Open in chat') };
  }
  if (input.buildActive) {
    switch (input.buildStatus) {
      case 'awaiting_plan_approval':
        return { title: 'Plan ready to approve', text: 'Review the plan in chat. Nothing in the code changes until it is approved.', primary: openChat('Review the plan in chat') };
      case 'awaiting_approval':
        return { title: 'Ready for review', text: 'Review the changes in chat, then approve them or send them back.', primary: openChat('Review changes in chat') };
      case 'blocked':
      case 'recovery_required':
        return { title: 'Recovery needs review', text: 'Inspect the failed step, saved work and recovery actions in chat.', primary: openChat('Review recovery in chat') };
      case 'paused':
        return { title: 'Build paused', text: 'Resume it from chat when you are ready.', primary: openChat('Open build in chat') };
      default:
        return { title: 'Building now', text: 'Follow the build and its next steps in chat.', primary: openChat('Follow build in chat') };
    }
  }

  const mine = input.assignment === 'mine';
  const handoff = mine && input.canHandOffToChat ? { label: 'Work on this in chat', action: 'handoff_chat' as const } : undefined;
  const take = input.assignment === 'unassigned' && input.canTakeTask ? { label: 'Assign to me', action: 'assign_me' as const } : undefined;
  const toReview = input.status === 'in_progress' && input.canManageIssues ? { label: 'Move to review', action: 'move_review' as const } : undefined;

  switch (input.status) {
    case 'done':
      return {
        title: 'Done',
        text: 'This task is finished.',
        secondary: input.canManageIssues ? { label: 'Reopen', action: 'reopen' } : undefined
      };
    case 'review':
      // An approved build already opened a pull request: the remaining step is merging it, not a second review.
      if (input.prUrl) {
        return {
          title: 'Pull request open',
          text: 'Merge it on GitHub, then mark the task done.',
          primary: { label: 'Open pull request', action: 'open_pr' },
          secondary: input.canManageIssues ? { label: 'Mark done', action: 'mark_done' } : undefined
        };
      }
      if (handoff && !input.canManageIssues) {
        return { title: 'In review', text: 'Waiting for a reviewer. If changes come back, pick it up in chat.', primary: handoff };
      }
      return {
        title: 'Ready for review',
        text: 'Check the work, then mark it done or send it back with a comment.',
        primary: input.canManageIssues ? { label: 'Mark done', action: 'mark_done' } : undefined,
        secondary: input.canManageIssues ? { label: 'Request revisions', action: 'request_changes' } : undefined
      };
    case 'backlog':
      return {
        title: 'Not planned yet',
        text: 'Move it to Todo when it is ready to be picked up.',
        primary: input.canManageIssues ? { label: 'Move to Todo', action: 'move_todo' } : undefined,
        secondary: handoff ?? take
      };
    default:
      if (handoff) {
        return {
          title: 'Pick this up in chat',
          text: 'Opens the project chat with a message ready to send and this task attached. Plan and build it there. Nothing is sent until you press Send.',
          primary: handoff,
          secondary: toReview
        };
      }
      if (mine) {
        return { title: 'Assigned to you', text: 'Open it in Alpha desktop to work on it in chat.', primary: toReview };
      }
      if (input.assignment === 'unassigned') {
        return {
          title: 'Not assigned yet',
          text: 'Assign it to someone to start work. Whoever is assigned plans and builds it in chat.',
          primary: take,
          secondary: toReview
        };
      }
      return {
        title: `Assigned to ${input.assigneeName ?? 'someone else'}`,
        text: 'They plan and build it in chat. You can follow its progress here.',
        primary: toReview
      };
  }
}

/**
 * The comments to show on a task: people's only (the project manager, the
 * client, developers). Agents and Alpha no longer comment on cards; anything
 * they wrote before stays out of sight, and out of the count.
 */
export function peopleComments<T extends Pick<Issue['comments'][number], 'authorType'>>(comments: readonly T[] | undefined): T[] {
  return (comments ?? []).filter(comment => comment.authorType === 'user');
}

/** Two-letter initials for a person's avatar. */
export function initialsOf(name: string): string {
  return name.replace(/[^a-zA-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
}
