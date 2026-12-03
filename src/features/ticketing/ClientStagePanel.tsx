import { useState } from 'react';
import type { clientTicketApi, ClientProject } from './clientApi';
import { stageDay } from './stageDates';
import { ContractView } from './ContractView';
import { ClientDevelopmentStage, RoundHistory } from './ClientDevelopmentStage';
import { ClientRequests } from './StageRequests';
import { type StageResult, type StageSummary } from './projectStages';
import { formatMaintenance, formatMinutes, formatSupportHours, SLA_PRIORITIES, SLA_PRIORITY_LABEL, type ProjectSla } from './projectSla';
import './projectStages.css';

export interface ClientStagePanelProps {
  api: typeof clientTicketApi;
  project: ClientProject;
  summary: StageSummary;
  busy: boolean;
  actionError: string;
  readOnly?: boolean;
  run: (work: () => Promise<StageResult | StageSummary>, fallback: string) => Promise<boolean>;
}

/** What the client does at the project's current stage. The tracker above says where the project is; this says what to do. */
export function ClientStagePanel(props: Readonly<ClientStagePanelProps>) {
  const { summary } = props;
  return <div className="ps-panel">
    {summary.stage === 'unset' && <p className="ps-note">The project manager will set this project’s stage. Until then, keep using the conversation as usual.</p>}
    {(summary.stage === 'poc' || summary.stage === 'contract') && <p className="ps-lead">Your project is in the proof-of-concept stage. Talk the
      concept through with your project manager here; they move the project to development once the contract is signed in person.</p>}
    {summary.stage === 'development' && <ClientDevelopmentStage {...props} />}
    {summary.stage === 'completed' && <ClientCompletedStage summary={summary} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <ClientRequests {...props} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && summary.sla && <ClientServiceLevels sla={summary.sla} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <SignedContract summary={summary} />}
    {props.actionError && <p role="alert" className="ps-error">{props.actionError}</p>}
  </div>;
}

/** After closure: what was accepted, and how new work is handled. */
function ClientCompletedStage({ summary }: Readonly<{ summary: StageSummary }>) {
  const past = summary.rounds.filter(round => round.status === 'classified');
  return <>
    <p className="ps-lead">{summary.final?.acceptedAt
      ? <>You accepted the final delivery on {stageDay(summary.final.acceptedAt)}. The contract is closed.</>
      : <>This project is complete.</>}</p>
    <p className="ps-note">New features or changes outside the agreed scope cost additional and are billed separately.</p>
    {past.length > 0 && <RoundHistory rounds={past} />}
  </>;
}

/** What the signed contract promises, in plain language, folded to one line. */
function ClientServiceLevels({ sla }: Readonly<{ sla: ProjectSla }>) {
  const [open, setOpen] = useState(false);
  return <div className="ps-approved">
    <p className="ps-lead">Your service levels: {sla.availabilityTarget}% availability, support {formatSupportHours(sla.supportHours)}.</p>
    <button type="button" className="ps-link" onClick={() => setOpen(value => !value)} aria-expanded={open}>
      {open ? 'Hide your service levels' : 'Show your service levels'}</button>
    {open && <ul className="ps-sla">
      {SLA_PRIORITIES.map(priority => <li key={priority}>
        <strong>{SLA_PRIORITY_LABEL[priority]} requests:</strong> we reply within {formatMinutes(sla.ticketTargets[priority].responseMinutes)} and
        {' '}resolve within {formatMinutes(sla.ticketTargets[priority].resolutionMinutes)}.</li>)}
      <li><strong>Planned maintenance:</strong> {formatMaintenance(sla.maintenanceWindow)}.</li>
      <li><strong>Accepting a delivery:</strong> you have {sla.acceptanceWindowDays} days to review it.</li>
      <li className="ps-hint">Times pause while we are waiting on you. Agreed in your contract{sla.contractReference ? ` (${sla.contractReference})` : ''};
        {' '}version {sla.version}, since {stageDay(sla.effectiveFrom)}.</li>
    </ul>}
  </div>;
}

/** The signed contract, folded to one line during development and after. */
function SignedContract({ summary }: Readonly<{ summary: StageSummary }>) {
  const contract = summary.contract?.status === 'countersigned' ? summary.contract : null;
  const [open, setOpen] = useState(false);
  if (!contract) return null;
  return <div className="ps-approved">
    <p className="ps-lead">Contract signed by {contract.clientSignedName} and {contract.pmSignedName} on {stageDay(contract.pmSignedAt)}.</p>
    <button type="button" className="ps-link" onClick={() => setOpen(value => !value)} aria-expanded={open}>
      {open ? 'Hide the contract' : 'Show the contract'}</button>
    {open && <ContractView contract={contract} />}
  </div>;
}

