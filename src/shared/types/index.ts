export type NavigationTab =
  | 'attention'
  | 'inbox'
  | 'portal'
  | 'intake'
  | 'documents'
  | 'chat'
  | 'clients'
  | 'inquiries'
  | 'issues'
  | 'projects'
  | 'agents'
  | 'analytics'
  | 'runtimes'
  | 'skills'
  | 'deployments'
  | 'operations'
  | 'build_room'
  | 'settings';

export type AiUsageProvider = 'claude' | 'codex' | 'antigravity';
export interface AiUsageTotals {
  invocations: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  thinkingTokens: number | null;
  totalTokens: number | null;
  reportedCostUsd: number | null;
  estimatedCostUsd: number | null;
  unknownCostInvocations: number;
  unreportedTokenInvocations: number;
}
export interface AiUsageBreakdown extends AiUsageTotals {
  key: string;
  label: string;
  provider?: AiUsageProvider;
  model?: string;
  agentId?: string;
}
export interface AiUsageDaily extends AiUsageTotals { date: string }
export interface AiUsageSummary {
  available: boolean;
  source: 'this_desktop';
  from: string;
  to: string;
  provider: AiUsageProvider | 'all';
  priceTableVersion: string;
  lastUpdatedAt: string | null;
  totals: AiUsageTotals;
  byProvider: AiUsageBreakdown[];
  byModel: AiUsageBreakdown[];
  byAgent: AiUsageBreakdown[];
  byDay: AiUsageDaily[];
}
export type ProviderLimitStatus = 'available' | 'signed_out' | 'unsupported' | 'unavailable';
export interface ProviderLimitWindow {
  id: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetsAt: string | null;
}
export interface ProviderLimits {
  provider: 'codex' | 'claude' | 'antigravity' | 'opencode';
  name: string;
  status: ProviderLimitStatus;
  accountLabel?: string;
  plan?: string;
  windows: ProviderLimitWindow[];
  dashboardUrl: string;
  detail: string;
  lastCheckedAt: string | null;
  /** Local spending for providers without plan limits, such as OpenCode. */
  spend?: { days: number; costUsd: number; sessions: number; inputTokens: number; outputTokens: number };
}
export interface ProviderLimitsSnapshot {
  available: boolean;
  source: 'this_desktop';
  lastRefreshedAt: string | null;
  providers: ProviderLimits[];
}

export interface TabItem {
  id: string;
  view: NavigationTab;
  /** Optional project context for project-scoped tabs. */
  projectId?: string;
  /** Optional run context when a tab was opened from a specific execution. */
  buildRunId?: string;
  /** Serializable view/session state owned by this tab, never shared with peers. */
  sessionState?: Record<string, unknown>;
}

export type IssueStatus = 'backlog' | 'todo' | 'in_progress' | 'agent_running' | 'review' | 'done';
export type IssuePriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  assignedAgentId?: string;
  /** 'spec' for an item written from an approved feature spec; absent for items a person added. */
  source?: 'spec';
  /** The approved requirement this item checks, when it came from a feature spec. */
  requirementId?: string;
}

export interface IssueComment {
  id: string;
  authorType: 'user' | 'agent' | 'system';
  authorName: string;
  authorAvatar?: string;
  agentId?: string;
  content: string;
  createdAt: string;
  isThinking?: boolean;
}

export interface Issue {
  id: string;
  identifier: string; // e.g. PROJECT-123
  title: string;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  projectId: string;
  /**
   * Who created it — a GitHub login, or an OS username when GitHub is not
   * signed in. Absent on issues written before Alpha recorded it, which is why
   * the "Mine" filter treats absence as "not yours" rather than guessing.
   */
  createdBy?: string;
  /** The project repository this issue/build is executing against, when scoped. */
  githubRepo?: string;
  /** Legacy single-agent owner; the board no longer sets or shows it. */
  assignedAgentId?: string;
  assignedHuman?: string;
  /** Planned task schedule for the project Gantt view (calendar dates, YYYY-MM-DD). */
  plannedStartDate?: string;
  plannedEndDate?: string;
  /** Expected finish date for this task, separate from its planned schedule. */
  dueDate?: string;
  /** When the task was archived and by whom; archived tasks are off the board but can be restored. */
  archivedAt?: string;
  archivedBy?: string;
  /** The parent task when this is a planned work package. */
  parentIssueId?: string;
  /** Issue ids that must be completed before this task can begin. */
  dependsOnIssueIds?: string[];
  labels: string[];
  subtasks: Subtask[];
  comments: IssueComment[];
  branchName?: string;
  prUrl?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * One thing Alpha, an agent, or a person did to a remote repository.
 *
 * `actor` is the point: agents reach GitHub through MCP tools and Alpha's
 * pipeline pushes on their behalf, and until this existed neither left a record
 * the UI could show. A failed or refused attempt is recorded too — an agent
 * trying to push to a protected branch is exactly what a reviewer wants to see.
 */
export interface RemoteAction {
  id: string;
  runId?: string;
  agentId?: string;
  issueId?: string;
  actor: 'agent' | 'alpha' | 'user';
  action: string;
  target?: string;
  detail?: string;
  succeeded: boolean;
  createdAt: string;
}

export type PrototypeRunStatus =
  /**
   * Accepted, but not started: another run holds this project's checkout.
   *
   * Runs on one project share a working directory, so the daemon serialises
   * them. A run that is waiting says so rather than showing a progress bar for
   * work no process has begun.
   */
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'validating'
  | 'failed'
  | 'changes_requested'
  | 'cancelled'
  | 'completed';

export type PrototypeRunStageStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled' | 'skipped';

export interface PrototypeRunStage {
  id: string;
  label: string;
  description: string;
  status: PrototypeRunStageStatus;
  durationMs?: number;
  logs: string[];
  startedAt?: string;
  completedAt?: string;
}

export type RunActivityKind =
  | 'assistant'
  | 'tool'
  | 'tool_result'
  | 'status'
  | 'error'
  | 'summary';

export interface RunActivity {
  id: string;
  sequence: number;
  kind: RunActivityKind;
  message: string;
  createdAt: string;
  stageId?: string;
  streamKey?: string;
  isStreaming?: boolean;
  /** True when this entry received at least one incremental provider fragment. */
  streamed?: boolean;
  detail?: string;
}

export interface PrototypeRun {
  orchestrationRunId?: string;
  orchestrationTaskId?: string;
  orchestrationAttemptId?: string;
  id: string;
  issueId: string;
  projectId: string;
  agentId: string;
  status: PrototypeRunStatus;
  scenario?: 'success' | 'test_failure' | 'review_required';
  plan: string[];
  stages: PrototypeRunStage[];
  activities?: RunActivity[];
  currentStageIndex: number;
  createdAt: string;
  updatedAt: string;
  branchName?: string;
  prUrl?: string;
  changedFiles?: number;
  insertions?: number;
  deletions?: number;
  testSummary?: string;
  usage?: RunUsage;
  /** Set when this run is one member's turn inside a squad run. */
  squadRunId?: string;
  /** This member's position in the squad's order, 0-based. */
  squadOrder?: number;
  /** Set on list summaries: stage logs and activity load when the run is opened. */
  logsOmitted?: boolean;
}

/**
 * Token and cost figures the CLI reported for a run.
 *
 * Every field is optional and absence is meaningful: it means the CLI did not
 * report that figure, not that the figure was zero. codex reports no cache
 * reads, Claude no separate thinking tokens, Antigravity no cost — so render
 * a missing value as unknown rather than as 0.
 */
export interface RunUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  thinkingTokens?: number;
  costUsd?: number;
  numTurns?: number;
}

/**
 * One squad working one issue: an ordered list of member runs sharing a branch.
 *
 * Until this existed, "run squad" incremented a counter and set a 4.5 second
 * timer — no endpoint, no process, no agent.
 */
