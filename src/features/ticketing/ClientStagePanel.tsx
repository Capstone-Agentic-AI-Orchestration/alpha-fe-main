import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { clientTicketApi, ClientProject } from './clientApi';
import { stageDay } from './stageDates';
import { ContractView } from './ContractView';
import { ClientDevelopmentStage, RoundHistory } from './ClientDevelopmentStage';
import { SignOffDialog } from './SignOffDialog';
import { ClientRequests } from './StageRequests';
import { approvedPoc, buildName, currentPoc, INCLUDED_REVISION_ROUNDS, type PocMockup, type StageResult, type StageSummary } from './projectStages';
import { formatMaintenance, formatMinutes, formatSupportHours, SLA_PRIORITIES, SLA_PRIORITY_LABEL, type ProjectSla } from './projectSla';
import './projectStages.css';

const newOperationId = () => crypto.randomUUID();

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
    {summary.stage === 'poc' && <ClientPocStage {...props} />}
    {summary.stage === 'contract' && <p className="ps-lead">
      Discuss any open questions here and arrange to sign the development contract in person with your project manager.</p>}
    {summary.stage === 'development' && <ClientDevelopmentStage {...props} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <ApprovedMockup summary={summary} />}
    {summary.stage === 'completed' && <ClientCompletedStage summary={summary} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <ClientRequests {...props} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && summary.sla && <ClientServiceLevels sla={summary.sla} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <SignedContract summary={summary} />}
    {props.actionError && <p role="alert" className="ps-error">{props.actionError}</p>}
  </div>;
}

function MockupLink({ mockup }: Readonly<{ mockup: PocMockup }>) {
  return <a className="ps-link ps-inline-link" href={mockup.build.url} target="_blank" rel="noreferrer">
    Open POC mockup v{mockup.number} <ExternalLink size={12} aria-hidden="true" /></a>;
}

/**
 * The proof of concept: a clickable mockup of the whole concept. The client
 * approves it or asks for changes, as often as needed; once approved, the
 * contract is signed in person and development starts.
 */
function ClientPocStage({ api, project, summary, busy, readOnly = false, actionError, run }: Readonly<ClientStagePanelProps>) {
  const current = currentPoc(summary);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState('');
  const [approving, setApproving] = useState(false);
  if (!current) return <p className="ps-lead">Your project manager is preparing a clickable mockup of your project, to show the whole concept works.
    You’ll review it here.</p>;
  if (current.status === 'approved') return <>
    <p className="ps-lead">You approved POC mockup v{current.number} on {stageDay(current.approvedAt)}.</p>
    <MockupLink mockup={current} />
    <p className="ps-note">Next, arrange to sign the development contract in person with your project manager. Development includes
      {' '}{INCLUDED_REVISION_ROUNDS} revision rounds.</p>
  </>;
  if (current.status === 'changes_requested') return <>
    <p className="ps-lead">You asked for changes to POC mockup v{current.number}. Your project manager will share an updated mockup.</p>
    {current.clientNote && <blockquote className="ps-quote">{current.clientNote}</blockquote>}
  </>;
  const askChanges = async () => {
    const done = await run(() => api.requestPocChanges(project.workspaceId, project.projectId, current.id,
      { operationId: newOperationId(), note: note.trim() }), 'Your changes were not sent. Try again.');
    if (done) { setChanging(false); setNote(''); }
  };
  const approve = async (fullName: string) => {
    const done = await run(() => api.approvePoc(project.workspaceId, project.projectId, current.id,
      { operationId: newOperationId(), buildHash: current.buildHash, fullName }), 'Your approval was not saved. Try again.');
    if (done) setApproving(false);
  };
  return <>
    <p className="ps-lead">POC mockup v{current.number} is ready for your review (shared {stageDay(current.publishedAt)}).</p>
    {current.note && <p className="ps-copy">{current.note}</p>}
    <MockupLink mockup={current} />
    <p className="ps-note">Try it, then approve it or ask for changes. You can ask for changes as many times as you need; they don’t use up
      revision rounds.</p>
    {!readOnly && !changing && <div className="ps-actions">
      <button type="button" className="ps-button is-primary" disabled={busy} onClick={() => setApproving(true)}>Approve this mockup</button>
      <button type="button" className="ps-button" disabled={busy} onClick={() => setChanging(true)}>Ask for changes</button>
    </div>}
    {!readOnly && changing && <form className="ps-form" onSubmit={event => { event.preventDefault(); void askChanges(); }}>
      <label className="ps-field"><span>What should change?</span>
        <textarea value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={4000} disabled={busy} autoFocus /></label>
      <div className="ps-actions">
        <button type="submit" className="ps-button is-primary" disabled={busy || !note.trim()}>Send changes</button>
        <button type="button" className="ps-button" disabled={busy} onClick={() => setChanging(false)}>Cancel</button>
      </div>
    </form>}
    {approving && <SignOffDialog title={`Approve POC mockup v${current.number}`} busy={busy} error={actionError} confirmLabel="Approve"
      consent="I confirm this mockup shows the concept I want built."
      onCancel={() => setApproving(false)} onConfirm={fullName => void approve(fullName)}>
      <p className="ps-copy">You are approving {buildName(current.build)}, as it is at the link. It becomes the baseline for
        development: fixes are things that don’t match it, and anything it doesn’t include is new work that costs additional.</p>
    </SignOffDialog>}
  </>;
}

/** During development and after: the approved mockup the work is measured against. */
function ApprovedMockup({ summary }: Readonly<{ summary: StageSummary }>) {
  const approved = approvedPoc(summary);
  if (!approved) return null;
  return <p className="ps-hint">Baseline: <a className="ps-link" href={approved.build.url} target="_blank" rel="noreferrer">POC mockup
    v{approved.number}</a>, approved {stageDay(approved.approvedAt)}.</p>;
}

/** After closure: what was accepted, and how new work is handled. */
function ClientCompletedStage({ summary }: Readonly<{ summary: StageSummary }>) {
  const past = summary.rounds.filter(round => round.status === 'classified');
  return <>
    <p className="ps-lead">{summary.final?.acceptedAt
      ? <>You accepted the final delivery on {stageDay(summary.final.acceptedAt)}. The contract is closed.</>
      : <>This project is complete and its contract is closed.</>}</p>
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

