import type {
  KpiId, KpiPoint, KpiValue, OperationsDailyChecks, OperationsIncident, OperationsProbeSample, OperationsSnapshot, OperationsTicket,
  OperationsTicketSlaMetric, ServiceLevelReport, TicketSlaState,
} from '@/shared/types/operations';

/**
 * Sample data for the Operations Center's development preview
 * (`?operations-preview`): two workspaces, five projects, a dozen client
 * requests and an outage in progress. Dates are relative to now so the view
 * always reads as current. Never imported by the app itself.
 */

const NOW = Date.now();
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(NOW - minutes * MINUTE).toISOString();
const day = (days: number) => new Date(NOW + days * 86_400_000).toISOString().slice(0, 10);

function weeks(values: Array<number | null>): KpiPoint[] {
  return values.map((value, index) => ({
    from: new Date(NOW - (values.length - index) * 7 * 86_400_000).toISOString(),
    to: new Date(NOW - (values.length - index - 1) * 7 * 86_400_000).toISOString(), value,
  }));
}

/** A site's checks per day for its last `days` days (UTC), all passed except the failed checks given per days-ago. */
function daily(days: number, failed: Record<number, number> = {}): OperationsDailyChecks[] {
  return Array.from({ length: Math.min(days, 30) }, (_, index) => {
    const daysAgo = Math.min(days, 30) - 1 - index;
    return { day: new Date(NOW - daysAgo * 86_400_000).toISOString().slice(0, 10), checks: 1440, passed: 1440 - (failed[daysAgo] ?? 0) };
  });
}

type Kpi = Omit<KpiValue, 'gap'> & { gap?: number | null };
function kpi(value: Kpi): KpiValue {
  const gap = value.gap !== undefined ? value.gap : value.value === null || value.target === null ? null
    : value.direction === 'higher' ? Math.round((value.target - value.value) * 100) / 100 : Math.round((value.value - value.target) * 100) / 100;
  return { ...value, gap };
}

