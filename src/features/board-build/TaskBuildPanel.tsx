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

/** The Kanban shows build status; execution and every build decision live in project chat. */
export const TaskBuildPanel: React.FC<TaskBuildPanelProps> = ({
  issue, build, canStartBuild, specState, onPlanBuild, onBuildChanged, onOpenTask, onOpenBuildChat, onOpenThread
}) => {
  const { can, role, visibleTabs } = useApp();
  if (!isDesktop) {
    return <p className="text-[13px] text-content-muted">{role === 'client' ? 'The team builds this task. You can review shared task outcomes here.' : 'Open this task in Alpha desktop to plan and run its build.'}</p>;
  }

  const hasRun = Boolean(build?.runId);
  const status = build?.status ?? 'none';
  const requestPending = ['waiting', 'planning'].includes(build?.request?.status ?? '');
  const statusCopy = BUILD_STATUS_COPY[status] ?? { title: status.replace(/_/g, ' '), detail: 'Open chat to follow this build.' };
  const specNote = specState === 'draft'
    ? 'The feature spec is still a draft. Approve it so the build follows its checklist.'
    : specState === 'stale'
      ? 'The task changed after its feature spec was approved. Approve the spec again before building.'
      : specState === 'approved' ? 'The build will follow the approved feature spec.' : '';
  const canOpenChat = can('manage_chat') && visibleTabs.includes('chat') && Boolean(onOpenBuildChat || (build?.threadId && onOpenThread));

  return (
    <div className="space-y-3">
      <BuildRequestPanel issue={issue} build={build} onChanged={onBuildChanged} onOpenTask={onOpenTask} onOpenThread={onOpenThread} />
      {hasRun ? (
        <section role="status" className="space-y-2 rounded-md border border-divider bg-surface p-3">
          <div>
            <h3 className="text-[13px] font-semibold text-content">{statusCopy.title}</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-content-secondary">{statusCopy.detail}</p>
            {build?.workspaceLost && <p className="mt-1 text-[12px] text-status-warning">The saved working copy is unavailable. Chat has the current recovery options.</p>}
          </div>
          {canOpenChat && (
            <button type="button" onClick={() => {
              if (onOpenBuildChat) onOpenBuildChat(issue);
              else if (build?.threadId) void onOpenThread?.(build.threadId);
            }} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-action px-3 text-[12.5px] font-semibold text-on-action hover:bg-action-hover">
              <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
              {status === 'blocked' || status === 'recovery_required' ? 'Review recovery in chat' : 'Open build in chat'}
            </button>
          )}
        </section>
      ) : build?.fresh === false ? (
        <p role="status" className="text-[13px] text-content-muted">Build status unavailable. Reconnect or refresh before starting a build.</p>
      ) : (
        <>
          <p className="text-[13px] text-content-muted">No build yet. {canStartBuild ? 'Build with Alpha to plan this task.' : role === 'pm' ? 'A developer can plan and run this task.' : ''}</p>
          {specNote && <p className={`text-[12.5px] ${specState === 'approved' ? 'text-content-secondary' : 'text-status-warning'}`}>{specNote}</p>}
          {canStartBuild && !build?.blocker && !requestPending && (
            <button type="button" disabled={specState === 'stale'} onClick={() => onPlanBuild(issue)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-divider px-3 text-[12.5px] font-medium text-content-secondary hover:bg-surface-high disabled:opacity-40">
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-link" /> Build with Alpha
            </button>
          )}
        </>
      )}
    </div>
  );
};