export interface SquadRun {
  id: string;
  squadId: string;
  issueId: string;
  projectId: string;
  branchName: string;
  memberAgentIds: string[];
  currentMemberIndex: number;
  status: 'running' | 'awaiting_approval' | 'failed' | 'cancelled';
  mission: string;
  plan: string[];
  /** Frozen role and phase assignments for each member of this sequential run. */
  memberAssignments?: SquadMemberAssignment[];
  /** Why the squad stopped early, when it did. */
  stoppedReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SquadMemberAssignment {
  agentId: string;
  stageLabel: string;
  phase?: BuildStepPhase;
  instructions: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'error';
}

export type ProjectStatus = 'planned' | 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'active';
export type ProjectPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

/** Stacks the scaffold can generate, in the order the UI offers them. */
export type ScaffoldStack = 'nodejs' | 'nestjs' | 'nextjs' | 'react';
/** The frontend half of a paired scaffold. */
export type ScaffoldFrontendStack = 'react' | 'nextjs';
/** The backend half of a paired scaffold. */
export type ScaffoldBackendStack = 'nodejs' | 'nestjs';

/** One app of a monorepo: the frontend in `apps/web`, the backend in `apps/api`. */
export type MonorepoAppId = 'web' | 'api';

/** A stack the create form may offer, as `GET /github/scaffold-options` reports it. */
export interface ScaffoldStackOption {
  id: ScaffoldStack;
  label: string;
  role: 'frontend' | 'backend';
}

/**
 * What the create form may offer per shape: the stacks Alpha scaffolds and
 * hosts that the configured workflow library has CI templates for.
 */
export interface ScaffoldOptions {
  source: string | null;
  standalone: ScaffoldStackOption[];
  paired: { frontend: ScaffoldStackOption[]; backend: ScaffoldStackOption[] };
  monorepo: { frontend: ScaffoldStackOption[]; backend: ScaffoldStackOption[] };
  /** How a new frontend is styled, the default first. Absent on servers that predate the choice. */
  stylings?: Array<{ id: ScaffoldStyling; label: string }>;
  /** Why something (usually the monorepo) is not offered. */
  error?: string;
}

/** A new frontend's styling baseline: Tailwind CSS or plain CSS with design tokens. */
export type ScaffoldStyling = 'tailwind' | 'css';

interface ScaffoldRequestBase {
  projectId: string;
  repoName: string;
  org?: string;
  visibility?: 'private' | 'public';
  includeDocker?: boolean;
  /** Wire the deploy job (Render for backends, Vercel for frontends). */
  deploy?: boolean;
  /** The frontend's styling baseline; backends ignore it. */
  styling?: ScaffoldStyling;
}

/**
 * `POST /github/repos/scaffold`. A paired request creates `<repoName>-be` and
 * `<repoName>-fe`; a standalone one creates `<repoName>`.
 */
export type ScaffoldRequest =
  | (ScaffoldRequestBase & { shape?: 'standalone'; stack?: ScaffoldStack })
  | (ScaffoldRequestBase & {
      shape: 'paired' | 'monorepo';
      frontendStack: ScaffoldFrontendStack;
      backendStack: ScaffoldBackendStack;
    });

/** One app of a created monorepo, with its own platform and hosting. */
export interface ScaffoldMonorepoApp {
  id: MonorepoAppId;
  role: 'frontend' | 'backend';
  stack: ScaffoldStack;
  path: string;
  deployTarget: 'render' | 'vercel';
  hosting?: HostingStatus;
}

/** One repository the scaffold created. */
export interface ScaffoldRepoResult {
  /** Standalone responses may carry it; paired ones wrap these instead; a monorepo says so. */
  shape?: 'standalone' | 'monorepo';
  url: string;
  nameWithOwner: string;
  localPath?: string;
  files: string[];
  commitSha: string;
  /** The pipeline branches, in order: dev, uat, main. */
  branches: string[];
  protectedBranches: string[];
  /** Why GitHub refused branch protection (usually the plan), when it did. */
  protectionUnavailable?: string;
  /** The repository exists but this machine could not clone it. */
  cloneError?: string;
  deployTarget: 'render' | 'vercel' | null;
  /** Secret names the deploy job reads. */
  requiredSecrets: string[];
  /** Repository variable that switches deploys on (`ALPHAORCH_DEPLOY`). */
  deployVariable: string | null;
  ciSource: string;
  /** Where the platform (Render or Vercel) stands right after scaffolding, if known yet. */
  hosting?: HostingStatus;
  /** A monorepo's apps, each hosted on its own platform; `hosting` is then absent. */
  apps?: ScaffoldMonorepoApp[];
}

export interface ScaffoldPairedResult {
  shape: 'paired';
  /** `[backend, frontend]`. */
  repositories: ScaffoldRepoResult[];
}

export type ScaffoldResponse = ScaffoldRepoResult | ScaffoldPairedResult;

/** The promotion pipeline, in the order work moves through it. */
export const PIPELINE_BRANCHES = ['dev', 'uat', 'main'] as const;
export type PipelineBranch = (typeof PIPELINE_BRANCHES)[number];

export interface RepoBranch {
  name: string;
  sha: string;
  protected: boolean;
  /** dev, uat or main. */
  pipeline: boolean;
  /** An agent's working branch (`agent/*`). */
  agent: boolean;
}

export interface RepoTreeEntry {
  /** Full path from the repository root, e.g. `src/app/main.ts`. */
  path: string;
  type: 'file' | 'dir';
  size?: number;
}

export interface RepoTree {
  ref: string;
  /** GitHub stopped listing before the end of a very large tree. */
  truncated: boolean;
  entries: RepoTreeEntry[];
}

export type ArchitectureNodeKind = 'web' | 'api' | 'auth' | 'database' | 'jobs' | 'integration' | 'application' | 'module';

export interface ArchitectureSection {
  id: string;
  label: string;
  description?: string;
}

export interface ArchitectureNode {
  id: string;
  label: string;
  kind: ArchitectureNodeKind;
  technology?: string;
  details?: string;
  path?: string;
  sectionId?: string;
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  label?: string;
}

export interface RepoArchitecture {
  repository: string;
  branch: string;
  commit: string;
  sections?: ArchitectureSection[];
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  truncated: boolean;
  coverage?: {
    repositoryFilesSeen: number;
    sourceFilesFound: number;
    sourceFilesAnalyzed: number;
    inventoryTruncated: boolean;
  };
}

export interface RepoFile {
  path: string;
  ref?: string;
  size: number;
  /** Null when the file is over 1MB. */
  content: string | null;
  truncated: boolean;
}

export interface RepoCompare {
  base: string;
  head: string;
  status: string;
  aheadBy: number;
  behindBy: number;
  commits: Array<{ sha: string; message: string; author?: string; date?: string }>;
  files: Array<{ path: string; status: string; additions: number; deletions: number }>;
}

export interface RepoPullRequest {
  number: number;
  title: string;
  url: string;
  head: string;
  base: string;
  draft: boolean;
  author?: string;
  createdAt: string;
  /** Opened by Alpha to move work dev → uat or uat → main. */
  promotion: boolean;
}

export interface RepoRun {
  id: number | string;
  name: string;
  branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  url: string;
  createdAt: string;
}

export type PromoteResult =
  /** `commits` is how many commits the pull request carries. */
  | { status: 'opened'; url: string; number: number; commits: number }
  | { status: 'existing'; url: string; number: number }
  | { status: 'nothing_to_promote' };

/** Whether GitHub itself requires the client's release approval on main, and why not when it does not. */
export type ReleaseEnforcement = { enforced: true } | { enforced: false; reason: string };

/** What publishing uat to production did. The pull request stays open when GitHub would not merge it. */
export type PublishResult = (
  | { status: 'published'; url: string; number: number; sha: string }
  | { status: 'merge_blocked'; url: string; number: number; reason: string }
  | { status: 'nothing_to_promote' }
) & { enforcement: ReleaseEnforcement };

/** Whether the commit now on uat may go to production: the client approved it, or no client can see the project. */
export type ProductionReadiness =
  | { state: 'approved'; repository: string; sha: string; round: number; submittedAt: string }
  | { state: 'no_client'; repository: string; sha: string; reason: string }
  | { state: 'not_approved'; repository: string; sha: string; reason: string };

/** What removing a repository's hosting did, one readable line per platform resource. */
export interface HostingTeardown {
  repo: string;
  removed: string[];
  /** Found but left alone: linked to another repository, or still holding something else. */
  kept: string[];
  failed: string[];
  /** Client domains that were connected to a removed Vercel project; their DNS records should be deleted. */
  customDomains?: string[];
}

/**
 * How far along a client's own domain is: its DNS does not reach Vercel yet,
 * Vercel still wants the ownership record, the HTTPS certificate is being
 * issued, or the site loads on it.
 */
export type CustomDomainState = 'waiting_dns' | 'verifying' | 'issuing_certificate' | 'live';

/** One DNS record to add at the domain's registrar, written the way registrar screens ask for it. */
export interface CustomDomainRecord {
  type: 'A' | 'CNAME' | 'TXT';
  /** Relative to the domain: `@` for the domain itself, `www`, `_vercel`. */
  host: string;
  value: string;
  /** `routing` points the domain at Vercel; `ownership` proves this project may use it. */
  purpose: 'routing' | 'ownership';
}

export interface CustomDomain {
  name: string;
  /** The domain this one forwards visitors to (`www` to the bare domain), or null when it serves the site. */
  redirectsTo: string | null;
  state: CustomDomainState;
  records: CustomDomainRecord[];
}

/** `GET/POST/DELETE /projects/:id/repos/:owner/:name/hosting/domains` -- a Vercel frontend's own domains. */
export interface CustomDomainsView {
  repo: string;
  app?: MonorepoAppId;
  domains: CustomDomain[];
  /** After a change: whether the paired backend now accepts the live domains. */
  partnerWiring?: { ok: boolean; error?: string };
  /** After a removal: what was detached, with the records the client should delete. */
  removed?: CustomDomain[];
  /** After adding: a problem with the `www` companion that did not stop the domain itself. */
  warning?: string;
}

/** `DELETE /projects/:id/repos/:owner/:name`. */
export interface RepoDeletionResult {
  repo: string;
  hosting: HostingTeardown;
  github: 'deleted' | 'already_gone';
  /** Alpha's own working copies on this machine. */
  localCopies: { removed: string[]; failed: string[] };
}

/**
 * `GET`/`POST /projects/:id/repos/:owner/:name/hosting`. Where the platform —
 * Render for backends, Vercel for frontends — stands for a repository. CI no
 * longer deploys: the platforms deploy through their own GitHub apps, and this
 * is Alpha's read of what each one has running.
 */
export interface HostingStatus {
  repo: string;
  /** Which app of a monorepo this status is for; absent for any other repository. */
  app?: MonorepoAppId;
  role: 'backend' | 'frontend' | null;
  platform: 'render' | 'vercel' | null;
  configured: boolean;
  state: 'not_set_up' | 'ready' | 'partial' | 'failed' | 'unavailable';
  error?: string;
  /** The paired repository this one talks to (`owner/name`), when there is one. */
  partner?: string | null;
  /**
   * After a set-up with a partner: whether the partner was updated with this
   * repository's URLs (CORS for a backend, the API URL for a frontend).
   */
  partnerWiring?: { ok: boolean; error?: string };
  environments: Array<{
    branch: PipelineBranch;
    url: string | null;
    dashboardUrl: string | null;
    latestDeploy: { status: string; createdAt: string | null; url: string | null } | null;
    /** true: deploys only once CI passes. false: on every push, whatever CI says. null: unknown (Vercel). */
    waitsForCi?: boolean | null;
  }>;
  /** After a set-up: whether the ALPHA_URL_* repository variables were written. */
  urlVariables?: { ok: boolean; error?: string };
  envVars: Array<{ key: string; value: string | null; scope: string; managedByAlpha: boolean }>;
  github: { secrets: string[]; variables: Array<{ name: string; value: string }> };
}

/**
 * `GET /projects/:id/repos/:owner/:name/hosting/previews`. What each branch
 * can show: a frontend's page (framed only when the server confirmed the site
 * allows it), or a backend's health.
 */
export interface BranchPreview {
  branch: PipelineBranch;
  /** The branch's stable address; never a single deploy's own hostname. */
  url: string | null;
  surface: 'page' | 'health';
  /** The platform's own word for the latest deploy (`READY`, `live`, `BUILDING`...). */
  deployStatus: string | null;
  ready: boolean;
  /** true: safe to frame. false: must not be framed (`reason` says why). null: unknown. */
  embeddable: boolean | null;
  reason: string | null;
}

export interface HostingPreviews {
  repo: string;
  role: HostingStatus['role'];
  platform: HostingStatus['platform'];
  state: HostingStatus['state'];
  error?: string;
  previews: BranchPreview[];
}

/** The provider deployment tied to the exact branch used by a project build. */
export interface BuildBranchPreview {
  repo: string;
  branch: string;
  platform: 'render' | 'vercel' | null;
  state: 'ready' | 'building' | 'failed' | 'waiting' | 'unsupported' | 'unavailable';
  url: string | null;
  deployStatus: string | null;
  ci: {
    state: 'not_run' | 'running' | 'passed' | 'failed' | 'unknown';
    commitSha: string | null;
    checksUrl: string | null;
    checks: Array<{
      name: string;
      state: 'queued' | 'running' | 'passed' | 'failed' | 'skipped' | 'unknown';
      url: string | null;
    }>;
    error?: string;
  };
  error?: string;
}

/**
 * `GET .../hosting/env`. A hosted repository's variables by environment.
 * Values are write-only: only the URLs Alpha derives itself are readable.
 */
export interface HostingEnvList {
  repo: string;
  role: HostingStatus['role'];
  state: string;
  error?: string;
  /** The environments this repository is hosted in, and so can hold variables. */
  environments: PipelineBranch[];
  vars: Array<{
    key: string;
    /** `all-previews`: a Vercel preview variable not scoped to one branch. */
    environment: PipelineBranch | 'all-previews';
    managedByAlpha: boolean;
    value: string | null;
  }>;
}

/** `PUT`/`DELETE .../hosting/env`: what the platform accepted, key by key. */
export interface EnvChangeResult {
  environment: PipelineBranch;
  changed: string[];
  failed: Array<{ key: string; error: string }>;
  redeployed: boolean;
  redeployError?: string;
}

/** `GET .../hosting/health?branch=`. Run on request only: it can wake a sleeping service. */
export interface HealthResult {
  url: string | null;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error?: string;
}

export interface ProjectResource {
  id: string;
  /**
   * Mirrors the daemon's `ProjectResource['type']`, which this was missing two
   * members of.
   *
   * `local_path` is the one that matters: it is what an attached working copy
   * is stored as, and what `resolveProjectWorkspace` looks for. The seeded
   * project used it, so the client has always received values its own type said
   * were impossible — narrowing that TypeScript could not catch, because the
   * data arrives as JSON.
   */
  type: 'github_repo' | 'local_path' | 'local_dir' | 'documentation' | 'api_endpoint';
  name: string;
  pathOrUrl: string;
  branchOrMachine?: string;
  /** Stack the scaffold was generated from. Absent on attached repositories and on monorepos, which have `apps`. */
  stack?: ScaffoldStack;
  /** Repository shape the scaffold used: standalone, paired or monorepo. Absent on attached repositories. */
  shape?: string;
  /** A monorepo's frontend and backend, each in its own folder. */
  apps?: ProjectResourceApp[];
  /** Managed working copy on this machine, when Alpha created or cloned it. */
  localPath?: string;
}

/** One app of a monorepo resource. */
export interface ProjectResourceApp {
  id: MonorepoAppId;
  role: 'frontend' | 'backend';
  stack: ScaffoldStack;
  /** Folder inside the repository, e.g. `apps/web`. */
  path: string;
}

export interface Milestone {
  id: string;
  title: string;
  targetDate: string;
  completed: boolean;
  completedAt?: string;
}

/** Where a project's code is on this machine, and what state it is in. */
export interface ProjectBinding {
  projectId: string;
  localDir: string;
  isManaged: boolean;
  activeBranch?: string;
  lastSyncedAt?: string;
  ownerRepo?: string;
}

export interface CheckoutStatus {
  exists: boolean;
  branch?: string;
  clean: boolean;
  ahead: number;
  behind: number;
  tracking?: string;
}

/** `GET /projects/:id/checkouts`: one of the project's repositories, and this machine's checkout of it. */
export interface RepositoryCheckout {
  /** `owner/name`. */
  repo: string;
  /** Null when this machine does not have it. */
  localDir: string | null;
  /** Cloned by Alpha, rather than a folder someone linked. */
  managed: boolean;
  status: CheckoutStatus | null;
}

export interface Project {
  /**
   * Whether this project is the caller's own work.
   *
   * Workspace members can discover the catalogue created by active PMs. This
   * says which projects are assigned to the caller for work, which is what
   * the board and the "My projects" scope are about.
   */
  assigned?: boolean;
  /**
   * Values this project resolves `${VAR}` against in MCP server definitions.
   *
   * The MCP catalog is global, so one Supabase entry serves every project —
   * this is what makes it point at a different Supabase project per board.
   * Overrides the daemon's environment; an agent's own envVars override these.
   */
  envVars?: { key: string; value: string; isSecret?: boolean }[];
  id: string;
  /** Workspace login of the PM who initiated the project. */
  createdBy?: string;
  name: string;
  key: string;
  description: string;
  color: string;
  icon: string;
  status: ProjectStatus;
  priority?: ProjectPriority;
  startDate?: string;
  targetDate: string;
  leadType?: 'member' | 'agent';
  leadName?: string;
  leadAgentId?: string;
  resources?: ProjectResource[];
  /**
   * GitHub organization every repository for this project is created under.
   * Alpha creates no personal repositories, so a project without one cannot
   * create a repository until it is set.
   */
  githubOrg?: string;
  progressPercentage?: number;
  totalIssues?: number;
  completedIssues?: number;
  milestones?: Milestone[];
  completedAt?: string;
  createdAt?: string;
  /**
   * When the project was archived, and by whom. An archived project is off the
   * project lists and its repositories are read-only on GitHub; Restore brings
   * both back. Set only by the archive and restore actions.
   */
  archivedAt?: string;
  archivedBy?: string;
}

/** What archiving or restoring a project did to one of its repositories on GitHub. */
export interface RepoArchiveOutcome {
  repo: string;
  state: 'archived' | 'already_archived' | 'restored' | 'already_active' | 'not_found' | 'failed';
  error?: string;
}

/** `POST /projects/:id/archive` and `/restore`. */
export interface ProjectArchiveResult {
  project: Project;
  repositories: RepoArchiveOutcome[];
}

export type BuildStepPhase =
  | 'requirements'
  | 'architecture'
  | 'implementation'
  | 'database'
  | 'validation'
  | 'review'
  | 'delivery';

/** A project's explicit, ordered build pipeline. */
export interface ProjectBuildStep {
  id: string;
  projectId: string;
  label: string;
  phase: BuildStepPhase;
  agentId?: string;
  squadId?: string;
  position: number;
  enabled: boolean;
  required: boolean;
  approvalGate?: boolean;
  dependsOn?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export type AgentRole = 
  | 'Architect' 
  | 'Coder' 
  | 'Reviewer' 
  | 'QA Tester' 
  | 'DevOps Engineer' 
  | 'Researcher' 
  | 'Triager'
  | 'Research Agent'
  | 'Architecture Agent'
  | 'Manager Agent'
  | 'Orchestrator Agent'
  | 'Database Agent'
  | 'Backend Agent'
  | 'Frontend Agent'
  | 'Mobile Agent'
  | 'Security / Code Quality Agent'
  | 'Validation / Checking Agent'
  | 'GitHub Finalization Agent';

export type AgentPhase = 'Planning' | 'Development' | 'Validation' | 'Finalization';

export type AgentAutonomyLevel = 
  | 'Supervised' 
  | 'Semi-Autonomous (Requires Approval)' 
  | 'Full Autonomy';

export type ModelProvider =
  | 'Anthropic'
  | 'OpenAI'
  /**
   * Google Antigravity (`agy`). Fronts Gemini 3.x, Claude and GPT-OSS through a
   * single CLI, and is what is actually installed on a machine with the
   * Antigravity IDE — the standalone `gemini` CLI usually is not.
   */
  | 'Antigravity'
  | 'DeepSeek'
  | 'Ollama'
  | 'LM Studio'
  | 'Google Gemini'
  | 'Groq'
  | 'OpenCode';

/** Effort values shared by the local CLI runtimes. Empty means Auto. */
export type ReasoningEffort =
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'
  | 'ultra';

export type AgentStatus = 'idle' | 'thinking' | 'executing' | 'error' | 'offline';
export type ReachabilityStatus = 'online' | 'unstable' | 'offline';
export type WorkStatus = 'working' | 'queued' | 'idle';
export type AgentAccessLevel = 'everyone' | 'team' | 'admins' | 'private';

export interface AgentEnvVar {
  key: string;
  value: string;
  isSecret?: boolean;
}

export interface AgentRunLog {
  id: string;
  timestamp: string;
  issueKey?: string;
  command: string;
  status: 'success' | 'failed' | 'running';
  durationMs: number;
  outputSnippet: string;
}

export interface AgentStats {
  totalRuns: number;
  successRate: number;
  /** Summed across this agent's runs, cache reads included. 0 until it runs. */
  tokensUsed: number;
  avgLatencyMs: number;
  /**
   * What the CLIs said the equivalent API calls would have cost. Alpha spawns
   * subscription CLIs, so this is a comparison figure, not a bill — and it is
   * absent for any provider whose CLI does not report cost.
   */
  costUsd?: number;
}

export interface Agent {
  id: string;
  name: string;
  role: AgentRole;
  avatar: string;
  color: string;
  description?: string;
  owner?: string;
  isMine?: boolean;
  allowedUsers?: AgentAccessLevel;
  /** Stable key for an official agent template seeded by the local daemon. */
  templateKey?: string;
  /** Template revision used when the local agent record was created. */
  templateVersion?: number;
  /** Paper-aligned delivery phase for official agent roles. */
  phase?: AgentPhase;
  /** True for Alpha's built-in, idempotently seeded role instances. */
  isSeeded?: boolean;
  /** Profile edits propagate to this agent's copies in the user's workspaces. */
  sharedKey?: string;
  machineStatus?: ReachabilityStatus;
  workStatus?: WorkStatus;
  machineName?: string;
  lastActive?: string;
  isArchived?: boolean;
  concurrencyLimit?: number;
  envVars?: AgentEnvVar[];
  mcpServers?: string[];
  customCliArgs?: string;
  runHistory?: AgentRunLog[];
  activity30d?: number[];
  modelProvider: ModelProvider;
  modelName: string;
  /** Optional; when absent the selected runtime uses its model default. */
  reasoningEffort?: ReasoningEffort | null;
  runtimeId: string;
  systemPrompt: string;
  autonomyLevel: AgentAutonomyLevel;
  temperature: number;
  skills: string[]; // skill IDs
  stats: AgentStats;
  status: AgentStatus;
  currentTask?: string;
  /**
   * Fields whose value comes from the agent's persona file rather than the
   * database, and which therefore cannot be changed from these controls.
   *
   * The daemon merges the file over the row before returning an agent, so the
   * values here are what the agent will actually run with. This list is what
   * lets the UI say so instead of offering an input that silently reverts.
   */
  managedByFile?: string[];
  /**
   * Whether the CLI behind this agent is usable on this machine.
   *
   * Alpha stores no provider credentials — agents run by spawning `claude`,
   * `codex` or `agy`, which authenticate from the machine's own keychain. So an
   * agent is only as available as its CLI, and that differs per person. Shown
   * on the roster because that is where someone looks before sending a message,
   * rather than after one has already failed.
   */
  readiness?: AgentReadiness;
}

/**
 * One MCP server on this computer, or one of Alpha's built-ins.
 *
 * Every enabled catalog server reaches every agent run on this computer; the
 * runner passes `--strict-mcp-config` unconditionally, so nothing configured
 * for the person's own CLI is reachable from a run.
 */
/** How a server is reached: a process Alpha spawns, or a URL it connects to. */
export type McpTransport = 'stdio' | 'http' | 'sse';

export interface McpServer {
  name: string;
  transport: McpTransport;

