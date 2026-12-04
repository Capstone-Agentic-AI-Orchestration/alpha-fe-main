import React, { useState } from 'react';
import { useApp, useTabSessionState } from '@/app/AppContext';
import { OperationsCenter } from './OperationsCenter';
import { useOperationsData } from './useOperationsData';
import { OPERATIONS_VIEW_KEY, operationsViewOf, type OperationsView } from './operationsViews';

/**
 * The admin's Operations Center in the app: who is reading, which view this
 * tab shows (picked in the left panel), and the live data. The page itself is
 * OperationsCenter.
 */
export const OperationsCenterView: React.FC = () => {
  const { role, can, showToast } = useApp();
  // The left panel picks the view; Today's buttons move to Requests, Live sites, Reports and Settings.
  const [storedView, setPanel] = useTabSessionState<OperationsView>(OPERATIONS_VIEW_KEY, 'today');
  // 'all' or one workspace id: the Operations Center covers every workspace its reader oversees.
  const [workspace, setWorkspace] = useState('all');
  const canView = role === 'admin' && can('view_operations');
  const { reload, ...data } = useOperationsData(workspace, canView);

  if (!canView) return <div className="flex h-full items-center justify-center bg-canvas p-6 text-[16px] text-content-secondary">The Operations Center is available to workspace admins.</div>;

  return <OperationsCenter panel={operationsViewOf(storedView)} onPanel={setPanel} workspace={workspace} onWorkspace={setWorkspace}
    data={data} reload={reload} canManage={can('manage_operations')} notify={(title, detail, tone) => showToast(title, detail, tone)} />;
};
