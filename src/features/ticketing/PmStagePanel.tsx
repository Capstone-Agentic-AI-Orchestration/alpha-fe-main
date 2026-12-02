import { useState } from 'react';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import { Textarea } from '@/shared/components/ui/textarea';
import type { pmTicketApi } from './pmApi';
import { stageDay } from './stageDates';
import {
  approvedPoc, buildName, currentPoc, INCLUDED_REVISION_ROUNDS,
  type Contract, type PocMockup, type StageResult, type StageSummary,
} from './projectStages';
import { ContractView } from './ContractView';
import { PmDevelopmentStage } from './PmDevelopmentStage';
import { PmRequests } from './StageRequests';
import { PmSlaSummary, SlaFields, useSlaDraft } from './PmSlaForm';
import { slaProblem } from './projectSla';

const newOperationId = () => crypto.randomUUID();
const link = 'h-auto justify-start px-0 py-0 text-[12px] font-semibold text-link hover:bg-transparent hover:text-link-hover';
const label = 'text-[11.5px] font-medium text-content-secondary';

export interface PmStagePanelProps {
  api: typeof pmTicketApi;
  projectId: string;
  clientId: string;
  summary: StageSummary;
  busy: boolean;
  actionError: string;
  run: (work: () => Promise<StageResult | StageSummary>, fallback: string) => Promise<boolean>;
}

/** The PM's side of the project's stage: what to prepare, publish or decide next. */
export function PmStagePanel(props: Readonly<PmStagePanelProps>) {
  const { summary } = props;
  return <div className="space-y-5 text-[13px]">
    {summary.stage === 'unset' && <StartingStagePicker {...props} />}
    {summary.stage === 'poc' && <PmPocStage {...props} />}
    {summary.stage === 'contract' && <section className="space-y-3">
      <h3 className="text-[13px] font-semibold text-content">Proof of concept</h3>
      <p className="text-content-muted">This project’s POC was approved before mockups. Start development once the contract is signed in person.</p>
      <PmStartDevelopment {...props} />
    </section>}
    {(summary.stage === 'development' || summary.stage === 'completed') && <PmRequests {...props} />}
    {summary.stage === 'development' && <PmDevelopmentStage {...props} />}
    {summary.stage === 'completed' && <p className="text-content-secondary">{summary.final?.acceptedName
      ? <>{summary.final.acceptedName} accepted the final delivery on {stageDay(summary.final.acceptedAt)}. The contract is closed.</>
      : 'This project is complete and its contract is closed.'} New work is a change request that costs the client additional.</p>}
    {(summary.stage === 'development' || summary.stage === 'completed') && <ApprovedMockupLine summary={summary} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && <PmSlaSummary {...props} />}
    {(summary.stage === 'development' || summary.stage === 'completed') && summary.contract?.status === 'countersigned' && <SignedContractLine contract={summary.contract} />}
    {props.actionError && <p role="alert" className="text-[12.5px] text-status-danger">{props.actionError}</p>}
  </div>;
}

/** A mockup's build: open it, and which commit it is. */
function MockupBuild({ mockup }: Readonly<{ mockup: PocMockup }>) {
  return <span className="text-[12px] text-content-muted">
    <a href={mockup.build.url} target="_blank" rel="noreferrer" className="font-semibold text-link hover:text-link-hover">Open mockup v{mockup.number}</a>
    {' · '}{buildName(mockup.build)} · shared {stageDay(mockup.publishedAt)}
  </span>;
}

/**
 * The POC: share the project's current preview as a mockup version, read the
 * client's answer, and start development once a version is approved and the
 * contract is signed in person.
 */
