import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatDays, formatMinutes, parseProjectSla, slaProblem, type SlaTerms } from './projectSla';
import { parseStageSummary, stageEventLine } from './projectStages';
import { ClientStagePanel } from './ClientStagePanel';
import { PmStagePanel } from './PmStagePanel';
import type { ClientProject } from './clientApi';

const terms: SlaTerms = {
  availabilityTarget: 99.5,
  supportHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', timezone: 'Asia/Manila' },
  maintenanceWindow: { day: 7, start: '02:00', durationMinutes: 120 },
  ticketTargets: {
    urgent: { responseMinutes: 30, resolutionMinutes: 240 }, high: { responseMinutes: 120, resolutionMinutes: 1440 },
    medium: { responseMinutes: 480, resolutionMinutes: 2880 }, low: { responseMinutes: 1440, resolutionMinutes: 7200 },
  },
  acceptanceWindowDays: 7,
  contractReference: 'DEV-014',
};
const sla = { ...terms, version: 2, effectiveFrom: '2026-11-25T10:00:00Z', recordedAt: '2026-11-25T10:00:00Z' };
const summary = (extra: Record<string, unknown>) => parseStageSummary({
  stage: 'development', stageLabel: 'Development', revisionLimit: 3, revisionsUsed: 0, version: 1, stageChangedAt: '2026-11-21T10:00:00Z',
  nextAction: null, contract: null, rounds: [], requests: [], pocMockups: [], final: null, ...extra,
});
const project: ClientProject = { workspaceId: 'w', projectId: 'p', name: 'Project', updatedAt: '2026-11-20T10:00:00Z', intakeOptionId: 'o', preview: null };

describe('contract service levels', () => {
  it('reads the SLA strictly, and treats an older server without one as none', () => {
    expect(summary({ sla }).sla).toMatchObject({ version: 2, availabilityTarget: 99.5, maintenanceWindow: { day: 7 } });
    expect(summary({}).sla).toBeNull();
    expect(() => parseProjectSla({ ...sla, ticketTargets: { urgent: {} } })).toThrow();
  });

  it('says durations and days the way people agree them', () => {
    expect(formatMinutes(30)).toBe('30 minutes');
    expect(formatMinutes(120)).toBe('2 hours');
    expect(formatMinutes(1500)).toBe('1 day 1 hour');
    expect(formatDays([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(formatDays([1, 3, 5])).toBe('Mon, Wed, Fri');
  });

  it('checks a draft before it is sent', () => {
    expect(slaProblem(terms)).toBeNull();
    expect(slaProblem({ ...terms, availabilityTarget: 80 })).toMatch(/90%/);
    expect(slaProblem({ ...terms, supportHours: { ...terms.supportHours, start: '18:00', end: '09:00' } })).toMatch(/end after/);
    expect(slaProblem({ ...terms, ticketTargets: { ...terms.ticketTargets, high: { responseMinutes: 600, resolutionMinutes: 60 } } })).toMatch(/High resolution/);
  });

  it('shows the client what their contract promises, in plain language', () => {
    const html = renderToStaticMarkup(<ClientStagePanel api={{} as never} project={project} busy={false} actionError="" run={vi.fn()} summary={summary({ sla })} />);
    expect(html).toContain('Your service levels: 99.5% availability, support Mon–Fri, 09:00–18:00 (Asia/Manila).');
    expect(html).toContain('Show your service levels');
    expect(renderToStaticMarkup(<ClientStagePanel api={{} as never} project={project} busy={false} actionError="" run={vi.fn()} summary={summary({})} />))
      .not.toContain('Your service levels');
  });

  it('shows the PM the recorded SLA, or asks them to record one', () => {
    const pm = { api: {} as never, projectId: 'p', clientId: 'c', busy: false, actionError: '', run: vi.fn() };
    const recorded = renderToStaticMarkup(<PmStagePanel {...pm} summary={summary({ sla })} />);
    expect(recorded).toContain('Service levels in the contract');
    expect(recorded).toContain('Reply within 30 minutes, resolve within 4 hours');
    expect(recorded).toContain('Record an amendment');
    expect(renderToStaticMarkup(<PmStagePanel {...pm} summary={summary({})} />)).toContain('Record service levels');
  });

  it('names amendments in the conversation', () => {
    const event = { action: 'sla_amended', refId: null, number: 2, name: null, stage: null };
    expect(stageEventLine(event, 'pm', 'client')).toBe('The project manager updated the project’s service levels (version 2)');
  });

  it('reads the client’s rating on an accepted delivery', () => {
    const accepted = summary({ stage: 'completed', final: { deliveredAt: '2026-11-23T10:00:00Z', note: '', acceptedAt: '2026-11-24T10:00:00Z',
      acceptedName: 'Juan', rating: 4, ratingComment: 'Quick' } });
    expect(accepted.final).toMatchObject({ rating: 4, ratingComment: 'Quick' });
  });
});
