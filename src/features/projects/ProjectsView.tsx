import { LoadingRows } from '@/shared/components/ui/skeleton';
import { DatePicker } from '@/shared/components/ui/date-picker';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useApp, useTabSessionState } from '@/app/AppContext';
import {
  Plus,
  Folder,
  Search,
  Filter,
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  Archive,
  Flame,
  Minus,
  Workflow,
  ChevronLeft,
} from 'lucide-react';
import { CreateProjectModal } from '@/features/projects/CreateProjectModal';
import { ArchivedProjects, ProjectRemovalDialog, projectRepositories } from '@/features/projects/ProjectRemovalDialog';
import { ProjectDangerZone } from '@/features/projects/ProjectDangerZone';
import { ProjectResourcesPanel } from '@/features/projects/ProjectResourcesPanel';
import { ProjectMemorySection } from '@/features/projects/ProjectMemorySection';
import { ProjectAutonomySection } from '@/features/projects/ProjectAutonomySection';
import { ProjectSettingsSection } from '@/features/projects/ProjectSettingsSection';
import { IssuesView } from '@/features/issues/IssuesView';
import { ProjectRepositoryView } from '@/features/projects/repository/ProjectRepositoryView';
import { ProjectStageStrip } from '@/features/projects/ProjectStageStrip';
import { ProjectClientPreviewPanel } from '@/features/projects/ProjectClientPreviewPanel';
import { ProjectBuildReviewView } from '@/features/project-build-review/ProjectBuildReviewView';
import { PmProjectQaStudio } from '@/features/ticketing/PmProjectQaStudio';
import { useProjectRepos } from '@/features/projects/repository/useProjectRepos';
import { deriveProjectKey } from '@/features/projects/useProjectsViewModel';
import { Project, ProjectStatus, ProjectPriority, type ProjectOrchestrationSettings } from '@/shared/types';
import { Modal } from '@/shared/components/Modal';
import { apiService } from '@/shared/services/apiService';
import { aiFeaturesEnabled } from '@/config/features';

