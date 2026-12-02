import { LoadingRows } from '@/shared/components/ui/skeleton';
import { useCallback, useEffect, useState } from 'react';
import {
  Database, Plus, Trash2, Loader2, AlertTriangle, Lock, X, Save
} from 'lucide-react';

import { apiService } from '@/shared/services/apiService';
import { McpServer, McpServerInput, McpTransport } from '@/shared/types';
import { useApp } from '@/app/AppContext';

/**
 * This computer's MCP servers.
 *
 * One list per desktop, kept in ~/.alpha/mcp.json. Every enabled server here
 * reaches every agent the person runs on this computer, in every workspace, so
 * nobody grants servers agent by agent. Nothing here is shared with teammates:
 * a stdio server is a command this computer runs, and only the person at it
 * decides what that is.
 *
 * The runner passes --strict-mcp-config on every turn, so whatever is
 * configured for the person's own CLI is unreachable from an Alpha agent.
 */

/** Ready-made servers that work for every agent provider (stdio, no account needed). */
const READY_MADE: { name: string; label: string; spec: McpServerInput }[] = [
  { name: 'playwright', label: 'Playwright', spec: { command: 'npx', args: ['-y', '@playwright/mcp@latest'] } },
  { name: 'context7', label: 'Context7 docs', spec: { command: 'npx', args: ['-y', '@upstash/context7-mcp'] } }
];

/**
 * The one line that says what this server actually is: the command line Alpha
 * will run for a stdio entry, the URL for an http one.
 */
function describeServer(server: Pick<McpServer, 'transport' | 'command' | 'args' | 'url'>): string {
  if (server.transport === 'http' || server.transport === 'sse') {
    return server.url ?? '';
  }
  return [server.command ?? '', ...(server.args ?? [])].filter(Boolean).join(' ');
}

interface DraftState {
  /** Null when adding; the existing name when editing, which then locks the field. */
  editing: string | null;
  name: string;
  transport: McpTransport;

  /** stdio */
  command: string;
  /** One argument per line — args are frequently paths, which may contain spaces. */
  argsText: string;

  /** http/sse */
  url: string;

  /**
   * KEY=value per line — the environment for stdio, the headers for http.
   * Never pre-filled: the daemon returns key names, never values.
   */
  secretsText: string;
}

const EMPTY_DRAFT: DraftState = {
  editing: null,
  name: '',
  transport: 'stdio',
  command: '',
  argsText: '',
  url: '',
  secretsText: ''
};

function parseArgs(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(Boolean);
}

function parseKeyValues(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Split on the FIRST '=' only: values routinely contain more of them, and a
    // bearer token or connection string almost always does.
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1);
  }
  return out;
}

function Switch({ on, disabled, label, onToggle }: Readonly<{ on: boolean; disabled: boolean; label: string; onToggle: () => void }>) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="flex items-center gap-2 text-[10px] text-content-secondary disabled:opacity-40"
    >
      <span className={`relative w-7 h-3.5 rounded-full transition-colors ${on ? 'bg-status-success-subtle' : 'bg-surface-raised'}`}>
        <span className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-on-accent transition-all ${on ? 'left-4' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}

