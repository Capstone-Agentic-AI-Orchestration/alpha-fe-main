import type { KpiId, OperationsSnapshot, ServiceLevelReport } from '@/shared/types/operations';
import { ImprovementPanel } from './ImprovementPanel';
import { deliveryRows, ProjectLevels } from './ProjectLevels';
import { ServiceLevelSummary } from './ServiceLevelOverview';
import { Segmented } from './ui';

/**
 * Reports: how the service is doing against what was promised. The service
 * levels for the period, each project against its contract or the company
 * standard, and the weekly trends with the improvement register.
 */

export type ReportsTab = 'summary' | 'projects' | 'trends';

export function ReportsView({ tab, onTab, report, snapshot, showWorkspace, showCodes, onToggleCodes, onDrill, canManage, onSaved, notify, onEditTargets }: Readonly<{
  tab: ReportsTab; onTab: (tab: ReportsTab) => void;
  report: ServiceLevelReport; snapshot: OperationsSnapshot | null; showWorkspace: boolean;
  showCodes: boolean; onToggleCodes: () => void; onDrill: (id: KpiId) => void;
  canManage: boolean; onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
  onEditTargets: () => void;
}>) {
  return <div className="flex flex-col gap-5 fit:min-h-0 fit:flex-1">
    <Segmented label="Reports" value={tab} onChange={onTab} options={[
      { id: 'summary', label: 'Service levels' },
      { id: 'projects', label: 'Projects', count: report.projects.length },
      { id: 'trends', label: 'Trends and improvement' },
    ]} />
    {tab === 'summary' && <ServiceLevelSummary report={report} onDrill={onDrill} showCodes={showCodes} onToggleCodes={onToggleCodes} />}
    {tab === 'projects' && <ProjectLevels projects={report.projects} kpis={report.kpis} showWorkspace={showWorkspace}
      deliveries={snapshot ? deliveryRows(snapshot) : undefined} />}
    {tab === 'trends' && <ImprovementPanel report={report} canManage={canManage} onSaved={onSaved} notify={notify} onEditTargets={onEditTargets} showCodes={showCodes} />}
  </div>;
}
