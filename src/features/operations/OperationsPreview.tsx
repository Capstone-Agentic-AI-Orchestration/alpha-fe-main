import { PreviewAppearanceSelect } from '@/shared/theme/view/PreviewAppearanceSelect';
import { useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import alphaMarkUrl from '@/assets/alpha-mark.png';
import type { OperationsSnapshot, ServiceLevelReport } from '@/shared/types/operations';
import { OperationsCenter, type OperationsData } from './OperationsCenter';
import { OperationsApiContext, type OperationsApi } from './operationsApi';
import { OPERATIONS_VIEWS, operationsViewOf, type OperationsView } from './operationsViews';
import { previewReport, previewSnapshot } from './operationsPreviewFixtures';

/**
 * Development only (`?operations-preview` on localhost): the real Operations
 * Center with sample data, inside a stand-in for the app's left panel. Saves
 * change the sample data. The switches at the bottom of the panel show the
 * loading, error and empty states and a reader who cannot change targets.
 * Never part of a production build (see AppEntry).
 */

type State = 'data' | 'loading' | 'error' | 'empty';
const wait = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), 350));

export default function OperationsPreview() {
  const [panel, setPanel] = useState<OperationsView>(() => operationsViewOf(new URLSearchParams(location.search).get('view')));
  // Projects left out of the Operations Center in this preview.
  const [excluded, setExcluded] = useState<string[]>([]);
  const [workspace, setWorkspace] = useState('all');
  const [state, setState] = useState<State>('data');
  const [canManage, setCanManage] = useState(true);
  const [live, setLive] = useState(true);
  const [snapshot, setSnapshot] = useState<OperationsSnapshot>(previewSnapshot);
  const [report, setReport] = useState<ServiceLevelReport>(previewReport);
  const [toast, setToast] = useState<{ title: string; detail?: string; tone?: string } | null>(null);

  const notify = (title: string, detail?: string, tone?: 'success' | 'error') => {
    setToast({ title, detail, tone });
    window.setTimeout(() => setToast(current => current?.title === title ? null : current), 3500);
  };

  const api = useMemo<OperationsApi>(() => ({
    setUptimeTarget: target => { setSnapshot(current => ({ ...current, summary: { ...current.summary, productionTargetPercent: target } })); return wait({ targetPercent: target }); },
    setTicketPolicies: (policies, remove = []) => {
      setSnapshot(current => ({ ...current, ticketPolicies: [
        ...current.ticketPolicies.filter(policy => !policies.some(item => item.priority === policy.priority) && !remove.includes(policy.priority)),
        ...policies.map(policy => ({ ...policy, updatedBy: 'preview', updatedAt: new Date().toISOString() })),
      ] }));
      return wait({ success: true });
    },
    setTicketPriority: (ticketId, priority) => {
      setSnapshot(current => ({ ...current, tickets: current.tickets.map(ticket => ticket.id === ticketId ? { ...ticket, priority } : ticket) }));
      return wait({ success: true });
    },
    setKpiTargets: targets => {
      setReport(current => ({ ...current, kpis: current.kpis.map(kpi => {
        const change = targets.find(item => item.kpi === kpi.id);
        if (!change) return kpi;
        const target = change.value;
        const gap = target === null || kpi.value === null ? null : kpi.direction === 'higher' ? target - kpi.value : kpi.value - target;
        return { ...kpi, target, targetSource: target === null ? null : 'set', gap };
      }) }));
      return wait({ success: true });
    },
    createImprovement: input => {
      const kpi = report.kpis.find(item => item.id === input.kpi);
      const now = new Date().toISOString();
      setReport(current => ({ ...current, improvements: [{ id: `imp-${Date.now()}`, ...input, status: 'proposed', baselineValue: kpi?.value ?? null, baselineAt: now,
        currentValue: kpi?.value ?? null, outcomeValue: null, achieved: false, completedAt: null, createdBy: 'preview', createdAt: now, updatedAt: now }, ...current.improvements] }));
      return wait({ id: 'new', baselineValue: kpi?.value ?? null }) as ReturnType<OperationsApi['createImprovement']>;
    },
    updateImprovement: (id, input) => {
      setReport(current => ({ ...current, improvements: current.improvements.map(item => item.id === id ? { ...item, ...input } : item) }));
      return wait({ success: true }) as unknown as ReturnType<OperationsApi['updateImprovement']>;
    },
    getTicketMessages: () => wait({ messages: [
      { id: 'm1', authorKind: 'client', body: 'Hi! Customers say the checkout spins forever when they pay with a saved card.', createdAt: new Date(Date.now() - 320 * 60_000).toISOString() },
      { id: 'm2', authorKind: 'pm', body: 'Thanks for flagging this. We are looking into it now and will update you within the hour.', createdAt: new Date(Date.now() - 300 * 60_000).toISOString() },
    ] }),
    setProjectExcluded: (_workspaceId, projectId, leaveOut) => {
      setExcluded(current => leaveOut ? [...current, projectId] : current.filter(id => id !== projectId));
      return wait({ success: true });
    },
  }) as OperationsApi, [report.kpis]);

  const filtered = useMemo<OperationsSnapshot>(() => {
    const name = snapshot.workspaces?.find(item => item.id === workspace)?.name;
    const keep = <T extends { workspaceName?: string | null; projectId?: string | null }>(items: T[]) => items.filter(item =>
      (workspace === 'all' || item.workspaceName === name) && !(item.projectId && excluded.includes(item.projectId)));
    const excludedProjects = snapshot.projects.filter(project => excluded.includes(project.projectId)).map(project => ({
      projectId: project.projectId, projectName: project.projectName, workspaceId: project.workspaceId ?? '', workspaceName: project.workspaceName ?? '', excludedAt: null }));
    return { ...snapshot, tickets: keep(snapshot.tickets), targets: keep(snapshot.targets), incidents: keep(snapshot.incidents), deployments: keep(snapshot.deployments),
      projects: keep(snapshot.projects), milestones: keep(snapshot.milestones), excludedProjects };
  }, [snapshot, workspace, excluded]);
  const filteredReport = useMemo<ServiceLevelReport>(() => ({ ...report, projects: report.projects.filter(project => !excluded.includes(project.projectId)) }), [report, excluded]);

  const data: OperationsData = {
    snapshot: state === 'data' ? filtered : null, report: state === 'data' ? filteredReport : null,
    loading: state === 'loading', refreshing: false, live,
    error: state === 'error' ? 'The server did not answer (sample error).' : null,
    reportError: state === 'error' ? 'The server did not answer (sample error).' : null,
  };

  const select = 'h-8 w-full rounded-md border border-divider bg-canvas px-2 text-xs text-content';
  return <OperationsApiContext.Provider value={api}>
    <div className="flex h-dvh w-full overflow-hidden bg-background font-sans text-sm text-content">
      <aside aria-label="Admin navigation (preview)" className="theme-navigation hidden h-full w-60 md:flex shrink-0 flex-col border-r border-divider bg-shell px-3 py-3 text-content-secondary">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-surface-raised ring-1 ring-inset ring-content/[0.08]"><img src={alphaMarkUrl} alt="" className="h-7 w-6 object-contain" /></span>
          <span className="truncate text-sm font-semibold text-content">Alpha · Admin</span>
        </div>
        <h3 className="mt-4 flex h-7 items-end px-2 pb-1 text-[11px] font-medium text-content-muted">Operations Center</h3>
        <nav className="flex flex-col gap-0.5">
          {OPERATIONS_VIEWS.map(view => {
            const active = view.id === panel;
            const Icon = view.icon;
            return <button key={view.id} type="button" aria-current={active ? 'page' : undefined} onClick={() => setPanel(view.id)}
              className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] transition-colors ${active ? 'bg-selected font-medium text-selected-content' : 'hover:bg-surface-high hover:text-content'}`}>
              <span className={active ? 'text-link' : 'text-content-muted'}><Icon className="h-4 w-4" /></span><span className="truncate">{view.label}</span>
            </button>;
          })}
        </nav>
        <div className="mt-auto space-y-2 border-t border-divider pt-3 text-[11px]">
          <p className="flex items-center gap-1.5 font-medium text-content-secondary"><FlaskConical className="h-3.5 w-3.5" />Preview · sample data</p>
          <label className="grid gap-1">State<select className={select} value={state} onChange={event => setState(event.target.value as State)}>
            <option value="data">With data</option><option value="loading">Loading</option><option value="error">Error</option><option value="empty">Empty</option></select></label>
          <label className="grid gap-1">Reader<select className={select} value={canManage ? 'manager' : 'viewer'} onChange={event => setCanManage(event.target.value === 'manager')}>
            <option value="manager">Can change targets</option><option value="viewer">Read only</option></select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={live} onChange={event => setLive(event.target.checked)} />Live updates</label>
          <button type="button" className="text-link hover:underline" onClick={() => { setSnapshot(previewSnapshot()); setReport(previewReport()); }}>Reset sample data</button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex justify-end border-b border-divider bg-surface px-4 py-2"><PreviewAppearanceSelect /></div>
        <label className="flex items-center gap-2 border-b border-divider bg-shell px-4 py-2 text-[11px] text-content-muted md:hidden">Preview view
          <select className={select} value={panel} onChange={event => setPanel(event.target.value as OperationsView)}>
            {OPERATIONS_VIEWS.map(view => <option key={view.id} value={view.id}>{view.label}</option>)}
          </select></label>
        <div className="min-h-0 flex-1"><OperationsCenter panel={panel} onPanel={setPanel} workspace={workspace} onWorkspace={setWorkspace} data={data}
          reload={() => undefined} canManage={canManage} notify={notify} /></div>
      </div>
      {toast && <div role="status" className={`fixed bottom-4 right-4 z-50 max-w-sm rounded-md border px-4 py-3 text-xs shadow-lg ${toast.tone === 'error' ? 'border-status-danger-border bg-status-danger-subtle text-status-danger' : 'border-divider bg-surface-raised text-content'}`}>
        <div className="font-medium">{toast.title}</div>{toast.detail && <div className="mt-1 text-content-secondary">{toast.detail}</div>}
      </div>}
    </div>
  </OperationsApiContext.Provider>;
}
