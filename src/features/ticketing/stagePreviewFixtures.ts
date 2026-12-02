import type { ConversationItem } from './projectConversation';
import {
  INCLUDED_REVISION_ROUNDS, includedRounds,
  type ChangeRequest, type Contract, type PinnedBuild, type PocMockup, type ProjectStage, type RevisionClassification, type RevisionRound,
  type StageNextAction, type StageResult, type StageSummary,
} from './projectStages';
import type { ProjectSla, SlaTerms } from './projectSla';

/** The workspace's standard service levels, as the preview offers them. */
export const PREVIEW_SLA_DEFAULTS: SlaTerms = {
  availabilityTarget: 99.9,
  supportHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', timezone: 'Asia/Manila' },
  maintenanceWindow: null,
  ticketTargets: {
    urgent: { responseMinutes: 60, resolutionMinutes: 480 }, high: { responseMinutes: 240, resolutionMinutes: 1440 },
    medium: { responseMinutes: 480, resolutionMinutes: 2880 }, low: { responseMinutes: 1440, resolutionMinutes: 7200 },
  },
  acceptanceWindowDays: 7,
  contractReference: '',
};

/**
 * Dev-only stand-in for the stage service, shared by the client and PM UI
 * previews so switching sides shows the same project. It follows the server's
 * rules closely enough to click through; the server stays the authority.
 * State lives in memory and resets on reload. Every build shown is a made-up,
 * pinned sample deployment.
 */

type Actor = 'client' | 'pm';
interface PreviewState {
  stage: ProjectStage; revisionLimit: number; revisionsOffset: number; version: number; stageChangedAt: string;
  events: ConversationItem[]; contract: Contract | null; mockups: PocMockup[];
  rounds: RevisionRound[]; requests: ChangeRequest[]; final: StageSummary['final']; sla: ProjectSla | null;
}

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
let state: PreviewState;
let deployment = 0;

const SEED_STAGES: readonly ProjectStage[] = ['unset', 'poc', 'contract', 'development', 'completed'];

/** A new sample deployment, as the server pins the project's current verified UAT build. */
function sampleBuild(): PinnedBuild {
  deployment += 1;
  const sha = (deployment.toString(16) + 'a3f9c27e51b0d84').padEnd(40, '0').slice(0, 40);
  return { repository: 'northstar/operations-dashboard', deploymentId: `dpl_sample${deployment}`, commitSha: sha,
    url: `https://operations-dashboard-sample${deployment}.vercel.app`, verifiedAt: now(),
    // The UAT API that was live alongside it.
    backends: [{ repository: 'northstar/operations-api', deploymentId: `dep_sample${deployment}`,
      commitSha: ('e7' + sha).slice(0, 40), url: 'https://operations-api-uat.onrender.com' }] };
}
/** Stand-in for the server's hash of exactly what the client approves. */
const hashOf = (value: string) => Array.from({ length: 64 }, (_, index) => ((value.charCodeAt(index % value.length) + index) % 16).toString(16)).join('');

/**
 * A new project, or one already at a later stage with `?preview-stage=contract|development|completed|unset`
 * in the preview URL, so a stage can be inspected without clicking through the ones before it.
 */
function initial(): PreviewState {
  const base: PreviewState = { stage: 'poc', revisionLimit: INCLUDED_REVISION_ROUNDS, revisionsOffset: 0, version: 0,
    stageChangedAt: '2026-10-01T09:00:00+08:00', events: [], contract: null, mockups: [], rounds: [], requests: [], final: null, sla: null };
  const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('preview-stage');
  const stage = SEED_STAGES.find(item => item === asked);
  if (!stage || stage === 'poc') return base;
  if (stage === 'unset') return { ...base, stage };
  const at = '2026-10-02T09:00:00+08:00';
  const seeded: PreviewState = { ...base, stage };
  if (stage === 'contract' || stage === 'development') return seeded;
  return { ...seeded, final: { deliveredAt: at, note: '', acceptedAt: at, acceptedName: 'Alex Morgan', build: null, buildHash: null, rating: null, ratingComment: null } };
}

/** Back to a project that has just started, as on page load. */
export function resetPreviewStage() { state = initial(); }

