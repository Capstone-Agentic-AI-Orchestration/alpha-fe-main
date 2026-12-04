import React, { useState, useRef, useEffect } from 'react';
import { apiService, parseApiError, scaffoldedRepositories, type GitHubOrgMembership } from '@/shared/services/apiService';
import { orgBlocksRepoCreation } from './orgRepoPolicy';
import {
  HostingStatus,
  ProjectResource,
  ScaffoldBackendStack,
  ScaffoldFrontendStack,
  ScaffoldOptions,
  ScaffoldRepoResult,
  ScaffoldRequest,
  ScaffoldStack,
  ScaffoldStackOption,
  ScaffoldStyling
} from '@/shared/types';
import { useApp } from '@/app/AppContext';
import { aiFeaturesEnabled } from '@/config/features';
import { GitBranch, Folder, FolderOpen, Network, Plus, Trash2, Unlink } from 'lucide-react';
import { CheckoutSummary, RepoCheckoutLine, useRepositoryCheckouts } from './ProjectWorkspaceCard';
import { ScaffoldResultCard } from './ScaffoldResultCard';
import { DeleteRepositoryConfirm, repoNameWithOwner } from './DeleteRepositoryConfirm';
import type { RepoDeletionResult } from '@/shared/types';
import { ArchitectureDiagramModal } from './repository/ArchitectureDiagramModal';
import { newMonorepoApps } from './monorepoApps';

type RepoShape = 'standalone' | 'paired' | 'monorepo';

const selectClass =
  'bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50';

/**
 * One stack choice. A choice with a single possible value is shown as a label,
 * not a select -- the monorepo is React with the Node.js API, and a dropdown
 * holding one item only suggests there were others.
 */
