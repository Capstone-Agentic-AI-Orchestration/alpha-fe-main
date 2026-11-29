import React from 'react';
import { MessageSquare, Sparkles } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { isDesktop } from '@/shared/desktop';
import type { IssueBuildStatus } from '@/shared/services/apiService';
import type { Issue } from '@/shared/types';
import { BuildRequestPanel } from './BuildRequestPanel';

export type SpecState = 'none' | 'draft' | 'approved' | 'stale';

interface TaskBuildPanelProps {
  onOpenTask?: (id: string, projectId: string) => void;
  onOpenBuildChat?: (issue: Issue) => void;
  onOpenThread?: (threadId: string) => Promise<boolean> | boolean;
  issue: Issue;
  build?: IssueBuildStatus;
  canStartBuild: boolean;
  specState: SpecState;
  onPlanBuild: (issue: Issue) => void;
  onBuildChanged?: () => void;
}

const BUILD_STATUS_COPY: Record<string, { title: string; detail: string }> = {
  planning: { title: 'Planning the work', detail: 'Follow the plan and approve the next step in chat.' },
  awaiting_plan_approval: { title: 'Plan ready to review', detail: 'Review the plan and approve or revise it in chat.' },
  executing: { title: 'Building now', detail: 'Follow progress and continue the build in chat.' },
  validating: { title: 'Checking the work', detail: 'Follow verification and any recovery steps in chat.' },
  awaiting_approval: { title: 'Ready for your review', detail: 'Review the changes and decide what happens next in chat.' },
  publishing: { title: 'Publishing the changes', detail: 'Follow the pull request handoff in chat.' },
  blocked: { title: 'Recovery needs review', detail: 'Inspect the failure and choose a recovery action in chat.' },
  recovery_required: { title: 'Execution was interrupted', detail: 'Review the saved work and continue in chat.' },
  paused: { title: 'Build paused', detail: 'Resume or continue the build in chat.' },
  cancelling: { title: 'Stopping the build', detail: 'The runner is finishing its stop request.' },
  completed: { title: 'Build complete', detail: 'Open chat to review the final report and pull request.' },
  failed: { title: 'Build stopped', detail: 'Review the saved result and next steps in chat.' },
  cancelled: { title: 'Build stopped', detail: 'Open chat to review the saved result or plan again.' }
};

function statusCopy(status: string): { title: string; detail: string } {
  return BUILD_STATUS_COPY[status] ?? { title: status.replace(/_/g, ' '), detail: 'Open chat to follow this build.' };
}

function specNoteFor(state: SpecState): string {
  switch (state) {
    case 'draft': return 'The feature spec is still a draft. Approve it so the build follows its checklist.';
    case 'stale': return 'The task changed after its feature spec was approved. Approve the spec again before building.';
    case 'approved': return 'The build will follow the approved feature spec.';
    default: return '';
  }
}

function startMessageFor(role: string, canStartBuild: boolean): string {
  if (role === 'pm') return 'A developer can plan and run this task.';
  if (canStartBuild) return 'Build with Alpha to plan this task.';
  return '';
}

function BuildStatusView({ issue, build, status, canOpenChat, onOpenBuildChat, onOpenThread }: {
  issue: Issue;
  build?: IssueBuildStatus;
  status: string;
  canOpenChat: boolean;
  onOpenBuildChat?: (issue: Issue) => void;
  onOpenThread?: (threadId: string) => Promise<boolean> | boolean;
}) {
  const copy = statusCopy(status);
  const openBuildChat = () => {
    if (onOpenBuildChat) onOpenBuildChat(issue);
    else if (build?.threadId) void onOpenThread?.(build.threadId);
  };
  const buttonText = status === 'blocked' || status === 'recovery_required' ? 'Review recovery in chat' : 'Open build in chat';
  return <section role="status" className="space-y-2 rounded-md border border-divider bg-surface p-3">
    <div>
      <h3 className="text-[13px] font-semibold text-content">{copy.title}</h3>
      <p className="mt-1 text-[12.5px] leading-relaxed text-content-secondary">{copy.detail}</p>
      {build?.workspaceLost && <p className="mt-1 text-[12px] text-status-warning">The saved working copy is unavailable. Chat has the current recovery options.</p>}
    </div>
    {canOpenChat && <button type="button" onClick={openBuildChat} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-action px-3 text-[12.5px] font-semibold text-on-action hover:bg-action-hover">
      <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
      {buttonText}
    </button>}
  </section>;
}

