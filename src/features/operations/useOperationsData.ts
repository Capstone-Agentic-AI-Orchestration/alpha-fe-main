import { useCallback, useEffect, useRef, useState } from 'react';
import { apiService } from '@/shared/services/apiService';
import { supabase } from '@/shared/lib/supabase';
import type { OperationsProbeSample, OperationsSnapshot, ServiceLevelReport } from '@/shared/types/operations';

/**
 * The Operations Center's data for one scope ('all' or a workspace id).
 *
 * Live: the database announces changes on the private 'operations' channel and
 * the page refetches (bypassing the server's one-minute cache) a few seconds
 * later, so a burst of changes costs one read. While the channel is up the
 * page also refreshes every 5 minutes, for uptime checks (not announced);
 * without it, every minute. Each site's recent checks come with the first
 * load only; later snapshots reuse them.
 */
const LIVE_POLL_MS = 300_000;
const POLL_MS = 60_000;
const SETTLE_MS = 3_000;

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** The snapshot with each site's recent checks from the first load, when this one left them out. */
function withHistory(data: OperationsSnapshot, history: Map<string, OperationsProbeSample[]>): OperationsSnapshot {
  for (const target of data.targets) if (target.recentSamples) history.set(target.id, target.recentSamples);
  return { ...data, targets: data.targets.map(target => ({ ...target, recentSamples: history.get(target.id) ?? [] })) };
}

export function useOperationsData(workspace: string, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [report, setReport] = useState<ServiceLevelReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const history = useRef(new Map<string, OperationsProbeSample[]>());

  const load = useCallback(async (quiet = false, fresh = false) => {
    if (!enabled) return;
    if (quiet) setRefreshing(true); else setLoading(true);
    // The service-level report loads beside the snapshot; one failing never hides the other.
    void apiService.getServiceLevels({ workspace, fresh })
      .then(levels => { setReport(levels); setReportError(null); })
      .catch(cause => setReportError(message(cause)));
    try {
      const data = await apiService.getOperationsSnapshot({ workspace, history: history.current.size === 0, fresh });
      setSnapshot(withHistory(data, history.current));
      setError(null);
    } catch (cause) {
      setError(message(cause));
    } finally { setLoading(false); setRefreshing(false); }
  }, [enabled, workspace]);
  const latest = useRef(load);
  latest.current = load;

  useEffect(() => { history.current = new Map(); void load(); }, [load]);

  useEffect(() => {
    if (!enabled || !supabase) return;
    const client = supabase;
    let settle: number | undefined;
    const channel = client.channel('operations', { config: { private: true } })
      .on('broadcast', { event: 'changed' }, () => {
        window.clearTimeout(settle);
        settle = window.setTimeout(() => void latest.current(true, true), SETTLE_MS);
      })
      .subscribe(status => setLive(status === 'SUBSCRIBED'));
    return () => { window.clearTimeout(settle); setLive(false); void client.removeChannel(channel); };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void latest.current(true); }, live ? LIVE_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, live]);

  return { snapshot, report, loading, refreshing, error, reportError, live, reload: load };
}