  /** stdio only — the command Alpha spawns, and its argv. */
  command?: string;
  args?: string[];
  /**
   * Key names only. The daemon never returns env values, because a catalog
   * entry can carry an API token and the panel only needs to count and replace
   * them, never read them back.
   */
  envKeys?: string[];

  /** http/sse only — the endpoint the CLI connects to. */
  url?: string;
  /** Header names only, for the same reason envKeys omits values. */
  headerKeys?: string[];

  /** Ships with Alpha; lives in code, not the catalog file, and cannot be edited. */
  builtin: boolean;
  /** A built-in still granted agent by agent: alpha-github and alpha-hosting. */
  permission: boolean;
  /** Whether agents receive this server. Always true for built-ins. */
  enabled: boolean;
  /** Whether agents may call its action tools with nobody there to approve each one. */
  unattendedWrites: boolean;
  /** Whether build implementation tasks and the planner also get it. */
  buildAccess: boolean;
}

/** The per-server switches Settings can change. */
export interface McpServerSettings {
  enabled?: boolean;
  unattendedWrites?: boolean;
  buildAccess?: boolean;
}

/** What the panel sends when adding or editing a catalog entry. */
export type McpServerInput =
  | { type?: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> };

export type AgentReadinessStatus =
  | 'ready'
  | 'signed_out'
  | 'not_installed'
  /** CLI is fine; the model this agent is pinned to is not offered any more. */
  | 'stale_model'
  | 'unknown';

export interface AgentReadiness {
  status: AgentReadinessStatus;
  /** One sentence naming what to do about it. */
  detail: string;
  /** The command to run, when there is one. */
  command?: string;
}

/**
 * An agent's persona file on the machine running the daemon.
 *
 * The file is the editable source for the system prompt, and its frontmatter
 * overrides the matching database columns. `effective` is the merged result —
 * what the agent will actually be on its next run — which neither the file nor
 * the agent record shows on its own.
 */
export interface AgentPersonaFile {
  agentId: string;
  /** Absolute path on the daemon's machine, shown so the file can be found. */
  path: string;
  exists: boolean;
  /** Raw markdown, frontmatter included. */
  content: string;
  /** Values the file declared but that had to be ignored, in plain language. */
  warnings: string[];
  effective: {
    name: string;
    role: AgentRole;
    modelProvider: ModelProvider;
    modelName: string;
    reasoningEffort?: ReasoningEffort;
    autonomyLevel: AgentAutonomyLevel;
    skills: string[];
    mcpServers: string[];
    systemPromptChars: number;
    /** 'agents/{id}.md' when the file supplied the prompt, else 'alpha.db'. */
    promptSource: string;
  };
}

export type SquadTopology = 'hierarchical' | 'sequential' | 'swarm' | 'consensus';

export interface Squad {
  id: string;
  name: string;
  description: string;
  avatar: string;
  color: string;
  leaderAgentId: string;
  memberAgentIds: string[];
  topology: SquadTopology;
  mission: string;
  activeRunsCount: number;
  completedRunsCount: number;
  /** Workspace-level owner; squad visibility is shared, while management remains owner-scoped. */
  ownerId?: string;
}

export type ProjectBuildCardStatus = 'completed' | 'running' | 'waiting' | 'review' | 'failed' | 'idle';

export interface ProjectBuildPhase {
  id: string;
  label: string;
  description: string;
  status: 'completed' | 'running' | 'waiting' | 'review' | 'failed';
  progress: number;
}

export type ProjectBuildActivityKind =
  | 'status'
  | 'stage'
  | 'assistant'
  | 'tool'
  | 'tool_result'
  | 'file_change'
  | 'handoff'
  | 'error'
  | 'summary'
  | 'attachment'
  | 'steering';

export interface ProjectBuildActivity {
  id: string;
  sequence: number;
  kind: ProjectBuildActivityKind;
  message: string;
  toolName?: string;
  detail?: string;
  isStreaming?: boolean;
  paths?: string[];
  createdAt: string;
}

export interface ProjectBuildAgentCard {
  /** A run or agent call. Agent ids alone are not unique across executions. */
  executionId: string;
  source: 'squad' | 'project_chat' | 'agent_run';
  sourceLabel: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  avatar?: string;
  color?: string;
  status: ProjectBuildCardStatus;
  progress: number;
  currentTask: string;
  currentStage?: string;
  runId?: string;
  agentCallId?: string;
  squadRunId?: string;
  orchestrationTaskId?: string;
  orchestrationAttemptNumber?: number;
  orchestrationTaskCount?: number;
  activity: ProjectBuildActivity[];
  filePaths?: string[];
  branchName?: string;
  updatedAt?: string | null;
  isStale?: boolean;
  output?: { kind: string; label: string; value: string };
}

export interface ProjectBuildHandoff {
  id: string;
  executionId: string;
  source: 'squad' | 'project_chat';
  squadRunId?: string;
  agentCallId?: string;
  fromAgentId?: string;
  from: string;
  toAgentId?: string;
  to: string;
  summary: string;
  createdAt: string;
  branchName?: string;
}

export interface AgentCallActivity {
  id: string;
  sequence: number;
  kind: 'status' | 'stage' | 'tool' | 'tool_result' | 'file_change' | 'handoff' | 'error' | 'summary' | 'attachment' | 'steering';
  message: string;
  toolName?: string;
  detail?: string;
  paths?: string[];
  createdAt: string;
}

export interface ProjectBuildChatCall {
  id: string;
  threadId?: string;
  messageId?: string;
  canOpenChat: boolean;
  chatLabel: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  operationMode: AgentCallMode;
  origin: 'agent_call' | 'chat_turn';
  status: AgentCallStatus;
  target?: AgentCallTarget;
  workingCopyId?: string;
  workingBranch?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  activities: AgentCallActivity[];
  artifacts: Array<{ id: string; artifactType: string; path?: string; createdAt: string }>;
  hasPatch: boolean;
  patchApplied: boolean;
}

export type LiveBuildOrchestrationStatus =
  | 'planning'
  | 'awaiting_plan_approval'
  | 'executing'
  | 'paused'
  | 'validating'
  | 'awaiting_approval'
  | 'publishing'
  | 'cancelling'
  | 'completed'
  | 'blocked'
  | 'recovery_required'
  | 'failed'
  | 'cancelled';

export type LiveBuildTaskStatus =
  | 'pending'
  | 'ready'
  | 'running'
  | 'submitted'
  | 'accepted'
  | 'blocked'
  | 'failed'
  | 'cancelled'
  | 'superseded';

export interface ProjectBuildDiffPreview {
  reviewType?: 'validated' | 'saved_checkpoint';
  repository?: string;
  baseCommit: string;
  resultCommit: string;
  branchName: string;
  changedPaths: string[];
  pathsTruncated: boolean;
  diff: string;
  truncated: boolean;
  repositories?: Array<{
    reviewType?: 'validated' | 'saved_checkpoint';
    repository: string;
    baseCommit: string;
    resultCommit: string;
    branchName: string;
    changedPaths: string[];
    pathsTruncated: boolean;
    diff: string;
    truncated: boolean;
  }>;
}

/** What a build's worktrees hold right now, against the commit the build started from. */
export interface LiveBuildChanges {
  generatedAt: string;
  repositories: Array<{
    repository: string;
    branchName: string;
    baseCommit: string;
    files: Array<{ path: string; status: 'added' | 'modified' | 'deleted'; additions: number; deletions: number }>;
    filesTruncated: boolean;
    diff: string;
    truncated: boolean;
  }>;
}

export type LiveBuildPlanningRecoveryState = 'interrupted' | 'needs_review' | 'manual_review' | 'retained' | 'cleaned';

export interface LiveBuildPlanningRecovery {
  runId: string;
  repository: string;
  branchName: string;
  baseCommit: string;
  state: LiveBuildPlanningRecoveryState;
  reason: string;
  revision: number;
  createdAt: string;
  canPreview: boolean;
}

export interface LiveBuildPlanningRecoveryPreview {
  baseCommit: string;
  headCommit: string;
  branchName: string;
  changedPaths: string[];
  pathsTruncated: boolean;
  diff: string;
  truncated: boolean;
}

export interface DependencyAuditSummary {
  id: string; repository: string; purpose: 'baseline' | 'verification' | 'self-check'; level: string; scanner: string;
  status: 'clean' | 'findings' | 'error'; passesPolicy: boolean; counts: Record<string, number>; createdAt: string;
  findings: Array<{ package: string; severity: string; range: string; advisories: string[] }>;
}

/**
 * One file or product record (the project brief or a recorded decision) the Orchestrator cited for
 * a fix; Alpha checked it exists. `commit` is where the quote was found.
 */
export type ResolvedWithoutYouEvidence =
  | { source: 'repository'; repository: string; path: string; quote: string; commit?: string }
  | { source: 'product_picture'; quote: string };

/**
 * A problem the Orchestrator fixed on its own during a build, listed at approval. Team only: the
 * build snapshot that carries it is never served to clients.
 */
export interface ResolvedWithoutYouItem {
  recoveryId: string;
  taskId?: string;
  taskTitle?: string;
  /** `retry_accepted`: the fix passed its checks. `retrying`: the specialist is applying it now. */
  status: 'retry_accepted' | 'retrying';
  /** 0: a routine problem in the task's own work. 1: the fix changed earlier accepted work. */
  tier: number;
  problem: string;
  fix: string;
  evidence: ResolvedWithoutYouEvidence[];
  resolvedAt: string;
}

/** How far Alpha resolves a stuck build on its own. */
export type ProjectOrchestrationAutonomy = 'off' | 'standard' | 'strict';

/** A project's build settings. `autonomy` and `sensitivePaths` come only to the team, never clients. */
export interface ProjectOrchestrationSettings {
  enabled: boolean;
  available: boolean;
  localOnly: true;
  reason?: string;
  autonomy?: ProjectOrchestrationAutonomy;
  /** Extra repository path patterns the project treats as sensitive, such as src/billing/**. */
  sensitivePaths?: string[];
}

export interface ProjectBuildOrchestration {
  milestones?: Array<{ id: string; title: string; status: 'unplanned' | 'active' | 'accepted' }>;
  /** Fixes the Orchestrator made without the person, shown at approval. */
  resolvedWithoutYou?: ResolvedWithoutYouItem[];
  run: {
    id: string;
    originChatThreadId?: string;
    status: LiveBuildOrchestrationStatus;
    revision: number;
    planVersion: number;
    goal: string;
    exclusions: string[];
    repository: string;
    branchName?: string;
    repositories?: Array<{ repository: string; branchName: string }>;
    currentTaskId?: string;
    /** Every running task; more than one when a frontend and a backend task run side by side. */
    activeTaskIds?: string[];
    pauseRequestedAt?: string;
    stoppedReason?: string;
    /** Set while a build waits for approval but its working copy, with the reviewed commit, is gone. */
    workspaceLostReason?: string;
    publication?: {
      repository?: string;
      branchName: string;
      baseBranch: string;
      resultCommit: string;
      pullRequestUrl: string;
      publishedAt: string;
    };
    publications?: Array<{
      repository: string;
      branchName: string;
      baseBranch: string;
      resultCommit: string;
      pullRequestUrl: string;
      publishedAt: string;
    }>;
    createdAt: string;
    updatedAt: string;
  };
  requirements: Array<{ id: string; description: string }>;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    kind: string;
    repository: string;
    ownerAgentId?: string;
    ownerName: string;
    assignmentReason: string;
    dependsOn: string[];
    requirementIds: string[];
    acceptanceCriteria: string[];
    requiredChecks: string[];
    dependencyAudit?: { scanner: 'npm'; purpose: 'baseline' | 'verification' | 'self-check'; level: string };
    scope: { includePaths: string[]; excludePaths: string[] };
    required: boolean;
    status: LiveBuildTaskStatus;
    revision: number;
    attemptCount: number;
    /** Count of work attempts, excluding the one read-only report-format retry. */
    executionAttemptCount?: number;
    /** Server-approved task retry action; the server remains the source of retry eligibility. */
    retryAvailable?: boolean;
    correctionOfTaskId?: string;
    correctionCycle?: number;
  }>;
  attempts: Array<{
    id: string;
    taskId: string;
    attemptNumber: number;
    reportFormatRetry?: boolean;
    /** The repository memory this attempt was given: file and commit per repository. */
    repositoryMemory?: Array<{ repository: string; file: string; version?: string }>;
    dependencyAudits?: DependencyAuditSummary[];
    prototypeRunId?: string;
    agentId?: string;
    agentName: string;
    status: 'starting' | 'running' | 'submitted' | 'accepted' | 'rejected' | 'failed' | 'cancelled' | 'recovery_required';
    startedAt?: string;
    completedAt?: string;
    resultCommit?: string;
    summary?: string;
    reportResponse?: string;
    reportResponseTruncated?: boolean;
    reportError?: string;
    reportSchemaVersionExpected?: number;
    reportSchemaVersionReceived?: number;
    failureReason?: string;
    report?: {
      requirementCoverage: Array<{ requirementId?: string; evidence?: string }>;
      criteriaEvidence: Array<{ criterion?: string; evidence?: string }>;
      deliverables: Array<{ summary?: string; paths: string[] }>;
      reportedChecks: Array<{ script?: string; result: 'passed' | 'failed' | 'not_run'; evidence?: string }>;
      reviewFindings?: Array<{
        targetTaskId: string;
        severity: 'warning' | 'blocking' | 'critical';
        title: string;
        requirementId?: string;
        path?: string;
        evidence: string;
        instruction: string;
      }>;
      blockers: string[];
    };
    verification?: {
      status?: string;
      missingScripts: string[];
      preparation?: { display?: string; exitCode: number | null; signal: string | null };
      commands: Array<{ script?: string; display?: string; exitCode: number | null; signal: string | null }>;
    };
    changedPaths: string[];
  }>;
  finalValidation?: {
    status?: string;
    missingScripts: string[];
    commands: Array<{ script?: string; display?: string; exitCode: number | null; signal: string | null }>;
    resultCommit?: string;
    noOpenBlockingFindings: boolean;
    repositories?: Array<{
      repository: string;
      status?: string;
      missingScripts: string[];
      commands: Array<{ script?: string; display?: string; exitCode: number | null; signal: string | null }>;
      resultCommit?: string;
    }>;
  };
  recovery?: LiveBuildRecoveryProjection;
  artifacts: Array<{
    id: string;
    taskId: string;
    type: string;
    version: number;
    contentHash: string;
    status: string;
    createdAt: string;
  }>;
  findings: Array<{
    id: string;
    taskId: string;
    sourceTaskId: string;
    severity: string;
    requirementId?: string;
    path?: string;
    status: string;
    correctionTaskId?: string;
    title?: string;
    evidence?: string;
    instruction?: string;
    check?: string;
    createdAt: string;
    resolvedAt?: string;
  }>;
}

export type LiveBuildRecoveryAction =
  | 'explain_failure'
  | 'retry_report_format'
  | 'repair_and_continue'
  | 'provide_guidance'
  /** Apply the Orchestrator's verified fix that it held back for the person (a sensitive area). */
  | 'apply_proposed_fix'
  /** Retire the tests the test guard asked for back, as obsolete, and retry the task without them. */
  | 'retire_tests'
  | 'recheck_prerequisite'
  | 'plan_final_validation_corrections'
  | 'resume_checkpoint'
  | 'review_saved_changes'
  | 'keep_paused'
  | 'cancel_build';

export interface LiveBuildRecoveryProjection {
  id: string;
  runId: string;
  phase: 'repairing' | 'waiting_for_user' | 'ready_to_continue' | 'resolved' | 'cancelled';
  category: 'project_code' | 'report' | 'review_input' | 'provider' | 'configuration' | 'workspace' | 'final_validation' | 'budget' | 'alpha' | 'unknown';
  code: string;
  summary: string;
  taskId?: string;
  taskTitle?: string;
  taskRevision?: number;
  attemptsUsed: number;
  repairBudget: number;
  reportCorrectionsUsed?: number;
  reportCorrectionLimit?: number;
  episodeNumber: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
  availableActions: LiveBuildRecoveryAction[];
  actionReasons: Partial<Record<LiveBuildRecoveryAction, string>>;
  /** The tests the task stopped over, per file, which `retire_tests` retires (when it is offered). */
  retirableTests?: Array<{ path: string; titles: string[] }>;
  /** The Orchestrator is looking into this stop now; the person need not act yet. */
  resolving?: boolean;
  /** What the Orchestrator found when it looked into this stop. Team only. */
  orchestratorResolution?: LiveBuildOrchestratorResolution;
}

/** The Orchestrator's account of a stopped task. */
export interface LiveBuildOrchestratorResolution {
  outcome: string;
  tier?: number;
  escalation?: string;
  diagnosis?: string;
  /** A product decision only the person can make, with the options framed. */
  question?: { text: string; options: Array<{ label: string; description?: string }>; why: string };
  /** A verified fix it held back for the person; `apply_proposed_fix` applies it in one step. */
  proposedFix?: string;
  /** Files (repository:path) the fix relies on, or "Product record" for the brief or a recorded decision. */
  evidence?: string[];
}

export interface LiveBuildRecoveryState {
  runId: string;
  runRevision: number;
  recovery?: LiveBuildRecoveryProjection;
  history: LiveBuildRecoveryProjection[];
}

export interface ProjectBuildSnapshot {
  project: Pick<Project, 'id' | 'name' | 'key' | 'description' | 'color' | 'status'>;
  squad: (Squad & { projectIds: string[]; memberCount: number }) | null;
  squads: Array<Squad & { assignment?: WorkspaceSquadProjectAssignment }>;
  eligible: boolean;
  canRun: boolean;
  canControlOrchestration?: boolean;
  orchestrationResumeAvailable?: boolean;
  canManage: boolean;
  status: SquadRun['status'] | 'idle';
  summary: {
    totalAgents: number;
    completed: number;
    running: number;
    waiting: number;
    review: number;
    failed: number;
    stale: number;
    progress: number;
  };
  phases: ProjectBuildPhase[];
  buildRuns: Array<{
    id: string;
    kind: 'squad' | 'orchestration';
    status: SquadRun['status'] | LiveBuildOrchestrationStatus;
    issueIdentifier?: string;
    issueTitle?: string;
    repository?: string;
    branchName: string;
    updatedAt: string;
  }>;
  issue?: Issue;
  activeRun: (SquadRun & { memberRuns: PrototypeRun[]; activities: RunActivity[] }) | null;
  agentCards: ProjectBuildAgentCard[];
  activity: ProjectBuildActivity[];
  handoffs: ProjectBuildHandoff[];
  handoff: {
    from: string;
    to: string;
    current?: string;
    next?: string;
  };
  artifacts: Array<{
    id: string;
    name: string;
    kind: string;
    detail: string;
    status: string;
    runId: string;
  }>;
  chatCalls: ProjectBuildChatCall[];
  orchestration?: ProjectBuildOrchestration | null;
  planningRecoveries?: LiveBuildPlanningRecovery[];
  lastUpdated: string;
}

export type RuntimeType = 'local' | 'cloud' | 'remote';
export type RuntimeStatus = 'online' | 'offline' | 'degraded' | 'scanning';
export type RuntimeCatalogSource = 'cli' | 'local_api' | 'remote_api' | 'cache' | 'none';
export type RuntimeUpdateSource = 'provider_cli' | 'npm' | 'remote_api' | 'none';

export interface RuntimeEngine {
  id: string;
  name: string;
  type?: RuntimeType;
  provider: ModelProvider;
  endpoint?: string;
  port?: number;
  status: RuntimeStatus;
  latencyMs?: number;
  modelsLoaded?: string[];
  models?: string[];
  version?: string;
  account?: {
    email?: string;
    org?: string;
    authMethod?: string;
    billing?: 'subscription' | 'api' | 'account' | 'unknown';
    plan?: string;
    note?: string;
  };
  vramUsageGb?: number;
  vramTotalGb?: number;
  gpuName?: string;
  isDefault?: boolean;
  detectedAt?: string;
  catalogSource?: RuntimeCatalogSource;
  catalogCheckedAt?: string;
  catalogFetchedAt?: string;
  catalogStale?: boolean;
  catalogError?: string;
  updateAvailable?: boolean;
  latestVersion?: string;
  updateCheckedAt?: string;
  updateError?: string;
  updateSource?: RuntimeUpdateSource;
  /** Whether agents on this runtime run without the developer's personal setup. */
  isolation?: {
    isolated: boolean;
    detail: string;
    action?: 'codex_sign_in';
  };
}

/** Codex sign-in for Alpha's own Codex home (desktop only). */
export interface CodexAlphaSignInState {
  status: 'signed_out' | 'waiting' | 'signed_in' | 'failed' | 'expired';
  verificationUrl?: string;
  userCode?: string;
  expiresAt?: string;
  error?: string;
}

/** Claude Code sign-in with a Claude subscription (desktop only). */
export interface ClaudeSignInState {
  status: 'signed_out' | 'waiting' | 'signed_in' | 'failed' | 'expired';
  /** Claude Code's sign-in link, for when its browser tab did not open. */
  verificationUrl?: string;
  expiresAt?: string;
  error?: string;
}

/** A board change an agent made, or asked a developer to confirm, on that developer's behalf. */
export interface BoardAgentChange {
  id: string;
  projectId: string;
  issueId?: string;
  runId: string;
  agentId?: string;
  agentName: string;
  actorUserId: string;
  actorLogin: string;
  action: 'create' | 'update' | 'move' | 'comment' | 'archive' | 'restore';
  status: 'applied' | 'held' | 'rejected' | 'expired' | 'undone' | 'failed';
  summary: string;
  input: Record<string, unknown>;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason?: string;
  createdAt: string;
  expiresAt?: string;
  decidedAt?: string;
  decidedBy?: string;
}

export type SkillCategory = 
  | 'File Operations' 
  | 'Browser & Web' 
  | 'Code Execution' 
  | 'Terminal & Shell' 
  | 'Git & GitHub' 
  | 'MCP Servers' 
  | 'Cloud & API'
  | 'Agent Skills';

export type SkillPermission = 'read_only' | 'write' | 'full_execution';
export type SkillSource = 'builtin' | 'system_detected' | 'mcp_server' | 'user' | 'project' | 'plugin';

export interface Skill {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: SkillCategory;
  permissions: SkillPermission;
  parametersCount: number;
  enabled: boolean;
  source: SkillSource;
  /** True when the skill came from an installed SKILL.md on this machine. */
  installed?: boolean;
  /** Absolute local path for a filesystem-detected skill. */
  path?: string;
  commandExample?: string;
  /**
   * CLI tools this skill grants a chat turn.
   *
   * Sent by the daemon from its own SKILL_TOOLS map rather than mirrored here —
   * a second copy is how the agent card came to advertise capability the runner
   * did not grant. Absent on an older daemon; render it as "unknown", never as
   * "nothing".
   */
  grantedTools?: string[];
}

export type DeploymentStatus = 'queued' | 'building' | 'agent_evaluating' | 'success' | 'failed';

export interface PipelineStage {
  name: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  durationSec?: number;
  logs: string[];
}

export interface Deployment {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  environment: 'Production' | 'Staging' | 'Preview';
  status: DeploymentStatus;
  branch: string;
  commitSha: string;
  commitMessage: string;
  triggeredBy: {
    type: 'human' | 'agent';
    name: string;
    avatar?: string;
  };
  durationSec: number;
  startedAt: string;
  stages: PipelineStage[];
  previewUrl?: string;
  sourceIssueId?: string;
  sourceRunId?: string;
}

export type NotificationType = 
  | 'agent_approval' 
  | 'issue_assigned' 
  | 'agent_completed' 
  | 'agent_failed' 
  | 'mention' 
  | 'deployment_status'
  | 'ops_incident'
  | 'client_account_created'
  | 'client_stage_action';

/** Who a notification is written for. Internal items never reach a client. */
export type Audience = 'client' | 'internal';

export interface InboxNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  archived?: boolean;
  timestamp: string;
  /** Defaults to 'internal' when absent — the safe direction. */
  audience?: Audience;
  /** Restricts an internal item further, to one staff member. */
  forUserId?: string;
  /** Scopes a client item to the client who owns it. */
  clientId?: string;
  /** For 'client', entityId is the Clients page key ("client:" + account ID). */
  entityType: 'issue' | 'agent' | 'squad' | 'deployment' | 'ops_incident' | 'client';
  entityId: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  meta?: {
    agentName?: string;
    agentRole?: string;
    issueIdentifier?: string;
    proposedChanges?: string;
    prUrl?: string;
    /** A client stage notice: the project whose conversation it opens. */
    projectId?: string;
  };
}

