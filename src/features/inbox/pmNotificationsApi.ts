import { apiService } from '@/shared/services/apiService';
import type { InboxNotification } from '@/shared/types';

interface PmNoticeBase {
  id: string;
  /** The Clients page key for the client, "client:" + their account ID. */
  clientKey: string;
  clientName: string;
  occurredAt: string;
  read: boolean;
  archived: boolean;
}
/**
 * Bell notices for project managers, from the cloud (a desktop relays): a
 * client created their account, or a client acted on a project's stage
 * (sent feedback, asked for new work, accepted the final delivery), or a
 * client approved the shared UAT build for release.
 */
export type PmNotification =
  | (PmNoticeBase & { kind: 'client_account_created'; ticketId: string })
  | (PmNoticeBase & { kind: 'client_stage_action'; projectId: string; projectName: string; action: string; label: string })
  | (PmNoticeBase & { kind: 'client_release_approved'; projectId: string; projectName: string });

/** Inbox IDs of these notices, so read and archive know to tell the server. */
export const PM_NOTICE_PREFIX = 'pm-notice-';

const text = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

/** A newer server may send kinds this app doesn't know yet; they are skipped, never guessed. */
const KINDS = new Set(['client_account_created', 'client_stage_action', 'client_release_approved']);

export function parsePmNotifications(value: unknown): PmNotification[] {
  const items = value && typeof value === 'object' && !Array.isArray(value) ? (value as { items?: unknown }).items : undefined;
  if (!Array.isArray(items)) throw new Error('Notification response is invalid.');
  return items.flatMap((item): PmNotification[] => {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (!KINDS.has(row.kind as string)) return [];
    if (!text(row.id) || !text(row.clientKey) || !row.clientKey.startsWith('client:') || !text(row.clientName)
      || typeof row.occurredAt !== 'string' || !Number.isFinite(Date.parse(row.occurredAt))
      || typeof row.read !== 'boolean' || typeof row.archived !== 'boolean') throw new Error('Notification response is invalid.');
    const base = { id: row.id, clientKey: row.clientKey, clientName: row.clientName, occurredAt: row.occurredAt, read: row.read, archived: row.archived };
    if (row.kind === 'client_account_created') {
      if (!row.id.startsWith('client-account:') || !text(row.ticketId)) throw new Error('Notification response is invalid.');
      return [{ ...base, kind: 'client_account_created', ticketId: row.ticketId }];
    }
    if (row.kind === 'client_release_approved') {
      if (!row.id.startsWith('release-approval:') || !text(row.projectId) || !text(row.projectName, 500)) {
        throw new Error('Notification response is invalid.');
      }
      return [{ ...base, kind: 'client_release_approved', projectId: row.projectId, projectName: row.projectName }];
    }
    if (!row.id.startsWith('stage-event:') || !text(row.projectId) || !text(row.projectName, 500) || !text(row.action) || !text(row.label, 500)) {
      throw new Error('Notification response is invalid.');
    }
    return [{ ...base, kind: 'client_stage_action', projectId: row.projectId, projectName: row.projectName, action: row.action, label: row.label }];
  });
}

/** How a notice shows in the bell. Opening it selects the client on the Clients page, or the project's conversation. */
export function pmNoticeToInbox(notice: PmNotification): InboxNotification {
  if (notice.kind === 'client_stage_action') return {
    id: PM_NOTICE_PREFIX + notice.id,
    type: 'client_stage_action',
    title: `${notice.clientName} ${notice.label}`,
    message: `${notice.projectName} · Open the project conversation to respond.`,
    read: notice.read,
    archived: notice.archived,
    timestamp: notice.occurredAt,
    audience: 'internal',
    entityType: 'client',
    entityId: notice.clientKey,
    meta: { projectId: notice.projectId },
  };
  // Shown like the other client project notices, which open the project's conversation.
  if (notice.kind === 'client_release_approved') return {
    id: PM_NOTICE_PREFIX + notice.id,
    type: 'client_stage_action',
    title: `${notice.clientName} approved the UAT build for release`,
    message: `${notice.projectName} · Publish it to production from the project’s repository.`,
    read: notice.read,
    archived: notice.archived,
    timestamp: notice.occurredAt,
    audience: 'internal',
    entityType: 'client',
    entityId: notice.clientKey,
    meta: { projectId: notice.projectId },
  };
  return {
    id: PM_NOTICE_PREFIX + notice.id,
    type: 'client_account_created',
    title: `${notice.clientName} created their client account`,
    message: 'They can now sign in to the client portal to follow their requests and projects.',
    read: notice.read,
    archived: notice.archived,
    timestamp: notice.occurredAt,
    audience: 'internal',
    entityType: 'client',
    entityId: notice.clientKey,
  };
}

const serverId = (inboxId: string) => encodeURIComponent(inboxId.slice(PM_NOTICE_PREFIX.length));
const post = (path: string) => apiService.ticketRequest<unknown>(path, { method: 'POST', body: JSON.stringify({}) });

export const pmNotificationsApi = {
  async list(): Promise<PmNotification[]> {
    return parsePmNotifications(await apiService.ticketRequest<unknown>('/tickets/notifications', { cache: 'no-store' }));
  },
  markRead: (inboxId: string) => post(`/tickets/notifications/${serverId(inboxId)}/read`),
  archive: (inboxId: string) => post(`/tickets/notifications/${serverId(inboxId)}/archive`),
  markAllRead: () => post('/tickets/notifications/read-all'),
};
