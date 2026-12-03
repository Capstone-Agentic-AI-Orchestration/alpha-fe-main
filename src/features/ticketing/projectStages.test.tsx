import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildName, nextActionLine, parseStageBadge, parseStageResult, parseStageSummary, revisionAllowance, shownStage, stageEventLine, stageSteps,
  type StageSummary } from './projectStages';
import { parseConversation, conversationChatMessages } from './projectConversation';
import { ProjectStageTracker } from './ProjectStageTracker';
import { ClientStagePanel } from './ClientStagePanel';
import { PmStagePanel } from './PmStagePanel';
import type { ClientProject } from './clientApi';

const raw = {
  stage: 'poc', stageLabel: 'Proof of concept', revisionLimit: 3, revisionsUsed: 0, version: 4, stageChangedAt: '2026-11-20T10:00:00Z',
  nextAction: null, contract: null, rounds: [], requests: [], final: null,
};
const summary = (patch: Partial<StageSummary> = {}): StageSummary => ({ ...parseStageSummary(raw), ...patch });
const project: ClientProject = { workspaceId: 'w', projectId: 'p', name: 'Project', updatedAt: '2026-11-20T10:00:00Z', intakeOptionId: 'o', preview: null };

describe('project stage model', () => {
  it('reads a stage summary strictly', () => {
    const value = parseStageSummary(raw);
    expect(value).toMatchObject({ stage: 'poc', nextAction: null });
    // Nothing about POC documents or mockups is kept, even from an older server that still sends them.
    expect(Object.keys(parseStageSummary({ ...raw, poc: null, pocDraft: null, pocHistory: [], pocMockups: [{ id: 'x' }] }))
      .filter(key => key.startsWith('poc'))).toEqual([]);
    expect('clientId' in value).toBe(false);
    expect(parseStageSummary({ ...raw, clientId: 'client-a' }).clientId).toBe('client-a');
    expect(() => parseStageSummary({ ...raw, stage: 'launch' })).toThrow();
    expect(() => parseStageSummary({ ...raw, nextAction: { who: 'someone', kind: 'share_build', label: '' } })).toThrow();
    expect(parseStageSummary({ ...raw, nextAction: { who: 'pm', kind: 'share_build', label: 'Share the next build' } }).nextAction)
      .toEqual({ who: 'pm', kind: 'share_build', label: 'Share the next build' });
    // An older server's POC, mockup and contract steps read as nothing to do, so the panel still loads while the backend catches up.
    for (const kind of ['publish_poc', 'share_poc', 'review_poc', 'start_development', 'complete_poc', 'issue_contract', 'sign_contract', 'countersign_contract']) {
      expect(parseStageSummary({ ...raw, nextAction: { who: 'client', kind, label: 'x' } }).nextAction).toBeNull();
    }
    expect(() => parseStageSummary({ ...raw, nextAction: { who: 'pm', kind: 'launch_rocket', label: 'x' } })).toThrow();
    expect(parseStageResult({ receipt: { operationId: 'op', action: 'stage_set', refId: null, version: 5 }, stage: raw }).receipt.version).toBe(5);
    expect(parseStageBadge({ stage: 'poc', label: 'Proof of concept', waitingOn: null, actionLabel: null })).toMatchObject({ stage: 'poc' });
    expect(parseStageBadge({ stage: 'nope' })).toBeNull();
  });

  it('names a pinned build with the API it was shared with', () => {
    const build = { repository: 'org/app', deploymentId: 'dpl_1', commitSha: 'b'.repeat(40), url: 'https://app-dpl1.vercel.app', verifiedAt: '2026-11-20T10:00:00Z',
      backends: [{ repository: 'org/api', deploymentId: 'dep_1', commitSha: 'c'.repeat(40), url: 'https://api-uat.onrender.com' }] };
    expect(buildName(build)).toBe('build bbbbbbb with API ccccccc');
    expect(buildName({ ...build, backends: [] })).toBe('build bbbbbbb');
  });

  it('names the steps, the allowance and whose turn it is', () => {
    // Three steps. A project left in the old Contract stage reads as the POC.
    expect(stageSteps('poc').map(step => [step.label, step.state])).toEqual([['Proof of concept', 'current'], ['Development', 'upcoming'], ['Completed', 'upcoming']]);
    expect(stageSteps('contract').map(step => step.state)).toEqual(['current', 'upcoming', 'upcoming']);
    expect(stageSteps('development').map(step => step.state)).toEqual(['done', 'current', 'upcoming']);
    expect(stageSteps('completed').map(step => step.state)).toEqual(['done', 'done', 'done']);
    expect(stageSteps('unset').every(step => step.state === 'upcoming')).toBe(true);
    expect([shownStage('unset'), shownStage('contract'), shownStage('development')]).toEqual([null, 'poc', 'development']);
    expect(revisionAllowance({ stage: 'poc', revisionLimit: 3, revisionsUsed: 0 })).toBeNull();
    expect(revisionAllowance({ stage: 'development', revisionLimit: 3, revisionsUsed: 4 })).toBe('Revisions: 3 of 3 used · 1 extra');
    expect(nextActionLine(summary(), 'pm')).toBeNull();
    const developing = summary({ stage: 'development', nextAction: { who: 'pm', kind: 'share_build', label: 'Share the next build' } });
    expect(nextActionLine(developing, 'pm')).toEqual({ mine: true, text: 'Share the next build' });
    expect(nextActionLine(developing, 'client')).toEqual({ mine: false, text: 'Waiting for the project manager' });
  });

  it('tells each side what happened, from their side', () => {
    const set = { action: 'stage_set', refId: null, number: null, name: null, stage: 'development' };
    expect(stageEventLine(set, 'pm', 'pm')).toBe('You set the project’s stage to Development');
    expect(stageEventLine({ ...set, stage: 'poc' }, 'pm', 'client')).toBe('The project manager set the project’s stage to Proof of concept');
    expect(stageEventLine({ ...set, action: 'development_started', stage: null }, 'pm', 'client'))
      .toBe('The project manager started development · The contract was signed in person');
    // Mockup events from before the stage became a plain setting still read.
    const event = { action: 'poc_approved', refId: 'poc-1', number: 2, name: 'Juan Dela Cruz', stage: null };
    expect(stageEventLine(event, 'client', 'pm')).toBe('The client approved POC mockup v2 (signed as Juan Dela Cruz)');
    expect(stageEventLine({ ...event, action: 'poc_published', name: null }, 'pm', 'client')).toBe('The project manager shared POC mockup v2 for review');
    expect(stageEventLine({ ...event, action: 'round_closed', name: null, number: 3 }, 'pm', 'client'))
      .toBe('The project manager closed feedback round 3 · Not sent, not counted');
    expect(stageEventLine({ ...event, action: 'request_completed', name: null, number: null, title: 'Export to PDF' }, 'pm', 'client'))
      .toBe('The project manager finished “Export to PDF”');
  });

  it('shows stage events in the conversation as a line', () => {
    const { items } = parseConversation({ items: [
      { id: 'se:1', kind: 'stage_event', author: 'pm', body: '', createdAt: '2026-11-20T10:00:00Z', request: null, task: null,
        stage: { action: 'stage_set', refId: null, number: null, name: null, stage: 'completed' } },
    ] });
    expect(conversationChatMessages(items, 'client')[0]).toMatchObject({ kind: 'event', body: 'The project manager set the project’s stage to Completed' });
    expect(() => parseConversation({ items: [{ ...items[0], stage: null }] })).toThrow();
  });
});

