import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Download, ExternalLink, FileCode2, GitBranch, GitPullRequest, KeyRound,
  LayoutDashboard, PlayCircle, ScrollText, Settings, ShieldCheck, type LucideIcon
} from 'lucide-react';

import { useApp, useTabSessionState } from '@/app/AppContext';
import { apiService } from '@/shared/services/apiService';
import { MonorepoAppId, RepoBranch, RepoPullRequest } from '@/shared/types';
import { BranchSwitcher } from './BranchSwitcher';
import { CloneToComputerDialog, canCloneToComputer } from './CloneToComputerDialog';
import { MonorepoAppSwitch } from './MonorepoAppSwitch';
import { monorepoApps, repoResource } from '../monorepoApps';
import { RepoFileBrowser } from './RepoFileBrowser';
import { RepoLogsTab } from './RepoLogsTab';
import { RepoEnvEditor } from './RepoEnvEditor';
import { RepoPullsList } from './RepoPullsList';
import { ProjectActionsView } from './ProjectActionsView';
import { ProjectPromotion } from './ProjectPromotion';
import { defaultBranch } from './repoFormat';
import { REPO_TABS, resolveRepoTab, tabForKey, type RepoTab } from './repoTabs';
import { SectionError, SectionLoading } from './SectionState';
import { useRepoResource, type RepoResource } from './useRepoResource';

interface ProjectRepositoryViewProps {
  projectId: string;
  repositories: string[];
  initialRepository?: string;
  onInitialRepositoryApplied?: () => void;
  repositoriesLoading?: boolean;
  overview: React.ReactNode;
  /** Place the existing tab controls alongside the project's title and actions. */
  renderHeader?: (tabs: React.ReactNode) => React.ReactNode;
  /** The project's properties, ground rules and repositories. */
  settings?: React.ReactNode;
  qaStudio?: React.ReactNode;
  onManageRepositories?: () => void;
}

type RepositoryTab = Exclude<RepoTab, 'overview' | 'runs' | 'qa' | 'settings'>;
const shortName = (repo: string) => repo.split('/').pop() ?? repo;
const TAB_ICONS: Record<RepoTab, LucideIcon> = {
  overview: LayoutDashboard, code: FileCode2, pulls: GitPullRequest, runs: PlayCircle,
  qa: ShieldCheck, logs: ScrollText, environment: KeyRound, settings: Settings
};

