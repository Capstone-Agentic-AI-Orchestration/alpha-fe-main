import type { ReactNode } from 'react';
import { Archive, Trash2 } from 'lucide-react';

import { ProjectSettingsSection } from './ProjectSettingsSection';

interface ProjectDangerZoneProps {
  projectName: string;
  /** Number of GitHub repositories linked to the project, for the delete warning. */
  repositoryCount: number;
  onArchive: () => void;
  onDelete: () => void;
}

/**
 * The end of a project's Settings: archive it (reversible) or delete it for good. Both open the
 * Archive or delete dialog, which explains what goes and asks for the project key before deleting.
 */
export function ProjectDangerZone({ projectName, repositoryCount, onArchive, onDelete }: ProjectDangerZoneProps) {
  const repositories = repositoryCount === 1 ? 'its repository' : `its ${repositoryCount} repositories`;
  const readOnly = repositoryCount ? ' and makes ' + repositories + ' read-only on GitHub' : '';
  const alsoRepositories = repositoryCount ? '. You can also delete ' + repositories + ' and their hosting' : '';
  const row = (title: string, body: string, button: ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
      <div className="min-w-0 max-w-prose">
        <p className="text-[13px] font-medium text-content">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-content-secondary">{body}</p>
      </div>
      {button}
    </div>
  );
  return (
    <ProjectSettingsSection id="project-danger-zone" title="Danger zone" description="Remove this project from the workspace.">
      <div className="divide-y divide-status-danger-border rounded-xl border border-status-danger-border">
        {row('Archive this project',
          `Hides ${projectName} from project lists and boards${readOnly}. Tasks and history stay, and you can restore it from Archived on the Projects page.`,
          <button type="button" onClick={onArchive}
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-control px-3 text-xs font-medium text-content hover:bg-surface-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
            <Archive className="h-3.5 w-3.5" aria-hidden />Archive project
          </button>)}
        {row('Delete this project',
          `Permanently deletes ${projectName}, its tasks, history and linked client requests${alsoRepositories}. This can’t be undone.`,
          <button type="button" onClick={onDelete}
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-status-danger-border bg-status-danger-subtle px-3 text-xs font-medium text-status-danger hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-status-danger">
            <Trash2 className="h-3.5 w-3.5" aria-hidden />Delete project
          </button>)}
      </div>
    </ProjectSettingsSection>
  );
}

