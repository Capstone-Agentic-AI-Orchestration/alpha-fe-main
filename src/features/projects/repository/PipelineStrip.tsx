import { Skeleton } from '@/shared/components/ui/skeleton';
import React, { useState } from 'react';
import { ArrowRight, ExternalLink, GitMerge, Info, Loader2 } from 'lucide-react';

import { ApiRequestError, apiService } from '@/shared/services/apiService';
import { PIPELINE_BRANCHES, PipelineBranch, ProductionReadiness, PromoteResult, PublishResult, RepoCompare } from '@/shared/types';
import { describeRepoError } from './repoFormat';
import { RepoResource, useRepoResource } from './useRepoResource';

const STAGE_LABEL: Record<PipelineBranch, string> = {
  dev: 'Development',
  uat: 'Acceptance',
  main: 'Production'
};

type Step = { from: 'dev'; to: 'uat' } | { from: 'uat'; to: 'main' };
const STEPS: Step[] = [
  { from: 'dev', to: 'uat' },
  { from: 'uat', to: 'main' }
];

type Outcome =
  | { kind: 'result'; result: PromoteResult }
  | { kind: 'published'; result: PublishResult }
  | { kind: 'error'; message: string };

/** An open promotion pull request: dev → uat under dev, uat → main under uat. */
export type OpenPromotions = Partial<Record<Step['from'], { number: number; url: string }>>;

/**
 * Why a promotion did not happen. The role sentence only when the server says the role was refused;
 * otherwise the server's own reason, such as GitHub refusing a step, which used to be shown as a role problem.
 */
export function promotionErrorMessage(err: unknown, to: 'uat' | 'main'): string {
  if (err instanceof ApiRequestError && err.code === 'capability_denied') {
    return to === 'main' ? 'Only a project manager or an admin can publish to production.' : 'Your workspace role cannot deliver this project to UAT.';
  }
  return describeRepoError(err);
}

interface PipelineStripProps {
  projectId: string;
  repo: string;
  /** Names of the branches the repository actually has. */
  branchNames: string[];
  selectedBranch?: string | null;
  /** Browse a branch by clicking its stage. Without it the stages are labels only. */
  onSelectBranch?: (branch: string) => void;
  /** Whether the current role may take the applicable step: open the UAT promotion, or publish to production. */
  canPromote: boolean;
  canPromoteUat?: boolean;
  /** Promotion pull requests already open, so a step shows them instead of offering another. */
  openPromotions?: OpenPromotions;
  /** A step opened or merged a pull request; the pull request list should reload. */
  onPromoted: () => void;
}

/**
 * dev → uat → main, with how far each stage is ahead of the next.
 *
 * dev → uat opens (or finds) the pull request that carries the work on, and
 * says which of those happened. uat → main publishes: once the client approved
 * the commit on uat, Alpha merges the production pull request at exactly that
 * commit, or says why GitHub would not.
 */