/** Project tasks and repository tools share one navigation row and the full page width. */
export const ProjectRepositoryView: React.FC<ProjectRepositoryViewProps> = ({
  projectId, repositories, repositoriesLoading = false, overview, settings, qaStudio, onManageRepositories, initialRepository, onInitialRepositoryApplied, renderHeader
}) => {
  const { role, can, isActiveTab, activeWorkspaceId, identity } = useApp();
  const [storedTab, setStoredTab] = useTabSessionState<RepoTab>(`projects.workspaceTab:${projectId}`, 'overview');
  const storedSection = resolveRepoTab(storedTab);
  const visibleTabs = REPO_TABS.filter(item => (item.id !== 'qa' || qaStudio) && (item.id !== 'settings' || settings));
  const tab = visibleTabs.some(item => item.id === storedSection) ? storedSection : 'overview';
  /** Tabs that show one repository's tools, with the repository picker above them. */
  const repoSection = tab !== 'overview' && tab !== 'qa' && tab !== 'settings';
  const [qaOpened,setQaOpened]=useState(tab==='qa');
  useEffect(()=>{if(tab==='qa')setQaOpened(true);},[tab]);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(repositories[0] ?? null);
  const [actionsRepo, setActionsRepo] = useState<string | null>(null);
  const [actionsOpened, setActionsOpened] = useState(tab === 'runs');
  useEffect(() => { if (tab === 'runs') setActionsOpened(true); }, [tab]);
  const requestedRepository = initialRepository
    ? repositories.find(value => value.toLowerCase() === initialRepository.toLowerCase())
    : undefined;
  const repositoryPending = Boolean(initialRepository && !requestedRepository);
  const repo = requestedRepository ?? (selectedRepo && repositories.includes(selectedRepo) ? selectedRepo : repositories[0] ?? null);
  useEffect(() => {
    if (!initialRepository) return;
    setStoredTab('environment');
    if (!requestedRepository) return;
    setSelectedRepo(requestedRepository);
    onInitialRepositoryApplied?.();
  }, [initialRepository, requestedRepository, onInitialRepositoryApplied, setStoredTab]);
  const [repositoryOpened, setRepositoryOpened] = useState(repoSection);
  const [cloneOpen, setCloneOpen] = useState(false);
  // Promotion lives on the Pull requests tab; a promotion reloads the pull request list below it.
  const [pullsVersion, setPullsVersion] = useState(0);
  const canPromote = role === 'pm' || role === 'admin';
  const canPromoteUat = canPromote || role === 'dev';
  const promotion = role !== 'client' && repositories.length > 0
    ? <ProjectPromotion projectId={projectId} repositories={repositories} canPromote={canPromote} canPromoteUat={canPromoteUat}
      onPromoted={() => setPullsVersion(version => version + 1)} />
    : null;
  // Clients never get code; everyone else may clone onto their own computer in the desktop app.
  const canClone = role !== 'client' && repositories.length > 0 && canCloneToComputer();
  useEffect(() => {
    if (repoSection) setRepositoryOpened(true);
  }, [repoSection]);

  const instanceId = useId().replace(/:/g, '');
  const idBase = `project-${projectId}-${instanceId}`;
  const tabRefs = useRef<Partial<Record<RepoTab, HTMLButtonElement | null>>>({});
  const tabId = (id: RepoTab) => `${idBase}-tab-${id}`;
  const panelId = (id: RepoTab) => `${idBase}-panel-${id}`;
  const onTabKeyDown = (event: React.KeyboardEvent) => {
    const next = tabForKey(tab, event.key,visibleTabs.map(item=>item.id));
    if (!next) return;
    event.preventDefault();
    setStoredTab(next);
    tabRefs.current[next]?.focus();
  };

  const tabs = (
        <div role="tablist" tabIndex={0} aria-label="Project sections" className="flex min-w-0 max-w-full overflow-x-auto" onKeyDown={onTabKeyDown}>
          {visibleTabs.map(({ id, label }) => {
            const Icon = TAB_ICONS[id];
            const selected = id === tab;
            return (
              <button
                key={id}
                ref={el => { tabRefs.current[id] = el; }}
                id={tabId(id)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId(id)}
                tabIndex={selected ? 0 : -1}
                onClick={() => setStoredTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 ${
                  selected ? 'border-divider text-content' : 'border-transparent text-content-secondary hover:text-content'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />{label}
              </button>
            );
          })}
        </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {renderHeader ? renderHeader(tabs) : <div className="shrink-0 border-b border-divider px-4 sm:px-5">{tabs}</div>}
        {repoSection && repo && !repositoryPending && (
          <div className="flex shrink-0 items-center gap-2 border-b border-divider px-4 py-2 sm:px-5">
          <div role="group" aria-label="Repository" className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-divider bg-surface-raised p-0.5">
            {tab === 'runs' && <button type="button" aria-pressed={!actionsRepo} onClick={() => setActionsRepo(null)}
              className={`shrink-0 rounded-md px-3 py-1 text-[11px] focus-visible:outline focus-visible:outline-brand-400 ${!actionsRepo ? 'bg-surface-raised text-content' : 'text-content-secondary hover:text-content'}`}>All repositories</button>}
            {repositories.map(value => (
              <button
                key={value} type="button" aria-pressed={value === (tab === 'runs' ? actionsRepo : repo)}
                onClick={() => { setSelectedRepo(value); if (tab === 'runs') setActionsRepo(value); }} title={value}
                className={`max-w-48 shrink-0 truncate rounded-md px-3 py-1 font-mono text-[11px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 ${
                  value === (tab === 'runs' ? actionsRepo : repo) ? 'bg-surface-raised text-content' : 'text-content-secondary hover:text-content'
                }`}
              >{shortName(value)}</button>
            ))}
          </div>
          {canClone && <button type="button" onClick={() => setCloneOpen(true)} title="Clone the project's repositories to a folder on this computer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-divider bg-surface-raised px-3 py-1.5 text-[11px] font-medium text-content hover:bg-surface-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
            <Download className="h-3.5 w-3.5" aria-hidden />Clone to computer
          </button>}
          </div>
        )}
      <CloneToComputerDialog isOpen={cloneOpen} onClose={() => setCloneOpen(false)} projectId={projectId} repositories={repositories} />

      <div id={panelId('overview')} role="tabpanel" aria-labelledby={tabId('overview')}
        hidden={tab !== 'overview'} className={tab === 'overview' ? 'min-h-0 flex-1' : 'hidden'}>
        {overview}
      </div>
      {settings && <div id={panelId('settings')} role="tabpanel" aria-labelledby={tabId('settings')}
        hidden={tab !== 'settings'} className={tab === 'settings' ? 'min-h-0 flex-1 overflow-y-auto p-4 sm:p-5' : 'hidden'}>
        {settings}
      </div>}
      {qaStudio&&<div id={panelId('qa')} role="tabpanel" aria-labelledby={tabId('qa')}
        hidden={tab!=='qa'} className={tab==='qa'?'min-h-0 flex-1 overflow-auto p-4 sm:p-5':'hidden'}>
        {qaOpened||tab==='qa'?qaStudio:null}
      </div>}

      {actionsOpened && repo && !repositoryPending && <div id={panelId('runs')} role="tabpanel" aria-labelledby={tabId('runs')}
        hidden={tab !== 'runs'} className={tab === 'runs' ? 'min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 select-text' : 'hidden'}>
        <ProjectActionsView key={`${activeWorkspaceId}|${identity?.login}|${projectId}`} projectId={projectId} repositories={repositories}
          repository={actionsRepo && repositories.includes(actionsRepo) ? actionsRepo : null} active={tab === 'runs' && isActiveTab}
          onOpenPromotion={() => setStoredTab('pulls')} />
      </div>}

      {repoSection && (!repo || repositoryPending) && (
        <div id={panelId(tab)} role="tabpanel" aria-labelledby={tabId(tab)} className="min-h-0 flex-1 overflow-y-auto p-5" tabIndex={0}>
          {repositoriesLoading || repositoryPending ? <SectionLoading label={repositoryPending ? 'Connecting the new repository…' : 'Loading repositories…'} /> : (
            <div className="rounded-xl border border-divider p-8 text-center">
              <GitBranch className="mx-auto h-6 w-6 text-content-muted" aria-hidden />
              <h2 className="mt-3 text-sm font-semibold text-content">No accessible repositories</h2>
              <p className="mt-2 text-xs text-content-secondary">Attach a repository or check your access to an existing one.</p>
              {onManageRepositories && (
                <button type="button" onClick={onManageRepositories} className="mt-4 rounded-lg bg-action px-3 py-2 text-xs font-medium text-on-action hover:bg-action-hover">
                  Manage repositories
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {repo && !repositoryPending && (repositoryOpened || repoSection) && (
        <div hidden={!repoSection || tab === 'runs'} className={!repoSection || tab === 'runs' ? 'hidden' : 'min-h-0 flex-1 overflow-y-auto p-4 select-text sm:p-5'}>
          <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer"
            className="mb-4 inline-flex max-w-full items-center gap-1.5 text-xs text-content-secondary hover:text-content">
            <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate font-mono">{repo}</span>
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
            <span className="sr-only">(opens GitHub)</span>
          </a>
          <RepoPanel
            key={`${projectId}|${repo}`} projectId={projectId} repo={repo}
            tab={repoSection && tab !== 'runs' ? tab : null} idBase={idBase}
            canSetUpHosting={can('manage_deployments')}
            canManagePreviewEnv={can('manage_preview_env')}
            canManageDomains={role === 'pm' || role === 'admin'}
            promotion={promotion}
            pullsVersion={pullsVersion}
          />
        </div>
      )}
    </div>
  );
};

const RepoPanel: React.FC<{
  projectId: string;
  repo: string;
  tab: RepositoryTab | null;
  idBase: string;
  canSetUpHosting: boolean;
  canManagePreviewEnv: boolean;
  /** A client's own domain on production is a release decision, like promotion: a PM's or an admin's. */
  canManageDomains: boolean;
  /** Branch promotion for every repository, shown above the pull requests. */
  promotion: React.ReactNode;
  /** Bumped by a promotion, so the pull request list shows what it opened. */
  pullsVersion: number;
}> = ({ projectId, repo, tab, idBase, canSetUpHosting, canManagePreviewEnv, canManageDomains, promotion, pullsVersion }) => {
  const { projects } = useApp();
  // A monorepo hosts its frontend and backend separately; logs and variables are per app.
  const apps = useMemo(
    () => monorepoApps(repoResource(projects.find(project => project.id === projectId)?.resources, repo)),
    [projects, projectId, repo]
  );
  const [chosenApp, setChosenApp] = useState<MonorepoAppId | null>(null);
  const app = apps.find(entry => entry.id === chosenApp)?.id ?? apps[0]?.id;
  const appSwitch = (section: RepositoryTab) =>
    app && apps.length > 1 ? <MonorepoAppSwitch id={`${idBase}-app-${section}`} apps={apps} value={app} onChange={setChosenApp} /> : null;
  const branches = useRepoResource<{ branches: RepoBranch[] }>(
    () => apiService.getRepoBranches(projectId, repo), `${projectId}|${repo}|branches`
  );
  const pulls = useRepoResource<{ pullRequests: RepoPullRequest[] }>(
    () => apiService.getRepoPulls(projectId, repo, 'open'), `${projectId}|${repo}|pulls|${pullsVersion}`
  );
  const branchList = useMemo(() => branches.data?.branches ?? [], [branches.data]);
  const branchNames = useMemo(() => branchList.map(b => b.name), [branchList]);
  const [branch, setBranch] = useState<string | null>(null);
  useEffect(() => {
    if (branchList.length && (!branch || !branchNames.includes(branch))) setBranch(defaultBranch(branchList));
  }, [branchList, branchNames, branch]);

  // Keep visited sections mounted so inputs and branch selection survive a trip to Overview.
  const [visited, setVisited] = useState<ReadonlySet<RepositoryTab>>(() => new Set(tab ? [tab] : []));
  useEffect(() => {
    if (tab) setVisited(current => current.has(tab) ? current : new Set(current).add(tab));
  }, [tab]);
  const branchPicker = (section: RepositoryTab) => (
    <BranchSwitcher id={`${idBase}-branch-${section}`} branches={branchList} value={branch}
      onChange={setBranch} disabled={branches.loading && !branches.data} />
  );
  const content: Record<RepositoryTab, () => React.ReactNode> = {
    code: () => (
      <BranchGate branches={branches} empty={!branchList.length}>
        {branchPicker('code')}
        {branch && <RepoFileBrowser key={branch} projectId={projectId} repo={repo} branch={branch} />}
      </BranchGate>
    ),
    pulls: () => <>{promotion}<RepoPullsList repo={repo} pulls={pulls} /></>,
    logs: () => (
      <>
        {appSwitch('logs')}
        <RepoLogsTab key={app ?? ''} projectId={projectId} repo={repo} app={app} active={tab === 'logs'} />
      </>
    ),
    environment: () => (
      <>
        {appSwitch('environment')}
        <RepoEnvEditor
          key={app ?? ''}
          projectId={projectId}
          repo={repo}
          app={app}
          canManageMain={canSetUpHosting}
          canManagePreview={canManagePreviewEnv}
          canManageDomains={canManageDomains}
        />
      </>
    )
  };
  return (
    <>
      {REPO_TABS.map(({ id }) => id !== 'overview' && id !== 'runs' && id !== 'qa' && id !== 'settings' && (visited.has(id) || tab === id) ? (
        <div key={id} id={`${idBase}-panel-${id}`} role="tabpanel" aria-labelledby={`${idBase}-tab-${id}`}
          hidden={id !== tab} tabIndex={0} className={id === tab ? 'space-y-4 focus:outline-none' : 'hidden'}>
          {content[id]()}
        </div>
      ) : null)}
    </>
  );
};

/** What a tab that needs the branch list shows until there is one. */
const BranchGate: React.FC<{
  branches: RepoResource<{ branches: RepoBranch[] }>;
  empty: boolean;
  children: React.ReactNode;
}> = ({ branches, empty, children }) => {
  if (branches.loading && !branches.data) {
    return (
      <div className="rounded-xl border border-divider bg-surface/50">
        <SectionLoading label="Loading branches…" />
      </div>
    );
  }
  if (branches.error) {
    return (
      <div className="rounded-xl border border-divider bg-surface/50">
        <SectionError message={branches.error} onRetry={branches.reload} />
      </div>
    );
  }
  if (empty) {
    return (
      <p className="rounded-xl border border-divider bg-surface/50 px-3.5 py-4 text-[11px] text-content-muted">
        This repository has no branches yet — push a first commit to dev.
      </p>
    );
  }
  return <>{children}</>;
};
