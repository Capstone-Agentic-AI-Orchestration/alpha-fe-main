import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FeatureSpecRecord, Issue, ProjectBuildOrchestration } from '@/shared/types';

vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= globalThis; });

let role: 'dev' | 'pm' = 'dev';
let orchestration: ProjectBuildOrchestration | null = null;
vi.mock('@/app/AppContext', () => ({
  useApp: () => ({
    role,
    visibleTabs: ['chat'],
    can: (capability: string) => role === 'dev' || !['run_builds', 'manage_chat'].includes(capability),
    startIssueBuild: vi.fn(),
    applySavedIssue: vi.fn()
  })
}));
vi.mock('@/shared/desktop', async importOriginal => ({ ...(await importOriginal<typeof import('@/shared/desktop')>()), isDesktop: true }));
vi.mock('@/features/chat/BuildReviewTab', () => ({ BuildReviewTab: () => <p>Build details content</p> }));
vi.mock('@/features/chat/ChatBuildBodies', () => ({ ReviewBody: () => null }));
vi.mock('@/features/chat/OrchestrationDeliveryPanel', () => ({ OrchestrationDeliveryPanel: () => <p>Delivery status</p> }));
vi.mock('@/features/chat/OrchestrationRecoveryPanel', () => ({ OrchestrationRecoveryPanel: () => <p>Recovery choices</p> }));
vi.mock('@/features/chat/useProjectLiveBuild', () => ({ buildAgentNodes: () => [] }));
vi.mock('./useTaskBuild', async importOriginal => ({
  ...(await importOriginal<typeof import('./useTaskBuild')>()),
  useTaskBuild: () => ({
    snapshot: orchestration ? { canControlOrchestration: true } : null,
    orchestration, loadError: '', refresh: vi.fn(), canControl: true, open: true, running: false
  }),
  useBuildConversation: () => ({ threadId: 'task-abc', messages: [], sending: false, error: '', privateToOwner: false, ask: vi.fn() })
}));

import { TaskBuildPanel } from './TaskBuildPanel';
import { FeatureSpecPanel } from './FeatureSpecPanel';

const issue: Issue = {
  id: 'i1', identifier: 'WEB-19', title: 'Empty states', description: 'Add them.', status: 'todo', priority: 'medium',
  projectId: 'p1', labels: ['alpha:epic'], comments: [], subtasks: [], createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z'
};

function build(status: ProjectBuildOrchestration['run']['status']): ProjectBuildOrchestration {
  return {
    run: { id: 'run-1', status, revision: 7, planVersion: 1, goal: 'Empty states', exclusions: ['No tour.'], repository: 'acme/web', createdAt: '', updatedAt: '' },
    requirements: [
      { id: 'REQ-1', description: 'An empty board explains tasks. Acceptance: (1) A heading shows.' },
      { id: 'REQ-2', description: 'The empty state offers to create a task. Acceptance: (1) The button opens the dialog.' }
    ],
    tasks: [{ id: 't1', title: 'Add the empty state component', description: '', kind: 'frontend', repository: 'acme/web', ownerName: 'Frontend Agent Fixture',
      assignmentReason: '', dependsOn: [], requirementIds: ['REQ-1', 'REQ-2'], acceptanceCriteria: [], requiredChecks: [], scope: { includePaths: [], excludePaths: [] },
      required: true, status: status === 'awaiting_plan_approval' ? 'pending' : 'accepted', revision: 1, attemptCount: 1 }],
    attempts: [{ id: 'a1', taskId: 't1', attemptNumber: 1, agentName: 'Frontend Agent Fixture', status: 'accepted', changedPaths: ['src/EmptyState.tsx'],
      report: { requirementCoverage: [{ requirementId: 'REQ-1', evidence: 'EmptyState renders the heading.' }], criteriaEvidence: [], deliverables: [], reportedChecks: [], blockers: [] } }],
    artifacts: [], findings: []
  } as unknown as ProjectBuildOrchestration;
}

const render = () => renderToStaticMarkup(
  <TaskBuildPanel issue={issue} build={{ issueId: 'i1', projectId: 'p1', runId: 'run-1', threadId: 'task-thread', status: orchestration!.run.status, updatedAt: '', workspaceLost: Boolean(orchestration?.run.workspaceLostReason) }}
    canStartBuild specState="approved" onPlanBuild={() => undefined} onOpenBuildChat={() => undefined} />
);