const SLM = 'Service level management';
const kpis: KpiValue[] = [
  kpi({ id: 'availability', code: 'M1', label: 'Live sites up', unit: '%', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'Availability: passed health checks ÷ all health checks × 100 (live sites)', summary: 'How much of the time the live sites answered their health checks.',
    value: 99.86, sampleSize: 172_800, target: 99.9, targetSource: 'standard', change: -0.06, series: weeks([99.97, 99.95, 99.99, 99.93, 99.96, 99.98, 99.92, 99.86]) }),
  kpi({ id: 'response_compliance', code: 'M2', label: 'Replied on time', unit: '%', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'Response SLA compliance: requests answered within target ÷ requests answered × 100', summary: 'Client requests that got a first reply within their target time.',
    value: 92.3, sampleSize: 26, target: 95, targetSource: 'set', change: 3.1, series: weeks([84, 86, null, 88, 90, 87, 89.2, 92.3]) }),
  kpi({ id: 'resolution_compliance', code: 'M3', label: 'Finished on time', unit: '%', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'Resolution SLA compliance: requests finished within target ÷ requests finished × 100', summary: 'Client requests finished within their target time.',
    value: 90.5, sampleSize: 21, target: 90, targetSource: 'default', change: -1.2, series: weeks([88, 91, 93, 90, 89, 92, 91.7, 90.5]) }),
  kpi({ id: 'sla_breaches', code: 'M4', label: 'Late in the last 30 days', unit: 'count', direction: 'lower', group: 'slm', practice: SLM,
    formula: 'SLA breaches: requests whose reply or finish time went past its target', summary: 'Requests that missed a reply or finish target in the last 30 days.',
    value: 3, sampleSize: 26, target: 0, targetSource: 'default', change: 1, series: weeks([4, 3, 2, 3, 1, 2, 2, 3]) }),
  kpi({ id: 'at_risk_tickets', code: 'M5', label: 'Requests due soon', unit: 'count', direction: 'lower', group: 'slm', practice: SLM,
    formula: 'At-risk requests: open requests that have used ≥ 80% of a target (now)', summary: 'Open requests that have used most of their time.',
    value: 2, sampleSize: 8, target: 0, targetSource: 'default', change: null, series: null }),
  kpi({ id: 'first_response_minutes', code: 'M6', label: 'Average first reply', unit: 'minutes', direction: 'lower', group: 'slm', practice: SLM,
    formula: 'Mean first-response time: Σ reply minutes (not counting time waiting on the client) ÷ requests answered', summary: 'How long a client waits, on average, for the first reply.',
    value: 38, sampleSize: 26, target: null, targetSource: null, change: -6, series: weeks([55, 51, 48, 46, 44, 47, 44, 38]) }),
  kpi({ id: 'milestone_on_time', code: 'M7', label: 'Milestones on time', unit: '%', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'On-time milestone delivery: milestones completed by their target date ÷ milestones completed × 100', summary: 'Milestones finished by the date promised.',
    value: 85.7, sampleSize: 7, target: 90, targetSource: 'default', change: null, series: weeks([100, null, 100, 80, null, 85.7, null, 85.7]) }),
  kpi({ id: 'sla_attainment', code: 'M8', label: 'Contracts met', unit: '%', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'SLA attainment: projects meeting all agreed targets ÷ projects with a contract SLA × 100', summary: 'Projects with a contract SLA that met every agreed target.',
    value: 66.7, sampleSize: 3, target: 100, targetSource: 'default', change: null, series: weeks([100, 100, 100, 66.7, 66.7, 100, 66.7, 66.7]) }),
  kpi({ id: 'csat', code: 'M9', label: 'Client rating', unit: 'score', direction: 'higher', group: 'slm', practice: SLM,
    formula: 'Customer satisfaction (CSAT): Σ final ratings ÷ number of ratings (1–5)', summary: 'The average rating clients gave a final delivery.',
    value: 4.5, sampleSize: 2, target: 4, targetSource: 'default', change: null, series: weeks([null, null, 4, null, null, null, 5, null]) }),
  kpi({ id: 'mtrs_minutes', code: 'S1', label: 'Average outage length', unit: 'minutes', direction: 'lower', group: 'supporting', practice: 'Incident management',
    formula: 'Mean time to restore service (MTRS): Σ (restored − started) ÷ restored outages', summary: 'How long a live site was down, on average, before it came back.',
    value: 42, sampleSize: 3, target: 60, targetSource: 'set', change: -8, series: weeks([null, 70, null, null, 50, null, null, 42]) }),
  kpi({ id: 'change_success', code: 'S2', label: 'Successful releases', unit: '%', direction: 'higher', group: 'supporting', practice: 'Change enablement',
    formula: 'Change success rate: successful releases ÷ finished releases × 100 (live sites)', summary: 'Releases to a live site that finished without failing.',
    value: 94.1, sampleSize: 17, target: 90, targetSource: 'default', change: -5.9, series: weeks([100, 100, 90, 100, 100, 100, 100, 94.1]) }),
  kpi({ id: 'uat_first_pass', code: 'S3', label: 'Passed first client test', unit: '%', direction: 'higher', group: 'supporting', practice: 'Service validation and testing',
    formula: 'UAT first-pass rate: first UAT rounds that passed ÷ first UAT rounds reviewed × 100', summary: 'Projects whose first client test round passed.',
    value: 66.7, sampleSize: 3, target: null, targetSource: null, change: null, series: weeks([null, null, 100, null, 50, null, null, 66.7]) }),
  kpi({ id: 'revision_rounds', code: 'S4', label: 'Revision rounds', unit: 'rounds', direction: 'lower', group: 'supporting', practice: 'Release management',
    formula: 'Revision rounds per project: Σ counted revision rounds ÷ projects in development or completed', summary: 'Revision rounds used per project; 3 are included.',
    value: 2.3, sampleSize: 4, target: 3, targetSource: 'default', change: null, series: null }),
  kpi({ id: 'backlog_age_days', code: 'S5', label: 'Open request wait', unit: 'days', direction: 'lower', group: 'supporting', practice: 'Service desk',
    formula: 'Ticket backlog age: median days open, across open requests (now)', summary: 'How long open requests have been waiting, middle value.',
    value: 2.5, sampleSize: 8, target: null, targetSource: null, change: null, series: null }),
  kpi({ id: 'task_on_time', code: 'S6', label: 'Tasks on time', unit: '%', direction: 'higher', group: 'supporting', practice: 'Project management',
    formula: 'On-time task delivery: tasks completed by their due date ÷ tasks completed with a due date × 100', summary: 'Tasks finished by their due date.',
    value: 81.8, sampleSize: 22, target: 90, targetSource: 'default', change: 4.5, series: weeks([70, 72, 75, 78, 74, 80, 77.3, 81.8]) }),
];