export function McpServersPanel() {
  const { showToast, can } = useApp();
  const canManageMcp = can('manage_mcp');

  const [servers, setServers] = useState<McpServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<McpServer | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setServers(await apiService.getMcpServers());
    } catch (err: any) {
      showToast('Could not read your MCP servers', err?.message ?? String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!canManageMcp) return;
    if (!draft) return;
    const name = draft.name.trim();
    const secrets = parseKeyValues(draft.secretsText);
    const hasSecrets = Object.keys(secrets).length > 0;

    // The daemon rejects a payload mixing the two shapes, so build exactly one.
    const payload: McpServerInput =
      draft.transport === 'stdio'
        ? {
            command: draft.command.trim(),
            ...(parseArgs(draft.argsText).length ? { args: parseArgs(draft.argsText) } : {}),
            ...(hasSecrets ? { env: secrets } : {})
          }
        : {
            type: draft.transport,
            url: draft.url.trim(),
            ...(hasSecrets ? { headers: secrets } : {})
          };

    setBusy(true);
    try {
      setServers(await apiService.saveMcpServer(name, payload));
      setDraft(null);
      showToast('MCP server saved', `"${name}" is available to all your agents on this computer.`, 'success');
    } catch (err: any) {
      // The daemon owns validation — name shape, reserved names, spec shape, size.
      showToast('Not saved', err?.message ?? String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addReadyMade = async (item: typeof READY_MADE[number]) => {
    if (!canManageMcp || busy || servers.some(server => server.name === item.name)) return;
    setBusy(true);
    try {
      setServers(await apiService.saveMcpServer(item.name, item.spec));
      showToast(`${item.label} added`, 'All your agents on this computer can use it from their next run.', 'success');
    } catch (err: any) {
      showToast(`${item.label} not added`, err?.message ?? String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateSettings = async (server: McpServer, settings: { enabled?: boolean; unattendedWrites?: boolean; buildAccess?: boolean }) => {
    if (!canManageMcp || busy) return;
    setBusy(true);
    try {
      setServers(await apiService.updateMcpServerSettings(server.name, settings));
    } catch (err: any) {
      showToast('Not changed', err?.message ?? String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (server: McpServer) => {
    if (!canManageMcp) return;
    setBusy(true);
    try {
      setServers(await apiService.deleteMcpServer(server.name));
      setConfirmDelete(null);
      showToast('MCP server removed', `"${server.name}" is no longer on this computer.`, 'success');
    } catch (err: any) {
      showToast('Not removed', err?.message ?? String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const missingReadyMade = READY_MADE.filter(item => !servers.some(server => server.name === item.name));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-content flex items-center gap-2">
            <Database className="w-4 h-4 text-pink-400" />
            MCP Servers on this computer
          </h3>
          <p className="text-[11px] text-content-muted leading-snug max-w-xl">
            Every server that is on here is available to all the agents you run on this computer, in every
            workspace. Teammates set up their own. Values you enter are stored encrypted on this computer
            and never shown again.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setDraft(EMPTY_DRAFT)}
            disabled={!canManageMcp || busy || !!draft}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised hover:bg-surface-high disabled:opacity-40 border border-divider text-xs font-medium text-content transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add server
          </button>
        </div>
      </div>

      {missingReadyMade.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] text-content-muted">Add a ready-made server:</span>
          {missingReadyMade.map(item => (
            <button
              key={item.name}
              onClick={() => void addReadyMade(item)}
              disabled={!canManageMcp || busy}
              className="px-2.5 py-1 rounded-lg bg-surface-raised hover:bg-surface-high disabled:opacity-40 border border-divider text-[11px] font-medium text-content transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {loading && !servers.length ? (
        <LoadingRows label="Loading MCP servers" layout="list" />
      ) : (
        <div className="space-y-2">
          {servers.map(server => (
            <div
              key={server.name}
              className={`p-3 rounded-xl bg-well border border-divider ${server.enabled ? '' : 'opacity-70'}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-xs text-content">{server.name}</span>
                    {server.builtin && (
                      <span className="flex items-center gap-1 text-[10px] text-content-muted font-mono">
                        <Lock className="w-2.5 h-2.5" />
                        {server.permission ? 'built in · granted per agent' : 'built in'}
                      </span>
                    )}
                    {!server.builtin && !server.enabled && (
                      <span className="text-[10px] text-content-muted font-mono">off</span>
                    )}
                    <span className="text-[10px] text-content-muted font-mono">
                      {server.transport}
                    </span>
                  </div>

                  {/* What Alpha will run, or the endpoint it will connect to. */}
                  <div className="font-mono text-[10px] text-content-muted break-all">
                    {server.transport === 'stdio' && !server.builtin ? 'Runs: ' : ''}{describeServer(server)}
                  </div>

                  {(server.envKeys?.length ?? 0) > 0 && (
                    <div className="font-mono text-[10px] text-content-muted">
                      env: {server.envKeys!.join(', ')}
                    </div>
                  )}

                  {(server.headerKeys?.length ?? 0) > 0 && (
                    <div className="font-mono text-[10px] text-content-muted">
                      headers: {server.headerKeys!.join(', ')}
                    </div>
                  )}

                  {!server.builtin && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                      <Switch
                        on={server.enabled}
                        disabled={!canManageMcp || busy}
                        label={server.enabled ? 'On for all agents' : 'Off'}
                        onToggle={() => void updateSettings(server, { enabled: !server.enabled })}
                      />
                      <Switch
                        on={server.unattendedWrites}
                        disabled={!canManageMcp || busy || !server.enabled}
                        label="Let agents use action tools without asking"
                        onToggle={() => void updateSettings(server, { unattendedWrites: !server.unattendedWrites })}
                      />
                      <Switch
                        on={server.buildAccess}
                        disabled={!canManageMcp || busy || !server.enabled}
                        label="Use in builds"
                        onToggle={() => void updateSettings(server, { buildAccess: !server.buildAccess })}
                      />
                    </div>
                  )}
                </div>

                {!server.builtin && (
                  <div className="shrink-0 flex items-center gap-1">
                    <button
                      onClick={() =>
                        setDraft({
                          editing: server.name,
                          name: server.name,
                          transport: server.transport,
                          command: server.command ?? '',
                          argsText: (server.args ?? []).join('\n'),
                          url: server.url ?? '',
                          // Values are never returned, so an edit re-enters them.
                          secretsText: ''
                        })
                      }
                      disabled={!canManageMcp || busy || !!draft}
                      className="px-2 py-1 rounded-lg text-[10px] text-content-secondary hover:text-content hover:bg-surface-high disabled:opacity-40 transition-colors"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setConfirmDelete(server)}
                      disabled={!canManageMcp || busy || !!draft}
                      title="Remove from this computer"
                      className="p-1.5 rounded-lg text-content-muted hover:text-status-danger hover:bg-status-danger-subtle disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-content-muted transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1 text-[10px] text-content-muted leading-snug max-w-xl">
        <p>
          These servers are not limited by an agent&apos;s autonomy level. They are used when an agent works a
          card on its own. In builds, only servers set to &ldquo;Use in builds&rdquo; are used, and only by the
          planner and the tasks that write code; review, validation, audit and delivery never get them. Chat
          uses only Alpha&apos;s built-in tools.
        </p>
        <p>
          Agents run unattended, so Codex agents can only use a server&apos;s read-only tools, and Antigravity
          agents none of them, until you let agents use its action tools without asking. Codex and OpenCode
          agents skip http servers.
        </p>
      </div>

      {draft && (
        <div className="p-3 rounded-xl bg-well border border-divider space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-content-secondary">
              {draft.editing ? `Edit ${draft.editing}` : 'New MCP server'}
            </span>
            <button
              onClick={() => setDraft(null)}
              className="p-1 rounded text-content-muted hover:text-content transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
              Name
            </label>
            <input
              value={draft.name}
              // Renaming would be an add plus a delete; it is clearer to do those.
              disabled={!!draft.editing}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
              placeholder="my-postgres"
              className="w-full bg-surface border border-control rounded-lg px-2.5 py-1.5 text-content font-mono text-xs disabled:opacity-50 focus:outline-none focus:border-control"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
              Transport
            </label>
            <div className="flex gap-1.5">
              {(['stdio', 'http'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setDraft({ ...draft, transport: t })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                    draft.transport === t || (t === 'http' && draft.transport === 'sse')
                      ? 'bg-surface-raised border-divider text-content'
                      : 'bg-transparent border-divider text-content-muted hover:text-content-secondary'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-content-muted leading-snug">
              {draft.transport === 'stdio'
                ? 'Alpha runs this command on this computer for each agent run that uses it.'
                : 'Alpha connects to a URL. Codex and OpenCode agents cannot use http servers.'}
            </p>
          </div>

          {draft.transport === 'stdio' ? (
            <>
              <div className="space-y-1.5">
                <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
                  Command
                </label>
                <input
                  value={draft.command}
                  onChange={e => setDraft({ ...draft, command: e.target.value })}
                  placeholder="npx"
                  className="w-full bg-surface border border-control rounded-lg px-2.5 py-1.5 text-content font-mono text-xs focus:outline-none focus:border-control"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
                  Arguments — one per line
                </label>
                <textarea
                  value={draft.argsText}
                  onChange={e => setDraft({ ...draft, argsText: e.target.value })}
                  rows={3}
                  placeholder={'-y\n@modelcontextprotocol/server-memory'}
                  className="w-full bg-surface border border-control rounded-lg px-2.5 py-1.5 text-content font-mono text-xs resize-y focus:outline-none focus:border-control"
                />
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
                URL
              </label>
              <input
                value={draft.url}
                onChange={e => setDraft({ ...draft, url: e.target.value })}
                placeholder="https://mcp.context7.com/mcp"
                className="w-full bg-surface border border-control rounded-lg px-2.5 py-1.5 text-content font-mono text-xs focus:outline-none focus:border-control"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-medium text-content-muted uppercase tracking-wider">
              {draft.transport === 'stdio' ? 'Environment' : 'Headers'} — KEY=value per line
            </label>
            <textarea
              value={draft.secretsText}
              onChange={e => setDraft({ ...draft, secretsText: e.target.value })}
              rows={2}
              placeholder={
                draft.transport === 'stdio'
                  ? 'DATABASE_URL=postgres://...'
                  : 'Authorization=Bearer ...'
              }
              className="w-full bg-surface border border-control rounded-lg px-2.5 py-1.5 text-content font-mono text-xs resize-y focus:outline-none focus:border-control"
            />
            <p className="text-[10px] text-content-muted leading-snug">
              {draft.editing
                ? 'Values are never shown again, so leaving this empty clears what is stored. Re-enter anything you want to keep.'
                : 'Stored encrypted on this computer, not in mcp.json. Write ${NAME} to use a value from your environment or an agent\u2019s variables instead, so work for each client can use its own.'}
            </p>
          </div>

          {/* What will actually happen, assembled from the fields above. */}
          {(draft.transport === 'stdio' ? draft.command.trim() : draft.url.trim()) && (
            <div className="p-2 rounded-lg bg-well border border-divider">
              <div className="text-[10px] text-content-muted mb-1">
                {draft.transport === 'stdio' ? 'Alpha will run on this computer:' : 'Alpha will connect to:'}
              </div>
              <div className="font-mono text-[10px] text-content-secondary break-all">
                {describeServer({
                  transport: draft.transport,
                  command: draft.command.trim(),
                  args: parseArgs(draft.argsText),
                  url: draft.url.trim()
                })}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={() => void save()}
              disabled={
                busy ||
                !draft.name.trim() ||
                (draft.transport === 'stdio' ? !draft.command.trim() : !draft.url.trim())
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-canvas text-xs font-medium disabled:opacity-40 transition-opacity"
            >
              {busy
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <Save className="w-3.5 h-3.5" />}
              Save
            </button>
            <button
              onClick={() => setDraft(null)}
              className="px-3 py-1.5 rounded-lg text-xs text-content-secondary hover:text-content transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="p-3 rounded-xl bg-status-danger-subtle border border-status-danger-border space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-status-danger mt-0.5 shrink-0" />
            <div className="space-y-1 text-[11px] text-status-danger">
              <div>
                Remove <span className="font-mono">{confirmDelete.name}</span> from this computer?
              </div>
              <div className="leading-snug">
                Every agent you run here loses it from its next run, and its stored values are deleted.
                To keep it for later, switch it off instead.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 pl-5">
            <button
              onClick={() => void remove(confirmDelete)}
              disabled={busy}
              className="px-3 py-1.5 rounded-lg bg-status-danger-subtle hover:bg-status-danger-subtle border border-status-danger-border text-xs font-medium text-status-danger disabled:opacity-40 transition-colors"
            >
              {busy ? 'Removing...' : 'Remove'}
            </button>
            <button
              onClick={() => setConfirmDelete(null)}
              className="px-3 py-1.5 rounded-lg text-xs text-content-secondary hover:text-content transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

