import { apiService } from '@/shared/services/apiService';
import type { InboxNotification } from '@/shared/types';

/** Bell notices for project managers, from the cloud (a desktop relays). Today: a client created their account. */
export interface PmNotification {
  id: string;
  kind: 'client_account_created';
  /** The Clients page key for the client, "client:" + their account ID. */
  clientKey: string;
  clientName: string;
  ticketId: string;
  occurredAt: string;
  read: boolean;
  archived: boolean;
}

/** Inbox IDs of these notices, so read and archive know to tell the server. */
export const PM_NOTICE_PREFIX = 'pm-notice-';

const text = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function parsePmNotifications(value: unknown): PmNotification[] {
  const items = value && typeof value === 'object' && !Array.isArray(value) ? (value as { items?: unknown }).items : undefined;
  if (!Array.isArray(items)) throw new Error('Notification response is invalid.');
  return items.map(item => {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (!text(row.id) || !row.id.startsWith('client-account:') || row.kind !== 'client_account_created'
      || !text(row.clientKey) || !row.clientKey.startsWith('client:') || !text(row.clientName) || !text(row.ticketId)
      || typeof row.occurredAt !== 'string' || !Number.isFinite(Date.parse(row.occurredAt))
      || typeof row.read !== 'boolean' || typeof row.archived !== 'boolean') throw new Error('Notification response is invalid.');
    return { id: row.id, kind: 'client_account_created', clientKey: row.clientKey, clientName: row.clientName,
      ticketId: row.ticketId, occurredAt: row.occurredAt, read: row.read, archived: row.archived };
  });
}

/** How a notice shows in the bell. Opening it selects the client on the Clients page. */
export function pmNoticeToInbox(notice: PmNotification): InboxNotification {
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
