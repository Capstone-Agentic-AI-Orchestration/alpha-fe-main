/**
 * The service levels agreed in a project's development contract. The contract
 * is signed in person; the PM records what it promises when development starts,
 * so the Operations Center can measure the project against it. Every amendment
 * is a new version.
 */

export const SLA_PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
export type SlaPriority = (typeof SLA_PRIORITIES)[number];
export const SLA_PRIORITY_LABEL: Record<SlaPriority, string> = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };

export interface TicketTarget { responseMinutes: number; resolutionMinutes: number }
export interface SupportHours { days: number[]; start: string; end: string; timezone: string }
export interface MaintenanceWindow { day: number; start: string; durationMinutes: number }
export interface SlaTerms {
  availabilityTarget: number;
  supportHours: SupportHours;
  maintenanceWindow: MaintenanceWindow | null;
  ticketTargets: Record<SlaPriority, TicketTarget>;
  acceptanceWindowDays: number;
  contractReference: string;
}
export interface ProjectSla extends SlaTerms { version: number; effectiveFrom: string; recordedAt: string }

/** ISO weekday (Monday = 1) to its name. */
export const WEEKDAYS: ReadonlyArray<{ day: number; short: string; long: string }> = [
  { day: 1, short: 'Mon', long: 'Monday' }, { day: 2, short: 'Tue', long: 'Tuesday' }, { day: 3, short: 'Wed', long: 'Wednesday' },
  { day: 4, short: 'Thu', long: 'Thursday' }, { day: 5, short: 'Fri', long: 'Friday' }, { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 7, short: 'Sun', long: 'Sunday' },
];

/** "45 minutes", "4 hours", "1 day 2 hours". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const parts = [
    days ? `${days} day${days === 1 ? '' : 's'}` : '',
    hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '',
    rest && !days ? `${rest} min` : '',
  ].filter(Boolean);
  return parts.join(' ');
}

/** "Mon–Fri" for a run of days, otherwise "Mon, Wed, Fri". */
export function formatDays(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const name = (day: number) => WEEKDAYS.find(item => item.day === day)?.short ?? '';
  const consecutive = sorted.every((day, index) => index === 0 || day === sorted[index - 1]! + 1);
  if (sorted.length === 7) return 'Every day';
  if (consecutive && sorted.length > 2) return `${name(sorted[0]!)}–${name(sorted[sorted.length - 1]!)}`;
  return sorted.map(name).join(', ');
}

/** "Mon–Fri, 09:00–18:00 (Asia/Manila)". */
export function formatSupportHours(hours: SupportHours): string {
  return `${formatDays(hours.days)}, ${hours.start}–${hours.end} (${hours.timezone})`;
}

export function formatMaintenance(window: MaintenanceWindow | null): string {
  if (!window) return 'None scheduled';
  const day = WEEKDAYS.find(item => item.day === window.day)?.long ?? 'Weekly';
  return `${day}s from ${window.start}, ${formatMinutes(window.durationMinutes)}`;
}

// ---- strict reading -------------------------------------------------------

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const int = (value: unknown): value is number => Number.isSafeInteger(value);
const time = (value: unknown): value is string => typeof value === 'string' && /^\d{2}:\d{2}$/.test(value);
function invalid(): never { throw new Error('The project’s service levels could not be read. Refresh to try again.'); }

function parseTarget(value: unknown): TicketTarget {
  if (!record(value) || !int(value.responseMinutes) || !int(value.resolutionMinutes)) invalid();
  return { responseMinutes: value.responseMinutes, resolutionMinutes: value.resolutionMinutes };
}

export function parseSlaTerms(value: unknown): SlaTerms {
  if (!record(value) || typeof value.availabilityTarget !== 'number' || !record(value.supportHours) || !record(value.ticketTargets)
    || !int(value.acceptanceWindowDays) || typeof value.contractReference !== 'string') invalid();
  const hours = value.supportHours;
  if (!Array.isArray(hours.days) || !hours.days.every(int) || !time(hours.start) || !time(hours.end) || typeof hours.timezone !== 'string') invalid();
  const window = value.maintenanceWindow;
  if (!(window === null || window === undefined || (record(window) && int(window.day) && time(window.start) && int(window.durationMinutes)))) invalid();
  const targets = value.ticketTargets;
  return {
    availabilityTarget: value.availabilityTarget,
    supportHours: { days: hours.days as number[], start: hours.start, end: hours.end, timezone: hours.timezone },
    maintenanceWindow: window ? { day: window.day as number, start: window.start as string, durationMinutes: window.durationMinutes as number } : null,
    ticketTargets: {
      urgent: parseTarget(targets.urgent), high: parseTarget(targets.high), medium: parseTarget(targets.medium), low: parseTarget(targets.low),
    },
    acceptanceWindowDays: value.acceptanceWindowDays,
    contractReference: value.contractReference,
  };
}

/** Older servers send no `sla`. */
export function parseProjectSla(value: unknown): ProjectSla | null {
  if (value === undefined || value === null) return null;
  if (!record(value) || !int(value.version) || typeof value.effectiveFrom !== 'string' || typeof value.recordedAt !== 'string') invalid();
  return { ...parseSlaTerms(value), version: value.version, effectiveFrom: value.effectiveFrom, recordedAt: value.recordedAt };
}

/** Checks a draft before it is sent, in the server's own rules. Returns the first problem, or null. */
export function slaProblem(terms: SlaTerms): string | null {
  if (!(terms.availabilityTarget >= 90 && terms.availabilityTarget <= 100)) return 'Set availability between 90% and 100%.';
  if (!terms.supportHours.days.length) return 'Choose at least one support day.';
  if (terms.supportHours.start >= terms.supportHours.end) return 'Support hours must end after they start.';
  for (const priority of SLA_PRIORITIES) {
    const target = terms.ticketTargets[priority];
    if (!(target.responseMinutes >= 1 && target.resolutionMinutes >= 1)) return `Enter ${SLA_PRIORITY_LABEL[priority].toLowerCase()} priority targets.`;
    if (target.resolutionMinutes < target.responseMinutes) return `${SLA_PRIORITY_LABEL[priority]} resolution can’t be shorter than its first response.`;
  }
  if (!(terms.acceptanceWindowDays >= 1 && terms.acceptanceWindowDays <= 90)) return 'The acceptance window is 1 to 90 days.';
  return null;
}
