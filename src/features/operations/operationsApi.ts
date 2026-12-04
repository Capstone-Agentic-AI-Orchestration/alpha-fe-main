import { createContext, useContext } from 'react';
import { apiService } from '@/shared/services/apiService';

/**
 * The Operations Center's writes and on-demand reads, behind one seam. The app uses the real API;
 * the development preview (`?operations-preview`) supplies a stand-in that
 * changes its sample data, so the views can be exercised without a server.
 */
export interface OperationsApi {
  setUptimeTarget: typeof apiService.setOperationsUptimeTarget;
  setTicketPolicies: typeof apiService.setOperationsTicketPolicies;
  setTicketPriority: typeof apiService.setOperationsTicketPriority;
  setKpiTargets: typeof apiService.setKpiTargets;
  createImprovement: typeof apiService.createImprovement;
  updateImprovement: typeof apiService.updateImprovement;
  /** The messages a request's client can see; read-only for the admin. */
  getTicketMessages: typeof apiService.getOperationsTicketMessages;
  /** Leave a project out of the Operations Center (test and demo projects), or count it again. */
  setProjectExcluded: typeof apiService.setOperationsProjectExcluded;
}

export const liveOperationsApi: OperationsApi = {
  setUptimeTarget: target => apiService.setOperationsUptimeTarget(target),
  setTicketPolicies: (policies, remove) => apiService.setOperationsTicketPolicies(policies, remove),
  setTicketPriority: (ticketId, priority) => apiService.setOperationsTicketPriority(ticketId, priority),
  setKpiTargets: targets => apiService.setKpiTargets(targets),
  createImprovement: input => apiService.createImprovement(input),
  updateImprovement: (id, input) => apiService.updateImprovement(id, input),
  getTicketMessages: ticketId => apiService.getOperationsTicketMessages(ticketId),
  setProjectExcluded: (workspaceId, projectId, excluded) => apiService.setOperationsProjectExcluded(workspaceId, projectId, excluded),
};

export const OperationsApiContext = createContext<OperationsApi>(liveOperationsApi);
export const useOperationsApi = (): OperationsApi => useContext(OperationsApiContext);
