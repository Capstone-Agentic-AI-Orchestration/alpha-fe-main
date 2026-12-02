import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrchestratorActivityPanel } from './OrchestratorActivityPanel';

const tasks = [
  { id: 'web', title: 'Build the rooms screen', ownerName: 'Frontend Agent', ownerAgentId: 'frontend', status: 'running', assignmentReason: 'Owns the web app.' },
  { id: 'api', title: 'Serve room availability', ownerName: 'Backend Agent', ownerAgentId: 'backend', status: 'running', assignmentReason: 'Owns the API.' }
];
const render = (run: Record<string, unknown>) => renderToStaticMarkup(<OrchestratorActivityPanel
  workflow={{ run: { status: 'executing', goal: 'Show available rooms.', ...run }, tasks, attempts: [] } as never}
  onClose={() => undefined} onViewPlan={() => undefined} onViewTask={() => undefined} />);

describe('the orchestrator activity panel', () => {
  it('shows every specialist running side by side', () => {
    const markup = render({ currentTaskId: 'web', activeTaskIds: ['web', 'api'] });
    expect(markup.match(/Running side by side/g)).toHaveLength(2);
    expect(markup).toContain('Build the rooms screen');
    expect(markup).toContain('Serve room availability');
  });

  it('keeps the single current assignment from a backend that reports only currentTaskId', () => {
    const markup = render({ currentTaskId: 'api' });
    expect(markup).toContain('Current assignment · Backend Agent');
    expect(markup).not.toContain('Build the rooms screen');
  });
});

