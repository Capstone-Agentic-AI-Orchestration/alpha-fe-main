import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildName, nextActionLine, parseStageBadge, parseStageResult, parseStageSummary, revisionAllowance, stageEventLine, stageSteps,
  type StageSummary } from './projectStages';
import { parseConversation, conversationChatMessages } from './projectConversation';
import { ProjectStageTracker } from './ProjectStageTracker';
import { ClientStagePanel } from './ClientStagePanel';
import { PmStagePanel } from './PmStagePanel';
import type { ClientProject } from './clientApi';

const raw = {
  stage: 'poc', stageLabel: 'Proof of concept', revisionLimit: 3, revisionsUsed: 0, version: 4, stageChangedAt: '2026-11-20T10:00:00Z',
  nextAction: { who: 'pm', kind: 'start_development', label: 'Start development once the contract is signed' },
  contract: null, rounds: [], requests: [], final: null,
};
const summary = (patch: Partial<StageSummary> = {}): StageSummary => ({ ...parseStageSummary(raw), ...patch });
const project: ClientProject = { workspaceId: 'w', projectId: 'p', name: 'Project', updatedAt: '2026-11-20T10:00:00Z', intakeOptionId: 'o', preview: null };

describe('project stage model', () => {
  it('reads a stage summary strictly', () => {
    const value = parseStageSummary(raw);
    expect(value).toMatchObject({ stage: 'poc', nextAction: { who: 'pm', kind: 'start_development' }, pocMockups: [] });
    // Nothing about the old written POC is kept, even from an older server; mockups are read when sent.
    expect(Object.keys(parseStageSummary({ ...raw, poc: null, pocDraft: null, pocHistory: [] })).filter(key => key.startsWith('poc'))).toEqual(['pocMockups']);
    const mockup = { id: 'poc-1', number: 1, status: 'published', note: '', buildHash: 'a'.repeat(64), publishedAt: '2026-11-20T10:00:00Z',
      clientNote: null, respondedAt: null, approvedName: null, approvedAt: null,
      build: { repository: 'org/app', deploymentId: 'dpl_1', commitSha: 'b'.repeat(40), url: 'https://app-dpl1.vercel.app', verifiedAt: '2026-11-20T10:00:00Z' } };
    expect(parseStageSummary({ ...raw, pocMockups: [mockup] }).pocMockups[0]).toMatchObject({ number: 1, status: 'published',
      build: { deploymentId: 'dpl_1', backends: null } });
    expect(() => parseStageSummary({ ...raw, pocMockups: [{ ...mockup, build: null }] })).toThrow();
    // The UAT API deployment the mockup was shared with, when the server recorded it.
    const api = { repository: 'org/api', deploymentId: 'dep_1', commitSha: 'c'.repeat(40), url: 'https://api-uat.onrender.com' };
    const withApi = parseStageSummary({ ...raw, pocMockups: [{ ...mockup, build: { ...mockup.build, backends: [api] } }] }).pocMockups[0]!;
    expect(withApi.build.backends).toEqual([api]);
    expect(buildName(withApi.build)).toBe('build bbbbbbb with API ccccccc');
    expect(buildName({ ...withApi.build, backends: [] })).toBe('build bbbbbbb');
    expect(() => parseStageSummary({ ...raw, pocMockups: [{ ...mockup, build: { ...mockup.build, backends: [{ ...api, commitSha: '' }] } }] })).toThrow();
    expect(parseStageSummary({ ...raw, nextAction: { who: 'client', kind: 'review_poc', label: 'Review POC mockup v1' } }).nextAction)
      .toMatchObject({ who: 'client', kind: 'review_poc' });
    expect('clientId' in value).toBe(false);
    expect(parseStageSummary({ ...raw, clientId: 'client-a' }).clientId).toBe('client-a');
    expect(() => parseStageSummary({ ...raw, stage: 'launch' })).toThrow();
    expect(() => parseStageSummary({ ...raw, nextAction: { who: 'someone', kind: 'start_development', label: '' } })).toThrow();
    // An older server's written-POC steps read as nothing to do, so the panel still loads while the backend catches up.
    expect(parseStageSummary({ ...raw, nextAction: { who: 'pm', kind: 'publish_poc', label: 'Publish POC v2' } }).nextAction).toBeNull();
    expect(() => parseStageSummary({ ...raw, nextAction: { who: 'pm', kind: 'launch_rocket', label: 'x' } })).toThrow();
    // An older server's contract steps read as nothing to do, too.
    for (const kind of ['complete_poc', 'issue_contract', 'sign_contract', 'countersign_contract']) {
      expect(parseStageSummary({ ...raw, nextAction: { who: 'client', kind, label: 'x' } }).nextAction).toBeNull();
    }
    expect(parseStageResult({ receipt: { operationId: 'op', action: 'development_started', refId: null, version: 5 }, stage: raw }).receipt.version).toBe(5);
    expect(parseStageBadge({ stage: 'poc', label: 'Proof of concept', waitingOn: 'pm', actionLabel: null })).toMatchObject({ stage: 'poc' });
    expect(parseStageBadge({ stage: 'nope' })).toBeNull();
  });

  it('names the steps, the allowance and whose turn it is', () => {
    // Three steps: the contract is signed in person. A project left in the old Contract stage reads as the end of the POC.
    expect(stageSteps('poc').map(step => [step.label, step.state])).toEqual([['Proof of concept', 'current'], ['Development', 'upcoming'], ['Completed', 'upcoming']]);
    expect(stageSteps('contract').map(step => step.state)).toEqual(['current', 'upcoming', 'upcoming']);
    expect(stageSteps('development').map(step => step.state)).toEqual(['done', 'current', 'upcoming']);
    expect(stageSteps('completed').map(step => step.state)).toEqual(['done', 'done', 'done']);
    expect(stageSteps('unset').every(step => step.state === 'upcoming')).toBe(true);
    expect(revisionAllowance({ stage: 'poc', revisionLimit: 3, revisionsUsed: 0 })).toBeNull();
    expect(revisionAllowance({ stage: 'development', revisionLimit: 3, revisionsUsed: 4 })).toBe('Revisions: 3 of 3 used · 1 extra');
    expect(revisionAllowance({ stage: 'contract', revisionLimit: 3, revisionsUsed: 0 })).toBeNull();
    expect(nextActionLine(summary(), 'pm')).toEqual({ mine: true, text: 'Start development once the contract is signed' });
    expect(nextActionLine(summary(), 'client')).toEqual({ mine: false, text: 'Waiting for the project manager' });
  });

  it('tells each side what happened, from their side', () => {
    const started = { action: 'development_started', refId: null, number: null, name: null, stage: null };
    expect(stageEventLine(started, 'pm', 'pm')).toBe('You started development · The contract was signed in person');
    expect(stageEventLine(started, 'pm', 'client')).toBe('The project manager started development · The contract was signed in person');
    expect(stageEventLine({ ...started, action: 'poc_completed' }, 'pm', 'client')).toBe('The project manager moved the project to the contract stage');
    // POC mockup events.
    const event = { action: 'poc_approved', refId: 'poc-1', number: 2, name: 'Juan Dela Cruz', stage: null };
    expect(stageEventLine(event, 'client', 'pm')).toBe('The client approved POC mockup v2 (signed as Juan Dela Cruz) · Next: the contract');
    expect(stageEventLine({ ...event, action: 'poc_published', name: null }, 'pm', 'client')).toBe('The project manager shared POC mockup v2 for review');
    expect(stageEventLine({ ...event, action: 'poc_changes_requested', name: null }, 'client', 'client')).toBe('You asked for changes to POC mockup v2');
    expect(stageEventLine({ ...event, action: 'round_closed', name: null, number: 3 }, 'pm', 'client'))
      .toBe('The project manager closed feedback round 3 · Not sent, not counted');
    expect(stageEventLine({ ...event, action: 'request_completed', name: null, number: null, title: 'Export to PDF' }, 'pm', 'client'))
      .toBe('The project manager finished “Export to PDF”');
  });

  it('shows stage events in the conversation as a line', () => {
    const { items } = parseConversation({ items: [
      { id: 'se:1', kind: 'stage_event', author: 'pm', body: '', createdAt: '2026-11-20T10:00:00Z', request: null, task: null,
        stage: { action: 'development_started', refId: null, number: null, name: null, stage: null } },
    ] });
    expect(conversationChatMessages(items, 'client')[0]).toMatchObject({ kind: 'event', body: 'The project manager started development · The contract was signed in person' });
    expect(() => parseConversation({ items: [{ ...items[0], stage: null }] })).toThrow();
  });
});

