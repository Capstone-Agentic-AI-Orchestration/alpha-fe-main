import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Agent, Issue, Project } from '@/shared/types';
import type { BoardBootstrap, BoardChangePage, BoardCursor, BoardState } from '@/shared/types/boardSync';
import { apiService } from './apiService';
import { applyBoardChangePage, catchUpBoard, cursorStorageKey, loadCachedBoard } from './boardSync';

const workspaceId = 'workspace-board-sync';
const cursor = (value: string): BoardCursor => ({ workspaceId, value });
const project = (id: string): Project => ({
  id, name: id, key: id.toUpperCase(), description: '', color: '#123456', icon: 'box',
  status: 'in_progress', targetDate: '', resources: []
} as Project);
const agent = (id: string): Agent => ({ id, name: id } as Agent);
const issue = (id: string, projectId = 'project-1'): Issue => ({
  id, identifier: id, title: id, description: '', status: 'todo', priority: 'medium',
  projectId, labels: [], subtasks: [], comments: [], createdAt: '', updatedAt: ''
});
const state: BoardState = { projects: [], agents: [], issues: [] };
const bootstrap: BoardBootstrap = {
  workspaceId,
  cursor: cursor('5'),
  projects: [project('project-1')],
  agents: [agent('agent-1')],
  issues: [issue('issue-1')]
};

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => { values.delete(key); },
    setItem: (key: string, value: string) => { values.set(key, String(value)); }
  } as unknown as Storage;
}