const clock = (state: TicketSlaState, elapsed: number, target: number | null, stoppedMinutesAgo: number | null = null): OperationsTicketSlaMetric =>
  ({ state, elapsedMinutes: elapsed, targetMinutes: target, stoppedAt: stoppedMinutesAgo === null ? null : ago(stoppedMinutesAgo) });

let ticketNumber = 140;
/** The project manager who owns each sample project. */
const OWNERS: Record<string, string> = { 'p-shop': 'mara-santos', 'p-booking': 'jun-reyes', 'p-portal': 'mara-santos', 'p-inventory': 'paolo-cruz' };
/** A code in the production format: "TKT-" and 32 hexadecimal characters. */
const referenceFor = (number: number) => `TKT-${(Math.imul(number, 0x9e3779b1) >>> 0).toString(16).toUpperCase().padStart(8, '0')}4E1B8C2D7A90F3156B2C8D4E`;
function ticket(patch: Partial<OperationsTicket> & Pick<OperationsTicket, 'title' | 'priority' | 'response' | 'resolution'>, project: [string, string, string]): OperationsTicket {
  ticketNumber += 1;
  return {
    id: `preview-ticket-${ticketNumber}`, reference: referenceFor(ticketNumber), status: 'under_review', slaSource: 'contract', slaVersion: 1,
    projectId: project[0], projectName: project[1], workspaceId: project[2] === 'Northstar' ? 'ws-northstar' : 'ws-harbor', workspaceName: project[2],
    ownerLogin: OWNERS[project[0]],
    startedAt: ago(600), firstResponseAt: null, closedAt: null, done: false, waitingOn: 'team', ...patch,
  };
}
const SHOP: [string, string, string] = ['p-shop', 'Northstar shop', 'Northstar'];
const BOOKING: [string, string, string] = ['p-booking', 'Clinic booking', 'Harbor Labs'];
const PORTAL: [string, string, string] = ['p-portal', 'Member portal', 'Northstar'];
const INVENTORY: [string, string, string] = ['p-inventory', 'Inventory sync', 'Harbor Labs'];

