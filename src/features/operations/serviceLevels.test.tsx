import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import type { OperationsTicket } from '@/shared/types/operations';
import { changeTone, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, targetSourceLabel } from './serviceLevelFormat';
import { ServiceLevelOverview } from './ServiceLevelOverview';
import { KpiDetail } from './ServiceLevelOverview';
import { ProjectLevels } from './ProjectLevels';
import { ImprovementPanel } from './ImprovementPanel';
import { priorityLocked, RequestMonitor } from './RequestMonitor';

const weeks = (values: Array<number | null>) => values.map((value, index) => ({
  from: new Date(Date.UTC(2026, 9, 7 + index * 7)).toISOString(), to: new Date(Date.UTC(2026, 9, 14 + index * 7)).toISOString(), value,
}));
const kpi = (patch: Partial<KpiValue>): KpiValue => ({
  id: 'response_compliance', code: 'M2', label: 'Response SLA compliance', unit: '%', direction: 'higher', group: 'slm',
  practice: 'Service level management', formula: 'Tickets answered within target ÷ tickets answered × 100',
  summary: 'Client requests that got a first reply within their target time.',
  value: 92.5, sampleSize: 40, target: 95, targetSource: 'set', gap: 2.5, change: 3, series: weeks([80, 85, null, 88, 90, 89.5, 89.5, 92.5]),
  ...patch,
});
const report: ServiceLevelReport = {
  generatedAt: '2026-12-02T10:00:00Z', periodDays: 30, weeks: 8,
  kpis: [
    kpi({}),
    kpi({ id: 'availability', code: 'M1', label: 'Availability', value: null, sampleSize: 0, target: 99.9, targetSource: 'agreed', gap: null, change: null, series: weeks(Array(8).fill(null)) }),
    kpi({ id: 'at_risk_tickets', code: 'M5', label: 'At-risk tickets', unit: 'count', direction: 'lower', value: 2, target: 0, targetSource: 'default', gap: 2, change: null, series: null }),
    kpi({ id: 'mtrs_minutes', code: 'S1', label: 'Mean time to restore service', unit: 'minutes', direction: 'lower', group: 'supporting',
      practice: 'Incident management', value: 42, target: null, targetSource: null, gap: null, change: -8, series: weeks([50, null, null, null, null, null, 50, 42]) }),
  ],
  projects: [{ projectId: 'p1', projectName: 'Shop', slaSource: 'contract', slaVersion: 1, workspaceName: 'Northstar', stage: 'development',
    agreed: { availabilityTarget: 99.5, ticketTargets: null, acceptanceWindowDays: 7 },
    availability: 99.7, responseCompliance: 90, resolutionCompliance: null, breaches: 1, firstResponseMinutes: 75, attained: false,
    requests: { open: 3, atRisk: 1 }, tasks: { onTime: 75, completed: 4, overdue: 2 } }],
  breachedTicketIds: [], atRiskTicketIds: [],
  improvements: [{ id: 'i1', title: 'Faster first replies', description: '', kpi: 'response_compliance', owner: 'Ops lead', status: 'in_progress',
    baselineValue: 80, baselineAt: '2026-11-01T00:00:00Z', targetValue: 95, currentValue: 92.5, outcomeValue: null, achieved: false,
    reviewDate: null, completedAt: null, createdBy: 'admin', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' }],
  improvementStats: { byStatus: { proposed: 0, in_progress: 1, completed: 0, abandoned: 0 }, successRate: null, impactByKpi: {} },
};

describe('service level formatting', () => {
  it('formats each unit, differences in points, and targets by direction', () => {
    expect(formatKpiValue(99.954, '%')).toBe('99.95%');
    expect(formatKpiValue(92.5, '%')).toBe('92.5%');
    expect(formatKpiValue(90, 'minutes')).toBe('1.5 h');
    expect(formatKpiValue(4.25, 'score')).toBe('4.25 / 5');
    expect(formatKpiValue(null, '%')).toBe('—');
    expect(formatDifference(2.5, '%')).toBe('+2.5 points');
    expect(formatDifference(-8, 'minutes')).toBe('−8 min');
    expect(formatTarget({ target: 95, unit: '%', direction: 'higher' })).toBe('≥ 95%');
    expect(formatTarget({ target: 30, unit: 'minutes', direction: 'lower' })).toBe('≤ 30 min');
  });

  it('reads status, gap and change by whether higher is better', () => {
    expect(kpiStatus({ value: 92.5, target: 95, gap: 2.5 })).toBe('missed');
    expect(kpiStatus({ value: 97, target: 95, gap: -2 })).toBe('met');
    expect(kpiStatus({ value: null, target: 95, gap: null })).toBe('unmeasured');
    expect(gapLabel({ gap: 2.5, unit: '%', value: 92.5, target: 95, direction: 'higher' })).toBe('2.5 points short');
    expect(gapLabel({ gap: 4, unit: 'count', value: 4, target: 0, direction: 'lower' })).toBe('4 over target');
    expect(formatDifference(1, '%')).toBe('+1 point');
    expect(changeTone(3, 'higher')).toBe('text-status-success');
    expect(changeTone(-8, 'lower')).toBe('text-status-success');
    expect(changeTone(5, 'lower')).toBe('text-status-danger');
  });
});

const clock = (state: OperationsTicket['response']['state'], stoppedAt: string | null = null) => ({ state, elapsedMinutes: 90, targetMinutes: 480, stoppedAt });
const ticket = (patch: Partial<OperationsTicket>): OperationsTicket => ({
  id: 't1', reference: 'TKT-1', title: 'Export to CSV', status: 'under_review', priority: 'medium', projectName: 'Shop', workspaceName: 'Northstar',
  slaSource: 'default', slaVersion: null, startedAt: '2026-12-01T01:00:00Z', firstResponseAt: null, closedAt: null, done: false, waitingOn: 'team',
  response: clock('on_track'), resolution: clock('on_track'), ...patch,
});
const tickets = [
  ticket({}),
  ticket({ id: 't2', reference: 'TKT-2', title: 'Fix login', waitingOn: 'client', startedAt: '2026-12-02T01:00:00Z', response: clock('breached') }),
  ticket({ id: 't3', reference: 'TKT-3', title: 'Old request', closedAt: '2026-12-02T01:00:00Z', done: true, waitingOn: null,
    resolution: clock('breached', '2026-12-02T01:00:00Z') }),
];

describe('service level dashboard', () => {
  const overview = () => renderToStaticMarkup(<ServiceLevelOverview report={report} tickets={tickets} onDrill={vi.fn()} onOpen={vi.fn()} showWorkspace />);

  it('leads with contracts met, and keeps the ITIL codes out of the way until asked for', () => {
    const contracts = { ...report, kpis: [...report.kpis, kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', value: 66.7, sampleSize: 3, target: 100, gap: 33.3, change: null, series: null })] };
    const html = renderToStaticMarkup(<ServiceLevelOverview report={contracts} tickets={tickets} onDrill={vi.fn()} onOpen={vi.fn()} />);
    expect(html).toContain('Contracts met');
    expect(html).toContain('2 of 3');
    // Grouped by subject; the codes and their legend only show once the reader turns them on.
    expect(html).toContain('aria-label="Client requests"');
    expect(html).not.toContain('>M2<');
    expect(html).not.toContain('M1–M9 measure service levels');
  });

  it('shows each service level with its value, target and status in plain words', () => {
    const html = overview();
    for (const shown of ['Response SLA compliance', '92.5%', '≥ 95%', '+3 points', 'Target missed', 'Not measured yet', 'Service levels met', '0 of 2',
      '1 not measured yet', 'Show ITIL codes', 'Supporting indicators']) expect(html).toContain(shown);
    // The plain sentence and the empty hint are on the card for hover, and in full in its detail view.
    expect(html).toContain('title="Client requests that got a first reply within their target time."');
    expect(html).not.toContain('pts');
  });

  it('lists the requests needing attention, late first, and the projects missing targets', () => {
    const html = overview();
    expect(html).toContain('Requests needing attention');
    expect(html.indexOf('Fix login')).toBeLessThan(html.indexOf('Export to CSV'));
    expect(html).not.toContain('Old request');
    for (const shown of ['1 late', '0 due soon', '2 open', 'Overdue', 'waiting on the client (timer paused)', 'View all 3',
      'Northstar · Development', '3 open requests', '1 due soon', '2 tasks overdue', 'Missing targets', 'View all 1']) expect(html).toContain(shown);
    expect(html).not.toMatch(/breach/i);
  });

  it('explains a metric in its detail view: meaning, standing, trend and practice', () => {
    const html = renderToStaticMarkup(<KpiDetail kpi={report.kpis[0]} />);
    for (const shown of ['Client requests that got a first reply within their target time.', '2.5 points short', '+3 points vs last week',
      '40 requests', 'ITIL practice: Service level management']) expect(html).toContain(shown);
    const empty = renderToStaticMarkup(<KpiDetail kpi={report.kpis[1]} />);
    expect(empty).toContain('Starts once a live site is hosted and checked.');
  });

  it('shows every project against its agreement on the Projects view', () => {
    const html = renderToStaticMarkup(<ProjectLevels projects={report.projects} kpis={report.kpis} showWorkspace />);
    for (const shown of ['Projects: promised vs actual', 'Contract', 'Northstar · Development', '75% on time of 4 · 2 overdue', 'first reply avg 1.3 h',
      'Missing targets']) expect(html).toContain(shown);
  });

  it('shows trends with targets, the gap table and the improvement register', () => {
    const html = renderToStaticMarkup(<ImprovementPanel report={report} canManage onSaved={vi.fn()} notify={vi.fn()} />);
    expect(html).toContain('Trends');
    expect(html).toContain('Target ≥ 95%');
    expect(html).toContain('Targets and gaps');
    expect(html).toContain('Faster first replies');
    expect(html).toContain('80% → 92.5%');
    expect(html).toContain('Log an initiative');
  });
});

describe('request monitor', () => {
  it('lists open requests first, with who they wait on, their targets and their timeline', () => {
    const html = renderToStaticMarkup(<RequestMonitor tickets={tickets} showWorkspace canManage={false} onPriorityChange={vi.fn()} />);
    for (const shown of ['Export to CSV', 'Fix login', 'Client (timer paused)', 'Your team', 'Targets: Built-in default', 'Northstar', '1h 30m / 8h',
      'Overdue', 'Medium']) expect(html).toContain(shown);
    // The Open filter hides the finished request; the counts show every filter. Late counts the open overdue and the finished late request.
    expect(html).not.toContain('Old request');
    expect(html).toMatch(/Open <span[^>]*>2<\/span>/);
    expect(html).toMatch(/Late <span[^>]*>2<\/span>/);
    expect(html).toMatch(/Finished <span[^>]*>1<\/span>/);
    expect(html).toMatch(/Waiting on client <span[^>]*>1<\/span>/);
  });
});

describe('recorded results stay as they were', () => {
  it('offers a priority change only on an open request that has not missed a target', () => {
    expect(priorityLocked(tickets[0])).toBeNull();
    expect(priorityLocked(tickets[1])).toMatch(/missed a target/);
    expect(priorityLocked(tickets[2])).toMatch(/Finished/);
    const html = renderToStaticMarkup(<RequestMonitor tickets={tickets} showWorkspace canManage onPriorityChange={vi.fn()} />);
    expect(html).toContain('aria-label="Priority for TKT-1"');
    expect(html).not.toContain('aria-label="Priority for TKT-2"');
  });

  it('does not count Contracts met again inside Service levels met', () => {
    const met = kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', value: 100, sampleSize: 2, target: 100, gap: 0, change: null, series: null });
    const html = renderToStaticMarkup(<ServiceLevelOverview report={{ ...report, kpis: [...report.kpis, met] }} tickets={tickets} onDrill={vi.fn()} onOpen={vi.fn()} />);
    // Response compliance (missed) and at-risk (missed) are measured; Contracts met is its own headline.
    expect(html).toContain('0 of 2');
    expect(html).toContain('2 of 2');
  });

  it('names where a target comes from in the same words everywhere', () => {
    expect(targetSourceLabel('agreed')).toBe('Contract');
    expect(targetSourceLabel('standard')).toBe('Company standard');
    expect(targetSourceLabel('set')).toBe('Company standard');
    expect(targetSourceLabel('default')).toBe('Built-in default');
    expect(targetSourceLabel(null)).toBeNull();
  });
});