function fail(message: string): never {
  throw Object.assign(new Error(message), { status: 409 });
}

const START_ACTION: StageNextAction = { who: 'pm', kind: 'start_development', label: 'Start development after signing in person' };
const currentMockup = () => state.mockups.find(item => item.status !== 'superseded') ?? null;

function pocAction(): StageNextAction {
  const poc = currentMockup();
  if (!poc) return { who: 'pm', kind: 'share_poc', label: 'Share the POC mockup' };
  if (poc.status === 'published') return { who: 'client', kind: 'review_poc', label: `Review POC mockup v${poc.number}` };
  if (poc.status === 'changes_requested') return { who: 'pm', kind: 'share_poc', label: 'Share an updated POC mockup' };
  return START_ACTION;
}

function developmentAction(): StageNextAction {
  const round = activeRound();
  if (round?.status === 'open') return { who: 'client', kind: 'submit_round', label: `Send your feedback on build ${round.number}` };
  if (round?.status === 'submitted') return { who: 'pm', kind: 'classify_round', label: `Review feedback round ${round.number}` };
  const request = requestAction();
  if (request) return request;
  if (state.final && !state.final.acceptedAt) return { who: 'client', kind: 'accept_final', label: 'Review the final delivery' };
  return { who: 'pm', kind: 'share_build', label: 'Share the next build' };
}

function nextAction(): StageNextAction | null {
  switch (state.stage) {
    case 'unset': return { who: 'pm', kind: 'set_stage', label: 'Choose this project’s stage' };
    case 'poc': return pocAction();
    case 'contract': return START_ACTION;
    case 'development': return developmentAction();
    case 'completed': return requestAction();
  }
}

function requestAction(): StageNextAction | null {
  return state.requests.some(request => request.status === 'open') ? { who: 'pm', kind: 'answer_request', label: 'Answer a change request' } : null;
}
const activeRound = () => state.rounds.find(round => round.status === 'open' || round.status === 'submitted') ?? null;
const used = () => state.revisionsOffset + state.rounds.filter(round => round.counts === true).length;

const LABEL: Record<ProjectStage, string> = {
  unset: 'Stage not set', poc: 'Proof of concept', contract: 'Proof of concept', development: 'Development', completed: 'Completed',
};

export function previewStageSummary(audience: Actor, clientId?: string): StageSummary {
  return {
    stage: state.stage, stageLabel: LABEL[state.stage], revisionLimit: state.revisionLimit, revisionsUsed: used(),
    version: state.version, stageChangedAt: state.stageChangedAt, nextAction: nextAction(),
    contract: state.contract, rounds: [...state.rounds].sort((a, b) => b.number - a.number),
    requests: state.requests, pocMockups: [...state.mockups].sort((a, b) => b.number - a.number), final: state.final, sla: state.sla,
    ...(audience === 'pm' && clientId ? { clientId } : {}),
  };
}

/** The stage events, as conversation items, for the preview timelines. */
export function previewStageEvents(): ConversationItem[] { return state.events; }

interface EventDetails { number?: number; name?: string; stage?: string; body?: string; decision?: string; title?: string; extra?: boolean }
function record(actor: Actor, action: string, refId: string | null, details: EventDetails = {}): StageResult {
  state.version += 1;
  const createdAt = now();
  state.events = [...state.events, { id: 'se:' + id(), kind: 'stage_event', author: actor, body: details.body ?? '', createdAt, request: null, task: null,
    stage: { action, refId, number: details.number ?? null, name: details.name ?? null, stage: details.stage ?? null,
      decision: details.decision ?? null, title: details.title ?? null, extra: details.extra === true } }];
  return { receipt: { operationId: id(), action, refId, version: state.version }, stage: previewStageSummary(actor, 'preview-northstar') };
}

function move(to: ProjectStage) { state.stage = to; state.stageChangedAt = now(); }

