/**
 * Every task a build is running now. A build may run a frontend and a backend task side by side;
 * older desktop backends report only currentTaskId, which stays the first running task.
 */
export function runningTaskIds(run: { currentTaskId?: string; activeTaskIds?: string[] }): string[] {
  if (run.activeTaskIds?.length) return run.activeTaskIds;
  return run.currentTaskId ? [run.currentTaskId] : [];
}