export interface ToolExecutionRecord {
  name: string;
  input: string;
  output: string;
  durationMs: number;
}

export interface ChatMessage {
  id: string;
  senderType: 'user' | 'agent' | 'system';
  agentId?: string;
  squadId?: string;
  senderName: string;
  senderAvatar?: string;
  content: string;
  timestamp: string;
  thinkingProcess?: string;
  toolsExecuted?: ToolExecutionRecord[];
  isStreaming?: boolean;
  messageType?: 'user' | 'assistant' | 'agent' | 'system' | 'agent_call' | 'build' | 'build_milestone' | 'build_proposal' | 'project_needed' | 'build_decision';
  agentCallId?: string;
  orchestrationRunId?: string;
  /** A build Alpha proposed instead of starting, awaiting the user's answer. */
  routeProposal?: ChatRouteProposal;
  /** A question the Orchestrator asked before planning. */
  decision?: ChatDecision;
  /** The build that kept this one from starting. */
  buildBlocker?: ChatBuildBlocker;
  operationMode?: AgentCallMode;
  agentCallStatus?: AgentCallStatus;
  revisionTarget?: AgentCallTarget;
  /** Attachment details are local metadata only; file bytes stay on this device. */
  attachments?: ChatAttachmentReference[];
  /** Optional skill IDs selected for this message only. */
  skillIds?: string[];
}