describe('Kanban build status panel', () => {
  it('shows the plan status and sends approval to the build chat', () => {
    orchestration = build('awaiting_plan_approval');
    const html = render();
    expect(html).toContain('Plan ready to review');
    expect(html).toContain('Review the plan and approve or revise it in chat.');
    expect(html).toContain('Open build in chat');
    expect(html).not.toContain('Approve plan and build');
    expect(html).not.toContain('Revise plan');
  });

  it('shows final review status without exposing review controls in Kanban', () => {
    orchestration = build('awaiting_approval');
    const html = render();
    expect(html).toContain('Ready for your review');
    expect(html).toContain('Open build in chat');
    expect(html).not.toContain('Approve and open pull request');
    expect(html).not.toContain('Send back');
  });

  it('routes a blocked task to recovery in chat without rendering recovery controls', () => {
    orchestration = build('blocked');
    const html = render();
    expect(html).toContain('Recovery needs review');
    expect(html).toContain('Review recovery in chat');
    expect(html).not.toContain('Recovery choices');
    expect(html).not.toContain('Retry run');
  });

  it('shows when the working copy is gone and keeps decisions in chat', () => {
    orchestration = build('awaiting_approval');
    orchestration.run.workspaceLostReason = 'Build working copy lost: The acme/web working copy is no longer connected to its project checkout. Stop it and plan a new build.';
    const html = render();
    expect(html).toContain('The saved working copy is unavailable');
    expect(html).toContain('Open build in chat');
    expect(html).not.toContain('Stop this build');
  });

  it('shows live progress as status and keeps build detail controls out of Kanban', () => {
    orchestration = build('executing');
    const html = render();
    expect(html).toContain('Building now');
    expect(html).toContain('Follow progress and continue the build in chat.');
    expect(html).not.toContain('Build details');
    expect(html).not.toContain('Pause after this step');
  });

  it('hides chat navigation for roles that cannot access the private build conversation', () => {
    role = 'pm';
    try {
      orchestration = build('awaiting_plan_approval');
      const html = render();
      expect(html).not.toContain('Open build in chat');
      expect(html).not.toContain('Approve plan and build');
    } finally {
      role = 'dev';
    }
  });
});
describe('feature spec panel', () => {
  const record = (over: Partial<FeatureSpecRecord> = {}): FeatureSpecRecord => ({
    issueId: 'i1', version: 1, status: 'draft', stale: false, updatedBy: 'maya', updatedAt: '',
    spec: {
      schemaVersion: 1, epicTitle: 'Empty states', summary: 'Developers see what to do next.',
      personas: [{ id: 'P1', name: 'Developer', goal: 'Start quickly.' }],
      journeys: [{ id: 'J1', personaId: 'P1', title: 'Open an empty board', steps: ['Open the project', 'Create the first task'] }],
      requirements: [{ id: 'REQ-1', behavior: 'An empty board explains tasks.', acceptanceCriteria: ['A heading shows.'], journeyIds: ['J1'] }],
      exclusions: [], openQuestions: ['Link to docs?']
    },
    ...over
  });
  const spec = (value: FeatureSpecRecord | null) => ({
    record: value, loaded: true, busy: null, error: '', reload: vi.fn(), draft: vi.fn(), revise: vi.fn(), save: vi.fn(), approve: vi.fn(), remove: vi.fn()
  }) as unknown as Parameters<typeof FeatureSpecPanel>[0]['spec'];

  it('shows personas, journeys and the checklist, and holds approval until questions are answered', () => {
    const html = renderToStaticMarkup(<FeatureSpecPanel issue={issue} spec={spec(record())} />);
    for (const shown of ['Draft', 'As a <span class="font-medium text-content">developer</span>, start quickly.', 'Open the project → Create the first task', 'REQ-1', 'Answer these before approving', 'Link to docs?']) {
      expect(html).toContain(shown);
    }
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Approve spec/);
  });

  it('flags an approved spec that no longer matches the task', () => {
    const html = renderToStaticMarkup(<FeatureSpecPanel issue={issue} spec={spec(record({ status: 'approved', stale: true, spec: { ...record().spec, openQuestions: [] } }))} />);
    expect(html).toContain('Out of date');
    expect(html).toContain('approve it again before the next build');
  });
});