interface ProjectsViewProps {
  /** Opens the full create-issue dialog, which App owns. */
  onOpenNewIssue?: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({ onOpenNewIssue }) => {
  const {
    projects,
    archivedProjects,
    issues,
    updateProject,
    deleteProject,
    archiveProject,
    restoreProject,
    showToast,


    role,
    can,
    activeWorkspaceId,
    workspaceLoading,
  } = useApp();

  const canManageProjects = can('manage_projects');
  /** Editing is the team's; creating a project stays with project managers. */
  const canEditProjects = can('edit_projects');
  /** Repository provisioning is narrower than general project administration. */
  const canProvisionRepositories = can('provision_repositories');
  const canManageIssues = can('manage_issues');
  const showAi = aiFeaturesEnabled(role);
  /** Build settings and whether builds run here are the team's; a client is told nothing about them. */
  const showBuildSettings = showAi && can('view_runs');

  // Selected Project for dedicated Workspace Kanban View
  const [selectedProjectId, setSelectedProjectId] = useTabSessionState<string | null>('projects.selectedProject', null);

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  // The project being archived or deleted, and whether its dialog opens on Delete.
  const [removal, setRemoval] = useState<{ project: Project; choice: 'archive' | 'delete' } | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [resourcesModalOpen, setResourcesModalOpen] = useState<boolean>(false);
  const [buildReviewOpen, setBuildReviewOpen] = useState(false);
  const [orchestrationSettings, setOrchestrationSettings] = useState<ProjectOrchestrationSettings | null>(null);
  const [repositoryFocus, setRepositoryFocus] = useState<{ projectId: string; repo: string } | null>(null);
  const clearRepositoryFocus = useCallback(() => setRepositoryFocus(null), []);

  useEffect(() => {
    if (!repositoryFocus) return;
    const focus = repositoryFocus;
    const timer = window.setTimeout(() => {
      setRepositoryFocus(current =>
        current?.projectId === focus.projectId && current.repo === focus.repo ? null : current
      );
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [repositoryFocus]);

  // Search & Filters on main list
  const [searchQuery, setSearchQuery] = useTabSessionState<string>('projects.search', '');
  const [statusFilter, setStatusFilter] = useTabSessionState<string>('projects.statusFilter', 'all');
  const [priorityFilter, setPriorityFilter] = useTabSessionState<string>('projects.priorityFilter', 'all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState<boolean>(false);
  const [sortOrder, setSortOrder] = useTabSessionState<'desc' | 'asc'>('projects.sortOrder', 'desc');
  const [sortDropdownOpen, setSortDropdownOpen] = useState<boolean>(false);
  const [sortBy, setSortBy] = useTabSessionState<'createdAt' | 'name' | 'progress' | 'targetDate'>('projects.sortBy', 'createdAt');


  // Selected project memo
  const selectedProject = useMemo(() => {
    return projects.find(p => p.id === selectedProjectId) || null;
  }, [projects, selectedProjectId]);

  useEffect(() => {
    let current = true;
    if (!selectedProject || !showBuildSettings) {
      setOrchestrationSettings(null);
      return () => { current = false; };
    }
    void apiService.getProjectOrchestrationSettings(selectedProject.id)
      .then(settings => { if (current) setOrchestrationSettings(settings); })
      .catch(error => {
        if (current) {
          setOrchestrationSettings({ enabled: false, available: false, localOnly: true,
            reason: error instanceof Error ? error.message : 'Could not read local orchestration settings.' });
        }
      })
    return () => { current = false; };
  }, [selectedProject?.id, showBuildSettings]);

  // GitHub repositories the API can read for this project. Given the attached
  // repositories so one created a moment ago shows up without a reload.
  const attachedRepos = (selectedProject?.resources ?? [])
    .filter(r => r.type === 'github_repo')
    .map(r => r.pathOrUrl);
  const { repos: projectRepos, loading: repositoriesLoading } = useProjectRepos(selectedProject?.id ?? null, attachedRepos);

  // `key` is UNIQUE in the daemon's schema and a duplicate makes the write fail
  // with nothing on screen to explain it. Flag it while the dialog is still open.
  const keyCollision = useMemo(() => {
    if (!editingProject) return false;
    const key = editingProject.key.trim().toUpperCase();
    if (!key) return false;
    return projects.some(p => p.id !== editingProject.id && p.key.toUpperCase() === key);
  }, [editingProject, projects]);

  // Filter and Sort Main Projects List
  const filteredProjects = useMemo(() => {
    let list = projects.filter(p => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && (p.priority || 'none') !== priorityFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesKey = p.key.toLowerCase().includes(q);
        const matchesDesc = p.description.toLowerCase().includes(q);
        if (!matchesName && !matchesKey && !matchesDesc) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'targetDate') cmp = (a.targetDate || '').localeCompare(b.targetDate || '');
      else if (sortBy === 'progress') {
        const aIssues = issues.filter(i => i.projectId === a.id);
        const bIssues = issues.filter(i => i.projectId === b.id);
        const aProg = aIssues.length > 0 ? (aIssues.filter(i => i.status === 'done').length / aIssues.length) : (a.progressPercentage || 0);
        const bProg = bIssues.length > 0 ? (bIssues.filter(i => i.status === 'done').length / bIssues.length) : (b.progressPercentage || 0);
        cmp = aProg - bProg;
      } else {
        cmp = (a.createdAt || a.id).localeCompare(b.createdAt || b.id);
      }
      return sortOrder === 'desc' ? -cmp : cmp;
    });

    return list;
  }, [projects, issues, statusFilter, priorityFilter, searchQuery, sortBy, sortOrder]);


  // Helper for Circular Progress Ring
  const renderProgressRing = (done: number, total: number) => {
    if (total === 0) {
      return (
        <span className="text-content-muted font-mono text-sm">—</span>
      );
    }

    const percentage = Math.min(100, Math.round((done / total) * 100));
    const radius = 6;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (percentage / 100) * circumference;

    return (
      <div className="flex items-center gap-2">
        <svg aria-hidden="true" className="w-4 h-4 -rotate-90" viewBox="0 0 16 16">
          <circle
            cx="8"
            cy="8"
            r={radius}
            className="stroke-gray-700/60"
            strokeWidth="2"
            fill="transparent"
          />
          <circle
            cx="8"
            cy="8"
            r={radius}
            className="stroke-emerald-400 transition-all duration-300"
            strokeWidth="2"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            fill="transparent"
          />
        </svg>
        <span className="text-xs text-content-secondary font-mono">
          {done}/{total}
        </span>
      </div>
    );
  };

  const removalDialog = removal && (
    <ProjectRemovalDialog
      key={removal.project.id}
      project={removal.project}
      initialChoice={removal.choice}
      canDeleteRepositories={canProvisionRepositories}
      onClose={() => setRemoval(null)}
      onArchive={async () => {
        const result = await archiveProject(removal.project.id);
        if (!result) return false;
        setSelectedProjectId(current => current === removal.project.id ? null : current);
        showToast('Project archived', `${removal.project.name} is under Archived on the Projects page.`, 'success');
        return true;
      }}
      onDelete={async options => {
        const deleted = await deleteProject(removal.project.id, options);
        if (!deleted) return false;
        setSelectedProjectId(current => current === removal.project.id ? null : current);
        showToast('Project deleted', options.deleteRepositories
          ? `${removal.project.name}, its linked requests and its repositories were deleted.`
          : `${removal.project.name} and its linked requests were deleted.`, 'success');
        return true;
      }}
    />
  );

  // Board sync can remove the project before its removal request resolves.
  // Replace the page independently so the open confirmation keeps its state.
  const renderPage = (content: React.ReactElement) => (
    <>
      {content}
      {removalDialog}
    </>
  );

  // =========================================================================
  // VIEW 1: PROJECT WORKSPACE
  // =========================================================================
  if (selectedProject) {
    const totalCount = issues.filter(i => i.projectId === selectedProject.id).length;
    const doneCount = issues.filter(i => i.projectId === selectedProject.id && i.status === 'done').length;

    return renderPage(
      <div key={`project:${selectedProject.id}`} className="h-full flex flex-col overflow-hidden bg-shell text-content-secondary select-none font-sans">

        <ProjectRepositoryView
          renderHeader={tabs => (
        <>
        <div className="flex shrink-0 items-center gap-3 bg-shell px-4 py-2 sm:px-5">

          {/* Left: Breadcrumbs navigation */}
          <div className="flex min-w-0 max-w-[32%] shrink-0 items-center gap-2">
            <button
              onClick={() => setSelectedProjectId(null)}
              className="flex shrink-0 items-center gap-1 text-xs text-content-secondary hover:text-content transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden xl:inline">Projects</span>
            </button>

            <span className="text-content-muted font-mono">/</span>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base flex-shrink-0">{selectedProject.icon || '⚡'}</span>
              <h1 title={selectedProject.name} className="truncate text-base font-semibold tracking-tight text-content">
                {selectedProject.name}
              </h1>
              <span className="hidden shrink-0 font-mono text-xs text-content-muted 2xl:inline">#{selectedProject.key}</span>
              <span className="hidden shrink-0 text-xs text-content-muted min-[1800px]:inline">
                · <span className="capitalize">{selectedProject.status.replace('_', ' ')}</span> · {projectRepos.length} {projectRepos.length === 1 ? 'repository' : 'repositories'}
              </span>
            </div>
          </div>

          <div className="ml-auto flex min-w-0 justify-end">{tabs}</div>

          {showAi && can('publish_build') && (
            <button
              type="button"
              onClick={() => setBuildReviewOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-divider bg-selected px-3 py-1.5 text-xs font-medium text-selected-content transition-colors hover:bg-surface-high"
            >
              <Workflow className="h-3.5 w-3.5" aria-hidden />
              Build review
            </button>
          )}
        </div>
        {/* The client stage leads a PM's project: where it is and whose turn it is. */}
        {role === 'pm' && <ProjectStageStrip projectId={selectedProject.id} />}
        </>
          )}
          qaStudio={role==='pm'?<PmProjectQaStudio key={`${activeWorkspaceId}:${selectedProject.id}`} projectId={selectedProject.id} projectName={selectedProject.name}
            feedback={clientId=><ProjectClientPreviewPanel key={clientId} projectId={selectedProject.id} canManage={canEditProjects} conversationOnly requestedClientId={clientId}/>}/>:undefined}
          key={selectedProject.id}
          projectId={selectedProject.id}
          repositories={projectRepos}
          repositoriesLoading={repositoriesLoading}
          initialRepository={repositoryFocus?.projectId === selectedProject.id ? repositoryFocus.repo : undefined}
          onInitialRepositoryApplied={clearRepositoryFocus}
          onManageRepositories={canEditProjects ? () => setResourcesModalOpen(true) : undefined}
          overview={(
            <IssuesView
              embedded
              lockedProjectId={selectedProject.id}
              onOpenNewIssue={canManageIssues ? () => onOpenNewIssue?.() : () => {}}
            />
          )}
          settings={(
            <div className="w-full min-w-0 divide-y divide-divider text-sm">
              <ProjectSettingsSection id="project-about" title="About this project" action={canEditProjects && (
                <button type="button" onClick={() => setEditingProject(selectedProject)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-link hover:bg-surface-high hover:text-link-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
                  <Edit3 className="h-3.5 w-3.5" aria-hidden />Edit project
                </button>
              )}>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-content-muted">Status</dt>
                    <dd className="mt-1 font-medium capitalize text-content">{selectedProject.status.replace('_', ' ')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-content-muted">Priority</dt>
                    <dd className="mt-1 font-medium capitalize text-content">{selectedProject.priority || 'Medium'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-content-muted">Target date</dt>
                    <dd className="mt-1 font-medium text-content">{selectedProject.targetDate || 'No deadline'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-content-muted">Progress</dt>
                    <dd className="mt-1 font-medium tabular-nums text-content">{doneCount} of {totalCount} tasks done</dd>
                  </div>
                </dl>
              </ProjectSettingsSection>
              <ProjectSettingsSection id="project-repos" title="Repositories" action={canEditProjects && (
                <button type="button" onClick={() => setResourcesModalOpen(true)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-link hover:bg-surface-high hover:text-link-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  {canProvisionRepositories ? 'Add repository' : 'Attach existing'}
                </button>
              )}>
                <ProjectResourcesPanel
                  variant="inline"
                  projectId={selectedProject.id}
                  resources={selectedProject.resources || []}
                  onChange={next => updateProject(selectedProject.id, { resources: next })}
                  readOnly={!canEditProjects}
                  canCreateRepository={canProvisionRepositories}
                />
              </ProjectSettingsSection>
              <ProjectSettingsSection id="project-rules" title="Ground rules and context" description="Every build in this project follows these.">
                <p className="max-w-prose select-text whitespace-pre-wrap break-words leading-relaxed text-content-secondary">
                  {selectedProject.description || 'No ground rules yet.'}
                </p>
              </ProjectSettingsSection>
              {role !== 'client' && <ProjectMemorySection key={selectedProject.id} projectId={selectedProject.id} />}
              {showBuildSettings && orchestrationSettings?.autonomy && (
                <ProjectAutonomySection key={selectedProject.id} projectId={selectedProject.id} settings={orchestrationSettings}
                  canEdit={canEditProjects} onSaved={setOrchestrationSettings} />
              )}
              {showBuildSettings && orchestrationSettings && !orchestrationSettings.available && (
                <p role="status" className="py-3 text-status-warning">
                  Builds cannot run on this desktop: {orchestrationSettings.reason ?? 'the build service is unavailable.'}
                </p>
              )}
              {canManageProjects && (
                <ProjectDangerZone projectName={selectedProject.name} repositoryCount={projectRepositories(selectedProject).length}
                  onArchive={() => setRemoval({ project: selectedProject, choice: 'archive' })}
                  onDelete={() => setRemoval({ project: selectedProject, choice: 'delete' })} />
              )}
            </div>
          )}
        />


        {buildReviewOpen && (
          <Modal
            isOpen={true}
            onClose={() => setBuildReviewOpen(false)}
            title="Build review and UAT delivery"
            subtitle={`${selectedProject.name} · review, publish, and enable controlled delivery to UAT`}
            maxWidth="max-w-7xl"
            contentClassName="min-h-0 overflow-y-auto p-0"
          >
            <ProjectBuildReviewView projectId={selectedProject.id} />
          </Modal>
        )}

        {/* ================= RESOURCES MODAL =================
            Repo creation and attachment both changed the project the moment you
            hit the button, so they cannot live behind a Save/Cancel form — this
            dialog keeps the immediate writes and only borrows the room. */}
        {resourcesModalOpen && (
          <Modal
            isOpen={true}
            onClose={() => setResourcesModalOpen(false)}
            title="Project Resources"
            subtitle={canProvisionRepositories
              ? 'Create a repository, or attach an existing repo or local folder.'
              : 'Attach an existing repository or local folder. New repositories are created by a project manager.'}
          >
            <ProjectResourcesPanel
              projectId={selectedProject.id}
              resources={selectedProject.resources || []}
              onChange={(next) => updateProject(selectedProject.id, { resources: next })}
              githubOrg={selectedProject.githubOrg}
              onOrgChange={(org) => updateProject(selectedProject.id, { githubOrg: org })}
              readOnly={!canEditProjects}
              canCreateRepository={canProvisionRepositories}
              onRepositoryCreated={(_repositories, hostingRepository) => {
                setRepositoryFocus({ projectId: selectedProject.id, repo: hostingRepository });
                setResourcesModalOpen(false);
              }}
            />
          </Modal>
        )}

        {/* ================= EDIT PROJECT MODAL ================= */}
        {editingProject && (
          <Modal
            isOpen={true}
            onClose={() => setEditingProject(null)}
            closeDisabled={savingProject}
            title="Edit Project"
            subtitle="Update project details, priority, or target dates."
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                // An empty key would break every issue identifier in the
                // project (`<KEY>-101`), so fall back to a derived one.
                const key = editingProject.key.trim().toUpperCase()
                  || deriveProjectKey(editingProject.name, projects, editingProject.id);
                setSavingProject(true);
                try {
                  const saved = await updateProject(editingProject.id, { ...editingProject, key });
                  if (saved) {
                    setEditingProject(null);
                    showToast('Project saved', 'Ground rules are ready for future Orchestrator builds.', 'success');
                  }
                } finally {
                  setSavingProject(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              {/* Icon, name and key. Creation derives the key and never shows
                  these three, so this is where they stay editable. */}
              <div className="flex items-start gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-content-secondary">Icon</label>
                  <div className="relative group">
                    <div className="w-12 h-[38px] rounded-xl bg-surface-raised border border-divider flex items-center justify-center text-xl cursor-pointer hover:border-divider transition-colors">
                      {editingProject.icon || '⚡'}
                    </div>
                    <div className="absolute top-full left-0 mt-1 p-2 bg-surface-raised border border-divider rounded-xl shadow-2xl z-30 hidden group-hover:grid grid-cols-4 gap-1.5 w-40">
                      {['⚡', '🎨', '🚀', '🛡️', '💳', '🧠', '📦', '🌐', '⚙️', '🎯', '📱', '🔒'].map(emoji => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setEditingProject({ ...editingProject, icon: emoji })}
                          className="w-8 h-8 rounded-lg hover:bg-surface-high flex items-center justify-center text-lg transition-colors"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-content-secondary mb-1">Project Name</label>
                  <input
                    type="text"
                    value={editingProject.name}
                    onChange={(e) => setEditingProject({ ...editingProject, name: e.target.value })}
                    className="w-full bg-surface-raised border border-control rounded-xl px-3 py-2 text-content focus:outline-none focus:border-control"
                  />
                </div>

                <div className="w-24">
                  <label htmlFor="edit-project-key" className="block text-[11px] font-medium text-content-secondary mb-1">Key</label>
                  <input
                    id="edit-project-key"
                    type="text"
                    maxLength={5}
                    value={editingProject.key}
                    onChange={(e) => setEditingProject({ ...editingProject, key: e.target.value.toUpperCase() })}
                    className="w-full bg-surface-raised border border-control rounded-xl px-3 py-2 text-content font-mono uppercase text-center focus:outline-none focus:border-control"
                  />
                </div>
              </div>

              {/* The daemon enforces UNIQUE on key, and the write fails silently
                  from the user's side. Catch the clash before they hit Save. */}
              {keyCollision && (
                <p className="text-[11px] text-status-warning">
                  Key <span className="font-mono">{editingProject.key.toUpperCase()}</span> is already
                  used by another project. Saving will fail — try{' '}
                  <span className="font-mono">
                    {deriveProjectKey(editingProject.name, projects, editingProject.id)}
                  </span>.
                </p>
              )}

              <div>
                <label htmlFor="edit-project-goal" className="block text-[11px] font-medium text-content-secondary mb-1">
                  Goal & Ground Rules (Agent Context)
                </label>
                <textarea
                    id="edit-project-goal"
                  rows={3}
                  maxLength={8000}
                  value={editingProject.description ?? ''}
                  onChange={(e) => setEditingProject({ ...editingProject, description: e.target.value })}
                  className="w-full bg-surface-raised border border-control rounded-xl p-3 text-content focus:outline-none focus:border-control font-mono text-[11px]"
                />
                <p className="mt-1 text-right text-[10px] text-content-muted">{(editingProject.description ?? '').length.toLocaleString()} / 8,000 characters</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-project-status" className="block text-[11px] font-medium text-content-secondary mb-1">Status</label>
                  <select
                    id="edit-project-status"
                    value={editingProject.status}
                    onChange={(e) => setEditingProject({ ...editingProject, status: e.target.value as ProjectStatus })}
                    className="w-full bg-surface-raised border border-control rounded-xl px-3 py-2 text-content focus:outline-none focus:border-control"
                  >
                    <option value="planned">Planned</option>
                    <option value="in_progress">In progress</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-project-priority" className="block text-[11px] font-medium text-content-secondary mb-1">Priority</label>
                  <select
                    id="edit-project-priority"
                    value={editingProject.priority || 'none'}
                    onChange={(e) => setEditingProject({ ...editingProject, priority: e.target.value as ProjectPriority })}
                    className="w-full bg-surface-raised border border-control rounded-xl px-3 py-2 text-content focus:outline-none focus:border-control"
                  >
                    <option value="none">No priority</option>
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-divider bg-selected p-3"><Workflow className="mt-0.5 h-4 w-4 shrink-0 text-link" /><div><div className="text-xs font-medium text-link">Orchestrator leads every product build</div><p className="mt-1 text-[11px] leading-5 text-content-secondary">It prepares the work plan, chooses specialists, and shows the assignments before they start.</p></div></div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-project-start-date" className="block text-[11px] font-medium text-content-secondary mb-1">Start Date</label>
                  <DatePicker
                    id="edit-project-start-date"
                    aria-label="Project start date"
                    value={editingProject.startDate || ''}
                    onChange={value => setEditingProject({ ...editingProject, startDate: value })}
                    buttonClassName="h-9 w-full justify-start text-left font-mono"
                    className="w-full"
                  />
                </div>

                <div>
                  <label htmlFor="edit-project-target-date" className="block text-[11px] font-medium text-content-secondary mb-1">Target Date</label>
                  <DatePicker
                    id="edit-project-target-date"
                    aria-label="Project target date"
                    value={editingProject.targetDate || ''}
                    onChange={value => setEditingProject({ ...editingProject, targetDate: value })}
                    buttonClassName="h-9 w-full justify-start text-left font-mono"
                    className="w-full"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-divider">
                {canManageProjects ? (
                  <button
                    type="button"
                    disabled={savingProject}
                    onClick={() => {
                      setRemoval({ project: editingProject, choice: 'archive' });
                      setEditingProject(null);
                    }}
                    className="flex items-center gap-1 text-status-danger hover:text-status-danger"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive or delete…</span>
                  </button>
                ) : <span />}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingProject(null)}
                    disabled={savingProject}
                    className="px-3 py-1.5 rounded-xl text-content-secondary hover:text-content"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingProject || keyCollision}
                    className="px-4 py-1.5 rounded-xl bg-action hover:bg-action-hover text-on-action font-medium"
                  >
                    {savingProject ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            </form>
          </Modal>
        )}

      </div>
    );
  }

  // =========================================================================
  // VIEW 2: MAIN PROJECTS TABLE LIST
  // =========================================================================
  return renderPage(
    <div key="projects-list" className="relative flex h-full flex-col space-y-5 overflow-y-auto bg-shell p-5 text-content-secondary select-none font-sans pt-3 lg:p-6 lg:pt-3">

      {/* The open tab already names the page; the heading is for screen readers and
          sits inside the first row so the page's spacing leaves no gap above it.
          With no projects yet, the empty state below offers "Create project". */}
      {projects.length === 0 && <h1 className="sr-only">Projects</h1>}

      {/* ================= SEARCH & ACTION ROW ================= */}
      {projects.length > 0 && (
      <div className="flex items-center justify-between gap-4">
        <h1 className="sr-only">Projects</h1>
        {/* Left: Search input */}
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-content-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search projects..."
            className="w-full bg-surface border border-divider rounded-md pl-8 pr-3 py-1.5 text-xs text-content placeholder-content-muted focus:outline-none focus:border-control transition-colors"
          />
        </div>

        {/* Right: Action Buttons (Filter, Created Sort, Table view) */}
        <div className="flex items-center gap-2 relative">

          {canManageProjects && (
            <button
              onClick={() => setCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-action hover:bg-action-hover text-xs font-medium text-on-action transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New project</span>
            </button>
          )}

          {/* Filter Button */}
          <div className="relative">
            <button
              onClick={() => {
                setFilterDropdownOpen(prev => !prev);
                setSortDropdownOpen(false);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                statusFilter !== 'all' || priorityFilter !== 'all'
                  ? 'bg-selected text-selected-content border-divider'
                  : 'bg-transparent hover:bg-surface-high text-content-secondary hover:text-content border-transparent'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filter</span>
            </button>

            {/* Filter Dropdown */}
            {filterDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-52 p-2 rounded-xl bg-surface-raised border border-divider shadow-2xl z-30 space-y-2 text-xs">
                <div>
                  <div className="text-[10px] font-mono uppercase text-content-secondary px-2 py-1">Status</div>
                  {['all', 'in_progress', 'planned', 'paused', 'completed'].map((st) => (
                    <button
                      key={st}
                      onClick={() => {
                        setStatusFilter(st);
                        setFilterDropdownOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1 rounded-lg capitalize flex items-center justify-between ${
                        statusFilter === st ? 'bg-surface-raised text-content font-semibold' : 'text-content-secondary hover:text-content'
                      }`}
                    >
                      <span>{st.replace('_', ' ')}</span>
                      {statusFilter === st && <Check className="w-3 h-3 text-status-success" />}
                    </button>
                  ))}
                </div>

                <div className="pt-1 border-t border-divider">
                  <div className="text-[10px] font-mono uppercase text-content-secondary px-2 py-1">Priority</div>
                  {['all', 'urgent', 'high', 'medium', 'low', 'none'].map((pr) => (
                    <button
                      key={pr}
                      onClick={() => {
                        setPriorityFilter(pr);
                        setFilterDropdownOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1 rounded-lg capitalize flex items-center justify-between ${
                        priorityFilter === pr ? 'bg-surface-raised text-content font-semibold' : 'text-content-secondary hover:text-content'
                      }`}
                    >
                      <span>{pr === 'all' ? 'All priorities' : pr}</span>
                      {priorityFilter === pr && <Check className="w-3 h-3 text-status-success" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sort Button */}
          <div className="relative">
            <button
              onClick={() => {
                setSortDropdownOpen(prev => !prev);
                setFilterDropdownOpen(false);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-content-secondary hover:text-content hover:bg-surface-high transition-colors"
            >
              {sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
              <span>{sortBy === 'name' ? 'Name' : sortBy === 'progress' ? 'Progress' : sortBy === 'targetDate' ? 'Target date' : 'Created'}</span>
            </button>

            {/* Sort Dropdown */}
            {sortDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-44 p-2 rounded-xl bg-surface-raised border border-divider shadow-2xl z-30 space-y-1 text-xs">
                {(['createdAt', 'name', 'progress', 'targetDate'] as const).map((field) => (
                  <button
                    key={field}
                    onClick={() => {
                      setSortBy(field);
                      setSortDropdownOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between ${
                      sortBy === field ? 'bg-surface-raised text-content font-semibold' : 'text-content-secondary hover:text-content hover:bg-surface-high'
                    }`}
                  >
                    <span className="capitalize">{field === 'createdAt' ? 'Created time' : field === 'targetDate' ? 'Target date' : field}</span>
                    {sortBy === field && <Check className="w-3 h-3 text-status-success" />}
                  </button>
                ))}
                <div className="pt-1 border-t border-divider">
                  <button
                    onClick={() => {
                      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                      setSortDropdownOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-content-secondary hover:text-content hover:bg-surface-high flex items-center justify-between"
                  >
                    <span>Direction</span>
                    <span className="font-mono text-[10px] text-link uppercase">{sortOrder}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      </div>
      )}

      {/* ================= MINIMALIST PROJECTS TABLE ================= */}
      {workspaceLoading && !projects.length ? <LoadingRows label="Loading projects" layout="table" rows={5} /> : filteredProjects.length === 0 ? (
        <div className="flex min-h-[280px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-divider bg-surface/30 px-6 py-12 text-center">
          <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-selected text-selected-content ring-1 ring-inset ring-selected-content/20">
            <Folder className="h-5 w-5" />
          </span>
          <h2 className="text-sm font-semibold text-content">
            {projects.length === 0
              ? (canManageProjects ? 'Start with a project' : 'Waiting for a PM to create a project')
              : 'No projects match your filters'}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-content-muted">
            {projects.length === 0
              ? (canManageProjects
                ? (showAi ? 'Projects keep tasks, agents, and connected resources organized in one place.' : 'Projects keep your tasks and delivery progress organized in one place.')
                : 'Projects and repositories will appear here when a project manager initiates them for this workspace.')
              : 'Try a different search or clear the active filters to see more projects.'}
          </p>
          {projects.length === 0 ? (
            canManageProjects ? (
              <button
                onClick={() => setCreateModalOpen(true)}
                className="mt-5 flex items-center gap-1.5 rounded-lg bg-action px-3 py-1.5 text-xs font-semibold text-on-action transition-colors hover:bg-action-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create project</span>
              </button>
            ) : null
          ) : (
            <button
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setPriorityFilter('all');
              }}
              className="mt-5 rounded-lg border border-divider px-3 py-1.5 text-xs font-medium text-content-secondary transition-colors hover:bg-surface-high hover:text-content"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="w-full">
          {/* Table Column Headers */}
          <div className="grid grid-cols-12 gap-4 border-b border-divider px-4 py-2 text-xs font-normal text-content-muted">
            <div className="col-span-5">Name</div>
            <div className="col-span-2">Status</div>
            <div className="col-span-2">Priority</div>
            <div className="col-span-1 text-left">Progress</div>
            <div className="col-span-2 flex items-center justify-end gap-1 text-right">
              <span>Created</span>
              <ArrowDown className="h-3 w-3 text-content-muted" />
            </div>
          </div>

          {/* Table Rows */}
          <div className="divide-y divide-divider">
            {filteredProjects.map((project) => {
            const prIssues = issues.filter(i => i.projectId === project.id);
            const totalIssues = prIssues.length || project.totalIssues || 0;
            const doneIssues = prIssues.length > 0
              ? prIssues.filter(i => i.status === 'done').length
              : (project.completedIssues || 0);

              return (
                <div
                  key={project.id}
                  onClick={() => setSelectedProjectId(project.id)}
                  className="group grid grid-cols-12 items-center gap-4 px-4 py-3.5 text-xs transition-colors hover:bg-surface-high"
                >
                {/* 1. Name with Emoji / Icon */}
                <div className="col-span-5 flex items-center gap-3 min-w-0">
                  <span className="text-base flex-shrink-0">{project.icon || '⚡'}</span>
                  <span className="font-medium text-content truncate group-hover:text-content">
                    {project.name}
                  </span>
                </div>

                {/* 2. Status Dot */}
                <div className="col-span-2 flex items-center gap-1.5 text-content-secondary font-mono text-[11px]">
                  <span className={`w-1.5 h-1.5 rounded-full ${
                    project.status === 'in_progress' ? 'bg-cyan-400' :
                    project.status === 'completed' ? 'bg-emerald-400' :
                    project.status === 'paused' ? 'bg-amber-400' : 'bg-gray-500'
                  }`} />
                  <span className="capitalize">
                    {project.status.replace('_', ' ')}
                  </span>
                </div>

                {/* 3. Priority */}
                <div className="col-span-2 flex items-center gap-1.5 text-content-secondary">
                  {project.priority === 'urgent' ? (
                    <div className="flex items-center gap-1.5 text-status-danger">
                      <Flame className="w-3.5 h-3.5" />
                      <span>Urgent</span>
                    </div>
                  ) : project.priority === 'high' ? (
                    <span className="text-status-warning">High</span>
                  ) : project.priority === 'medium' ? (
                    <span className="text-status-info">Medium</span>
                  ) : project.priority === 'low' ? (
                    <span className="text-content-secondary">Low</span>
                  ) : (
                    <div className="flex items-center gap-1.5 text-content-muted">
                      <Minus className="w-3.5 h-3.5" />
                      <span>No priority</span>
                    </div>
                  )}
                </div>

                {/* 4. Progress (Circular Ring) */}
                <div className="col-span-1">
                  {renderProgressRing(doneIssues, totalIssues)}
                </div>

                {/* 6. Created */}
                <div className="col-span-2 text-right text-xs text-content-muted tabular-nums">
                  {project.createdAt ? new Date(project.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= CREATE PROJECT MODAL ================= */}
      <ArchivedProjects
        projects={archivedProjects}
        canManage={canManageProjects}
        onRestore={async project => {
          const result = await restoreProject(project.id);
          if (result) {
            setSelectedProjectId(project.id);
            showToast('Project restored', `${project.name} is back on the project list.`, 'success');
          }
        }}
        onDelete={project => setRemoval({ project, choice: 'delete' })}
      />
      <CreateProjectModal
        isOpen={createModalOpen && canManageProjects}
        onClose={() => setCreateModalOpen(false)}
        // Land inside the new project rather than back on the list.
        onCreated={(project) => setSelectedProjectId(project.id)}
      />

    </div>
  );
};
