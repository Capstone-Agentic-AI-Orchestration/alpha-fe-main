import { LoadingRows } from '@/shared/components/ui/skeleton';
import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';

import { apiService } from '@/shared/services/apiService';
import { Agent, McpServer } from '@/shared/types';
import { FileManagedBadge, isManagedByFile } from './FileManagedBadge';

/**
 * What this agent may use over MCP.
 *
 * MCP servers are set up once per computer in Settings, and every enabled one
 * reaches every agent the person runs there, so there is nothing to grant here.
 * What an agent still holds one by one are Alpha's built-in permissions:
 * alpha-github (push and open pull requests) and alpha-hosting (the project's
 * hosting tools). Those are the only switches; the computer's servers are
 * listed underneath so the agent page says what a run will actually get.
 */

interface Props {
  agent: Agent;
  onChange: (mcpServers: string[]) => void;
  /** Takes the user to the persona file, where a file-managed grant is edited. */
  onOpenFile: () => void;
  readOnly?: boolean;
}

const PERMISSION_LABELS: Record<string, string> = {
  'alpha-github': 'Push code and open pull requests',
  'alpha-hosting': 'Read hosting status, logs and variables'
};

function describe(server: McpServer): string {
  return server.transport === 'stdio'
    ? [server.command ?? '', ...(server.args ?? [])].filter(Boolean).join(' ')
    : server.url ?? '';
}

/** Who gets a server from this computer: nobody, every agent, or every agent and builds. */
function reach(server: McpServer): string {
  if (!server.enabled) return 'off';
  return server.buildAccess ? 'all agents · builds' : 'all agents';
}

export function AgentMcpGrants({ agent, onChange, onOpenFile, readOnly = false }: Readonly<Props>) {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    apiService
      .getMcpServers()
      .then(list => { if (!cancelled) setServers(list); })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return <LoadingRows label="Reading this computer's MCP servers" rows={2} className="py-1" />;
  }

  if (failed) {
    return (
      <div className="p-3 rounded-xl bg-well border border-divider space-y-1">
        <div className="font-mono text-xs text-content-secondary">
          {(agent.mcpServers ?? []).length ? (agent.mcpServers ?? []).join(', ') : 'No built-in permissions'}
        </div>
        <div className="text-[10px] text-status-warning">
          Could not load this computer&apos;s MCP servers. This is what the agent currently has stored.
        </div>
      </div>
    );
  }

  return <McpGrantsList agent={agent} servers={servers} onChange={onChange} onOpenFile={onOpenFile} readOnly={readOnly} />;
}

/** The agent's permission switches and this computer's servers, from an already loaded list. */
export function McpGrantsList({ agent, servers, onChange, onOpenFile, readOnly = false }: Readonly<Props & { servers: McpServer[] }>) {
  const permissions = servers.filter(server => server.permission);
  const permissionNames = new Set(permissions.map(server => server.name));
  // Only built-in permissions are stored on an agent now; older per-agent grants are ignored.
  const granted = (agent.mcpServers ?? []).filter(name => permissionNames.has(name));
  const shared = servers.filter(server => !server.builtin);
  const alsoInFile = isManagedByFile(agent, 'mcpServers');

  const toggle = (name: string) => {
    if (readOnly) return;
    onChange(granted.includes(name) ? granted.filter(n => n !== name) : [...granted, name]);
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium text-content-muted uppercase tracking-wider">Alpha permissions</span>
          {alsoInFile && <FileManagedBadge onOpenFile={onOpenFile} />}
        </div>

        {permissions.map(server => {
          const isGranted = granted.includes(server.name);

          return (
            // A real button rather than a clickable div: this is a toggle, so it
            // should be reachable by keyboard and announced as one.
            <button
              key={server.name}
              type="button"
              role="switch"
              aria-checked={isGranted}
              disabled={readOnly}
              onClick={() => toggle(server.name)}
              className={`w-full text-left p-3 rounded-xl border flex items-start justify-between gap-3 transition-colors ${
                readOnly ? 'cursor-default opacity-80' : 'cursor-pointer'
              } ${
                isGranted
                  ? 'bg-surface-raised border-divider text-content'
                  : 'bg-transparent border-divider text-content-muted hover:text-content-secondary'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-xs text-content">{PERMISSION_LABELS[server.name] ?? server.name}</span>
                  <span className="flex items-center gap-1 text-[10px] text-content-muted font-mono">
                    <Lock className="w-2.5 h-2.5" />
                    {server.name}
                  </span>
                </div>
              </div>

              <div
                className={`shrink-0 mt-0.5 w-8 h-4 rounded-full transition-colors relative ${
                  isGranted ? 'bg-status-success-subtle' : 'bg-surface-raised'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-3 h-3 rounded-full bg-on-accent transition-all ${
                    isGranted ? 'left-4' : 'left-0.5'
                  }`}
                />
              </div>
            </button>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <span className="text-[10px] font-medium text-content-muted uppercase tracking-wider">MCP servers on this computer</span>
        {shared.length ? (
          <div className="p-3 rounded-xl bg-well border border-divider space-y-2">
            {shared.map(server => (
              <div key={server.name} className={server.enabled ? '' : 'opacity-60'}>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-xs text-content">{server.name}</span>
                  <span className="text-[10px] text-content-muted font-mono">{reach(server)}</span>
                </div>
                <div className="font-mono text-[10px] text-content-muted break-all">{describe(server)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-well border border-divider text-xs text-content-secondary">
            No MCP servers on this computer yet.
          </div>
        )}
        <p className="text-[10px] text-content-muted leading-snug">
          Every agent you run on this computer gets these when it works a card, whatever its autonomy level;
          servers marked &ldquo;builds&rdquo; also reach the tasks that write code in a build. Add or switch them off
          under Settings &rarr; Connected Accounts. Teammates set up their own.
        </p>
      </div>
    </div>
  );
}