describe('stage UI', () => {
  it('shows the tracker with the current step and the reader’s turn', () => {
    const html = renderToStaticMarkup(<ProjectStageTracker summary={summary()} role="pm" />);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('Proof of concept');
    expect(html).not.toContain('Unlimited changes');
    expect(html).toContain('Your turn: Start development once the contract is signed');
    expect(html).not.toContain('>Contract<');
    const stepsOnly = renderToStaticMarkup(<ProjectStageTracker summary={summary()} role="pm" nextActionControl={null} />);
    expect(stepsOnly).toContain('aria-current="step"');
    expect(stepsOnly).not.toContain('Start development');
    expect(renderToStaticMarkup(<ProjectStageTracker summary={summary({ stage: 'development', revisionsUsed: 1 })} role="pm" />))
      .toContain('Revisions: 1 of 3 used');
  });

  it('walks the client through the POC mockup, then in-person signing', () => {
    const props = { api: {} as never, project, busy: false, actionError: '', run: vi.fn() };
    expect(renderToStaticMarkup(<ClientStagePanel {...props} summary={summary()} />)).toContain('preparing a clickable mockup');
    const build = { repository: 'org/app', deploymentId: 'dpl_1', commitSha: 'b'.repeat(40), url: 'https://app-dpl1.vercel.app', verifiedAt: '2026-11-20T10:00:00Z',
      backends: [{ repository: 'org/api', deploymentId: 'dep_1', commitSha: 'c'.repeat(40), url: 'https://api-uat.onrender.com' }] };
    const mockup = { id: 'poc-1', number: 2, status: 'published' as const, note: 'The whole flow', build, buildHash: 'a'.repeat(64),
      publishedAt: '2026-11-20T10:00:00Z', clientNote: null, respondedAt: null, approvedName: null, approvedAt: null };
    const review = renderToStaticMarkup(<ClientStagePanel {...props} summary={summary({ pocMockups: [mockup] })} />);
    for (const shown of ['POC mockup v2 is ready for your review', 'Open POC mockup v2', 'https://app-dpl1.vercel.app', 'Approve this mockup',
      'Ask for changes', 'as many times as you need']) expect(review).toContain(shown);
    const approved = renderToStaticMarkup(<ClientStagePanel {...props} summary={summary({ pocMockups: [{ ...mockup, status: 'approved',
      approvedName: 'Juan', approvedAt: '2026-11-21T10:00:00Z', respondedAt: '2026-11-21T10:00:00Z' }] })} />);
    expect(approved).toContain('You approved POC mockup v2');
    expect(approved).toContain('arrange to sign the development contract in person');
    // A project left in the old Contract stage shows the same line, with nothing to sign.
    const contract = renderToStaticMarkup(<ClientStagePanel {...props} summary={summary({ stage: 'contract', nextAction: null })} />);
    expect(contract).toContain('arrange to sign the development contract in person');
    expect(contract).not.toContain('Sign the contract');
  });

  it('gives the PM the starting-stage choice, and in POC a mockup to share before development can start', () => {
    const props = { api: {} as never, projectId: 'p', clientId: 'c', busy: false, actionError: '', run: vi.fn() };
    const unset = renderToStaticMarkup(<PmStagePanel {...props} summary={summary({ stage: 'unset' })} />);
    expect(unset).toContain('Where is this project now?');
    // Rounds are fixed at three: the PM never types an included-rounds number.
    expect(unset).not.toContain('Included revision rounds');
    const poc = renderToStaticMarkup(<PmStagePanel {...props} summary={summary()} />);
    for (const shown of ['Proof of concept', 'Share POC mockup v1', 'Start development', 'Available once the client approves a POC mockup']) {
      expect(poc).toContain(shown);
    }
    expect(poc).toMatch(/disabled=""[^>]*aria-haspopup="dialog"/);
    // A project left in the old Contract stage starts development without a mockup.
    const contract = renderToStaticMarkup(<PmStagePanel {...props} summary={summary({ stage: 'contract' })} />);
    expect(contract).toContain('Start development');
    expect(contract).not.toContain('Available once the client approves');
    for (const gone of ['Write the POC', 'Summary of the proposed system', 'Add feature', 'Screens and pages', 'Save draft']) expect(poc).not.toContain(gone);
  });
});
