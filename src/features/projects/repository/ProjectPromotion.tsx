import React from 'react';
import { GitMerge } from 'lucide-react';

import { apiService } from '@/shared/services/apiService';
import type { RepoBranch, RepoPullRequest } from '@/shared/types';
import { PipelineStrip, type OpenPromotions } from './PipelineStrip';
import { RepoSection, SectionError, SectionLoading } from './SectionState';
import { useRepoResource } from './useRepoResource';

const shortName = (repo: string) => repo.split('/').pop() ?? repo;

/** The promotion pull request each step has open, found among the repository's open pull requests. */
export function openPromotions(pulls: RepoPullRequest[]): OpenPromotions {
  const find = (head: string, base: string) => pulls.find(pull => pull.head === head && pull.base === base);
  const dev = find('dev', 'uat');
  const uat = find('uat', 'main');
  return {
    ...(dev ? { dev: { number: dev.number, url: dev.url } } : {}),
    ...(uat ? { uat: { number: uat.number, url: uat.url } } : {})
  };
}

/**
 * dev → uat → main for every repository of the project, on the Pull requests tab beside the
 * pull requests it opens. One row per repository, so a frontend and its backend move together.
 */
export const ProjectPromotion: React.FC<{
  projectId: string;
  repositories: string[];
  canPromote: boolean;
  canPromoteUat: boolean;
  /** A row opened or merged a pull request. */
  onPromoted?: (repo: string) => void;
}> = ({ projectId, repositories, canPromote, canPromoteUat, onPromoted }) => (
  <RepoSection id={`promotion-${projectId}`} title="Branch promotion: dev → uat → main" icon={<GitMerge className="h-3.5 w-3.5 text-content-muted" aria-hidden />}>
    <div className="divide-y divide-divider">
      {repositories.map(repo => (
        <PromotionRow key={repo} projectId={projectId} repo={repo} canPromote={canPromote} canPromoteUat={canPromoteUat} onPromoted={onPromoted} />
      ))}
    </div>
  </RepoSection>
);

function PromotionRow({ projectId, repo, canPromote, canPromoteUat, onPromoted }: {
  projectId: string; repo: string; canPromote: boolean; canPromoteUat: boolean; onPromoted?: (repo: string) => void;
}) {
  const branches = useRepoResource<{ branches: RepoBranch[] }>(() => apiService.getRepoBranches(projectId, repo), `${projectId}|${repo}|promotion-branches`);
  const pulls = useRepoResource<{ pullRequests: RepoPullRequest[] }>(() => apiService.getRepoPulls(projectId, repo, 'open'), `${projectId}|${repo}|promotion-pulls`);
  let body: React.ReactNode;
  if (branches.loading && !branches.data) body = <SectionLoading label="Loading branches…" />;
  else if (branches.error) body = <SectionError message={branches.error} onRetry={branches.reload} />;
  else body = (
    <PipelineStrip projectId={projectId} repo={repo} branchNames={(branches.data?.branches ?? []).map(branch => branch.name)}
      canPromote={canPromote} canPromoteUat={canPromoteUat} openPromotions={openPromotions(pulls.data?.pullRequests ?? [])}
      onPromoted={() => { branches.reload(); pulls.reload(); onPromoted?.(repo); }} />
  );
  return (
    <div className="space-y-2 p-3">
      <p className="truncate font-mono text-[11px] text-content-secondary" title={repo}>{shortName(repo)}</p>
      {body}
    </div>
  );
}
