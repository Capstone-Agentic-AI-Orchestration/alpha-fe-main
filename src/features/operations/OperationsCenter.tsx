import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { LoadingRows } from '@/shared/components/ui/skeleton';
import { Modal } from '@/shared/components/Modal';
import type { KpiId, OperationsSnapshot, OperationsTicket, ServiceLevelReport, TicketPriority } from '@/shared/types/operations';
import { LiveSitesView, OutageList, ReleaseTable, SitesTable, type SitesTab } from './LiveSitesView';
import { OperationsSettings } from './OperationsSettings';
import { ReportsView, type ReportsTab } from './ReportsView';
import { RequestDetail } from './RequestDetail';
import { RequestMonitor, type RequestFilter } from './RequestMonitor';
import { KpiDetail, SummarySkeleton } from './ServiceLevelOverview';
import { TodayView, type TodayAction } from './TodayView';
import { useOperationsApi } from './operationsApi';
import { OPERATIONS_VIEWS, type OperationsView } from './operationsViews';
import { dateOnly, priorityLabel, SlaMetricCell, slaSourceLabel, StatePill, TicketReference } from './slaCells';
import { headRow, pageWidth, row, table, th, useShowCodes, ViewHeader } from './ui';

/**
 * The Operations Center itself, given its data: the view's header, the view,
 * a request opened in full and a metric's detail dialog. OperationsCenterView
 * connects it to the app (who is reading, the live data); the development
 * preview gives it sample data.
 */

/** Views sized to the window on a desktop or projector (the `fit:` variant); the rest scroll. Reports fits on its Projects tab. */
const FITS = new Set<OperationsView>(['today', 'requests']);
/** Metrics with records behind them, listed in their detail view. */
const WITH_RECORDS = new Set<KpiId>(['availability', 'sla_breaches', 'at_risk_tickets', 'milestone_on_time', 'mtrs_minutes', 'change_success',
  'response_compliance', 'resolution_compliance']);

export interface OperationsData {
  snapshot: OperationsSnapshot | null; report: ServiceLevelReport | null;
  loading: boolean; refreshing: boolean; error: string | null; reportError: string | null; live: boolean;
}

function Problem({ title, detail, onRetry }: Readonly<{ title: string; detail: string; onRetry: () => void }>) {
  return <div role="alert" className="flex items-start gap-3 rounded-md border border-status-danger-border bg-status-danger-subtle p-3 text-[14px] text-status-danger">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div className="min-w-0"><div className="font-semibold">{title}</div><div className="mt-1 break-words">{detail}</div></div>
    <button type="button" onClick={onRetry} className="ml-auto shrink-0 rounded px-2 py-1 font-medium hover:bg-status-danger/10">Try again</button>
  </div>;
}

/** Waits for the service level report: its error with a retry, or a loading state, then the view. */
function ReportGate({ report, error, shownError, loading, onRetry, children }: Readonly<{
  report: ServiceLevelReport | null; error: string | null; shownError: string | null; loading: ReactNode; onRetry: () => void; children: (report: ServiceLevelReport) => ReactNode;
}>) {
  if (report) return <>{children(report)}</>;
  // The same failure is already said once at the top of the view.
  if (error && error === shownError) return null;
  if (error) return <Problem title="Service levels could not be measured" detail={error} onRetry={onRetry} />;
  return <>{loading}</>;
}

