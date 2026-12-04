import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { OperationsIncident, OperationsTarget, OperationsTicket } from '@/shared/types/operations';
import { DailyUptimeStrip, downtimeUse, ownerLoad, sumDays } from './SlaCharts';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const site = (patch: Partial<OperationsTarget>) => ({ id: 's1', url: 'https://a.example', environment: 'production', targetPercent: null, projectName: 'Shop', ...patch }) as OperationsTarget;
const outage = (patch: Partial<OperationsIncident>) => ({ id: 'i1', url: 'https://a.example', environment: 'production', startedAt: '2026-12-04T10:00:00Z', resolvedAt: '2026-12-04T10:30:00Z', ...patch }) as OperationsIncident;
const clock = (state: OperationsTicket['response']['state']) => ({ state, elapsedMinutes: 10, targetMinutes: 480, stoppedAt: null });
const request = (patch: Partial<OperationsTicket>) => ({ closedAt: null, waitingOn: 'team', ownerLogin: 'ana', response: clock('on_track'), resolution: clock('on_track'), ...patch }) as OperationsTicket;

describe('SLA charts', () => {
  it('adds a project\'s sites together day by day', () => {
    expect(sumDays([{ dailyChecks: [{ day: '2026-12-03', checks: 10, passed: 9 }] }, { dailyChecks: [{ day: '2026-12-03', checks: 10, passed: 10 }] }, { dailyChecks: null }]))
      .toEqual([{ day: '2026-12-03', checks: 20, passed: 19 }]);
  });

  it('draws 30 days, marking a day below the target as down and one with a few failures as a dip', () => {
    const html = renderToStaticMarkup(<DailyUptimeStrip now={NOW} targetPercent={99.9} label="Shop"
      days={[{ day: '2026-12-04', checks: 100, passed: 90 }, { day: '2026-12-03', checks: 2000, passed: 1999 }, { day: '2026-12-02', checks: 10, passed: 10 }]} />);
    expect(html.match(/<span /g)).toHaveLength(30);
    expect(html).toContain('3 days checked, 2 with failed checks');
    expect(html).toContain('bg-status-danger');
    expect(html).toContain('bg-status-warning');
  });

  it('measures each live site\'s downtime against what its target allows in 30 days', () => {
    const used = downtimeUse([site({}), site({ id: 's2', url: 'https://b.example', targetPercent: 99 })],
      [outage({}), outage({ id: 'i2', url: 'https://b.example', startedAt: '2026-10-01T00:00:00Z', resolvedAt: '2026-10-02T00:00:00Z' })], 99.9, NOW);
    // Only site a was down in the window: 30 of the 43.2 minutes 99.9% allows.
    expect(used).toHaveLength(1);
    expect(used[0].used).toBe(30);
    expect(used[0].allowed).toBeCloseTo(43.2);
  });

  it('splits each project manager\'s open requests by where they stand, most late first', () => {
    const rows = ownerLoad([
      request({}), request({ ownerLogin: 'ben', response: clock('breached') }), request({ ownerLogin: 'ben', waitingOn: 'client' }),
      request({ ownerLogin: null, resolution: clock('at_risk') }), request({ closedAt: '2026-12-01T00:00:00Z' }),
    ]);
    expect(rows.map(row => [row.owner, row.late, row.soon, row.waiting, row.onTrack])).toEqual([['ben', 1, 0, 1, 0], ['ana', 0, 0, 0, 1], [null, 0, 1, 0, 0]]);
  });
});