function PmPocStage(props: Readonly<PmStagePanelProps>) {
  const { summary } = props;
  const current = currentPoc(summary);
  const earlier = summary.pocMockups.filter(item => item !== current);
  const [showEarlier, setShowEarlier] = useState(false);
  return <section className="space-y-4">
    <div>
      <h3 className="text-[13px] font-semibold text-content">Proof of concept</h3>
      <p className="mt-1 text-[12px] text-content-muted">Share a clickable mockup of the whole concept. The client approves it or asks for changes, as many times as needed.</p>
    </div>
    {current && <div className="space-y-2">
      <MockupBuild mockup={current} />
      {current.note && <p className="whitespace-pre-wrap text-content-secondary">{current.note}</p>}
      {current.status === 'published' && <p className="text-content-secondary">Waiting for the client to review mockup v{current.number}.</p>}
      {current.status === 'changes_requested' && <div className="space-y-1">
        <p className="text-content-secondary">The client asked for changes on {stageDay(current.respondedAt)}:</p>
        <p className="whitespace-pre-wrap border-l-2 border-status-warning-border pl-3 text-content">{current.clientNote}</p>
      </div>}
      {current.status === 'approved' && <p className="text-content-secondary">
        <strong className="text-content">{current.approvedName}</strong> approved mockup v{current.number} on {stageDay(current.approvedAt)}.</p>}
    </div>}
    <SharePocForm {...props} next={(summary.pocMockups[0]?.number ?? 0) + 1} replacesApproved={current?.status === 'approved'} />
    <PmStartDevelopment {...props} />
    {earlier.length > 0 && <div className="space-y-2">
      <Button type="button" variant="ghost" size="sm" className={link} onClick={() => setShowEarlier(value => !value)} aria-expanded={showEarlier}>
        {showEarlier ? 'Hide earlier versions' : `Earlier versions (${earlier.length})`}</Button>
      {showEarlier && <ul className="space-y-2">{earlier.map(item => <li key={item.id} className="space-y-1">
        <MockupBuild mockup={item} />
        {item.clientNote && <p className="whitespace-pre-wrap text-[12px] text-content-muted">Changes asked: {item.clientNote}</p>}
      </li>)}</ul>}
    </div>}
  </section>;
}

function SharePocForm({ api, projectId, clientId, busy, run, next, replacesApproved }: Readonly<PmStagePanelProps & { next: number; replacesApproved: boolean }>) {
  const [note, setNote] = useState('');
  const share = async () => {
    const done = await run(() => api.publishPoc(projectId, clientId, { operationId: newOperationId(), note: note.trim() }),
      'The mockup was not shared. Try again.');
    if (done) setNote('');
  };
  return <form className="space-y-2" onSubmit={event => { event.preventDefault(); void share(); }}>
    <p className="text-[12px] text-content-muted">Shares the project’s current preview as mockup v{next}, pinned to that build.
      {replacesApproved ? ' It replaces the approved version: the client approves the new one.' : ''}</p>
    <label className="block space-y-1"><span className={label}>Note to the client (optional)</span>
      <Textarea value={note} onChange={event => setNote(event.target.value)} rows={2} maxLength={4000} /></label>
    <Button type="submit" size="sm" variant={next === 1 ? 'default' : 'outline'} disabled={busy}>Share POC mockup v{next}</Button>
  </form>;
}

/** The approved mockup stays visible during development: it is what Fix and Out of scope are judged against. */
function ApprovedMockupLine({ summary }: Readonly<{ summary: StageSummary }>) {
  const approved = approvedPoc(summary);
  if (!approved) return null;
  return <p className="text-[12px] text-content-muted">Baseline: <a href={approved.build.url} target="_blank" rel="noreferrer"
    className="font-semibold text-link hover:text-link-hover">POC mockup v{approved.number}</a>, approved by {approved.approvedName} on {stageDay(approved.approvedAt)}.</p>;
}

/** For projects that started before stages: where the project is now. Asked once. */
function StartingStagePicker({ api, projectId, clientId, busy, run }: Readonly<PmStagePanelProps>) {
  const [stage, setStage] = useState<'poc' | 'development' | 'completed'>('poc');
  const [used, setUsed] = useState('0');
  const usedRounds = Number(used);
  const usedValid = /^\d{1,2}$/.test(used.trim()) && usedRounds <= 20;
  const save = () => void run(() => api.setStartingStage(projectId, clientId,
    { operationId: newOperationId(), stage, revisionsUsed: stage === 'development' ? usedRounds : 0 }),
  'The stage was not saved. Try again.');
  return <section className="space-y-3">
    <div>
      <h3 className="text-[13px] font-semibold text-content">Where is this project now?</h3>
      <p className="mt-1 text-[12px] text-content-muted">It started before stages. Pick its current stage once; the client sees it in their conversation.</p>
    </div>
    <fieldset className="space-y-2">
      <legend className="sr-only">Current stage</legend>
      {([['poc', 'Proof of concept', 'Confirming the concept with a mockup, or arranging signing'], ['development', 'Development', 'The contract is signed and work is under way'],
        ['completed', 'Completed', 'Delivered and accepted; new work costs additional']] as const).map(([value, title, hint]) =>
        <label key={value} className="flex cursor-pointer items-start gap-2.5">
          <input type="radio" name="starting-stage" value={value} checked={stage === value} onChange={() => setStage(value)} className="mt-1" />
          <span><span className="block font-medium text-content">{title}</span><span className="text-[12px] text-content-muted">{hint}</span></span>
        </label>)}
    </fieldset>
    {stage === 'development' && <div className="space-y-1">
      <label className="space-y-1"><span className={label}>Revision rounds already used (of {INCLUDED_REVISION_ROUNDS} included)</span>
        <Input type="number" min={0} max={20} value={used} onChange={event => setUsed(event.target.value)} className="h-8 w-24"
          aria-invalid={!usedValid} /></label>
      {!usedValid && <p className="text-[12px] text-status-danger">Enter a whole number from 0 to 20.</p>}
      {usedValid && usedRounds > INCLUDED_REVISION_ROUNDS && <p className="text-[12px] text-content-muted">
        That is {usedRounds - INCLUDED_REVISION_ROUNDS} more than the {INCLUDED_REVISION_ROUNDS} included: every new round will be extra.</p>}
    </div>}
    <Button type="button" size="sm" onClick={save} disabled={busy || (stage === 'development' && !usedValid)}>Set stage</Button>
  </section>;
}