/** The records behind one metric: what a number on the overview was measured from. */
function DrillRecords({ target, snapshot, report, showWorkspace }: Readonly<{ target: KpiId; snapshot: OperationsSnapshot; report: ServiceLevelReport; showWorkspace: boolean }>) {
  const ticketList = (tickets: OperationsTicket[], empty: string) => tickets.length
    ? <div className="overflow-x-auto"><table className={`${table} min-w-[640px]`}>
      <thead><tr className={headRow}><th className={th}>Request</th><th className={th}>Priority</th><th className={th}>First reply</th><th className={th}>Finish</th></tr></thead>
      <tbody>{tickets.map(ticket => <tr key={ticket.id} className={`${row} h-16`}>
        <td className="max-w-[280px] pr-4"><div className="truncate text-content"><TicketReference reference={ticket.reference} />{ticket.title}</div>
          <div className="text-[12px] text-content-muted">Targets: {slaSourceLabel(ticket)}</div></td>
        <td className="pr-4 text-content-secondary">{priorityLabel(ticket.priority)}</td>
        <td className="pr-4"><SlaMetricCell metric={ticket.response} /></td>
        <td><SlaMetricCell metric={ticket.resolution} /></td>
      </tr>)}</tbody>
    </table></div>
    : <p className="py-6 text-[14px] text-content-muted">{empty}</p>;
  const since = Date.now() - report.periodDays * 86_400_000;
  const stoppedRecently = (stoppedAt: string | null) => stoppedAt !== null && Date.parse(stoppedAt) >= since;
  const live = snapshot.deployments.filter(deployment => deployment.environment === 'production');
  switch (target) {
    case 'sla_breaches': {
      const ids = new Set(report.breachedTicketIds);
      return ticketList(snapshot.tickets.filter(ticket => ids.has(ticket.id)), 'No request was late in the last 30 days.');
    }
    case 'at_risk_tickets': {
      const ids = new Set(report.atRiskTicketIds);
      return ticketList(snapshot.tickets.filter(ticket => ids.has(ticket.id)), 'No open request is close to its targets.');
    }
    case 'response_compliance':
      return ticketList(snapshot.tickets.filter(ticket => ['met', 'breached'].includes(ticket.response.state) && stoppedRecently(ticket.response.stoppedAt)),
        'No request with a reply target was answered in the last 30 days.');
    case 'resolution_compliance':
      return ticketList(snapshot.tickets.filter(ticket => ['met', 'breached'].includes(ticket.resolution.state) && stoppedRecently(ticket.resolution.stoppedAt)),
        'No request with a finish target was finished in the last 30 days.');
    case 'availability':
      return <div className="space-y-5">
        <SitesTable targets={snapshot.targets.filter(item => item.environment === 'production')} targetPercent={snapshot.summary.productionTargetPercent} showWorkspace={showWorkspace} />
        <div><h3 className="mb-1 text-[14px] font-semibold text-content">Outages</h3>
          <OutageList incidents={snapshot.incidents.filter(incident => incident.environment === 'production')} showWorkspace={showWorkspace} /></div>
      </div>;
    case 'mtrs_minutes':
      return <OutageList incidents={snapshot.incidents.filter(incident => incident.environment === 'production')} showWorkspace={showWorkspace} />;
    case 'change_success':
      return <ReleaseTable deployments={live} showWorkspace={showWorkspace} />;
    case 'milestone_on_time': {
      const done = snapshot.milestones.filter(milestone => milestone.completed && milestone.completedAt);
      return done.length ? <ul>{done.map(milestone => <li key={`${milestone.projectId}-${milestone.id}`}
        className={`${row} flex flex-wrap items-center justify-between gap-2 py-2.5 text-[14px]`}>
        <span className="min-w-0"><span className="font-medium text-content">{milestone.title}</span><span className="text-content-muted"> · {milestone.projectName}</span></span>
        <span className="flex items-center gap-3 text-content-secondary">Due {dateOnly(milestone.targetDate)} · done {dateOnly(milestone.completedAt)}<StatePill state={milestone.targetPerformance} /></span>
      </li>)}</ul> : <p className="py-6 text-[14px] text-content-muted">No milestone has been completed yet.</p>;
    }
    default: return null;
  }
}

