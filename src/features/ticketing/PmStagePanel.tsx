import { useState } from 'react';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import type { pmTicketApi } from './pmApi';
import { stageDay } from './stageDates';
import {
  INCLUDED_REVISION_ROUNDS, shownStage, STAGE_STEPS,
  type Contract, type SettableStage, type StageResult, type StageSummary,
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

/** What each stage means, in a line, under the switcher. */
const STAGE_HINT: Record<SettableStage, string> = {
  poc: 'Agreeing the concept with the client in this conversation.',
  development: 'The contract is signed in person and the work is under way.',
  completed: 'Delivered. New work is a change request that costs additional.',
};

/** The PM's side of the project's stage: where it is, and what to do there. */
export function PmStagePanel(props: Readonly<PmStagePanelProps>) {
  const { summary } = props;
  const developing = summary.stage === 'development' || summary.stage === 'completed';
  return <div className="space-y-5 text-[13px]">
    <StageSwitcher {...props} />
    {developing && <PmRequests {...props} />}
    {summary.stage === 'development' && <PmDevelopmentStage {...props} />}
    {summary.stage === 'completed' && <p className="text-content-secondary">{summary.final?.acceptedName
      ? <>{summary.final.acceptedName} accepted the final delivery on {stageDay(summary.final.acceptedAt)}. The contract is closed.</>
      : 'This project is complete.'} New work is a change request that costs the client additional.</p>}
    {developing && <PmSlaSummary {...props} />}
    {developing && summary.contract?.status === 'countersigned' && <SignedContractLine contract={summary.contract} />}
    {props.actionError && <p role="alert" className="text-[12.5px] text-status-danger">{props.actionError}</p>}
  </div>;
}

/**
 * Proof of concept, Development, Completed: the PM picks one and confirms.
 * The client sees the new stage in their conversation.
 */
function StageSwitcher(props: Readonly<PmStagePanelProps>) {
  const { summary, busy } = props;
  const current = shownStage(summary.stage);
  const [picked, setPicked] = useState<SettableStage>(current ?? 'poc');
  const [confirming, setConfirming] = useState(false);
  // A stage changed elsewhere (or by this dialog) resets the choice to it.
  const [seen, setSeen] = useState(current);
  if (seen !== current) { setSeen(current); setPicked(current ?? 'poc'); }
  const target = STAGE_STEPS.find(step => step.stage === picked)!;
  // Relative: the radios and legend below are visually hidden, and must stay inside whatever scrolls this panel.
  return <section className="relative space-y-3" aria-label="Project stage">
    <fieldset className="space-y-2" disabled={busy}>
      <legend className="sr-only">Project stage</legend>
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-divider bg-well p-1">
        {STAGE_STEPS.map(step => <label key={step.stage}
          className={'flex min-w-0 cursor-pointer flex-col items-center justify-center rounded-md px-1.5 py-1.5 text-center text-[12px] font-medium leading-tight '
            + 'focus-within:ring-2 focus-within:ring-focus '
            + (picked === step.stage ? 'bg-selected text-selected-content' : 'text-content-secondary hover:bg-surface-high hover:text-content')}>
          <input type="radio" className="sr-only" name={'stage-' + props.projectId + '-' + props.clientId} value={step.stage}
            checked={picked === step.stage} onChange={() => setPicked(step.stage)} />
          <span className="max-w-full truncate">{step.label}</span>
          {current === step.stage && <span className="text-[10.5px] font-normal opacity-75">Current</span>}
        </label>)}
      </div>
      <p className="text-[12px] text-content-muted">{STAGE_HINT[picked]}</p>
    </fieldset>
    {picked !== current && <Button type="button" size="sm" disabled={busy} aria-haspopup="dialog" onClick={() => setConfirming(true)}>
      Move to {target.label}</Button>}
    <MoveStageDialog {...props} open={confirming} to={picked} onClose={() => setConfirming(false)} />
  </section>;
}

/** Confirms the move, and asks for what the new stage needs: service levels for development, rounds already used for older projects. */
function MoveStageDialog(props: Readonly<PmStagePanelProps & { open: boolean; to: SettableStage; onClose: () => void }>) {
  const { api, projectId, clientId, summary, busy, actionError, run, open, to, onClose } = props;
  const toDevelopment = to === 'development';
  const needsSla = toDevelopment && !summary.sla;
  const [sla, setSla] = useSlaDraft(props, open && needsSla, null);
  const [used, setUsed] = useState('0');
  const askUsed = toDevelopment && summary.stage === 'unset';
  const usedRounds = Number(used);
  const usedValid = !askUsed || (/^\d{1,2}$/.test(used.trim()) && usedRounds <= 20);
  const problem = needsSla ? (sla ? slaProblem(sla) : 'Loading the workspace standard…') : null;
  const leaving = summary.stage === 'development' && !toDevelopment;
  const openRound = leaving ? summary.rounds.find(round => round.status === 'open') : undefined;
  const pendingFinal = leaving && summary.final && !summary.final.acceptedAt;
  const name = STAGE_STEPS.find(step => step.stage === to)!.label;
  const close = () => { if (!busy) onClose(); };
  const move = async () => {
    if (problem || !usedValid) return;
    const done = await run(() => api.setStage(projectId, clientId, {
      operationId: newOperationId(), stage: to,
      ...(askUsed ? { revisionsUsed: usedRounds } : {}),
      ...(needsSla && sla ? { sla } : {}),
    }), 'The stage was not changed. Try again.');
    if (done) onClose();
  };
  return <Modal isOpen={open} onClose={close} title={'Move to ' + name + '?'} maxWidth={needsSla ? 'max-w-2xl' : 'max-w-md'}
    subtitle="The client sees the new stage in their conversation."
    footer={<div className="flex items-center justify-end gap-2">
      {problem && sla && <span className="mr-auto text-[12px] text-status-danger">{problem}</span>}
      <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      <Button type="button" disabled={busy || Boolean(problem) || !usedValid} onClick={() => void move()}>Move to {name}</Button>
    </div>}>
    <div className="space-y-4 text-[13px]">
      {toDevelopment && <p className="text-content-secondary">Development includes {INCLUDED_REVISION_ROUNDS} revision rounds. Rounds past that cost
        the client extra.</p>}
      {to === 'completed' && <p className="text-content-secondary">After this, new work is a change request that costs the client additional.</p>}
      {to === 'poc' && <p className="text-content-secondary">Talk the concept through with the client in this conversation.</p>}
      {openRound && <p className="text-content-secondary">Feedback round {openRound.number} is still open. It closes without counting, and the
        client’s unsent notes are discarded.</p>}
      {pendingFinal && <p className="text-content-secondary">The final delivery the client hasn’t accepted yet is taken back.</p>}
      {askUsed && <div className="space-y-1">
        <label className="space-y-1"><span className={label}>Revision rounds already used (of {INCLUDED_REVISION_ROUNDS} included)</span>
          <Input type="number" min={0} max={20} value={used} onChange={event => setUsed(event.target.value)} className="h-8 w-24"
            aria-invalid={!usedValid} /></label>
        {!usedValid && <p className="text-[12px] text-status-danger">Enter a whole number from 0 to 20.</p>}
      </div>}
      {needsSla && <div className="space-y-3 border-t border-divider pt-4">
        <div>
          <h3 className="text-[13px] font-semibold text-content">Service levels in the signed contract</h3>
          <p className="mt-1 text-[12px] text-content-muted">Filled in from the workspace standard. Change anything to match what the contract promises;
            the client sees these, and the Operations Center measures the project against them.</p>
        </div>
        {sla ? <SlaFields value={sla} onChange={setSla} disabled={busy} /> : <p className="text-content-muted">Loading the workspace standard…</p>}
      </div>}
      {actionError && <p role="alert" className="text-xs text-status-danger">{actionError}</p>}
    </div>
  </Modal>;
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
