import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Globe, Info, Loader2, Plus } from 'lucide-react';

import { apiService } from '@/shared/services/apiService';
import type { CustomDomain, CustomDomainRecord, CustomDomainState, CustomDomainsView, MonorepoAppId } from '@/shared/types';
import { CopyButton } from '@/shared/components/CopyButton';
import { describeRepoError } from './repoFormat';
import { RefreshButton, RepoSection, SectionError, SectionLoading } from './SectionState';
import { useRepoResource } from './useRepoResource';

const STATE_PILL: Record<CustomDomainState, { label: string; className: string }> = {
  waiting_dns: { label: 'Waiting for DNS', className: 'bg-status-warning-subtle text-status-warning' },
  verifying: { label: 'Verifying', className: 'bg-status-warning-subtle text-status-warning' },
  issuing_certificate: { label: 'Issuing certificate', className: 'bg-surface-raised text-content-secondary' },
  live: { label: 'Live', className: 'bg-status-success-subtle text-status-success' }
};

const STATE_HINT: Record<Exclude<CustomDomainState, 'live'>, string> = {
  waiting_dns: 'Add these records where the domain was bought. DNS changes can take up to 48 hours to reach everyone.',
  verifying: 'The domain reaches Vercel. Vercel still needs the TXT record to confirm this project may use it.',
  issuing_certificate: 'DNS is correct. Vercel is issuing the HTTPS certificate, which usually takes a few minutes.'
};

/** While a domain is on its way, Alpha checks it again this often for a PM or admin who has the panel open. */
const AUTO_CHECK_MS = 60_000;

const inputClass =
  'min-w-0 flex-1 rounded-md border border-divider bg-well px-2 py-1 font-mono text-[11px] text-content placeholder:text-content-muted focus:border-control focus:outline-none';