const tickets: OperationsTicket[] = [
  ticket({ title: 'Checkout fails for saved cards', priority: 'urgent', startedAt: ago(320), firstResponseAt: ago(300),
    response: clock('met', 20, 30, 300), resolution: clock('breached', 310, 240) }, SHOP),
  ticket({ title: 'Stock counts do not save after sync', priority: 'high', startedAt: ago(400),
    response: clock('breached', 95, 60), resolution: clock('at_risk', 400, 480) }, INVENTORY),
  ticket({ title: 'Booking reminder sent twice', priority: 'high', startedAt: ago(390), firstResponseAt: ago(370),
    response: clock('met', 20, 60, 370), resolution: clock('at_risk', 390, 480) }, BOOKING),
  ticket({ title: 'Add a second clinic location', priority: 'medium', startedAt: ago(1500), firstResponseAt: ago(1420), waitingOn: 'client',
    response: clock('met', 80, 240, 1420), resolution: clock('on_track', 600, 1440) }, BOOKING),
  ticket({ title: 'Export members to CSV', priority: 'medium', startedAt: ago(900), firstResponseAt: ago(820),
    response: clock('met', 80, 240, 820), resolution: clock('on_track', 900, 1440) }, PORTAL),
  ticket({ title: 'Change the wording on the receipt email', priority: 'low', startedAt: ago(2600), firstResponseAt: ago(2400), waitingOn: 'client',
    response: clock('met', 200, 480, 2400), resolution: clock('on_track', 900, 2880) }, SHOP),
  ticket({ title: 'Member photo upload is slow', priority: 'medium', startedAt: ago(200),
    response: clock('on_track', 200, 240), resolution: clock('on_track', 200, 1440) }, PORTAL),
  ticket({ title: 'Supplier list is missing two columns', priority: 'none', startedAt: ago(3000), slaSource: 'none', slaVersion: null,
    response: clock('unconfigured', 3000, null), resolution: clock('unconfigured', 3000, null) }, INVENTORY),
  ticket({ title: 'Password reset link expired too soon', priority: 'high', startedAt: ago(4000), firstResponseAt: ago(3950), closedAt: ago(3700), done: true, waitingOn: null,
    response: clock('met', 50, 60, 3950), resolution: clock('met', 300, 480, 3700) }, PORTAL),
  ticket({ title: 'Wrong tax on orders to the islands', priority: 'urgent', startedAt: ago(9000), firstResponseAt: ago(8960), closedAt: ago(8600), waitingOn: null,
    response: clock('breached', 40, 30, 8960), resolution: clock('breached', 400, 240, 8600) }, SHOP),
  ticket({ title: 'Calendar shows the wrong time zone', priority: 'medium', startedAt: ago(12000), firstResponseAt: ago(11900), closedAt: ago(11000), done: true, waitingOn: null,
    response: clock('met', 100, 240, 11900), resolution: clock('met', 1000, 1440, 11000) }, BOOKING),
  ticket({ title: 'Logo is blurry on phones', priority: 'low', startedAt: ago(15000), firstResponseAt: ago(14600), closedAt: ago(13000), done: true, waitingOn: null, slaSource: 'standard', slaVersion: null,
    response: clock('met', 400, 480, 14600), resolution: clock('met', 2000, 2880, 13000) }, PORTAL),
];

function samples(failAt: number[] = [], slow = 1): OperationsProbeSample[] {
  return Array.from({ length: 36 }, (_, index) => ({
    checkedAt: ago(36 - index), ok: !failAt.includes(index), latencyMs: Math.round((140 + ((index * 37) % 90)) * slow),
  }));
}

const incidents: OperationsIncident[] = [
  { id: 'inc-1', projectId: 'p-inventory', projectName: 'Inventory sync', workspaceName: 'Harbor Labs', repository: 'harbor/inventory-api', environment: 'production', kind: 'service',
    url: 'https://inventory-api.onrender.com', startedAt: ago(34), resolvedAt: null, lastError: 'Timed out after 10 s' },
  { id: 'inc-2', projectId: 'p-shop', projectName: 'Northstar shop', workspaceName: 'Northstar', repository: 'northstar/shop', environment: 'production', kind: 'domain',
    url: 'https://shop.northstar.example', startedAt: ago(2900), resolvedAt: ago(2894), lastError: null },
  { id: 'inc-3', projectId: 'p-inventory', projectName: 'Inventory sync', workspaceName: 'Harbor Labs', repository: 'harbor/inventory-api', environment: 'production', kind: 'service',
    url: 'https://inventory-api.onrender.com', startedAt: ago(9000), resolvedAt: ago(8892), lastError: null },
  { id: 'inc-4', projectId: 'p-portal', projectName: 'Member portal', workspaceName: 'Northstar', repository: 'northstar/portal', environment: 'staging', kind: 'service',
    url: 'https://portal-uat.vercel.app', startedAt: ago(15), resolvedAt: null, lastError: 'HTTP 502' },
];

