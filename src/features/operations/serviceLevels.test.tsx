import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import { changeTone, formatDifference, formatKpiValue, formatTarget, gapLabel, kpiStatus } from './serviceLevelFormat';
import { ServiceLevelOverview } from './ServiceLevelOverview';
import { ImprovementPanel } from './ImprovementPanel';

const weeks = (values: Array<number | null>) => values.map((value, index) => ({
  from: new Date(Date.UTC(2026, 9, 7 + index * 7)).toISOString(), to: new Date(Date.UTC(2026, 9, 14 + index * 7)).toISOString(), value,
}));
const kpi = (patch: Partial<KpiValue>): KpiValue => ({
  id: 'response_compliance', code: 'M2', label: 'Response SLA compliance', unit: '%', direction: 'higher', group: 'slm',
  practice: 'Service level management', formula: 'Tickets answered within target ÷ tickets answered × 100',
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
  projects: [{ projectId: 'p1', projectName: 'Shop', slaSource: 'contract', slaVersion: 1,
    agreed: { availabilityTarget: 99.5, ticketTargets: null, acceptanceWindowDays: 7 },
    availability: 99.7, responseCompliance: 90, resolutionCompliance: null, breaches: 1, firstResponseMinutes: 75, attained: false }],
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
    expect(formatDifference(2.5, '%')).toBe('+2.5 pts');
    expect(formatDifference(-8, 'minutes')).toBe('−8 min');
    expect(formatTarget({ target: 95, unit: '%', direction: 'higher' })).toBe('≥ 95%');
    expect(formatTarget({ target: 30, unit: 'minutes', direction: 'lower' })).toBe('≤ 30 min');
  });

  it('reads status, gap and change by whether higher is better', () => {
    expect(kpiStatus({ value: 92.5, target: 95, gap: 2.5 })).toBe('missed');
    expect(kpiStatus({ value: 97, target: 95, gap: -2 })).toBe('met');
    expect(kpiStatus({ value: null, target: 95, gap: null })).toBe('unmeasured');
    expect(gapLabel({ gap: 2.5, unit: '%', value: 92.5, target: 95, direction: 'higher' })).toBe('2.5 pts short');
    expect(gapLabel({ gap: 4, unit: 'count', value: 4, target: 0, direction: 'lower' })).toBe('4 over target');
    expect(formatDifference(1, '%')).toBe('+1 pt');
    expect(changeTone(3, 'higher')).toBe('text-status-success');
    expect(changeTone(-8, 'lower')).toBe('text-status-success');
    expect(changeTone(5, 'lower')).toBe('text-status-danger');
  });
});

describe('service level dashboard', () => {
  it('shows every metric with its value, target, gap and status, and says why one is empty', () => {
    const html = renderToStaticMarkup(<ServiceLevelOverview report={report} onDrill={vi.fn()} />);
    expect(html).toContain('Response SLA compliance');
    expect(html).toContain('92.5%');
    expect(html).toContain('≥ 95%');
    expect(html).toContain('2.5 pts short');
    expect(html).toContain('+3 pts vs last week');
    expect(html).toContain('Target missed');
    expect(html).toContain('Not measured yet');
    expect(html).toContain('Starts once a production service is hosted and monitored.');
    expect(html).toContain('Contract v1');
    expect(html).toContain('Incident management');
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
