import type { MonorepoAppId } from './index';

export type OperationsEnvironment = 'production' | 'staging';
export type TicketPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';
export type TicketSlaState = 'unconfigured' | 'on_track' | 'at_risk' | 'met' | 'breached';

export interface OperationsSummary {
  activeProjects: number; deployments24h: number; openIncidents: number; monitoredTargets: number;
  productionUptimePercent30d: number | null; productionTargetPercent: number;
}

export interface OperationsDeployment {
  id: string; projectId: string; projectName: string; repository: string; provider: 'render' | 'vercel';
  workspaceName?: string | null;
  providerDeploymentId: string; environment: OperationsEnvironment; status: string; branch: string | null;
  commitSha: string | null; commitMessage: string | null; url: string | null; createdBy: string | null;
  startedAt: string; finishedAt: string | null;
}

export interface OperationsProbeSample { checkedAt: string; ok: boolean; latencyMs: number }
/** A site's health checks on one UTC calendar day ("2026-12-04"). */
export interface OperationsDailyChecks { day: string; checks: number; passed: number }
export interface OperationsTarget {
  id: string; projectId: string; projectName: string; repository: string; environment: OperationsEnvironment;
  workspaceName?: string | null;
  workspaceId?: string;
  /** A Vercel site's app of a monorepo (`web`), or null for a repository that is one app. */
  app?: MonorepoAppId | null;
  kind: 'service' | 'domain'; provider: 'render' | 'vercel'; url: string; checkPath: string;
  targetPercent: number | null; lastCheckedAt: string | null; coverageStart: string | null; samples30d: number;
  /** The last 48 checks: sent with the first load; a refresh sends null and the page keeps what it has. */
  uptimePercent30d: number | null; recentSamples: OperationsProbeSample[] | null;
  /** Checks per day over the last 30 days, oldest first: sent with the first load like `recentSamples`. Missing from an older server. */
  dailyChecks?: OperationsDailyChecks[] | null;
}

export interface OperationsIncident {
  id: string; projectId: string; projectName: string; repository: string; environment: OperationsEnvironment;
  workspaceName?: string | null;
  kind: 'service' | 'domain'; url: string; startedAt: string; resolvedAt: string | null; lastError: string | null;
}

export interface OperationsTicketPolicy {
  priority: TicketPriority; responseMinutes: number; resolutionMinutes: number; updatedBy: string | null; updatedAt: string | null;
  /** The default targets: the organisation has not saved its own for this priority. */
  isDefault?: boolean;
}
export interface OperationsTicketSlaMetric {
  targetMinutes: number | null; elapsedMinutes: number | null; stoppedAt: string | null;
  state: TicketSlaState;
}
export interface OperationsTicket {
  id: string; reference: string; title: string; status: string; priority: TicketPriority;
  /** Which SLA its clocks use: the project's contract SLA (version), the organisation standard, the defaults, or none. Older servers leave it out. */
  projectId?: string | null; slaSource?: 'contract' | 'standard' | 'default' | 'none'; slaVersion?: number | null;
  projectName?: string | null; workspaceId?: string | null; workspaceName?: string | null;
  /** GitHub login of the project manager responsible for the request's project. Older servers leave it out. */
  ownerLogin?: string | null;
  /** Ticked done in the project conversation (resolved without being closed). */
  done?: boolean;
  /** Who the next step is with: the client while the clocks are paused, the team otherwise; null once resolved. */
  waitingOn?: 'client' | 'team' | null;
  startedAt: string | null; firstResponseAt: string | null; closedAt: string | null;
  response: OperationsTicketSlaMetric; resolution: OperationsTicketSlaMetric;
}

