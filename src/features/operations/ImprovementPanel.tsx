import { FormEvent, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleDashed, XCircle } from 'lucide-react';
import { DatePicker } from '@/shared/components/ui/date-picker';
import { apiService } from '@/shared/services/apiService';
import type { Improvement, ImprovementStatus, KpiId, KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import { KpiTrendChart } from './KpiCharts';
import { changeTone, formatDifference, formatKpiValue, formatTarget, gapLabel } from './serviceLevelFormat';

/**
 * Continual Improvement: where each service level is heading (trend and change
 * from last week), where it should be (targets and the gap), and the
 * improvement register — each initiative's metric before and after.
 */

const control = 'rounded-lg border border-divider bg-canvas px-3 py-2 text-xs text-content outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/20';
const STATUS_TEXT: Record<ImprovementStatus, string> = { proposed: 'Proposed', in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned' };

interface Props {
  report: ServiceLevelReport;
  canManage: boolean;
  onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
}

function Trends({ kpis }: Readonly<{ kpis: KpiValue[] }>) {
  const [asTable, setAsTable] = useState(false);
  const charted = kpis.filter(kpi => kpi.series);
  const weeks = charted[0]?.series ?? [];
  return <section aria-labelledby="trends-heading">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 id="trends-heading" className="text-sm font-semibold text-content">Trends</h2>
        <p className="mt-1 text-[11px] text-content-muted">Each metric by week, with its target. The change compares the latest week with the one before.</p>
      </div>
      <button type="button" className="text-[11px] text-link hover:underline" onClick={() => setAsTable(value => !value)} aria-pressed={asTable}>
        {asTable ? 'Show as charts' : 'Show as table'}</button>
    </div>
    {asTable ? <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-xs">
        <thead className="text-[10.5px] text-content-muted"><tr className="border-b border-divider">
          <th className="py-2 pr-3 font-medium">Metric</th>
          {weeks.map(week => <th key={week.from} className="py-2 pr-3 font-medium">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(week.from))}</th>)}
          <th className="py-2 font-medium">Target</th>
        </tr></thead>
        <tbody>{charted.map(kpi => <tr key={kpi.id} className="border-b border-divider last:border-0">
          <td className="py-2 pr-3 text-content">{kpi.code} {kpi.label}</td>
          {kpi.series!.map(point => <td key={point.from} className="py-2 pr-3 tabular-nums text-content-secondary">{formatKpiValue(point.value, kpi.unit)}</td>)}
          <td className="py-2 tabular-nums text-content-secondary">{formatTarget(kpi)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-7 md:grid-cols-2 xl:grid-cols-3">
      {charted.map(kpi => <figure key={kpi.id} className="m-0 space-y-1.5">
        <figcaption className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-medium text-content">{kpi.label} <span className="font-mono text-[10px] text-content-muted">{kpi.code}</span></span>
          <span className="text-[11px] tabular-nums">
            <span className="text-content">{formatKpiValue(kpi.series![kpi.series!.length - 1]?.value ?? null, kpi.unit)}</span>
            {kpi.change !== null && <span className={`ml-1.5 ${changeTone(kpi.change, kpi.direction)}`}>{formatDifference(kpi.change, kpi.unit)}</span>}
          </span>
        </figcaption>
        <KpiTrendChart points={kpi.series!} unit={kpi.unit} target={kpi.target} label={kpi.label} />
        {kpi.target !== null && <p className="flex items-center gap-1.5 text-[10.5px] text-content-muted">
          <svg width="16" height="4" aria-hidden="true"><line x1="0" x2="16" y1="2" y2="2" stroke="rgb(var(--ui-text-muted))" strokeDasharray="4 3" /></svg>
          Target {formatTarget(kpi)}</p>}
      </figure>)}
    </div>}
  </section>;
}

function Targets({ kpis, canManage, onSaved, notify }: Readonly<{ kpis: KpiValue[] } & Pick<Props, 'canManage' | 'onSaved' | 'notify'>>) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setDrafts(Object.fromEntries(kpis.map(kpi => [kpi.id, kpi.targetSource === 'set' && kpi.target !== null ? String(kpi.target) : ''])));
  }, [kpis]);
  const changed = kpis.filter(kpi => (drafts[kpi.id] ?? '') !== (kpi.targetSource === 'set' && kpi.target !== null ? String(kpi.target) : ''));
  const save = async () => {
    setSaving(true);
    try {
      await apiService.setKpiTargets(changed.map(kpi => ({ kpi: kpi.id, value: drafts[kpi.id]?.trim() ? Number(drafts[kpi.id]) : null })));
      await onSaved();
      notify('Targets saved', undefined, 'success');
    } catch (cause) { notify('Targets were not saved', cause instanceof Error ? cause.message : String(cause), 'error'); }
    finally { setSaving(false); }
  };
  return <section aria-labelledby="targets-heading">
    <h2 id="targets-heading" className="text-sm font-semibold text-content">Targets and gaps</h2>
    <p className="mt-1 text-[11px] text-content-muted">Where each metric should be, for every workspace. Leave a target empty to use the agreed or default value shown.</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead className="text-[10.5px] text-content-muted"><tr className="border-b border-divider">
          <th className="py-2 pr-3 font-medium">Metric</th><th className="py-2 pr-3 font-medium">Last 30 days</th>
          <th className="py-2 pr-3 font-medium">Target in use</th><th className="py-2 pr-3 font-medium">Gap</th><th className="py-2 font-medium">Set a target</th>
        </tr></thead>
        <tbody>{kpis.map(kpi => <tr key={kpi.id} className="border-b border-divider last:border-0">
          <td className="py-2 pr-3 text-content">{kpi.code} {kpi.label}</td>
          <td className="py-2 pr-3 tabular-nums text-content-secondary">{formatKpiValue(kpi.value, kpi.unit)}</td>
          <td className="py-2 pr-3 text-content-secondary">{formatTarget(kpi)}{kpi.targetSource && kpi.targetSource !== 'set' ? ` (${kpi.targetSource})` : ''}</td>
          <td className={`py-2 pr-3 ${kpi.gap === null ? 'text-content-muted' : kpi.gap <= 0 ? 'text-status-success' : 'text-status-danger'}`}>
            {kpi.gap === null ? '—' : gapLabel(kpi)}</td>
          <td className="py-2">
            <input type="number" min={0} step="any" inputMode="decimal" value={drafts[kpi.id] ?? ''} disabled={!canManage || saving}
              aria-label={`Target for ${kpi.label}`} placeholder={kpi.target === null ? 'None' : String(kpi.target)}
              onChange={event => setDrafts(current => ({ ...current, [kpi.id]: event.target.value }))} className={`${control} w-28 py-1.5`} />
          </td>
        </tr>)}</tbody>
      </table>
    </div>
    {canManage && <button type="button" onClick={() => void save()} disabled={saving || !changed.length}
      className="mt-3 rounded-lg bg-action px-3 py-2 text-xs font-medium text-white hover:bg-action-hover disabled:opacity-50">
      {saving ? 'Saving…' : `Save ${changed.length || ''} target${changed.length === 1 ? '' : 's'}`.replace('  ', ' ')}</button>}
  </section>;
}

