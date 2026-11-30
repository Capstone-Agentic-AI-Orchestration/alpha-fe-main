import { describe, expect, it } from 'vitest';
import { parsePmNotifications, pmNoticeToInbox } from './pmNotificationsApi';

const notice = {
  id: 'client-account:inv-1', kind: 'client_account_created', clientKey: 'client:user-1', clientName: 'Ana Cruz',
  ticketId: 'ticket-1', occurredAt: '2026-11-29T10:00:00.000Z', read: false, archived: false,
};

describe('PM bell notices', () => {
  it('shows a client account notice that opens that client', () => {
    const [item] = parsePmNotifications({ items: [notice] }).map(pmNoticeToInbox);
    expect(item).toMatchObject({
      id: 'pm-notice-client-account:inv-1', type: 'client_account_created', title: 'Ana Cruz created their client account',
      read: false, archived: false, audience: 'internal', entityType: 'client', entityId: 'client:user-1',
    });
  });

  it('shows a client stage notice that opens the project conversation', () => {
    const stage = { id: 'stage-event:ev-1', kind: 'client_stage_action', clientKey: 'client:user-1', clientName: 'Ana Cruz',
      projectId: 'project-a', projectName: 'Booking Site', action: 'round_submitted', label: 'sent feedback round 2',
      occurredAt: '2026-11-30T10:00:00.000Z', read: false, archived: false };
    const [item] = parsePmNotifications({ items: [stage] }).map(pmNoticeToInbox);
    expect(item).toMatchObject({ id: 'pm-notice-stage-event:ev-1', type: 'client_stage_action', title: 'Ana Cruz sent feedback round 2',
      entityType: 'client', entityId: 'client:user-1', meta: { projectId: 'project-a' } });
    expect(item?.message).toContain('Booking Site');
    expect(() => parsePmNotifications({ items: [{ ...stage, projectId: '' }] })).toThrow('Notification response is invalid.');
  });

  it('skips notice kinds it does not know yet, so a newer server never breaks the bell', () => {
    expect(parsePmNotifications({ items: [{ ...notice, kind: 'other' }, notice] }).map(item => item.id)).toEqual(['client-account:inv-1']);
  });

  it('rejects a response it cannot trust', () => {
    for (const bad of [null, [], { items: null }, { items: [{ ...notice, clientKey: 'ticket:1' }] },
      { items: [{ ...notice, ticketId: '' }] }, { items: [{ ...notice, occurredAt: 'later' }] }]) {
      expect(() => parsePmNotifications(bad)).toThrow('Notification response is invalid.');
    }
  });
});