/**
 * Confirm the offline signing; development starts with the three included rounds. Needs an approved mockup (except older projects).
 * The PM records the service levels the signed contract promises, so the project is measured against them.
 */
function PmStartDevelopment(props: Readonly<PmStagePanelProps>) {
  const { api, projectId, clientId, summary, busy, actionError, run } = props;
  const [confirming, setConfirming] = useState(false);
  const [sla, setSla] = useSlaDraft(props, confirming, null);
  const ready = summary.stage === 'contract' || approvedPoc(summary) !== null;
  const problem = sla ? slaProblem(sla) : null;
  const start = async () => {
    if (!sla || problem) return;
    const done = await run(() => api.startDevelopment(projectId, clientId, { operationId: newOperationId(), sla }),
      'Development was not started. Try again.');
    if (done) setConfirming(false);
  };
  const close = () => { if (!busy) setConfirming(false); };
  return <div className="space-y-1">
    <Button type="button" size="sm" variant={ready ? 'default' : 'outline'} disabled={busy || !ready} aria-haspopup="dialog"
      onClick={() => setConfirming(true)}>Start development</Button>
    {!ready && <p className="text-[12px] text-content-muted">Available once the client approves a POC mockup.</p>}
    <Modal isOpen={confirming} onClose={close} title="Start development" maxWidth="max-w-2xl"
      subtitle="Confirm only once you and the client have signed the contract in person."
      footer={<div className="flex items-center justify-end gap-2">
        {problem && <span className="mr-auto text-[12px] text-status-danger">{problem}</span>}
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="button" disabled={busy || !sla || Boolean(problem)} onClick={() => void start()}>Confirm and start</Button>
      </div>}>
      <div className="space-y-5">
        <p className="text-content-secondary">Development includes {INCLUDED_REVISION_ROUNDS} revision rounds. Rounds past that cost the client extra.</p>
        <div className="space-y-3 border-t border-divider pt-4">
          <div>
            <h3 className="text-[13px] font-semibold text-content">Service levels in the signed contract</h3>
            <p className="mt-1 text-[12px] text-content-muted">Filled in from the workspace standard. Change anything to match what the contract promises;
              the client sees these, and the Operations Center measures the project against them.</p>
          </div>
          {sla ? <SlaFields value={sla} onChange={setSla} disabled={busy} /> : <p className="text-content-muted">Loading the workspace standard…</p>}
        </div>
        {actionError && <p role="alert" className="text-xs text-status-danger">{actionError}</p>}
      </div>
    </Modal>
  </div>;
}

function SignedContractLine({ contract }: Readonly<{ contract: Contract }>) {
  const [open, setOpen] = useState(false);
  return <section className="space-y-2">
    <p className="text-content-secondary">Contract signed by <strong className="text-content">{contract.clientSignedName}</strong> and
      {' '}<strong className="text-content">{contract.pmSignedName}</strong> on {stageDay(contract.pmSignedAt)}.</p>
    <Button type="button" variant="ghost" size="sm" className={link} onClick={() => setOpen(value => !value)} aria-expanded={open}>
      {open ? 'Hide the contract' : 'Show the contract'}</Button>
    {open && <ContractView contract={contract} />}
  </section>;
}
