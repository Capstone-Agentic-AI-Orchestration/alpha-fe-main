import { describe, expect, it } from 'vitest';
import { assigneeOptions, assignmentOf, canSetAssignee, isAssignedTo } from './assignment';

const noName = { login: 'Lloyd1020' };

describe('task assignment', () => {
  it('never counts an unassigned task as yours, even without a display name', () => {
    expect(isAssignedTo({ assignedHuman: undefined }, noName)).toBe(false);
    expect(isAssignedTo({ assignedHuman: '' }, noName)).toBe(false);
    expect(isAssignedTo({ assignedHuman: '  ' }, { login: 'a', name: '' })).toBe(false);
    expect(assignmentOf({ assignedHuman: undefined }, noName)).toBe('unassigned');
  });

  it('matches logins without case and display names only when there is one', () => {
    expect(isAssignedTo({ assignedHuman: 'lloyd1020' }, noName)).toBe(true);
    expect(isAssignedTo({ assignedHuman: 'Lloyd Lim' }, { login: 'Lloyd1020', name: 'Lloyd Lim' })).toBe(true);
    expect(assignmentOf({ assignedHuman: 'ana' }, noName)).toBe('other');
  });

  it('lets project managers and admins assign anyone, and developers only take or release their own', () => {
    expect(canSetAssignee('pm', { assignedHuman: 'ana' }, noName, 'ben')).toBe(true);
    expect(canSetAssignee('admin', { assignedHuman: 'ana' }, noName, '')).toBe(true);
    expect(canSetAssignee('dev', { assignedHuman: undefined }, noName, 'Lloyd1020')).toBe(true);
    expect(canSetAssignee('dev', { assignedHuman: 'Lloyd1020' }, noName, '')).toBe(true);
    expect(canSetAssignee('dev', { assignedHuman: 'ana' }, noName, 'Lloyd1020')).toBe(false);
    expect(canSetAssignee('dev', { assignedHuman: 'ana' }, noName, '')).toBe(false);
    expect(canSetAssignee('dev', { assignedHuman: undefined }, noName, 'ana')).toBe(false);
    expect(canSetAssignee('client', { assignedHuman: undefined }, noName, 'Lloyd1020')).toBe(false);
  });

  it('offers active staff and keeps a current assignee who is no longer a member', () => {
    const users = [{ id: 'ana', name: 'ana', role: 'dev' as const }, { id: 'pm1', name: 'pm1', role: 'pm' as const }, { id: 'c', name: 'c', role: 'client' as const }];
    expect(assigneeOptions(users, 'Old Name')).toEqual([
      { login: 'Old Name', label: 'Old Name · not a workspace member' },
      { login: 'ana', label: 'ana · Developer' },
      { login: 'pm1', label: 'pm1 · Project manager' },
    ]);
    expect(assigneeOptions(users, 'ANA').map(option => option.login)).toEqual(['ana', 'pm1']);
  });
});