/** A build Alpha proposed in chat. */
export interface ChatDecision {
  question: string;
  options: Array<{ label: string; description?: string }>;
  status: 'open' | 'answered' | 'superseded';
  answer?: string;
}

export interface ChatBuildBlocker {
  runId: string;
  status: string;
  repository?: string;
  issueId?: string;
  issueIdentifier?: string;
  threadId?: string;
}

export interface ChatRouteProposal {
  sourceMessageId: string;
  goal: string;
  repositories: string[];
  status: 'open' | 'accepted' | 'dismissed';
}

export interface ChatAttachmentReference {
  id: string;
  name: string;
  contentType: string;
  byteLength: number;
  inspection: 'included_text' | 'available_to_runtime' | 'stored_only';
}

export interface ChatThread {
  id: string;
  title: string;
  agentIds: string[];
  /** The responder selected for this conversation, when it is not automatic Alpha. */
  targetAgentId?: string;
  /**
   * Which project this conversation is about, when it is about one.
   *
   * Decides the directory the agents in this thread can read. Absent means the
   * managed workspace root, which is right for a chat that is not about code.
   */
  projectId?: string;
  squadId?: string;
  lastMessageAt: string;
  pinned: boolean;
  lastMessageSnippet?: string;
  isFailed?: boolean;
  iconType?: 'asterisk' | 'flame' | 'sparkle' | 'bot';
  messages?: ChatMessage[];
  /**
   * 'internal' threads are staff talking to agents. 'client' threads are a
   * client talking to their project manager — never to an agent directly.
   * Defaults to 'internal' when absent.
   */
  audience?: Audience;
  clientId?: string;
  /** Set on creation. Matches `chat_threads.created_at` in the backend schema. */
  createdAt?: string;
}

