import { useEffect, useState } from 'react';

import { isDesktop } from '@/shared/desktop';
import { apiService } from '@/shared/services/apiService';
import type { DeliveryResponse } from '@/shared/types/delivery';

/** Nothing yet, the latest saved delivery, or no delivery to show (the web app, or the engine did not answer). */
export type DeliveryState = { status: 'loading' } | { status: 'ready'; response: DeliveryResponse } | { status: 'unavailable' };

const POLL_MS = 15_000;
/** Stages that no longer change on their own. */
const SETTLED = new Set(['uat_ready', 'superseded']);

interface Entry { state: DeliveryState; listeners: Set<(next: DeliveryState) => void>; timer?: ReturnType<typeof setTimeout> }

/**
 * One poller per build, shared by every card showing it. Polls read the saved delivery record
 * (observe=false), which the desktop's delivery monitor keeps current, so watching CI from the chat
 * costs no GitHub requests. Refresh is the one call that observes GitHub again.
 */
const entries = new Map<string, Entry>();
const keyFor = (projectId: string, runId: string) => projectId + ':' + runId;

async function load(projectId: string, runId: string, observe: boolean): Promise<void> {
  const key = keyFor(projectId, runId);
  try {
    const response = await apiService.getOrchestrationDelivery(projectId, runId, { observe });
    const entry = entries.get(key);
    if (entry) entry.state = { status: 'ready', response };
  } catch {
    // A failed poll keeps the last answer on screen; only a first failure means there is nothing to show.
    const entry = entries.get(key);
    if (entry && entry.state.status !== 'ready') entry.state = { status: 'unavailable' };
  }
  const entry = entries.get(key);
  if (entry) for (const listener of entry.listeners) listener(entry.state);
}

function schedule(projectId: string, runId: string): void {
  const entry = entries.get(keyFor(projectId, runId));
  if (!entry || !entry.listeners.size) return;
  clearTimeout(entry.timer);
  const stage = entry.state.status === 'ready' ? entry.state.response.delivery?.stage : undefined;
  if (stage && SETTLED.has(stage)) return;
  entry.timer = setTimeout(() => {
    void (async () => {
      if (!document.hidden) await load(projectId, runId, false);
      schedule(projectId, runId);
    })();
  }, POLL_MS);
}

/** Observe GitHub now, after a merge or when the person presses Refresh. */
export async function refreshOrchestrationDelivery(projectId: string, runId: string): Promise<void> {
  if (!entries.has(keyFor(projectId, runId))) return;
  await load(projectId, runId, true);
  schedule(projectId, runId);
}

/** The delivery of a published build, kept current while something on screen shows it. Desktop only. */
export function useOrchestrationDelivery(projectId: string, runId: string, enabled = true) {
  const key = keyFor(projectId, runId);
  const active = enabled && isDesktop;
  const [state, setState] = useState<DeliveryState>(() => active ? entries.get(key)?.state ?? { status: 'loading' } : { status: 'unavailable' });
  useEffect(() => {
    if (!active) { setState({ status: 'unavailable' }); return undefined; }
    let entry = entries.get(key);
    if (!entry) { entry = { state: { status: 'loading' }, listeners: new Set() }; entries.set(key, entry); }
    const current = entry;
    current.listeners.add(setState);
    setState(current.state);
    if (current.listeners.size === 1) void load(projectId, runId, false).then(() => schedule(projectId, runId));
    return () => {
      current.listeners.delete(setState);
      if (!current.listeners.size) { clearTimeout(current.timer); entries.delete(key); }
    };
  }, [key, projectId, runId, active]);
  return { state, refresh: () => refreshOrchestrationDelivery(projectId, runId) };
}