let storage: Storage;
beforeEach(() => { storage = memoryStorage(); vi.stubGlobal('localStorage', storage); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const recordKey = `alpha_multica_${cursorStorageKey(workspaceId)}`;
function seedRecord(over: Partial<BoardState & { userId: string; cursor: BoardCursor }> = {}) {
  localStorage.setItem(recordKey, JSON.stringify({
    workspaceId, cursor: cursor('5'), projects: [project('project-1')], agents: [], issues: [], ...over
  }));
}

describe('browser board cursor sync', () => {
  it('bootstraps when there is no cached cursor and saves the snapshot before its cursor', async () => {
    const bootstrapSpy = vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue(bootstrap);
    const changesSpy = vi.spyOn(apiService, 'getBoardChanges');

    const result = await catchUpBoard(workspaceId);

    expect(bootstrapSpy).toHaveBeenCalledOnce();
    expect(changesSpy).not.toHaveBeenCalled();
    expect(result).toEqual({ state: { projects: bootstrap.projects, agents: bootstrap.agents, issues: bootstrap.issues }, cursor: cursor('5') });
    expect(loadCachedBoard(workspaceId)).toEqual({
      state: { projects: bootstrap.projects, agents: bootstrap.agents, issues: bootstrap.issues },
      cursor: cursor('5'),
      userId: undefined
    });
  });

  /**
   * The desktop failure this version fixes: another workspace's projects saved
   * under this workspace's key, beside a cursor the server considers current.
   * Delta pages had nothing to replay, so the wrong list stayed forever.
   */
  it('replaces a version-3 cache holding another workspace\u2019s rows with one snapshot', async () => {
    localStorage.setItem(`alpha_multica_board_cursor_v3:${workspaceId}`, JSON.stringify(cursor('5')));
    localStorage.setItem(`alpha_multica_projects:${workspaceId}`, JSON.stringify([project('money-tracker')]));
    vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue(bootstrap);
    const changesSpy = vi.spyOn(apiService, 'getBoardChanges');

    const result = await catchUpBoard(workspaceId);

    expect(changesSpy).not.toHaveBeenCalled();
    expect(result.state.projects.map(row => row.id)).toEqual(['project-1']);
    expect(localStorage.getItem(`alpha_multica_projects:${workspaceId}`)).toBeNull();
    expect(localStorage.getItem(`alpha_multica_board_cursor_v3:${workspaceId}`)).toBeNull();

    // Back to deltas afterwards.
    changesSpy.mockResolvedValue({ workspaceId, nextCursor: cursor('5'), hasMore: false, resetRequired: false, changes: [] });
    await catchUpBoard(workspaceId);
    expect(changesSpy).toHaveBeenCalledOnce();
  });

  it('replaces a cache read for another account on a shared machine', async () => {
    seedRecord({ userId: 'LloydLim1', projects: [project('pm-only')] });
    vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, userId: 'Lloyd1020', nextCursor: cursor('5'), hasMore: false, resetRequired: false, changes: []
    });
    vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue({ ...bootstrap, userId: 'Lloyd1020' });

    const result = await catchUpBoard(workspaceId);

    expect(result.state.projects.map(row => row.id)).toEqual(['project-1']);
    expect(loadCachedBoard(workspaceId).userId).toBe('Lloyd1020');
  });

  it('uses only delta pages when a valid cursor exists', async () => {
    const previous = cursor('5');
    seedRecord({ cursor: previous });
    const bootstrapSpy = vi.spyOn(apiService, 'getBoardBootstrap');
    const changesSpy = vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, nextCursor: cursor('6'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '6', table: 'projects', rowKey: { id: 'project-2' }, operation: 'insert', row: project('project-2') as unknown as Record<string, unknown> }]
    });

    const result = await catchUpBoard(workspaceId);

    expect(bootstrapSpy).not.toHaveBeenCalled();
    expect(changesSpy).toHaveBeenCalledExactlyOnceWith(previous, 100);
    expect(result.state.projects.map(row => row.id)).toEqual(['project-1', 'project-2']);
    expect(result.cursor).toEqual(cursor('6'));
    expect(loadCachedBoard(workspaceId).cursor).toEqual(cursor('6'));
  });

  it('replaces an expired cursor with exactly one fresh bootstrap', async () => {
    seedRecord({ cursor: cursor('1') });
    const bootstrapSpy = vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue(bootstrap);
    const changesSpy = vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, nextCursor: cursor('9'), hasMore: false, resetRequired: true, changes: []
    });

    const result = await catchUpBoard(workspaceId);

    expect(changesSpy).toHaveBeenCalledOnce();
    expect(bootstrapSpy).toHaveBeenCalledOnce();
    expect(result.cursor).toEqual(cursor('5'));
    expect(result.state).toEqual({ projects: bootstrap.projects, agents: bootstrap.agents, issues: bootstrap.issues });
  });

  it('keeps the server’s sync version on the cursor and sends it back as it came', async () => {
    const versioned = { ...cursor('5'), epoch: 2 };
    vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue({ ...bootstrap, cursor: versioned });
    await catchUpBoard(workspaceId);
    expect(loadCachedBoard(workspaceId).cursor).toEqual(versioned);

    const changesSpy = vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, nextCursor: { ...cursor('6'), epoch: 2 }, hasMore: false, resetRequired: false, changes: []
    });
    const result = await catchUpBoard(workspaceId);

    expect(changesSpy).toHaveBeenCalledExactlyOnceWith(versioned, 100);
    expect(result.cursor).toEqual({ ...cursor('6'), epoch: 2 });
  });

  /**
   * A desktop once moved its cursor past projects created on the web without
   * receiving them. Their cards arriving later is the tell: reload once, loudly.
   */
  it('reloads the board once when cards arrive for a project the cache never received', async () => {
    seedRecord({ cursor: cursor('5'), projects: [project('project-1')] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fresh = { ...bootstrap, cursor: cursor('8'), projects: [project('project-1'), project('project-web')], issues: [issue('issue-web', 'project-web')] };
    const bootstrapSpy = vi.spyOn(apiService, 'getBoardBootstrap').mockResolvedValue(fresh);
    const changesSpy = vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, nextCursor: cursor('7'), hasMore: true, resetRequired: false,
      changes: [{ cursor: '7', table: 'issues', rowKey: { id: 'issue-web' }, operation: 'update', row: issue('issue-web', 'project-web') as unknown as Record<string, unknown> }]
    });

    const result = await catchUpBoard(workspaceId);

    expect(changesSpy).toHaveBeenCalledOnce();
    expect(bootstrapSpy).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('project-web'));
    expect(result.state.projects.map(row => row.id)).toEqual(['project-1', 'project-web']);
    expect(loadCachedBoard(workspaceId).cursor).toEqual(cursor('8'));
  });

  it('does not reload for cards whose project arrives in the same page or is already cached', async () => {
    seedRecord({ cursor: cursor('5'), projects: [project('project-1')] });
    const bootstrapSpy = vi.spyOn(apiService, 'getBoardBootstrap');
    vi.spyOn(apiService, 'getBoardChanges').mockResolvedValue({
      workspaceId, nextCursor: cursor('8'), hasMore: false, resetRequired: false,
      changes: [
        { cursor: '6', table: 'projects', rowKey: { id: 'project-new' }, operation: 'insert', row: project('project-new') as unknown as Record<string, unknown> },
        { cursor: '7', table: 'issues', rowKey: { id: 'issue-new' }, operation: 'insert', row: issue('issue-new', 'project-new') as unknown as Record<string, unknown> },
        { cursor: '8', table: 'issues', rowKey: { id: 'issue-old' }, operation: 'insert', row: issue('issue-old', 'project-1') as unknown as Record<string, unknown> }
      ]
    });

    const result = await catchUpBoard(workspaceId);

    expect(bootstrapSpy).not.toHaveBeenCalled();
    expect(result.state.issues.map(row => row.id)).toEqual(['issue-new', 'issue-old']);
  });

  it('clears a restored project’s archive fields from the board and its cache', () => {
    const row = project('project-1');
    const original = { ...state, projects: [{ ...row, archivedAt: '2026-11-29T00:00:00Z', archivedBy: 'pm' }] };
    const restored = applyBoardChangePage(original, {
      workspaceId, nextCursor: cursor('6'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '6', table: 'projects', rowKey: { id: row.id }, operation: 'update', row: row as unknown as Record<string, unknown> }]
    });
    expect(restored.projects[0]).toMatchObject({ archivedAt: undefined, archivedBy: undefined });
    expect(loadCachedBoard(workspaceId).state.projects).toEqual([row]);
  });

  it('applies repeated rows idempotently and removes issue and comment delete markers', () => {
    const original = {
      ...state,
      projects: [project('project-1')],
      issues: [{ ...issue('issue-1'), comments: [
        { id: 'comment-1', issueId: 'issue-1', authorType: 'user' as const, authorName: 'A', content: 'one', createdAt: '' },
        { id: 'comment-2', issueId: 'issue-1', authorType: 'user' as const, authorName: 'A', content: 'two', createdAt: '' }
      ] }]
    };
    const duplicate: BoardChangePage = {
      workspaceId, nextCursor: cursor('6'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '6', table: 'projects', rowKey: { id: 'project-2' }, operation: 'insert', row: project('project-2') as unknown as Record<string, unknown> }]
    };
    const once = applyBoardChangePage(original, duplicate);
    const twice = applyBoardChangePage(once, duplicate);
    expect(twice.projects.filter(row => row.id === 'project-2')).toHaveLength(1);

    const commentsDeleted = applyBoardChangePage(twice, {
      workspaceId, nextCursor: cursor('7'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '7', table: 'issue_comments', rowKey: { id: 'comment-1' }, operation: 'delete', row: null }]
    });
    expect(commentsDeleted.issues[0].comments.map(comment => comment.id)).toEqual(['comment-2']);

    const commentAdded = applyBoardChangePage(commentsDeleted, {
      workspaceId, nextCursor: cursor('8'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '8', table: 'issue_comments', rowKey: { id: 'comment-3' }, operation: 'insert', row: {
        id: 'comment-3', issueId: 'issue-1', authorType: 'user', authorName: 'B', content: 'three', createdAt: ''
      } }]
    });
    expect(commentAdded.issues[0].comments.map(comment => comment.id)).toEqual(['comment-2', 'comment-3']);

    const issueDeleted = applyBoardChangePage(commentAdded, {
      workspaceId, nextCursor: cursor('9'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '9', table: 'issues', rowKey: { id: 'issue-1' }, operation: 'delete', row: null }]
    });
    expect(issueDeleted.issues).toEqual([]);
  });

  it('keeps the previous cache whole when the combined write fails', () => {
    const previous = cursor('5');
    seedRecord({ cursor: previous });
    const originalSetItem = storage.setItem.bind(storage);
    const setItem = vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if (key === recordKey) throw new DOMException('quota exceeded', 'QuotaExceededError');
      return originalSetItem(key, value);
    });

    expect(() => applyBoardChangePage(state, {
      workspaceId, nextCursor: cursor('6'), hasMore: false, resetRequired: false,
      changes: [{ cursor: '6', table: 'projects', rowKey: { id: 'project-2' }, operation: 'insert', row: project('project-2') as unknown as Record<string, unknown> }]
    })).toThrow(/quota exceeded/i);
    expect(loadCachedBoard(workspaceId).cursor).toEqual(previous);
    expect(loadCachedBoard(workspaceId).state.projects.map(row => row.id)).toEqual(['project-1']);
    expect(setItem).toHaveBeenCalled();
  });
});
