import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { KpiValue, OperationsSnapshot, ServiceLevelReport } from '@/shared/types/operations';
import type { OperationsTicket } from '@/shared/types/operations';
import { changeTone, formatChange, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus, targetSourceLabel } from './serviceLevelFormat';
import { ServiceLevelSummary } from './ServiceLevelOverview';
import { KpiDetail } from './ServiceLevelOverview';
import { todayItems, TodayView } from './TodayView';
import { ProjectLevels } from './ProjectLevels';
import { ImprovementPanel } from './ImprovementPanel';
import { byOwner, priorityLocked, RequestMonitor } from './RequestMonitor';
import { clockStatus, compactDuration, shortReference } from './slaCells';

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
    expect(formatChange(50, '%')).toBe('▲ 50 pts');
    expect(formatChange(-1032, 'minutes')).toBe('▼ 17.2 h');
    expect(formatChange(8, 'count')).toBe('▲ 8');
    expect(formatChange(0, '%')).toBe('No change');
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

const snapshot = {
  generatedAt: '2026-12-02T10:00:00Z', tickets, milestones: [], deployments: [], targets: [], incidents: [], notifications: [], ticketPolicies: [],
  ticketSlaConfigured: true, lastDeploymentImportAt: null,
  summary: { activeProjects: 1, deployments24h: 0, openIncidents: 0, monitoredTargets: 0, productionUptimePercent30d: null, productionTargetPercent: 99.9 },
  projects: [{ projectId: 'p1', projectName: 'Shop', status: 'active', workspaceName: 'Northstar', ownerLogin: 'mara', targetDate: null, completedAt: null, targetPerformance: 'unconfigured' }],
} as unknown as OperationsSnapshot;