function Achieved({ value }: Readonly<{ value: boolean | null }>) {
  if (value === null) return <span className="inline-flex items-center gap-1 text-content-muted"><CircleDashed className="h-3.5 w-3.5" />Not measured</span>;
  return value
    ? <span className="inline-flex items-center gap-1 text-status-success"><CheckCircle2 className="h-3.5 w-3.5" />Target reached</span>
    : <span className="inline-flex items-center gap-1 text-status-danger"><XCircle className="h-3.5 w-3.5" />Not yet</span>;
}

function Register({ report, canManage, onSaved, notify }: Readonly<Props>) {
  const kpis = report.kpis;
  const byId = useMemo(() => new Map(kpis.map(kpi => [kpi.id, kpi])), [kpis]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kpi, setKpi] = useState<KpiId>('response_compliance');
  const [target, setTarget] = useState('');
  const [owner, setOwner] = useState('');
  const [reviewDate, setReviewDate] = useState('');
  const [saving, setSaving] = useState(false);
  const stats = report.improvementStats;
  const run = async (work: () => Promise<unknown>, success: string) => {
    setSaving(true);
    try { await work(); await onSaved(); notify(success, undefined, 'success'); }
    catch (cause) { notify('The improvement was not saved', cause instanceof Error ? cause.message : String(cause), 'error'); }
    finally { setSaving(false); }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await apiService.createImprovement({ title: title.trim(), description: description.trim(), kpi, targetValue: Number(target), owner: owner.trim(), reviewDate: reviewDate || null });
      setTitle(''); setDescription(''); setTarget(''); setOwner(''); setReviewDate('');
    }, 'Improvement logged with its baseline');
  };
  const selected = byId.get(kpi);
  const valid = title.trim() && owner.trim() && target.trim() && Number.isFinite(Number(target)) && Number(target) >= 0;
  const open = report.improvements.filter(item => item.status === 'proposed' || item.status === 'in_progress');
  const closed = report.improvements.filter(item => item.status === 'completed' || item.status === 'abandoned');
  const impacts = Object.entries(stats.impactByKpi) as Array<[KpiId, number]>;
  return <section aria-labelledby="register-heading" className="space-y-5">
    <div>
      <h2 id="register-heading" className="text-sm font-semibold text-content">Improvement register</h2>
      <p className="mt-1 text-[11px] text-content-muted">Each initiative targets one metric. Its value is recorded when the initiative is logged and again when it is completed.</p>
    </div>
    <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
      <div><dt className="text-[11px] text-content-muted">M12 · In progress / proposed</dt>
        <dd className="text-xl font-semibold tabular-nums text-content">{stats.byStatus.in_progress} / {stats.byStatus.proposed}</dd></div>
      <div><dt className="text-[11px] text-content-muted">M12 · Completed / abandoned</dt>
        <dd className="text-xl font-semibold tabular-nums text-content">{stats.byStatus.completed} / {stats.byStatus.abandoned}</dd></div>
      <div><dt className="text-[11px] text-content-muted">M13 · Success rate</dt>
        <dd className="text-xl font-semibold tabular-nums text-content">{stats.successRate === null ? '—' : `${stats.successRate}%`}</dd></div>
      <div><dt className="text-[11px] text-content-muted">M14 · Mean impact</dt>
        <dd className="space-y-0.5 text-xs text-content">{impacts.length ? impacts.map(([id, value]) => {
          const definition = byId.get(id);
          return <div key={id} className={changeTone(value, 'higher')}>{definition?.label ?? id}: {formatDifference(Math.abs(value), definition?.unit ?? 'count').replace(/^[+−±]/, '')} {value >= 0 ? 'better' : 'worse'}</div>;
        }) : <span className="text-xl font-semibold text-content">—</span>}</dd></div>
    </dl>

    {[['Open initiatives', open], ['Closed initiatives', closed]].map(([heading, items]) => (items as Improvement[]).length > 0 &&
      <div key={heading as string}>
        <h3 className="text-xs font-semibold text-content">{heading as string}</h3>
        <ul className="mt-2 divide-y divide-divider border-y border-divider">
          {(items as Improvement[]).map(item => {
            const definition = byId.get(item.kpi);
            const unit = definition?.unit ?? 'count';
            const after = item.status === 'completed' ? item.outcomeValue : item.currentValue;
            return <li key={item.id} className="grid gap-2 py-3 text-xs md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_auto] md:items-center">
              <div className="min-w-0">
                <div className="font-medium text-content">{item.title}</div>
                <div className="mt-0.5 text-[11px] text-content-muted">{STATUS_TEXT[item.status]} · {item.owner}
                  {item.reviewDate ? ` · review ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(item.reviewDate))}` : ''}</div>
                {item.description && <p className="mt-1 text-[11px] text-content-secondary">{item.description}</p>}
              </div>
              <div className="text-[11px] text-content-secondary">
                <div>{definition?.code} {definition?.label ?? item.kpi}</div>
                <div className="tabular-nums">{formatKpiValue(item.baselineValue, unit)} → {formatKpiValue(after, unit)}
                  <span className="text-content-muted"> · target {formatKpiValue(item.targetValue, unit)}</span></div>
                <div className="mt-0.5"><Achieved value={item.achieved} /></div>
              </div>
              {canManage && (item.status === 'proposed' || item.status === 'in_progress') ? <div className="flex flex-wrap gap-1.5">
                {item.status === 'proposed' && <button type="button" disabled={saving} className={`${control} py-1.5`}
                  onClick={() => void run(() => apiService.updateImprovement(item.id, { status: 'in_progress' }), 'Improvement started')}>Start</button>}
                <button type="button" disabled={saving} className={`${control} py-1.5`}
                  onClick={() => void run(() => apiService.updateImprovement(item.id, { status: 'completed' }), 'Improvement completed; outcome recorded')}>Complete</button>
                <button type="button" disabled={saving} className={`${control} py-1.5 text-content-muted`}
                  onClick={() => void run(() => apiService.updateImprovement(item.id, { status: 'abandoned' }), 'Improvement abandoned')}>Abandon</button>
              </div> : <span />}
            </li>;
          })}
        </ul>
      </div>)}
    {!report.improvements.length && <p className="text-xs text-content-muted">No initiatives yet. Log one against a metric that is below its target.</p>}

    {canManage && <form onSubmit={add} className="space-y-3 border-t border-divider pt-5">
      <h3 className="text-xs font-semibold text-content">Log an initiative</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1.5 text-[11px] text-content-secondary">Title
          <input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} className={control}
            placeholder="e.g. Reply to urgent requests from the phone app" /></label>
        <label className="grid gap-1.5 text-[11px] text-content-secondary">Owner
          <input required maxLength={200} value={owner} onChange={event => setOwner(event.target.value)} className={control} placeholder="Who leads it" /></label>
        <label className="grid gap-1.5 text-[11px] text-content-secondary">Metric it should move
          <select value={kpi} onChange={event => setKpi(event.target.value as KpiId)} className={control}>
            {kpis.map(item => <option key={item.id} value={item.id}>{item.code} {item.label}</option>)}
          </select></label>
        <label className="grid gap-1.5 text-[11px] text-content-secondary">Target value{selected ? ` (${selected.direction === 'higher' ? 'at least' : 'at most'}; now ${formatKpiValue(selected.value, selected.unit)})` : ''}
          <input required type="number" min={0} step="any" value={target} onChange={event => setTarget(event.target.value)} className={control} /></label>
        <label className="grid gap-1.5 text-[11px] text-content-secondary md:col-span-2">What will change (optional)
          <textarea maxLength={4000} rows={2} value={description} onChange={event => setDescription(event.target.value)} className={control} /></label>
        <label className="grid gap-1.5 text-[11px] text-content-secondary">Review date (optional)
          <DatePicker aria-label="Review date" className="w-full" buttonClassName={`${control} h-9 w-full justify-start text-left font-normal`}
            value={reviewDate} onChange={setReviewDate} /></label>
      </div>
      <button type="submit" disabled={saving || !valid} className="rounded-lg bg-action px-3 py-2 text-xs font-medium text-white hover:bg-action-hover disabled:opacity-50">
        {saving ? 'Saving…' : 'Log initiative'}</button>
    </form>}
  </section>;
}

export function ImprovementPanel(props: Readonly<Props>) {
  return <div className="space-y-10">
    <Trends kpis={props.report.kpis} />
    <Targets kpis={props.report.kpis} canManage={props.canManage} onSaved={props.onSaved} notify={props.notify} />
    <Register {...props} />
  </div>;
}