/** A manually entered project expense. The Operations Center no longer shows costs; kept for the retired expense API methods. */
export interface OperationsExpense {
  id: string; projectId: string; projectName?: string; description: string; vendor: string | null; category: string;
  workspaceName?: string | null;
  amountUsd: number; recurrence: 'one_off' | 'monthly' | 'annual'; effectiveAt: string; endsAt: string | null;
  createdBy: string; createdAt: string | null;
}
/** A project's delivery date and whether it was met: the Targets view's project rows. */
export interface OperationsProjectDelivery {
  projectId: string; projectName: string; status: string;
  workspaceId?: string; workspaceName?: string;
  /** GitHub login of the project manager who owns the project. Older servers leave it out. */
  ownerLogin?: string | null;
  targetDate: string | null; completedAt: string | null;
  targetPerformance: 'on_track' | 'late' | 'upcoming' | 'unconfigured';
}
export interface OperationsMilestone {
  projectId: string; projectName: string; id: string; title: string; targetDate: string; completed: boolean;
  completedAt?: string; targetPerformance: 'on_track' | 'late' | 'upcoming' | 'unconfigured';
}
export interface OperationsNotification {
  id: string; type: 'ops_incident'; title: string; message: string; read: boolean; archived?: boolean; timestamp: string;
  entityType: 'ops_incident'; entityId: string; eventType: 'opened' | 'resolved';
}
/** A project an admin left out of the Operations Center: its requests, sites and releases are not counted. */
export interface OperationsExcludedProject {
  projectId: string; projectName: string; workspaceId: string; workspaceName: string; excludedAt: string | null;
}
/** A message on a request that its client can see, for an admin to read. */
export interface OperationsTicketMessage {
  id: string; authorKind: string; body: string; createdAt: string | null;
}
export interface OperationsSnapshot {
  generatedAt: string; summary: OperationsSummary; projects: OperationsProjectDelivery[]; milestones: OperationsMilestone[];
  deployments: OperationsDeployment[]; targets: OperationsTarget[]; incidents: OperationsIncident[];
  ticketPolicies: OperationsTicketPolicy[]; ticketSlaConfigured: boolean; tickets: OperationsTicket[];
  notifications: OperationsNotification[]; lastDeploymentImportAt: string | null;
  /** Projects an admin left out of the Operations Center (test and demo projects). Older servers leave it out. */
  excludedProjects?: OperationsExcludedProject[];
  /** Every workspace the reader oversees (for the filter), and which one this snapshot covers ('all' or an id). */
  workspaces?: Array<{ id: string; name: string }>; scope?: string;
}

// ---- Service levels (ITIL 4 Service Level Management and Continual Improvement) ----

export type KpiId =
  | 'availability' | 'response_compliance' | 'resolution_compliance' | 'sla_breaches' | 'at_risk_tickets'
  | 'first_response_minutes' | 'milestone_on_time' | 'sla_attainment' | 'csat'
  | 'mtrs_minutes' | 'change_success' | 'uat_first_pass' | 'revision_rounds' | 'backlog_age_days' | 'task_on_time';
export type KpiUnit = '%' | 'count' | 'minutes' | 'score' | 'rounds' | 'days';
export interface KpiPoint { from: string; to: string; value: number | null }
/** One measurable metric: formula, unit, 30-day value, target, gap, week-over-week change and 8-week history. */
export interface KpiValue {
  id: KpiId; code: string; label: string; unit: KpiUnit; direction: 'higher' | 'lower'; group: 'slm' | 'supporting';
  practice: string; formula: string;
  /** What the metric means, in one plain sentence. Older servers leave it out. */
  summary?: string;
  value: number | null; sampleSize: number | null;
  target: number | null; targetSource: 'set' | 'agreed' | 'standard' | 'default' | null;
  gap: number | null; change: number | null;
  /** Null for metrics that describe "now" (no weekly history). */
  series: KpiPoint[] | null;
}
export type ProjectStage = 'unset' | 'poc' | 'contract' | 'development' | 'completed';
export interface ProjectServiceLevel {
  projectId: string; projectName: string; slaSource: 'contract' | 'standard'; slaVersion: number | null;
  workspaceId?: string; workspaceName?: string; stage?: ProjectStage | null;
  agreed: { availabilityTarget: number; ticketTargets: Record<string, { responseMinutes: number; resolutionMinutes: number }> | null; acceptanceWindowDays: number | null };
  availability: number | null; responseCompliance: number | null; resolutionCompliance: number | null;
  breaches: number; firstResponseMinutes: number | null; attained: boolean | null;
  /** Requests not yet resolved, and those of them close to a target. Older servers leave it out. */
  requests?: { open: number; atRisk: number };
  /** Tasks finished on time in the period (rate, how many judged) and tasks overdue now. Older servers leave it out. */
  tasks?: { onTime: number | null; completed: number; overdue: number };
}
export type ImprovementStatus = 'proposed' | 'in_progress' | 'completed' | 'abandoned';
export interface Improvement {
  id: string; title: string; description: string; kpi: KpiId; owner: string; status: ImprovementStatus;
  baselineValue: number | null; baselineAt: string; targetValue: number; currentValue: number | null;
  outcomeValue: number | null; achieved: boolean | null; reviewDate: string | null; completedAt: string | null;
  createdBy: string; createdAt: string; updatedAt: string;
}
export interface ImprovementStats {
  byStatus: Record<ImprovementStatus, number>;
  successRate: number | null;
  impactByKpi: Partial<Record<KpiId, number>>;
}
export interface ServiceLevelReport {
  generatedAt: string; periodDays: number; weeks: number;
  kpis: KpiValue[]; projects: ProjectServiceLevel[];
  breachedTicketIds: string[]; atRiskTicketIds: string[];
  improvements: Improvement[]; improvementStats: ImprovementStats;
}