/** User-curated context owned by one private chat thread. */
export interface ChatThreadMemory {
  threadId: string;
  content: string;
  revision: number;
  updatedAt?: string;
}

export interface ChatSyncStatus {
  enabled: boolean;
  state: 'synced' | 'syncing' | 'failed' | 'local_only' | 'shared';
  pending: number;
  failed: number;
}

export type AgentCallMode = 'ask' | 'review' | 'revise' | 'implement';
export type AgentCallStatus =
  | 'draft'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'awaiting_confirmation';

export type AgentCallTargetType =
  | 'message'
  | 'agent_response'
  | 'issue'
  | 'specification'
  | 'file'
  | 'code'
  | 'branch'
  | 'commit'
  | 'pull_request'
  | 'diff';

export interface AgentCallTarget {
  type: AgentCallTargetType;
  id: string;
  label?: string;
}

export interface AgentCallArtifact {
  id: string;
  agentCallId: string;
  artifactType: 'summary' | 'finding' | 'diff' | 'patch' | 'test_result' | 'file_reference' | 'log';
  path?: string;
  contentReference?: string;
  content?: string;
  createdAt: string;
}

export type AgentCallActivityKind = AgentCallActivity['kind'];

export interface AgentCall {
  id: string;
  workspaceId: string;
  projectId: string;
  threadId: string;
  messageId?: string;
  squadId: string;
  agentId: string;
  requestedBy: string;
  operationMode: AgentCallMode;
  origin?: 'agent_call' | 'chat_turn';
  status: AgentCallStatus;
  revisionTarget?: AgentCallTarget;
  instruction: string;
  workingCopyId?: string;
  resultMessageId?: string;
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  artifacts: AgentCallArtifact[];
  activities: AgentCallActivity[];
}

