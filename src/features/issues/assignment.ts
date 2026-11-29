import type { Identity, Issue, User, UserRole } from '@/shared/types';

/** How a task relates to the person looking at it. */
export type Assignment = 'mine' | 'unassigned' | 'other';

type Person = Pick<Identity, 'login' | 'name'> | null | undefined;

const loginKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

/**
 * Whether a task is assigned to this person.
 *
 * An empty assignee is never anyone's: compared with a person who has no display
 * name, two empty values would otherwise match and every unassigned task would
 * count as theirs. Logins compare without case, as GitHub's do; a display name,
 * which older tasks may hold, counts only when the person has one.
 */
export function isAssignedTo(issue: Pick<Issue, 'assignedHuman'>, person: Person): boolean {
  const assignee = issue.assignedHuman?.trim();
  if (!assignee || !person) return false;
  if (loginKey(person.login) && loginKey(assignee) === loginKey(person.login)) return true;
  const name = person.name?.trim();
  return Boolean(name) && assignee === name;
}

export function assignmentOf(issue: Pick<Issue, 'assignedHuman'>, person: Person): Assignment {
  if (!issue.assignedHuman?.trim()) return 'unassigned';
  return isAssignedTo(issue, person) ? 'mine' : 'other';
}

/** Project managers and admins hand out work; developers take or release their own. */
export function assignsOthers(role: UserRole): boolean {
  return role === 'pm' || role === 'admin';
}

/**
 * Whether this person may set a task's assignee to `next` ('' to clear it).
 * The server applies the same rule when the task is saved.
 */
export function canSetAssignee(role: UserRole, issue: Pick<Issue, 'assignedHuman'>, person: Person, next: string): boolean {
  if (role === 'client' || !person) return false;
  if (assignsOthers(role)) return true;
  const current = assignmentOf(issue, person);
  if (!next.trim()) return current === 'mine';
  return loginKey(next) === loginKey(person.login) && current !== 'other';
}

/** Active people a task can go to, by login, with the current assignee kept even when no longer a member. */
export function assigneeOptions(users: User[], current: string | undefined): Array<{ login: string; label: string }> {
  const seen = new Set<string>();
  const options: Array<{ login: string; label: string }> = [];
  for (const user of users) {
    if (user.role === 'client' || !user.id.trim() || seen.has(loginKey(user.id))) continue;
    seen.add(loginKey(user.id));
    options.push({ login: user.id, label: `${user.id} · ${ROLE_LABEL[user.role] ?? user.role}` });
  }
  const kept = current?.trim();
  if (kept && !seen.has(loginKey(kept))) options.unshift({ login: kept, label: `${kept} · not a workspace member` });
  return options;
}

const ROLE_LABEL: Partial<Record<UserRole, string>> = { dev: 'Developer', pm: 'Project manager', admin: 'Admin' };
