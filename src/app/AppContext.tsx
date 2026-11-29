import { CHAT_TAB_ENABLED, aiFeaturesEnabled } from '@/config/features';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ROLE_NAV } from '@/config/navigation';
import {
  NavigationTab,
  TabItem,
  Issue,
  IssueComment,
  IssueStatus,
  Project,
  Agent,
  RuntimeEngine,
  Skill,
  Deployment,
  InboxNotification,
  AnalyticsData,
  WorkspaceSettings,
  ChatMessage,
  ChatAttachmentReference,
  ChatIntent,
  ChatThread,
  PrototypeRun,
  RunActivity,
  ToastMessage,
  User,
  UserRole,
  SquadRun,
  RequirementDoc,
  IntakeAnswers,
  Milestone,
  Identity,
  IdentityStatus,
  WorkspaceSummary,
  ProjectArchiveResult
} from '@/shared/types';
import {
  defaultSettings,
  emptyAnalytics,
  isLegacyDemoAnalytics,
  migrateLegacyMockStorage,
  normalizeInboxNotifications,
  normalizeLegacyAgents,
  normalizeLegacyDeployments,
  normalizeLegacyIssues,
  normalizeLegacyPrototypeRuns,
  normalizeRequirementDocs,
  normalizeSettings
} from '@/data/defaults';
import { apiService, normalizeGitHubRepo, normalizeSkill, onWorkspaceRefused, parseApiError, setActiveWorkspaceId } from '@/shared/services/apiService';
import { chatSendFailureText } from '@/features/chat/chatSendFailure';
import { applyChatReplies, mergeLoadedTranscript, mergeThreadsWithCachedMessages } from './chatThreadHydration';
import { chatTabForThread } from './chatTabNavigation';
import { boardSyncFailureMessage, createBoardSyncCoordinator } from './boardSyncCoordinator';
import { runnerSocket } from '@/shared/services/runnerSocket';
import { fetchServerSnapshot, persist, describeWriteError, ServerStatus } from '@/shared/services/serverSync';
import { loadFromStorage, saveToStorage } from '@/shared/lib/storage';
import { catchUpBoard, loadCachedBoard } from '@/shared/services/boardSync';
import { supabase } from '@/shared/lib/supabase';
import { isDesktop } from '@/shared/desktop';
import type { OperationsNotification } from '@/shared/types/operations';
import { PM_NOTICE_PREFIX, pmNoticeToInbox, pmNotificationsApi } from '@/features/inbox/pmNotificationsApi';

function normalizeAnalytics(value: unknown, fallback: AnalyticsData = emptyAnalytics): AnalyticsData {
  if (isLegacyDemoAnalytics(value)) return fallback;
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const legacyTimeline = Array.isArray(raw.tokenTimeline) ? raw.tokenTimeline : [];
  const timeline = Array.isArray(raw.runTimeline)
    ? raw.runTimeline.map(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
        return {
          hour: String(row.hour ?? '—'),
          runs: Number(row.runs ?? 0),
          completed: Number(row.completed ?? row.runs ?? 0),
          failed: Number(row.failed ?? 0)
        };
      })
    : legacyTimeline.map(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
        return { hour: String(row.hour ?? '—'), runs: 0, completed: 0, failed: 0 };
      });
  const agentBreakdown = Array.isArray(raw.agentBreakdown)
    ? raw.agentBreakdown.map(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
        return {
          agentId: String(row.agentId ?? ''),
          agentName: String(row.agentName ?? row.agentId ?? 'Unknown agent'),
          runs: Number(row.runs ?? 0),
          efficiency: Number(row.efficiency ?? 0)
        };
      })
    : fallback.agentBreakdown;
  const modelBreakdown = Array.isArray(raw.modelBreakdown)
    ? raw.modelBreakdown.map(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
        return {
          modelName: String(row.modelName ?? 'Unknown model'),
          percentage: Number(row.percentage ?? 0),
          totalCalls: Number(row.totalCalls ?? 0)
        };
      })
    : fallback.modelBreakdown;
  return {
    totalRuns24h: Number(raw.totalRuns24h ?? raw.totalAgentRuns ?? fallback.totalRuns24h),
    avgLatencyMs: Number(raw.avgLatencyMs ?? fallback.avgLatencyMs),
    totalAgentRuns: Number(raw.totalAgentRuns ?? fallback.totalAgentRuns),
    successRate: Number(raw.successRate ?? fallback.successRate),
    runTimeline: timeline,
    agentBreakdown,
    modelBreakdown
  };
}

export interface RunPlanDraft {
  agentId: string;
  plan: string[];
  updatedAt: string;
}

const isBlankChatTab = (tab: TabItem) => tab.view === 'chat'
  && !tab.sessionState?.activeThreadId && !tab.sessionState?.['chat.history']
  && !Object.entries(tab.sessionState ?? {}).some(([key, value]) =>
    key.startsWith('chat.session.draft.') && (Array.isArray(value) ? value.length > 0 : Boolean(value) && value !== 'ask'));

export type ChatThreadsLoadState = 'idle' | 'loading' | 'ready' | 'stale' | 'error';

interface AppContextType {
  /** Reachability of the local Alpha daemon. Agents cannot run while 'offline'. */
  serverStatus: ServerStatus;
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  tabs: TabItem[];
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  openNewTab: (view?: NavigationTab, sessionState?: Record<string, unknown>) => string;
  openChatThread: (id: string) => void;
  openChatThreadWhenReady: (id: string, fallback?: Pick<ChatThread, 'title' | 'projectId'>) => Promise<boolean>;
  openChatDraft: (projectId?: string) => void;
  openChatHistory: (projectId?: string) => void;
  closeTab: (tabId: string) => void;
  isActiveTab: boolean;
  setTabView: (tabId: string, view: NavigationTab) => void;
  setTabSessionState: (
    tabId: string,
    key: string,
    value: unknown | ((current: unknown) => unknown)
  ) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  notificationPanelOpen: boolean;
  setNotificationPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  
  // Issues
  issues: Issue[];
  createIssue: (issue: Omit<Issue, 'id' | 'identifier' | 'createdAt' | 'updatedAt' | 'comments' | 'subtasks'> & { subtasks?: string[] }, options?: CreateIssueOptions) => Issue | null;
  updateIssueStatus: (id: string, status: IssueStatus) => void;
  updateIssue: (id: string, updates: Partial<Issue>) => void;
  /** Show a task the server already saved (for example after approving its spec) without writing it again. */
  applySavedIssue: (issue: Issue) => void;
  addIssueComment: (issueId: string, comment: IssueComment) => void;
  deleteIssue: (id: string) => void;
  /** Take a task off the board, keeping its history. */
  archiveIssue: (id: string) => void;
  /** Put an archived task back on the board. */
  restoreIssue: (issue: Issue) => Promise<boolean>;
  runAgentOnIssue: (issueId: string, agentId?: string) => void;
  prototypeRuns: PrototypeRun[];
  runSetupIssueId: string | null;
  runSetupAgentId: string | null;
  runPlanDrafts: Record<string, RunPlanDraft>;
  saveRunPlanDraft: (issueId: string, agentId: string, plan: string[]) => void;
  clearRunPlanDraft: (issueId: string) => void;
  closeRunSetup: () => void;
  startPrototypeRun: (issueId: string, agentId: string, plan: string[], scenario: PrototypeRun['scenario']) => PrototypeRun | null;
  cancelPrototypeRun: (runId: string) => void;
  retryPrototypeRun: (runId: string) => void;
  /** Load a summarized run's stage logs and activity, for a screen that shows them. */
  loadRunDetail: (runId: string) => void;
  
  // Projects
  /** Active projects. Archived ones are in `archivedProjects`, off every list and board. */
  projects: Project[];
  archivedProjects: Project[];
  createProject: (project: Omit<Project, 'id' | 'totalIssues' | 'completedIssues' | 'progressPercentage' | 'milestones'>) => Promise<Project>;
  updateProject: (id: string, updates: Partial<Project>) => Promise<boolean>;
  /**
   * Delete a project once the server confirms. `repositoriesConfirm` (its key)
   * deletes its repositories and their hosting first. Resolves false on failure,
   * after a toast saying why.
   */
  deleteProject: (id: string, options?: { repositoriesConfirm?: string }) => Promise<boolean>;
  /** Archive a project and its repositories; null on failure, after a toast. */
  archiveProject: (id: string) => Promise<ProjectArchiveResult | null>;
  restoreProject: (id: string) => Promise<ProjectArchiveResult | null>;
  
  // Agents
  agents: Agent[];
  createAgent: (agent: Omit<Agent, 'id' | 'stats' | 'status'>) => Agent | null;
  /**
   * Create an agent from a persona file someone shared.
   *
   * The daemon owns this one rather than the client: it parses the file,
   * validates it, mints an id that does not collide on this machine, and writes
   * the persona to disk. Resolves with anything the file declared that had to be
   * ignored, so the importer can be told rather than left guessing.
   */
  importAgent: (content: string) => Promise<{ agent: Agent; warnings: string[] }>;
  updateAgent: (id: string, updates: Partial<Agent>) => void;
  setAgentSharing: (id: string, shared: boolean) => Promise<void>;
  duplicateAgent: (id: string) => Agent | null;
  archiveAgent: (id: string) => void;
  restoreAgent: (id: string) => void;
  deleteAgent: (id: string) => void;
  bulkUpdateAgents: (ids: string[], updates: Partial<Agent>) => void;
  bulkArchiveAgents: (ids: string[]) => void;
  
  /** Builds from before squads were removed; read-only history and stop controls. */
  squadRuns: SquadRun[];
  /**
   * Start an Orchestrator build for a board issue. Opens a project chat thread
   * for it and returns that thread's id, or null when the build cannot start.
   */
  /** Plan a board task's build in the task's private thread; planChanges asks for a different plan. */
  startIssueBuild: (issueId: string, planChanges?: string) => Promise<string | null>;
  
  // Runtimes
  runtimes: RuntimeEngine[];
  isScanningRuntimes: boolean;
  scanLocalRuntimes: () => Promise<void>;
  setDefaultRuntime: (id: string) => void;
  
  // Skills
  skills: Skill[];
  toggleSkill: (id: string) => void;
  isScanningSkills: boolean;
  scanInstalledSkills: () => Promise<void>;
  
  // Deployments
  deployments: Deployment[];
  triggerDeployment: (
    projectId: string,
    env?: 'Production' | 'Staging' | 'Preview',
    source?: { issueId?: string; runId?: string }
  ) => Promise<void>;
  
  // Inbox
  inbox: InboxNotification[];
  unreadInboxCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  archiveNotification: (id: string) => void;
  handleApproval: (notificationId: string, action: 'approved' | 'rejected') => Promise<void>;
  
  // Analytics
  analytics: AnalyticsData;
  
  // Chat
  chatThreads: ChatThread[];
  /** Whether the project conversation list is authoritative, stale, or unavailable. */
  chatThreadsLoadState: ChatThreadsLoadState;
  chatThreadsError: string | null;
  retryChatThreads: () => Promise<void>;
  activeThreadId: string | null;
  transcriptState: (threadId: string) => 'loading' | 'ready' | 'error';
  loadTranscript: (threadId: string) => void;
  setActiveThreadId: (id: string | null) => void;
  createNewThread: (title?: string, projectId?: string) => string;
  /** Rename a conversation; resolves false when nothing was saved (blank, unchanged or refused). */
  renameThread: (threadId: string, title: string) => Promise<boolean>;
  setThreadProject: (threadId: string, projectId: string | null) => Promise<ChatThread & {
    workspaceDir: string | null;
    workspaceManaged: boolean | null;
  }>;
  refreshChatThread: (threadId: string) => Promise<ChatMessage[]>;
  deleteThread: (id: string) => void;
  chatMessages: ChatMessage[];
  isAgentTyping: boolean;
  chatTypingByThread: Record<string, boolean>;
  activeChatAgentId: string | null;
  setActiveChatAgentId: (id: string | null) => void;
  sendChatMessage: (content: string, threadId?: string | null, repositories?: string[], intent?: ChatIntent, attachments?: ChatAttachmentReference[], options?: ChatSendOptions) => Promise<void>;
  clearChat: (threadId?: string | null) => void;
  
  // Settings
  settings: WorkspaceSettings;
  updateSettings: (updates: Partial<WorkspaceSettings>) => void;

  // Prototype feedback
  toasts: ToastMessage[];
  showToast: (title: string, description?: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  // Identity & access
  currentUser: User;
  /**
   * Who the daemon says you are. Undefined until it answers, and `source`
   * distinguishes a GitHub login from a bare OS username.
   */
  identity?: Identity;
  /**
   * Whether `/me` has answered. `'unreachable'` means it has not answered at
   * all, which is different from answering "signed out" -- the web build must
   * not guess a role from silence. See App.tsx.
   */
  identityStatus: IdentityStatus;
  /** True when the user chose to keep using Alpha without GitHub. */
  localMode: boolean;
  /** Leave the GitHub setup gate and use the local board. */
  continueInLocalMode: () => void;
  /** Re-resolve identity, for after someone is added to a team. */
  refreshIdentity: () => Promise<void>;
  /** Pull the board from GitHub now. */
  syncBoard: () => Promise<void>;
  /** Fetch only the board changes since the last read (after an agent turn), without a GitHub sync. */
  refreshBoardState: () => Promise<void>;
  /** When the last successful sync finished, or null if none has. */
  lastSyncedAt: string | null;
  syncing: boolean;
  users: User[];
  /** The signed-in user's role in the active workspace, as the server says. */
  role: UserRole;
  can: (capability: Capability) => boolean;
  visibleTabs: NavigationTab[];

  // Product workspace context
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  activeWorkspace: WorkspaceSummary | null;
  workspaceLoading: boolean;
  workspaceSwitching: boolean;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  createWorkspace: (name: string, members?: Array<{ userId: string; role: UserRole }>) => Promise<WorkspaceSummary | null>;
  refreshWorkspaces: () => Promise<void>;

  // Requirement documents
  requirementDocs: RequirementDoc[];
  submitIntake: (answers: IntakeAnswers) => RequirementDoc | null;
  updateRequirementDoc: (id: string, updates: Partial<RequirementDoc>) => void;
  toggleRequirementIncluded: (docId: string, reqId: string) => void;
  sendDocToClient: (docId: string) => void;
  approveScope: (docId: string) => Project | undefined;
  requestScopeChanges: (docId: string, reason: string) => void;

}

/* Capability names are behavioural, not tab names, so a surface can be shared
 * by two roles while the actions on it differ. */
export type Capability =
  | 'view_identity'
  | 'view_projects'
  /** Edit a project's details, resources and settings. Not create or delete. */
  | 'edit_projects'
  | 'manage_projects'
  /** Provision a new GitHub repository for a PM-owned project. */
  | 'provision_repositories'
  | 'view_issues'
  | 'manage_issues'
  | 'view_agents'
  | 'manage_agents'
  /** Start, follow, and stop Orchestrator builds. */
  | 'run_builds'
  | 'view_skills'
  | 'manage_skills'
  | 'view_runtimes'
  | 'manage_runtimes'
  | 'view_runs'
  | 'approve_runs'
  /** Approve a reviewed Orchestrator build and open its code pull request(s). */
  | 'publish_build'
  /** Enable, pause, and resume the reviewed delivery pipeline to UAT. */
  | 'control_uat_delivery'
  | 'manage_chat'
  | 'view_integrations'
  | 'manage_integrations'
  | 'manage_mcp'
  | 'sync_board'
  | 'manage_settings'
  | 'manage_deployments'
  /** Set hosting variables on uat and dev; main needs manage_deployments. Mirrors the server's deployment.env_preview. */
  | 'manage_preview_env'
  | 'create_project'
  | 'manage_documents'
  | 'approve_scope'
  | 'approve_production'
  | 'run_agents'
  | 'contact_client'
  | 'submit_intake'
  | 'bind_workspace'
  | 'view_members'
  | 'manage_members'
  | 'view_operations'
  | 'manage_operations';

const KNOWN_ROLES: UserRole[] = ['client', 'dev', 'pm', 'admin'];

const ROLE_CAPABILITIES_ALL: Record<UserRole, Capability[]> = {
  client: ['view_identity', 'view_projects', 'approve_scope', 'submit_intake'],
  dev: [
    'view_identity',
    'view_projects',
    'edit_projects',
    // Hosting variables on uat and dev; production stays with project managers.
    'manage_preview_env',
    'view_issues',
    'manage_issues',
    'view_agents',
    // Developers can create and maintain the local personas they run.
    'manage_agents',
    'run_agents',
    'run_builds',
    'view_skills',
    'view_runtimes',
    'manage_runtimes',
    'view_runs',
    'publish_build',
    'control_uat_delivery',
    'manage_chat',
    'view_integrations',
    'sync_board',
    // Developers may see the real workspace roster, but cannot edit it.
    'view_members',
    // A developer points Alpha at their own checkout; it is their disk.
    'bind_workspace'
  ],
  pm: [
    'view_identity',
    'view_projects',
    'edit_projects',
    'manage_projects',
    'provision_repositories',
    'view_issues',
    'manage_issues',
    // In the desktop app a PM works with agents exactly as a developer does:
    // chat, run builds, and configure agents and runtimes. Skills and the
    // workspace MCP catalog stay admin-only, as for developers: an MCP server is
    // a command every member's desktop launches. On the hosted web app
    // AI_CAPABILITIES below takes all of it away again.
    'view_agents',
    'manage_agents',
    'run_agents',
    'run_builds',
    'manage_chat',
    'view_skills',
    'view_runtimes',
    'manage_runtimes',
    'view_runs',
    'publish_build',
    'control_uat_delivery',
    'manage_documents',
    'view_integrations',
    'manage_integrations',
    'sync_board',
    'manage_settings',
    'create_project',
    'contact_client',
    'bind_workspace',
    'view_members',
    /*
     * A project manager staffs their own workspace. Granting `admin` is still
     * an admin's to do, and the server refuses it for anyone else.
     */
    'manage_members'
  ],
  admin: [
    'view_identity',
    'view_projects',
    'edit_projects',
    'view_issues',
    'manage_issues',
    'view_agents',
    'manage_agents',
    'run_builds',
    'manage_chat',
    'view_skills',
    'manage_skills',
    'view_runtimes',
    'manage_runtimes',
    'view_runs',
    'approve_runs',
    'publish_build',
    'control_uat_delivery',
    'manage_documents',
    'approve_scope',
    'view_integrations',
    'manage_integrations',
    'manage_mcp',
    'sync_board',
    'manage_settings',
    'manage_deployments',
    'manage_preview_env',
    'approve_production',
    'run_agents',
    'contact_client',
    'view_members',
    'manage_members',
    'view_operations',
    'manage_operations'
  ]
};

/**
 * Every capability that exists only to work with AI agents; withheld wherever the role's AI
 * features are off (a PM or admin on the hosted web app). GitHub Connected Accounts
 * (`*_integrations`) and publishing a reviewed build to UAT are delivery work, so they stay.
 */
const AI_CAPABILITIES: readonly Capability[] = [
  'view_agents', 'manage_agents', 'run_agents', 'run_builds', 'manage_chat',
  'view_skills', 'manage_skills', 'view_runtimes', 'manage_runtimes', 'manage_mcp', 'approve_runs'
];

/**
 * What a role may do in a runtime. Hiding a tab is not a permission, so a role
 * whose AI features are off there (a project manager or admin on the hosted web app)
 * also loses every capability that only exists to work with agents. `desktopApp`
 * is a parameter so tests can ask about either runtime.
 */
export function roleCapabilities(role: UserRole, desktopApp: boolean = isDesktop): Capability[] {
  const capabilities = ROLE_CAPABILITIES_ALL[role];
  return aiFeaturesEnabled(role, desktopApp) ? capabilities : capabilities.filter(capability => !AI_CAPABILITIES.includes(capability));
}

/** The running app's capabilities: desktop or hosted is fixed for the life of the page. */
const ROLE_CAPABILITIES = Object.fromEntries(KNOWN_ROLES.map(role => [role, roleCapabilities(role)])) as Record<UserRole, Capability[]>;

/**
 * Which destinations each role may reach.
 *
 * Was a literal here, a second table in Sidebar.tsx, and two switch statements
 * in App.tsx — four copies that had already diverged. Now one table in
 * config/navigation, and this is the alias the rest of the store still reads.
 */
const ROLE_TABS = ROLE_NAV;

/** What to do once the daemon has saved a new task. */
export interface CreateIssueOptions {
  /** Called with the saved task, which has its real id and identifier. */
  onSaved?: (issue: Issue) => void;
}

export interface ChatSendOptions {
  buildDecision?: import('@/features/chat/chatBuildDecision').ChatBuildDecision;
  /** Board issue the build is for; the Orchestrator builds it instead of filing a new one. */
  issueId?: string;
  /** Project of a thread created in the same tick, before it reaches `chatThreads`. */
  projectId?: string;
  /** Approval policy for the selected runtime when this message is handled as chat. */
  approvalMode?: 'ask' | 'approve' | 'full';
  /** Optional installed skills selected for this message only. */
  skillIds?: string[];
}

const AppContext = createContext<AppContextType | undefined>(undefined);

/**
 * A new task's temporary id, mapped to the id the daemon saved it under.
 *
 * A task published to GitHub is saved under GitHub's id, so anything still
 * holding the temporary one, such as an open drawer, follows it here.
 */
const savedIssueIds = new Map<string, string>();
export const currentIssueId = (id: string): string => savedIssueIds.get(id) ?? id;
export const TabSessionContext = createContext<{ tabId: string } | null>(null);

const navigationTabs: NavigationTab[] = [
  'portal', 'intake', 'documents', 'chat', 'issues', 'projects', 'agents',
  'analytics', 'skills', 'deployments', 'operations',
  'build_room', 'settings'
];

function createTabId(): string {
  const id = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `tab-${id}`;
}

function normalizeTabs(saved: unknown, fallback: TabItem, allowedViews: NavigationTab[]): TabItem[] {
  if (!Array.isArray(saved) || saved.length === 0) return [fallback];
  const usedIds = new Set<string>();
  const normalized = saved.flatMap((item: unknown): TabItem[] => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as Partial<TabItem>;
    const legacyRuntimeView = raw.view === 'runtimes';
    const savedView = legacyRuntimeView
      ? 'settings'
      : navigationTabs.includes(raw.view as NavigationTab)
        ? raw.view as NavigationTab
        : fallback.view;
    // Archive destinations removed for this role by migrating their saved tab
    // to the role's landing view. This also updates the visible tab title.
    const view = allowedViews.includes(savedView) ? savedView : fallback.view;
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : createTabId();
    if (usedIds.has(id)) id = createTabId();
    usedIds.add(id);
    const sessionState = raw.sessionState && typeof raw.sessionState === 'object' && !Array.isArray(raw.sessionState)
      ? raw.sessionState as Record<string, unknown>
      : {};
    if (legacyRuntimeView && !sessionState['settings.section']) sessionState['settings.section'] = 'providers';
    return [{ ...raw, id, view, sessionState }];
  });
  return normalized.length ? normalized : [fallback];
}