export interface ProjectChatAgent {
  id: string;
  name: string;
  role: string;
  description?: string;
  avatar?: string;
  color?: string;
  availability: 'ready';
  supportedModes: AgentCallMode[];
}

export interface ProjectChatSnapshot {
  project: {
    id: string;
    name: string;
    key: string;
    branch?: string;
    workingCopy: {
      status: 'connected' | 'not_connected';
      managed: boolean;
      /** The project's repositories, and how many of them this machine has. Absent from an older daemon. */
      repositories?: number;
      onMachine?: number;
    };
    /** Per-repository checkout state, used to route a build to the right working copy. */
    repositories?: Array<{ repo: string; connected: boolean }>;
  };
  /** Every visible, ready agent; the Orchestrator picks from the same set. */
  agents: ProjectChatAgent[];
}

export type ChatIntent = 'auto' | 'build' | 'ask';

export interface AnalyticsData {
  totalRuns24h: number;
  avgLatencyMs: number;
  totalAgentRuns: number;
  successRate: number;
  runTimeline: { hour: string; runs: number; completed: number; failed: number }[];
  agentBreakdown: { agentId: string; agentName: string; runs: number; efficiency: number }[];
  modelBreakdown: { modelName: string; percentage: number; totalCalls: number }[];
}

export interface WorkspaceSettings {
  workspaceName: string;
  workspaceSlug: string;
  activeTheme: 'dark' | 'midnight' | 'cyber';
  apiKeys: {
    openai: string;
    anthropic: string;
    gemini: string;
    groq: string;
    huggingface: string;
  };
  localRuntimeUrl: string;
  enableAutoTriage: boolean;
  defaultAutonomy: AgentAutonomyLevel;
  notificationsEnabled: boolean;
  telemetryEnabled: boolean;
  maxParallelAgentRuns: number;
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

/** A top-level collaboration boundary; projects hold the actual checkouts. */
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  organization?: string;
  role: WorkspaceRole;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------------------------------------------------------
 * Identity & access
 * ------------------------------------------------------------------------ */

/**
 * Whether the daemon has answered `/me`: not yet, yes, or not at all.
 *
 * `'unreachable'` is kept apart from a signed-out answer on purpose. "The
 * server said you are nobody" and "the server said nothing" need different
 * screens, and only the first one is a reason to show sign-in.
 */
export type IdentityStatus = 'loading' | 'ready' | 'unreachable';

/**
 * Who Alpha thinks you are, from the daemon.
 *
 * The GitHub login the org, the teams and every pull request already use, or
 * the OS username when GitHub is not signed in. `source` says which, so the UI
 * never implies a GitHub account that is not there.
 */
export interface Identity {
  /**
   * Whether this caller is signed in.
   *
   * Only ever false in the hosted deployment, which authenticates with a
   * session cookie. The desktop has no sign-in: identity there is the
   * machine's `gh` login, so it is always true and the app never renders a
   * sign-in surface.
   */
  authenticated?: boolean;
  /** Stable GitHub account id used by the desktop profile picker. */
  profileId?: string;
  /** Where to send the browser to sign in. Absent when OAuth is unconfigured. */
  signInUrl?: string;
  login: string;
  name?: string;
  avatarUrl?: string;
  source: 'github' | 'local';
  /** Every team the account belongs to, across organisations. */
  teams?: { org: string; slug: string }[];
  /**
   * The role the workspace's teams imply, or absent when nothing said —
   * no GitHub, no workspace org, or teams named something unrecognised.
   */
  role?: UserRole;
  /** The organisation this installation's projects belong to. */
  workspaceOrg?: string;
  /**
   * Whether this person may use Alpha at all.
   *
   * `no_team` means a GitHub account in a known workspace organisation that
   * belongs to no team granting a role. Every other reason a role is absent —
   * still loading, no GitHub, no workspace yet — stays `granted`, because
   * refusing those would lock out solo use and every fresh install.
   */
  access?: 'granted' | 'no_team';
  /**
   * Why GitHub is unavailable, when it is. `missing` means the CLI is not
   * installed — where a teammate who downloaded only the packaged app lands,
   * since `gh` is not bundled and every GitHub call shells out to it.
   */
  github?: 'ok' | 'missing' | 'signed_out';
}

/** A remembered desktop account. Tokens are never returned to the renderer. */
export interface GitHubProfile {
  id: string;
  login: string;
  name?: string;
  avatarUrl?: string;
  lastUsedAt: string;
  active: boolean;
  /**
   * Can be switched to without GitHub: this device keeps its sign-in and the
   * account was used within the last week. Absent from older daemons.
   */
  remembered?: boolean;
}

/** Why a remembered account could not be switched to without GitHub. */
export type ProfileSwitchRefusal = 'unknown_profile' | 'idle' | 'no_credential' | 'expired' | 'unverified';

export type UserRole = 'client' | 'dev' | 'pm' | 'admin';

/** A product workspace membership returned by the daemon. */
export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  role: UserRole;
  memberCount: number;
  joinCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceProjectAssignment {
  id: string;
  workspaceId: string;
  projectId: string;
  userId: string;
  status: 'active' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSquadProjectAssignment {
  id: string;
  workspaceId: string;
  squadId: string;
  projectId: string;
  relationship: 'owned' | 'assigned';
  status: 'active' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface User {
  id: string;
  name: string;
  /** GitHub identity does not always expose an email address. */
  email?: string;
  role: UserRole;
  avatar?: string;
  /** Organisation the client belongs to. Absent for internal staff. */
  company?: string;
  /** Project ids this user may see. Admin ignores this. */
  projectIds?: string[];
}

/* ---------------------------------------------------------------------------
 * Requirement documents (client intake -> specification)
 * ------------------------------------------------------------------------ */

/** Sizing band the architect assigns per requirement for delivery planning. */
export type ComplexityBand = 'S' | 'M' | 'L' | 'XL';

export type RequirementDocStatus =
  | 'draft'          // wizard answers captured, not yet compiled
  | 'in_review'      // compiled, PM refining
  | 'awaiting_client'// sent to client for scope review
  | 'approved'       // scope signed off
  | 'superseded';

export type RequestTrack = 'quick_task' | 'project';

export interface FunctionalRequirement {
  id: string;
  /** Plain-language line the client wrote, kept verbatim for traceability. */
  clientWording: string;
  /** Architect's formalised restatement. */
  requirement: string;
  band: ComplexityBand;
  acceptanceCriteria: string[];
  /** Client can drop this at the approval gate before scope is approved. */
  included: boolean;
}

export interface IntakeAnswers {
  // Step 1 - problem & background
  title: string;
  problem: string;
  affected: string;
  currentWorkaround: string;
  // Step 2 - goals & success
  definitionOfDone: string;
  successMeasure: string;
  urgency: IssuePriority;
  // Step 3 - scope
  capabilities: string[];
  outOfScope: string;
  concerns: string[];
  // Step 4 - constraints & references
  targetDate: string;
  expectedUsers: number;
  integrations: string;
  attachments: { id: string; name: string; sizeKb: number }[];
  // Step 5 - stakeholders
  approvers: string;
  updateCadence: 'daily' | 'weekly' | 'on_milestone';
}

export interface RequirementDoc {
  id: string;
  identifier: string;        // SPEC-1042
  title: string;
  track: RequestTrack;
  status: RequirementDocStatus;
  version: number;
  clientId: string;
  clientName: string;
  company?: string;
  answers: IntakeAnswers;
  /** Compiled by the architect agent from `answers`. */
  problemStatement: string;
  goals: string[];
  functionalRequirements: FunctionalRequirement[];
  nonFunctionalRequirements: string[];
  constraints: string[];
  outOfScope: string[];
  projectId?: string;        // set once converted
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentScorecard {
  tasks: number;
  acceptedFirstTry: number;
  acceptedAfterRetry: number;
  attempts: number;
  reportFormatRejections: number;
  blockersReported: number;
  scopeRejections: number;
  checkFailures: number;
  reviewFindings: number;
  lastWorkedAt?: string;
}

export interface AgentLesson {
  id: string;
  kind: 'report_format' | 'deliverables' | 'scope' | 'checks' | 'read_only' | 'coverage' | 'review';
  text: string;
  occurrences: number;
  lastSeenAt: string;
}

export interface AgentPerformance {
  scorecard: AgentScorecard;
  lessons: AgentLesson[];
  accepted: string[];
}

/** Who a change is for, how they use it, and the checklist that says when it is done. */
export interface FeatureSpec {
  schemaVersion: 1;
  epicTitle: string;
  summary: string;
  personas: Array<{ id: string; name: string; goal: string }>;
  journeys: Array<{ id: string; personaId: string; title: string; steps: string[] }>;
  requirements: Array<{ id: string; behavior: string; acceptanceCriteria: string[]; journeyIds: string[] }>;
  exclusions: string[];
  openQuestions: string[];
}

export interface FeatureSpecRecord {
  issueId: string;
  version: number;
  status: 'draft' | 'approved';
  spec: FeatureSpec;
  /** The task changed after approval; approve again before building. */
  stale: boolean;
  updatedBy: string;
  approvedBy?: string;
  approvedAt?: string;
  updatedAt: string;
}

export interface SystemProposal {
  schemaVersion: 1;
  epics: Array<{ title: string; outcome: string; personas: string[] }>;
}