const StackChoice: React.FC<{
  id: string;
  label: string;
  options: readonly ScaffoldStackOption[];
  value: string;
  onChange: (value: ScaffoldStack) => void;
  disabled: boolean;
}> = ({ id, label, options, value, onChange, disabled }) => (
  <>
    <label htmlFor={id} className="text-[11px] text-content-muted flex-shrink-0">
      {label}
    </label>
    {options.length === 1 ? (
      <span id={id} className="bg-surface border border-divider rounded-xl px-2.5 py-1.5 text-xs text-content-secondary">
        {options[0].label}
      </span>
    ) : (
      <select id={id} value={value} onChange={e => onChange(e.target.value as ScaffoldStack)} disabled={disabled} className={selectClass}>
        {options.map(option => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    )}
  </>
);

/** Whether the server can create a monorepo, and why not. `undefined` options: still asking, so no reason yet. */
export function monorepoAvailability(options: ScaffoldOptions | null | undefined): { available: boolean; reason: string | null } {
  if (options === undefined) return { available: false, reason: null };
  if (options === null) return { available: false, reason: 'This Alpha server cannot create monorepos yet.' };
  if (options.monorepo.frontend.length && options.monorepo.backend.length) return { available: true, reason: null };
  return { available: false, reason: options.error ?? 'The CI templates for a monorepo are not available.' };
}

export interface ChosenStacks {
  single: ScaffoldStack;
  frontend: ScaffoldFrontendStack;
  backend: ScaffoldBackendStack;
  monoFrontend: ScaffoldFrontendStack;
  monoBackend: ScaffoldBackendStack;
}

export function scaffoldRequestFor(
  shape: RepoShape,
  base: Omit<ScaffoldRequest, 'shape' | 'stack' | 'frontendStack' | 'backendStack'>,
  stacks: ChosenStacks
): ScaffoldRequest {
  if (shape === 'paired') return { ...base, shape, frontendStack: stacks.frontend, backendStack: stacks.backend };
  if (shape === 'monorepo') return { ...base, shape, frontendStack: stacks.monoFrontend, backendStack: stacks.monoBackend };
  return { ...base, shape: 'standalone', stack: stacks.single };
}

/** Whether to offer a Styling choice: the server knows it, and the new code includes a frontend. */
export function offersStyling(options: ScaffoldOptions | null | undefined, shape: RepoShape, single: ScaffoldStack): boolean {
  const createsFrontend = shape !== 'standalone' || single === 'react' || single === 'nextjs';
  return Boolean(options?.stylings?.length) && createsFrontend;
}

/** What a new resource records about its code: a stack, or a monorepo's apps. */
export function createdStackFields(shape: RepoShape, stacks: ChosenStacks, pairedStack: ScaffoldStack): Pick<ProjectResource, 'stack' | 'apps'> {
  if (shape === 'monorepo') return { apps: newMonorepoApps(stacks.monoFrontend, stacks.monoBackend) };
  return { stack: shape === 'paired' ? pairedStack : stacks.single };
}

/** Every hosting status a created repository reports: its own, or one per monorepo app. */
function hostingsOf(repo: ScaffoldRepoResult | undefined): HostingStatus[] {
  if (repo?.apps?.length) return repo.apps.flatMap(app => (app.hosting ? [app.hosting] : []));
  return repo?.hosting ? [repo.hosting] : [];
}

const HOSTING_HELP: Record<RepoShape, string> = {
  standalone:
    'Alpha sets up Render for backends or Vercel for frontends. React and Next.js show a live page; backend repositories show a health check. Paired repositories are connected automatically.',
  paired:
    'Alpha sets up Render for backends or Vercel for frontends. React and Next.js show a live page; backend repositories show a health check. Paired repositories are connected automatically.',
  monorepo: 'Alpha hosts the backend on Render from apps/api and the frontend on Vercel from apps/web, and connects the two.'
};

const SHAPES: ReadonlyArray<{ value: RepoShape; label: string }> = [
  { value: 'standalone', label: 'Single repository' },
  { value: 'paired', label: 'Frontend + backend (paired)' },
  { value: 'monorepo', label: 'Monorepo' }
];

/** Shape first: it decides what the name means and which stacks apply. */
export const ShapePicker: React.FC<{
  name: string;
  value: RepoShape;
  onChange: (shape: RepoShape) => void;
  disabled: boolean;
  monorepo: { available: boolean; reason: string | null };
}> = ({ name, value, onChange, disabled, monorepo }) => (
  <fieldset disabled={disabled}>
    <legend className="text-[11px] text-content-muted mb-1.5">Repository shape</legend>
    <div className="grid grid-cols-3 gap-1 rounded-xl border border-divider bg-surface p-0.5">
      {SHAPES.map(option => {
        const unavailable = option.value === 'monorepo' && !monorepo.available;
        return (
          <label
            key={option.value}
            className={`relative ${unavailable ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
            title={unavailable ? monorepo.reason ?? undefined : undefined}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              disabled={unavailable}
              className="peer sr-only"
            />
            <span className="flex h-full min-h-9 items-center justify-center rounded-lg px-1.5 py-1.5 text-center text-xs leading-tight text-content-secondary transition-colors hover:text-content peer-checked:bg-selected peer-checked:font-medium peer-checked:text-selected-content peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand-400">
              {option.label}
            </span>
          </label>
        );
      })}
    </div>
    {monorepo.reason && <p className="mt-2 text-xs text-content-muted">{monorepo.reason}</p>}
  </fieldset>
);

/** Where a monorepo's two apps will live. */
const MonorepoHint: React.FC<{ id: string; name: string }> = ({ id, name }) => (
  <p id={id} className="text-[11px] text-content-muted">
    Creates <code className="font-mono text-content-secondary">{name}</code> with the frontend in{' '}
    <code className="font-mono text-content-secondary">apps/web</code> and the backend in{' '}
    <code className="font-mono text-content-secondary">apps/api</code>.
  </p>
);

/** A toast title that says what went wrong; the API's own sentence goes underneath. */
function scaffoldFailureTitle(status: number | null): string {
  switch (status) {
    case 400: return 'Check the repository details';
    case 403: return 'No permission to create repositories';
    case 409: return 'That repository name is taken';
    case 502: return 'CI template unreachable';
    default: return 'Repository not created';
  }
}

interface ProjectResourcesPanelProps {
  /** Owning project. Repositories are scaffolded against it, never standalone. */
  projectId: string;
  resources: ProjectResource[];
  onChange: (next: ProjectResource[]) => void;
  /**
   * Organization this project creates repositories under. Once set it is fixed:
   * every repository in a project belongs to the same org, so the picker becomes
   * a label rather than a choice.
   */
  githubOrg?: string;
  /** Fires the first time an organization is chosen, so the project can store it. */
  onOrgChange?: (org: string) => void;
  /**
   * `full` shows the permitted create-repo and attach forms; `inline` renders
   * only the list of what is already attached, for places too narrow to hold a
   * form.
   */
  variant?: 'full' | 'inline';
  /** Render the resource list without exposing write controls. */
  readOnly?: boolean;
  /**
   * Allow a new GitHub repository to be provisioned for this project.
   * Attaching an existing repository or local folder is a separate action and
   * remains available to callers that can edit project resources.
   */
  canCreateRepository?: boolean;
  /** Called after provisioning so the project can open the new repository's hosting settings. */
  onRepositoryCreated?: (repositories: string[], hostingRepository: string) => void;
  /** Lets an owning modal prevent dismissal while GitHub is creating a repo. */
  onProvisioningChange?: (busy: boolean) => void;
}

/**
 * Attach repositories and local directories to a project.
 *
 * This lived inside the create-project wizard, which meant the only moment you
 * could attach a repo was before the project existed — and the "Create" button
 * below calls GitHub for real, so abandoning that dialog left a live repository
 * with nothing pointing at it. It belongs on the project instead.
 */
export const ProjectResourcesPanel: React.FC<ProjectResourcesPanelProps> = ({
  projectId,
  resources,
  onChange,
  githubOrg,
  onOrgChange,
  variant = 'full',
  readOnly = false,
  canCreateRepository = true,
  onRepositoryCreated,
  onProvisioningChange
}) => {
  const isFull = variant === 'full';
  const { showToast, can, role } = useApp();
  // Attaching working copies is agent setup, hidden for roles without AI features (config/features.ts).
  const showAgentSetup = aiFeaturesEnabled(role);
  const canBind = can('bind_workspace');
  const [architectureRepo, setArchitectureRepo] = useState<string | null>(null);
  // Re-read whenever the repositories change: one created, attached or deleted.
  const repoKey = resources
    .filter(r => r.type === 'github_repo')
    .map(r => r.pathOrUrl)
    .join('|');
  const checkouts = useRepositoryCheckouts(projectId, repoKey);

  /* -------------------------------------------------------------------------
   * Create a GitHub repository for this project.
   *
   * Runs through the daemon, which shells out to `gh` as whoever is signed in
   * on this machine. Alpha never handles a GitHub token — same ambient-auth
   * model as the agent CLIs.
   * ---------------------------------------------------------------------- */
  const [ghAuth, setGhAuth] = useState<{ authenticated: boolean; username?: string } | null>(null);
  const [ghRepoName, setGhRepoName] = useState('');
  const [ghVisibility, setGhVisibility] = useState<'private' | 'public'>('private');
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);

  // Repository owner. Organizations only — Alpha creates no personal repos, so
  // there is no empty "personal" option here and the daemon rejects a request
  // without an org regardless of what this form sends.
  const [ghOrgs, setGhOrgs] = useState<GitHubOrgMembership[]>([]);
  const [ghOwner, setGhOwner] = useState(githubOrg ?? '');
  // New repositories default to a user-facing app so automatic hosting yields
  // a page preview immediately. Backend-only projects remain an explicit choice.
  const [ghStack, setGhStack] = useState<ScaffoldStack>('react');
  const [ghShape, setGhShape] = useState<RepoShape>('standalone');
  const [ghFrontendStack, setGhFrontendStack] = useState<ScaffoldFrontendStack>('react');
  const [ghBackendStack, setGhBackendStack] = useState<ScaffoldBackendStack>('nodejs');
  const [ghDeploy, setGhDeploy] = useState(true);
  const [ghStyling, setGhStyling] = useState<ScaffoldStyling>('tailwind');
  /** What the last create made, kept until dismissed: it lists what is still to set up. */
  const [ghResults, setGhResults] = useState<ScaffoldRepoResult[]>([]);
  const isPaired = ghShape === 'paired';
  const isMonorepo = ghShape === 'monorepo';
  /**
   * What the server can create, read from the workflow library it uses:
   * undefined until answered, null when the server predates the question.
   */
  const [ghOptions, setGhOptions] = useState<ScaffoldOptions | null | undefined>(undefined);
  const monorepo = monorepoAvailability(ghOptions);
  const [ghMonoFrontend, setGhMonoFrontend] = useState<ScaffoldFrontendStack>('react');
  const [ghMonoBackend, setGhMonoBackend] = useState<ScaffoldBackendStack>('nodejs');
  const stacks: ChosenStacks = {
    single: ghStack,
    frontend: ghFrontendStack,
    backend: ghBackendStack,
    monoFrontend: ghMonoFrontend,
    monoBackend: ghMonoBackend
  };
  const stylings = ghOptions?.stylings ?? [];
  const offerStyling = offersStyling(ghOptions, ghShape, ghStack);

  // Once the project has an org, it is settled for every repository in it.
  const orgLocked = Boolean(githubOrg);
  const effectiveOrg = githubOrg ?? ghOwner;

  const showMemberWarning = orgBlocksRepoCreation(ghOrgs.find(o => o.login === effectiveOrg));

  useEffect(() => {
    // The inline variant has no create form, so it also skips the two auth
    // round-trips — those used to fire on every project you opened.
    if (!isFull || readOnly || !canCreateRepository) return;
    apiService.checkGitHubAuth().then(setGhAuth).catch(() => setGhAuth({ authenticated: false }));
    // Orgs are a separate call so a missing read:org scope degrades to
    // "personal only" instead of breaking the whole panel.
    apiService.listGitHubOrgs().then(setGhOrgs).catch(() => setGhOrgs([]));
    apiService.getScaffoldOptions().then(options => {
      setGhOptions(options);
      // Start on what the server offers, so a request can never name a stack it refuses.
      const [web] = options.monorepo.frontend;
      const [api] = options.monorepo.backend;
      if (web) setGhMonoFrontend(web.id as ScaffoldFrontendStack);
      if (api) setGhMonoBackend(api.id as ScaffoldBackendStack);
    }).catch(() => setGhOptions(null));
  }, [isFull, readOnly, canCreateRepository]);

  const handleCreateRepo = async () => {
    if (readOnly || !canCreateRepository) return;
    // Lowercase: the frontend's Vercel project takes this name, and Vercel refuses uppercase.
    const repoName = ghRepoName.trim().toLowerCase();
    if (!repoName) return;

    const org = effectiveOrg.trim();
    if (!org) {
      setGhError('Choose an organization first. Alpha does not create personal repositories.');
      return;
    }

    setGhBusy(true);
    onProvisioningChange?.(true);
    setGhError(null);
    try {
      const base = { projectId, repoName, org, visibility: ghVisibility, deploy: ghDeploy, ...(offerStyling ? { styling: ghStyling } : {}) };
      const created = scaffoldedRepositories(await apiService.scaffoldGitHubRepo(scaffoldRequestFor(ghShape, base, stacks)));

      const stamp = Date.now();
      onChange([
        ...resources,
        ...created.map((repo, index): ProjectResource => ({
          id: `res-${stamp}-${index}`,
          type: 'github_repo',
          name: repo.nameWithOwner,
          pathOrUrl: repo.url,
          // Work lands on dev; uat and main only move by promotion.
          branchOrMachine: 'dev',
          // A monorepo has a stack per app rather than one for the repository.
          ...createdStackFields(ghShape, stacks, pairedStack(repo, index)),
          shape: ghShape,
          // Alpha pushed from this directory, so it is already a working copy —
          // nothing needs cloning for a repository created here.
          localPath: repo.localPath
        }))
      ]);

      // First repository settles the organization for the whole project.
      if (!orgLocked) onOrgChange?.(org);
      setGhRepoName('');
      setGhResults(created);
      const hostingRepo = isPaired
        ? created.find((repo, index) => ['react', 'nextjs'].includes(pairedStack(repo, index))) ?? created[1] ?? created[0]
        : created[0];
      if (hostingRepo) {
        onRepositoryCreated?.(created.map(repo => repo.nameWithOwner), hostingRepo.nameWithOwner);
      }
      // A monorepo reports hosting per app; any app that needs attention is the one to mention.
      const hosting = hostingsOf(hostingRepo).find(item => item.state === 'unavailable' || item.state === 'failed');
      const hostingFailed = Boolean(hosting);
      const hostingNextStep = ghDeploy ? 'Check the first deployment under Environment → Hosting.' : 'Set up hosting under Environment → Hosting.';
      const toastDescription = hostingFailed
        ? `${hosting?.error ?? 'Hosting needs attention.'} Review Hosting under Environment.`
        : hostingNextStep;
      showToast(
        created.length > 1 ? 'Repositories created' : 'Repository created',
        toastDescription,
        hostingFailed ? 'info' : 'success'
      );
    } catch (err) {
      // Surface the real reason — a name collision is the common case and the
      // user can fix it immediately.
      const { status, message } = parseApiError(err);
      setGhError(message);
      showToast(scaffoldFailureTitle(status), message, 'error');
    } finally {
      setGhBusy(false);
      onProvisioningChange?.(false);
    }
  };

  /**
   * The paired response is `[backend, frontend]`. Prefer the name suffix,
   * which cannot be reordered, and fall back to that position.
   */
  const pairedStack = (repo: ScaffoldRepoResult, index: number): ScaffoldStack => {
    if (/-fe$/i.test(repo.nameWithOwner)) return ghFrontendStack;
    if (/-be$/i.test(repo.nameWithOwner)) return ghBackendStack;
    return index === 0 ? ghBackendStack : ghFrontendStack;
  };

  const [newResType, setNewResType] = useState<'github_repo' | 'local_dir'>('local_dir');
  const [newResPath, setNewResPath] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleOpenFolderPicker = async () => {
    if (readOnly) return;
    if ((window as any).alphaAPI?.selectFolder) {
      const picked = await (window as any).alphaAPI.selectFolder();
      if (picked) {
        setNewResPath(picked);
        const folderName = picked.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 'local-project';
        onChange([
          ...resources,
          {
            id: `res-${Date.now()}`,
            type: 'local_dir',
            name: folderName,
            pathOrUrl: picked,
            branchOrMachine: 'Local Machine'
          }
        ]);
      }
    } else if (folderInputRef.current) {
      folderInputRef.current.click();
    }
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const files = e.target.files;
    if (files && files.length > 0) {
      const firstFile = files[0] as any;
      const fullPath = firstFile.path || (firstFile.webkitRelativePath ? firstFile.webkitRelativePath.split('/')[0] : firstFile.name);
      const folderName = firstFile.webkitRelativePath ? firstFile.webkitRelativePath.split('/')[0] : (firstFile.name || 'local-project');

      setNewResPath(fullPath);
      onChange([
        ...resources,
        {
          id: `res-${Date.now()}`,
          type: 'local_dir',
          name: folderName,
          pathOrUrl: fullPath,
          branchOrMachine: 'Local Machine'
        }
      ]);
    }
    if (e.target) e.target.value = '';
  };

  const handleAddResource = () => {
    if (readOnly) return;
    if (!newResPath.trim()) {
      if (newResType === 'local_dir') {
        handleOpenFolderPicker();
      }
      return;
    }
    const nameToUse = newResType === 'github_repo'
      ? newResPath.split('/').pop() || 'repo'
      : 'local-workspace';
    onChange([
      ...resources,
      {
        id: `res-${Date.now()}`,
        type: newResType,
        name: nameToUse,
        pathOrUrl: newResPath.trim(),
        branchOrMachine: newResType === 'github_repo' ? 'main' : 'Local Machine'
      }
    ]);
    setNewResPath('');
  };

  const handleRemoveResource = (id: string) => {
    if (readOnly) return;
    onChange(resources.filter(r => r.id !== id));
  };

  /** The repository whose delete confirmation is open; one at a time. */
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Deleting is creating's counterpart, and a PM's alone, like creating.
  const canDeleteRepository = isFull && !readOnly && canCreateRepository;

  const handleRepositoryDeleted = (resourceId: string, result: RepoDeletionResult) => {
    setDeletingId(null);
    onChange(resources.filter(r => r.id !== resourceId));
    const notes = [
      result.hosting.removed.length ? `Removed ${result.hosting.removed.join(', ')}.` : 'No hosting was set up.',
      ...(result.hosting.kept.length ? [`Left alone: ${result.hosting.kept.join(', ')}.`] : []),
      ...(result.hosting.customDomains?.length
        ? [`Ask the client to delete the DNS records for ${result.hosting.customDomains.join(', ')} where the domain was bought.`]
        : []),
      ...(result.localCopies.failed.length ? [`Remove by hand: ${result.localCopies.failed.join(', ')}.`] : [])
    ];
    showToast(`Deleted ${result.repo}`, notes.join(' '), 'success');
  };

  const hasLocalDir = resources.some(r => r.type === 'local_dir');
  const showCreateRepository = isFull && !readOnly && canCreateRepository;

  return (
    <div className="space-y-3 text-xs">
      {/* Create a GitHub repository for this project */}
      {showCreateRepository && (
        <section aria-labelledby={`gh-create-heading-${projectId}`} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 id={`gh-create-heading-${projectId}`} className="flex items-center gap-2 text-sm font-semibold text-content">
              <GitBranch className="h-4 w-4 text-link" aria-hidden="true" />
              Create a GitHub repository
            </h4>
            {ghAuth && (
              <span className="text-[10px] font-mono flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${ghAuth.authenticated ? 'bg-emerald-400' : 'bg-rose-400'}`}
                />
                <span className={ghAuth.authenticated ? 'text-content-secondary' : 'text-status-danger'}>
                  {ghAuth.authenticated ? `gh: ${ghAuth.username ?? 'signed in'}` : 'gh not signed in'}
                </span>
              </span>
            )}
          </div>

          {ghAuth && !ghAuth.authenticated ? (
            <p className="text-[11px] text-content-muted">
              Run <code className="text-content-secondary">gh auth login</code> in a terminal, then reopen this
              project. Alpha uses your own GitHub session and never stores a token.
            </p>
          ) : (
            <form className="space-y-4" onSubmit={event => { event.preventDefault(); void handleCreateRepo(); }}>
              <ShapePicker name={`gh-shape-${projectId}`} value={ghShape} onChange={setGhShape} disabled={ghBusy} monorepo={monorepo} />

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor={orgLocked ? undefined : `gh-owner-${projectId}`} className="block text-xs text-content-muted">
                    Organization
                  </label>
                  {orgLocked ? (
                    <span
                      title={githubOrg}
                      className="block h-9 truncate rounded-xl border border-divider bg-surface px-3 py-2 font-mono text-content-secondary"
                    >
                      {githubOrg}
                    </span>
                  ) : (
                    <select
                      id={`gh-owner-${projectId}`}
                      value={ghOwner}
                      onChange={(e) => setGhOwner(e.target.value)}
                      disabled={ghBusy || ghOrgs.length === 0}
                      className={`${selectClass} h-9 w-full font-mono focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400`}
                    >
                      <option value="" disabled>Select organization</option>
                      {ghOrgs.map(o => (
                        <option key={o.login} value={o.login}>{o.login}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor={`gh-name-${projectId}`} className="block text-xs text-content-muted">
                    {isPaired ? 'Repository base name' : 'Repository name'}
                  </label>
                  <input
                    id={`gh-name-${projectId}`}
                    type="text"
                    value={ghRepoName}
                    onChange={(e) => setGhRepoName(e.target.value.toLowerCase())}
                    placeholder={isPaired ? 'base-name' : 'repository-name'}
                    aria-describedby={ghShape === 'standalone' ? undefined : `gh-name-hint-${projectId}`}
                    disabled={ghBusy}
                    className="h-9 w-full rounded-xl border border-control bg-surface px-3 font-mono text-xs text-content placeholder-content-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-50"
                  />
                </div>
              </div>

              {isPaired && (
                <p id={`gh-name-hint-${projectId}`} className="text-xs text-content-muted">
                  Creates{' '}
                  <code className="font-mono text-content-secondary">{`${ghRepoName.trim() || 'name'}-fe`}</code> and{' '}
                  <code className="font-mono text-content-secondary">{`${ghRepoName.trim() || 'name'}-be`}</code>.
                </p>
              )}
              {isMonorepo && <MonorepoHint id={`gh-name-hint-${projectId}`} name={ghRepoName.trim() || 'name'} />}

              <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                {isMonorepo && ghOptions && (
                  <>
                    <StackChoice
                      id={`gh-mono-fe-stack-${projectId}`}
                      label="Frontend"
                      options={ghOptions.monorepo.frontend}
                      value={ghMonoFrontend}
                      onChange={value => setGhMonoFrontend(value as ScaffoldFrontendStack)}
                      disabled={ghBusy}
                    />
                    <StackChoice
                      id={`gh-mono-be-stack-${projectId}`}
                      label="Backend"
                      options={ghOptions.monorepo.backend}
                      value={ghMonoBackend}
                      onChange={value => setGhMonoBackend(value as ScaffoldBackendStack)}
                      disabled={ghBusy}
                    />
                  </>
                )}
                {isPaired ? (
                  <>
                    <label htmlFor={`gh-fe-stack-${projectId}`} className="text-[11px] text-content-muted flex-shrink-0">
                      Frontend
                    </label>
                    <select
                      id={`gh-fe-stack-${projectId}`}
                      value={ghFrontendStack}
                      onChange={(e) => setGhFrontendStack(e.target.value as ScaffoldFrontendStack)}
                      disabled={ghBusy}
                      className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50"
                    >
                      <option value="react">React</option>
                      <option value="nextjs">Next.js</option>
                    </select>

                    <label htmlFor={`gh-be-stack-${projectId}`} className="text-[11px] text-content-muted flex-shrink-0 ml-1">
                      Backend
                    </label>
                    <select
                      id={`gh-be-stack-${projectId}`}
                      value={ghBackendStack}
                      onChange={(e) => setGhBackendStack(e.target.value as ScaffoldBackendStack)}
                      disabled={ghBusy}
                      className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50"
                    >
                      <option value="nodejs">Node.js</option>
                      <option value="nestjs">NestJS</option>
                    </select>
                  </>
                ) : null}
                {ghShape === 'standalone' && (
                  <>
                    <label htmlFor={`gh-stack-${projectId}`} className="text-[11px] text-content-muted flex-shrink-0">
                      Stack
                    </label>
                    <select
                      id={`gh-stack-${projectId}`}
                      value={ghStack}
                      onChange={(e) => setGhStack(e.target.value as ScaffoldStack)}
                      disabled={ghBusy}
                      className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50"
                    >
                      <option value="react">React</option>
                      <option value="nextjs">Next.js</option>
                      <option value="nodejs">Node.js</option>
                      <option value="nestjs">NestJS</option>
                    </select>
                  </>
                )}

                {offerStyling && (
                  <>
                    <label htmlFor={`gh-styling-${projectId}`} className="text-[11px] text-content-muted flex-shrink-0 ml-1">
                      Styling
                    </label>
                    <select
                      id={`gh-styling-${projectId}`}
                      value={ghStyling}
                      onChange={(e) => setGhStyling(e.target.value as ScaffoldStyling)}
                      disabled={ghBusy}
                      title="How the new frontend is styled. Agents keep using it in later builds."
                      className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50"
                    >
                      {stylings.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                    </select>
                  </>
                )}

                <label htmlFor={`gh-visibility-${projectId}`} className="text-[11px] text-content-muted flex-shrink-0 ml-1">
                  Visibility
                </label>
                <select
                  id={`gh-visibility-${projectId}`}
                  value={ghVisibility}
                  onChange={(e) => setGhVisibility(e.target.value as 'private' | 'public')}
                  disabled={ghBusy}
                  className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control disabled:opacity-50"
                >
                  <option value="private">Private</option>
                  <option value="public">Public</option>
                </select>
              </div>

              <div className="flex items-start gap-2">
                <input
                  id={`gh-deploy-${projectId}`}
                  type="checkbox"
                  checked={ghDeploy}
                  onChange={(e) => setGhDeploy(e.target.checked)}
                  disabled={ghBusy}
                  aria-describedby={`gh-deploy-help-${projectId}`}
                  className="mt-0.5 h-3.5 w-3.5 flex-shrink-0"
                />
                <div className="space-y-0.5">
                  <label htmlFor={`gh-deploy-${projectId}`} className="block text-[11px] text-content-secondary cursor-pointer">
                    Automatically create hosting and a live preview
                  </label>
                  <p id={`gh-deploy-help-${projectId}`} className="text-[11px] leading-relaxed text-content-muted">
                    {HOSTING_HELP[ghShape]}
                  </p>
                </div>
              </div>

              {/* With personal repositories removed, no organizations means no
                  creation at all — and the usual cause is a missing scope, not
                  a missing membership. Say which. */}
              {!orgLocked && ghOrgs.length === 0 && (
                <p className="text-[11px] text-status-warning">
                  No organizations found. Run{' '}
                  <code className="text-content-secondary">gh auth refresh -s read:org</code> and reopen this
                  dialog — Alpha only creates repositories in an organization.
                </p>
              )}

              {/* Plain members may be blocked by org policy, which is not
                  visible from the API — warn rather than fail at submit. */}
              {showMemberWarning && (
                <p className="text-[11px] text-status-warning">
                  {effectiveOrg} only lets owners create repositories, and you are a member.
                  Ask an owner to create it, or to change that setting.
                </p>
              )}

              {ghError && (
                <p role="alert" className="text-[11px] text-status-danger font-mono break-words">{ghError}</p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={ghBusy || !ghRepoName.trim() || !effectiveOrg}
                  className="w-full rounded-xl bg-action px-4 py-2 text-xs font-semibold text-on-action transition-colors hover:bg-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-40 sm:w-auto"
                >
                  {ghBusy ? 'Creating…' : isPaired ? 'Create repositories' : 'Create repository'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* What the last create made, and what it still needs from a person. */}
      {isFull && ghResults.length > 0 && (
        <div className="space-y-2" aria-live="polite">
          {ghResults.map(result => (
            <ScaffoldResultCard
              key={result.nameWithOwner}
              result={result}
              onDismiss={() => setGhResults(prev => prev.filter(r => r.nameWithOwner !== result.nameWithOwner))}
            />
          ))}
        </div>
      )}

      {/*
        Getting a checkout is the first thing a new collaborator does, so each
        repository says right on its row whether this machine has it, and
        offers to clone it or link the folder it is already in. The folder is
        not a project resource -- the project is the team's and the folder
        this machine's -- so those read and write the per-machine binding.
      */}
      {variant === 'full' && <CheckoutSummary projectId={projectId} checkouts={checkouts} canBind={canBind} />}

      {/* Attached resources */}
      {showCreateRepository && <hr className="border-divider" />}
      <div className={isFull
        ? `space-y-2 overflow-y-auto ${deletingId ? 'max-h-[28rem]' : 'max-h-72'}`
        : 'divide-y divide-divider'}>
        {resources.length === 0 ? (
          <p className={showCreateRepository || !isFull ? 'text-xs text-content-muted' : 'p-3 text-content-muted italic bg-well rounded-xl border border-divider'}>
            {showAgentSetup
              ? 'No repositories yet. Add one below. Alpha downloads it to this computer the first time agents build.'
              : 'No repositories yet.'}
          </p>
        ) : (
          resources.map((res) => {
            const repo = res.type === 'github_repo' ? repoNameWithOwner(res.pathOrUrl) : null;
            return (
              <div key={res.id}>
                <div className={isFull ? 'rounded-xl bg-surface border border-divider' : undefined}>
                  <div
                    className={isFull
                      ? 'flex items-center justify-between p-2.5 font-mono text-xs'
                      : 'flex flex-col items-start gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between'}
                  >
                    <div className="flex max-w-full min-w-0 items-center gap-2.5">
                      {res.type === 'github_repo' ? (
                        <div className="flex items-center gap-1.5 text-link min-w-0">
                          <GitBranch className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="truncate font-medium" title={res.pathOrUrl}>{isFull ? res.pathOrUrl : repo ?? res.pathOrUrl}</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-status-warning min-w-0">
                          <Folder className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="font-medium truncate" title={res.pathOrUrl}>{res.pathOrUrl}</span>
                        </div>
                      )}
                      {res.branchOrMachine && (
                        <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-content-secondary">{res.branchOrMachine}</span>
                      )}
                    </div>
                    <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1">
                      {repo && !isFull && role === 'dev' && (
                        <button
                          type="button"
                          onClick={() => setArchitectureRepo(repo)}
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-sans text-xs text-link hover:bg-surface-high hover:text-link-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
                          aria-label={`View current architecture for ${repo}`}
                        >
                          <Network className="h-3.5 w-3.5" aria-hidden />
                          View current architecture
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(res.pathOrUrl)}
                        className="text-content-secondary hover:text-content px-2 py-0.5 rounded bg-surface-raised hover:bg-surface-high transition-colors text-[10px]"
                        title="Copy path"
                      >
                        Copy
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleRemoveResource(res.id)}
                          className="p-1 text-content-muted hover:text-content transition-colors"
                          title="Detach from this project (nothing is deleted)"
                          aria-label={`Detach ${res.name}`}
                        >
                          <Unlink className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteRepository && repo && (
                        <button
                          type="button"
                          onClick={() => setDeletingId(current => (current === res.id ? null : res.id))}
                          className="p-1 text-content-muted hover:text-status-danger transition-colors"
                          title="Delete the repository and its hosting"
                          aria-label={`Delete ${repo}`}
                          aria-expanded={deletingId === res.id}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {repo && isFull && (
                    <RepoCheckoutLine projectId={projectId} repo={repo} checkouts={checkouts} canBind={canBind} />
                  )}
                </div>
                {deletingId === res.id && repo && (
                  <DeleteRepositoryConfirm
                    projectId={projectId}
                    repo={repo}
                    onDeleted={result => handleRepositoryDeleted(res.id, result)}
                    onCancel={() => setDeletingId(null)}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* A local path only resolves on the machine holding it. Say so where it
          is chosen — an agent scheduled elsewhere fails at checkout, and
          nothing else in the UI explains why. */}
      {hasLocalDir && (
        <p className="text-[11px] text-status-warning">
          Agents on other machines cannot see a local path — they will fail to start.
          Use a repository for shared work.
        </p>
      )}

      {isFull && !readOnly && showAgentSetup && (
        <>
          {/* Hidden native OS folder picker input */}
          <input
            ref={folderInputRef}
            type="file"
            {...({ webkitdirectory: '', directory: '' } as any)}
            className="hidden"
            onChange={handleFolderInputChange}
          />

          {/* Attach an existing repository or directory */}
          <div className="p-3.5 rounded-xl bg-well border border-divider space-y-2.5">
            <span className="text-[11px] font-medium text-content-secondary">Attach Resource</span>
            <div className="flex items-center gap-2">
              <select
                value={newResType}
                onChange={(e) => {
                  setNewResType(e.target.value as 'github_repo' | 'local_dir');
                  setNewResPath('');
                }}
                className="bg-surface border border-control rounded-xl px-2.5 py-1.5 text-xs text-content focus:outline-none focus:border-control w-32 flex-shrink-0"
              >
                <option value="local_dir">Local Folder</option>
                <option value="github_repo">GitHub Repo</option>
              </select>

              <input
                type="text"
                value={newResPath}
                onChange={(e) => setNewResPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddResource();
                  }
                }}
                placeholder={newResType === 'local_dir' ? 'C:/path/to/local/project or Browse...' : 'github.com/owner/repo'}
                className="flex-1 min-w-0 bg-surface border border-control rounded-xl px-3 py-1.5 text-xs font-mono text-content placeholder-content-muted focus:outline-none focus:border-control"
              />

              {newResType === 'local_dir' && (
                <button
                  type="button"
                  onClick={handleOpenFolderPicker}
                  className="px-3 py-1.5 rounded-xl bg-surface-raised hover:bg-surface-high text-xs font-medium text-content hover:text-content transition-colors flex-shrink-0 flex items-center gap-1.5"
                  title="Open OS file dialog to pick a folder"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-status-warning" />
                  <span>Browse...</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleAddResource}
                className="px-3.5 py-1.5 rounded-xl bg-action hover:bg-action-hover text-xs font-semibold text-on-action transition-colors flex-shrink-0 flex items-center gap-1 shadow-sm"
                title="Add resource"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </>
      )}

      {architectureRepo && (
        <ArchitectureDiagramModal
          projectId={projectId}
          repository={architectureRepo}
          onClose={() => setArchitectureRepo(null)}
        />
      )}
    </div>
  );
};
