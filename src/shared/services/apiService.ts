import type { ChatUsageSnapshot } from '@/features/chat/ChatUsage';
import type { LocalPreview } from '@/shared/types/localPreview';
import type { BoardRun, StartBoardRunBody } from '@/shared/types/boardRun';
import type { ImprovementStatus, KpiId, OperationsNotification, OperationsSnapshot, OperationsExpense, OperationsTicketMessage, ServiceLevelReport, TicketPriority } from '@/shared/types/operations';

/** An organization the signed-in person belongs to, as `GET /github/orgs` lists it. */
export interface GitHubOrgMembership {
  login: string;
  role: string;
  /** Whether the org lets plain members create repositories; absent when GitHub does not say. */
  membersCanCreateRepositories?: boolean;
}

export const getLocalPreviews = (threadId: string) => fetchJson<LocalPreview[]>(`/chat/threads/${encodeURIComponent(threadId)}/previews`);
export const startLocalPreview = (threadId: string, repository?: string) => fetchJson<LocalPreview>(`/chat/threads/${encodeURIComponent(threadId)}/previews`, { method: 'POST', body: JSON.stringify({ repository }) });
export const stopLocalPreview = (threadId: string, id: string) => fetchJson(`/chat/threads/${encodeURIComponent(threadId)}/previews/${encodeURIComponent(id)}/stop`, { method: 'POST' });
import {
  Project,
  ProjectBinding,
  CheckoutStatus,
  RepositoryCheckout,
  Agent,
  AgentPersonaFile,
  AgentPerformance,
  Issue,
  IssueComment,
  Skill,
  RuntimeEngine,
  CodexAlphaSignInState,
  ClaudeSignInState,
  BoardAgentChange,
  PrototypeRun,
  SquadRun,
  ChatThread,
  ChatThreadMemory,
  FeatureSpec,
  FeatureSpecRecord,
  SystemProposal,
  ChatMessage,
  ChatAttachmentReference,
  ChatSyncStatus,
  AiUsageProvider,
  AiUsageSummary,
  ProviderLimitsSnapshot,
  McpServer,
  McpServerInput,
  McpServerSettings,
  RemoteAction,
  Identity,
  GitHubProfile,
  ProfileSwitchRefusal,
  AnalyticsData,
  WorkspaceSummary,
  WorkspaceProjectAssignment,
  ProjectBuildSnapshot,
  ProjectBuildDiffPreview,
  LiveBuildChanges,
  ProjectBuildOrchestration,
  LiveBuildRecoveryState,
  LiveBuildRecoveryAction,
  LiveBuildPlanningRecoveryPreview,
  UserRole,
  AgentCall,
  ProjectChatSnapshot,
  AgentCallMode,
  AgentCallTarget,
  ChatMessage as ProjectChatMessage,
  ScaffoldRequest,
  ScaffoldResponse,
  ScaffoldOptions,
  MonorepoAppId,
  RepoBranch,
  RepoTree,
  RepoArchitecture,
  RepoFile,
  RepoCompare,
  RepoPullRequest,
  RepoRun,
  PromoteResult,
  PublishResult,
  HostingStatus,
  HostingPreviews,
  BuildBranchPreview,
  HealthResult,
  HostingEnvList,
  CustomDomainsView,
  EnvChangeResult,
  RepoDeletionResult,
  ProjectArchiveResult,
  ProjectOrchestrationAutonomy,
  ProjectOrchestrationSettings
} from '@/shared/types';

import { API_BASE, LOCAL_TOKEN } from '@/shared/config';
import type { ActionsFilters, ActionsRun, ActionsRunsPage, ActionsWorkflowsPage, ActionsJobsPage, ActionsLog, ActionsArtifactsPage } from '@/shared/types/actions';
import type { BoardBootstrap, BoardChangePage, BoardCursor } from '@/shared/types/boardSync';

const API_TOKEN = LOCAL_TOKEN;
const CLIENT_VERSION = import.meta.env.VITE_ALPHA_CLIENT_VERSION || 'unknown';
let activeWorkspaceId: string | null = null;

/** Bind subsequent daemon calls to the selected product workspace. */
export function setActiveWorkspaceId(workspaceId: string | null): void {
  activeWorkspaceId = workspaceId;
}

export function getActiveWorkspaceId(): string | null {
  return activeWorkspaceId;
}

/** What `workspaceContext` answers when the caller is not in the workspace named by `X-Workspace-Id`. */
const WORKSPACE_REFUSED = 'You do not have access to the requested workspace.';

let workspaceRefusedHandler: ((refusedWorkspaceId: string) => void) | null = null;

/**
 * Be told when the daemon refuses the selected workspace.
 *
 * The id sent on every request can go stale while the app is open -- a PM
 * removes this account from the workspace, or the cloud stops listing it --
 * and from then on every call fails the same way. One listener (AppProvider)
 * recovers instead of letting each caller surface the same 403.
 */
export function onWorkspaceRefused(handler: ((refusedWorkspaceId: string) => void) | null): void {
  workspaceRefusedHandler = handler;
}

const SKILL_CATEGORIES: Skill['category'][] = [
  'File Operations',
  'Browser & Web',
  'Code Execution',
  'Terminal & Shell',
  'Git & GitHub',
  'MCP Servers',
  'Cloud & API',
  'Agent Skills'
];

const SKILL_CATEGORY_ALIASES: Record<string, Skill['category']> = {
  browser: 'Browser & Web',
  web: 'Browser & Web',
  terminal: 'Terminal & Shell',
  shell: 'Terminal & Shell',
  git: 'Git & GitHub',
  github: 'Git & GitHub',
  code: 'Code Execution',
  execution: 'Code Execution',
  file: 'File Operations',
  files: 'File Operations',
  mcp: 'MCP Servers',
  cloud: 'Cloud & API',
  api: 'Cloud & API'
};

const SKILL_SOURCES = new Set<Skill['source']>([
  'builtin',
  'system_detected',
  'mcp_server',
  'user',
  'project',
  'plugin'
]);

/**
 * Convert the daemon's wire shape into the frontend's stable Skill shape.
 *
 * The backend deliberately calls the persisted flag `isEnabled`; the client
 * uses `enabled` because that is what the cards and toggle state expose. Keep
 * this translation at the boundary so a fresh daemon snapshot cannot silently
 * make every skill look disabled or crash on missing presentation fields.
 */
export function normalizeSkill(raw: unknown): Skill {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawCategory = String(value.category ?? '').trim();
  const category = SKILL_CATEGORIES.includes(rawCategory as Skill['category'])
    ? rawCategory as Skill['category']
    : SKILL_CATEGORY_ALIASES[rawCategory.toLowerCase()] ?? 'MCP Servers';
  const rawPermission = String(value.permissions ?? 'read_only');
  const permissions: Skill['permissions'] =
    rawPermission === 'write' || rawPermission === 'full_execution' ? rawPermission : 'read_only';
  const rawEnabled = value.enabled ?? value.isEnabled;
  const enabled = typeof rawEnabled === 'string'
    ? rawEnabled.toLowerCase() === 'true'
    : Boolean(rawEnabled);
  const parametersCount = Number(value.parametersCount);

  return {
    id: String(value.id ?? ''),
    name: String(value.name ?? value.id ?? 'Unnamed skill'),
    description: String(value.description ?? ''),
    icon: String(value.icon ?? '✦'),
    category,
    permissions,
    parametersCount: Number.isFinite(parametersCount) && parametersCount >= 0 ? parametersCount : 0,
    enabled,
    source: SKILL_SOURCES.has(value.source as Skill['source'])
      ? value.source as Skill['source']
      : 'builtin',
    installed: value.installed === true || value.installed === 1,
    path: typeof value.path === 'string' ? value.path : undefined,
    commandExample: typeof value.commandExample === 'string' ? value.commandExample : undefined,
    grantedTools: Array.isArray(value.grantedTools)
      ? value.grantedTools.filter((tool): tool is string => typeof tool === 'string')
      : undefined
  };
}

/**
 * Convert the repository forms accepted by project resources into the
 * owner/name form used by GitHub's API and CLI. A project can store a browser
 * URL, an SSH remote, or an already-normalized owner/name value.
 */