export function previewSnapshot(): OperationsSnapshot {
  return {
    generatedAt: ago(1), lastDeploymentImportAt: ago(4), ticketSlaConfigured: true, notifications: [], scope: 'all',
    workspaces: [{ id: 'ws-northstar', name: 'Northstar' }, { id: 'ws-harbor', name: 'Harbor Labs' }],
    summary: { activeProjects: 5, deployments24h: 4, openIncidents: 1, monitoredTargets: 6, productionUptimePercent30d: 99.86, productionTargetPercent: 99.9 },
    projects: [
      { projectId: 'p-shop', projectName: 'Northstar shop', status: 'active', workspaceId: 'ws-northstar', workspaceName: 'Northstar', ownerLogin: OWNERS['p-shop'], targetDate: day(20), completedAt: null, targetPerformance: 'upcoming' },
      { projectId: 'p-booking', projectName: 'Clinic booking', status: 'active', workspaceId: 'ws-harbor', workspaceName: 'Harbor Labs', ownerLogin: OWNERS['p-booking'], targetDate: day(-3), completedAt: ago(2 * 1440), targetPerformance: 'late' },
      { projectId: 'p-portal', projectName: 'Member portal', status: 'active', workspaceId: 'ws-northstar', workspaceName: 'Northstar', ownerLogin: OWNERS['p-portal'], targetDate: day(45), completedAt: null, targetPerformance: 'upcoming' },
      { projectId: 'p-inventory', projectName: 'Inventory sync', status: 'active', workspaceId: 'ws-harbor', workspaceName: 'Harbor Labs', ownerLogin: OWNERS['p-inventory'], targetDate: null, completedAt: null, targetPerformance: 'unconfigured' },
    ],
    milestones: [
      { projectId: 'p-shop', projectName: 'Northstar shop', id: 'm1', title: 'Checkout and payments', targetDate: day(-12), completed: true, completedAt: ago(13 * 1440), targetPerformance: 'on_track' },
      { projectId: 'p-shop', projectName: 'Northstar shop', id: 'm2', title: 'Order history', targetDate: day(6), completed: false, targetPerformance: 'upcoming' },
      { projectId: 'p-booking', projectName: 'Clinic booking', id: 'm3', title: 'Reminders by text', targetDate: day(-9), completed: true, completedAt: ago(5 * 1440), targetPerformance: 'late' },
      { projectId: 'p-portal', projectName: 'Member portal', id: 'm4', title: 'Member directory', targetDate: day(-2), completed: true, completedAt: ago(3 * 1440), targetPerformance: 'on_track' },
      { projectId: 'p-portal', projectName: 'Member portal', id: 'm5', title: 'Photo uploads', targetDate: day(14), completed: false, targetPerformance: 'upcoming' },
    ],
    deployments: [
      { id: 'd1', projectId: 'p-inventory', projectName: 'Inventory sync', workspaceName: 'Harbor Labs', repository: 'harbor/inventory-api', provider: 'render', providerDeploymentId: 'dep-1',
        environment: 'production', status: 'build_failed', branch: 'main', commitSha: 'a91c4e2f0', commitMessage: 'Batch stock writes', url: null, createdBy: null, startedAt: ago(40), finishedAt: ago(36) },
      { id: 'd2', projectId: 'p-portal', projectName: 'Member portal', workspaceName: 'Northstar', repository: 'northstar/portal', provider: 'vercel', providerDeploymentId: 'dep-2',
        environment: 'staging', status: 'ready', branch: 'uat', commitSha: '3f0b7d1aa', commitMessage: 'Photo upload progress bar', url: null, createdBy: null, startedAt: ago(130), finishedAt: ago(128) },
      { id: 'd3', projectId: 'p-shop', projectName: 'Northstar shop', workspaceName: 'Northstar', repository: 'northstar/shop', provider: 'vercel', providerDeploymentId: 'dep-3',
        environment: 'production', status: 'ready', branch: 'main', commitSha: 'c27e9a04b', commitMessage: 'Fix saved card checkout', url: null, createdBy: null, startedAt: ago(290), finishedAt: ago(287) },
      { id: 'd4', projectId: 'p-shop', projectName: 'Northstar shop', workspaceName: 'Northstar', repository: 'northstar/shop', provider: 'vercel', providerDeploymentId: 'dep-4',
        environment: 'production', status: 'deactivated', branch: 'main', commitSha: '8d4f1b6c1', commitMessage: 'Receipt email copy', url: null, createdBy: null, startedAt: ago(1500), finishedAt: ago(1497) },
      { id: 'd5', projectId: 'p-booking', projectName: 'Clinic booking', workspaceName: 'Harbor Labs', repository: 'harbor/booking', provider: 'render', providerDeploymentId: 'dep-5',
        environment: 'production', status: 'live', branch: 'main', commitSha: 'e05a3c97d', commitMessage: 'Text reminders', url: null, createdBy: null, startedAt: ago(4400), finishedAt: ago(4394) },
    ],
    targets: [
      { id: 't1', projectId: 'p-shop', projectName: 'Northstar shop', workspaceName: 'Northstar', repository: 'northstar/shop', environment: 'production', kind: 'domain', provider: 'vercel',
        url: 'https://shop.northstar.example', checkPath: '/', targetPercent: 99.9, lastCheckedAt: ago(1), coverageStart: ago(90 * 1440), samples30d: 43_200, uptimePercent30d: 99.98, recentSamples: samples(), dailyChecks: daily(90, { 2: 6 }) },
      { id: 't2', projectId: 'p-booking', projectName: 'Clinic booking', workspaceName: 'Harbor Labs', repository: 'harbor/booking', environment: 'production', kind: 'service', provider: 'render',
        url: 'https://booking-api.onrender.com', checkPath: '/health', targetPercent: 99.5, lastCheckedAt: ago(1), coverageStart: ago(60 * 1440), samples30d: 43_180, uptimePercent30d: 99.95, recentSamples: samples([], 1.4), dailyChecks: daily(60) },
      { id: 't3', projectId: 'p-inventory', projectName: 'Inventory sync', workspaceName: 'Harbor Labs', repository: 'harbor/inventory-api', environment: 'production', kind: 'service', provider: 'render',
        url: 'https://inventory-api.onrender.com', checkPath: '/health', targetPercent: 99.9, lastCheckedAt: ago(1), coverageStart: ago(40 * 1440), samples30d: 43_150, uptimePercent30d: 99.61, recentSamples: samples([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]), dailyChecks: daily(40, { 0: 34, 6: 108, 12: 3 }) },
      { id: 't4', projectId: 'p-portal', projectName: 'Member portal', workspaceName: 'Northstar', repository: 'northstar/portal', environment: 'staging', kind: 'service', provider: 'vercel',
        url: 'https://portal-uat.vercel.app', checkPath: '/', targetPercent: null, lastCheckedAt: ago(1), coverageStart: ago(12 * 1440), samples30d: 17_280, uptimePercent30d: 99.7, recentSamples: samples([20]), dailyChecks: daily(12, { 0: 3 }) },
      { id: 't5', projectId: 'p-portal', projectName: 'Member portal', workspaceName: 'Northstar', repository: 'northstar/portal', environment: 'production', kind: 'domain', provider: 'vercel',
        url: 'https://members.northstar.example', checkPath: '/', targetPercent: 99.9, lastCheckedAt: null, coverageStart: null, samples30d: 0, uptimePercent30d: null, recentSamples: [], dailyChecks: [] },
    ],
    incidents,
    ticketPolicies: [
      { priority: 'urgent', responseMinutes: 30, resolutionMinutes: 240, updatedBy: 'admin', updatedAt: ago(20_000) },
      { priority: 'high', responseMinutes: 60, resolutionMinutes: 480, updatedBy: 'admin', updatedAt: ago(20_000) },
      { priority: 'medium', responseMinutes: 240, resolutionMinutes: 1440, updatedBy: null, updatedAt: null, isDefault: true },
      { priority: 'low', responseMinutes: 480, resolutionMinutes: 2880, updatedBy: null, updatedAt: null, isDefault: true },
    ],
    tickets,
  };
}

