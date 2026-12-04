import { useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { useApp } from '@/app/AppContext';
import { RepoCustomDomains } from '@/features/projects/repository/RepoCustomDomains';
import type { OperationsTarget } from '@/shared/types/operations';
import { row } from './ui';

/**
 * The live Vercel frontends of the projects in view, each with its custom
 * domains one click away. An admin works from the Operations Center rather
 * than a project's own pages, so this is where they connect a client's domain.
 *
 * Changes go to the project's own workspace, which the admin must belong to:
 * one they only oversee from here is listed with what to do instead.
 */

/** One row per frontend: its live site, not each address it is checked at. */
function liveFrontends(targets: OperationsTarget[]): OperationsTarget[] {
  const byFrontend = new Map<string, OperationsTarget>();
  for (const target of targets) {
    if (target.provider !== 'vercel' || target.environment !== 'production' || !target.workspaceId) continue;
    const key = `${target.workspaceId}|${target.projectId}|${target.repository}`;
    if (!byFrontend.has(key)) byFrontend.set(key, target);
  }
  return [...byFrontend.values()];
}

function FrontendRow({ site, showWorkspace, isMember, canManage }: Readonly<{
  site: OperationsTarget; showWorkspace: boolean; isMember: boolean; canManage: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const panelId = `domains-${site.id}`;
  return <li className={`${row} py-2.5`}>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <div className="min-w-0">
        <div className="truncate font-medium text-content">{site.projectName}</div>
        <div className="truncate text-[12px] text-content-muted">
          {[showWorkspace ? site.workspaceName : null, site.repository].filter(Boolean).join(' · ')}
          {' · '}
          <a href={site.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-link">
            {site.url.replace(/^https?:\/\//, '')}<ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-controls={panelId}
        className="inline-flex items-center gap-1 rounded-md border border-divider px-2.5 py-1 text-[12px] text-content-secondary hover:bg-surface-high hover:text-content">
        Domains<ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
    </div>
    {open && <div id={panelId} className="mt-2.5">
      {isMember
        ? <RepoCustomDomains projectId={site.projectId} repo={site.repository} app={site.app ?? undefined}
          workspaceId={site.workspaceId} canManage={canManage} onLiveDomainsChanged={() => undefined} />
        : <p className="text-[12px] text-content-muted">
          You oversee {site.workspaceName ?? 'this workspace'} from here but are not a member of it. Join it to manage this site&apos;s domains.
        </p>}
    </div>}
  </li>;
}

export function CustomDomainSites({ targets, showWorkspace }: Readonly<{ targets: OperationsTarget[]; showWorkspace: boolean }>) {
  const { role, workspaces } = useApp();
  const memberOf = new Set(workspaces.map(workspace => workspace.id));
  const sites = liveFrontends(targets);
  if (!sites.length) return <p className="py-6 text-[14px] text-content-muted">No frontend is live on Vercel yet.</p>;
  return <ul>{sites.map(site => <FrontendRow key={site.id} site={site} showWorkspace={showWorkspace}
    isMember={memberOf.has(site.workspaceId ?? '')} canManage={role === 'admin' || role === 'pm'} />)}</ul>;
}