export const PipelineStrip: React.FC<PipelineStripProps> = ({
  projectId,
  repo,
  branchNames,
  selectedBranch = null,
  onSelectBranch,
  canPromote,
  canPromoteUat = canPromote,
  openPromotions = {},
  onPromoted
}) => {
  const has = (name: string) => branchNames.includes(name);
  const branchesKey = branchNames.join(',');

  const devToUat = useRepoResource<RepoCompare>(
    has('dev') && has('uat') ? () => apiService.compareRepoBranches(projectId, repo, 'uat', 'dev') : null,
    `${projectId}|${repo}|uat...dev|${branchesKey}`
  );
  const uatToMain = useRepoResource<RepoCompare>(
    has('uat') && has('main') ? () => apiService.compareRepoBranches(projectId, repo, 'main', 'uat') : null,
    `${projectId}|${repo}|main...uat|${branchesKey}`
  );
  const compares: Record<Step['from'], RepoResource<RepoCompare>> = { dev: devToUat, uat: uatToMain };
  // Asked before the click, so a build the client has not approved says so instead of failing after it.
  const uatAhead = uatToMain.data?.aheadBy ?? 0;
  const readiness = useRepoResource<ProductionReadiness>(
    canPromote && uatAhead > 0 ? () => apiService.getProductionReadiness(projectId, repo) : null,
    `${projectId}|${repo}|production-readiness|${uatAhead}|${branchesKey}`
  );
  const notApproved = readiness.data?.state === 'not_approved' ? readiness.data.reason : undefined;

  const [running, setRunning] = useState<Step['from'] | null>(null);
  const [outcomes, setOutcomes] = useState<Partial<Record<Step['from'], Outcome>>>({});

  const promote = async (step: Step) => {
    setRunning(step.from);
    setOutcomes(prev => ({ ...prev, [step.from]: undefined }));
    try {
      if (step.to === 'main') {
        const result = await apiService.publishToProduction(projectId, repo);
        setOutcomes(prev => ({ ...prev, uat: { kind: 'published', result } }));
        onPromoted();
        compares.uat.reload();
        readiness.reload();
      } else {
        const result = await apiService.promoteRepoBranch(projectId, repo, step);
        setOutcomes(prev => ({ ...prev, [step.from]: { kind: 'result', result } }));
        if (result.status !== 'nothing_to_promote') onPromoted();
        // The comparison is unchanged until the pull request merges, but a
        // "nothing to promote" answer means ours was stale.
        if (result.status === 'nothing_to_promote') compares[step.from].reload();
      }
    } catch (err) {
      const message = promotionErrorMessage(err, step.to);
      setOutcomes(prev => ({ ...prev, [step.from]: { kind: 'error', message } }));
    } finally {
      setRunning(null);
    }
  };

  return (
    <ol
      aria-label="Promotion pipeline"
      className="grid gap-2 md:grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)_minmax(6.5rem,auto)_minmax(0,1fr)_minmax(6.5rem,auto)] md:items-stretch"
    >
      {PIPELINE_BRANCHES.map((branch, index) => {
        const step = STEPS[index];
        return (
          <React.Fragment key={branch}>
            <li className="min-w-0">
              <StageNode
                branch={branch}
                exists={has(branch)}
                selected={selectedBranch === branch}
                onSelect={onSelectBranch ? () => onSelectBranch(branch) : undefined}
              />
            </li>
            {step && (
              <li className="min-w-0" aria-label={`${step.from} to ${step.to}`}>
                <StepLink
                  step={step}
                  compare={compares[step.from]}
                  missing={!has(step.from) ? step.from : !has(step.to) ? step.to : null}
                  canPromote={step.to === 'uat' ? canPromoteUat : canPromote}
                  running={running === step.from}
                  busy={running !== null}
                  outcome={outcomes[step.from]}
                  openPull={openPromotions[step.from]}
                  blockedReason={step.to === 'main' ? notApproved : undefined}
                  onPromote={() => void promote(step)}
                />
              </li>
            )}
          </React.Fragment>
        );
      })}
    </ol>
  );
};

const StageNode: React.FC<{
  branch: PipelineBranch;
  exists: boolean;
  selected: boolean;
  onSelect?: () => void;
}> = ({ branch, exists, selected, onSelect }) => {
  const label = (
    <>
      <span className="flex items-center gap-1.5 font-mono text-xs text-content">
        <span className={`h-1.5 w-1.5 rounded-full ${exists ? 'bg-emerald-400' : 'bg-gray-600'}`} aria-hidden />
        {branch}
      </span>
      <span className="text-[10px] text-content-muted">{exists ? STAGE_LABEL[branch] : 'Branch missing'}</span>
    </>
  );
  if (!onSelect) {
    return <div className="flex h-full w-full flex-col items-start justify-center gap-0.5 rounded-lg border border-divider bg-well px-3 py-2.5">{label}</div>;
  }
  return <button
    type="button"
    onClick={onSelect}
    disabled={!exists}
    aria-pressed={selected}
    title={exists ? `Browse ${branch}` : `This repository has no ${branch} branch`}
    className={`flex h-full w-full flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
      selected
        ? 'border-divider bg-selected'
        : 'border-divider bg-well hover:border-divider'
    }`}
  >
    {label}
  </button>;
};

