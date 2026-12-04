import { githubLink } from '@/shared/lib/githubLink';
import type { OrchestrationDelivery } from '@/shared/types/delivery';

/** How the status line under a finished build looks: still going, done, or needing someone. */
export type DeliveryTone = 'running' | 'success' | 'warning' | 'danger' | 'idle';
export interface DeliveryLink { label: string; href: string }
export interface DeliveryStatusLine { text: string; tone: DeliveryTone; links: DeliveryLink[] }

type Check = OrchestrationDelivery['repositories'][number]['checks'][number] & { repository: string; required: boolean };

const repoName = (repository: string) => repository.split('/').pop() || repository;

/** Every pull request is in dev: delivery records dev's merge commit once GitHub merged it. */
export function mergedIntoDev(delivery: OrchestrationDelivery): boolean {
  return delivery.repositories.length > 0 && delivery.repositories.every(repo => Boolean(repo.devHead));
}

/** The checks delivery last saw. Skipped jobs did not run, so "x of y passed" leaves them out. */
function tally(delivery: OrchestrationDelivery) {
  const checks: Check[] = delivery.repositories.flatMap(repo => repo.checks.map(check =>
    ({ ...check, repository: repo.repository, required: repo.requiredChecks.includes(check.name) })));
  const counted = checks.filter(check => check.state !== 'skipped');
  return {
    passed: counted.filter(check => check.state === 'passed').length, total: counted.length,
    pending: checks.filter(check => check.state === 'pending'),
    // A required check that was skipped checked nothing, so delivery treats it as failed too.
    failed: checks.filter(check => check.state === 'failed' || (check.state === 'skipped' && check.required))
  };
}

const progress = (count: { passed: number; total: number }) => count.total ? ` (${count.passed} of ${count.total} checks passed)` : '';

/** One link per codebase to a check still running, so the run can be watched. */
function runningLinks(pending: Check[]): DeliveryLink[] {
  const links = new Map<string, DeliveryLink>();
  for (const check of pending) {
    const href = githubLink(check.url);
    if (href && !links.has(check.repository)) links.set(check.repository, { label: `View the ${repoName(check.repository)} run`, href });
  }
  return [...links.values()];
}

/** The checks that stopped delivery, each linking to its run. */
function failedLinks(failed: Check[]): DeliveryLink[] {
  return failed.flatMap(check => {
    const href = githubLink(check.url);
    return href ? [{ label: `${check.name} (${repoName(check.repository)})`, href }] : [];
  }).slice(0, 3);
}

/**
 * Where a published build stands after its pull requests opened, in one sentence: checks running,
 * merged into dev, dev CI running or passed, UAT. Read from the saved delivery record.
 */
export function deliveryStatusLine(delivery: OrchestrationDelivery): DeliveryStatusLine {
  const count = tally(delivery);
  const grant = delivery.authorization;
  const automatic = Boolean(grant && !grant.paused);
  const running = (text: string): DeliveryStatusLine => ({ text, tone: 'running', links: runningLinks(count.pending) });
  switch (delivery.stage) {
    case 'pr_checks': return running(`Waiting for checks on the pull request${delivery.repositories.length > 1 ? 's' : ''}${progress(count)}.`);
    case 'dev_sync': return running('dev moved on, so Alpha is bringing it into the build branch and running the checks again.');
    case 'dev_approval': return { text: automatic ? 'Checks passed. Alpha is merging into dev.' : 'Checks passed. Ready to merge into dev.', tone: 'idle', links: [] };
    case 'dev_checks': return running(`Merged into dev. Dev CI is running${progress(count)}.`);
    case 'uat_prepare': return { tone: 'success', links: [], text: automatic && grant?.scope !== 'dev'
      ? 'Merged into dev, and dev CI passed. Preparing the promotion to UAT.'
      : 'Merged into dev, and dev CI passed. Promotion to UAT is next: ask in the chat, or use Deliver to UAT in the Delivery panel.' };
    case 'uat_checks': return running(`Promoting to UAT. Checks are running on the promotion${progress(count)}.`);
    case 'uat_approval': return { text: automatic ? 'UAT promotion checks passed. Alpha is promoting to UAT.' : 'UAT promotion checks passed. Ready to promote to UAT.', tone: 'idle', links: [] };
    case 'uat_deploying': return running('Promoted to UAT. Waiting for UAT CI and the deployment check.');
    case 'uat_ready': return { text: 'In UAT and verified. Ready for PM review.', tone: 'success', links: [] };
    case 'repair_required': return { text: delivery.reason, tone: 'danger', links: failedLinks(count.failed) };
    case 'blocked': return { text: delivery.reason, tone: 'warning', links: [] };
    default: return { text: delivery.reason, tone: 'idle', links: [] };
  }
}
