import { apiService } from '@/shared/services/apiService';
import type { QaBuild } from './projectQaApi';
const id=encodeURIComponent;
const pmPath=(project:string)=>`/tickets/projects/${id(project)}/uat`;
/** The project's hosted UAT frontends and their latest build, for the PM to test before sharing. */
export const pmProjectQaApi={
  targets:(project:string)=>apiService.ticketRequest<{items:Array<{repository:string}>}>(`${pmPath(project)}/targets`),
  preview:(project:string,repository:string)=>apiService.ticketRequest<{build:QaBuild}>(`${pmPath(project)}/preview?repository=${id(repository)}`),
  /** When this client approved the shared preview for release; null until they do. */
  releaseApproval:(project:string,clientId:string)=>apiService.ticketRequest<{approval:{number:number;approvedAt:string}|null}>(
    `${pmPath(project)}/release-approval?clientId=${id(clientId)}`),
};