describe('service level dashboard', () => {
  const overview = () => renderToStaticMarkup(<ServiceLevelSummary report={report} onDrill={vi.fn()} onToggleCodes={vi.fn()} />);

  it('leads with how many targets are missed, and keeps the ITIL codes out of the way until asked for', () => {
    const contracts = { ...report, kpis: [...report.kpis, kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', value: 66.7, sampleSize: 3, target: 100, gap: 33.3, change: null, series: null })] };
    const html = renderToStaticMarkup(<ServiceLevelSummary report={contracts} onDrill={vi.fn()} />);
    expect(html).toContain('Missing 3 of 3 targets');
    expect(html).toContain('Contracts met');
    expect(html).toContain('aria-label="Service levels"');
    expect(html).not.toContain('>M2<');
  });

  it('names the measures with no data yet on one line, each saying what starts it on hover', () => {
    const unmeasured = { ...report, kpis: [...report.kpis, kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', value: null, sampleSize: 0, target: 100, gap: null, change: null, series: null })] };
    const html = renderToStaticMarkup(<ServiceLevelSummary report={unmeasured} onDrill={vi.fn()} />);
    expect(html).toContain('Not measured yet:');
    expect(html).toMatch(/title="Starts once a live site is hosted and checked\."[^>]*>Availability</);
    expect(html).toMatch(/title="Needs projects with service levels recorded in their contract\."[^>]*>Contracts met</);
  });

  it('shows each measured service level as a row with its value, target and change from last week', () => {
    const html = overview();
    for (const shown of ['Response SLA compliance', '92.5%', '≥ 95%', '▲ 3 pts', 'Missing 2 of 2 targets', 'Show ITIL codes', 'More indicators']) expect(html).toContain(shown);
    // What a measure means is on hover, and in full in its detail view.
    expect(html).toContain('title="Client requests that got a first reply within their target time."');
    expect(html).not.toContain('this week');
  });

  it('draws a trend only for measures with four or more weeks of data', () => {
    const short = { ...report, kpis: report.kpis.map(item => ({ ...item, series: item.series ? weeks([null, null, null, null, null, null, 80, 92.5]) : null })) };
    expect(renderToStaticMarkup(<ServiceLevelSummary report={short} onDrill={vi.fn()} />)).not.toContain('8 weeks');
    expect(overview()).toContain('8 weeks');
  });

  it('puts late requests on Today by project manager, most first, each with the action that deals with it', () => {
    const late = (id: string, ownerLogin: string | null, startedAt: string) => ticket({ id, reference: id, title: `Request ${id}`, ownerLogin, startedAt, response: clock('breached') });
    const owned = { ...snapshot, tickets: [ticket({}), late('a2', 'mara', '2026-12-01T05:00:00Z'), late('b1', null, '2026-12-01T03:00:00Z'), late('a1', 'mara', '2026-12-01T00:00:00Z')] } as OperationsSnapshot;
    const items = todayItems(owned, report, Date.parse('2026-12-02T10:00:00Z'));
    expect(items.map(item => item.title)).toEqual(['@mara has 2 late requests', '1 late request has no project manager', '2 tasks are overdue']);
    expect(items[0].detail).toBe('Oldest waiting 1d 10h');
    expect(items[0].actions.map(item => item.action)).toEqual([{ kind: 'ticket', ticketId: 'a1' }, { kind: 'requests', filter: 'late', owner: 'mara' }]);
    // One request needs no "See them": opening it is the action.
    expect(items[1].actions.map(item => item.label)).toEqual(['Open oldest']);
    expect(items[2].actions[0].action).toEqual({ kind: 'reports', tab: 'projects' });
    const html = renderToStaticMarkup(<TodayView snapshot={owned} report={report} onAction={vi.fn()} />);
    for (const shown of ['3 things need your attention', '@mara has 2 late requests', 'Open oldest', 'See them', 'See projects']) expect(html).toContain(shown);
  });

  it('says all clear on Today when nothing needs doing', () => {
    const quiet = { ...snapshot, tickets: [] } as OperationsSnapshot;
    expect(todayItems(quiet, null)).toEqual([]);
    expect(renderToStaticMarkup(<TodayView snapshot={quiet} report={null} onAction={vi.fn()} />)).toContain('All clear');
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
    for (const shown of ['Contract', 'Northstar · Development', 'Tasks 75% on time of 4 · 2 overdue', 'Missing 2 targets', ' of 99.5%',
      'title="Replies 90% on time · 1 late request"']) expect(html).toContain(shown);
  });

  it('shows the improvement register, each initiative with its metric before and after', () => {
    const html = renderToStaticMarkup(<ImprovementPanel report={report} canManage onSaved={vi.fn()} notify={vi.fn()} />);
    expect(html).toContain('Faster first replies');
    expect(html).toContain('80% → 92.5%');
    expect(html).toContain('Log an initiative');
  });
});

describe('request monitor', () => {
  it('lists open requests, with their project, who they wait on, their clocks in words and their timeline', () => {
    const html = renderToStaticMarkup(<RequestMonitor tickets={tickets} showWorkspace canManage={false} onPriorityChange={vi.fn()} onOpen={vi.fn()} filter="open" onFilter={vi.fn()} onOwner={vi.fn()} onClearOwner={vi.fn()} />);
    // A late request makes the list start grouped by project manager.
    expect(html).toContain('No project manager');
    for (const shown of ['Export to CSV', 'Fix login', 'Waiting on client', 'Shop · Northstar', 'Target 8h',
      'Overdue by 6h 30m', 'Due in 6h 30m', 'Medium']) expect(html).toContain(shown);
    // The built-in targets are the usual case, so only a contract's targets are named.
    expect(html).not.toContain('Built-in default');
    // The Open filter hides the finished request; the counts show every filter. Late counts open requests only.
    expect(html).not.toContain('Old request');
    expect(html).toMatch(/Open <span[^>]*>2<\/span>/);
    expect(html).toMatch(/Late <span[^>]*>1<\/span>/);
    expect(html).toMatch(/Finished <span[^>]*>1<\/span>/);
    expect(html).toMatch(/Waiting on client <span[^>]*>1<\/span>/);
  });

  it('groups requests by project manager, most late first, with no project manager last', () => {
    const late = clock('breached');
    const groups = byOwner([
      ticket({ id: 'x', ownerLogin: null, response: late }), ticket({ id: 'a', ownerLogin: 'ana' }),
      ticket({ id: 'b1', ownerLogin: 'ben', response: late }), ticket({ id: 'b2', ownerLogin: 'ben' }),
    ]);
    expect(groups.map(group => [group.owner, group.tickets.length, group.late])).toEqual([['ben', 2, 1], ['ana', 1, 0], [null, 1, 1]]);
  });

  it('shortens the stored request codes and says each clock in words', () => {
    expect(shortReference('TKT-1D5533CEFB1F450E855CBD375678AF6A')).toBe('TKT-1D5533CE');
    expect(shortReference('TKT-1')).toBe('TKT-1');
    expect(compactDuration(480)).toBe('8h');
    expect(compactDuration(2880)).toBe('2d');
    expect(compactDuration(1500)).toBe('1d 1h');
    expect(clockStatus({ state: 'breached', elapsedMinutes: 1440, targetMinutes: 480, stoppedAt: null }).text).toBe('Overdue by 16h');
    expect(clockStatus({ state: 'breached', elapsedMinutes: 600, targetMinutes: 480, stoppedAt: '2026-12-02T01:00:00Z' }).text).toBe('Late by 2h');
    expect(clockStatus({ state: 'met', elapsedMinutes: 85, targetMinutes: 480, stoppedAt: '2026-12-02T01:00:00Z' }).detail).toBe('Took 1h 25m of 8h');
  });
});

describe('recorded results stay as they were', () => {
  it('offers a priority change only on an open request that has not missed a target', () => {
    expect(priorityLocked(tickets[0])).toBeNull();
    expect(priorityLocked(tickets[1])).toMatch(/missed a target/);
    expect(priorityLocked(tickets[2])).toMatch(/Finished/);
    const html = renderToStaticMarkup(<RequestMonitor tickets={tickets} showWorkspace canManage onPriorityChange={vi.fn()} onOpen={vi.fn()} filter="open" onFilter={vi.fn()} onOwner={vi.fn()} onClearOwner={vi.fn()} />);
    expect(html).toContain('aria-label="Priority for Export to CSV"');
    expect(html).not.toContain('aria-label="Priority for Fix login"');
  });

  it('counts Contracts met as one service level and lists missed ones before met ones', () => {
    const met = kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', value: 100, sampleSize: 2, target: 100, gap: 0, change: null, series: null });
    const html = renderToStaticMarkup(<ServiceLevelSummary report={{ ...report, kpis: [...report.kpis, met] }} onDrill={vi.fn()} />);
    // Response compliance and at-risk are missed; Contracts met is met.
    expect(html).toContain('Missing 2 of 3 targets');
    expect(html.indexOf('At-risk tickets')).toBeLessThan(html.indexOf('Contracts met'));
  });

  it('names where a target comes from in the same words everywhere', () => {
    expect(targetSourceLabel('agreed')).toBe('Contract');
    expect(targetSourceLabel('standard')).toBe('Company standard');
    expect(targetSourceLabel('set')).toBe('Company standard');
    expect(targetSourceLabel('default')).toBe('Built-in default');
    expect(targetSourceLabel(null)).toBeNull();
  });
});
