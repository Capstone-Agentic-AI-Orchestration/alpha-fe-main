import { FormEvent, useMemo, useState } from 'react';
import { DatePicker } from '@/shared/components/ui/date-picker';
import { useOperationsApi } from './operationsApi';
import { headRow, linkButton, primaryButton, quietButton, row, SectionTitle, StatusText, table, th } from './ui';
import type { Improvement, ImprovementStatus, KpiId, KpiValue, ServiceLevelReport } from '@/shared/types/operations';
import { KpiTrendChart } from './KpiCharts';
import { changeTone, formatDifference, formatKpiValue, formatTarget, gapLabel, targetSourceLabel } from './serviceLevelFormat';

/**
 * Continual Improvement: where each service level is heading (trend and change
 * from last week), where it should be (targets and the gap), and the
 * improvement register — each initiative's metric before and after.
 */

const control = 'rounded-md border border-divider bg-canvas px-2.5 py-1.5 text-[14px] text-content outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/20';
const STATUS_TEXT: Record<ImprovementStatus, string> = { proposed: 'Proposed', in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned' };

interface Props {
  report: ServiceLevelReport;
  canManage: boolean;
  onSaved: () => Promise<void> | void;
  notify: (message: string, detail?: string, tone?: 'success' | 'error') => void;
  /** Opens the Targets view, where every target is edited. */
  onEditTargets?: () => void;
  /** Whether the ITIL codes show beside each metric (the switch is on the overview). */
  showCodes?: boolean;
}

const measuredWeeks = (kpi: KpiValue) => (kpi.series ?? []).filter(point => point.value !== null).length;
/** Weeks of data a metric needs before its trend is drawn: fewer reads as noise. */
const TREND_WEEKS = 4;

/** A metric's name, with its ITIL code when the codes are on. */
function MetricName({ kpi, showCodes }: Readonly<{ kpi: KpiValue; showCodes: boolean }>) {
  return <><span className="text-content">{kpi.label}</span>{showCodes && <> <span className="font-mono text-[12px] text-content-muted">{kpi.code}</span></>}</>;
}

/**
 * One chart per metric with at least four measured weeks; the rest are named on one line until they have a trend.
 * The number beside each chart is the same 30-day value as the overview; the latest week and its change sit under the chart.
 */
function Trends({ kpis, showCodes }: Readonly<{ kpis: KpiValue[]; showCodes: boolean }>) {
  const [asTable, setAsTable] = useState(false);
  const weekly = kpis.filter(kpi => kpi.series);
  const charted = weekly.filter(kpi => measuredWeeks(kpi) >= TREND_WEEKS);
  const waiting = weekly.filter(kpi => measuredWeeks(kpi) < TREND_WEEKS);
  const weeks = weekly[0]?.series ?? [];
  return <section aria-labelledby="trends-heading">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 id="trends-heading" className="text-[16px] font-semibold text-content">Trends</h2>
        <p className="mt-1 text-[12px] text-content-muted">Each metric by week, with its target. The number beside each chart covers the last 30 days; under it, the latest week and its change from the week before.</p>
      </div>
      <button type="button" className={linkButton} onClick={() => setAsTable(value => !value)} aria-pressed={asTable}>
        {asTable ? 'Show as charts' : 'Show as table'}</button>
    </div>
    {asTable ? <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-[14px]">
        <thead><tr className={headRow}>
          <th className={th}>Metric</th>
          {weeks.map(week => <th key={week.from} className={th}>{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(week.from))}</th>)}
          <th className={th}>Target</th>
        </tr></thead>
        <tbody>{weekly.map(kpi => <tr key={kpi.id} className="border-b border-divider last:border-0">
          <td className="py-2 pr-3"><MetricName kpi={kpi} showCodes={showCodes} /></td>
          {kpi.series!.map(point => <td key={point.from} className="py-2 pr-3 tabular-nums text-content-secondary">{formatKpiValue(point.value, kpi.unit)}</td>)}
          <td className="py-2 tabular-nums text-content-secondary">{formatTarget(kpi)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <>
      <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-7 md:grid-cols-2 xl:grid-cols-3">
        {charted.map(kpi => {
          const latest = kpi.series![kpi.series!.length - 1]?.value ?? null;
          return <figure key={kpi.id} className="m-0 space-y-1.5">
            <figcaption className="flex items-baseline justify-between gap-2 text-[14px] font-medium">
              <span><MetricName kpi={kpi} showCodes={showCodes} /></span>
              <span className="whitespace-nowrap tabular-nums text-content">{formatKpiValue(kpi.value, kpi.unit)}
                <span className="ml-1 text-[12px] font-normal text-content-muted">30 days</span></span>
            </figcaption>
            <KpiTrendChart points={kpi.series!} unit={kpi.unit} target={kpi.target} label={kpi.label} />
            <p className="flex flex-wrap items-center justify-between gap-x-3 text-[12px] text-content-muted">
              <span className="inline-flex items-center gap-1.5">{kpi.target !== null && <>
                <svg width="16" height="4" aria-hidden="true"><line x1="0" x2="16" y1="2" y2="2" stroke="rgb(var(--ui-text-muted))" strokeDasharray="4 3" /></svg>
                Target {formatTarget(kpi)}</>}</span>
              {latest !== null && <span className="tabular-nums">Latest week {formatKpiValue(latest, kpi.unit)}
                {kpi.change !== null && <span className={`ml-1 ${changeTone(kpi.change, kpi.direction)}`}>{formatDifference(kpi.change, kpi.unit)}</span>}</span>}
            </p>
          </figure>;
        })}
      </div>
      {!charted.length && <p className="mt-3 text-[14px] text-content-muted">Trends appear once a metric has {TREND_WEEKS} weeks of data. Until then, Service levels has the 30-day numbers.</p>}
      {waiting.length > 0 && <p className="mt-5 text-[12px] text-content-muted">Fewer than {TREND_WEEKS} weeks of data so far: {waiting.map(kpi => kpi.label).join(', ')}.</p>}
    </>}
  </section>;
}

/** Where each metric stands against its target. Targets are edited on the Targets view. */
function Gaps({ kpis, onEditTargets, showCodes }: Readonly<{ kpis: KpiValue[]; onEditTargets?: () => void; showCodes: boolean }>) {
  return <section aria-labelledby="gaps-heading">
    <SectionTitle id="gaps-heading" title="Targets and gaps" description="Where each metric is against where it should be, last 30 days."
      actions={onEditTargets && <button type="button" className={linkButton} onClick={onEditTargets}>Edit targets</button>} />
    <div className="mt-2 overflow-x-auto">
      <table className={`${table} min-w-[560px]`}>
        <thead><tr className={headRow}><th className={th}>Metric</th><th className={th}>Last 30 days</th><th className={th}>Target</th><th className={th}>Gap</th></tr></thead>
        <tbody>{kpis.map(kpi => <tr key={kpi.id} className={`${row} h-10`}>
          <td className="pr-4"><MetricName kpi={kpi} showCodes={showCodes} /></td>
          <td className="pr-4 tabular-nums text-content-secondary">{formatKpiValue(kpi.value, kpi.unit)}</td>
          <td className="pr-4 text-content-secondary">{formatTarget(kpi)}{targetSourceLabel(kpi.targetSource) ? <span className="text-[12px] text-content-muted"> · {targetSourceLabel(kpi.targetSource)}</span> : null}</td>
          <td className={kpi.gap === null ? 'text-content-muted' : kpi.gap <= 0 ? 'text-content-secondary' : 'text-status-danger'}>{kpi.gap === null ? '—' : gapLabel(kpi)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

function Achieved({ value }: Readonly<{ value: boolean | null }>) {
  if (value === null) return <StatusText tone="muted">Not measured</StatusText>;
  return value ? <StatusText tone="success">Target reached</StatusText> : <StatusText tone="danger">Not yet</StatusText>;
}

function Register({ report, canManage, onSaved, notify, showCodes = false }: Readonly<Props>) {
  const api = useOperationsApi();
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
      await api.createImprovement({ title: title.trim(), description: description.trim(), kpi, targetValue: Number(target), owner: owner.trim(), reviewDate: reviewDate || null });
      setTitle(''); setDescription(''); setTarget(''); setOwner(''); setReviewDate('');
    }, 'Improvement logged with its baseline');
  };
  const selected = byId.get(kpi);
  const bound = selected?.direction === 'higher' ? 'at least' : 'at most';
  const valid = title.trim() && owner.trim() && target.trim() && Number.isFinite(Number(target)) && Number(target) >= 0;
  const open = report.improvements.filter(item => item.status === 'proposed' || item.status === 'in_progress');
  const closed = report.improvements.filter(item => item.status === 'completed' || item.status === 'abandoned');
  const impacts = Object.entries(stats.impactByKpi) as Array<[KpiId, number]>;
  const code = (value: string) => (showCodes ? `${value} · ` : '');
  return <section aria-labelledby="register-heading" className="space-y-5">
    <div>
      <h2 id="register-heading" className="text-[16px] font-semibold text-content">Improvement register</h2>
      <p className="mt-1 text-[12px] text-content-muted">Each initiative targets one metric. Its value is recorded when the initiative is logged and again when it is completed.</p>
    </div>
    <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
      <div><dt className="text-[12px] text-content-muted">{code('M12')}In progress / proposed</dt>
        <dd className="text-[22px] font-semibold tabular-nums text-content">{stats.byStatus.in_progress} / {stats.byStatus.proposed}</dd></div>
      <div><dt className="text-[12px] text-content-muted">{code('M12')}Completed / abandoned</dt>
        <dd className="text-[22px] font-semibold tabular-nums text-content">{stats.byStatus.completed} / {stats.byStatus.abandoned}</dd></div>
      <div><dt className="text-[12px] text-content-muted">{code('M13')}Success rate</dt>
        <dd className="text-[22px] font-semibold tabular-nums text-content">{stats.successRate === null ? '—' : `${stats.successRate}%`}</dd></div>
      <div><dt className="text-[12px] text-content-muted">{code('M14')}Mean impact</dt>
        <dd className="space-y-0.5 text-[14px] text-content">{impacts.length ? impacts.map(([id, value]) => {
          const definition = byId.get(id);
          return <div key={id} className={changeTone(value, 'higher')}>{definition?.label ?? id}: {formatDifference(Math.abs(value), definition?.unit ?? 'count').replace(/^[+−±]/, '')} {value >= 0 ? 'better' : 'worse'}</div>;
        }) : <span className="text-[22px] font-semibold text-content">—</span>}</dd></div>
    </dl>

    {[['Open initiatives', open], ['Closed initiatives', closed]].map(([heading, items]) => (items as Improvement[]).length > 0 &&
      <div key={heading as string}>
        <h3 className="text-[14px] font-semibold text-content">{heading as string}</h3>
        <ul className="mt-2 divide-y divide-divider border-y border-divider">
          {(items as Improvement[]).map(item => {
            const definition = byId.get(item.kpi);
            const unit = definition?.unit ?? 'count';
            const after = item.status === 'completed' ? item.outcomeValue : item.currentValue;
            return <li key={item.id} className="grid gap-2 py-3 text-[14px] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_auto] md:items-center">
              <div className="min-w-0">
                <div className="font-medium text-content">{item.title}</div>
                <div className="mt-0.5 text-[12px] text-content-muted">{STATUS_TEXT[item.status]} · {item.owner}
                  {item.reviewDate ? ` · review ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(item.reviewDate))}` : ''}</div>
                {item.description && <p className="mt-1 text-[12px] text-content-secondary">{item.description}</p>}
              </div>
              <div className="text-[12px] text-content-secondary">
                <div>{showCodes && definition ? `${definition.code} ` : ''}{definition?.label ?? item.kpi}</div>
                <div className="tabular-nums">{formatKpiValue(item.baselineValue, unit)} → {formatKpiValue(after, unit)}
                  <span className="text-content-muted"> · target {formatKpiValue(item.targetValue, unit)}</span></div>
                <div className="mt-0.5"><Achieved value={item.achieved} /></div>
              </div>
              {canManage && (item.status === 'proposed' || item.status === 'in_progress') ? <div className="flex flex-wrap gap-1.5">
                {item.status === 'proposed' && <button type="button" disabled={saving} className={quietButton}
                  onClick={() => void run(() => api.updateImprovement(item.id, { status: 'in_progress' }), 'Improvement started')}>Start</button>}
                <button type="button" disabled={saving} className={quietButton}
                  onClick={() => void run(() => api.updateImprovement(item.id, { status: 'completed' }), 'Improvement completed; outcome recorded')}>Complete</button>
                <button type="button" disabled={saving} className={`${quietButton} text-content-muted`}
                  onClick={() => void run(() => api.updateImprovement(item.id, { status: 'abandoned' }), 'Improvement abandoned')}>Abandon</button>
              </div> : <span />}
            </li>;
          })}
        </ul>
      </div>)}
    {!report.improvements.length && <p className="text-[14px] text-content-muted">No initiatives yet. Log one against a metric that is below its target.</p>}

    {canManage && <form onSubmit={add} className="space-y-3 border-t border-divider pt-5">
      <h3 className="text-[14px] font-semibold text-content">Log an initiative</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1.5 text-[12px] text-content-secondary">Title
          <input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} className={control}
            placeholder="e.g. Reply to urgent requests from the phone app" /></label>
        <label className="grid gap-1.5 text-[12px] text-content-secondary">Owner
          <input required maxLength={200} value={owner} onChange={event => setOwner(event.target.value)} className={control} placeholder="Who leads it" /></label>
        <label className="grid gap-1.5 text-[12px] text-content-secondary">Metric it should move
          <select value={kpi} onChange={event => setKpi(event.target.value as KpiId)} className={control}>
            {kpis.map(item => <option key={item.id} value={item.id}>{showCodes ? `${item.code} ` : ''}{item.label}</option>)}
          </select></label>
        <label className="grid gap-1.5 text-[12px] text-content-secondary">Target value{selected ? ` (${bound}; now ${formatKpiValue(selected.value, selected.unit)})` : ''}
          <input required type="number" min={0} step="any" value={target} onChange={event => setTarget(event.target.value)} className={control} /></label>
        <label className="grid gap-1.5 text-[12px] text-content-secondary md:col-span-2">What will change (optional)
          <textarea maxLength={4000} rows={2} value={description} onChange={event => setDescription(event.target.value)} className={control} /></label>
        <label className="grid gap-1.5 text-[12px] text-content-secondary">Review date (optional)
          <DatePicker aria-label="Review date" className="w-full" buttonClassName={`${control} h-9 w-full justify-start text-left font-normal`}
            value={reviewDate} onChange={setReviewDate} /></label>
      </div>
      <button type="submit" disabled={saving || !valid} className={primaryButton}>
        {saving ? 'Saving…' : 'Log initiative'}</button>
    </form>}
  </section>;
}

export function ImprovementPanel(props: Readonly<Props>) {
  return <div className="space-y-10">
    <Trends kpis={props.report.kpis} showCodes={props.showCodes ?? false} />
    <Gaps kpis={props.report.kpis} onEditTargets={props.onEditTargets} showCodes={props.showCodes ?? false} />
    <Register {...props} />
  </div>;
}