function round(roundId: string, status: RevisionRound['status']): RevisionRound {
  const found = state.rounds.find(item => item.id === roundId);
  if (state.stage !== 'development' || !found || found.status !== status) fail('This round changed. Refresh to see the latest.');
  return found;
}
const replaceRound = (next: RevisionRound) => { state.rounds = state.rounds.map(item => item.id === next.id ? next : item); };
function newRequest(roundId: string | null, title: string, description: string, requestedBy: Actor): ChangeRequest {
  const request: ChangeRequest = { id: id(), roundId, title, description, status: 'open', requestedBy, requestedAt: now(), reply: '',
    answeredAt: null, doneAt: null };
  state.requests = [request, ...state.requests];
  return request;
}
function reviewedMockup(pocId: string): PocMockup {
  const found = state.mockups.find(item => item.id === pocId);
  if (state.stage !== 'poc' || !found || found.status !== 'published') fail('This mockup is no longer waiting for your review. Refresh to see the latest version.');
  return found;
}
const replaceMockup = (next: PocMockup) => { state.mockups = state.mockups.map(item => item.id === next.id ? next : item); };

export const previewStage = {
  publishPoc(note: string) {
    if (state.stage !== 'poc') fail('POC mockups are shared before development starts.');
    const number = state.mockups.length + 1;
    const build = sampleBuild();
    state.mockups = state.mockups.map(item => item.status === 'superseded' ? item : { ...item, status: 'superseded' as const });
    const mockup: PocMockup = { id: id(), number, status: 'published', note, build, buildHash: hashOf(`${build.deploymentId}:${number}:${note}`),
      publishedAt: now(), clientNote: null, respondedAt: null, approvedName: null, approvedAt: null };
    state.mockups = [...state.mockups, mockup];
    return record('pm', 'poc_published', mockup.id, { number, body: note });
  },
  requestPocChanges(pocId: string, note: string) {
    const current = reviewedMockup(pocId);
    if (!note.trim()) fail('Say what should change.');
    replaceMockup({ ...current, status: 'changes_requested', clientNote: note, respondedAt: now() });
    return record('client', 'poc_changes_requested', pocId, { number: current.number, body: note });
  },
  approvePoc(pocId: string, buildHash: string, fullName: string) {
    const current = reviewedMockup(pocId);
    if (current.buildHash !== buildHash) fail('This mockup changed while you were reviewing it. Refresh to see the latest version.');
    replaceMockup({ ...current, status: 'approved', approvedName: fullName, approvedAt: now(), respondedAt: now() });
    return record('client', 'poc_approved', pocId, { number: current.number, name: fullName });
  },
  shareBuild(note: string) {
    if (state.stage !== 'development' || activeRound()) fail('The client is still working on the last feedback round.');
    const number = state.rounds.length + 1;
    const build = sampleBuild();
    const opened: RevisionRound = { id: id(), number, status: 'open', buildNote: note, previewUrl: build.url, counts: null, extra: false,
      openedAt: now(), submittedAt: null, classifiedAt: null, items: [], build, closedAt: null };
    state.rounds = [...state.rounds, opened];
    if (state.final && !state.final.acceptedAt) state.final = null;
    return record('pm', 'build_shared', opened.id, { number });
  },
  closeRound(roundId: string) {
    const current = round(roundId, 'open');
    replaceRound({ ...current, status: 'closed', closedAt: now() });
    return record('pm', 'round_closed', roundId, { number: current.number });
  },
  saveRoundItems(roundId: string, items: string[]): StageSummary {
    const current = round(roundId, 'open');
    replaceRound({ ...current, items: items.map((body, position) => ({ id: id(), position, body, classification: null, pmNote: '' })) });
    state.version += 1;
    return previewStageSummary('client');
  },
  submitRound(roundId: string, acknowledgeExtra: boolean) {
    const current = round(roundId, 'open');
    if (!current.items.length) fail('Add at least one change before sending the round.');
    const extra = used() >= state.revisionLimit;
    if (extra && !acknowledgeExtra) fail(`Your ${includedRounds(state.revisionLimit)} used. This round costs additional; confirm to send it.`);
    replaceRound({ ...current, status: 'submitted', submittedAt: now(), extra });
    return record('client', 'round_submitted', roundId, { number: current.number, extra });
  },
  classifyRound(roundId: string, labels: Array<{ id: string; classification: RevisionClassification; pmNote: string }>) {
    const current = round(roundId, 'submitted');
    const byId = new Map(labels.map(item => [item.id, item]));
    if (current.items.some(item => !byId.has(item.id))) fail('Label every change in the round.');
    const items = current.items.map(item => ({ ...item, classification: byId.get(item.id)!.classification, pmNote: byId.get(item.id)!.pmNote }));
    for (const item of items) if (item.classification === 'out_of_scope') newRequest(roundId, item.body.slice(0, 120), item.body, 'pm');
    replaceRound({ ...current, items, status: 'classified', classifiedAt: now(), counts: items.some(item => item.classification === 'revision') });
    return record('pm', 'round_classified', roundId, { number: current.number });
  },
  requestChange(title: string, description: string) {
    if (state.stage !== 'development' && state.stage !== 'completed') fail('Change requests start once development has begun.');
    const request = newRequest(null, title, description, 'client');
    return record('client', 'request_made', request.id, { body: description ? `${title}\n\n${description}` : title });
  },
  answerRequest(requestId: string, decision: 'will_do' | 'wont_do', reply: string) {
    const request = state.requests.find(item => item.id === requestId && item.status === 'open');
    if (!request) fail('This request was already answered.');
    state.requests = state.requests.map(item => item.id === requestId ? { ...item, status: decision, reply, answeredAt: now() } : item);
    return record('pm', 'request_answered', requestId, { decision, title: request.title, body: reply });
  },
  completeRequest(requestId: string) {
    const request = state.requests.find(item => item.id === requestId && item.status === 'will_do');
    if (!request) fail('Only a request you said you will do can be marked done.');
    state.requests = state.requests.map(item => item.id === requestId ? { ...item, status: 'done' as const, doneAt: now() } : item);
    return record('pm', 'request_completed', requestId, { title: request.title });
  },
  markFinalDelivery(note: string) {
    if (state.stage !== 'development' || activeRound() || state.final) fail('Finish the open feedback round first.');
    const build = sampleBuild();
    const deliveredAt = now();
    state.final = { deliveredAt, note, acceptedAt: null, acceptedName: null, build, buildHash: hashOf(`${build.deploymentId}:${deliveredAt}`), rating: null, ratingComment: null };
    return record('pm', 'final_delivered', null);
  },
  acceptFinal(fullName: string, buildHash?: string, rating?: number, ratingComment?: string) {
    if (state.stage !== 'development' || !state.final || state.final.acceptedAt) fail('There is no final delivery waiting for you.');
    if (state.final.buildHash && state.final.buildHash !== buildHash) fail('The final delivery changed while you were reviewing it. Refresh to see it.');
    state.final = { ...state.final, acceptedAt: now(), acceptedName: fullName, rating: rating ?? null, ratingComment: rating ? ratingComment || null : null };
    move('completed');
    return record('client', 'final_accepted', null, { name: fullName });
  },
  setStartingStage(input: { stage: 'poc' | 'development' | 'completed'; revisionsUsed?: number }) {
    if (state.stage !== 'unset') fail('This project’s stage is already set.');
    state.revisionLimit = INCLUDED_REVISION_ROUNDS;
    state.revisionsOffset = input.stage === 'development' ? input.revisionsUsed ?? 0 : 0;
    move(input.stage);
    return record('pm', 'stage_set', null, { stage: input.stage });
  },
  startDevelopment(sla?: SlaTerms) {
    if (state.stage !== 'poc' && state.stage !== 'contract') fail('Development has already started for this project.');
    if (state.stage === 'poc' && !state.mockups.some(item => item.status === 'approved')) fail('The client hasn’t approved a POC mockup yet.');
    state.revisionLimit = INCLUDED_REVISION_ROUNDS;
    move('development');
    if (sla) state.sla = { ...sla, version: 1, effectiveFrom: now(), recordedAt: now() };
    return record('pm', 'development_started', null);
  },
  amendSla(sla: SlaTerms) {
    if (state.stage !== 'development' && state.stage !== 'completed') fail('Service levels are recorded once development starts.');
    const version = (state.sla?.version ?? 0) + 1;
    state.sla = { ...sla, version, effectiveFrom: now(), recordedAt: now() };
    return record('pm', 'sla_amended', null, { number: version });
  },
};

// Last, so every constant the seed reads is defined.
state = initial();