export function previewReport(): ServiceLevelReport {
  const late = tickets.filter(item => item.response.state === 'breached' || item.resolution.state === 'breached');
  const soon = tickets.filter(item => !item.closedAt && (item.response.state === 'at_risk' || item.resolution.state === 'at_risk'));
  return {
    generatedAt: ago(1), periodDays: 30, weeks: 8, kpis: kpis.map(item => ({ ...item })),
    breachedTicketIds: late.map(item => item.id), atRiskTicketIds: soon.map(item => item.id),
    projects: [
      { projectId: 'p-shop', projectName: 'Northstar shop', workspaceName: 'Northstar', stage: 'development', slaSource: 'contract', slaVersion: 2,
        agreed: { availabilityTarget: 99.9, ticketTargets: null, acceptanceWindowDays: 7 }, availability: 99.98, responseCompliance: 88.9, resolutionCompliance: 85.7,
        breaches: 2, firstResponseMinutes: 34, attained: false, requests: { open: 2, atRisk: 0 }, tasks: { onTime: 80, completed: 10, overdue: 1 } },
      { projectId: 'p-booking', projectName: 'Clinic booking', workspaceName: 'Harbor Labs', stage: 'development', slaSource: 'contract', slaVersion: 1,
        agreed: { availabilityTarget: 99.5, ticketTargets: null, acceptanceWindowDays: 7 }, availability: 99.95, responseCompliance: 100, resolutionCompliance: 100,
        breaches: 0, firstResponseMinutes: 41, attained: true, requests: { open: 2, atRisk: 1 }, tasks: { onTime: 100, completed: 6, overdue: 0 } },
      { projectId: 'p-inventory', projectName: 'Inventory sync', workspaceName: 'Harbor Labs', stage: 'development', slaSource: 'contract', slaVersion: 1,
        agreed: { availabilityTarget: 99.5, ticketTargets: null, acceptanceWindowDays: 7 }, availability: 99.61, responseCompliance: 100, resolutionCompliance: null,
        breaches: 1, firstResponseMinutes: 95, attained: true, requests: { open: 2, atRisk: 1 }, tasks: { onTime: 66.7, completed: 3, overdue: 2 } },
      { projectId: 'p-portal', projectName: 'Member portal', workspaceName: 'Northstar', stage: 'poc', slaSource: 'standard', slaVersion: null,
        agreed: { availabilityTarget: 99.9, ticketTargets: null, acceptanceWindowDays: null }, availability: null, responseCompliance: 100, resolutionCompliance: 100,
        breaches: 0, firstResponseMinutes: 60, attained: null, requests: { open: 2, atRisk: 0 }, tasks: { onTime: null, completed: 0, overdue: 0 } },
    ],
    improvements: [
      { id: 'imp-1', title: 'Health check and auto-restart on the inventory API', description: 'Restart the service after 2 failed checks instead of waiting for a person.',
        kpi: 'availability', owner: 'Backend team', status: 'in_progress', baselineValue: 99.92, baselineAt: ago(14 * 1440), targetValue: 99.9, currentValue: 99.86,
        outcomeValue: null, achieved: false, reviewDate: day(7), completedAt: null, createdBy: 'admin', createdAt: ago(14 * 1440), updatedAt: ago(2 * 1440) },
      { id: 'imp-2', title: 'Reply to urgent requests from the phone app', description: '', kpi: 'response_compliance', owner: 'PM rota', status: 'proposed',
        baselineValue: 89.2, baselineAt: ago(3 * 1440), targetValue: 95, currentValue: 92.3, outcomeValue: null, achieved: false, reviewDate: day(11), completedAt: null,
        createdBy: 'admin', createdAt: ago(3 * 1440), updatedAt: ago(3 * 1440) },
      { id: 'imp-3', title: 'Staging check before every live release', description: '', kpi: 'change_success', owner: 'Backend team', status: 'completed',
        baselineValue: 82, baselineAt: ago(60 * 1440), targetValue: 90, currentValue: 94.1, outcomeValue: 96, achieved: true, reviewDate: null, completedAt: ago(20 * 1440),
        createdBy: 'admin', createdAt: ago(60 * 1440), updatedAt: ago(20 * 1440) },
    ],
    improvementStats: { byStatus: { proposed: 1, in_progress: 1, completed: 1, abandoned: 0 }, successRate: 100, impactByKpi: { change_success: 14 } as Partial<Record<KpiId, number>> },
  };
}
