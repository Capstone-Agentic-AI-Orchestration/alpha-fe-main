import { createContext, useContext } from 'react';
import { apiService } from '@/shared/services/apiService';

/**
 * The Operations Center's writes, behind one seam. The app uses the real API;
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
}

export const liveOperationsApi: OperationsApi = {
  setUptimeTarget: target => apiService.setOperationsUptimeTarget(target),
  setTicketPolicies: (policies, remove) => apiService.setOperationsTicketPolicies(policies, remove),
  setTicketPriority: (ticketId, priority) => apiService.setOperationsTicketPriority(ticketId, priority),
  setKpiTargets: targets => apiService.setKpiTargets(targets),
  createImprovement: input => apiService.createImprovement(input),
  updateImprovement: (id, input) => apiService.updateImprovement(id, input),
};

export const OperationsApiContext = createContext<OperationsApi>(liveOperationsApi);
export const useOperationsApi = (): OperationsApi => useContext(OperationsApiContext);