export function normalizeGitHubRepo(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(trimmed)) return trimmed;

  const match = trimmed.match(
    /github\.com[/:]([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/i
  );
  return match?.[1];
}

/** `/projects/:id/repos/:owner/:name`, each segment encoded on its own. */
function projectRepoPath(projectId: string, repo: string): string {
  const slash = repo.indexOf('/');
  const owner = slash > 0 ? repo.slice(0, slash) : repo;
  const name = slash > 0 ? repo.slice(slash + 1) : '';
  return `/projects/${encodeURIComponent(projectId)}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

/**
 * A hosting path for one app of a monorepo: `?app=web` or `?app=api` added to
 * whatever query it already has. Unchanged for any other repository.
 */
function forApp(path: string, app?: MonorepoAppId): string {
  if (!app) return path;
  return `${path}${path.includes('?') ? '&' : '?'}app=${app}`;
}

/** A request into a named workspace instead of the active one; the active one when none is named. */
function inWorkspace(workspaceId?: string): Record<string, string> {
  return workspaceId ? { 'X-Workspace-Id': workspaceId } : {};
}

/** A query string from the defined values, or nothing. */
function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number] => (typeof entry[1] === 'string' && entry[1] !== '') || (typeof entry[1] === 'number' && Number.isFinite(entry[1])))
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  return pairs.length > 0 ? `?${pairs.join('&')}` : '';
}

/** Every repository a scaffold response created, standalone or paired. */
export function scaffoldedRepositories(response: ScaffoldResponse) {
  return response.shape === 'paired' ? response.repositories : [response];
}

/**
 * Split a `fetchJson` failure back into its status and the server's sentence.
 * `fetchJson` throws `API Error [409]: A repository with that name exists.`
 */
export function parseApiError(err: unknown): { status: number | null; message: string } {
  const text = err instanceof Error ? err.message : String(err);
  const prefix = 'API Error [';
  const end = text.indexOf(']:', prefix.length);
  if (!text.startsWith(prefix) || end < 0) return { status: null, message: text };
  const code = text.slice(prefix.length, end);
  if (!/^[0-9]{3}$/.test(code)) return { status: null, message: text };
  return { status: Number(code), message: text.slice(end + 2).trim() || `Request failed (${code})` };
}

/**
 * The words to show a person for a failed request: the server's reason without the
 * "API Error [NNN]:" prefix fetchJson adds, or the fallback when there is no message.
 * Use this, not error.message, wherever an error reaches the screen.
 */
export function userMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message.trim()) return fallback;
  return parseApiError(error).message || fallback;
}

/** Next steps the server says fit a refusal; the app shows them as buttons. */
export type RefusalAction = 'ask_orchestrator' | 'stop_plan' | 'open_plan' | 'retry';
const REFUSAL_ACTIONS = new Set<RefusalAction>(['ask_orchestrator', 'stop_plan', 'open_plan', 'retry']);

/** The refusal details a 409 can carry: the next steps that fit, and what failed. */
function refusalDetails(payload: Record<string, unknown>): { actions: RefusalAction[]; issues: Array<{ code: string; detail: string }> } {
  const actions = Array.isArray(payload.actions)
    ? payload.actions.filter((item): item is RefusalAction => typeof item === 'string' && REFUSAL_ACTIONS.has(item as RefusalAction))
    : [];
  const issues = Array.isArray(payload.issues)
    ? payload.issues.flatMap(item => item && typeof item === 'object' && typeof (item as { detail?: unknown }).detail === 'string'
      ? [{ code: String((item as { code?: unknown }).code ?? ''), detail: (item as { detail: string }).detail }] : []).slice(0, 20)
    : [];
  return { actions: [...new Set(actions)], issues };
}

/** Structured metadata for ticket operation reconciliation; message format stays compatible with existing callers. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
    readonly code: string | null = null,
    readonly reconciliationRequired = false,
    readonly retryAfterSeconds: number | null = null,
    /** For an expected refusal: the next steps that fit, shown as buttons instead of a raw error. */
    readonly actions: RefusalAction[] = [],
    readonly issues: Array<{ code: string; detail: string }> = [],
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-Alpha-Client-Version': CLIENT_VERSION,
    ...(activeWorkspaceId ? { 'X-Workspace-Id': activeWorkspaceId } : {}),
    ...(API_TOKEN ? { 'X-Alpha-Token': API_TOKEN } : {}),
  });
  new Headers(options?.headers).forEach((value, key) => headers.set(key, value));
  const res = await fetch(`${API_BASE}${url}`, {
    /**
     * Send the session cookie.
     *
     * Without this the browser never attaches it, because the API is a
     * different origin from the app — Vercel to Render. `fetch` omits
     * credentials cross-origin unless asked, so every request arrived
     * anonymous and the hosted app could not have signed anyone in.
     *
     * Safe against CSRF because the cookie is `SameSite=Lax` (a cross-site
     * POST carries nothing) and the API's CORS allowlist is exact — a wildcard
     * over a shared hosting apex is refused at parse time, precisely so this
     * line cannot be turned against us.
     */
    credentials: 'include',
    ...options,
    headers,
  });
  if (!res.ok) {
    const errorText = await res.text().catch(() => res.statusText);
    // The daemon answers failures with `{ "error": "..." }`. Unwrap it — a
    // message shown to a user should read as a sentence, not as a JSON blob
    // with the sentence buried inside it.
    let detail = errorText;
    let code: string | null = null;
    let reconciliationRequired = false;
    let providerRetryAfter: number | null = null;
    let refusal: ReturnType<typeof refusalDetails> = { actions: [], issues: [] };
    try {
      const parsed: unknown = JSON.parse(errorText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const payload = parsed as Record<string, unknown>;
        if (typeof payload.error === 'string') detail = payload.error;
        if (typeof payload.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(payload.code)) code = payload.code;
        reconciliationRequired = payload.reconciliationRequired === true || code?.endsWith('_outcome_unknown') === true;
        if (Number.isSafeInteger(payload.retryAfterSeconds) && Number(payload.retryAfterSeconds) > 0 && Number(payload.retryAfterSeconds) <= 86400) providerRetryAfter = Number(payload.retryAfterSeconds);
        if (res.status === 409) refusal = refusalDetails(payload);
      }
    } catch {
      /* not JSON — the raw text is the best we have */
    }
    if (res.status === 403 && detail === WORKSPACE_REFUSED && activeWorkspaceId) {
      workspaceRefusedHandler?.(activeWorkspaceId);
    }
    const retryAfterHeader = Number(res.headers.get('Retry-After')) || providerRetryAfter || 0;
    const retryAfterSeconds = [403, 429].includes(res.status) && Number.isSafeInteger(retryAfterHeader)
      && retryAfterHeader > 0 && retryAfterHeader <= 86400 ? retryAfterHeader : null;
    throw new ApiRequestError(res.status, `API Error [${res.status}]: ${detail}`, code, reconciliationRequired, retryAfterSeconds, refusal.actions, refusal.issues);
  }
  return res.json();
}

function validInternalTicketPath(path: string): boolean {
  return typeof path === 'string' && path.length <= 2048 && /^\/tickets(?:[/?]|$)/.test(path)
    && !path.startsWith('//') && !path.includes('\\') && !path.includes('#') && !/[\u0000-\u0020\u007f]/.test(path)
    && !path.split('?')[0].split('/').some(segment => {
      try { const decoded = decodeURIComponent(segment); return decoded === '.' || decoded === '..'; }
      catch { return true; }
    });
}

function ticketApiError(res: Response, detail: string): ApiRequestError {
  let message = detail;
  let code: string | null = null;
  let reconciliationRequired = false;
  try {
    const payload: unknown = JSON.parse(detail);
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const value = payload as Record<string, unknown>;
      if (typeof value.error === 'string') message = value.error;
      if (typeof value.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(value.code)) code = value.code;
      reconciliationRequired = value.reconciliationRequired === true || code?.endsWith('_outcome_unknown') === true;
    }
  } catch { /* retain the bounded response text */ }
  return new ApiRequestError(res.status, `API Error [${res.status}]: ${message || res.statusText}`,
    code, reconciliationRequired);
}

/** Latest Orchestrator build for one issue, as the board shows it. */
/** One repository's memory (its AGENTS.md), as every agent on the project receives it first. */
export interface ProjectMemoryRepository {
  repository: string;
  /** The file found; absent when the repository has no memory file. */
  file?: string;
  text: string;
  characters: number;
  /** What agents receive after the per-repository and project budgets. */
  sentCharacters: number;
  shortened: boolean;
  origin: 'checkout' | 'commit' | 'github' | 'cache';
  version?: string;
  fetchedAt?: string;
  /** GitHub could not be reached; this is the last copy seen. */
  stale?: boolean;
}

export interface ProjectMemory {
  limits: { PER_REPO: number; TOTAL: number };
  sentCharacters: number;
  repositories: ProjectMemoryRepository[];
}

/** One piece of work running on this desktop right now (GET /activity/running). */
export interface RunningItem {
  id: string;
  kind: 'agent' | 'chat';
  projectId?: string;
  issueId?: string;
  identifier?: string;
  /** The person's own chat a reply is being written in. */
  threadId?: string;
  title: string;
  agentName?: string;
  activity: string;
  startedAt?: string;
}

/** Live work from the engine's processes, and runs saved as running that nothing is executing. */
export interface RunningWork {
  running: RunningItem[];
  interrupted: RunningItem[];
}

export interface IssueBuildStatus {
  branchName?: string;
  issueId: string;
  projectId: string;
  runId: string;
  /** Private project-chat conversation that owns this build's planning and recovery. */
  threadId?: string;
  status: string;
  updatedAt: string;
  fresh?: boolean;
  observedAt?: string;
  blocker?: { projectId?: string; issueId?: string; runId?: string; identifier?: string; status: string; repository: string };
  request?: { id: string; status: string; reason?: string; threadId?: string };
  /** The build waits for approval, but its working copy and the reviewed commit are gone: it can only be stopped. */
  workspaceLost?: boolean;
}

/** What happened to one repository when cloning a project into a chosen folder. */
export interface FolderCloneResult {
  repo: string;
  path: string | null;
  /** False when a checkout was already there and was reused. */
  cloned: boolean;
  /** True when it became this computer's working copy for Alpha's builds. */
  bound: boolean;
  error?: string;
}

/** This computer's projects folder, where each project gets its own folder. */
export interface CodeFolderSetting {
  codeFolder: string;
  defaultCodeFolder: string;
}

/** The Operations Center's read options as a query string. */
function operationsQuery(options: { workspace: string; history?: boolean; fresh: boolean }): string {
  const query = new URLSearchParams({ workspace: options.workspace });
  if (options.history) query.set('history', '1');
  if (options.fresh) query.set('fresh', '1');
  return query.toString();
}

export const apiService = {
  reviseIssueBuildPlan: (projectId: string, runId: string, expectedRevision: number, instruction: string) =>
    fetchJson(`/projects/${projectId}/orchestrations/${runId}/revise-plan`, { method: 'POST', body: JSON.stringify({ expectedRevision, instruction }) }),
  getRecoveryCandidate: (projectId: string, runId: string) =>
    fetchJson<{ runRevision: number; taskId: string; taskRevision: number; candidateHash: string; changes: unknown; restartAvailable: boolean;
      archives: Array<{ id: string; hash: string; savedAt: string; files: string[]; patch: string; patchTruncated: boolean; untracked: Array<{ path: string; content: string; truncated: boolean }> }> }>(`/projects/${projectId}/orchestrations/${runId}/recovery-candidate`),
  restoreRecoveryArchive: (projectId: string, runId: string, body: { expectedRevision: number; taskId: string; archiveId: string; archiveHash: string; candidateHash: string }) =>
    fetchJson(`/projects/${projectId}/orchestrations/${runId}/restore-archive`, { method: 'POST', body: JSON.stringify(body) }),
  restartReviewedRecovery: (projectId: string, runId: string, body: { expectedRevision: number; taskId: string; taskRevision: number; candidateHash: string; guidance: string }) =>
    fetchJson(`/projects/${projectId}/orchestrations/${runId}/restart-recovery`, { method: 'POST', body: JSON.stringify(body) }),
  /** This developer's board runs in a project, newest first. */
  listBoardRuns: (projectId: string) => fetchJson<BoardRun[]>(`/projects/${encodeURIComponent(projectId)}/board-runs`),
  startBoardRun: (projectId: string, body: StartBoardRunBody) =>
    fetchJson<BoardRun>(`/projects/${encodeURIComponent(projectId)}/board-runs`, { method: 'POST', body: JSON.stringify(body) }),
  boardRunAction: (projectId: string, runId: string, action: 'stop' | 'pause' | 'resume', body: { maxTokens?: number | null; maxCostUsd?: number | null } = {}) =>
    fetchJson<BoardRun>(`/projects/${encodeURIComponent(projectId)}/board-runs/${encodeURIComponent(runId)}/${action}`, { method: 'POST', body: JSON.stringify(body) }),
  /** Internal ticket API path; preserves the existing session, workspace and desktop relay transport. */
  ticketRequest: async <T>(path: string, options?: RequestInit): Promise<T> => {
    if (!validInternalTicketPath(path)) throw new Error('Invalid internal ticket API path.');
    const method = (options?.method ?? 'GET').toUpperCase();
    try {
      return await fetchJson<T>(path, options);
    } catch (error) {
      if (error instanceof ApiRequestError || ['GET', 'HEAD', 'OPTIONS'].includes(method)) throw error;
      // The server may have committed before the transport failed. Ticket
      // callers reconcile the same operation ID before attempting a replay.
      throw new ApiRequestError(
        null, 'The ticket operation result could not be confirmed.', 'ticket_transport_outcome_unknown', true,
      );
    }
  },

  /** Raw ticket attachment upload through the same authenticated workspace and desktop/cloud relay. */
  ticketUploadDocument: async <T>(path: string, file: File, metadata: {
    operationId: string; filename: string; contentType: string; replacesDocumentId: string | null;
  }): Promise<T> => {
    if (!validInternalTicketPath(path)) throw new Error('Invalid internal ticket API path.');
    const encoded = encodeURIComponent(JSON.stringify(metadata));
    if (encoded.length > 2048) throw new Error('The file name is too long. Rename it and try again.');
    try {
      return await fetchJson<T>(path, { method: 'POST', body: file, headers: {
        'Content-Type': 'application/octet-stream', 'X-Alpha-Ticket-Document': encoded,
      } });
    } catch (error) {
      if (error instanceof ApiRequestError || error instanceof Error && /API Error \[\d+\]/.test(error.message)) throw error;
      throw new ApiRequestError(null, 'The ticket document upload result could not be confirmed.', 'ticket_document_transport_outcome_unknown', true);
    }
  },

  /** Binary ticket attachment download; file content never goes through JSON parsing. */
  ticketDownloadDocument: async (path: string): Promise<Blob> => {
    if (!validInternalTicketPath(path)) throw new Error('Invalid internal ticket API path.');
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include', cache: 'no-store', redirect: 'error',
      headers: {
        Accept: 'application/octet-stream',
        ...(activeWorkspaceId ? { 'X-Workspace-Id': activeWorkspaceId } : {}),
        ...(API_TOKEN ? { 'X-Alpha-Token': API_TOKEN } : {}),
      },
    });
    if (!res.ok) throw ticketApiError(res, await res.text().catch(() => res.statusText));
    return res.blob();
  },

  // Health
  checkHealth: () => fetchJson<{ status: string; version: string }>('/health'),

  // Projects
  /**
   * Pull the shared board down from GitHub.
   *
   * Returns what moved. The public sync route updates PM-owned projects that
   * already exist in Alpha; repository-to-project importing is explicit.
   */
  syncBoard: () =>
    fetchJson<{
      /** Optional count from an explicit repository importer. */
      projectsImported?: number;
      projects: number; created: number; updated: number; unchanged: number;
      skipped: { project: string; reason: string }[];
      errors: { project: string; detail: string }[];
    }>('/board/sync', { method: 'POST' }),

  /** Who the daemon thinks you are — a GitHub login where one is available. */
  /**
   * `refresh` asks the desktop daemon to re-read `gh` rather than answer from
   * its boot-time cache -- needed right after a sign-in made while the app was
   * open. The hosted API ignores it: a session is always current.
   */
  getIdentity: (refresh = false) => fetchJson<Identity>(refresh ? '/me?refresh=1' : '/me'),
  /** End the hosted session server-side, then clear the cookie. */
  signOut: () => fetchJson<{ success: boolean }>('/github/session/logout', { method: 'POST' }),
  /**
   * A ten-minute database token minted from this session, for Supabase
   * Realtime. Run channels are private, and this is what they check.
   */
  getDatabaseToken: () => fetchJson<{ token: string; expiresAt: string }>('/database/token'),
  getWorkspaces: () => fetchJson<WorkspaceSummary[]>('/workspaces'),
  /** `members` are in the workspace as it is made: nothing to send them, nothing to accept. */
  createWorkspace: (payload: { name: string; slug?: string; members?: Array<{ userId: string; role: UserRole }> }) =>
    fetchJson<WorkspaceSummary>('/workspaces', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  /** The projects folder on this computer (desktop only). */
  getCodeFolder: () => fetchJson<CodeFolderSetting>('/machine/code-folder'),
  /** Move the projects folder; null goes back to Documents\AlphaProjects. */
  setCodeFolder: (dir: string | null) =>
    fetchJson<CodeFolderSetting>('/machine/code-folder', { method: 'PUT', body: JSON.stringify({ dir }) }),
  /** A project's folder on this computer, created if it is the default one. */
  getProjectFolder: (projectId: string) =>
    fetchJson<{ codeFolder: string; folder: string; isDefault: boolean }>(`/projects/${encodeURIComponent(projectId)}/folder`),
  /** The organisation's role-granting teams, for staffing a workspace as it is created. */
  getOrgTeamRoster: () =>
    fetchJson<Array<{
      slug: string;
      name: string;
      role: UserRole;
      members: Array<{ login: string; avatarUrl: string | null }>;
    }>>('/org/teams'),
  getWorkspaceMembers: (workspaceId: string) =>
    fetchJson<Array<{ id: string; userId: string; role: UserRole; status: string; createdAt: string; updatedAt: string }>>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members`
    ),
  /**
   * Put someone in this workspace at once, rather than sending them a code.
   *
   * A project manager staffing their workspace already knows who they want;
   * the person finds it waiting at their next sign-in.
   */
  addWorkspaceMember: (workspaceId: string, userId: string, role: UserRole) =>
    fetchJson<{ id: string; userId: string; role: UserRole; status: string; createdAt: string; updatedAt: string }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members`,
      { method: 'POST', body: JSON.stringify({ userId, role }) }
    ),
  /** Who there is to add: the organisation's people, minus this workspace's. */
  getWorkspaceMemberCandidates: (workspaceId: string) =>
    fetchJson<Array<{ login: string; avatarUrl: string | null }>>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/candidates`
    ),
  /**
   * The organisation's role-granting GitHub teams and their people, each
   * marked with their role in this workspace, or null when they are not in it.
   */
  getWorkspaceTeamRoster: (workspaceId: string) =>
    fetchJson<Array<{
      slug: string;
      name: string;
      role: UserRole;
      members: Array<{ login: string; avatarUrl: string | null; workspaceRole: UserRole | null }>;
    }>>(`/workspaces/${encodeURIComponent(workspaceId)}/members/teams`),
  updateWorkspaceMember: (workspaceId: string, memberId: string, updates: { role?: UserRole; status?: string }) =>
    fetchJson(`/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates)
    }),
  getProjectAssignments: (workspaceId: string, projectId: string) =>
    fetchJson<WorkspaceProjectAssignment[]>(
      `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/assignments`
    ),
  assignProjectMember: (workspaceId: string, projectId: string, userId: string) =>
    fetchJson<WorkspaceProjectAssignment>(
      `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/assignments/${encodeURIComponent(userId)}`,
      { method: 'PUT' }
    ),
  removeProjectMember: (workspaceId: string, projectId: string, userId: string) =>
    fetchJson<{ success: boolean }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/assignments/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),
  /** Where this machine keeps a project's code. Null in the cloud, which has no checkout. */
  getProjectBinding: (projectId: string) =>
    fetchJson<ProjectBinding | null>(`/projects/${encodeURIComponent(projectId)}/binding`),
  /**
   * Point this machine at a folder that already holds one of the project's
   * repositories. The folder's origin says which; `repo` is only needed for
   * a folder without one.
   */
  bindProject: (projectId: string, localDir: string, repo?: string) =>
    fetchJson<ProjectBinding>(`/projects/${encodeURIComponent(projectId)}/binding`, {
      method: 'PUT',
      body: JSON.stringify({ localDir, ...(repo ? { repo } : {}) })
    }),
  /** Forget one repository's folder on this machine, or -- with none named -- all of them. */
  unbindProject: (projectId: string, repo?: string) =>
    fetchJson<{ success: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/binding${repo ? `?repo=${encodeURIComponent(repo)}` : ''}`,
      { method: 'DELETE' }
    ),
  /** Clone one repository here and bind it, or every one not here yet. Safe to repeat. */
  cloneProject: (projectId: string, repo?: string) =>
    fetchJson<ProjectBinding[]>(`/projects/${encodeURIComponent(projectId)}/clone`, {
      method: 'POST',
      body: JSON.stringify(repo ? { repo } : {})
    }),
  /** Clone the chosen repositories into a folder on this computer, optionally as Alpha's working copies. */
  cloneProjectTo: (projectId: string, payload: { repos: string[]; intoDir: string; bind: boolean }) =>
    fetchJson<{ results: FolderCloneResult[] }>(`/projects/${encodeURIComponent(projectId)}/clone-to`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  /** Each of the project's repositories and this machine's checkout of it, if any. */
  getRepositoryCheckouts: (projectId: string) =>
    fetchJson<{ checkouts: RepositoryCheckout[] }>(`/projects/${encodeURIComponent(projectId)}/checkouts`),
  /** Branch, uncommitted work and unpushed commits, read from git now. */
  getProjectCheckoutStatus: (projectId: string) =>
    fetchJson<CheckoutStatus | null>(`/projects/${encodeURIComponent(projectId)}/binding/status`),
  getProjects: async (): Promise<Project[]> => {
    return fetchJson<Project[]>('/projects');
  },

  /**
   * Local executor capability and always-on desktop project orchestration, plus (for the team only)
   * how far Alpha resolves a stuck build on its own.
   */
  getProjectOrchestrationSettings: (projectId: string) =>
    fetchJson<ProjectOrchestrationSettings>(
      `/projects/${encodeURIComponent(projectId)}/orchestration-settings`
    ),
  setProjectOrchestrationEnabled: (projectId: string, enabled: boolean) =>
    fetchJson<ProjectOrchestrationSettings>(
      `/projects/${encodeURIComponent(projectId)}/orchestration-settings`,
      { method: 'PUT', body: JSON.stringify({ enabled }) }
    ),
  /** Change how far Alpha resolves a stuck build on its own, and the project's extra sensitive paths. */
  setProjectOrchestrationAutonomy: (projectId: string, change: { autonomy?: ProjectOrchestrationAutonomy; sensitivePaths?: string[] }) =>
    fetchJson<ProjectOrchestrationSettings>(
      `/projects/${encodeURIComponent(projectId)}/orchestration-settings`,
      { method: 'PUT', body: JSON.stringify(change) }
    ),

  createProject: async (project: Partial<Project>): Promise<Project> => {
    return fetchJson<Project>('/projects', { method: 'POST', body: JSON.stringify(project) });
  },

  /**
   * Is this folder usable as a project working copy?
   *
   * Asked before saving so a bad path is reported while the person is looking
   * at the field, not during the workspace stage of an agent run.
   */
  checkWorkspace: (path: string) =>
    fetchJson<{ ok: boolean; problem?: string; detail?: string }>('/projects/check-workspace', {
      method: 'POST',
      body: JSON.stringify({ path })
    }),
  updateProject: (id: string, updates: Partial<Project>) =>
    fetchJson<Project>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(updates) }),
  deleteProject: (id: string, options: { confirm: string; deleteRepositories: boolean }) => {
    const query = new URLSearchParams({ requests: 'delete', confirm: options.confirm });
    if (options.deleteRepositories) query.set('repositories', 'delete');
    return fetchJson<{ success: boolean; repositories?: RepoDeletionResult[] }>(`/projects/${encodeURIComponent(id)}?${query}`, { method: 'DELETE' });
  },
  /** Archive a project and its repositories on GitHub; Restore undoes both. */
  archiveProject: (id: string) =>
    fetchJson<ProjectArchiveResult>(`/projects/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
  restoreProject: (id: string) =>
    fetchJson<ProjectArchiveResult>(`/projects/${encodeURIComponent(id)}/restore`, { method: 'POST' }),

  // Agents
  getAgents: async (): Promise<Agent[]> => {
    return fetchJson<Agent[]>('/agents');
  },

  createAgent: (agent: Partial<Agent>) =>
    fetchJson<Agent>('/agents', { method: 'POST', body: JSON.stringify(agent) }),
  updateAgent: (id: string, updates: Partial<Agent>) =>
    fetchJson<Agent>(`/agents/${id}`, { method: 'PUT', body: JSON.stringify(updates) }),
  shareAgent: (id: string) =>
    fetchJson<Agent>(`/agents/${id}/share`, { method: 'POST' }),
  unshareAgent: (id: string) =>
    fetchJson<Agent>(`/agents/${id}/share`, { method: 'DELETE' }),
  deleteAgent: (id: string) =>
    fetchJson<{ success: boolean }>(`/agents/${id}`, { method: 'DELETE' }),
  /**
   * This computer's MCP servers (desktop only).
   *
   * Separate from anything the person has configured for their own CLI: agents
   * are fenced to this list alone. `getMcpServers` returns built-ins and
   * catalog entries together, flagged, because the panel shows one list.
   *
   * The write calls return the whole list, so the panel always renders what
   * the file now holds.
   */
  getMcpServers: () => fetchJson<McpServer[]>('/mcp/servers'),
  saveMcpServer: (name: string, server: McpServerInput) =>
    fetchJson<McpServer[]>(`/mcp/servers/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(server)
    }),
  updateMcpServerSettings: (name: string, settings: McpServerSettings) =>
    fetchJson<McpServer[]>(`/mcp/servers/${encodeURIComponent(name)}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(settings)
    }),
  deleteMcpServer: (name: string) =>
    fetchJson<McpServer[]>(`/mcp/servers/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  /**
   * The agent's persona file — `~/.alpha/agents/{id}.md` — as text.
   *
   * Separate from `updateAgent` because the two write different stores and one
   * overrides the other: the file wins for whatever its frontmatter declares.
   * `effective` is what the agent actually resolves to once the file is merged
   * over the database row, which is the only place that answer exists.
   */
  getAgentPersona: (id: string) => fetchJson<AgentPersonaFile>(`/agents/${id}/persona`),

  /** Build scorecard and lessons suggested from the agent's rejections and review findings. */
  getAgentPerformance: (id: string) => fetchJson<AgentPerformance>(`/agents/${encodeURIComponent(id)}/performance`, { cache: 'no-store' }),

  decideAgentLesson: (id: string, lessonId: string, action: 'accept' | 'dismiss') =>
    fetchJson<{ accepted: string[] }>(`/agents/${encodeURIComponent(id)}/lessons/${encodeURIComponent(lessonId)}`, {
      method: 'POST',
      body: JSON.stringify({ action })
    }),

  saveAgentPersona: (id: string, content: string) =>
    fetchJson<AgentPersonaFile>(`/agents/${id}/persona`, {
      method: 'PUT',
      body: JSON.stringify({ content })
    }),

  /**
   * Create an agent from a persona file someone shared.
   *
   * The counterpart to downloading a persona file. An agent definition is data,
   * not execution, so it travels between machines without carrying the sender's
   * keys or subscription — the recipient runs it on their own CLI.
   */
  importAgent: (content: string) =>
    fetchJson<{ agent: Agent; warnings: string[] }>('/agents/import', {
      method: 'POST',
      body: JSON.stringify({ content })
    }),

  /**
   * One turn of the conversational agent builder. `message` is already the
   * encoded envelope — see `builderProtocol.encodeBuilderInput`. `sessionId` is
   * minted by the client and is what makes the next turn a continuation.
   */
  sendBuilderMessage: (payload: { sessionId: string; runtimeId: string; modelName: string; message: string }) =>
    fetchJson<{ content: string; runtimeId: string; provider: string; modelName: string }>(
      '/agents/builder/message',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Issues
  getIssues: async (): Promise<Issue[]> => {
    return fetchJson<Issue[]>('/issues');
  },

  /** One initial shared-board snapshot, anchored before the rows are read. */
  getBoardBootstrap: (): Promise<BoardBootstrap> => fetchJson<BoardBootstrap>('/board/bootstrap'),

  /** A bounded page of workspace changes after this device's last saved cursor. */
  getBoardChanges: async (cursor: BoardCursor, limit = 100): Promise<BoardChangePage> => {
    if (!cursor || typeof cursor.workspaceId !== 'string' || !cursor.workspaceId.trim()
      || typeof cursor.value !== 'string' || !/^(0|[1-9]\d*)$/.test(cursor.value)) {
      throw new Error('A valid workspace board cursor is required.');
    }
    if (!activeWorkspaceId || cursor.workspaceId !== activeWorkspaceId) {
      throw new Error('The board cursor does not match the active workspace.');
    }
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 100;
    return fetchJson<BoardChangePage>('/board/changes', {
      method: 'POST',
      body: JSON.stringify({ cursor, limit: safeLimit })
    });
  },

  createIssue: async (issue: Partial<Issue>): Promise<Issue> => {
    return fetchJson<Issue>('/issues', { method: 'POST', body: JSON.stringify(issue) });
  },

  updateIssue: (id: string, updates: Partial<Issue>) =>
    fetchJson<Issue>(`/issues/${id}`, { method: 'PUT', body: JSON.stringify(updates) }),
  completeIssue: (id: string) =>
    fetchJson<Issue>('/issues/' + id + '/complete', {
      method: 'POST',
      body: JSON.stringify({ reviewed: true })
    }),
  deleteIssue: (id: string) =>
    fetchJson<{ success: boolean }>(`/issues/${id}`, { method: 'DELETE' }),
  /** Take a task off the board, keeping its comments and history. */
  archiveIssue: (id: string) =>
    fetchJson<Issue>(`/issues/${encodeURIComponent(id)}/archive`, { method: 'POST' }),
  restoreIssue: (id: string) =>
    fetchJson<Issue>(`/issues/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
  /** Archived tasks, loaded only when someone opens Archived. */
  getArchivedIssues: () => fetchJson<Issue[]>('/issues?archived=only'),

  // What agents did on the board (desktop only: read from this machine's daemon).
  getBoardAgentChanges: (projectId: string, status?: BoardAgentChange['status']) =>
    fetchJson<BoardAgentChange[]>(`/board/agent-changes?projectId=${encodeURIComponent(projectId)}${status ? '&status=' + status : ''}&limit=50`),
  approveBoardAgentChange: (id: string) => fetchJson<BoardAgentChange>(`/board/agent-changes/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  rejectBoardAgentChange: (id: string) => fetchJson<BoardAgentChange>(`/board/agent-changes/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
  undoBoardAgentChange: (id: string) => fetchJson<BoardAgentChange>(`/board/agent-changes/${encodeURIComponent(id)}/undo`, { method: 'POST' }),
  addIssueComment: (issueId: string, comment: Partial<IssueComment>) =>
    fetchJson<IssueComment>(`/issues/${issueId}/comments`, { method: 'POST', body: JSON.stringify(comment) }),

  /** The latest Orchestrator build per issue, for board status chips. Desktop only. */
  getIssueBuildStatuses: () => fetchJson<IssueBuildStatus[]>('/issues/build-status'),
  getRunningWork: () => fetchJson<RunningWork>('/activity/running', { cache: 'no-store' }),
  getProjectBuildSnapshot: async (projectId: string, runId?: string, threadId?: string) => {
    const query = new URLSearchParams();
    if (runId) query.set('runId', runId);
    if (threadId) query.set('threadId', threadId);
    // Keep percent-encoded spaces for compatibility with existing request URLs.
    const search = query.toString().replace(/\+/g, '%20');
    const snapshot = await fetchJson<ProjectBuildSnapshot>(
      `/projects/${encodeURIComponent(projectId)}/build-snapshot${search ? `?${search}` : ''}`,
      { cache: 'no-store' },
    );
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.summary
      || typeof snapshot.summary.review !== 'number'
      || typeof snapshot.summary.failed !== 'number'
      || typeof snapshot.summary.stale !== 'number') {
      throw new Error('The project build snapshot returned incomplete data. Retry to load a fresh snapshot.');
    }
    return snapshot;
  },
  getOrchestrationDiffPreview: (projectId: string, runId: string) =>
    fetchJson<ProjectBuildDiffPreview>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/diff`
    ),
  getOrchestrationLiveChanges: (projectId: string, runId: string) =>
    fetchJson<LiveBuildChanges>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/live-changes`,
      { cache: 'no-store' }
    ),
  getOrchestrationRecovery: (projectId: string, runId: string) =>
    fetchJson<LiveBuildRecoveryState>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/recovery`,
      { cache: 'no-store' }
    ),
  performOrchestrationRecoveryAction: (projectId: string, runId: string, body: {
    recoveryId: string;
    expectedRunRevision: number;
    expectedRecoveryRevision: number;
    expectedTaskRevision?: number;
    idempotencyKey: string;
    action: LiveBuildRecoveryAction;
    guidance?: string;
    threadId?: string;
  }) => fetchJson<{
    accepted: boolean;
    pending?: boolean;
    actionId: string;
    runStatus?: string;
    currentTaskId?: string;
    explanation?: string;
    message?: string;
    state?: LiveBuildRecoveryState;
  }>(
    `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/recovery/actions`,
    { method: 'POST', body: JSON.stringify(body) }
  ),
  inspectOrchestrationPlanningRecovery: (projectId: string, runId: string) =>
    fetchJson<{ runId: string; state: 'cleaned' | 'needs_review' | 'manual_review' | 'retained'; revision?: number; reason?: string }>(
      `/projects/${encodeURIComponent(projectId)}/planning-recoveries/${encodeURIComponent(runId)}/inspect`,
      { method: 'POST', body: '{}' }
    ),
  getOrchestrationPlanningRecoveryPreview: (projectId: string, runId: string) =>
    fetchJson<LiveBuildPlanningRecoveryPreview>(
      `/projects/${encodeURIComponent(projectId)}/planning-recoveries/${encodeURIComponent(runId)}/diff`
    ),
  retainOrchestrationPlanningRecovery: (projectId: string, runId: string, expectedRevision: number) =>
    fetchJson<{ runId: string; state: 'retained'; revision: number }>(
      `/projects/${encodeURIComponent(projectId)}/planning-recoveries/${encodeURIComponent(runId)}/retain`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),
  retryOrchestrationTask: (projectId: string, runId: string, taskId: string, expectedTaskRevision: number) =>
    fetchJson<{ runId: string; status: string; currentTaskId?: string }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(taskId)}/retry`,
      { method: 'POST', body: JSON.stringify({ expectedTaskRevision }) }
    ),
  proposeSecurityAuditPlan: (projectId: string, runId: string, expectedRevision: number) =>
    fetchJson<{ runId: string; status: string; revision: number; planVersion: number }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/audit-plan`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),
  startPlannedOrchestration: (projectId: string, runId: string, expectedRevision: number) =>
    fetchJson<{ runId: string; status: string; currentTaskId?: string; corrected?: { planVersion: number; reason: string; changes: string[] } }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/start`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),
  pauseOrchestration: (projectId: string, runId: string, expectedRevision: number) =>
    fetchJson<{ runId: string; status: string; pauseRequestedAt?: string }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/pause`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),
  getOrchestrationPlans: (projectId: string, runId: string) =>
    fetchJson<{ documents: Array<{ version: number; fileName: string; content: string; contentHash: string }> }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/plans`
    ),
  resumeOrchestration: (projectId: string, runId: string) =>
    fetchJson<{ runId: string; status: string; currentTaskId?: string }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/resume`,
      { method: 'POST', body: '{}' }
    ),
  cancelOrchestration: (projectId: string, runId: string, expectedRevision?: number) =>
    fetchJson<{ runId: string; status: string }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),
  /** Send finished work back from final review; owners correct it and it is reviewed and validated again. */
  requestOrchestrationChanges: (projectId: string, runId: string, expectedRevision: number, feedback: string) =>
    fetchJson<{ runId: string; status: string; currentTaskId?: string; planVersion: number }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/request-changes`,
      { method: 'POST', body: JSON.stringify({ expectedRevision, feedback }) }
    ),
  /** The caller's private board conversation: a task's build thread, or the project's Ask Alpha thread. */
  getBoardThread: (projectId: string, issueId?: string) =>
    fetchJson<ChatThread>(`/projects/${encodeURIComponent(projectId)}/board-thread`, {
      method: 'POST', body: JSON.stringify(issueId ? { issueId } : {})
    }),
  getFeatureSpec: (projectId: string, issueId: string) =>
    fetchJson<{ spec: FeatureSpecRecord | null }>(`/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/feature-spec`, { cache: 'no-store' }),
  draftFeatureSpec: (projectId: string, issueId: string, body: { expectedVersion: number; request?: string; revision?: string }) =>
    fetchJson<{ spec: FeatureSpecRecord }>(`/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/feature-spec/draft`, {
      method: 'POST', body: JSON.stringify(body)
    }),
  saveFeatureSpec: (projectId: string, issueId: string, expectedVersion: number, spec: FeatureSpec) =>
    fetchJson<{ spec: FeatureSpecRecord }>(`/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/feature-spec`, {
      method: 'PUT', body: JSON.stringify({ expectedVersion, spec })
    }),
  approveFeatureSpec: (projectId: string, issueId: string, expectedVersion: number) =>
    fetchJson<{ spec: FeatureSpecRecord; issue: Issue }>(`/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/feature-spec/approve`, {
      method: 'POST', body: JSON.stringify({ expectedVersion })
    }),
  deleteFeatureSpec: (projectId: string, issueId: string) =>
    fetchJson<{ success: boolean }>(`/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/feature-spec`, { method: 'DELETE' }),
  proposeSystemEpics: (projectId: string, description: string) =>
    fetchJson<SystemProposal>(`/projects/${encodeURIComponent(projectId)}/system-proposal`, {
      method: 'POST', body: JSON.stringify({ description })
    }),
  approveOrchestration: (projectId: string, runId: string, expectedRevision: number) =>
    fetchJson<{ runId: string; status: string; issueId: string; publication?: ProjectBuildOrchestration['run']['publication'] }>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/approve`,
      { method: 'POST', body: JSON.stringify({ expectedRevision }) }
    ),

  // Skills
  /** observe: false reads the saved record without asking GitHub again (for frequent polling). */
  getOrchestrationDelivery: (projectId: string, runId: string, options: { observe?: boolean } = {}) =>
    fetchJson<import('../types/delivery').DeliveryResponse>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/delivery${options.observe === false ? '?observe=false' : ''}`),
  orchestrationDeliveryAction: (projectId: string, runId: string, action: import('../types/delivery').DeliveryAction, expectedRevision: number, key: string) =>
    fetchJson<import('../types/delivery').OrchestrationDelivery>(
      `/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(runId)}/delivery/actions`,
      { method: 'POST', body: JSON.stringify({ action, expectedRevision, key }) }),

  getSkills: async (): Promise<Skill[]> => {
    const skills = await fetchJson<unknown[]>('/skills');
    return Array.isArray(skills) ? skills.map(normalizeSkill) : [];
  },
  scanSkills: async (): Promise<Skill[]> => {
    const skills = await fetchJson<unknown[]>('/skills/scan', { method: 'POST' });
    return Array.isArray(skills) ? skills.map(normalizeSkill) : [];
  },
  setSkillEnabled: (id: string, isEnabled: boolean) =>
    fetchJson<{ success: boolean }>(`/skills/${id}`, { method: 'PUT', body: JSON.stringify({ isEnabled }) }),

  // Runtimes
  getRuntimes: () => fetchJson<RuntimeEngine[]>('/runtimes'),
  scanRuntimes: () => fetchJson<RuntimeEngine[]>('/runtimes/scan', { method: 'POST' }),
  /** Codex sign-in for Alpha's own Codex home, so Codex agents leave the developer's setup alone. */
  getCodexAlphaSignIn: () => fetchJson<CodexAlphaSignInState>('/runtimes/codex/alpha-sign-in'),
  startCodexAlphaSignIn: () => fetchJson<CodexAlphaSignInState>('/runtimes/codex/alpha-sign-in', { method: 'POST' }),
  cancelCodexAlphaSignIn: () => fetchJson<CodexAlphaSignInState>('/runtimes/codex/alpha-sign-in', { method: 'DELETE' }),
  signOutCodexAlphaSignIn: () => fetchJson<CodexAlphaSignInState>('/runtimes/codex/alpha-sign-out', { method: 'POST' }),
  /** Claude Code sign-in with a Claude subscription; Claude Code keeps the credentials. */
  getClaudeSignIn: () => fetchJson<ClaudeSignInState>('/runtimes/claude/sign-in'),
  startClaudeSignIn: () => fetchJson<ClaudeSignInState>('/runtimes/claude/sign-in', { method: 'POST' }),
  submitClaudeSignInCode: (code: string) => fetchJson<ClaudeSignInState>('/runtimes/claude/sign-in/code', { method: 'POST', body: JSON.stringify({ code }) }),
  cancelClaudeSignIn: () => fetchJson<ClaudeSignInState>('/runtimes/claude/sign-in', { method: 'DELETE' }),
  /** Open an interactive CLI sign-in (Antigravity, OpenCode) in a terminal window on this desktop. */
  openRuntimeSignInWindow: (runtimeId: string) => fetchJson<{ opened: boolean }>(`/runtimes/${encodeURIComponent(runtimeId)}/sign-in-window`, { method: 'POST' }),

  // Runs
  /** 'summary' omits stage logs and activity; open one run with getRun for those. */
  getRuns: (view?: 'summary') => fetchJson<PrototypeRun[]>(view === 'summary' ? '/runs?view=summary' : '/runs'),
  getRun: (id: string) => fetchJson<PrototypeRun>(`/runs/${encodeURIComponent(id)}`),
  getAnalytics: () => fetchJson<AnalyticsData>('/analytics'),
  /** `workspace`: 'all' or one workspace id. `history`: include each site's recent checks. `fresh`: skip the server's one-minute cache. */
  getOperationsSnapshot: (options: { workspace: string; history: boolean; fresh: boolean }) =>
    fetchJson<OperationsSnapshot>(`/operations?${operationsQuery(options)}`, { cache: 'no-store' }),
  getServiceLevels: (options: { workspace: string; fresh: boolean }) =>
    fetchJson<ServiceLevelReport>(`/operations/service-levels?${operationsQuery(options)}`, { cache: 'no-store' }),
  setKpiTargets: (targets: Array<{ kpi: KpiId; value: number | null }>) => fetchJson<{ success: boolean }>('/operations/kpi-targets', { method: 'PUT', body: JSON.stringify({ targets }) }),
  createImprovement: (input: { title: string; description: string; kpi: KpiId; targetValue: number; owner: string; reviewDate: string | null }) => fetchJson<{ id: string; baselineValue: number | null }>('/operations/improvements', { method: 'POST', body: JSON.stringify(input) }),
  updateImprovement: (id: string, input: Partial<{ title: string; description: string; owner: string; targetValue: number; status: ImprovementStatus; reviewDate: string | null }>) => fetchJson<{ success: boolean; outcomeValue: number | null }>(`/operations/improvements/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  getOperationsNotifications: () => fetchJson<OperationsNotification[]>('/operations/notifications', { cache: 'no-store' }),
  markOperationsNotificationRead: (id: string) => fetchJson<{ success: boolean }>(`/operations/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  archiveOperationsNotification: (id: string) => fetchJson<{ success: boolean }>(`/operations/notifications/${encodeURIComponent(id)}/archive`, { method: 'PATCH' }),
  markAllOperationsNotificationsRead: () => fetchJson<{ success: boolean }>('/operations/notifications/read-all', { method: 'PATCH' }),
  setOperationsUptimeTarget: (targetPercent: number) => fetchJson<{ targetPercent: number }>('/operations/uptime-target', { method: 'PATCH', body: JSON.stringify({ targetPercent }) }),
  setOperationsTicketPolicies: (policies: Array<{ priority: TicketPriority; responseMinutes: number; resolutionMinutes: number }>, removePriorities: TicketPriority[] = []) => fetchJson<{ success: boolean }>('/operations/ticket-policies', { method: 'PUT', body: JSON.stringify({ policies, removePriorities }) }),
  setProjectBudget: (projectId: string, amountUsd: number | null) => fetchJson<{ budgetUsd: number | null }>(`/operations/projects/${encodeURIComponent(projectId)}/budget`, { method: 'PUT', body: JSON.stringify({ amountUsd }) }),
  createProjectExpense: (projectId: string, expense: Omit<OperationsExpense, 'id' | 'projectId' | 'projectName' | 'createdBy' | 'createdAt'>) => fetchJson<OperationsExpense>(`/operations/projects/${encodeURIComponent(projectId)}/expenses`, { method: 'POST', body: JSON.stringify(expense) }),
  deleteProjectExpense: (projectId: string, expenseId: string) => fetchJson<{ success: boolean }>(`/operations/projects/${encodeURIComponent(projectId)}/expenses/${encodeURIComponent(expenseId)}`, { method: 'DELETE' }),
  setOperationsTicketPriority: (ticketId: string, priority: TicketPriority) => fetchJson<{ success: boolean }>(`/operations/tickets/${encodeURIComponent(ticketId)}/priority`, { method: 'PATCH', body: JSON.stringify({ priority }) }),
  getOperationsTicketMessages: (ticketId: string) => fetchJson<{ messages: OperationsTicketMessage[] }>(`/operations/tickets/${encodeURIComponent(ticketId)}/messages`, { cache: 'no-store' }),
  setOperationsProjectExcluded: (workspaceId: string, projectId: string, excluded: boolean) => fetchJson<{ success: boolean }>(`/operations/projects/${encodeURIComponent(projectId)}/exclusion`, { method: 'PUT', body: JSON.stringify({ workspaceId, excluded }) }),
  startRun: (payload: { issueId: string; agentId: string; plan?: string[]; scenario?: string }) =>
    fetchJson<PrototypeRun>('/runs/start', { method: 'POST', body: JSON.stringify(payload) }),
  /** Settle a run waiting at the review gate. */
  approveRun: (id: string, approved: boolean) =>
    fetchJson<PrototypeRun>(`/runs/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved })
    }),
  cancelRun: (id: string) =>
    fetchJson<{ success: boolean }>(`/runs/${id}/cancel`, { method: 'POST' }),
  /** What this run did to a remote — Alpha's pushes and the agent's, together. */
  getRemoteActions: (id: string) =>
    fetchJson<RemoteAction[]>(`/runs/${id}/remote-actions`),
  retryRun: (id: string) =>
    fetchJson<PrototypeRun>(`/runs/${id}/retry`, { method: 'POST' }),

  // Builds from before squads were removed: history and stop only.
  getSquadRuns: () => fetchJson<SquadRun[]>('/squad-runs'),
  getSquadRun: (id: string) =>
    fetchJson<SquadRun & { runs: PrototypeRun[] }>(`/squad-runs/${id}`),
  cancelSquadRun: (id: string) =>
    fetchJson<SquadRun>(`/squad-runs/${id}/cancel`, { method: 'POST' }),

  // Chat
  getChatUsage: (threadId: string) => fetchJson<ChatUsageSnapshot>(`/chat/threads/${encodeURIComponent(threadId)}/usage`),
  getAiUsageSummary: (input: { from: string; to: string; provider?: AiUsageProvider | 'all' }) => {
    const query = new URLSearchParams({ from: input.from, to: input.to, provider: input.provider ?? 'all' });
    return fetchJson<AiUsageSummary>(`/ai-usage/summary?${query.toString()}`);
  },
  getProviderLimits: () => fetchJson<ProviderLimitsSnapshot>('/ai-usage/limits'),
  refreshProviderLimits: () => fetchJson<ProviderLimitsSnapshot>('/ai-usage/limits/refresh', { method: 'POST' }),
  getChatThreads: () => fetchJson<ChatThread[]>('/chat/threads'),
  getChatSyncStatus: (threadId?: string) =>
    fetchJson<ChatSyncStatus>(`/chat/sync/status${threadId ? `?threadId=${encodeURIComponent(threadId)}` : ''}`),
  retryChatSync: (threadId?: string) =>
    fetchJson<{ queued: number }>('/chat/sync/retry', {
      method: 'POST',
      body: JSON.stringify(threadId ? { threadId } : {})
    }),
  /**
   * Point a thread at a project, or at nothing.
   *
   * Returns the thread plus `workspaceDir` — the directory that choice actually
   * resolved to, which is not always the obvious one when a project holds both
   * a scaffolded checkout and a hand-attached folder.
   */
  setThreadProject: (id: string, projectId: string | null) =>
    fetchJson<ChatThread & { workspaceDir: string | null; workspaceManaged: boolean | null }>(
      `/chat/threads/${id}`,
      { method: 'PUT', body: JSON.stringify({ projectId }) }
    ),
  /** Rename a conversation. Its own route, so a rename can never move a chat between projects. */
  renameChatThread: (id: string, title: string) =>
    fetchJson<ChatThread>(`/chat/threads/${encodeURIComponent(id)}/title`, { method: 'PUT', body: JSON.stringify({ title }) }),
  createChatThread: (thread: Partial<ChatThread>) =>
    fetchJson<ChatThread>('/chat/threads', { method: 'POST', body: JSON.stringify(thread) }),
  /** Delete a conversation. Its messages cascade; its CLI session rows go too. */
  deleteChatThread: (id: string) =>
    fetchJson<{ success: boolean }>(`/chat/threads/${id}`, { method: 'DELETE' }),
  /** Empty a conversation but keep it. */
  clearChatMessages: (id: string) =>
    fetchJson<{ success: boolean; removed: number }>(`/chat/threads/${id}/messages`, {
      method: 'DELETE'
    }),
  getChatMessages: (threadId: string) => fetchJson<ChatMessage[]>(`/chat/threads/${threadId}/messages`),
  getChatThreadMemory: (threadId: string) =>
    fetchJson<ChatThreadMemory>(`/chat/threads/${encodeURIComponent(threadId)}/memory`),
  saveChatThreadMemory: (threadId: string, content: string) =>
    fetchJson<ChatThreadMemory>(`/chat/threads/${encodeURIComponent(threadId)}/memory`, {
      method: 'PUT', body: JSON.stringify({ content })
    }),
  clearChatThreadMemory: (threadId: string) =>
    fetchJson<{ success: boolean }>(`/chat/threads/${encodeURIComponent(threadId)}/memory`, { method: 'DELETE' }),
  uploadChatAttachment: async (threadId: string, file: File) => {
    const headers = new Headers({
      'Content-Type': 'application/octet-stream',
      'X-Chat-File-Name': encodeURIComponent(file.name),
      'X-Chat-File-Type': file.type || 'application/octet-stream',
      ...(activeWorkspaceId ? { 'X-Workspace-Id': activeWorkspaceId } : {}),
      ...(API_TOKEN ? { 'X-Alpha-Token': API_TOKEN } : {}),
    });
    const res = await fetch(`${API_BASE}/chat/threads/${encodeURIComponent(threadId)}/attachments`, {
      method: 'POST', body: file, credentials: 'include', headers,
    });
    if (!res.ok) throw ticketApiError(res, await res.text().catch(() => res.statusText));
    return res.json() as Promise<{ attachment: ChatAttachmentReference }>;
  },
  deleteChatAttachment: (threadId: string, attachmentId: string) =>
    fetchJson<{ success: boolean }>(`/chat/threads/${encodeURIComponent(threadId)}/attachments/${encodeURIComponent(attachmentId)}`, { method: 'DELETE' }),
  stopChatTurn: (threadId: string, messageId: string) =>
    fetchJson<{ status: 'stopping' | 'stopped' }>(`/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/stop`, { method: 'POST', body: JSON.stringify({}) }),
  steerChatTurn: (threadId: string, messageId: string, instruction: string) =>
    fetchJson<{ status: 'queued'; position: number }>(`/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/steer`, { method: 'POST', body: JSON.stringify({ instruction }) }),
  /** Plan a user message as a build, or have Alpha answer it instead. */
  /** Answer a question the Orchestrator asked before planning; Alpha then plans the request with it. */
  answerChatDecision: (threadId: string, messageId: string, answer: string, senderName?: string, attachmentIds: string[] = []) =>
    fetchJson<{ userMessage: ChatMessage; agentMessage: ChatMessage; agentMessages: ChatMessage[] }>(
      `/chat/threads/${encodeURIComponent(threadId)}/decisions/${encodeURIComponent(messageId)}/answer`,
      { method: 'POST', body: JSON.stringify({ answer, senderName, ...(attachmentIds.length ? { attachmentIds } : {}) }) }
    ),
  routeChatMessage: (threadId: string, messageId: string, payload: { action: 'build' | 'answer'; repositories?: string[]; projectId?: string }) =>
    fetchJson<{ userMessage: ChatMessage; agentMessage: ChatMessage; agentMessages: ChatMessage[] }>(
      `/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/route`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  improveChatPrompt: (payload: { draft: string; skillIds: string[] }) =>
    fetchJson<{ suggestion: string; skillIds: string[] }>('/chat/improve-prompt', { method: 'POST', body: JSON.stringify(payload) }),
  sendChatMessage: (payload: { buildDecision?: import('@/features/chat/chatBuildDecision').ChatBuildDecision; threadId: string; content: string; senderName?: string; repository?: string; repositories?: string[]; projectId?: string; intent?: 'auto' | 'build' | 'ask'; clientMessageId?: string; attachmentIds?: string[]; skillIds?: string[]; issueId?: string; approvalMode?: 'ask' | 'approve' | 'full'; /** Ask Alpha only: the board tasks the Orchestrator should look at. */ scopeIssueIds?: string[] }) =>
    fetchJson<{
      userMessage: ChatMessage;
      agentMessage: ChatMessage;
      /**
       * Every reply. More than one when several agents were named — each
       * answers in turn. `agentMessage` is the first of these.
       */
      agentMessages?: ChatMessage[];
      builds?: Array<{
        status: 'started' | 'queued' | 'in_progress' | 'awaiting_review' | 'failed' | 'blocked';
        projectId?: string;
        projectName?: string;
        repository?: string;
        issueId?: string;
        issueIdentifier?: string;
        branchName?: string;
        reason?: string;
      }>;
      build?: {
        status: 'started' | 'queued' | 'in_progress' | 'awaiting_review' | 'failed' | 'blocked';
        projectId?: string;
        projectName?: string;
        repository?: string;
        issueId?: string;
        issueIdentifier?: string;
        branchName?: string;
        reason?: string;
      };
    }>('/chat/messages', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getProjectChatAgents: (projectId: string) =>
    fetchJson<ProjectChatSnapshot>(`/projects/${encodeURIComponent(projectId)}/chat/available-agents`),
  createAgentCall: (
    projectId: string,
    threadId: string,
    payload: {
      agentId: string;
      mode: AgentCallMode;
      target?: AgentCallTarget;
      instruction: string;
      senderName?: string;
    }
  ) =>
    fetchJson<{ call: AgentCall; userMessage: ProjectChatMessage; agentMessage?: ProjectChatMessage }>(
      `/projects/${encodeURIComponent(projectId)}/chat/threads/${encodeURIComponent(threadId)}/agent-calls`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getAgentCall: (id: string) =>
    fetchJson<{ call: AgentCall; agentMessage?: ProjectChatMessage }>(`/agent-calls/${encodeURIComponent(id)}`),
  getAgentCallPatch: (id: string) =>
    fetchJson<{ patch: string }>(`/agent-calls/${encodeURIComponent(id)}/patch`),
  getThreadAgentCalls: (projectId: string, threadId: string) =>
    fetchJson<{ calls: AgentCall[] }>(
      `/projects/${encodeURIComponent(projectId)}/chat/threads/${encodeURIComponent(threadId)}/agent-calls`
    ),
  confirmAgentCall: (id: string) =>
    fetchJson<{ call: AgentCall; agentMessage?: ProjectChatMessage }>(`/agent-calls/${encodeURIComponent(id)}/confirm`, {
      method: 'POST', body: JSON.stringify({})
    }),
  applyAgentCallPatch: (id: string) =>
    fetchJson<{ call: AgentCall; message: ProjectChatMessage }>(`/agent-calls/${encodeURIComponent(id)}/apply-patch`, {
      method: 'POST', body: JSON.stringify({ confirmed: true })
    }),
  cancelAgentCall: (id: string) =>
    fetchJson<{ call: AgentCall }>(`/agent-calls/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  retryAgentCall: (id: string) =>
    fetchJson<{ call: AgentCall; agentMessage?: ProjectChatMessage }>(`/agent-calls/${encodeURIComponent(id)}/retry`, {
      method: 'POST', body: JSON.stringify({})
    }),
  followUpAgentCall: (id: string, instruction: string) =>
    fetchJson<{ call: AgentCall; userMessage: ProjectChatMessage; agentMessage?: ProjectChatMessage }>(
      `/agent-calls/${encodeURIComponent(id)}/follow-up`,
      { method: 'POST', body: JSON.stringify({ instruction }) }
    ),

  // GitHub Core
  listGitHubProfiles: () =>
    fetchJson<{ profiles: GitHubProfile[] }>('/github/profiles'),
  removeGitHubProfile: (id: string) =>
    fetchJson<{ success: boolean }>('/github/profiles/remove', {
      method: 'POST',
      body: JSON.stringify({ id })
    }),
  /**
   * Switch to a remembered account without GitHub. `switched: false` is an
   * answer, not an error: the account needs confirming on GitHub, and `reason`
   * says why.
   */
  switchGitHubProfile: (id: string) =>
    fetchJson<{ switched: boolean; reason?: ProfileSwitchRefusal; login?: string }>('/github/profiles/switch', {
      method: 'POST',
      body: JSON.stringify({ id })
    }),
  getGitHubAuth: () =>
    fetchJson<{
      authenticated: boolean;
      profileId?: string;
      username?: string;
      name?: string;
      avatarUrl?: string;
      protocol?: string;
      scopes?: string[];
      tokenSource?: 'keyring' | 'env' | 'oauth' | 'github_app';
      mode?: 'cli' | 'rest' | 'github_app';
      appInstalled?: boolean;
      error?: string;
    }>('/github/auth'),
  checkGitHubAuth: () =>
    fetchJson<{
      authenticated: boolean;
      profileId?: string;
      username?: string;
      name?: string;
      avatarUrl?: string;
      protocol?: string;
      scopes?: string[];
      tokenSource?: 'keyring' | 'env' | 'oauth' | 'github_app';
      envVarName?: string;
      mode?: 'cli' | 'rest' | 'github_app';
      error?: string;
    }>('/github/auth'),
  getGitHubRepos: () => fetchJson<any[]>('/github/repos'),
  getGitHubRuns: (cwd?: string) => fetchJson<any[]>(`/github/runs${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`),
  dispatchWorkflow: (payload: { projectId: string; cwd: string; workflow?: string; ref?: string; inputs?: Record<string, string> }) =>
    fetchJson<{ workflow: string; ref: string; ownerRepo?: string }>('/github/dispatch', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getGitHubRunLogs: (runId: string | number, cwd?: string) =>
    fetchJson<{ logs: string }>(`/github/runs/${runId}/logs${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`),
  createGitHubPR: (payload: { cwd?: string; title: string; body: string; base?: string; headBranch?: string }) =>
    fetchJson<{ prUrl: string }>('/github/pr', { method: 'POST', body: JSON.stringify(payload) }),
  mergeGitHubPR: (payload: { cwd?: string; prUrl: string; method?: string }) =>
    fetchJson<{ success: boolean; result?: any }>('/github/merge', { method: 'POST', body: JSON.stringify(payload) }),

  // GitHub OAuth & App
  getGitHubOAuthUrl: () => fetchJson<{ url: string; state: string }>('/github/oauth/url'),
  getGitHubAppInstallUrl: () => fetchJson<{ url: string }>('/github/app/install-url'),
  startGitHubLogin: (profileLogin?: string) =>
    fetchJson<{
      code?: string;
      verificationUrl: string;
      flow?: 'device' | 'oauth';
      targetLogin?: string;
    }>('/github/auth/login', {
      method: 'POST',
      body: JSON.stringify(profileLogin ? { profileLogin } : {})
    }),
  githubLogout: () => fetchJson<{ success: boolean }>('/github/auth/logout', { method: 'POST' }),
  listGitHubOrgs: () => fetchJson<GitHubOrgMembership[]>('/github/orgs'),

  createGitHubRepo: (payload: {
    name: string;
    visibility?: 'private' | 'public' | 'internal';
    description?: string;
    org?: string;
    initReadme?: boolean;
  }) =>
    fetchJson<{ url: string; nameWithOwner: string }>('/github/repos', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  /**
   * Create an organization repository that starts with a project structure.
   * The organization comes from the project; `org` only seeds it the first time.
   */
  scaffoldGitHubRepo: (payload: ScaffoldRequest) =>
    fetchJson<ScaffoldResponse>('/github/repos/scaffold', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  /** Which stacks the create form may offer for each repository shape. */
  getScaffoldOptions: () => fetchJson<ScaffoldOptions>('/github/scaffold-options'),

  /*
   * A project's GitHub repositories, read through the API.
   *
   * `repo` is always `owner/name`. Owner and name are encoded as separate path
   * segments: encoding the pair as one would turn the slash into `%2F`, which
   * the route does not match.
   */
  getProjectRepos: (projectId: string) =>
    fetchJson<{ repositories: string[] }>(`/projects/${encodeURIComponent(projectId)}/repos`),
  getRepoBranches: (projectId: string, repo: string) =>
    fetchJson<{ branches: RepoBranch[] }>(`${projectRepoPath(projectId, repo)}/branches`),
  getRepoTree: (projectId: string, repo: string, ref: string) =>
    fetchJson<RepoTree>(`${projectRepoPath(projectId, repo)}/tree${query({ ref })}`),
  getRepoArchitecture: (projectId: string, repo: string) =>
    fetchJson<RepoArchitecture>(`${projectRepoPath(projectId, repo)}/architecture`),
  /** Each repository's AGENTS.md as agents receive it; `refresh` skips the short GitHub cache. */
  getProjectMemory: (projectId: string, refresh = false) =>
    fetchJson<ProjectMemory>(`/projects/${encodeURIComponent(projectId)}/memory${refresh ? '?refresh=1' : ''}`, { cache: 'no-store' }),
  getRepoFile: (projectId: string, repo: string, path: string, ref: string) =>
    fetchJson<RepoFile>(`${projectRepoPath(projectId, repo)}/file${query({ path, ref })}`),
  compareRepoBranches: (projectId: string, repo: string, base: string, head: string) =>
    fetchJson<RepoCompare>(`${projectRepoPath(projectId, repo)}/compare${query({ base, head })}`),
  getRepoPulls: (projectId: string, repo: string, state: 'open' | 'closed' | 'all' = 'open') =>
    fetchJson<{ pullRequests: RepoPullRequest[] }>(`${projectRepoPath(projectId, repo)}/pulls${query({ state })}`),
  getRepoRuns: (projectId: string, repo: string, branch: string) =>
    fetchJson<{ runs: RepoRun[] }>(`${projectRepoPath(projectId, repo)}/runs${query({ branch })}`),
  getActionsRuns: (projectId: string, repo: string, filters: ActionsFilters, signal?: AbortSignal) =>
    fetchJson<ActionsRunsPage>(`${projectRepoPath(projectId, repo)}/runs${query({ ...filters })}`, { signal }),
  getActionsWorkflows: (projectId: string, repo: string, page = 1, signal?: AbortSignal) =>
    fetchJson<ActionsWorkflowsPage>(`${projectRepoPath(projectId, repo)}/workflows${query({ page, perPage: 100 })}`, { signal }),
  getActionsRun: (projectId: string, repo: string, runId: number | string, signal?: AbortSignal) =>
    fetchJson<{ run: ActionsRun }>(`${projectRepoPath(projectId, repo)}/runs/${encodeURIComponent(runId)}`, { signal }),
  getActionsJobs: (projectId: string, repo: string, runId: number | string, attempt: number, page = 1, signal?: AbortSignal) =>
    fetchJson<ActionsJobsPage>(`${projectRepoPath(projectId, repo)}/runs/${encodeURIComponent(runId)}/jobs${query({ attempt, page, perPage: 100 })}`, { signal }),
  getActionsLogs: (projectId: string, repo: string, runId: number | string, jobId: number, signal?: AbortSignal) =>
    fetchJson<ActionsLog>(`${projectRepoPath(projectId, repo)}/runs/${encodeURIComponent(runId)}/jobs/${jobId}/logs`, { signal }),
  getActionsArtifacts: (projectId: string, repo: string, runId: number | string, page = 1, signal?: AbortSignal) =>
    fetchJson<ActionsArtifactsPage>(`${projectRepoPath(projectId, repo)}/runs/${encodeURIComponent(runId)}/artifacts${query({ page, perPage: 100 })}`, { signal }),
  downloadActionsArtifact: async (projectId: string, repo: string, runId: number | string, artifactId: number, signal?: AbortSignal): Promise<Blob> => {
    const res = await fetch(`${API_BASE}${projectRepoPath(projectId, repo)}/runs/${encodeURIComponent(runId)}/artifacts/${artifactId}/download`, {
      credentials: 'include', redirect: 'error', cache: 'no-store', signal,
      headers: { ...(activeWorkspaceId ? { 'X-Workspace-Id': activeWorkspaceId } : {}), ...(API_TOKEN ? { 'X-Alpha-Token': API_TOKEN } : {}) },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: 'Artifact download failed.' }));
      throw new ApiRequestError(res.status, body.error || 'Artifact download failed.');
    }
    return res.blob();
  },
  /** Open (or find) the next pipeline PR; UAT delivery is available to dev, PM, and admin, while production remains PM/admin. */
  /** Whether uat may go to production now, asked before offering Publish to production. */
  getProductionReadiness: (projectId: string, repo: string) =>
    fetchJson<import('../types').ProductionReadiness>(`${projectRepoPath(projectId, repo)}/production-readiness`),
  promoteRepoBranch: (projectId: string, repo: string, step: { from: 'dev'; to: 'uat' } | { from: 'uat'; to: 'main' }) =>
    fetchJson<PromoteResult>(`${projectRepoPath(projectId, repo)}/promote`, {
      method: 'POST',
      body: JSON.stringify(step)
    }),
  /**
   * Publish uat to production: once the client approved the commit on uat,
   * the server merges the uat -> main pull request at exactly that commit.
   * PM or admin only; 409 with the reason while the client has not approved.
   */
  publishToProduction: (projectId: string, repo: string) =>
    fetchJson<PublishResult>(`${projectRepoPath(projectId, repo)}/publish`, {
      method: 'POST',
      body: JSON.stringify({})
    }),
  /**
   * Delete the repository on GitHub with its Render and Vercel hosting, and
   * unlink it from the project. PM only; `repo` doubles as the typed
   * confirmation the API requires. Can take as long as setting hosting up.
   */
  deleteProjectRepository: (projectId: string, repo: string) =>
    fetchJson<RepoDeletionResult>(`${projectRepoPath(projectId, repo)}?confirm=${encodeURIComponent(repo)}`, {
      method: 'DELETE'
    }),
  // Every hosting call takes `app` for a monorepo, whose frontend and backend are hosted separately.
  getRepoHosting: (projectId: string, repo: string, app?: MonorepoAppId) =>
    fetchJson<HostingStatus>(forApp(`${projectRepoPath(projectId, repo)}/hosting`, app)),
  /** Sets up hosting the first time, or retries a failed/partial one. PM and admin only; can take 10-40s. */
  setUpRepoHosting: (projectId: string, repo: string, app?: MonorepoAppId) =>
    fetchJson<HostingStatus>(forApp(`${projectRepoPath(projectId, repo)}/hosting`, app), { method: 'POST' }),
  getRepoHostingPreviews: (projectId: string, repo: string, app?: MonorepoAppId) =>
    fetchJson<HostingPreviews>(forApp(`${projectRepoPath(projectId, repo)}/hosting/previews`, app)),
  getRepoBuildBranchPreview: (projectId: string, repo: string, branch: string, app?: MonorepoAppId) =>
    fetchJson<BuildBranchPreview>(forApp(`${projectRepoPath(projectId, repo)}/hosting/branch-preview?branch=${encodeURIComponent(branch)}`, app)),
  /**
   * One page of a hosted branch's logs. Answered as raw JSON: the log view
   * normalises it, so an older server's shape still reads. List filters are
   * comma-joined, as the server parses them.
   */
  getRepoHostingLogs: (
    projectId: string,
    repo: string,
    branch: string,
    query: {
      startTime?: string;
      endTime?: string | null;
      direction?: 'backward' | 'forward';
      limit?: number;
      type?: readonly string[];
      level?: readonly string[];
      text?: string;
      instance?: readonly string[];
    },
    app?: MonorepoAppId
  ) => {
    const params = new URLSearchParams({ branch });
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      const text = Array.isArray(value) ? value.join(',') : String(value);
      if (text) params.set(key, text);
    }
    if (app) params.set('app', app);
    return fetchJson<Record<string, unknown>>(`${projectRepoPath(projectId, repo)}/hosting/logs?${params.toString()}`);
  },
  getRepoHostingEnv: (projectId: string, repo: string, app?: MonorepoAppId) =>
    fetchJson<HostingEnvList>(forApp(`${projectRepoPath(projectId, repo)}/hosting/env`, app)),
  /**
   * A Vercel frontend's custom domains: where each stands and the DNS records it needs.
   * Every domain call takes the project's workspace when it is not the active one -- the
   * Operations Center lists sites from every workspace an admin belongs to.
   */
  getRepoCustomDomains: (projectId: string, repo: string, app?: MonorepoAppId, workspaceId?: string) =>
    fetchJson<CustomDomainsView>(forApp(`${projectRepoPath(projectId, repo)}/hosting/domains`, app), { headers: inWorkspace(workspaceId) }),
  /** Connect a client's domain to production (a bare domain also gets its www). PM and admin only. */
  addRepoCustomDomain: (projectId: string, repo: string, domain: string, app?: MonorepoAppId, workspaceId?: string) =>
    fetchJson<CustomDomainsView>(`${projectRepoPath(projectId, repo)}/hosting/domains`, {
      method: 'POST',
      headers: inWorkspace(workspaceId),
      body: JSON.stringify(app ? { domain, app } : { domain })
    }),
  /** Ask Vercel to check the domains again, and let the backend accept any that went live. PM and admin only. */
  refreshRepoCustomDomains: (projectId: string, repo: string, app?: MonorepoAppId, workspaceId?: string) =>
    fetchJson<CustomDomainsView>(`${projectRepoPath(projectId, repo)}/hosting/domains/refresh`, {
      method: 'POST',
      headers: inWorkspace(workspaceId),
      body: JSON.stringify(app ? { app } : {})
    }),
  /** Detach a domain (and its forwarding www). PM and admin only. */
  removeRepoCustomDomain: (projectId: string, repo: string, domain: string, app?: MonorepoAppId, workspaceId?: string) =>
    fetchJson<CustomDomainsView>(
      `${projectRepoPath(projectId, repo)}/hosting/domains?${new URLSearchParams({ domain, ...(app ? { app } : {}) }).toString()}`,
      { method: 'DELETE', headers: inWorkspace(workspaceId) }
    ),
  /**
   * Set variables on one environment. Values go in the body only -- never a
   * URL -- and are never readable afterwards. `main` needs a project manager
   * or admin; uat and dev any developer. Redeploys unless `redeploy: false`.
   */
  setRepoHostingEnv: (
    projectId: string,
    repo: string,
    change: { environment: string; vars: Array<{ key: string; value: string }>; redeploy: boolean },
    app?: MonorepoAppId
  ) =>
    fetchJson<EnvChangeResult>(`${projectRepoPath(projectId, repo)}/hosting/env`, {
      method: 'PUT',
      body: JSON.stringify(app ? { ...change, app } : change)
    }),
  deleteRepoHostingEnv: (projectId: string, repo: string, environment: string, key: string, redeploy: boolean, app?: MonorepoAppId) =>
    fetchJson<EnvChangeResult>(
      `${projectRepoPath(projectId, repo)}/hosting/env?${new URLSearchParams({
        environment,
        key,
        redeploy: String(redeploy),
        ...(app ? { app } : {})
      }).toString()}`,
      { method: 'DELETE' }
    ),
  /** Production variable changes an agent asked for in this run -- keys only. Desktop only. */
  getRunHostingApprovals: (runId: string) =>
    fetchJson<{
      approvals: Array<{ id: string; runId: string; agentId: string | null; repo: string; environment: 'main'; keys: string[]; redeploy: boolean; createdAt: string }>;
    }>(`/runs/${encodeURIComponent(runId)}/hosting-approvals`),
  decideRunHostingApproval: (runId: string, id: string, decision: 'approve' | 'reject') =>
    fetchJson<EnvChangeResult | { status: 'rejected'; keys: string[] }>(
      `/runs/${encodeURIComponent(runId)}/hosting-approvals/${encodeURIComponent(id)}/${decision}`,
      { method: 'POST' }
    ),
  /** Checks a backend branch's `/health`. On request only: it can wake a sleeping service (up to a minute). */
  checkRepoHealth: (projectId: string, repo: string, branch: string, app?: MonorepoAppId) =>
    fetchJson<HealthResult>(forApp(`${projectRepoPath(projectId, repo)}/hosting/health?branch=${encodeURIComponent(branch)}`, app)),

  cloneGitHubRepo: (payload: { repo: string; intoDir: string }) =>
    fetchJson<{ path: string }>('/github/repos/clone', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  inspectRepo: (cwd: string) =>
    fetchJson<{
      isRepo: boolean;
      remote?: string;
      branch?: string;
      workflows: string[];
      hasReadme: boolean;
    }>(`/github/inspect?cwd=${encodeURIComponent(cwd)}`)
};