export function OperationsCenter({ panel, onPanel, workspace, onWorkspace, data, reload, canManage, notify }: Readonly<{
  panel: OperationsView; onPanel: (view: OperationsView) => void;
  /** 'all' or one workspace id. */
  workspace: string; onWorkspace: (id: string) => void;
  data: OperationsData;
  /** Loads again; `quiet` keeps the view on screen, `fresh` skips the server's one-minute cache. */
  reload: (quiet?: boolean, fresh?: boolean) => Promise<void> | void;
  canManage: boolean;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
}>) {
  const api = useOperationsApi();
  const [drill, setDrill] = useState<KpiId | null>(null);
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);
  // Which list or tab each view shows, held here so Today can open a view where it matters.
  const [requestFilter, setRequestFilter] = useState<RequestFilter>('open');
  // One project manager's requests (null: those with none), when Today opened Requests for them; undefined for everyone's.
  const [requestOwner, setRequestOwner] = useState<string | null | undefined>(undefined);
  // Leaving Requests drops the one-person filter, so the next visit shows everyone's.
  useEffect(() => { if (panel !== 'requests') setRequestOwner(undefined); }, [panel]);
  const [sitesTab, setSitesTab] = useState<SitesTab>('live');
  const [reportsTab, setReportsTab] = useState<ReportsTab>('summary');
  const [showCodes, toggleCodes] = useShowCodes();
  const { snapshot, report, loading, refreshing, error, reportError, live } = data;
  const workspaces = useMemo(() => snapshot?.workspaces ?? [], [snapshot]);
  const showWorkspace = workspace === 'all' && workspaces.length > 1;
  const view = OPERATIONS_VIEWS.find(item => item.id === panel) ?? OPERATIONS_VIEWS[0];
  const drillKpi = report?.kpis.find(kpi => kpi.id === drill) ?? null;
  const drillCode = drillKpi && showCodes ? ` · ${drillKpi.code}` : '';
  const openTicket = snapshot?.tickets.find(ticket => ticket.id === openTicketId) ?? null;
  const fits = FITS.has(panel) || (panel === 'reports' && reportsTab === 'projects');
  const updated = snapshot ? new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(snapshot.generatedAt)) : null;

  const setPriority = async (ticketId: string, priority: TicketPriority) => {
    try { await api.setTicketPriority(ticketId, priority); await reload(true); notify('Request priority saved', undefined, 'success'); }
    catch (cause) { notify('The priority was not saved', cause instanceof Error ? cause.message : String(cause), 'error'); }
  };
  /** What a Today item's button does: open a request, or a view on the list, person or tab it points at. */
  const act = (action: TodayAction) => {
    switch (action.kind) {
      case 'ticket': setOpenTicketId(action.ticketId); break;
      case 'requests': setRequestFilter(action.filter); setRequestOwner(action.owner); onPanel('requests'); break;
      case 'sites': setSitesTab(action.tab); onPanel('sites'); break;
      default: setReportsTab(action.tab); onPanel('reports');
    }
  };
  const retry = () => void reload(true);
  const listLoading = <LoadingRows label={`Loading ${view.label.toLowerCase()}`} layout="table" rows={6} />;

  return <div className="flex h-full flex-col bg-canvas text-content-secondary">
    <ViewHeader title={view.label} purpose={view.purpose} live={live} updated={updated} workspaces={workspaces} workspace={workspace} onWorkspace={onWorkspace}
      refreshing={refreshing} onRefresh={() => void reload(true, true)} />

    <main className={`min-h-0 flex-1 overflow-y-auto px-5 py-6 lg:px-8 ${fits ? 'flex flex-col' : ''}`}>
     <div className={`${pageWidth} ${fits ? 'flex min-h-0 flex-1 flex-col gap-5' : 'space-y-6'}`}>
      {error && <Problem title="Operations data could not be loaded" detail={error} onRetry={() => void reload()} />}
      {!loading && !snapshot && !error && <p className="py-10 text-center text-[14px] text-content-muted">No operations data is available yet.</p>}

      {panel === 'today' && (snapshot
        ? <TodayView snapshot={snapshot} report={report} onAction={act} />
        : loading && listLoading)}

      {panel === 'requests' && (snapshot
        ? <RequestMonitor tickets={snapshot.tickets} showWorkspace={showWorkspace} canManage={canManage} onPriorityChange={(id, priority) => void setPriority(id, priority)}
          onOpen={setOpenTicketId} filter={requestFilter} onFilter={setRequestFilter} owner={requestOwner} onClearOwner={() => setRequestOwner(undefined)} />
        : loading && listLoading)}

      {panel === 'sites' && (snapshot ? <LiveSitesView snapshot={snapshot} showWorkspace={showWorkspace} tab={sitesTab} onTab={setSitesTab} /> : loading && listLoading)}

      {panel === 'reports' && <ReportGate report={report} error={reportError} shownError={error} loading={<SummarySkeleton />} onRetry={retry}>
        {measured => <ReportsView tab={reportsTab} onTab={setReportsTab} report={measured} snapshot={snapshot} showWorkspace={showWorkspace}
          showCodes={showCodes} onToggleCodes={toggleCodes} onDrill={setDrill} canManage={canManage} onSaved={() => reload(true)} notify={notify}
          onEditTargets={() => onPanel('settings')} />}
      </ReportGate>}

      {panel === 'settings' && (snapshot
        ? <OperationsSettings snapshot={snapshot} kpis={report?.kpis ?? null} canManage={canManage} onSaved={() => reload(true)} notify={notify} showCodes={showCodes} />
        : loading && listLoading)}

      <RequestDetail ticket={openTicket} showWorkspace={showWorkspace} onClose={() => setOpenTicketId(null)} />

      {snapshot && report && <Modal isOpen={drillKpi !== null} onClose={() => setDrill(null)} maxWidth="max-w-4xl"
        title={drillKpi ? `${drillKpi.label}${drillCode}` : 'Records'} subtitle={drillKpi?.formula}>
        {drillKpi && <>
          <KpiDetail kpi={drillKpi} />
          {WITH_RECORDS.has(drillKpi.id) && <div className="mt-6"><h3 className="mb-1 text-[14px] font-semibold text-content">Records</h3>
            <DrillRecords target={drillKpi.id} snapshot={snapshot} report={report} showWorkspace={showWorkspace} /></div>}
        </>}
      </Modal>}

     </div>
    </main>
  </div>;
}