describe('stage UI', () => {
  it('shows the tracker with the current step, and no turn while the concept is talked through', () => {
    const html = renderToStaticMarkup(<ProjectStageTracker summary={summary()} role="pm" />);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('Proof of concept');
    expect(html).not.toContain('Your turn');
    expect(html).not.toContain('mockup');
    const developing = renderToStaticMarkup(<ProjectStageTracker summary={summary({ stage: 'development', revisionsUsed: 1,
      nextAction: { who: 'pm', kind: 'share_build', label: 'Share the next build' } })} role="pm" />);
    expect(developing).toContain('Revisions: 1 of 3 used');
    expect(developing).toContain('Your turn: Share the next build');
  });

  it('tells the client the project is in the POC, with nothing to approve or sign', () => {
    const props = { api: {} as never, project, busy: false, actionError: '', run: vi.fn() };
    for (const stage of ['poc', 'contract'] as const) {
      const html = renderToStaticMarkup(<ClientStagePanel {...props} summary={summary({ stage })} />);
      expect(html).toContain('Your project is in the proof-of-concept stage');
      for (const gone of ['mockup', 'Approve', 'Ask for changes', 'Sign the contract']) expect(html).not.toContain(gone);
    }
  });

  it('gives the PM a three-way stage switcher, with no mockup versions', () => {
    const props = { api: {} as never, projectId: 'p', clientId: 'c', busy: false, actionError: '', run: vi.fn() };
    const poc = renderToStaticMarkup(<PmStagePanel {...props} summary={summary()} />);
    expect(poc.match(/type="radio"/g)).toHaveLength(3);
    for (const shown of ['Proof of concept', 'Development', 'Completed', 'Current', 'Agreeing the concept']) expect(poc).toContain(shown);
    const checked = (html: string) => html.match(/checked="" value="(\w+)"/)?.[1];
    expect(checked(poc)).toBe('poc');
    // Nothing to move until another stage is picked.
    expect(poc).not.toContain('Move to');
    for (const gone of ['mockup', 'Share POC', 'Earlier versions', 'Available once', 'Start development']) expect(poc).not.toContain(gone);
    // A project left in the old Contract stage shows as the POC.
    expect(checked(renderToStaticMarkup(<PmStagePanel {...props} summary={summary({ stage: 'contract' })} />))).toBe('poc');
    const developing = renderToStaticMarkup(<PmStagePanel {...props} summary={summary({ stage: 'development' })} />);
    expect(checked(developing)).toBe('development');
    expect(developing).toContain('Share a build for feedback');
    // A project from before stages has no current stage: the PM picks one and moves it there.
    const unset = renderToStaticMarkup(<PmStagePanel {...props} summary={summary({ stage: 'unset', stageLabel: 'Stage not set' })} />);
    expect(unset).not.toContain('Current');
    expect(unset).toContain('Move to Proof of concept');
  });
});