const StepLink: React.FC<{
  step: Step;
  compare: RepoResource<RepoCompare>;
  /** A branch on either side that does not exist. */
  missing: string | null;
  canPromote: boolean;
  running: boolean;
  busy: boolean;
  outcome: Outcome | undefined;
  /** The promotion pull request already open for this step. */
  openPull?: { number: number; url: string };
  /** Why this step cannot go now (the client has not approved uat), shown before any click. */
  blockedReason?: string;
  onPromote: () => void;
}> = ({ step, compare, missing, canPromote, running, busy, outcome, openPull, blockedReason, onPromote }) => {
  const ahead = compare.data?.aheadBy ?? 0;
  const behind = compare.data?.behindBy ?? 0;

  let summary: React.ReactNode;
  const idleLabel = step.to === 'main' ? 'Publish to production' : `Promote ${step.from} → ${step.to}`;
  const runningLabel = step.to === 'main' ? 'Publishing…' : 'Promoting…';
  if (missing) {
    summary = <span className="text-content-muted">No {missing} branch to compare</span>;
  } else if (compare.loading && !compare.data) {
    summary = (
      <div role="status"><span className="sr-only">Comparing branches</span><Skeleton className="h-3 w-20" /></div>
    );
  } else if (compare.error) {
    summary = <span className="text-status-warning">{compare.error}</span>;
  } else if (compare.data) {
    summary = ahead > 0 ? (
      <span className="text-content">
        <span className="font-mono">{step.from}</span> is{' '}
        <span className="font-semibold tabular-nums text-content">{ahead}</span> commit{ahead === 1 ? '' : 's'} ahead of{' '}
        <span className="font-mono">{step.to}</span>
      </span>
    ) : (
      <span className="text-content-muted">
        <span className="font-mono">{step.to}</span> has everything on <span className="font-mono">{step.from}</span>
      </span>
    );
  }

  return (
    <div className="flex h-full flex-col justify-center gap-1.5 rounded-lg border border-dashed border-divider px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
          <ArrowRight className="h-3 w-3 flex-shrink-0 text-content-muted max-md:rotate-90" aria-hidden />
          {summary}
          {compare.data && behind > 0 && (
            <span className="text-content-muted">· {behind} behind</span>
          )}
        </div>
        {/* dev → uat with its pull request open has nothing new to offer; publishing merges the open one. */}
        {canPromote && !missing && !(step.to === 'uat' && openPull) && (
          <button
            type="button"
            onClick={onPromote}
            disabled={busy || compare.loading || !compare.data || ahead === 0 || Boolean(blockedReason)}
            className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-action px-2.5 py-1 text-[11px] font-medium text-on-action transition-colors hover:bg-action-hover disabled:opacity-40"
          >
            {running ? <Loader2 className="h-3 w-3 motion-safe:animate-spin" aria-hidden /> : <GitMerge className="h-3 w-3" aria-hidden />}
            {running ? runningLabel : idleLabel}
          </button>
        )}
      </div>
      <div aria-live="polite" className="text-[11px]">
        {openPull && !outcome && (
          <p className="text-content-secondary">Promotion open: <PullRequestLink url={openPull.url} number={openPull.number} /></p>
        )}
        {blockedReason && !outcome && <p className="text-status-warning">{blockedReason}</p>}
        {outcome && <PromoteOutcome step={step} outcome={outcome} />}
      </div>
    </div>
  );
};

const PromoteOutcome: React.FC<{ step: Step; outcome: Outcome }> = ({ step, outcome }) => {
  if (outcome.kind === 'error') {
    return <p role="alert" className="text-status-warning">{outcome.message}</p>;
  }
  if (outcome.kind === 'published') return <PublishOutcome result={outcome.result} />;
  const { result } = outcome;
  if (result.status === 'nothing_to_promote') {
    return (
      <p className="flex items-center gap-1.5 text-content-secondary">
        <Info className="h-3 w-3" aria-hidden /> Nothing to promote — {step.to} already has everything on {step.from}.
      </p>
    );
  }
  const opened = result.status === 'opened';
  const commits = opened ? result.commits : undefined;
  return (
    <p className={opened ? 'text-status-success' : 'text-content-secondary'}>
      {opened ? 'Opened ' : 'Already open: '}
      <PullRequestLink url={result.url} number={result.number} />
      {opened && typeof commits === 'number' && ` with ${commits} commit${commits === 1 ? '' : 's'}`}
    </p>
  );
};

/** What publishing did, and whether GitHub itself holds main to the client's approval. */
const PublishOutcome: React.FC<{ result: PublishResult }> = ({ result }) => {
  let line: React.ReactNode;
  if (result.status === 'published') {
    line = (
      <p className="text-status-success">
        Published to production: merged <PullRequestLink url={result.url} number={result.number} />.
      </p>
    );
  } else if (result.status === 'merge_blocked') {
    line = (
      <p role="alert" className="text-status-warning">
        Not published: <PullRequestLink url={result.url} number={result.number} /> is still open. {result.reason}
      </p>
    );
  } else {
    line = (
      <p className="flex items-center gap-1.5 text-content-secondary">
        <Info className="h-3 w-3" aria-hidden /> Nothing to publish — main already has everything on uat.
      </p>
    );
  }
  return (
    <>
      {line}
      {!result.enforcement.enforced && (
        <p className="text-content-muted">
          GitHub does not require the client’s approval on main for this repository, so only Alpha checks it: {result.enforcement.reason}
        </p>
      )}
    </>
  );
};

const PullRequestLink: React.FC<{ url: string; number: number }> = ({ url, number }) => (
  <a
    href={url}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-1 underline decoration-white/20 underline-offset-2 transition-colors hover:text-content"
  >
    pull request #{number}
    <ExternalLink className="h-3 w-3" aria-hidden />
    <span className="sr-only">(opens GitHub)</span>
  </a>
);
