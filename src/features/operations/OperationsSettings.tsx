import { useState } from 'react';
import type { KpiValue, OperationsSnapshot } from '@/shared/types/operations';
import { useOperationsApi } from './operationsApi';
import { FormRow, TargetsView } from './TargetsView';
import { headRow, quietButton, row, StatusText, table, th } from './ui';

/**
 * The Operations Center's settings: which projects are counted, and every
 * target it measures against. Rarely changed, so it sits last in the menu.
 */

/** Names that read like a test or demo project, so they can be suggested for leaving out. */
const TEST_NAME = /\b(test|e2e|demo|sample|dummy)\b|^project [a-z0-9]$/i;

interface ProjectRow { projectId: string; projectName: string; workspaceId: string; workspaceName: string; excluded: boolean }

/** Every active project, counted or left out, with the switch between the two. */
function ProjectsCounted({ snapshot, canManage, onSaved, notify }: Readonly<{
  snapshot: OperationsSnapshot; canManage: boolean; onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
}>) {
  const api = useOperationsApi();
  const [saving, setSaving] = useState<string | null>(null);
  const workspaceIdOf = (name: string | undefined) => snapshot.workspaces?.find(workspace => workspace.name === name)?.id ?? '';
  const rows: ProjectRow[] = [
    ...snapshot.projects.map(project => ({ projectId: project.projectId, projectName: project.projectName,
      workspaceId: project.workspaceId ?? workspaceIdOf(project.workspaceName), workspaceName: project.workspaceName ?? '', excluded: false })),
    ...(snapshot.excludedProjects ?? []).map(project => ({ ...project, excluded: true })),
  ].sort((a, b) => a.projectName.localeCompare(b.projectName));
  const showWorkspace = new Set(rows.map(item => item.workspaceName)).size > 1;

  const change = async (project: ProjectRow, leaveOut: boolean) => {
    setSaving(project.projectId);
    try {
      await api.setProjectExcluded(project.workspaceId, project.projectId, leaveOut);
      await onSaved();
      notify(leaveOut ? `${project.projectName} is left out of the Operations Center` : `${project.projectName} is counted again`, undefined, 'success');
    } catch (cause) {
      notify('The project was not changed', cause instanceof Error ? cause.message : String(cause), 'error');
    } finally { setSaving(null); }
  };

  return <FormRow title="Projects counted" description="Leave out test and demo projects: their requests, sites and releases stop counting on Today, Requests, Live sites and Reports. The project itself is unchanged, and you can count it again at any time.">
    {!rows.length ? <p className="text-[14px] text-content-muted">No active projects yet.</p> : <div className="overflow-x-auto">
      <table className={`${table} min-w-[520px] max-w-3xl`}>
        <thead><tr className={headRow}><th className={th}>Project</th><th className={th}>In the Operations Center</th><th className={th}><span className="sr-only">Change</span></th></tr></thead>
        <tbody>{rows.map(project => {
          const action = project.excluded ? 'Count again' : 'Leave out';
          return <tr key={project.projectId} className={`${row} h-14`}>
          <td className="max-w-[320px] pr-4">
            <div className="truncate text-content">{project.projectName}</div>
            <div className="truncate text-[12px] text-content-muted">{[showWorkspace ? project.workspaceName : null,
              !project.excluded && TEST_NAME.test(project.projectName) ? 'Looks like a test project' : null].filter(Boolean).join(' · ')}</div>
          </td>
          <td className="pr-4">{project.excluded ? <StatusText tone="muted">Left out</StatusText> : <StatusText tone="success">Counted</StatusText>}</td>
          <td className="text-right">{canManage && <button type="button" className={`${quietButton} h-7`} disabled={saving !== null}
            onClick={() => void change(project, !project.excluded)}>{saving === project.projectId ? 'Saving…' : action}</button>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </FormRow>;
}

export function OperationsSettings({ snapshot, kpis, canManage, onSaved, notify, showCodes }: Readonly<{
  snapshot: OperationsSnapshot; kpis: KpiValue[] | null; canManage: boolean; onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void; showCodes: boolean;
}>) {
  return <div>
    <ProjectsCounted snapshot={snapshot} canManage={canManage} onSaved={onSaved} notify={notify} />
    <div className="border-t border-divider pt-6">
      <TargetsView snapshot={snapshot} kpis={kpis} canManage={canManage} onSaved={onSaved} notify={notify} showCodes={showCodes} />
    </div>
  </div>;
}