const RecordTable: React.FC<{ domain: string; records: CustomDomainRecord[] }> = ({ domain, records }) => (
  <div className="overflow-x-auto">
    <table className="w-full table-fixed text-left text-[11px]">
      <caption className="sr-only">DNS records for {domain}</caption>
      {/* Fixed columns, so the tables of several domains line up under each other. */}
      <colgroup>
        <col className="w-14 sm:w-16" />
        <col className="w-20 sm:w-24" />
        <col />
        <col className="w-[4.5rem]" />
      </colgroup>
      <thead className="text-[10px] text-content-muted">
        <tr>
          <th scope="col" className="py-1 pr-3 font-normal">Type</th>
          <th scope="col" className="py-1 pr-3 font-normal">Name</th>
          <th scope="col" className="py-1 pr-3 font-normal">Value</th>
          <th scope="col" className="py-1 font-normal"><span className="sr-only">Copy</span></th>
        </tr>
      </thead>
      <tbody className="font-mono text-content-secondary">
        {records.map(record => (
          <tr key={`${record.type}|${record.host}|${record.value}`} className="border-t border-divider">
            <td className="py-1.5 pr-3">{record.type}</td>
            <td className="py-1.5 pr-3">{record.host}</td>
            <td className="break-all py-1.5 pr-3">{record.value}</td>
            <td className="py-1.5 text-right">
              <CopyButton value={record.value} label={`${record.type} value for ${domain}`} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const DomainRow: React.FC<{
  domain: CustomDomain;
  canManage: boolean;
  busy: boolean;
  onRemove: (name: string) => void;
}> = ({ domain, canManage, busy, onRemove }) => {
  const [confirming, setConfirming] = useState(false);
  const pill = STATE_PILL[domain.state];

  return (
    <li className="space-y-2 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {domain.state === 'live' && !domain.redirectsTo ? (
            <a
              href={`https://${domain.name}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] text-link hover:text-link-hover"
            >
              <span className="truncate">{domain.name}</span>
              <ExternalLink className="h-3 w-3 flex-shrink-0" aria-hidden />
              <span className="sr-only">(opens site)</span>
            </a>
          ) : (
            <span className="truncate font-mono text-[11px] text-content">{domain.name}</span>
          )}
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${pill.className}`}>{pill.label}</span>
          {domain.redirectsTo !== null && <span className="text-[10px] text-content-muted">forwards to {domain.redirectsTo}</span>}
        </span>
        {canManage &&
          (confirming ? (
            <span className="flex items-center gap-1.5 text-[11px]">
              <span className="text-content-secondary">Remove {domain.name}?</span>
              <button
                type="button"
                onClick={() => onRemove(domain.name)}
                disabled={busy}
                className="rounded-md bg-status-danger-subtle px-2 py-0.5 font-medium text-status-danger hover:opacity-90 disabled:opacity-50"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="rounded-md px-2 py-0.5 text-content-secondary hover:bg-surface-high hover:text-content"
              >
                Cancel
              </button>
            </span>
          ) : (
            domain.redirectsTo === null && (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={busy}
                className="rounded-md px-2 py-0.5 text-[11px] text-content-secondary hover:bg-surface-high hover:text-content disabled:opacity-50"
              >
                Remove
              </button>
            )
          ))}
      </div>
      {domain.state !== 'live' && (
        <>
          <p className="text-[11px] leading-relaxed text-content-secondary">{STATE_HINT[domain.state]}</p>
          <RecordTable domain={domain.name} records={domain.records} />
        </>
      )}
    </li>
  );
};

/** What a removal leaves for the client to do: delete the records, or the domain stays claimable on Vercel. */
const RemovedNotice: React.FC<{ removed: CustomDomain[] }> = ({ removed }) => (
  <div role="alert" className="space-y-2 px-3.5 py-2.5">
    <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-status-warning">
      <AlertTriangle className="mt-0.5 h-3 w-3 flex-shrink-0" aria-hidden />
      <span>
        Ask the client to delete these records where the domain was bought. Until they do, the domain still points at
        Vercel and another Vercel account could claim it.
      </span>
    </p>
    {removed.map(domain => (
      <RecordTable key={domain.name} domain={domain.name} records={domain.records} />
    ))}
  </div>
);

const AddDomainForm: React.FC<{
  repo: string;
  hasDomains: boolean;
  busy: boolean;
  /** Resolves true once the domain is connected, which clears the field. */
  onAdd: (domain: string) => Promise<boolean>;
}> = ({ repo, hasDomains, busy, onAdd }) => {
  const [input, setInput] = useState('');
  const inputId = `repo-domain-input-${repo}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (input.trim() && (await onAdd(input.trim()))) setInput('');
  };

  return (
    <form onSubmit={event => void submit(event)} className="space-y-1.5 px-3.5 py-3">
      <label htmlFor={inputId} className="block text-[11px] text-content-secondary">
        {hasDomains
          ? 'Connect another domain'
          : 'Connect a domain the client bought, such as one from Z.com. The live site moves to it once its DNS points at Vercel.'}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder="clientshop.com"
          autoComplete="off"
          spellCheck={false}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-action px-2.5 py-1.5 text-[11px] font-medium text-on-action transition-colors hover:bg-action-hover disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 motion-safe:animate-spin" aria-hidden /> : <Plus className="h-3 w-3" aria-hidden />}
          Connect domain
        </button>
      </div>
    </form>
  );
};

/**
 * A frontend's own domain -- one the client bought at Z.com or anywhere else --
 * on its production site.
 *
 * Alpha cannot change the client's DNS, so this shows the records to add at
 * their registrar and how far along each domain is, checking again on its own
 * while one is on its way. Connecting and removing a domain is a release
 * decision: a project manager's or an admin's, as the server enforces.
 */
export const RepoCustomDomains: React.FC<{
  projectId: string;
  repo: string;
  app?: MonorepoAppId;
  /** The project's workspace, when it is not the active one (the Operations Center's sites). */
  workspaceId?: string;
  canManage: boolean;
  /** A domain went live or was removed, so production's address changed. */
  onLiveDomainsChanged: () => void;
}> = ({ projectId, repo, app, workspaceId, canManage, onLiveDomainsChanged }) => {
  const resource = useRepoResource<CustomDomainsView>(
    () => apiService.getRepoCustomDomains(projectId, repo, app, workspaceId),
    `${workspaceId ?? ''}|${projectId}|${repo}|${app ?? ''}|domains`
  );
  // The answer to the latest change or check, newer than the last read until the next one.
  const [latest, setLatest] = useState<CustomDomainsView | null>(null);
  const view = latest ?? resource.data;
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removed, setRemoved] = useState<CustomDomain[] | null>(null);

  const liveNames = (view?.domains ?? []).filter(domain => domain.state === 'live').map(domain => domain.name).join(',');
  const previousLive = useRef<string | null>(null);
  useEffect(() => {
    if (!view) return;
    if (previousLive.current !== null && previousLive.current !== liveNames) onLiveDomainsChanged();
    previousLive.current = liveNames;
  }, [view, liveNames, onLiveDomainsChanged]);

  const showResult = (result: CustomDomainsView) => {
    setLatest(result);
    const problems = [result.warning, result.partnerWiring && !result.partnerWiring.ok ? result.partnerWiring.error : undefined];
    setNotice(problems.filter(Boolean).join(' ') || null);
  };

  const check = async (quiet: boolean) => {
    if (!canManage) {
      setLatest(null);
      resource.reload();
      return;
    }
    setChecking(true);
    try {
      showResult(await apiService.refreshRepoCustomDomains(projectId, repo, app, workspaceId));
      if (!quiet) setError(null);
    } catch (err) {
      if (!quiet) setError(describeRepoError(err));
    } finally {
      setChecking(false);
    }
  };

  const pending = (view?.domains ?? []).some(domain => domain.state !== 'live');
  const checkRef = useRef(check);
  checkRef.current = check;
  useEffect(() => {
    if (!canManage || !pending) return;
    const timer = setInterval(() => {
      if (!document.hidden) void checkRef.current(true);
    }, AUTO_CHECK_MS);
    return () => clearInterval(timer);
  }, [canManage, pending]);

  const add = async (domain: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setRemoved(null);
    try {
      showResult(await apiService.addRepoCustomDomain(projectId, repo, domain, app, workspaceId));
      return true;
    } catch (err) {
      setError(describeRepoError(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiService.removeRepoCustomDomain(projectId, repo, name, app, workspaceId);
      showResult(result);
      setRemoved(result.removed ?? []);
    } catch (err) {
      setError(describeRepoError(err));
    } finally {
      setBusy(false);
    }
  };

  const domains = view?.domains ?? [];
  const message = [error, notice].filter(Boolean).join(' ');

  let body: React.ReactNode;
  if (resource.loading && !view) {
    body = <SectionLoading label="Loading domains…" layout="list" rows={2} />;
  } else if (resource.error && !view) {
    body = <SectionError message={resource.error} onRetry={resource.reload} />;
  } else {
    body = (
      <div className="divide-y divide-divider">
        {domains.length > 0 && (
          <ul className="divide-y divide-divider">
            {domains.map(domain => (
              <DomainRow key={domain.name} domain={domain} canManage={canManage} busy={busy} onRemove={name => void remove(name)} />
            ))}
          </ul>
        )}

        {pending && (
          <p className="flex items-start gap-1.5 px-3.5 py-2.5 text-[11px] leading-relaxed text-content-secondary">
            <Info className="mt-0.5 h-3 w-3 flex-shrink-0 text-content-muted" aria-hidden />
            <span>
              Only add these records. Keep the domain&apos;s nameservers and its email (MX) records as they are, or the
              client&apos;s email can stop working. Once the domain is live, the backend accepts requests from it automatically.
            </span>
          </p>
        )}

        {removed !== null && removed.length > 0 && <RemovedNotice removed={removed} />}

        {message !== '' && (
          <p role="alert" className="px-3.5 py-2.5 text-[11px] leading-relaxed text-status-warning">
            {message}
          </p>
        )}

        {canManage && <AddDomainForm repo={repo} hasDomains={domains.length > 0} busy={busy} onAdd={add} />}
        {!canManage && domains.length === 0 && (
          <p className="px-3.5 py-3 text-[11px] text-content-muted">No custom domain yet. A project manager or admin can connect one.</p>
        )}
      </div>
    );
  }

  return (
    <RepoSection
      id={`repo-domains-${repo}`}
      title="Custom domain"
      icon={<Globe className="h-3.5 w-3.5 text-link" aria-hidden />}
      actions={
        <RefreshButton
          onClick={() => void check(false)}
          loading={resource.loading || checking}
          label="Check domains again"
        />
      }
    >
      <div aria-busy={resource.loading || checking}>{body}</div>
    </RepoSection>
  );
};
