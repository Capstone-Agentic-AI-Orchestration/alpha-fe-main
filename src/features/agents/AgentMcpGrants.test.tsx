import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Agent, McpServer } from '@/shared/types';
import { McpGrantsList } from './AgentMcpGrants';

vi.mock('@/shared/services/apiService', () => ({ apiService: {} }));

const builtin = (name: string, permission: boolean): McpServer => ({
  name, transport: 'stdio', command: 'node', builtin: true, permission, enabled: true, unattendedWrites: false, buildAccess: false
});
const servers: McpServer[] = [
  builtin('alpha-github', true),
  builtin('alpha-hosting', true),
  builtin('alpha-project-files', false),
  { name: 'playwright', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'], builtin: false, permission: false, enabled: true, unattendedWrites: false, buildAccess: false },
  { name: 'context7', transport: 'stdio', command: 'npx', builtin: false, permission: false, enabled: true, unattendedWrites: false, buildAccess: true },
  { name: 'docs', transport: 'stdio', command: 'npx', builtin: false, permission: false, enabled: false, unattendedWrites: false, buildAccess: false }
];
// 'filesystem' is a per-agent grant left over from before servers were set up per computer.
const agent = { id: 'a1', name: 'Builder', mcpServers: ['filesystem', 'alpha-github'] } as Agent;

describe('McpGrantsList', () => {
  const html = renderToStaticMarkup(<McpGrantsList agent={agent} servers={servers} onChange={vi.fn()} onOpenFile={vi.fn()} />);

  it('offers switches only for Alpha\'s built-in permissions', () => {
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html).toContain('Push code and open pull requests');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-checked="false"');
  });

  it('lists this computer\'s servers read-only, for every agent, and hides old per-agent grants', () => {
    expect(html).toContain('MCP servers on this computer');
    expect(html).toContain('npx -y @playwright/mcp@latest');
    expect(html).toContain('all agents');
    expect(html).toContain('all agents · builds');
    expect(html).toContain('>off<');
    expect(html).not.toContain('filesystem');
  });
});