function BuildStartView({ issue, build, canStartBuild, specState, role, requestPending, onPlanBuild }: {
  issue: Issue;
  build?: IssueBuildStatus;
  canStartBuild: boolean;
  specState: SpecState;
  role: string;
  requestPending: boolean;
  onPlanBuild: (issue: Issue) => void;
}) {
  const specNote = specNoteFor(specState);
  const startMessage = startMessageFor(role, canStartBuild);
  return <>
    <p className="text-[13px] text-content-muted">No build yet. {startMessage}</p>
    {specNote && <p className={`text-[12.5px] ${specState === 'approved' ? 'text-content-secondary' : 'text-status-warning'}`}>{specNote}</p>}
    {canStartBuild && !build?.blocker && !requestPending && <button type="button" disabled={specState === 'stale'} onClick={() => onPlanBuild(issue)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-divider px-3 text-[12.5px] font-medium text-content-secondary hover:bg-surface-high disabled:opacity-40">
      <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-link" /> Build with Alpha
    </button>}
  </>;
}

function BuildStateView({ hasRun, issue, build, status, canOpenChat, onOpenBuildChat, onOpenThread, canStartBuild, specState, role, requestPending, onPlanBuild }: {
  hasRun: boolean;
  issue: Issue;
  build?: IssueBuildStatus;
  status: string;
  canOpenChat: boolean;
  onOpenBuildChat?: (issue: Issue) => void;
  onOpenThread?: (threadId: string) => Promise<boolean> | boolean;
  canStartBuild: boolean;
  specState: SpecState;
  role: string;
  requestPending: boolean;
  onPlanBuild: (issue: Issue) => void;
}) {
  if (hasRun) {
    return <BuildStatusView issue={issue} build={build} status={status} canOpenChat={canOpenChat} onOpenBuildChat={onOpenBuildChat} onOpenThread={onOpenThread} />;
  }
  if (build?.fresh === false) return <p role="status" className="text-[13px] text-content-muted">Build status unavailable. Reconnect or refresh before starting a build.</p>;
  return <BuildStartView issue={issue} build={build} canStartBuild={canStartBuild} specState={specState} role={role} requestPending={requestPending} onPlanBuild={onPlanBuild} />;
}

/** The Kanban shows build status; execution and every build decision live in project chat. */
export const TaskBuildPanel: React.FC<TaskBuildPanelProps> = ({
  issue, build, canStartBuild, specState, onPlanBuild, onBuildChanged, onOpenTask, onOpenBuildChat, onOpenThread
}) => {
  const { can, role, visibleTabs } = useApp();
  if (!isDesktop) {
    const message = role === 'client'
      ? 'The team builds this task. You can review shared task outcomes here.'
      : 'Open this task in Alpha desktop to plan and run its build.';
    return <p className="text-[13px] text-content-muted">{message}</p>;
  }

  const hasRun = Boolean(build?.runId);
  const status = build?.status ?? 'none';
  const requestPending = ['waiting', 'planning'].includes(build?.request?.status ?? '');
  const canOpenChat = can('manage_chat') && visibleTabs.includes('chat') && Boolean(onOpenBuildChat || (build?.threadId && onOpenThread));

  return <div className="space-y-3">
    <BuildRequestPanel issue={issue} build={build} onChanged={onBuildChanged} onOpenTask={onOpenTask} onOpenThread={onOpenThread} />
    <BuildStateView hasRun={hasRun} issue={issue} build={build} status={status} canOpenChat={canOpenChat} onOpenBuildChat={onOpenBuildChat} onOpenThread={onOpenThread} canStartBuild={canStartBuild} specState={specState} role={role} requestPending={requestPending} onPlanBuild={onPlanBuild} />
  </div>;
};
