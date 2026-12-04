import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

// Project modules read `window` when they load; this suite renders to static markup in Node.
vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= globalThis; });

let canRunBuilds = true;
let visibleTabs = ['clients'];
let sessionValues: Record<string, unknown> = {};
let projects = [{ id: 'p1', name: 'Website refresh', key: 'WEB' }];
let issues: Array<{ labels: string[] }> = [];
vi.mock('@/app/AppContext', () => ({
  useApp: () => ({
    createIssue: vi.fn(),
    showToast: vi.fn(),
    projects,
    issues,
    identity: { login: 'maya-reyes', name: 'Maya Reyes' },
    visibleTabs,
    can: (capability: string) => capability !== 'run_builds' || canRunBuilds
  }),
  useTabSessionState: <T,>(key: string, initial: T) => [key in sessionValues ? sessionValues[key] : initial, () => undefined]
}));
vi.mock('@/shared/desktop', async () => ({
  ...(await vi.importActual<typeof import('@/shared/desktop')>('@/shared/desktop')),
  isDesktop: true
}));

import { CreateIssueModal } from './CreateIssueModal';

const render = () => renderToStaticMarkup(<CreateIssueModal isOpen onClose={() => undefined} />);

describe('New task dialog', () => {
  it('is one form, with no agent mode and no create-another toggle', () => {
    const html = render();
    for (const shown of ['New task', 'Task title', 'What needs to happen?', 'Description', 'Due date', 'Status', 'Priority', 'Assignee', 'Labels and checklist', 'Suggest steps with Alpha', 'Create task']) {
      expect(html).toContain(shown);
    }
    for (const gone of ['<details', 'Create another', 'Switch to', 'Create with agent', 'Deconstruct user prompt', 'Suggest from description', 'Plan a build when it’s created']) {
      expect(html).not.toContain(gone);
    }
  });

  it('marks both required fields and offers one-click due dates', () => {
    const html = render();
    expect(html.match(/text-status-danger" aria-hidden="true">\*<\/span>/g)).toHaveLength(2);
    for (const shortcut of ['Today', 'Tomorrow', 'Next week', 'Month end']) {
      expect(html).toContain(`>${shortcut}</button>`);
    }
  });

  it('keeps labels and checklist folded away, while saying what is chosen inside', () => {
    const folded = render();
    expect(folded).toContain('aria-expanded="false"');
    expect(folded).not.toContain('Checklist items');
    sessionValues = { 'issueModal.labels': ['launch'], 'issueModal.subtasks': [{ key: 'a', title: 'Draft copy', keep: true }] };
    expect(render()).toContain('1 label · 1 checklist item');
    sessionValues = {};
  });

  it('offers the labels the workspace already uses, before the defaults, and hides system labels', () => {
    issues = [{ labels: ['client-review', 'alpha:epic'] }];
    sessionValues = { 'issueModal.showExtras': true };
    const html = render();
    expect(html).toContain('Checklist items');
    expect(html).toContain('Add your own label');
    expect(html.indexOf('>client-review</button>')).toBeGreaterThan(-1);
    expect(html.indexOf('>client-review</button>')).toBeLessThan(html.indexOf('>frontend</button>'));
    expect(html).not.toContain('alpha:epic');
    issues = [];
    sessionValues = {};
  });

  it('requires a due date before the task can be created', () => {
    sessionValues = { 'issueModal.title': 'Service rates page' };
    const undated = render();
    expect(undated).not.toContain('Optional</span></span>');
    expect(undated).toContain('aria-required="true"');
    expect(undated).toContain('Choose a due date.');
    expect(undated).toMatch(/<button[^>]*disabled=""[^>]*title="Choose a due date\."/);
    sessionValues = { 'issueModal.title': 'Service rates page', 'issueModal.dueDate': '2026-12-15' };
    const dated = render();
    expect(dated).not.toContain('Choose a due date.');
    expect(dated).toContain('title="Create task (Ctrl or Cmd + Enter)"');
    sessionValues = {};
  });

  it('offers Alpha step suggestions only to roles that can run builds', () => {
    canRunBuilds = true;
    expect(render()).toContain('Suggest steps with Alpha');
    canRunBuilds = false;
    expect(render()).not.toContain('Suggest steps with Alpha');
    canRunBuilds = true;
  });

  it('shows the client request a task is for, only to those who see clients', () => {
    sessionValues = { 'issueModal.linkedRequest': { ticketId: 't-1', title: 'Add a contact form', source: 'conversation' } };
    const html = render();
    expect(html).toContain('Client request');
    expect(html).toContain('Add a contact form');
    visibleTabs = [];
    expect(render()).not.toContain('Client request');
    visibleTabs = ['clients'];
    sessionValues = {};
    expect(render()).not.toContain('Client request');
  });

  it('locks the conversation project and makes only the suggested request editable', () => {
    projects = [{ id: 'p1', name: 'Website refresh', key: 'WEB' }, { id: 'p2', name: 'Resort site', key: 'RES' }];
    expect(render()).toContain('Project</span>');
    const request = { ticketId: 't-1', reference: 'TKT-28EC59', title: 'Add a contact form' };
    sessionValues = {
      'issueModal.project': 'p1',
      'issueModal.projectLocked': true,
      'issueModal.linkedRequest': { ...request, source: 'conversation' }
    };
    const html = render();
    expect(html).toContain('In Website refresh');
    expect(html).toContain('TKT-28EC59');
    expect(html).toContain('Add a contact form');
    expect(html).not.toContain('Project</span>');
    expect(html).not.toContain('Not for a client request');
    sessionValues['issueModal.linkedRequest'] = { ...request, source: 'task_dialog' };
    const editable = render();
    expect(editable).toContain('In Website refresh');
    expect(editable).toContain('Not for a client request');
    expect(editable).toContain('<option value="t-1" selected="">Add a contact form</option>');
    sessionValues = {};
    projects = [{ id: 'p1', name: 'Website refresh', key: 'WEB' }];
  });

  it('explains why creation is disabled until the required title is present', () => {
    const html = render();
    expect(html).toContain('Enter a task name first.');
    expect(html).toContain('disabled:cursor-default');
  });

  it('starts a task for a client request blank, with the client’s wording one click away', () => {
    const wording = 'I need a clean, mobile-friendly informational website for my laundry shop.';
    sessionValues = { 'issueModal.linkedRequest': { ticketId: 't-1', title: 'Informational website', description: wording, source: 'conversation' } };
    const html = render();
    expect(html).toContain('One piece of the request');
    expect(html).toContain('Use the client’s wording');
    expect(html).not.toContain(wording);
    sessionValues['issueModal.description'] = wording;
    expect(render()).not.toContain('Use the client’s wording');
    sessionValues = { 'issueModal.linkedRequest': { ticketId: 't-1', title: 'Informational website', source: 'task_dialog' } };
    expect(render()).not.toContain('Use the client’s wording');
    sessionValues = {};
  });
});
