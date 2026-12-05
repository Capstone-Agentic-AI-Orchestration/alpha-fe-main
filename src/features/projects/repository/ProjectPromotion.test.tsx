import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { ApiRequestError } from '@/shared/services/apiService';
import type { RepoPullRequest } from '@/shared/types';
import { PipelineStrip, promotionErrorMessage } from './PipelineStrip';
import { ProjectPromotion, openPromotions } from './ProjectPromotion';

const pull = (number: number, head: string, base: string): RepoPullRequest =>
  ({ number, title: 'Promote', url: 'https://github.com/acme/shop/pull/' + number, head, base, draft: false, createdAt: '', promotion: true });

describe('why a promotion did not happen', () => {
  it('blames the role only when the server says the role was refused', () => {
    const role = new ApiRequestError(403, 'API Error [403]: Your workspace role cannot project promote.', 'capability_denied');
    expect(promotionErrorMessage(role, 'main')).toBe('Only a project manager or an admin can publish to production.');
    expect(promotionErrorMessage(role, 'uat')).toBe('Your workspace role cannot deliver this project to UAT.');
  });

  it("shows GitHub's refusal, and any other 403, in the server's words", () => {
    const github = new ApiRequestError(502, 'API Error [502]: GitHub refused to mark the uat commit as cleared for release: OAuth App access restrictions.', 'github_refused');
    expect(promotionErrorMessage(github, 'main')).toBe('GitHub refused to mark the uat commit as cleared for release: OAuth App access restrictions.');
    const other = new ApiRequestError(403, 'API Error [403]: Resource not accessible by integration');
    expect(promotionErrorMessage(other, 'main')).toBe('Resource not accessible by integration');
  });
});

describe('branch promotion on the Pull requests tab', () => {
  it('finds the promotion pull requests already open for each step', () => {
    expect(openPromotions([pull(3, 'dev', 'uat'), pull(4, 'feature', 'dev'), pull(5, 'uat', 'main')])).toEqual({
      dev: { number: 3, url: 'https://github.com/acme/shop/pull/3' }, uat: { number: 5, url: 'https://github.com/acme/shop/pull/5' }
    });
    expect(openPromotions([pull(4, 'feature', 'dev')])).toEqual({});
  });

  it('shows one row for every repository of the project', () => {
    const html = renderToStaticMarkup(<ProjectPromotion projectId="p1" repositories={['acme/shop-fe', 'acme/shop-be']} canPromote canPromoteUat />);
    expect(html).toContain('Branch promotion: dev → uat → main');
    expect(html).toContain('>shop-fe</p>');
    expect(html).toContain('>shop-be</p>');
  });

  it('shows an open dev → uat promotion instead of offering another, and keeps Publish', () => {
    const html = renderToStaticMarkup(<PipelineStrip projectId="p1" repo="acme/shop" branchNames={['dev', 'uat', 'main']} canPromote canPromoteUat
      openPromotions={{ dev: { number: 3, url: 'https://github.com/acme/shop/pull/3' } }} onPromoted={() => undefined} />);
    expect(html).toContain('Promotion open: ');
    expect(html).toContain('href="https://github.com/acme/shop/pull/3"');
    expect(html).toContain('pull request #3');
    expect(html).not.toContain('Promote dev → uat');
    expect(html).toContain('Publish to production');
  });

  it('shows the stages as labels when there is no branch to browse', () => {
    const html = renderToStaticMarkup(<PipelineStrip projectId="p1" repo="acme/shop" branchNames={['dev', 'uat', 'main']} canPromote={false} onPromoted={() => undefined} />);
    expect(html).not.toContain('Browse dev');
    expect(html).toContain('Development');
  });
});

