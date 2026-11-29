import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { apiService, type IssueBuildStatus, userMessage } from '@/shared/services/apiService';
import type { Issue } from '@/shared/types';

type BuildRequestPanelProps = {
  issue: Issue;
  build?: IssueBuildStatus;
  onChanged?: () => void;
  onOpenTask?: (id: string, projectId: string) => void;
  onOpenThread?: (threadId: string) => Promise<boolean> | boolean;
};

function requestHeading(build: IssueBuildStatus | undefined, pending: boolean): string {
  if (build?.fresh === false) return 'Build status unavailable';
  if (build?.request?.status === 'planning') return 'Preparing plan';
  if (pending) return 'Plan queued';
  if (build?.blocker) return `Waiting for ${build.blocker.identifier ?? 'another build'}`;
  return 'Planning needs review';
}

function requestDescription(build: IssueBuildStatus | undefined): string {
  if (build?.fresh === false) return 'Reconnect or refresh before changing the build.';
  if (build?.request?.reason) return build.request.reason;
  if (build?.blocker) {
    return `A selected repository is reserved by a ${build.blocker.status.replace(/_/g, ' ')} build. Waiting does not cancel either task.`;
  }
  return 'Your request is saved on this desktop. Code changes require plan approval.';
}

export function BuildRequestPanel({ issue, build, onChanged, onOpenTask, onOpenThread }: BuildRequestPanelProps) {
  const { can } = useApp();
  const [instructions, setInstructions] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const blocker = build?.blocker;
  const request = build?.request;
  const pending = Boolean(request && ['waiting', 'planning'].includes(request.status));
  const allowed = can('run_builds') && can('manage_chat') && build?.fresh !== false;
  const showPanel = Boolean(blocker || request || build?.fresh === false);
  const showQueueAction = Boolean(allowed && blocker && !pending);
  const showRemoveAction = Boolean(allowed && request?.status === 'waiting');
  if (!showPanel) return null;

  const openPlanInChat = async () => {
    if (!request?.threadId || !onOpenThread) return;
    if (!(await onOpenThread(request.threadId))) {
      setError('The plan is saved, but its chat could not be opened. Refresh the chat list and try again.');
    }
  };

  const queuePlan = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await apiService.requestIssueBuild(issue.projectId, issue.id, {
        requestId: crypto.randomUUID(), instructions, queue: true
      });
      if (['failed', 'needs_review', 'cancelled'].includes(result.status)) {
        throw new Error(result.reason ?? 'The plan could not be queued.');
      }
      onChanged?.();
      if (onOpenThread && !(await onOpenThread(result.threadId))) {
        setError('The plan was queued, but its chat could not be opened. Refresh the chat list and open the task conversation.');
      }
    } catch (failure) {
      setError(userMessage(failure, 'The plan was not queued.'));
    } finally {
      setBusy(false);
    }
  };

  const removeQueuedPlan = async () => {
    if (!request) return;
    setBusy(true);
    setError('');
    try {
      await apiService.cancelBuildRequest(issue.projectId, request.id);
      onChanged?.();
    } catch (failure) {
      setError(userMessage(failure, 'The queued request was not removed.'));
    } finally {
      setBusy(false);
    }
  };

  return <section aria-label="Planning request" className="space-y-2 rounded-md border border-divider bg-well p-3 text-[12.5px] text-content-secondary">
    <h3 className="font-semibold">{requestHeading(build, pending)}</h3>
    <p>{requestDescription(build)}</p>
    {request?.threadId && onOpenThread && <button type="button" className="text-link" onClick={openPlanInChat}>Open plan in chat</button>}
    {blocker?.issueId && blocker.projectId && onOpenTask && <button type="button" className="text-link" onClick={() => onOpenTask(blocker.issueId!, blocker.projectId!)}>Open {blocker.identifier ?? 'blocking task'}</button>}
    {showQueueAction && <>
      <label className="block">Developer instructions (optional)
        <textarea rows={2} maxLength={2000} value={instructions} onChange={event => setInstructions(event.target.value)} className="mt-1 w-full rounded border border-control bg-well p-2" />
      </label>
      <button type="button" disabled={busy} className="rounded border border-control px-3 py-1 text-link" onClick={queuePlan}>Queue plan</button>
    </>}
    {showRemoveAction && <button type="button" disabled={busy} className="text-link" onClick={removeQueuedPlan}>Remove queued request</button>}
    {error && <p role="alert" className="text-status-danger">{error}</p>}
  </section>;
}