type WorkspaceMemberRecord = {
  id: string;
  userId: string;
  role: UserRole;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // This runs before any cache-backed state initializer below. The migration
  // only recognizes records from Alpha's retired demo dataset.
  migrateLegacyMockStorage();

  // Role is resolved before any tab state, because what a tab is allowed to be
  // depends on it.
  /**
   * Resolved once from the daemon, which reads it from `gh`.
   *
   * Not persisted: signing in or out on the machine changes the answer, and a
   * stale login attributing issues to the wrong person is worse than a moment
   * without one.
  */
  const [identity, setIdentity] = useState<Identity | undefined>(undefined);
  const [identityStatus, setIdentityStatus] = useState<IdentityStatus>('loading');
  /**
   * Local mode remains useful while developing the web shell, but the
   * packaged desktop app now requires an explicit GitHub profile sign-in.
   * Ignore an older persisted local-mode flag there so a previous install
   * cannot bypass the profile gate after upgrading.
   */
  const [localMode, setLocalMode] = useState<boolean>(() =>
    isDesktop ? false : loadFromStorage<boolean>('local_mode', false)
  );

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(() =>
    loadFromStorage<string | null>('active_workspace_id', null)
  );
  /** The selected workspace right now, for async work that must not apply to another one. */
  const activeWorkspaceRef = useRef<string | null>(activeWorkspaceId);
  activeWorkspaceRef.current = activeWorkspaceId;
  /**
   * Board caches are per workspace. Seeding state from the unscoped keys let an
   * old roster from a retired build be written straight into the active
   * workspace's cache by the save effects below, before the board had loaded.
   */
  const initialWorkspaceCacheKey = (key: string) => {
    const workspaceId = loadFromStorage<string | null>('active_workspace_id', null);
    return workspaceId ? `${key}:${workspaceId}` : key;
  };
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceSwitching, setWorkspaceSwitching] = useState(false);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberRecord[]>([]);

  const activeWorkspace = workspaces.find(workspace => workspace.id === activeWorkspaceId) ?? null;
  /**
   * Normalised here, not at each lookup.
   *
   * The daemon has its own role vocabulary and has served 'owner', which is no
   * key in ROLE_TABS, ROLE_CAPABILITIES or ROLE_SECTION_ORDER. Reading an
   * unknown key straight through returned undefined and crashed the first
   * component to index one, so an unrecognised role is funnelled into the same
   * 'pm' fallback an absent one already used.
   */
  const rawRole = activeWorkspace?.role ?? identity?.role;
  const role: UserRole = KNOWN_ROLES.includes(rawRole as UserRole) ? (rawRole as UserRole) : 'pm';
  const roleTabs = ROLE_TABS[role];

  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  /** Guards against overlapping syncs without waiting for a re-render. */
  const syncingRef = useRef(false);
  const projectWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  /** A sync was asked for while one ran; run it again when that one ends. */
  const resyncRef = useRef(false);
  /** Sync warnings already shown this session. */
  const reportedSyncErrorsRef = useRef(new Set<string>());
  const syncBoardRef = useRef<() => Promise<void>>(async () => {});
  const catchUpWorkspaceBoard = useCallback((workspaceId: string) => catchUpBoard(workspaceId), []);

  /**
   * Pull the board from GitHub.
   *
   * One at a time: the poll and the button share this, and two overlapping
   * pulls race to write the same cards — the second to finish leaves the board
  * holding the older answer.
  */
  const syncBoard = useCallback(async () => {
    // Local mode deliberately keeps the board on this machine. Avoid calling
    // the GitHub-backed sync endpoint (and surfacing an avoidable ENOENT toast)
    // until the user connects an account.
    if (localMode || !ROLE_CAPABILITIES[role].includes('sync_board')) return;
    // A change announced mid-sync is not lost: it runs once more afterwards.
    if (syncingRef.current) {
      resyncRef.current = true;
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const workspaceId = activeWorkspaceId;
      const report = await apiService.syncBoard();
      const imported = report.projectsImported ?? 0;
      if (workspaceId) {
        const board = await catchUpWorkspaceBoard(workspaceId);
        if (workspaceId === activeWorkspaceId) {
          setProjects(board.state.projects);
          setAgents(board.state.agents);
          setIssues(board.state.issues);
        }
      }
      setLastSyncedAt(new Date().toISOString());

      if (imported > 0) {
        showToast(
          'Repositories added',
          `${imported} ${imported === 1 ? 'repository is' : 'repositories are'} now on the board as projects.`,
          'success'
        );
      }
      if (report.created + report.updated > 0) {
        showToast('Board synced', `${report.created} new, ${report.updated} updated from GitHub.`, 'success');
      }
      // A workspace where one repository is unreachable still synced the
      // others, so failures are named rather than failing the whole run.
      for (const e of report.errors ?? []) {
        // Once per session: a warning that needs someone to act on it does not
        // get more useful by repeating.
        const seen = `${e.project}
${e.detail}`;
        if (reportedSyncErrorsRef.current.has(seen)) continue;
        reportedSyncErrorsRef.current.add(seen);
        showToast(`${e.project} did not sync`, e.detail, 'error');
      }
    } catch (err) {
      showToast('Sync failed', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      if (resyncRef.current) {
        resyncRef.current = false;
        void syncBoardRef.current();
      }
    }
  }, [activeWorkspaceId, catchUpWorkspaceBoard, localMode, role]);
  syncBoardRef.current = syncBoard;

  const refreshBoardState = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const workspaceId = activeWorkspaceId;
    try {
      const result = await catchUpWorkspaceBoard(workspaceId);
      if (workspaceId !== activeWorkspaceId) return;
      setProjects(result.state.projects);
      setAgents(result.state.agents);
      setIssues(result.state.issues);
    } catch {
      // The regular board catch-up will try again.
    }
  }, [activeWorkspaceId, catchUpWorkspaceBoard]);

  /**
   * The board, as it moves.
   *
   * Everyone used to find out when they next asked: this app re-syncs when it
   * regains focus, a desktop when someone presses Sync. So a project manager
   * watching a developer's run saw the card move some time after it moved, and
   * two people editing the same board spent that interval looking at different
   * truths.
   *
   * The database sends a cursor-only nudge on the workspace's own channel.
   * The actual rows still come from the API, which applies the same permissions
   * as everywhere else. The marker contains no board data to trust or display.
   *
   * Private, like every channel here: Realtime admits only a token whose
   * workspace matches the channel's.
   */
  useEffect(() => {
    if (localMode || !activeWorkspaceId || workspaceLoading || workspaceSwitching || identityStatus !== 'ready') return;

    let cancelled = false;
    /** Once per failure, not on every retry; a recovered board can warn again later. */
    const failurePrefix = `board:${activeWorkspaceId}:`;
    const coordinator = createBoardSyncCoordinator(async () => {
      const result = await catchUpWorkspaceBoard(activeWorkspaceId);
      if (cancelled) return;
      setProjects(result.state.projects);
      setAgents(result.state.agents);
      setIssues(result.state.issues);
      setServerStatus('online');
      for (const seen of reportedSyncErrorsRef.current) {
        if (seen.startsWith(failurePrefix)) reportedSyncErrorsRef.current.delete(seen);
      }
    }, undefined, error => {
      if (cancelled) return;
      const message = boardSyncFailureMessage(error);
      if (!message) return;
      const seen = failurePrefix + message;
      if (reportedSyncErrorsRef.current.has(seen)) return;
      reportedSyncErrorsRef.current.add(seen);
      showToast('Couldn’t load the team board', message, 'error');
    });
    const onVisibilityChange = () => coordinator.onVisible();
    document.addEventListener('visibilitychange', onVisibilityChange);
    // The fallback and focus catch-up also work in builds without Realtime.
    const channel = supabase
      ? supabase
        .channel(`workspace:${activeWorkspaceId}:board`, { config: { private: true } })
        .on('broadcast', { event: 'board_changed' }, () => coordinator.notify())
      : null;
    if (channel && supabase) {
      void supabase.realtime.setAuth().then(() => {
        if (cancelled) return;
        channel.subscribe(status => {
          if (status === 'SUBSCRIBED') coordinator.onSubscribed();
          else coordinator.onRealtimeUnavailable();
        });
      }).catch(() => { /* The cursor fallback still works if Realtime is unavailable. */ });
    }

    return () => {
      cancelled = true;
      coordinator.dispose();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [activeWorkspaceId, catchUpWorkspaceBoard, localMode, workspaceLoading, workspaceSwitching, identityStatus]);

  /**
    * The role you chose, which is an override rather than the answer.
    *
    * GitHub knows the answer — team membership in the workspace org — so this
    * is only consulted when someone has deliberately switched. Kept because a
    * capstone has to demonstrate four personas from one laptop, and the person
    * demonstrating them is in exactly one team.
    */
  /**
   * What you actually are: GitHub first, your override only if you set one.
   *
   * `pm` remains the fallback for the case where nothing knows — no GitHub
   * sign-in, or a workspace whose teams are named something the daemon does not
   * recognise. It is the role that can see the most, so an unknown user gets a
   * usable app rather than an empty one; the daemon still refuses anything they
   * are not entitled to, and GitHub refuses it again after that.
   */
  /**
   * What you actually are: GitHub first, your override only if you set one.
   *
   * The `pm` fallback is for the cases where nothing can know yet — identity
   * still resolving, no GitHub sign-in, no workspace organisation. It is not a
   * decision, and it no longer covers the case where GitHub *did* answer and
   * the answer was nobody: that is `access === 'no_team'`, and the shell shows
   * an explanation instead of a workspace. Falling through to `pm` there gave
   * an unrecognised member the most powerful role in the product.
   */
  const defaultTab: NavigationTab = isDesktop && roleTabs.includes('chat') ? 'chat' : roleTabs[0];
  const initialDefaultTabs: TabItem[] = [{ id: 'tab-default', view: defaultTab, sessionState: {} }];

  const [tabs, setTabs] = useState<TabItem[]>(() => {
    // Storage checks the fallback shape; null would reject every saved array.
    const savedCurrent = loadFromStorage<unknown[]>('workspace_tabs_v3', []);
    const savedLegacy = loadFromStorage<unknown[]>('workspace_tabs_v2', []);
    // Desktop identity is still loading; preserve chat tabs until the workspace role is known.
    return normalizeTabs(savedCurrent.length ? savedCurrent : savedLegacy, initialDefaultTabs[0],
      isDesktop ? [...new Set([...roleTabs, 'chat' as const])] : roleTabs);
  });

  const [activeTabId, setActiveTabId] = useState<string>(() => {
    const saved = loadFromStorage<string>('active_tab_id_v3', loadFromStorage<string>('active_tab_id_v2', 'tab-default'));
    return tabs.some(tab => tab.id === saved) ? saved : tabs[0].id;
  });

  const desktopTabStartup = useRef(false);

  // Calculate current active tab view.
  // A view the current role may not open resolves to that role's landing
  // surface. Hiding it from the sidebar is not enough on its own — persisted
  // tabs, deep links, and the command palette can all point somewhere else.
  const currentTab = tabs.find(t => t.id === activeTabId) || tabs[0] || initialDefaultTabs[0];
  const requestedTab: NavigationTab = currentTab ? currentTab.view : defaultTab;
  const activeTab: NavigationTab = roleTabs.includes(requestedTab) ? requestedTab : defaultTab;

  const setTabView = useCallback<AppContextType['setTabView']>((tabId, view) => {
    setTabs(prev => {
      if (!prev.some(tab => tab.id === tabId)) return prev;
      return prev.map(tab => tab.id === tabId ? { ...tab, view } : tab);
    });
  }, []);

  // Sidebar and in-page navigation replace the destination in that tab only.
  const setActiveTab = (view: NavigationTab) => setTabView(activeTabId, view);

  const setTabSessionState = useCallback<AppContextType['setTabSessionState']>((tabId, key, value) => {
    setTabs(prev => {
      let changed = false;
      const nextTabs = prev.map(tab => {
        if (tab.id !== tabId) return tab;
        const sessionState = tab.sessionState ?? {};
        const current = sessionState[key];
        const next = typeof value === 'function'
          ? (value as (current: unknown) => unknown)(current)
          : value;
        if (Object.is(current, next)) return tab;
        changed = true;
        return { ...tab, sessionState: { ...sessionState, [key]: next } };
      });
      return changed ? nextTabs : prev;
    });
  }, []);

  // Only when user presses + (and selects a destination):
  // Creates a brand new tab and activates it!
  const openNewTab: AppContextType['openNewTab'] = (view = defaultTab, sessionState = {}) => {
    const newTabId = createTabId();
    const newTab: TabItem = { id: newTabId, view, sessionState };
    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newTabId);
    return newTabId;
  };

  const closeTab = (tabIdToClose: string) => {
    setTabs(prev => {
      const filtered = prev.filter(t => t.id !== tabIdToClose);
      if (filtered.length === 0) {
        const fallbackTab: TabItem = { id: createTabId(), view: defaultTab, sessionState: {} };
        setActiveTabId(fallbackTab.id);
        return [fallbackTab];
      }
      
      // If we closed the active tab, switch to the last remaining tab
      if (activeTabId === tabIdToClose) {
        const nextActive = filtered[filtered.length - 1];
        setActiveTabId(nextActive.id);
      }
      return filtered;
    });
  };

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [notificationPanelOpen, setNotificationPanelOpen] = useState(false);

  // Raw collections. These are never handed to a view directly — the scoped
  // derivations further down are what the provider exposes, so a view cannot
  // accidentally render another persona's data.
  // Seeded from the workspace's own cached board record. Board arrays are
  // saved only by the sync code, together with their cursor, never by an
  // effect that can run while the selected workspace is changing.
  const [issues, setIssues] = useState<Issue[]>(() => normalizeLegacyIssues(
    loadCachedBoard(loadFromStorage<string | null>('active_workspace_id', null)).state.issues
  ));
  const [projects, setProjects] = useState<Project[]>(() =>
    loadCachedBoard(loadFromStorage<string | null>('active_workspace_id', null)).state.projects
  );
  const [agents, setAgents] = useState<Agent[]>(() => normalizeLegacyAgents(
    loadCachedBoard(loadFromStorage<string | null>('active_workspace_id', null)).state.agents
  ));
  const [runtimes, setRuntimes] = useState<RuntimeEngine[]>(() => loadFromStorage<RuntimeEngine[]>('runtimes', []));
  const [skills, setSkills] = useState<Skill[]>(() => {
    const saved = loadFromStorage<unknown[]>('skills', []);
    return Array.isArray(saved) ? saved.map(normalizeSkill) : [];
  });
  const [deployments] = useState<Deployment[]>(() => normalizeLegacyDeployments(loadFromStorage('deployments_v2', [])));
  /**
   * Starts empty, not seeded.
   *
   * `initialInbox` shipped three notifications about work nobody in this
   * install had done — a money-transfer view, two home-screen redesigns — sitting
   * above the real run notifications and indistinguishable from them at a
   * glance. An inbox that invents its own contents cannot be trusted for the
   * ones that matter.
   */
  const [inbox, setInbox] = useState<InboxNotification[]>(() => normalizeInboxNotifications(loadFromStorage<InboxNotification[]>('inbox', [])));
  useEffect(() => {
    if (role !== 'admin' || !activeWorkspaceId) {
      setInbox(current => current.filter(notification => !notification.id.startsWith('ops-notice-')));
      return;
    }

    let cancelled = false;
    const refreshOperationsNotifications = async () => {
      try {
        const notifications = await apiService.getOperationsNotifications();
        if (cancelled) return;
        const mapped: InboxNotification[] = notifications.map(notification => ({
          ...notification,
          audience: 'internal'
        }));
        setInbox(current => [
          ...mapped,
          ...current.filter(notification => !notification.id.startsWith('ops-notice-'))
        ]);
      } catch {
        // Monitoring alerts are additive: a temporary cloud outage must not
        // blank the rest of the existing workspace notification list.
      }
    };

    const tick = () => {
      if (document.visibilityState === 'visible') void refreshOperationsNotifications();
    };
    void refreshOperationsNotifications();
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [activeWorkspaceId, role]);
  // Project managers: "<client> created their client account", from the cloud, every minute while visible.
  useEffect(() => {
    const withoutNotices = (current: InboxNotification[]) => current.filter(notification => !notification.id.startsWith(PM_NOTICE_PREFIX));
    if (role !== 'pm' || !activeWorkspaceId) {
      setInbox(withoutNotices);
      return;
    }

    let cancelled = false;
    const refreshPmNotices = async () => {
      try {
        const notices = (await pmNotificationsApi.list()).map(pmNoticeToInbox);
        if (cancelled) return;
        setInbox(current => [
          // Keep a read or archive made here while this request was in flight; the server never undoes one.
          ...notices.map(notice => {
            const local = current.find(item => item.id === notice.id);
            return { ...notice, read: notice.read || Boolean(local?.read), archived: notice.archived || Boolean(local?.archived) };
          }),
          ...withoutNotices(current),
        ]);
      } catch {
        // Additive like the operations alerts: an outage or a server without client tickets leaves the rest of the bell alone.
      }
    };

    const tick = () => {
      if (document.visibilityState === 'visible') void refreshPmNotices();
    };
    void refreshPmNotices();
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [activeWorkspaceId, role]);
  const [analytics, setAnalytics] = useState<AnalyticsData>(() => normalizeAnalytics(loadFromStorage('analytics_v2', emptyAnalytics)));
  const [settings, setSettings] = useState<WorkspaceSettings>(() =>
    normalizeSettings(loadFromStorage('settings', defaultSettings))
  );
  /** Do not persist a fallback empty list over a workspace cache before the daemon answers. */
  const chatCacheWriteEnabledRef = useRef(false);
  const chatLoadGenerationRef = useRef(0);
  const [chatThreads, setChatThreadsState] = useState<ChatThread[]>(() =>
    loadFromStorage<ChatThread[]>(initialWorkspaceCacheKey('chat_threads'), [])
  );
  const chatThreadsRef = useRef(chatThreads);
  chatThreadsRef.current = chatThreads;
  /** Local mutations are still persisted, even after a temporary read failure. */
  const setChatThreads = useCallback((next: React.SetStateAction<ChatThread[]>) => {
    chatCacheWriteEnabledRef.current = true;
    setChatThreadsState(next);
  }, []);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  /**
   * Threads whose messages have been fetched this session.
   *
   * A ref rather than state: it must not trigger a render, and it must not be
   * stale inside the effect that reads it. Without it, re-opening a thread
   * would re-fetch on every switch.
   */
  const loadedThreadsRef = useRef<Set<string>>(new Set());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    loadFromStorage<ChatMessage[]>(initialWorkspaceCacheKey('chat_messages'), [])
  );
  const [prototypeRuns, setPrototypeRuns] = useState<PrototypeRun[]>(() =>
    normalizeLegacyPrototypeRuns(loadFromStorage<PrototypeRun[]>(initialWorkspaceCacheKey('prototype_runs'), []))
  );
  const [squadRuns, setSquadRuns] = useState<SquadRun[]>(() => loadFromStorage('squad_runs', []));

  const [runSetupIssueId, setRunSetupIssueId] = useState<string | null>(null);
  const [runSetupAgentId, setRunSetupAgentId] = useState<string | null>(null);
  const [runPlanDrafts, setRunPlanDrafts] = useState<Record<string, RunPlanDraft>>(() =>
    loadFromStorage<Record<string, RunPlanDraft>>('run_plan_drafts_v1', {})
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const handledRunEventsRef = useRef<Set<string>>(new Set(
    prototypeRuns
      .filter(run => run.status === 'awaiting_approval' || run.status === 'failed')
      .map(run => `${run.id}:${run.status}`)
  ));
  const hydratePrototypeRuns = (runs: unknown[]) => {
    const normalized = normalizeLegacyPrototypeRuns(runs);
    for (const run of normalized) {
      if (run.status === 'awaiting_approval' || run.status === 'failed') {
        handledRunEventsRef.current.add(`${run.id}:${run.status}`);
      }
    }
    setPrototypeRuns(normalized);
  };
  /**
   * The web lists run summaries without stage logs or activity. A screen that
   * shows one run asks for the rest once, when it opens.
   */
  const loadingRunDetailsRef = useRef(new Set<string>());
  const loadRunDetail = useCallback((runId: string) => {
    if (!runId || loadingRunDetailsRef.current.has(runId)) return;
    loadingRunDetailsRef.current.add(runId);
    void apiService.getRun(runId)
      .then(full => {
        const [normalized] = normalizeLegacyPrototypeRuns([full]);
        if (!normalized) return;
        setPrototypeRuns(prev => prev.map(run => run.id === runId ? { ...normalized, logsOmitted: undefined } : run));
      })
      .catch(() => { /* keep the summary; the screen can be reopened */ })
      .finally(() => { loadingRunDetailsRef.current.delete(runId); });
  }, []);
  /**
   * Backend run IDs do not exist until POST /runs/start returns. Keeping this
   * small pending map lets a user cancel during that window without sending a
   * request for the optimistic ID and without allowing the response to revive
   * the cancelled row.
   */
  const pendingRunStartsRef = useRef(new Map<string, { issueId: string; agentId: string; cancelled: boolean }>());

  const [requirementDocs, setRequirementDocs] = useState<RequirementDoc[]>(() =>
    normalizeRequirementDocs(loadFromStorage<RequirementDoc[]>('requirement_docs', []))
  );
  const [isScanningRuntimes, setIsScanningRuntimes] = useState(false);
  const [isScanningSkills, setIsScanningSkills] = useState(false);
  const [chatTypingByThread, setChatTypingByThread] = useState<Record<string, boolean>>({});
  const activeChatPlaceholders = useRef(new Map<string, Set<string>>());
  const isAgentTyping = activeThreadId ? Boolean(chatTypingByThread[activeThreadId]) : false;
  const [activeChatAgentId, setActiveChatAgentId] = useState<string | null>(null);
  const [chatThreadsLoadState, setChatThreadsLoadState] = useState<ChatThreadsLoadState>(
    activeWorkspaceId ? 'loading' : 'idle'
  );
  const [chatThreadsError, setChatThreadsError] = useState<string | null>(null);
  const chatRetryIdentityRef = useRef<string | null>(null);

  /* ---------------------------------------------------------------------------
   * Daemon hydration
   *
   * The local daemon is authoritative for every entity it has a table for. On
   * mount we replace the localStorage cache with what it returns; if it is not
   * running we keep the cache and mark the workspace offline.
   *
   * This is what stops the two seed sets — this app's defaults and the backend's
   * `seedDefaultsIfEmpty()` — from drifting: there is now one source of truth
   * whenever the daemon is reachable.
   * ------------------------------------------------------------------------ */
  const [serverStatus, setServerStatus] = useState<ServerStatus>('connecting');

  const describeChatLoadError = (error: unknown): string => {
    const message = error instanceof Error ? error.message : String(error);
    const compact = message.replace(/\s+/g, ' ').trim();
    return compact.length > 240 ? `${compact.slice(0, 240)}…` : compact || 'The conversation service did not return a reason.';
  };

  const applyChatThreadsSnapshot = useCallback((threads: ChatThread[]) => {
    chatCacheWriteEnabledRef.current = true;
    setChatThreadsState(previous => mergeThreadsWithCachedMessages(threads, previous));
    setChatThreadsLoadState('ready');
    setChatThreadsError(null);
  }, []);

  const retryChatThreads = useCallback(async () => {
    const workspaceId = activeWorkspaceRef.current;
    if (!workspaceId || localMode || !ROLE_CAPABILITIES[role].includes('manage_chat')) return;

    const generation = ++chatLoadGenerationRef.current;
    setChatThreadsLoadState('loading');
    setChatThreadsError(null);
    try {
      const threads = await apiService.getChatThreads();
      if (generation !== chatLoadGenerationRef.current || activeWorkspaceRef.current !== workspaceId) return;
      applyChatThreadsSnapshot(threads);
    } catch (error) {
      if (generation !== chatLoadGenerationRef.current || activeWorkspaceRef.current !== workspaceId) return;
      setChatThreadsError(describeChatLoadError(error));
      setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
    }
  }, [applyChatThreadsSnapshot, localMode, role]);

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      let selectedWorkspaceId = activeWorkspaceId;
      try {
        const available = await apiService.getWorkspaces();
        if (!cancelled && Array.isArray(available)) {
          setWorkspaces(available);
          const selected = available.find(workspace => workspace.id === selectedWorkspaceId) ?? available[0];
          selectedWorkspaceId = selected?.id ?? null;
          setActiveWorkspaceIdState(selectedWorkspaceId);
          setActiveWorkspaceId(selectedWorkspaceId);
          if (selectedWorkspaceId !== activeWorkspaceId) {
            // Show the selected workspace's own cache while it loads, never
            // the previously selected workspace's rows.
            const cached = loadCachedBoard(selectedWorkspaceId).state;
            setProjects(cached.projects);
            setAgents(normalizeLegacyAgents(cached.agents));
            setIssues(normalizeLegacyIssues(cached.issues));
          }
        }
      } catch {
        // Keep the local cache usable when the daemon is offline or still on an
        // older build that does not expose workspaces yet.
      }

      setActiveWorkspaceId(selectedWorkspaceId);
      if (!selectedWorkspaceId) {
        if (!cancelled) {
          setServerStatus('offline');
          setChatThreadsLoadState('idle');
          setChatThreadsError(null);
          setWorkspaceLoading(false);
        }
        return;
      }

      chatCacheWriteEnabledRef.current = false;
      const hydrationGeneration = ++chatLoadGenerationRef.current;
      setChatThreadsLoadState('loading');
      setChatThreadsError(null);

      let result;
      try {
        result = await fetchServerSnapshot(selectedWorkspaceId, { includeChat: ROLE_CAPABILITIES[role].includes('manage_chat') });
      } catch (error) {
        console.warn('[sync] workspace hydration failed:', error instanceof Error ? error.message : error);
        if (!cancelled) {
          setServerStatus('offline');
          setChatThreadsError(describeChatLoadError(error));
          setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
          setWorkspaceLoading(false);
        }
        return;
      }
      if (cancelled) return;

      const snapshot = result.snapshot;

      // Only overwrite what actually came back; a partially-implemented backend
      // must not blank the entities it does not serve yet.
      setProjects(result.board.state.projects);
      setAgents(result.board.state.agents);
      setIssues(result.board.state.issues);
      if (snapshot.skills) setSkills(snapshot.skills as Skill[]);
      if (snapshot.runtimes) setRuntimes(snapshot.runtimes as RuntimeEngine[]);
      /**
       * Keep whatever messages are already loaded.
       *
       * `GET /chat/threads` returns thread rows and nothing else — the daemon
       * keeps messages in their own table, while the client nests them inside
       * the thread. So a plain replace handed every thread `messages:
       * undefined`, wiping the conversation out of state, and the persistence
       * effect below then wrote that empty version back over localStorage.
       *
       * The transcript was never lost — 217 rows sat in SQLite the whole time —
       * but the UI destroyed its own copy on every page load and had no way to
       * ask for it back. Merging keeps what is in hand; `loadThreadMessages`
       * fetches the rest when a thread is opened.
       */
      if (!ROLE_CAPABILITIES[role].includes('manage_chat')) {
        setChatThreadsLoadState('idle');
        setChatThreadsError(null);
      } else if (hydrationGeneration === chatLoadGenerationRef.current && snapshot.chatThreads) {
        applyChatThreadsSnapshot(snapshot.chatThreads as ChatThread[]);
      } else if (hydrationGeneration === chatLoadGenerationRef.current && result.failures.chatThreads) {
        setChatThreadsError(result.failures.chatThreads);
        setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
      }
      if (snapshot.runs) hydratePrototypeRuns(snapshot.runs);
      if (snapshot.squadRuns) setSquadRuns(snapshot.squadRuns as SquadRun[]);
      if (snapshot.analytics && typeof snapshot.analytics === 'object') {
        setAnalytics(normalizeAnalytics(snapshot.analytics));
      }

      setServerStatus('online');
      setWorkspaceLoading(false);

    };

    void hydrate();
    return () => { cancelled = true; };
  }, []);

  /** Keep the local user directory tied to the selected workspace. */
  useEffect(() => {
    setActiveWorkspaceId(activeWorkspaceId);
    if (!activeWorkspaceId) {
      setWorkspaceMembers([]);
      return;
    }

    let cancelled = false;
    void apiService.getWorkspaceMembers(activeWorkspaceId)
      .then(rows => {
        if (!cancelled) setWorkspaceMembers(rows as WorkspaceMemberRecord[]);
      })
      .catch(() => {
        // The authenticated identity remains usable when the directory is
        // unavailable; never invent a roster as a fallback.
        if (!cancelled) setWorkspaceMembers([]);
      });

    return () => { cancelled = true; };
  }, [activeWorkspaceId]);

  /**
   * Resolve access independently of collection hydration.
   *
   * A denied collection is normal for a restricted role, and a no-team
   * identity can make every protected collection return 403. `/me` is the
   * authoritative answer in both cases, so it cannot be nested inside an
   * all-or-nothing board load.
   */
  useEffect(() => {
    let cancelled = false;

    apiService.getIdentity()
      .then(next => {
        if (cancelled) return;
        setIdentity(next);
        setIdentityStatus('ready');
        if (next.github === 'ok') setLocalMode(false);
      })
      .catch(() => {
        // The desktop keeps its cached/local shell when an older or offline
        // daemon does not expose /me; protected writes still fail closed.
        // The web build does not -- App.tsx refuses to render on this status.
        if (!cancelled) setIdentityStatus('unreachable');
      });

    return () => { cancelled = true; };
  }, []);

  /** A session can finish resuming after the first collection hydration. Retry chats once for that identity. */
  useEffect(() => {
    if (
      localMode ||
      identityStatus !== 'ready' ||
      !identity?.login ||
      !activeWorkspaceId ||
      !ROLE_CAPABILITIES[role].includes('manage_chat') ||
      !['error', 'stale', 'idle'].includes(chatThreadsLoadState)
    ) return;

    const retryKey = `${activeWorkspaceId}:${identity.login}:${role}`;
    if (chatRetryIdentityRef.current === retryKey) return;
    chatRetryIdentityRef.current = retryKey;
    void retryChatThreads();
  }, [activeWorkspaceId, chatThreadsLoadState, identity?.login, identityStatus, localMode, retryChatThreads, role]);

  /**
   * Keep detected runtimes fresh.
   *
   * Hydration runs once on mount, so anything the daemon discovers afterwards —
   * a CLI installed, a login completed, a slow model list finally arriving —
   * never reached an open tab. That looked like a bug in the agent editor: the
   * provider appeared but its model dropdown stayed empty, because the browser
   * still held a copy captured before the models loaded.
   *
   * A cheap poll fixes it and matches what the Settings screen already promises.
   * Reads only; the expensive `POST /runtimes/scan` stays a manual action.
   */
  useEffect(() => {
    const REFRESH_MS = 30_000;
    // Agent CLIs exist only on a desktop; the hosted API always answers [].
    if (!isDesktop) return;
    let cancelled = false;

    const refresh = async () => {
      try {
        const latest = await apiService.getRuntimes();
        if (!cancelled && Array.isArray(latest) && latest.length) {
          setRuntimes(latest as RuntimeEngine[]);
        }
      } catch {
        // Daemon down; the offline badge already says so.
      }
    };

    const id = window.setInterval(refresh, REFRESH_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, []);

  /**
   * Refresh analytics when someone opens Delivery Health or the overview, and
   * when they return to the window. The screen does not need a periodic read.
   */
  const analyticsOnScreen = activeTab === 'analytics' || activeTab === 'portal';
  useEffect(() => {
    if (!analyticsOnScreen) return;
    let cancelled = false;

    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const latest = await apiService.getAnalytics();
        if (!cancelled && latest && typeof latest === 'object') {
          setAnalytics(normalizeAnalytics(latest));
        }
      } catch {
        // Daemon down; retain the last known snapshot until it reconnects.
      }
    };

    void refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [analyticsOnScreen, activeWorkspaceId]);

  /**
   * A board cached for another account is not shown to this one. The next
   * sync replaces it with this account's snapshot.
   */
  useEffect(() => {
    const login = identity?.login;
    if (!login || !activeWorkspaceId) return;
    const cachedFor = loadCachedBoard(activeWorkspaceId).userId;
    if (cachedFor && cachedFor !== login) {
      setProjects([]);
      setAgents([]);
      setIssues([]);
    }
  }, [identity?.login, activeWorkspaceId]);

  /**
   * Load a thread's transcript from the daemon when it is opened.
   *
   * The daemon has always served this (`GET /chat/threads/:id/messages`) and
   * `apiService.getChatMessages` has always existed — nothing called either.
   * `useChatViewModel` even implements the loader, but no component mounts it,
   * so the route had no caller at all and a conversation only existed in
   * whatever the browser happened to still hold.
   *
   * Fetched once per thread per session. Live sends append to state directly,
   * so re-fetching on every switch would cost a request to learn what is
   * already on screen.
  *
  * Keep in-flight requests separately from successfully loaded threads. React
  * StrictMode replays effects in development; marking a thread loaded before
  * the request finishes lets the replay skip it, while the first effect's
  * cleanup cancels the only response handler. The conversation then stays
  * falsely empty for the rest of that session.
   */
  const [failedTranscripts, setFailedTranscripts] = useState<Record<string, boolean>>({});
  const loadingThreadsRef = useRef<Map<string, Promise<ChatMessage[]>>>(new Map());

  const loadTranscript = useCallback((threadId: string) => {
    if (loadedThreadsRef.current.has(threadId)) return;

    // A StrictMode effect replay (or a rapid tab switch) shares the same
    // request. Do not cancel its callback on effect cleanup: loading a thread
    // into the provider cache remains useful after the user changes tabs.
    if (loadingThreadsRef.current.has(threadId)) return;

    const workspaceId = activeWorkspaceRef.current;
    const request = apiService.getChatMessages(threadId);
    loadingThreadsRef.current.set(threadId, request);
    setFailedTranscripts(previous => previous[threadId] ? { ...previous, [threadId]: false } : previous);

    void request
      .then(messages => {
        if (activeWorkspaceRef.current !== workspaceId || loadingThreadsRef.current.get(threadId) !== request) return;
        if (!Array.isArray(messages)) throw new Error('Chat messages response was invalid');
        loadedThreadsRef.current.add(threadId);
        setChatThreads(prev =>
          prev.map(t => (t.id === threadId ? { ...t, messages: mergeLoadedTranscript(messages, t.messages, activeChatPlaceholders.current.get(threadId) ?? new Set()) } : t))
        );
      })
      .catch(() => {
        // Allow a retry on the next open rather than leaving the thread
        // permanently marked as loaded against a daemon that was briefly down.
        if (activeWorkspaceRef.current === workspaceId && loadingThreadsRef.current.get(threadId) === request) {
          setFailedTranscripts(previous => ({ ...previous, [threadId]: true }));
        }
      })
      .finally(() => {
        if (loadingThreadsRef.current.get(threadId) === request) {
          loadingThreadsRef.current.delete(threadId);
        }
      });
  }, []);

  useEffect(() => { if (activeThreadId) loadTranscript(activeThreadId); }, [activeThreadId, loadTranscript]);

  // Sync to local storage
  useEffect(() => { saveToStorage('active_workspace_id', activeWorkspaceId); }, [activeWorkspaceId]);
  useEffect(() => {
    if (identityStatus !== 'ready' || workspaceLoading || !isDesktop || desktopTabStartup.current) return;
    desktopTabStartup.current = true;
    if (!identity?.login || !activeWorkspaceId) return;
    const scope = JSON.stringify([identity.login, activeWorkspaceId]);
    const previousScope = loadFromStorage('workspace_tabs_scope', '');
    const restored = previousScope && previousScope !== scope ? [] : tabs;
    if (!roleTabs.includes('chat')) {
      if (!restored.length) {
        const id = createTabId();
        setTabs([{ id, view: roleTabs[0], sessionState: {} }]);
        setActiveTabId(id);
      }
      return;
    }
    const blank = restored.find(isBlankChatTab);
    if (blank) setActiveTabId(blank.id);
    else {
      const id = createTabId();
      const startup: TabItem = { id, view: 'chat', sessionState: {} };
      setTabs([startup, ...restored]);
      setActiveTabId(id);
    }
  }, [identityStatus, identity?.login, activeWorkspaceId, roleTabs, workspaceLoading, tabs]);
  useEffect(() => {
    if (isDesktop && (identityStatus !== 'ready' || workspaceLoading || workspaceSwitching)) return;
    saveToStorage('workspace_tabs_v3', tabs);
    if (isDesktop && identity?.login && activeWorkspaceId) {
      saveToStorage('workspace_tabs_scope', JSON.stringify([identity.login, activeWorkspaceId]));
    }
  }, [tabs, identityStatus, identity?.login, workspaceLoading, workspaceSwitching, activeWorkspaceId]);
  useEffect(() => { saveToStorage('active_tab_id_v3', activeTabId); }, [activeTabId]);
  // Issues, projects and agents are cached by the board sync code with their
  // cursor. Saving them here wrote one workspace's rows under another's key
  // whenever the selection changed before the new rows arrived.
  useEffect(() => { saveToStorage('runtimes', runtimes); }, [runtimes]);
  useEffect(() => { saveToStorage('skills', skills); }, [skills]);
  useEffect(() => { saveToStorage(workspaceStorageKey('deployments_v2'), deployments); }, [deployments, activeWorkspaceId]);
  useEffect(() => { saveToStorage(workspaceStorageKey('inbox'), inbox); }, [inbox, activeWorkspaceId]);
  useEffect(() => {
    if (role !== 'admin' || !activeWorkspaceId || localMode) return;
    let cancelled = false;
    const refresh = () => {
      void apiService.getOperationsNotifications().then((alerts: OperationsNotification[]) => {
        if (cancelled || !Array.isArray(alerts)) return;
        setInbox(previous => {
          const oldById = new Map(previous.map(item => [item.id, item]));
          const receivedIds = new Set(alerts.map(item => item.id));
          const mapped: InboxNotification[] = alerts.map(item => ({
            ...item,
            audience: 'internal',
            archived: item.archived ?? oldById.get(item.id)?.archived
          }));
          return [...mapped, ...previous.filter(item => item.type !== 'ops_incident' || !receivedIds.has(item.id))];
        });
      }).catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [role, activeWorkspaceId, localMode]);
  useEffect(() => { saveToStorage(workspaceStorageKey('analytics_v2'), analytics); }, [analytics, activeWorkspaceId]);
  useEffect(() => { saveToStorage(workspaceStorageKey('settings'), settings); }, [settings, activeWorkspaceId]);
  useEffect(() => {
    if (!activeWorkspaceId || !chatCacheWriteEnabledRef.current) return;
    saveToStorage(workspaceStorageKey('chat_threads'), chatThreads);
  }, [chatThreads, activeWorkspaceId]);
  useEffect(() => { saveToStorage(workspaceStorageKey('chat_messages'), chatMessages); }, [chatMessages, activeWorkspaceId]);
  useEffect(() => { saveToStorage(workspaceStorageKey('prototype_runs'), prototypeRuns); }, [prototypeRuns, activeWorkspaceId]);
  useEffect(() => { saveToStorage(workspaceStorageKey('squad_runs'), squadRuns); }, [squadRuns, activeWorkspaceId]);
  useEffect(() => { saveToStorage('run_plan_drafts_v1', runPlanDrafts); }, [runPlanDrafts]);
  useEffect(() => {
    if (!isDesktop) saveToStorage('local_mode', localMode);
  }, [localMode]);

  /** Keep workspace membership fresh; board rows arrive through cursor catch-up. */
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void apiService.getWorkspaces()
        .then(available => {
          if (!Array.isArray(available)) return;
          setWorkspaces(prev =>
            prev.length === available.length &&
            prev.every((workspace, i) => workspace.id === available[i].id && workspace.name === available[i].name && workspace.role === available[i].role)
              ? prev
              : available
          );
        })
        .catch(() => {});
    };
    const id = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  useEffect(() => { saveToStorage(workspaceStorageKey('requirement_docs'), requirementDocs); }, [requirementDocs, activeWorkspaceId]);

  const dismissToast = (id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  };

  const showToast = (title: string, description?: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts(prev => {
      if (prev.some(toast => toast.title === title && toast.description === description)) return prev;
      return [...prev.slice(-3), { id, title, description, tone }];
    });
    window.setTimeout(() => dismissToast(id), 4200);
  };

  /**
   * A card the server saved here but could not fully share -- the team board
   * has not confirmed it, or GitHub refused it -- says so instead of looking
   * finished. Otherwise the next refresh shows the old card with no reason.
   */
  const announceSyncWarning = async <T extends object>(pending: Promise<T>): Promise<T> => {
    const saved = await pending as T & { syncWarning?: unknown };
    if (typeof saved?.syncWarning !== 'string' || !saved.syncWarning) return saved;
    showToast('Saved, with a warning', saved.syncWarning, 'info');
    const { syncWarning: _shown, ...card } = saved;
    return card as T;
  };

  const workspaceStorageKey = (key: string) =>
    activeWorkspaceId ? `${key}:${activeWorkspaceId}` : key;

  const refreshWorkspaces = async () => {
    try {
      const available = await apiService.getWorkspaces();
      setWorkspaces(available);
      const selected = available.find(workspace => workspace.id === activeWorkspaceId) ?? available[0];
      if (selected && selected.id !== activeWorkspaceId) {
        // A full switch, so the board shown is the selected workspace's.
        await switchWorkspace(selected.id, selected);
      }
    } catch (error) {
      showToast('Workspaces unavailable', error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const switchWorkspace = async (workspaceId: string, knownTarget?: WorkspaceSummary) => {
    const target = knownTarget ?? workspaces.find(workspace => workspace.id === workspaceId);
    if (!target || workspaceId === activeWorkspaceId) return;

    setWorkspaceSwitching(true);
    activeWorkspaceRef.current = workspaceId;
    setActiveWorkspaceIdState(workspaceId);
    setActiveWorkspaceId(workspaceId);
    chatCacheWriteEnabledRef.current = false;
    const hydrationGeneration = ++chatLoadGenerationRef.current;
    setChatThreadsLoadState('loading');
    setChatThreadsError(null);
    const superseded = () => activeWorkspaceRef.current !== workspaceId;
    setActiveThreadId(null);
    setChatTypingByThread({});
    const nextTabId = createTabId();
    const nextView = isDesktop && ROLE_TABS[target.role].includes('chat') ? 'chat' : ROLE_TABS[target.role][0];
    setTabs([{ id: nextTabId, view: nextView, sessionState: {} }]);
    setActiveTabId(nextTabId);
    // The next workspace may have thread IDs loaded earlier in this session.
    // Clear this cache so opening one always rehydrates its transcript from
    // that workspace's authoritative store.
    loadedThreadsRef.current.clear();
    loadingThreadsRef.current.clear();
    setFailedTranscripts({});
    setRunSetupIssueId(null);
    setRunSetupAgentId(null);
    const cachedBoard = loadCachedBoard(workspaceId).state;
    setProjects(cachedBoard.projects);
    setIssues(normalizeLegacyIssues(cachedBoard.issues));
    setAgents(normalizeLegacyAgents(cachedBoard.agents));
    setChatThreadsState(loadFromStorage<ChatThread[]>(`chat_threads:${workspaceId}`, []));
    setChatMessages(loadFromStorage<ChatMessage[]>(`chat_messages:${workspaceId}`, []));
    hydratePrototypeRuns(loadFromStorage<PrototypeRun[]>(`prototype_runs:${workspaceId}`, []));
    setSquadRuns(loadFromStorage<SquadRun[]>(`squad_runs:${workspaceId}`, []));
    setInbox(normalizeInboxNotifications(loadFromStorage<InboxNotification[]>(`inbox:${workspaceId}`, [])));
    setRequirementDocs(normalizeRequirementDocs(loadFromStorage<RequirementDoc[]>(`requirement_docs:${workspaceId}`, [])));
    setAnalytics(normalizeAnalytics(loadFromStorage<AnalyticsData>(`analytics_v2:${workspaceId}`, emptyAnalytics)));

    try {
      const result = await fetchServerSnapshot(workspaceId, { includeChat: ROLE_CAPABILITIES[target.role].includes('manage_chat') });
      // Another switch started while this one loaded; its result wins.
      if (superseded()) return;
      setProjects(result.board.state.projects);
      setAgents(result.board.state.agents);
      setIssues(result.board.state.issues);
      const snapshot = result.snapshot;
      if (snapshot.skills) setSkills(snapshot.skills as Skill[]);
      if (snapshot.runtimes) setRuntimes(snapshot.runtimes as RuntimeEngine[]);
      if (!ROLE_CAPABILITIES[target.role].includes('manage_chat')) {
        setChatThreadsLoadState('idle');
        setChatThreadsError(null);
      } else if (hydrationGeneration === chatLoadGenerationRef.current && snapshot.chatThreads) {
        applyChatThreadsSnapshot(snapshot.chatThreads as ChatThread[]);
      } else if (hydrationGeneration === chatLoadGenerationRef.current && result.failures.chatThreads) {
        setChatThreadsError(result.failures.chatThreads);
        setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
      }
      if (snapshot.runs) hydratePrototypeRuns(snapshot.runs);
      if (snapshot.squadRuns) setSquadRuns(snapshot.squadRuns as SquadRun[]);
      if (snapshot.analytics && typeof snapshot.analytics === 'object') {
        setAnalytics(normalizeAnalytics(snapshot.analytics));
      }
      setServerStatus('online');
      showToast('Workspace switched', `Now viewing ${target.name}.`, 'success');
    } catch (error) {
      if (!superseded()) {
        setChatThreadsError(describeChatLoadError(error));
        setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
        showToast('Workspace switch failed', error instanceof Error ? error.message : String(error), 'error');
      }
    } finally {
      if (!superseded()) setWorkspaceSwitching(false);
    }
  };

  /**
   * The daemon refused the selected workspace: this account is not (or is no
   * longer) a member of it. Every request carries that id, so until it
   * changes every call fails the same way.
   *
   * `refusedWorkspaceId` is the id that was sent. `refreshWorkspaces()` and
   * `switchWorkspace()` above are the tools for moving somewhere valid.
   */
  const recoverFromRefusedWorkspace = async (refusedWorkspaceId: string) => {
    // Already moved on (a switch raced the refusal): nothing to recover.
    if (refusedWorkspaceId !== activeWorkspaceId) return;

    let available: WorkspaceSummary[];
    try {
      available = await apiService.getWorkspaces();
    } catch {
      return; // Daemon unreachable; the offline state already says so.
    }
    setWorkspaces(available);

    const target = available.find(workspace => workspace.id !== refusedWorkspaceId);
    if (target) {
      // A full switch, so no board data from the refused workspace stays on screen.
      await switchWorkspace(target.id, target);
      return;
    }
    setActiveWorkspaceIdState(null);
    setActiveWorkspaceId(null);
    setProjects([]);
    setAgents([]);
    setIssues([]);
    showToast('No workspace access', 'This account is not a member of any workspace. Ask a project manager to add you.', 'error');
  };

  /**
   * Many requests are usually in flight when a workspace is refused, and each
   * one reports it. Recover once per refused id, and always with the latest
   * render's helpers rather than the ones captured when this was registered.
   */
  const recoverRef = useRef(recoverFromRefusedWorkspace);
  recoverRef.current = recoverFromRefusedWorkspace;
  const recoveringFromRef = useRef<string | null>(null);

  useEffect(() => {
    onWorkspaceRefused(refusedWorkspaceId => {
      if (recoveringFromRef.current === refusedWorkspaceId) return;
      recoveringFromRef.current = refusedWorkspaceId;
      void recoverRef.current(refusedWorkspaceId).finally(() => {
        recoveringFromRef.current = null;
      });
    });
    return () => onWorkspaceRefused(null);
  }, []);

  const createWorkspace = async (
    name: string,
    members: Array<{ userId: string; role: UserRole }> = []
  ): Promise<WorkspaceSummary | null> => {
    try {
      const created = await apiService.createWorkspace({ name, members });
      setWorkspaces(prev => [...prev, created]);
      await switchWorkspace(created.id, created);
      return created;
    } catch (error) {
      showToast('Workspace not created', error instanceof Error ? error.message : String(error), 'error');
      return null;
    }
  };

  // Global Keyboard shortcuts (Cmd+K for command palette)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        // The sidebar's search field handles the shortcut when it is mounted.
        if (window.dispatchEvent(new CustomEvent('alpha:focus-sidebar-search', { cancelable: true }))) setCommandPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Sync real state with alpha-be-main backend and listen to live WebSocket execution
  useEffect(() => {
    runnerSocket.connect();

    const unsubStage = runnerSocket.on('stage_update', ({ runId, status, stageIndex }) => {
      setPrototypeRuns(prev => prev.map(run => {
        if (run.id !== runId) return run;
        const updatedStages = run.stages.map((s, idx) => {
          if (idx < stageIndex && s.status === 'running') return { ...s, status: 'success' as const, completedAt: new Date().toISOString() };
          if (idx === stageIndex) return { ...s, status, startedAt: s.startedAt || new Date().toISOString(), completedAt: status === 'success' || status === 'failed' || status === 'skipped' ? new Date().toISOString() : undefined };
          return s;
        });
        return {
          ...run,
          currentStageIndex: stageIndex,
          stages: updatedStages,
          updatedAt: new Date().toISOString()
        };
      }));
    });

    const unsubLog = runnerSocket.on('log_chunk', ({ runId, stageId, message }) => {
      setPrototypeRuns(prev => prev.map(run => {
        if (run.id !== runId) return run;
        const updatedStages = run.stages.map(s => {
          if (s.id === stageId) return { ...s, logs: [...s.logs, message] };
          return s;
        });
        return { ...run, stages: updatedStages, updatedAt: new Date().toISOString() };
      }));
    });

    const unsubActivity = runnerSocket.on('run_activity', ({ runId, activity }: { runId: string; activity: RunActivity }) => {
      if (!runId || !activity) return;
      setPrototypeRuns(prev => prev.map(run => {
        if (run.id !== runId) return run;
        const activities = [...(run.activities ?? [])];
        const existingIndex = activities.findIndex(item => item.id === activity.id);
        if (existingIndex >= 0) activities[existingIndex] = activity;
        else activities.push(activity);
        activities.sort((a, b) => a.sequence - b.sequence);
        return { ...run, activities, updatedAt: new Date().toISOString() };
      }));
    });

    /**
     * A queued run reaching the front of its workspace queue.
     *
     * Runs sharing a project share its checkout, so the daemon serialises them.
     * Nothing else rewrites `status` between accepting a run and finishing it,
     * so without this a queued run would read as queued for its whole life.
     */
    const unsubStarted = runnerSocket.on('run_started', (startedRun) => {
      setPrototypeRuns(prev => prev.map(r => r.id === startedRun.id ? startedRun : r));
    });

    /**
     * A member finishing is not the squad finishing.
     *
     * Every member of a squad emits `run_completed`, so a four-member squad
     * fired this handler four times: four "Run completed" toasts, and the card
     * moved to Review while three agents were still working the branch. A run
     * carrying a `squadRunId` records its result and stops there —
     * `squad_run_completed` below is the event that means the work is done.
     */
    const unsubComplete = runnerSocket.on('run_completed', (finalRun) => {
      setPrototypeRuns(prev => prev.map(r => r.id === finalRun.id ? finalRun : r));

      if (finalRun.orchestrationRunId) return;
      if (finalRun.squadRunId) {
        // Only the last member opens a pull request. Record the link the moment
        // it exists, but leave the card where it is until the squad is done.
        if (finalRun.prUrl) {
          setIssues(prev => prev.map(i =>
            i.id === finalRun.issueId ? { ...i, prUrl: finalRun.prUrl } : i
          ));
        }
        return;
      }

      setIssues(prev => prev.map(i => i.id === finalRun.issueId ? {
        ...i,
        status: 'review',
        prUrl: finalRun.prUrl,
        updatedAt: new Date().toISOString()
      } : i));
      showToast('Run completed', `Agent finished work on task. ${finalRun.insertions || 0} insertions, ${finalRun.deletions || 0} deletions.`, 'success');
    });

    const unsubFailed = runnerSocket.on('run_failed', (failedRun) => {
      setPrototypeRuns(prev => prev.map(r => r.id === failedRun.id ? failedRun : r));
      // A failed member stops its squad, and `squad_run_failed` says so with the
      // reason and the position it stopped at. Reporting both is reporting twice.
      if (failedRun.squadRunId || failedRun.orchestrationRunId) return;
      setIssues(prev => prev.map(i => i.id === failedRun.issueId ? { ...i, status: 'in_progress', updatedAt: new Date().toISOString() } : i));
      showToast('Run failed', failedRun.testSummary || 'Agent encountered an error.', 'error');
    });

    const unsubCancelled = runnerSocket.on('run_cancelled', (cancelledRun) => {
      setPrototypeRuns(prev => prev.map(r => r.id === cancelledRun.id ? cancelledRun : r));
      if (cancelledRun.orchestrationRunId || cancelledRun.squadRunId) return;
      setIssues(prev => prev.map(issue => issue.id === cancelledRun.issueId
        ? { ...issue, status: 'in_progress', updatedAt: new Date().toISOString() }
        : issue
      ));
      setAgents(prev => prev.map(agent => agent.id === cancelledRun.agentId
        ? { ...agent, status: 'idle', workStatus: 'idle', currentTask: undefined }
        : agent
      ));
    });

    /**
     * Who is working now.
     *
     * The daemon raises this at each handoff. What the context keeps is only
     * the pointer every view needs — which member is live — while SquadRunFlow
     * re-reads the run itself. Rebuilding a squad run from event payloads is
     * how the two versions of it drift apart.
     */
    const unsubSquadMember = runnerSocket.on('squad_member_started', ({ squadRunId, memberIndex, memberCount, agentName }) => {
      setSquadRuns(prev => prev.map(sr => sr.id === squadRunId
        ? { ...sr, currentMemberIndex: memberIndex, status: 'running' as const, updatedAt: new Date().toISOString() }
        : sr));
      // Handoffs only, for builds started before squads were removed. The board keeps
      // agent handoffs out of view while the Chat tab is off.
      if (memberIndex > 0 && CHAT_TAB_ENABLED) {
        showToast('Build handoff', `${agentName} picked up step ${memberIndex + 1} of ${memberCount}.`, 'info');
      }
    });

    const unsubSquadDone = runnerSocket.on('squad_run_completed', (squadRun) => {
      setSquadRuns(prev => prev.map(sr => sr.id === squadRun.id ? squadRun : sr));
      setIssues(prev => prev.map(i => i.id === squadRun.issueId
        ? { ...i, status: 'review', updatedAt: new Date().toISOString() }
        : i));
      showToast(
        'Build finished',
        `${squadRun.memberAgentIds.length} agent(s) worked on ${squadRun.branchName}.`,
        'success'
      );
    });

    const unsubSquadFailed = runnerSocket.on('squad_run_failed', (squadRun) => {
      setSquadRuns(prev => prev.map(sr => sr.id === squadRun.id ? squadRun : sr));
      setIssues(prev => prev.map(i => i.id === squadRun.issueId
        ? { ...i, status: 'in_progress', updatedAt: new Date().toISOString() }
        : i));
      // The daemon's reason names the member and the position. It is better
      // than anything this side could reconstruct.
      showToast('Build stopped', squadRun.stoppedReason ?? 'An agent did not finish.', 'error');
    });

    const unsubSquadCancelled = runnerSocket.on('squad_run_cancelled', (squadRun) => {
      setSquadRuns(prev => prev.map(sr => sr.id === squadRun.id ? squadRun : sr));
      setIssues(prev => prev.map(issue => issue.id === squadRun.issueId
        ? { ...issue, status: 'in_progress', updatedAt: new Date().toISOString() }
        : issue));
    });

    return () => {
      unsubStage();
      unsubLog();
      unsubActivity();
      unsubStarted();
      unsubComplete();
      unsubFailed();
      unsubCancelled();
      unsubSquadMember();
      unsubSquadDone();
      unsubSquadFailed();
      unsubSquadCancelled();
    };
  }, []);

  // Unread count is derived from the scoped inbox further down, not from the
  // raw list — a client must not be given a badge for internal traffic.

  // Issue CRUD
  const createIssue = (input: Omit<Issue, 'id' | 'identifier' | 'createdAt' | 'updatedAt' | 'comments' | 'subtasks'> & { subtasks?: string[] }, options: CreateIssueOptions = {}): Issue | null => {
    if (!requireCapability('manage_issues')) return null;
    const project = projects.find(p => p.id === input.projectId) || projects[0];

    /**
     * A placeholder, not a guess.
     *
     * This used to compute `${key}-${issues.length + 101}` — a count of every
     * issue in every project — and the daemon honoured whatever it was sent, so
     * that number became the real one. The first issue of a new project came
     * out as TES-107 because six issues happened to exist elsewhere.
     *
     * The daemon numbers per project and owns it now. This label exists only
     * for the moment between the click and the response, and says so rather
     * than inventing a number that is about to change under the reader.
     */
    const placeholder = `${project ? project.key : 'NEW'}-…`;

    const newIssue: Issue = {
      ...input,
      id: `iss-${Date.now()}`,
      identifier: placeholder,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      subtasks: (input.subtasks || []).map((st, i) => ({
        id: `sub-${Date.now()}-${i}`,
        title: st,
        completed: false
      })),
      // The opening comment is written by the daemon, where the real identifier
      // and the real author are both known.
      comments: []
    };

    setIssues(prev => [newIssue, ...prev]);

    // Add inbox notification
    const newNotification: InboxNotification = {
      id: `notif-${Date.now()}`,
      type: 'issue_assigned',
      title: 'New task created',
      message: `${newIssue.title} was created in project ${project ? project.name : 'Alpha'}.`,
      read: false,
      audience: 'internal',
      timestamp: new Date().toISOString(),
      entityType: 'issue',
      entityId: newIssue.id,
      meta: {
        issueIdentifier: placeholder
      }
    };
    setInbox(prev => [newNotification, ...prev]);

    persist(
      () => announceSyncWarning(apiService.createIssue(newIssue)),
      saved => {
        if (saved.id !== newIssue.id) savedIssueIds.set(newIssue.id, saved.id);
        setIssues(prev => prev.map(i => (i.id === newIssue.id ? saved : i)));
        options.onSaved?.(saved);
      },
      msg => showToast('Task not saved', msg, 'error')
    );

    return newIssue;
  };

  const updateIssueStatus = (id: string, status: IssueStatus) => {
    if (!requireCapability('manage_issues')) return;
    const previousIssue = issues.find(iss => iss.id === id);
    setIssues(prev => prev.map(iss => iss.id === id ? { ...iss, status, updatedAt: new Date().toISOString() } : iss));
    persist(
      () => announceSyncWarning(status === 'done'
        ? apiService.completeIssue(id)
        : apiService.updateIssue(id, { status })),
      saved => setIssues(prev => prev.map(iss => iss.id === id ? { ...iss, ...saved } : iss)),
      msg => {
        if (previousIssue) {
          setIssues(prev => prev.map(iss => iss.id === id ? previousIssue : iss));
        }
        showToast('Status not saved', msg, 'error');
      }
    );
  };

  const applySavedIssue = (saved: Issue) => {
    setIssues(prev => prev.map(issue => issue.id === saved.id ? { ...issue, ...saved } : issue));
  };

  const updateIssue = (id: string, updates: Partial<Issue>) => {
    if (!requireCapability('manage_issues')) return;
    const before = issues.find(issue => issue.id === id);
    setIssues(prev => prev.map(iss => iss.id === id ? { ...iss, ...updates, updatedAt: new Date().toISOString() } : iss));
    persist(
      () => announceSyncWarning(apiService.updateIssue(id, updates)),
      saved => setIssues(prev => prev.map(issue => issue.id === id ? saved : issue)),
      msg => {
        if (before) setIssues(prev => prev.map(issue => issue.id === id ? before : issue));
        showToast('Task not saved', msg, 'error');
      }
    );
  };

  /**
   * Comments have their own endpoint because they have their own table.
   *
   * The board used to add one with `updateIssue(id, { comments: [...] })`, and
   * that silently discarded it: `UPDATE issues SET ...` has no comments column,
   * so nothing was written — but the handler returns the merged object with the
   * comment included, so the response looked like a save and the UI agreed until
   * the next reload.
   */
  const addIssueComment = (issueId: string, comment: IssueComment) => {
    if (!requireCapability('manage_issues')) return;
    setIssues(prev =>
      prev.map(iss =>
        iss.id === issueId ? { ...iss, comments: [...(iss.comments ?? []), comment] } : iss
      )
    );
    persist(
      () => apiService.addIssueComment(issueId, comment),
      saved =>
        setIssues(prev =>
          prev.map(iss =>
            iss.id === issueId
              ? { ...iss, comments: (iss.comments ?? []).map(c => (c.id === comment.id ? saved : c)) }
              : iss
          )
        ),
      msg => {
        setIssues(prev =>
          prev.map(iss =>
            iss.id === issueId
              ? { ...iss, comments: (iss.comments ?? []).filter(c => c.id !== comment.id) }
              : iss
          )
        );
        showToast('Comment not saved', msg, 'error');
      }
    );
  };

  const deleteIssue = (id: string) => {
    if (!requireCapability('manage_issues')) return;
    const removed = issues.find(iss => iss.id === id);
    setIssues(prev => prev.filter(iss => iss.id !== id));
    persist(
      () => apiService.deleteIssue(id),
      () => {},
      msg => {
        if (removed) setIssues(prev => [removed, ...prev]);
        showToast('Task not deleted', msg, 'error');
      }
    );
  };

  const archiveIssue = (id: string) => {
    if (!requireCapability('manage_issues')) return;
    const before = issues.find(iss => iss.id === id);
    if (!before) return;
    // Off the board at once; the saved card comes back with who archived it.
    setIssues(prev => prev.map(iss => iss.id === id ? { ...iss, archivedAt: new Date().toISOString() } : iss));
    persist(
      () => announceSyncWarning(apiService.archiveIssue(id)),
      saved => setIssues(prev => prev.map(iss => iss.id === id ? { ...iss, ...saved } : iss)),
      msg => {
        setIssues(prev => prev.map(iss => iss.id === id ? before : iss));
        showToast('Task not archived', msg, 'error');
      }
    );
  };

  const restoreIssue = async (issue: Issue): Promise<boolean> => {
    if (!requireCapability('manage_issues')) return false;
    try {
      const saved = await announceSyncWarning(apiService.restoreIssue(issue.id));
      setIssues(prev => prev.some(iss => iss.id === issue.id)
        ? prev.map(iss => iss.id === issue.id ? { ...iss, ...saved, archivedAt: undefined, archivedBy: undefined } : iss)
        : [{ ...issue, ...saved, archivedAt: undefined, archivedBy: undefined }, ...prev]);
      return true;
    } catch (err) {
      showToast('Task not restored', describeWriteError(err), 'error');
      return false;
    }
  };

  // Prototype agent-run setup and lifecycle
  const runAgentOnIssue = (issueId: string, agentId?: string) => {
    if (!requireCapability('run_agents')) return;
    const targetIssue = issues.find(issue => issue.id === issueId);
    if (!targetIssue) return;

    const blockingRun = prototypeRuns.find(run =>
      run.issueId === issueId && ['queued', 'running', 'awaiting_approval', 'validating'].includes(run.status)
    );
    if (blockingRun) {
      showToast('Run already in progress', 'Open the task to view its current status.', 'info');
      return;
    }

    setRunSetupIssueId(issueId);
    setRunSetupAgentId(
      agentId || runPlanDrafts[issueId]?.agentId || targetIssue.assignedAgentId || agents[0]?.id || null
    );
  };

  const saveRunPlanDraft = (issueId: string, agentId: string, plan: string[]) => {
    setRunPlanDrafts(prev => ({
      ...prev,
      [issueId]: { agentId, plan, updatedAt: new Date().toISOString() }
    }));
  };

  const clearRunPlanDraft = (issueId: string) => {
    setRunPlanDrafts(prev => {
      if (!prev[issueId]) return prev;
      const next = { ...prev };
      delete next[issueId];
      return next;
    });
  };

  const closeRunSetup = () => {
    setRunSetupIssueId(null);
    setRunSetupAgentId(null);
  };

  const reconcileRunAfterCancelFailure = (localRunId: string, serverRunId: string) => {
    apiService.getRuns().then(serverRuns => {
      const latest = serverRuns.find(item => item.id === serverRunId);
      if (!latest) return;

      setPrototypeRuns(prev => prev.map(item =>
        item.id === localRunId || item.id === serverRunId ? latest : item
      ));

      const active = latest.status === 'queued' || latest.status === 'running';
      const issueStatus = active
        ? 'agent_running'
        : latest.status === 'awaiting_approval'
          ? 'review'
          : latest.status === 'completed'
            ? 'done'
            : 'in_progress';
      setIssues(prev => prev.map(issue => issue.id === latest.issueId
        ? { ...issue, status: issueStatus, updatedAt: new Date().toISOString() }
        : issue
      ));
      setAgents(prev => prev.map(agent => agent.id === latest.agentId
        ? {
            ...agent,
            status: active ? 'executing' : 'idle',
            workStatus: active ? 'working' : 'idle',
            currentTask: active ? latest.issueId : undefined
          }
        : agent
      ));
    }).catch(() => {
      showToast('Run state uncertain', 'Refresh the board to confirm whether cancellation succeeded.', 'error');
    });
  };

  const startPrototypeRun = (
    issueId: string,
    agentId: string,
    plan: string[],
    scenario: PrototypeRun['scenario']
  ): PrototypeRun | null => {
    if (!requireCapability('run_agents')) return null;
    const targetIssue = issues.find(issue => issue.id === issueId);
    const assignedAgent = agents.find(agent => agent.id === agentId);
    if (!targetIssue || !assignedAgent) return null;

    const now = new Date().toISOString();
    const run: PrototypeRun = {
      id: `run-${Date.now()}`,
      issueId,
      projectId: targetIssue.projectId,
      agentId,
      // No process exists until the daemon accepts the request. Keeping this
      // queued avoids showing invented stages, logs, or progress during that
      // short request window.
      status: 'queued',
      scenario,
      plan,
      stages: [],
      currentStageIndex: 0,
      createdAt: now,
      updatedAt: now
    };

    setPrototypeRuns(prev => [run, ...prev]);
    setIssues(prev => prev.map(issue => issue.id === issueId ? {
      ...issue,
      updatedAt: now
    } : issue));
    closeRunSetup();
    showToast('Run requested', `Waiting for Alpha to start ${assignedAgent.name}.`, 'info');

    pendingRunStartsRef.current.set(run.id, { issueId, agentId, cancelled: false });

    /**
     * Trigger the real backend run, and adopt the id it assigns.
     *
     * This used to write `id: run.id` — keeping the optimistic id and throwing
     * the backend's away. Both sides mint `run-${Date.now()}`, at different
     * moments, so the two never matched, and every socket handler below
     * ('stage_update', 'log_chunk', 'run_completed', 'run_failed') selects by
     * `run.id === runId`. Nothing the real agent did could reach this row: no
     * stage transitions, no logs, no final diff, and no token counts. What
     * looked like a working run was the local timer, which is why it always
     * finished in about seven seconds with the same numbers.
     *
     * `cancelRun` was posting that unknown id too, so cancelling never reached
     * the process either.
     */
    apiService.startRun({ issueId, agentId, plan, scenario }).then((realRun) => {
      const pending = pendingRunStartsRef.current.get(run.id);
      pendingRunStartsRef.current.delete(run.id);
      if (realRun && realRun.id) {
        if (pending?.cancelled) {
          const cancelledAt = new Date().toISOString();
          setPrototypeRuns(prev => prev.map(item => item.id === run.id ? {
            ...realRun,
            status: 'cancelled',
            updatedAt: cancelledAt,
            stages: realRun.stages.map((stage, index) => index === realRun.currentStageIndex
              ? { ...stage, status: 'cancelled' as const, completedAt: cancelledAt }
              : stage)
          } : item));

          // The daemon has now given us the real ID. Finish the cancellation
          // that was requested while the start call was still in flight.
          apiService.cancelRun(realRun.id).catch((err: unknown) => {
            const detail = err instanceof Error ? err.message : String(err);
            showToast('Run cancellation failed', detail, 'error');
            reconcileRunAfterCancelFailure(run.id, realRun.id);
          });
          return;
        }

        setPrototypeRuns(prev => prev.map(r => r.id === run.id ? {
          ...r,
          ...realRun,
          scenario: (realRun.scenario || scenario || 'success') as any
        } : r));
        const active = realRun.status === 'running' || realRun.status === 'validating';
        const queued = realRun.status === 'queued';
        setIssues(prev => prev.map(issue => issue.id === issueId ? {
          ...issue,
          status: 'agent_running',
          assignedAgentId: agentId,
          updatedAt: new Date().toISOString()
        } : issue));
        setAgents(prev => prev.map(agent => agent.id === agentId ? {
          ...agent,
          status: active ? 'executing' : queued ? 'thinking' : 'idle',
          workStatus: active ? 'working' : queued ? 'queued' : 'idle',
          currentTask: active || queued ? targetIssue.identifier : undefined
        } : agent));
        clearRunPlanDraft(issueId);
      }
    }).catch(err => {
      const pending = pendingRunStartsRef.current.get(run.id);
      pendingRunStartsRef.current.delete(run.id);
      // The user already cancelled this optimistic row. Do not turn that
      // intentional terminal state into a failed run when the start request
      // later rejects.
      if (pending?.cancelled) return;

      /**
       * Say the run did not start, rather than leaving it "running" forever.
       *
       * The previous handler logged "Real run dispatched with local fallback"
       * and left the optimistic row alone for the simulation to complete, so a
       * backend that was down, or a project with no working copy, still
       * produced a finished run on screen.
       */
      const detail = err instanceof Error ? err.message : String(err);
      setPrototypeRuns(prev => prev.map(r => r.id === run.id ? {
        ...r,
        status: 'failed',
        testSummary: `The run could not be started: ${detail}`,
        updatedAt: new Date().toISOString()
      } : r));
      setAgents(prev => prev.map(agent => agent.id === agentId ? {
        ...agent,
        status: 'idle',
        workStatus: 'idle',
        currentTask: undefined
      } : agent));
      setIssues(prev => prev.map(issue => issue.id === issueId
        ? {
            ...issue,
            status: 'in_progress',
            updatedAt: new Date().toISOString()
          }
        : issue
      ));
      showToast('Run could not start', detail, 'error');
    });

    return run;
  };

  const cancelPrototypeRun = (runId: string) => {
    if (!requireCapability('run_agents')) return;
    const run = prototypeRuns.find(item => item.id === runId);
    if (!run || !['queued', 'running'].includes(run.status)) return;
    const now = new Date().toISOString();

    const pending = pendingRunStartsRef.current.get(runId);
    if (pending) {
      pending.cancelled = true;
    } else {
      apiService.cancelRun(runId).catch((err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        showToast('Run cancellation failed', detail, 'error');
        reconcileRunAfterCancelFailure(runId, runId);
      });
    }

    setPrototypeRuns(prev => prev.map(item => item.id === runId ? {
      ...item,
      status: 'cancelled',
      updatedAt: now,
      stages: item.stages.map((stage, index) => index === item.currentStageIndex
        ? { ...stage, status: 'cancelled', completedAt: now }
        : stage)
    } : item));
    setIssues(prev => prev.map(issue => issue.id === run.issueId ? {
      ...issue,
      status: 'in_progress',
      updatedAt: now
    } : issue));
    setAgents(prev => prev.map(agent => agent.id === run.agentId ? {
      ...agent,
      status: 'idle',
      workStatus: 'idle',
      currentTask: undefined
    } : agent));
    showToast('Run cancelled', 'No changes were submitted for review.', 'info');
  };

  const retryPrototypeRun = (runId: string) => {
    if (!requireCapability('run_agents')) return;
    const run = prototypeRuns.find(item => item.id === runId);
    if (!run || !['failed', 'changes_requested', 'cancelled'].includes(run.status)) {
      showToast('Retry unavailable', 'The failed run is no longer available. Refresh the task and try again.', 'error');
      return;
    }
    // The daemon creates a new run when retrying. Keep the failed run in
    // history and adopt the daemon-assigned id so websocket updates reach the
    // row the user is watching. Previously the old id was marked running while
    // the new backend run was discarded, making Retry appear to do nothing.
    apiService.retryRun(runId).then(newRun => {
      const now = new Date().toISOString();
      setPrototypeRuns(prev => [newRun, ...prev.filter(item => item.id !== newRun.id)]);
      setIssues(prev => prev.map(issue => issue.id === run.issueId ? {
        ...issue,
        status: 'agent_running',
        updatedAt: now
      } : issue));
      setAgents(prev => prev.map(agent => agent.id === run.agentId ? {
        ...agent,
        status: 'executing',
        workStatus: 'working',
        currentTask: run.issueId
      } : agent));
      showToast('Run restarted', 'The failed stage will be attempted again.', 'success');
    }).catch(err => {
      const detail = err instanceof Error ? err.message : String(err);
      showToast('Retry failed', detail, 'error');
    });
  };

  /**
   * The simulated stage advancer is gone.
   *
   * It ran every 350ms over every run whose status was 'running' and, once
   * each stage's `durationMs ?? 1500` had elapsed, advanced it — finally
   * writing `changedFiles: 4, insertions: 86, deletions: 14, testSummary:
   * '42 tests passed'` and flipping the run to 'awaiting_approval'.
   *
   * It applied to real backend runs as well as local ones, so about seven
   * seconds after starting anything the UI reported a finished run with those
   * four invented numbers, whatever the agent was actually doing. The honest
   * diff statistics the daemon computes were overwritten before they arrived,
   * and a run that later genuinely failed had already been shown as reviewed.
   *
   * Runs are driven by the backend: 'stage_update' and 'log_chunk' move them
   * along, 'run_completed' and 'run_failed' finish them, and the snapshot
   * fetch restores them after a refresh. A run that starts is now allowed to
   * stay running until something real says otherwise.
   */


  // Materialize review and failure events into the existing issue and inbox views.
  useEffect(() => {
    prototypeRuns.forEach(run => {
      if (run.orchestrationRunId) return;
      if (!['awaiting_approval', 'failed'].includes(run.status)) return;
      const eventKey = `${run.id}:${run.status}`;
      if (handledRunEventsRef.current.has(eventKey)) return;
      handledRunEventsRef.current.add(eventKey);

      const targetIssue = issues.find(issue => issue.id === run.issueId);
      const assignedAgent = agents.find(agent => agent.id === run.agentId);
      if (!targetIssue || !assignedAgent) return;
      const now = new Date().toISOString();

      setAgents(prev => prev.map(agent => agent.id === run.agentId ? {
        ...agent,
        status: 'idle',
        workStatus: 'idle',
        currentTask: undefined
      } : agent));

      if (run.status === 'failed') {
        setIssues(prev => prev.map(issue => issue.id === run.issueId ? {
          ...issue,
          status: 'in_progress',
          updatedAt: now
        } : issue));
        setInbox(prev => prev.some(item => item.id === `notif-${run.id}-failed`) ? prev : [{
          id: `notif-${run.id}-failed`,
          type: 'agent_failed',
          title: `Run needs attention: ${targetIssue.identifier}`,
          message: `${assignedAgent.name} stopped because the run failed. Open the task's agent activity for the provider error and next action.`,
          read: false,
          timestamp: now,
          entityType: 'issue',
          entityId: targetIssue.id,
          meta: {
            agentName: assignedAgent.name,
            agentRole: assignedAgent.role,
            issueIdentifier: targetIssue.identifier
          }
        }, ...prev]);
        showToast('Run needs attention', run.testSummary || 'The agent run failed. Open the task to retry.', 'error');
        return;
      }

      /**
       * A branch name, and no invented pull request.
       *
       * This minted `github.com/multica/alpha-engine/pull/<random 10-89>` — a
       * repository nobody here owns, numbered at random. It is where
       * `pull/mock-alf-101` came from, and a plausible-looking URL is worse
       * than an empty field: the Inbox rendered it as a real review link.
       *
       * A real run sets `prUrl` from what `gh` actually opened. If there is no
       * remote there is no pull request, and the UI should say so.
       */
      // The daemon owns the branch name. A finished run without one must not
      // be presented as if the browser created a real working branch.
      const branchName = run.branchName;
      setIssues(prev => prev.map(issue => issue.id === run.issueId ? {
        ...issue,
        status: 'review',
        ...(branchName ? { branchName } : {}),
        subtasks: issue.subtasks.map(subtask => ({ ...subtask, completed: true })),
        updatedAt: now
      } : issue));
      setInbox(prev => prev.some(item => item.id === `notif-${run.id}-approval`) ? prev : [{
        id: `notif-${run.id}-approval`,
        type: 'agent_approval',
        title: `Review requested: ${targetIssue.identifier}`,
        /**
         * What actually happened, which is not always the same thing.
         *
         * This read "prepared a simulated pull request" for every run. It was
         * written when a run was a 4.5s timer and a mock URL, and stayed after
         * runs became real — so a run that opened a genuine pull request still
         * announced itself as simulated. Three outcomes are possible and they
         * are not interchangeable: a real PR, a commit with no remote to push
         * to, or no change at all.
         */
        message: run.prUrl
          ? `${assignedAgent.name} opened a pull request: ${run.prUrl}`
          : run.changedFiles
            ? `${assignedAgent.name} committed ${run.changedFiles} file(s)${branchName ? ` to ${branchName}` : ''}. No pull request was recorded for this run.`
            : `${assignedAgent.name} finished without changing any files. Check the run log.`,
        read: false,
        timestamp: now,
        entityType: 'issue',
        entityId: targetIssue.id,
        approvalStatus: 'pending',
        meta: {
          agentName: assignedAgent.name,
          agentRole: assignedAgent.role,
          issueIdentifier: targetIssue.identifier,
          proposedChanges: run.changedFiles
            ? `${run.insertions ?? 0} insertions, ${run.deletions ?? 0} deletions in ${run.changedFiles} files.`
            : 'No files were changed.',
          prUrl: run.prUrl
        }
      }, ...prev]);
      showToast('Review ready', `${targetIssue.identifier} is waiting in Notifications.`, 'success');
    });
  }, [prototypeRuns, issues, agents]);

  /* Projects
   *
   * Create is the one project write that is not optimistic, unlike the update
   * and delete below. A failed edit can roll back into a row that still exists;
   * a failed create cannot. `key` is UNIQUE in the daemon's schema and it is now
   * derived rather than typed, so a rejected insert is a reachable case — and an
   * optimistic row would sit in the list looking real, accept issues, and vanish
   * on the next reload. Wait for the write instead and surface the failure.
   */
  const createProject = async (
    input: Omit<Project, 'id' | 'totalIssues' | 'completedIssues' | 'progressPercentage' | 'milestones'>
  ): Promise<Project> => {
    if (!requireCapability('manage_projects')) {
      throw new Error('Your role cannot create projects.');
    }
    const draft: Project = {
      ...input,
      id: `proj-${Date.now()}`,
      status: input.status || 'planned',
      priority: input.priority || 'medium',
      resources: input.resources || [],
      totalIssues: 0,
      completedIssues: 0,
      progressPercentage: 0,
      createdAt: new Date().toISOString(),
      milestones: [
        { id: `m-${Date.now()}`, title: 'Initial Architecture Scaffolding', targetDate: input.targetDate, completed: false }
      ]
    };

    try {
      const saved = await apiService.createProject(draft);
      // Keep the server's canonical ownership and resource values immediately after creation.
      const project: Project = {
        ...draft,
        ...saved,
        id: saved?.id ?? draft.id,
        createdBy: saved?.createdBy ?? identity?.login
      };
      setProjects(prev => [project, ...prev]);
      return project;
    } catch (err) {
      const message = describeWriteError(err);
      console.warn('[sync] project create failed:', err);
      showToast('Project not saved', message, 'error');
      // Re-throw the tidied message so the dialog shows the same one line the
      // toast does, not Express's HTML error page.
      throw new Error(message);
    }
  };

  const updateProject = async (id: string, updates: Partial<Project>): Promise<boolean> => {
    // Developers run projects too; starting and removing one stays a PM's.
    if (!requireCapability('edit_projects')) return false;
    const before = projects.find(project => project.id === id);
    setProjects(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    // Serialize writes to one project. Two quick edits used to race: an older
    // response could replace a newer optimistic edit, or a full project form
    // could overwrite a context change that was saved at the same time.
    const previousWrite = projectWriteQueuesRef.current.get(id);
    const request = (previousWrite ? previousWrite.catch(() => undefined) : Promise.resolve())
      .then(() => apiService.updateProject(id, updates));
    projectWriteQueuesRef.current.set(id, request);
    const fields = Object.keys(updates) as (keyof Project)[];
    try {
      const saved = await request;
      setProjects(prev => prev.map(project => {
        if (project.id !== id) return project;
        const next = { ...project };
        // Only reconcile fields this request saved, so a later optimistic edit
        // remains visible until its own queued response arrives.
        for (const field of fields) {
          if (Object.is(project[field], updates[field])) (next as any)[field] = saved[field];
        }
        return next;
      }));
      if (projectWriteQueuesRef.current.get(id) === request) projectWriteQueuesRef.current.delete(id);
      return true;
    } catch (err) {
      const message = describeWriteError(err);
      console.warn('[sync] project update failed:', err);
      if (before) setProjects(prev => prev.map(project => {
        if (project.id !== id) return project;
        const restored = { ...project };
        // Roll back only this failed edit. Preserve newer values that arrived
        // while its request was in flight.
        for (const field of fields) {
          if (Object.is(project[field], updates[field])) (restored as any)[field] = before[field];
        }
        return restored;
      }));
      if (projectWriteQueuesRef.current.get(id) === request) projectWriteQueuesRef.current.delete(id);
      showToast('Project not saved', message, 'error');
      return false;
    }
  };

  // Not optimistic: deleting repositories takes a while and can stop part-way,
  // and the dialog shows progress until the server has answered.
  const deleteProject = async (id: string, options: { repositoriesConfirm?: string } = {}): Promise<boolean> => {
    if (!requireCapability('manage_projects')) return false;
    try {
      await apiService.deleteProject(id, options.repositoriesConfirm ? { repositoriesConfirm: options.repositoriesConfirm } : undefined);
      setProjects(prev => prev.filter(p => p.id !== id));
      // The server deleted its tasks with it.
      setIssues(prev => prev.filter(issue => issue.projectId !== id));
      return true;
    } catch (err) {
      showToast('Project not deleted', describeWriteError(err), 'error');
      return false;
    }
  };

  const applyArchiveResult = (id: string, result: ProjectArchiveResult) => {
    setProjects(prev => prev.map(project => project.id === id
      ? { ...project, archivedAt: result.project.archivedAt, archivedBy: result.project.archivedBy }
      : project));
    const failed = result.repositories.filter(outcome => outcome.state === 'failed');
    if (failed.length) {
      showToast('Some repositories were not changed', failed.map(outcome => outcome.error ?? outcome.repo).join(' '), 'error');
    }
  };

  const archiveProject = async (id: string): Promise<ProjectArchiveResult | null> => {
    if (!requireCapability('manage_projects')) return null;
    try {
      const result = await apiService.archiveProject(id);
      applyArchiveResult(id, result);
      return result;
    } catch (err) {
      showToast('Project not archived', describeWriteError(err), 'error');
      return null;
    }
  };

  const restoreProject = async (id: string): Promise<ProjectArchiveResult | null> => {
    if (!requireCapability('manage_projects')) return null;
    try {
      const result = await apiService.restoreProject(id);
      applyArchiveResult(id, result);
      return result;
    } catch (err) {
      showToast('Project not restored', describeWriteError(err), 'error');
      return null;
    }
  };

  // Agents
  const createAgent = (input: Omit<Agent, 'id' | 'stats' | 'status'>): Agent | null => {
    if (!requireCapability('manage_agents')) return null;
    const newAgent: Agent = {
      ...input,
      id: `agent-${Date.now()}`,
      owner: input.owner && input.owner !== 'You'
        ? input.owner
        : identity?.name || identity?.login || 'Unassigned',
      isMine: input.isMine ?? true,
      allowedUsers: input.allowedUsers || 'team',
      workStatus: input.workStatus || 'idle',
      isArchived: false,
      concurrencyLimit: input.concurrencyLimit || 2,
      envVars: input.envVars || [],
      mcpServers: input.mcpServers || [],
      customCliArgs: input.customCliArgs || '',
      runHistory: [],
      activity30d: new Array(30).fill(0),
      stats: {
        totalRuns: 0,
        successRate: 0,
        tokensUsed: 0,
        avgLatencyMs: 0
      },
      status: 'idle'
    };
    setAgents(prev => [newAgent, ...prev]);

    persist(
      () => apiService.createAgent(newAgent),
      saved => setAgents(prev => prev.map(a => (a.id === newAgent.id ? saved : a))),
      msg => {
        // A failed create never existed on the daemon. Do not leave its
        // optimistic shell in browser storage as if it were a real agent.
        setAgents(prev => prev.filter(agent => agent.id !== newAgent.id));
        showToast('Agent not saved', msg, 'error');
      }
    );

    return newAgent;
  };

  const importAgent = async (content: string) => {
    if (!requireCapability('manage_agents')) {
      throw new Error('Your role cannot import agents.');
    }
    // No optimistic insert: the id and the validated fields are decided by the
    // daemon, so there is nothing meaningful to show until it answers.
    const result = await apiService.importAgent(content);
    setAgents(prev => [result.agent, ...prev]);
    return result;
  };

  const updateAgent = (id: string, updates: Partial<Agent>) => {
    if (!requireCapability('manage_agents')) return;
    setAgents(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a));
    persist(
      () => apiService.updateAgent(id, updates),
      /**
       * Take the daemon's answer, do not keep the optimistic guess.
       *
       * Two fields on an agent are computed by the daemon and cannot be derived
       * here: `readiness`, which depends on the model list each CLI currently
       * advertises, and `managedByFile`, which depends on the persona file on
       * the daemon's machine. The optimistic merge above can only apply the
       * fields the user just edited, so both keep whatever the last full roster
       * fetch left behind.
       *
       * That showed up as an agent switched from codex to Antigravity still
       * displaying "codex is installed but not signed in, so this agent cannot
       * answer" — advice about a CLI it no longer used, on an agent that was
       * working. `createAgent` above already reconciles this way; this was the
       * odd one out.
       */
      saved => setAgents(prev => prev.map(a => (a.id === id ? saved : a))),
      msg => showToast('Agent not saved', msg, 'error')
    );
  };

  const setAgentSharing = async (id: string, shared: boolean) => {
    if (!requireCapability('manage_agents')) return;
    try {
      const saved = shared ? await apiService.shareAgent(id) : await apiService.unshareAgent(id);
      setAgents(prev => prev.map(agent => agent.id === id ? saved : agent));
      showToast(
        shared ? 'Agent shared across workspaces' : 'Agent sharing stopped',
        shared ? 'Members of your other workspaces can now use this agent.' : 'This workspace keeps its own copy.',
        'success'
      );
    } catch (err: any) {
      showToast('Agent sharing not changed', err?.message ?? 'Could not update sharing for this agent.', 'error');
    }
  };

  const duplicateAgent = (id: string): Agent | null => {
    if (!requireCapability('manage_agents')) return null;
    const existing = agents.find(a => a.id === id);
    if (!existing) return null;

    // Filter out secret environment variables when duplicating (per Step 6)
    const safeEnvVars = (existing.envVars || [])
      .filter(ev => !ev.isSecret)
      .map(ev => ({ ...ev }));

    const newAgent: Agent = {
      ...existing,
      id: `agent-${Date.now()}`,
      name: `${existing.name} (Copy)`,
      owner: identity?.name || identity?.login || existing.owner || 'Unassigned',
      isMine: true,
      isArchived: false,
      envVars: safeEnvVars,
      stats: {
        totalRuns: 0,
        successRate: 0,
        tokensUsed: 0,
        avgLatencyMs: 0
      },
      status: 'idle',
      workStatus: 'idle',
      runHistory: [],
      activity30d: new Array(30).fill(0)
    };

    setAgents(prev => [newAgent, ...prev]);
    // A duplicate is a new agent, so it is created the same way one typed into
    // the builder is. Without this the copy existed only in this tab and was
    // gone on reload, having looked saved the whole time.
    persist(
      () => apiService.createAgent(newAgent),
      saved => setAgents(prev => prev.map(a => (a.id === newAgent.id ? saved : a))),
      msg => {
        setAgents(prev => prev.filter(a => a.id !== newAgent.id));
        showToast('Agent not duplicated', msg, 'error');
      }
    );
    return newAgent;
  };

  /**
   * Archive and restore write `isArchived` and nothing else.
   *
   * `status` and `workStatus` are not columns — the daemon derives them, and it
   * now reports `offline` for an archived row rather than the hardcoded `idle`
   * it used to. So the optimistic values here agree with what comes back, and
   * the reconcile is not fighting the local guess.
   */
  const setAgentArchived = (id: string, isArchived: boolean) => {
    if (!requireCapability('manage_agents')) return;
    // Alpha's official agents run the orchestration and are never archived.
    if (isArchived && agents.find(a => a.id === id)?.templateKey) return;
    setAgents(prev =>
      prev.map(a =>
        a.id === id
          ? { ...a, isArchived, status: isArchived ? 'offline' : 'idle', workStatus: 'idle' }
          : a
      )
    );
    persist(
      () => apiService.updateAgent(id, { isArchived }),
      saved => setAgents(prev => prev.map(a => (a.id === id ? saved : a))),
      msg => {
        setAgents(prev => prev.map(a => (a.id === id ? { ...a, isArchived: !isArchived } : a)));
        showToast(isArchived ? 'Agent not archived' : 'Agent not restored', msg, 'error');
      }
    );
  };

  const archiveAgent = (id: string) => setAgentArchived(id, true);
  const restoreAgent = (id: string) => setAgentArchived(id, false);

  const deleteAgent = (id: string) => {
    if (!requireCapability('manage_agents')) return;
    const removed = agents.find(a => a.id === id);
    setAgents(prev => prev.filter(a => a.id !== id));
    persist(
      () => apiService.deleteAgent(id),
      () => {},
      msg => {
        if (removed) setAgents(prev => [removed, ...prev]);
        showToast('Agent not deleted', msg, 'error');
      }
    );
  };

  /**
   * One request per agent, because the daemon has no bulk endpoint.
   *
   * Deliberately not wrapped in a single all-or-nothing call: a partial failure
   * is reported per agent and the ones that succeeded stay succeeded, which is
   * what someone selecting eight rows and changing a model expects. A failure
   * toast names the agent rather than the count, so the retry is targeted.
   */
  const bulkUpdateAgents = (ids: string[], updates: Partial<Agent>) => {
    if (!requireCapability('manage_agents')) return;
    setAgents(prev => prev.map(a => ids.includes(a.id) ? { ...a, ...updates } : a));
    for (const id of ids) {
      persist(
        () => apiService.updateAgent(id, updates),
        saved => setAgents(prev => prev.map(a => (a.id === id ? saved : a))),
        msg => showToast(`${agents.find(a => a.id === id)?.name ?? id} not saved`, msg, 'error')
      );
    }
  };

  const bulkArchiveAgents = (ids: string[]) => {
    if (!requireCapability('manage_agents')) return;
    for (const id of ids) setAgentArchived(id, true);
  };

  /**
   * Build a board issue with the Orchestrator.
   *
   * The build runs through project chat so its plan approval, recovery panel,
   * and build review link work exactly as they do for a chat request. The
   * issue id goes with the message, so the Orchestrator builds this issue
   * instead of filing a second one.
   */
  const pendingIssueBuilds = useRef(new Map<string, Promise<string | null>>());
  const issueBuildRequestKeys = useRef(new Map<string, string>());
  const startIssueBuild = (issueId: string, planChanges?: string): Promise<string | null> => {
    const pending = pendingIssueBuilds.current.get(issueId);
    if (pending) return pending;
    const work = submitIssueBuild(issueId, planChanges);
    pendingIssueBuilds.current.set(issueId, work);
    void work.finally(() => pendingIssueBuilds.current.delete(issueId));
    return work;
  };
  const submitIssueBuild = async (issueId: string, planChanges?: string): Promise<string | null> => {
    if (!requireCapability('run_builds')) return null;
    // Board builds run in the person's private task thread, so they need chat access, as before.
    if (!requireCapability('manage_chat')) return null;
    const issue = issues.find(item => item.id === issueId);
    if (!issue?.projectId) {
      showToast('Build not started', 'Choose a project for this task before building it.', 'error');
      return null;
    }
    try {
      const key = JSON.stringify([issueId, planChanges ?? '']);
      const requestId = issueBuildRequestKeys.current.get(key) ?? crypto.randomUUID();
      issueBuildRequestKeys.current.set(key, requestId);
      const result = await apiService.requestIssueBuild(issue.projectId, issue.id, { requestId, instructions: planChanges });
      issueBuildRequestKeys.current.delete(key);
      if (['failed', 'needs_review', 'cancelled'].includes(result.status)) {
        issueBuildRequestKeys.current.delete(key);
        throw new Error(result.reason ?? 'Review the task before submitting another request.');
      }
      showToast('Plan request accepted', 'Follow planning and review the plan on this task. Code changes require your approval.', 'info');
      return result.threadId;
    } catch (error) {
      showToast('Plan request not accepted', error instanceof Error ? error.message : 'The planning request could not be accepted.', 'error');
      return null;
    }
  };

  // Runtimes
  const scanLocalRuntimes = async () => {
    if (!requireCapability('manage_runtimes')) return;
    setIsScanningRuntimes(true);
    try {
      const realRuntimes = await apiService.scanRuntimes();
      if (realRuntimes) {
        setRuntimes(realRuntimes as any);
        showToast('Runtime scan completed', `Discovered ${realRuntimes.filter(r => r.status === 'online').length} online AI tools.`, 'success');
      }
    } catch {
      showToast('Runtime scan completed', 'Scanned local environment.', 'info');
    } finally {
      setIsScanningRuntimes(false);
    }
  };

  const setDefaultRuntime = (id: string) => {
    if (!requireCapability('manage_runtimes')) return;
    setRuntimes(prev => prev.map(rt => ({
      ...rt,
      isDefault: rt.id === id
    })));
  };

  // Skills
  const scanInstalledSkills = async () => {
    if (!requireCapability('manage_skills')) return;
    setIsScanningSkills(true);
    try {
      const detectedSkills = await apiService.scanSkills();
      setSkills(detectedSkills);
      const installedCount = detectedSkills.filter(skill => skill.installed).length;
      showToast(
        'Skill scan completed',
        installedCount > 0
          ? `Found ${installedCount} installed SKILL.md definitions.`
          : 'No filesystem skill definitions were found.',
        'success'
      );
    } catch (err) {
      showToast(
        'Skill scan failed',
        err instanceof Error ? err.message : 'The local daemon could not scan the skill folders.',
        'error'
      );
    } finally {
      setIsScanningSkills(false);
    }
  };

  const toggleSkill = (id: string) => {
    if (!requireCapability('manage_skills')) return;
    const next = !skills.find(sk => sk.id === id)?.enabled;
    setSkills(prev => prev.map(sk => sk.id === id ? { ...sk, enabled: next } : sk));
    /**
     * A skill toggle decides what tools an agent's turn is allowed to use, so
     * losing it on reload silently changed what the agents could do. The route
     * (`PUT /skills/:id`) and the client method both existed already.
     *
     * The response is `{ success }` rather than the skill, so there is nothing
     * to reconcile — the optimistic value is the value.
     */
    persist(
      () => apiService.setSkillEnabled(id, next),
      () => {},
      msg => {
        setSkills(prev => prev.map(sk => sk.id === id ? { ...sk, enabled: !next } : sk));
        showToast('Skill not saved', msg, 'error');
      }
    );
  };

  // Deployments
  const triggerDeployment = async (
    projectId: string,
    env: 'Production' | 'Staging' | 'Preview' = 'Staging',
    source?: { issueId?: string; runId?: string }
  ) => {
    if (!requireCapability('manage_deployments')) return;
    void source;
    const proj = projects.find(p => p.id === projectId) || projects[0];
    if (!proj) {
      showToast('Cannot deploy', 'No project is available yet.', 'error');
      return;
    }

    const localResource = (proj.resources || []).find(resource =>
      (resource.type === 'local_path' || resource.type === 'local_dir') &&
      Boolean(resource.localPath || resource.pathOrUrl)
    );
    const githubResource = (proj.resources || []).find(resource =>
      resource.type === 'github_repo' && Boolean(resource.pathOrUrl)
    );
    // A managed clone is the best target. If the saved local path is only a
    // parent folder (as it is for the bundled workspace), use the configured
    // GitHub repository rather than asking the daemon to dispatch from a
    // directory that is not itself a Git checkout.
    const cwd = localResource?.localPath ||
      normalizeGitHubRepo(githubResource?.pathOrUrl) ||
      localResource?.pathOrUrl;
    if (!cwd) {
      showToast(
        'Cannot deploy',
        'Attach a local repository to this project before dispatching its workflow.',
        'error'
      );
      return;
    }

    try {
      const result = await apiService.dispatchWorkflow({
        projectId: proj.id,
        cwd,
        ref: localResource?.branchOrMachine || githubResource?.branchOrMachine || undefined,
        // Workflows that want environment-specific behavior can declare this
        // standard input; the daemon will report a clear GitHub validation
        // error when the selected workflow does not accept it.
        inputs: { environment: env.toLowerCase() }
      });
      showToast(
        'Workflow dispatched',
        `${result.workflow} was requested for ${proj.name} on ${result.ref}. Refresh Live GitHub Actions to follow it.`,
        'success'
      );
    } catch (err) {
      showToast(
        'Workflow dispatch failed',
        err instanceof Error ? err.message : String(err),
        'error'
      );
    }
  };

  // Inbox
  const markNotificationRead = (id: string) => {
    setInbox(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    if (id.startsWith('ops-notice-')) void apiService.markOperationsNotificationRead(id).catch(() => undefined);
    if (id.startsWith(PM_NOTICE_PREFIX)) void pmNotificationsApi.markRead(id).catch(() => undefined);
  };

  const markAllNotificationsRead = () => {
    setInbox(prev => prev.map(n => ({ ...n, read: true })));
    if (role === 'admin') void apiService.markAllOperationsNotificationsRead().catch(() => undefined);
    if (role === 'pm') void pmNotificationsApi.markAllRead().catch(() => undefined);
  };

  const archiveNotification = (id: string) => {
    setInbox(prev => prev.map(n => n.id === id ? { ...n, archived: true } : n));
    if (id.startsWith('ops-notice-')) void apiService.archiveOperationsNotification(id).catch(() => undefined);
    if (id.startsWith(PM_NOTICE_PREFIX)) void pmNotificationsApi.archive(id).catch(() => undefined);
  };

  const handleApproval = async (notificationId: string, action: 'approved' | 'rejected'): Promise<void> => {
    if (!requireCapability('approve_runs')) return;
    const notif = inbox.find(n => n.id === notificationId);
    if (!notif) return;

    if (notif.entityType !== 'issue') {
      setInbox(prev => prev.map(n => n.id === notificationId ? { ...n, approvalStatus: action, read: true } : n));
      return;
    }
    const task = issues.find(issue => issue.id === notif.entityId);
    if (task?.labels.includes('alpha:task-orchestration') || task?.labels.includes('alpha:chat-build')) {
      showToast('Review the task build', 'Open the task’s Build tab to review the current build and its allowed actions.', 'info');
      return;
    }

    const run = prototypeRuns.find(item =>
      item.issueId === notif.entityId && item.status === 'awaiting_approval'
    );

    // Preserve approval behavior for older seeded notifications that are not tied to a run.
    if (!run) {
      if (action === 'approved') {
        try { applySavedIssue(await apiService.completeIssue(notif.entityId)); }
        catch (error) { showToast('Review not saved', error instanceof Error ? error.message : 'The task could not be completed.', 'error'); return; }
      }
      setInbox(prev => prev.map(n => n.id === notificationId ? { ...n, approvalStatus: action, read: true } : n));
      showToast(action === 'approved' ? 'Work approved' : 'Changes requested', undefined, action === 'approved' ? 'success' : 'info');
      return;
    }

    const now = new Date().toISOString();
    try {
      // The same persisted endpoint records approvals and request-changes
      // decisions. Keep the notification pending if the daemon rejects either.
      const updatedRun = await apiService.approveRun(run.id, action === 'approved');
      setPrototypeRuns(prev => prev.map(item => item.id === run.id ? updatedRun : item));
      setInbox(prev => prev.map(n => n.id === notificationId
        ? { ...n, approvalStatus: action, read: true }
        : n));

      if (action === 'approved') {
        setIssues(prev => prev.map(issue => issue.id === run.issueId
          ? { ...issue, status: 'done', updatedAt: updatedRun.updatedAt || now }
          : issue));
        showToast(
          'Review approved',
          run.prUrl ? `Merged ${run.prUrl}.` : 'No pull request to merge.',
          'success'
        );
        return;
      }

      setIssues(prev => prev.map(issue => issue.id === run.issueId ? {
        ...issue,
        status: 'todo',
        updatedAt: updatedRun.updatedAt || now
      } : issue));
      showToast('Changes requested', 'The review decision was saved.', 'info');
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      showToast(action === 'approved' ? 'Not merged' : 'Changes not saved', detail, 'error');
    }
  };

  // Chat & Threads
  /**
   * Open a conversation, and tell the daemon it exists.
   *
   * This used to be `setChatThreads` and nothing else, so a new thread lived in
   * this tab and nowhere else until its first message — `chatService` creates
   * one lazily when a message arrives for a thread it does not know. Everything
   * addressed to a thread by id therefore failed on a conversation that had not
   * been spoken in yet:
   *
   *   - setting its project answered 404 "Thread not found", surfaced as
   *     "Project not set" — the two halves of that toast are the daemon's
   *     complaint and the picker's guess at what it meant
   *   - deleting it answered 404 too, and `deleteThread` rolls a failure back by
   *     restoring the row, so the conversation reappeared and could not be
   *     removed
   *   - reloading dropped it, because hydration replaces this list with the
   *     server's
   *
   * One cause, three symptoms: the sidebar and the daemon disagreed about which
   * threads existed. Creating it up front is what removes the disagreement,
   * rather than teaching each of those call sites to tolerate it.
   *
   * Still synchronous, and still returns the id: `sendMessage` below calls this
   * and then posts to the id it gets back. `persist` writes optimistically and
   * reconciles, which is why the POST has to be idempotent — see the route.
  */
  const createNewThread = (title = 'New Conversation', projectId?: string) => {
    if (!requireCapability('manage_chat')) return '';
    const newThreadId = `th-${Date.now()}`;
    const isClientThread = role === 'client';

    // A thread must be created in the audience of whoever opened it, or its
    // author would immediately lose sight of it.
    const newThread: ChatThread = {
      id: newThreadId,
      title: isClientThread ? 'Message the project manager' : title,
      lastMessageSnippet: isClientThread ? 'Ask us anything about your request.' : 'Ready for instructions...',
      lastMessageAt: new Date().toISOString(),
      pinned: false,
      iconType: isClientThread ? 'sparkle' : 'asterisk',
      audience: isClientThread ? 'client' : 'internal',
      clientId: isClientThread ? currentUser.id : undefined,
      // A project-scoped agent is selected explicitly from the Call Agent
      // control. Never seed a hidden agent roster on a new thread.
      agentIds: [],
      projectId: isClientThread ? undefined : projectId,
      messages: []
    };
    // Nothing exists on the daemon for a thread created here, so there is no
    // transcript to read. Reading it anyway raced the first send: the read
    // returned the question without the reply and replaced the transcript.
    loadedThreadsRef.current.add(newThreadId);
    setChatThreads(prev => [newThread, ...prev]);
    setActiveThreadId(newThreadId);

    persist(
      () => apiService.createChatThread(newThread),
      /*
       * Keep the local copy rather than adopting the server's.
       *
       * The row that comes back is the same thread, but `ChatThread` carries
       * fields SQLite has no column for — `messages`, `pinned`, `audience`,
       * `iconType` — so replacing wholesale would blank them. The id is what
       * both sides agree on, and it was ours to begin with.
       */
      () => {},
      msg => {
        /*
         * Drop it, the way a failed delete restores.
         *
         * The rule both directions follow is the same: leave this list saying
         * what the daemon actually holds. A thread kept after the write failed
         * is the phantom this change exists to remove — it would take a project
         * that will not save and refuse to be deleted.
         */
        loadedThreadsRef.current.delete(newThreadId);
        setChatThreads(prev => prev.filter(t => t.id !== newThreadId));
        setActiveThreadId(prev => (prev === newThreadId ? null : prev));
        showToast('Conversation not created', msg, 'error');
      }
    );

    return newThreadId;
  };

  const setThreadProject = async (threadId: string, projectId: string | null): Promise<ChatThread & {
    workspaceDir: string | null;
    workspaceManaged: boolean | null;
  }> => {
    if (!requireCapability('manage_chat')) throw new Error('Your role cannot manage chat.');
    const previous = chatThreads.find(thread => thread.id === threadId);
    const updated = await apiService.setThreadProject(threadId, projectId);
    loadedThreadsRef.current.add(threadId);
    setChatThreads(prev => prev.map(thread => thread.id === threadId
      ? { ...thread, ...updated, messages: previous?.projectId === projectId ? thread.messages : [] }
      : thread
    ));
    if (activeThreadId === threadId && previous?.projectId !== projectId) {
      setChatMessages([]);
    }
    return updated;
  };

  /**
   * Rename a conversation everywhere at once (sidebar, tab, header), then save it.
   * A refused or failed save puts the old name back and says why.
   */
  const renameThread = async (threadId: string, title: string): Promise<boolean> => {
    if (!requireCapability('manage_chat')) return false;
    const name = title.replace(/\s+/g, ' ').trim();
    const previous = chatThreads.find(thread => thread.id === threadId)?.title;
    if (!name || name === previous) return false;
    setChatThreads(prev => prev.map(thread => thread.id === threadId ? { ...thread, title: name } : thread));
    try {
      const updated = await apiService.renameChatThread(threadId, name);
      setChatThreads(prev => prev.map(thread => thread.id === threadId ? { ...thread, title: updated.title } : thread));
      return true;
    } catch (error: any) {
      setChatThreads(prev => prev.map(thread => thread.id === threadId && thread.title === name ? { ...thread, title: previous ?? thread.title } : thread));
      showToast('Chat not renamed', parseApiError(error).message || 'Alpha could not save the new name.', 'error');
      return false;
    }
  };

  const refreshChatThread = async (threadId: string): Promise<ChatMessage[]> => {
    const messages = await apiService.getChatMessages(threadId);
    loadedThreadsRef.current.add(threadId);
    setChatThreads(prev => prev.map(thread => thread.id === threadId
      ? { ...thread, messages: mergeLoadedTranscript(messages, thread.messages, activeChatPlaceholders.current.get(threadId) ?? new Set()) }
      : thread
    ));
    if (activeThreadId === threadId) setChatMessages(prev => mergeLoadedTranscript(messages, prev, activeChatPlaceholders.current.get(threadId) ?? new Set()));
    return messages;
  };

  const deleteThread = (id: string) => {
    if (!requireCapability('manage_chat')) return;
    const removed = chatThreads.find(t => t.id === id);
    const wasActive = activeThreadId === id;

    setChatThreads(prev => prev.filter(t => t.id !== id));
    if (wasActive) setActiveThreadId(null);

    /**
     * This button removed the thread from React state and nothing else, so the
     * rows stayed in SQLite. It looked convincing because hydration was wiping
     * the client's messages anyway — the thread came back empty and read as
     * deleted. Now that transcripts are re-fetched, a delete that does not
     * reach the daemon would visibly undo itself on the next reload.
     */
    persist(
      () => apiService.deleteChatThread(id),
      () => { loadedThreadsRef.current.delete(id); },
      msg => {
        if (removed) setChatThreads(prev => [removed, ...prev]);
        if (wasActive) setActiveThreadId(id);
        showToast('Conversation not deleted', msg, 'error');
      }
    );
  };

  const sendChatMessage = async (content: string, threadIdOverride?: string | null, repositories?: string[], intent?: ChatIntent, attachments: ChatAttachmentReference[] = [], options: ChatSendOptions = {}) => {
    if (!requireCapability('manage_chat')) return;
    const sendWorkspaceId = activeWorkspaceRef.current;
    let targetThreadId = threadIdOverride ?? activeThreadId;
    if (!targetThreadId) {
      targetThreadId = createNewThread(content.slice(0, 32) + (content.length > 32 ? '...' : ''));
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomUUID()}`,
      senderType: 'user',
      senderName: currentUser.name,
      content,
      attachments: attachments.length ? attachments : undefined,
      skillIds: options.skillIds?.length ? [...options.skillIds] : undefined,
      timestamp: new Date().toISOString()
    };

    // Add user message to thread
    setChatThreads(prev => prev.map(t => {
      if (t.id !== targetThreadId) return t;
      const msgs = t.messages || [];
      return {
        ...t,
        lastMessageSnippet: content,
        lastMessageAt: new Date().toISOString(),
        isFailed: false,
        messages: [...msgs, userMsg]
      };
    }));

    setChatMessages(prev => [...prev, userMsg]);

    // A client is talking to a person, not an agent. The message is delivered
    // to the project manager's queue and left there — no synthetic reply is
    // fabricated on the PM's behalf.
    if (role === 'client') {
      const pm = users.find(u => u.role === 'pm');
      setInbox(prev => [
        {
          id: `notif-${Date.now()}`,
          type: 'mention',
          title: `Message from ${currentUser.company || currentUser.name}`,
          message: content,
          read: false,
          audience: 'internal',
          forUserId: pm?.id,
          timestamp: new Date().toISOString(),
          entityType: 'issue',
          entityId: targetThreadId
        },
        ...prev
      ]);
      return;
    }

    setChatTypingByThread(prev => ({ ...prev, [targetThreadId!]: true }));

    /**
     * Who will answer is decided by the daemon, from the @mentions in this
     * message. The client does not guess.
     *
     * It used to. This defaulted to `agents[0]` and then reassigned on
     * keywords — the bare word "code", "bug", "test", "review" or "deploy"
     * anywhere in a message picked a different agent, by array position, with
     * comments naming agents ("Nyx", "Cipher") that are not in the roster. The
     * final message was then attributed to that guess rather than to the agent
     * that actually replied, so the name and avatar on a reply could belong to
     * someone who was never involved.
     *
     * `mentionedAgent` is only for the placeholder shown while waiting, and
     * only when the message names someone unambiguously. Everything after the
     * response comes from the response.
     */
    const mentionedAgent = [...content.matchAll(/@([a-zA-Z0-9_-]+)/g)]
      .map(match => {
        const token = match[1].toLowerCase();
        return agents.find(agent => {
          const name = agent.name.trim().toLowerCase();
          const compactName = name.replace(/\s+/g, '');
          const firstName = name.split(/\s+/)[0];
          const role = agent.role.trim().toLowerCase().replace(/\s+/g, '');
          return agent.id.toLowerCase() === token || compactName === token || firstName === token || role === token;
        });
      })
      .find((agent): agent is Agent => Boolean(agent));

    // Streaming placeholder
    const streamingMsgId = `msg-${Date.now() + 1}`;
    const placeholders = activeChatPlaceholders.current.get(targetThreadId) ?? new Set<string>();
    placeholders.add(streamingMsgId);
    activeChatPlaceholders.current.set(targetThreadId, placeholders);
    const streamingMsg: ChatMessage = {
      id: streamingMsgId,
      senderType: 'agent',
      agentId: mentionedAgent?.id,
      // Alpha answers anything that names no agent, so that is what the
      // placeholder says rather than borrowing an agent's name.
      senderName: mentionedAgent?.name ?? 'Alpha',
      senderAvatar: mentionedAgent?.avatar,
      content: 'Thinking...',
      timestamp: new Date().toISOString(),
      isStreaming: true,
      thinkingProcess: mentionedAgent
        ? `Analyzing prompt intent using ${mentionedAgent.modelName} on ${mentionedAgent.modelProvider}...`
        : 'Answering directly on the default runtime...'
    };

    setChatThreads(prev => prev.map(t => {
      if (t.id !== targetThreadId) return t;
      const msgs = t.messages || [];
      return {
        ...t,
        messages: [...msgs, streamingMsg]
      };
    }));
    setChatMessages(prev => [...prev, streamingMsg]);

    try {
      // Call backend Chat Service (executes real Claude / Gemini CLI)
      const res = await apiService.sendChatMessage({
        threadId: targetThreadId,
        content,
        senderName: currentUser.name,
        repository: repositories?.length === 1 ? repositories[0] : undefined,
        repositories,
        // A thread created in the same tick is not in `chatThreads` yet.
        projectId: options.projectId ?? chatThreads.find(thread => thread.id === targetThreadId)?.projectId,
        intent,
        issueId: options.issueId,
        approvalMode: options.approvalMode,
        buildDecision: options.buildDecision,
        clientMessageId: userMsg.id,
        attachmentIds: attachments.map(attachment => attachment.id),
        skillIds: options.skillIds
      });

      /**
       * One reply, or several.
       *
       * Naming several agents makes each one answer in turn, so the daemon
       * returns a list. `agentMessage` is the first of
       * them and is still sent for callers that expect exactly one; the
       * placeholder becomes that first reply and the rest are appended after
       * it, in the order the agents spoke.
       */
      if (activeWorkspaceRef.current !== sendWorkspaceId) return;
      const replies = (res.agentMessages?.length ? res.agentMessages : [res.agentMessage]).map(
        (reply: any, index: number): ChatMessage => ({
          // The first reply takes over the placeholder's id so it replaces it
          // in place; the others are new messages.
          id: index === 0 ? (reply.id || streamingMsgId) : reply.id,
          senderType: reply.senderType ?? 'agent',
          // From the daemon, which knows who actually replied. Taking this from
          // a client-side guess is how a reply ended up labelled with the wrong
          // agent's name and face.
          agentId: reply.agentId,
          senderName: reply.senderName ?? 'Alpha',
          senderAvatar: agents.find(a => a.id === reply.agentId)?.avatar,
          content: reply.content,
          timestamp: reply.timestamp || new Date().toISOString(),
          messageType: reply.messageType,
          orchestrationRunId: reply.orchestrationRunId,
          routeProposal: reply.routeProposal,
          // Without these the question card and the blocked-build actions never appeared for a fresh reply.
          decision: reply.decision,
          buildBlocker: reply.buildBlocker,
          isStreaming: false,
          thinkingProcess: reply.thinkingProcess,
          toolsExecuted: (reply.toolsExecuted || []).map((t: any) => ({
            name: t.toolName || t.name || 'tool',
            input: typeof t.parameters === 'object' ? JSON.stringify(t.parameters) : String(t.parameters || '{}'),
            output: t.output || 'Execution completed',
            durationMs: t.durationMs || 120
          }))
        })
      );

      setChatThreads(prev => prev.map(t => {
        if (t.id !== targetThreadId) return t;
        const msgs = t.messages || [];
        return {
          ...t,
          // The last speaker is what the thread list should preview.
          lastMessageSnippet: replies[replies.length - 1].content.slice(0, 60) + '...',
          messages: applyChatReplies(msgs, streamingMsgId, replies)
        };
      }));

      setChatMessages(prev => applyChatReplies(prev, streamingMsgId, replies));
    } catch (err: any) {
      if (activeWorkspaceRef.current !== sendWorkspaceId) return;
      console.warn('Chat message was not delivered:', err);

      /**
       * Say why the message was not delivered, rather than answering for it.
       *
       * This used to reply "[Agent · model]: I have received your request …
       * Backend connection established." — a fabricated success, in an agent's
       * voice, at the exact moment the backend could not be reached. Nothing
       * had been received and no connection was established.
       */
      const fallbackMsg: ChatMessage = {
        ...streamingMsg,
        senderType: 'system',
        senderName: 'Alpha',
        senderAvatar: undefined,
        // Unreachable, refused and failed messages each say which one it was.
        content: chatSendFailureText(err),
        isStreaming: false,
        thinkingProcess: undefined,
        toolsExecuted: []
      };

      setChatThreads(prev => prev.map(t => {
        if (t.id !== targetThreadId) return t;
        const msgs = t.messages || [];
        return {
          ...t,
          lastMessageSnippet: 'Could not reach the Alpha daemon.',
          messages: applyChatReplies(msgs, streamingMsgId, [fallbackMsg])
        };
      }));

      setChatMessages(prev => applyChatReplies(prev, streamingMsgId, [fallbackMsg]));
    } finally {
      const placeholders = activeChatPlaceholders.current.get(targetThreadId);
      placeholders?.delete(streamingMsgId);
      if (!placeholders?.size) activeChatPlaceholders.current.delete(targetThreadId);
      if (activeWorkspaceRef.current === sendWorkspaceId) setChatTypingByThread(prev => {
        if (!prev[targetThreadId!]) return prev;
        const next = { ...prev };
        delete next[targetThreadId!];
        return next;
      });
    }

  };

  const clearChat = (threadIdOverride?: string | null) => {
    if (!requireCapability('manage_chat')) return;
    const id = threadIdOverride ?? activeThreadId;
    if (!id) return;

    const previous = chatThreads.find(t => t.id === id)?.messages;
    setChatThreads(prev =>
      prev.map(t => (t.id === id ? { ...t, messages: [], lastMessageSnippet: '' } : t))
    );
    if (activeThreadId === id) setChatMessages([]);

    // Emptied on the daemon too, session rows included — a resumed CLI session
    // would otherwise answer from the history that was just cleared.
    persist(
      () => apiService.clearChatMessages(id),
      () => { loadedThreadsRef.current.delete(id); },
      msg => {
        setChatThreads(prev =>
          prev.map(t => (t.id === id ? { ...t, messages: previous } : t))
        );
        showToast('Conversation not cleared', msg, 'error');
      }
    );
  };

  // Settings
  const updateSettings = (updates: Partial<WorkspaceSettings>) => {
    if (!requireCapability('manage_settings')) return;
    setSettings(prev => ({ ...prev, ...updates }));
  };

  /* ---------------------------------------------------------------------
   * Identity & access
   * ------------------------------------------------------------------ */

  /**
   * The member directory is the source for other people in the workspace.
   * GitHub identity is the source for the current person. There is no static
   * persona roster to fall back to when either service is empty.
   */
  const users = useMemo<User[]>(() => {
    const members = workspaceMembers
      .filter(member => member.status === 'active')
      .map(member => ({
        id: member.userId,
        name: member.userId,
        role: member.role
      }));

    const login = identity?.login?.trim();
    if (login && !members.some(member => member.id.toLowerCase() === login.toLowerCase())) {
      members.unshift({
        id: login,
        name: identity?.name?.trim() || login,
        role
      });
    }
    return members;
  }, [identity, role, workspaceMembers]);

  const currentUser = useMemo<User>(() => {
    const login = identity?.login?.trim();
    const member = login
      ? users.find(user => user.id.toLowerCase() === login.toLowerCase())
      : undefined;
    if (member) {
      return {
        ...member,
        name: identity?.name?.trim() || member.name,
        role
      };
    }
    return {
      id: login ?? '',
      name: identity?.name?.trim() || login || 'Current user',
      role
    };
  }, [identity, role, users]);
  const visibleTabs = roleTabs;
  const can = (capability: Capability) => ROLE_CAPABILITIES[role].includes(capability);
  const requireCapability = (capability: Capability): boolean => {
    if (can(capability)) return true;
    showToast(
      'Permission required',
      `Your ${role} role cannot perform this action.`,
      'error'
    );
    return false;
  };

  /* ---------------------------------------------------------------------
   * Requirement documents
   *
   * Compilation is a deterministic template-fill for now, standing in for the
   * architect agent. Shape first, model later.
   * ------------------------------------------------------------------ */

  const inferBand = (capability: string): 'S' | 'M' | 'L' | 'XL' => {
    const text = capability.toLowerCase();
    if (/payment|deposit|booking|book one|real-?time|sync|availability|schedul/.test(text)) return 'L';
    if (/reminder|reschedul|cancel|dashboard|view of|console|report|search|history of/.test(text)) return 'M';
    if (/show|display|list|record|block|email|link/.test(text)) return 'S';
    return 'M';
  };

  const formaliseRequirement = (capability: string): string => {
    const trimmed = capability.trim().replace(/^let\s+/i, '').replace(/^(give|send|show|keep)\s+/i, '$1 ');
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1) + '.';
  };

  const draftCriteria = (capability: string): string[] => {
    const base = capability.toLowerCase();
    const criteria = [`${capability.charAt(0).toUpperCase() + capability.slice(1)} works end to end.`];
    if (/payment|deposit/.test(base)) criteria.push('A failed payment never consumes the reserved slot.');
    if (/reminder|email|text|sms/.test(base)) criteria.push('Delivery failures retry before staff are alerted.');
    if (/book|schedul|availab/.test(base)) criteria.push('Two concurrent attempts on the same slot cannot both succeed.');
    criteria.push('Behaviour is verified on a 360px viewport.');
    return criteria;
  };

  const submitIntake = (answers: IntakeAnswers): RequirementDoc | null => {
    if (!requireCapability('submit_intake')) return null;
    const seq = 1043 + requirementDocs.filter(d => d.track === 'project').length - 2;
    const identifier = `SPEC-${seq}`;

    const doc: RequirementDoc = {
      id: `doc-${Date.now()}`,
      identifier,
      title: answers.title || 'Untitled request',
      track: 'project',
      status: 'in_review',
      version: 1,
      clientId: currentUser.id,
      clientName: currentUser.name,
      company: currentUser.company,
      answers,
      problemStatement: answers.problem,
      goals: [answers.definitionOfDone, answers.successMeasure].filter(Boolean),
      functionalRequirements: answers.capabilities
        .filter(c => c.trim())
        .map((capability, i) => ({
          id: `fr-${Date.now()}-${i}`,
          clientWording: capability,
          requirement: formaliseRequirement(capability),
          band: inferBand(capability),
          acceptanceCriteria: draftCriteria(capability),
          included: true
        })),
      nonFunctionalRequirements: answers.concerns.filter(Boolean),
      constraints: [
        answers.targetDate ? `Target launch ${answers.targetDate}` : '',
        answers.integrations ? `Integrations: ${answers.integrations}` : ''
      ].filter(Boolean),
      outOfScope: answers.outOfScope ? [answers.outOfScope] : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setRequirementDocs(prev => [doc, ...prev]);

    setInbox(prev => [
      {
        id: `notif-${Date.now()}`,
        type: 'issue_assigned',
        title: `New request from ${doc.company || doc.clientName}`,
        message: `${identifier} — "${doc.title}". ${doc.functionalRequirements.length} requirements compiled. Awaiting PM review.`,
        read: false,
        audience: 'internal',
        timestamp: new Date().toISOString(),
        entityType: 'issue',
        entityId: doc.id,
        meta: { issueIdentifier: identifier }
      },
      ...prev
    ]);

    return doc;
  };

  const updateRequirementDoc = (id: string, updates: Partial<RequirementDoc>) => {
    if (!requireCapability('manage_documents')) return;
    setRequirementDocs(prev =>
      prev.map(d => (d.id === id ? { ...d, ...updates, updatedAt: new Date().toISOString() } : d))
    );
  };

  /** Include or exclude a requirement before the scope is approved. */
  const toggleRequirementIncluded = (docId: string, reqId: string) => {
    if (!requireCapability('manage_documents')) return;
    const doc = requirementDocs.find(d => d.id === docId);
    if (!doc) return;

    const nextDoc: RequirementDoc = {
      ...doc,
      functionalRequirements: doc.functionalRequirements.map(r =>
        r.id === reqId ? { ...r, included: !r.included } : r
      ),
      updatedAt: new Date().toISOString()
    };

    setRequirementDocs(prev => prev.map(d => (d.id === docId ? nextDoc : d)));
  };

  const sendDocToClient = (docId: string) => {
    if (!requireCapability('manage_documents')) return;
    updateRequirementDoc(docId, { status: 'awaiting_client' });

    const doc = requirementDocs.find(d => d.id === docId);
    setInbox(prev => [
      {
        id: `notif-${Date.now()}`,
        type: 'agent_approval',
        title: `Specification ready for your review`,
        message: `${doc?.identifier} — "${doc?.title}" is ready for review. Nothing is built until you approve.`,
        read: false,
        audience: 'client',
        clientId: doc?.clientId,
        timestamp: new Date().toISOString(),
        entityType: 'issue',
        entityId: docId,
        approvalStatus: 'pending',
        meta: { issueIdentifier: doc?.identifier }
      },
      ...prev
    ]);
  };

  /* ---------------------------------------------------------------------
   * The gate: approving the specification converts it into a project.
   * ------------------------------------------------------------------ */

  const approveScope = (docId: string): Project | undefined => {
    if (!requireCapability('approve_scope')) return undefined;
    const doc = requirementDocs.find(d => d.id === docId);
    if (!doc) return undefined;

    const included = doc.functionalRequirements.filter(r => r.included);
    const now = new Date().toISOString();
    const key = (doc.company || doc.title).slice(0, 3).toUpperCase();

    const milestones: Milestone[] = doc.goals.slice(0, 3).map((goal, i) => ({
      id: `m-${Date.now()}-${i}`,
      title: goal.length > 60 ? goal.slice(0, 57) + '…' : goal,
      targetDate: doc.answers.targetDate,
      completed: false
    }));

    const project: Project = {
      id: `proj-${Date.now()}`,
      name: doc.title,
      key,
      description: doc.problemStatement,
      color: '#6366f1',
      icon: '📁',
      status: 'planned',
      priority: doc.answers.urgency === 'none' ? 'medium' : doc.answers.urgency,
      startDate: now.slice(0, 10),
      targetDate: doc.answers.targetDate,
      leadType: 'member',
      leadName: users.find(u => u.role === 'pm')?.name,
      resources: [],
      totalIssues: included.length,
      completedIssues: 0,
      progressPercentage: 0,
      milestones,
      createdAt: now
    };

    // Requirements become issues; acceptance criteria become subtasks;
    // non-functional requirements become labels.
    const labels = doc.nonFunctionalRequirements
      .map(nfr => nfr.toLowerCase().split(/[\s,;]+/)[0].replace(/[^a-z]/g, ''))
      .filter(Boolean)
      .slice(0, 3);

    const newIssues: Issue[] = included.map((req, i) => ({
      id: `iss-${Date.now()}-${i}`,
      identifier: `${key}-${101 + i}`,
      title: req.clientWording,
      description: `${req.requirement}\n\nFrom ${doc.identifier} (approved rev ${doc.version}). Complexity band ${req.band}.`,
      status: 'backlog',
      priority: doc.answers.urgency === 'none' ? 'medium' : doc.answers.urgency,
      projectId: project.id,
      labels: [...labels, `band-${req.band.toLowerCase()}`],
      subtasks: req.acceptanceCriteria.map((c, ci) => ({
        id: `sub-${Date.now()}-${i}-${ci}`,
        title: c,
        completed: false
      })),
      comments: [],
      createdAt: now,
      updatedAt: now
    }));

    setProjects(prev => [project, ...prev]);
    setIssues(prev => [...newIssues, ...prev]);

    setRequirementDocs(prev =>
      prev.map(d =>
        d.id === docId
          ? { ...d, status: 'approved', projectId: project.id, approvedBy: currentUser.name, approvedAt: now, updatedAt: now }
          : d
      )
    );
    setInbox(prev => [
      {
        id: `notif-${Date.now()}`,
        type: 'agent_completed',
        title: `${doc.identifier} approved — project created`,
        message: `${doc.clientName} approved the specification. ${newIssues.length} tasks created in ${project.name}.`,
        read: false,
        audience: 'internal',
        timestamp: now,
        entityType: 'issue',
        entityId: project.id,
        meta: { issueIdentifier: doc.identifier }
      },
      ...prev
    ]);

    return project;
  };

  const requestScopeChanges = (docId: string, reason: string) => {
    if (!requireCapability('approve_scope')) {
      return;
    }
    setRequirementDocs(prev =>
      prev.map(d => d.id === docId ? { ...d, status: 'in_review', updatedAt: new Date().toISOString() } : d)
    );

    const doc = requirementDocs.find(d => d.id === docId);
    setInbox(prev => [
      {
        id: `notif-${Date.now()}`,
        type: 'agent_failed',
        title: `Changes requested on ${doc?.identifier}`,
        message: reason || 'The client requested changes before approving the specification.',
        read: false,
        audience: 'internal',
        timestamp: new Date().toISOString(),
        entityType: 'issue',
        entityId: docId,
        meta: { issueIdentifier: doc?.identifier }
      },
      ...prev
    ]);
  };

  /* =====================================================================
   * Scoping layer
   *
   * Navigation gating alone is not access control: a hidden tab still leaves
   * the data reachable through search, a persisted tab, or a sibling view.
   * Everything below narrows each collection to what the current role is
   * entitled to, and these are the values the provider publishes.
   * ================================================================== */

  /** Projects this role may know exist at all. The API filters this catalogue
   * server-side; the PM check here also protects a stale/offline cache from
   * briefly reintroducing unattributed or non-PM-owned rows. */
  const scopedProjects = useMemo(() => {
    if (role === 'client') {
      const mine = requirementDocs
        .filter(d => d.clientId === currentUser.id && d.projectId)
        .map(d => d.projectId);
      return projects.filter(p => mine.includes(p.id));
    }
    const activePmLogins = new Set(
      users
        .filter(user => user.role === 'pm')
        .map(user => user.id.trim().toLowerCase())
        .filter(Boolean)
    );
    return projects.filter(project => {
      const creator = project.createdBy?.trim().toLowerCase();
      return Boolean(creator && activePmLogins.has(creator));
    });
  }, [projects, requirementDocs, role, currentUser, users]);

  /** Archived projects leave every list and board; the Projects page lists them on request. */
  const activeProjects = useMemo(() => scopedProjects.filter(project => !project.archivedAt), [scopedProjects]);
  const archivedProjects = useMemo(() => scopedProjects.filter(project => project.archivedAt), [scopedProjects]);
  const archivedProjectIds = useMemo(() => new Set(archivedProjects.map(project => project.id)), [archivedProjects]);

  /** The projects this person may work in, as the server marks them
   * (`assigned`): every PM-owned project for the workspace's team, and only
   * assigned ones for a client. */
  const assignedProjectIds = useMemo(
    () => new Set(activeProjects.filter(project => project.assigned !== false).map(project => project.id)),
    [activeProjects]
  );

  /** Clients never see internal issues; developers see issues in assigned projects. */
  const scopedIssues = useMemo(() => {
    // Archived tasks are off every board; Archived loads them on request.
    // So are the tasks of an archived project.
    const onBoard = issues.filter(issue => !issue.archivedAt && !archivedProjectIds.has(issue.projectId));
    if (role === 'admin') return onBoard;
    if (role === 'client') return [];
    return onBoard.filter(issue => assignedProjectIds.has(issue.projectId));
  }, [issues, assignedProjectIds, archivedProjectIds, role]);

  /** Specifications: a client sees only their own; staff see their projects'. */
  const scopedDocs = useMemo(() => {
    if (role === 'admin') return requirementDocs;
    if (role === 'client') return requirementDocs.filter(d => d.clientId === currentUser.id);
    return requirementDocs.filter(d => !d.projectId || assignedProjectIds.has(d.projectId));
  }, [requirementDocs, assignedProjectIds, role, currentUser]);

  /** Agents are catalog entries: clients cannot see them; developers can browse them. */
  const scopedAgents = useMemo(() => {
    if (role === 'client') return [];
    return agents;
  }, [agents, role]);

  const scopedDeployments = useMemo(() => {
    if (role === 'admin') return deployments;
    if (role === 'client') return [];
    return deployments.filter(d => assignedProjectIds.has(d.projectId));
  }, [deployments, assignedProjectIds, role]);

  /**
   * Notifications carry an explicit audience. Anything unlabelled is treated
   * as internal, so a new notification added later fails closed rather than
   * leaking to a client.
   */
  const scopedInbox = useMemo(() => {
    if (role === 'client') {
      return inbox.filter(
        n => n.audience === 'client' && (!n.clientId || n.clientId === currentUser.id)
      );
    }
    const internal = inbox.filter(n => n.audience !== 'client');
    if (role === 'admin' || role === 'pm') return internal;
    return internal.filter(n => !n.forUserId || n.forUserId === currentUser.id);
  }, [inbox, role, currentUser]);

  /** Clients talk to their project manager; staff talk to agents. */
  const scopedChatThreads = useMemo(() => {
    if (role === 'client') {
      return chatThreads.filter(
        t => t.audience === 'client' && (!t.clientId || t.clientId === currentUser.id)
      );
    }
    return chatThreads.filter(t => t.audience !== 'client');
  }, [chatThreads, role, currentUser]);

  const canOpenProjectChat = can('manage_chat') && visibleTabs.includes('chat') && !workspaceLoading && !workspaceSwitching;
  const navigateToChatThread = (id: string) => {
    const target = chatTabForThread(tabs, currentTab, id);
    if (target.view !== 'chat' || target.sessionState?.['chat.history'] || target.sessionState?.activeThreadId !== id) {
      setTabs(previous => previous.map(tab => tab.id === target.id
        ? { ...tab, view: 'chat', sessionState: { ...tab.sessionState, activeThreadId: id, 'chat.history': false } }
        : tab));
    }
    setActiveTabId(target.id);
  };
  const openChatThread = (id: string) => {
    if (!canOpenProjectChat || !scopedChatThreads.some(thread => thread.id === id)) return;
    navigateToChatThread(id);
  };
  /** Refreshes the private build conversation list before navigating to a just-created thread. */
  const ensureBuildChatThreads = async (id: string, fallback: Pick<ChatThread, 'title' | 'projectId'> | undefined, workspaceId: string): Promise<ChatThread[] | undefined> => {
    if (chatThreadsRef.current.some(thread => thread.id === id)) return chatThreadsRef.current;
    let threads: ChatThread[];
    try {
      threads = await apiService.getChatThreads();
    } catch (error) {
      if (activeWorkspaceRef.current === workspaceId) {
        setChatThreadsError(describeChatLoadError(error));
        setChatThreadsLoadState(chatThreadsRef.current.length ? 'stale' : 'error');
      }
      if (!fallback) return undefined;
      threads = chatThreadsRef.current;
    }
    if (activeWorkspaceRef.current !== workspaceId || !canOpenProjectChat) return undefined;
    if (!threads.some(thread => thread.id === id) && fallback) {
      threads = [{
        id,
        title: fallback.title,
        projectId: fallback.projectId,
        agentIds: [],
        audience: 'internal',
        lastMessageAt: new Date().toISOString(),
        lastMessageSnippet: 'Build conversation',
        pinned: false,
        iconType: 'asterisk',
        messages: []
      }, ...threads];
    }
    applyChatThreadsSnapshot(threads);
    return threads;
  };
  const canViewChatThread = (thread: ChatThread | undefined): boolean => {
    if (!thread) return false;
    if (role === 'client') return thread.audience === 'client' && (!thread.clientId || thread.clientId === currentUser.id);
    return thread.audience !== 'client';
  };
  const openChatThreadWhenReady = async (id: string, fallback?: Pick<ChatThread, 'title' | 'projectId'>): Promise<boolean> => {
    if (!canOpenProjectChat || !id) return false;
    const workspaceId = activeWorkspaceRef.current;
    if (!workspaceId) return false;
    const threads = await ensureBuildChatThreads(id, fallback, workspaceId);
    if (!threads || !canOpenProjectChat || !canViewChatThread(threads.find(thread => thread.id === id))) return false;
    navigateToChatThread(id);
    return true;
  };
  const openChatDraft = (projectId?: string) => {
    if (!canOpenProjectChat) return;
    openNewTab('chat', {
      'chat.session.draft.projectId': projectId ?? '',
      'chat.session.draft.approvalMode': 'ask',
    });
  };
  const openChatHistory = (projectId?: string) => {
    if (!canOpenProjectChat) return;
    const existing = tabs.find(tab => tab.view === 'chat' && tab.sessionState?.['chat.history'] === true);
    if (existing) {
      setTabSessionState(existing.id, 'chat.history.project', projectId ?? '');
      setTabSessionState(existing.id, 'chat.history.query', '');
      setTabSessionState(existing.id, 'chat.history.page', 0);
      setActiveTabId(existing.id);
    } else openNewTab('chat', { 'chat.history': true, 'chat.history.project': projectId ?? '' });
  };

  /** Analytics is operational only; clients do not receive internal run data. */
  const scopedAnalytics = useMemo<AnalyticsData>(() => {
    if (role === 'admin' || role === 'pm') return analytics;
    if (role === 'client') {
      return { ...analytics, agentBreakdown: [], modelBreakdown: [], runTimeline: [] };
    }
    // A dev sees the activity of their own agents, not the whole workspace.
    const mine = scopedAgents.map(a => a.id);
    return {
      ...analytics,
      agentBreakdown: analytics.agentBreakdown.filter(b => mine.includes(b.agentId)),
      modelBreakdown: []
    };
  }, [analytics, role, scopedAgents]);

  /** Secrets are admin-only. Everyone else gets the shape with nothing in it. */
  const scopedSettings = useMemo<WorkspaceSettings>(() => {
    if (role === 'admin') return settings;
    return {
      ...settings,
      apiKeys: { openai: '', anthropic: '', gemini: '', groq: '', huggingface: '' }
    };
  }, [settings, role]);

  const unreadInboxCountScoped = scopedInbox.filter(n => !n.read).length;

  return (
    <AppContext.Provider value={{
      serverStatus,
      activeTab,
      setActiveTab,
      tabs,
      activeTabId,
      setActiveTabId,
      openNewTab,
      openChatThread,
      openChatThreadWhenReady,
      openChatDraft,
      openChatHistory,
      closeTab,
      isActiveTab: true,
      setTabView,
      setTabSessionState,
      commandPaletteOpen,
      setCommandPaletteOpen,
      notificationPanelOpen,
      setNotificationPanelOpen,
      issues: scopedIssues,
      createIssue,
      updateIssueStatus,
      updateIssue,
      applySavedIssue,
      deleteIssue,
      archiveIssue,
      restoreIssue,
      runAgentOnIssue,
      prototypeRuns,
      runSetupIssueId,
      runSetupAgentId,
      runPlanDrafts,
      saveRunPlanDraft,
      clearRunPlanDraft,
      closeRunSetup,
      startPrototypeRun,
      cancelPrototypeRun,
      retryPrototypeRun,
      loadRunDetail,
      projects: activeProjects,
      archivedProjects,
      createProject,
      updateProject,
      deleteProject,
      archiveProject,
      restoreProject,
      agents: scopedAgents,
      createAgent,
    importAgent,
      updateAgent,
      setAgentSharing,
      addIssueComment,
      duplicateAgent,
      archiveAgent,
      restoreAgent,
      deleteAgent,
      bulkUpdateAgents,
      bulkArchiveAgents,
      squadRuns,
      startIssueBuild,
      identity,
      identityStatus,
      localMode,
      continueInLocalMode: () => setLocalMode(true),
      lastSyncedAt,
      syncing,
      syncBoard,
      refreshBoardState,
      refreshIdentity: async () => {
        // A retry from the unreachable screen shows progress; a refresh after
        // a team change must not blank a workspace that is already showing.
        setIdentityStatus(prev => (prev === 'ready' ? prev : 'loading'));
        try {
          // Re-read, not the cache: this runs after someone signs in or joins a team.
          const next = await apiService.getIdentity(true);
          setIdentity(next);
          setIdentityStatus('ready');
          if (next.github === 'ok') {
            setLocalMode(false);
            void retryChatThreads();
          }
        } catch {
          // An unreachable daemon leaves the last answer standing.
          setIdentityStatus(prev => (prev === 'ready' ? prev : 'unreachable'));
        }
      },
      runtimes,
      isScanningRuntimes,
      scanLocalRuntimes,
      setDefaultRuntime,
      skills,
      toggleSkill,
      isScanningSkills,
      scanInstalledSkills,
      deployments: scopedDeployments,
      triggerDeployment,
      inbox: scopedInbox,
      unreadInboxCount: unreadInboxCountScoped,
      markNotificationRead,
      markAllNotificationsRead,
      archiveNotification,
      handleApproval,
      analytics: scopedAnalytics,
      chatThreads: scopedChatThreads,
      chatThreadsLoadState,
      chatThreadsError,
      retryChatThreads,
      activeThreadId,
      transcriptState: threadId => loadedThreadsRef.current.has(threadId) ? 'ready' : failedTranscripts[threadId] ? 'error' : 'loading',
      loadTranscript,
      setActiveThreadId,
      createNewThread,
      setThreadProject,
      renameThread,
      refreshChatThread,
      deleteThread,
      chatMessages,
      isAgentTyping,
      chatTypingByThread,
      activeChatAgentId,
      setActiveChatAgentId,
      sendChatMessage,
      clearChat,
      settings: scopedSettings,
      updateSettings,
      toasts,
      showToast,
      dismissToast,
      currentUser,
      users,
      role,
      can,
      visibleTabs,
      workspaces,
      activeWorkspaceId,
      activeWorkspace,
      workspaceLoading,
      workspaceSwitching,
      switchWorkspace,
      createWorkspace,
      refreshWorkspaces,
      requirementDocs: scopedDocs,
      submitIntake,
      updateRequirementDoc,
      toggleRequirementIncluded,
      sendDocToClient,
      approveScope,
      requestScopeChanges,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  const tabSession = useContext(TabSessionContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }

  if (!tabSession) return context;
  const tab = context.tabs.find(item => item.id === tabSession.tabId);
  if (!tab) return context;

  const visibleView = context.visibleTabs.includes(tab.view) ? tab.view : context.visibleTabs[0];
  const sessionState = tab.sessionState ?? {};
  const selectedThread = sessionState.activeThreadId;
  // No selected conversation means a fresh chat: nothing is created until the first message is sent.
  const activeThreadId = typeof selectedThread === 'string'
    && context.chatThreads.some(thread => thread.id === selectedThread)
    ? selectedThread
    : null;
  const setSessionValue = (key: string, value: unknown) =>
    context.setTabSessionState(tab.id, key, value);
  const createScopedThread = (title?: string, projectId?: string) => {
    const id = context.createNewThread(title, projectId);
    if (id) setSessionValue('activeThreadId', id);
    return id;
  };

  return {
    ...context,
    activeTab: visibleView,
    activeTabId: tab.id,
    activeThreadId,
    isActiveTab: context.activeTabId === tab.id,
    setActiveTab: (view: NavigationTab) => context.setTabView(tab.id, view),
    runSetupIssueId: typeof sessionState.runSetupIssueId === 'string' ? sessionState.runSetupIssueId : null,
    runSetupAgentId: typeof sessionState.runSetupAgentId === 'string' ? sessionState.runSetupAgentId : null,
    runAgentOnIssue: (issueId: string, agentId?: string) => {
      context.runAgentOnIssue(issueId, agentId);
      const targetIssue = context.issues.find(issue => issue.id === issueId);
      const alreadyRunning = context.prototypeRuns.some(run =>
        run.issueId === issueId && ['queued', 'running', 'awaiting_approval', 'validating'].includes(run.status)
      );
      if (targetIssue && context.can('run_agents') && !alreadyRunning) {
        const chosenAgentId = agentId || context.runPlanDrafts[issueId]?.agentId || targetIssue.assignedAgentId || context.agents[0]?.id;
        setSessionValue('runSetupIssueId', issueId);
        setSessionValue('runSetupAgentId', chosenAgentId ?? null);
      }
    },
    closeRunSetup: () => {
      context.closeRunSetup();
      setSessionValue('runSetupIssueId', null);
      setSessionValue('runSetupAgentId', null);
    },
    startPrototypeRun: (issueId: string, agentId: string, plan: string[], scenario: PrototypeRun['scenario']) => {
      const run = context.startPrototypeRun(issueId, agentId, plan, scenario);
      if (run) {
        setSessionValue('runSetupIssueId', null);
        setSessionValue('runSetupAgentId', null);
      }
      return run;
    },
    setActiveThreadId: (id: string | null) => {
      context.setActiveThreadId(id);
      setSessionValue('activeThreadId', id);
    },
    createNewThread: createScopedThread,
    sendChatMessage: async (content: string, threadIdOverride?: string | null, repositories?: string[], intent?: ChatIntent, attachments?: ChatAttachmentReference[], options?: ChatSendOptions) => {
      // The fresh-chat screen creates the conversation (with its project) and passes its id here.
      let threadId = threadIdOverride ?? activeThreadId;
      if (!threadId) threadId = createScopedThread(content.slice(0, 32) + (content.length > 32 ? '...' : ''));
      if (threadId) await context.sendChatMessage(content, threadId, repositories, intent, attachments, options);
    },
    // Board builds are followed on the task card, so starting one no longer switches tabs.
    startIssueBuild: (issueId: string, planChanges?: string) => context.startIssueBuild(issueId, planChanges),
    clearChat: () => context.clearChat(activeThreadId),
    chatMessages: activeThreadId
      ? context.chatThreads.find(thread => thread.id === activeThreadId)?.messages ?? []
      : [],
    isAgentTyping: activeThreadId ? Boolean(context.chatTypingByThread[activeThreadId]) : false,
    activeChatAgentId: typeof sessionState.activeChatAgentId === 'string' ? sessionState.activeChatAgentId : null,
    setActiveChatAgentId: (id: string | null) => setSessionValue('activeChatAgentId', id)
  };
};

export function useTabSessionState<T>(
  key: string,
  initialValue: T | (() => T)
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const app = useApp();
  const tabSession = useContext(TabSessionContext);
  const tabId = tabSession?.tabId ?? app.activeTabId;
  const tab = app.tabs.find(item => item.id === tabId);
  const hasStoredValue = Boolean(tab?.sessionState && Object.prototype.hasOwnProperty.call(tab.sessionState, key));
  const fallback = typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue;
  const storedValue = hasStoredValue ? tab!.sessionState![key] as unknown : undefined;
  const isArrayState = Array.isArray(fallback);
  // Saved tabs can outlive UI versions. Keep stale/malformed array values from
  // reaching consumers that use array methods such as filter() and includes().
  const value = hasStoredValue
    ? (isArrayState && !Array.isArray(storedValue) ? fallback : storedValue as T)
    : fallback;

  // The latest default, for updates to a value this tab has never saved.
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  const setValue = useCallback<React.Dispatch<React.SetStateAction<T>>>(next => {
    app.setTabSessionState(tabId, key, (current: unknown) => {
      if (typeof next !== 'function') return next;
      /*
       * An update function gets what the component is showing. A key this tab
       * never saved reads as the default above, so the update starts from that
       * default too. Passing undefined instead crashed object updates such as
       * { ...prev, [section]: !prev[section] } the first time they ran.
       */
      const previous = current === undefined
        ? fallbackRef.current
        : isArrayState && !Array.isArray(current) ? [] as T : current as T;
      return (next as (previous: T) => T)(previous);
    });
  }, [app.setTabSessionState, isArrayState, key, tabId]);

  return [value, setValue];
}
