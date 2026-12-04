import { useState, type ReactNode } from 'react';
import { Info, RefreshCw } from 'lucide-react';
import { loadFromStorage, saveToStorage } from '@/shared/lib/storage';

/**
 * The Operations Center's shared pieces, so every view reads the same way
 * (DESIGN.md): a status is a dot and a word, a table header is plain muted
 * text, sections are separated by space and hairlines rather than boxes.
 *
 * Type scale, in pixels so it reads the same whatever the app's root size:
 * 12px metadata, 14px body and tables, 16px section titles, 20px view title,
 * 28px headline numbers. Views sit in a column at most PAGE_WIDTH wide, so
 * columns stay together on a wide screen.
 */

/** The widest the Operations Center's content grows, centred on wider screens. */
export const pageWidth = 'mx-auto w-full max-w-[1280px]';

export const control = 'h-9 rounded-md border border-divider bg-canvas px-3 text-[14px] text-content outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/20 disabled:opacity-60';
export const primaryButton = 'inline-flex h-9 items-center gap-1.5 rounded-md bg-action px-3.5 text-[14px] font-medium text-action-content transition-colors hover:bg-action-hover disabled:opacity-50';
export const quietButton = 'inline-flex h-9 items-center gap-1.5 rounded-md border border-divider px-3.5 text-[14px] text-content-secondary transition-colors hover:bg-surface-high hover:text-content disabled:opacity-50';
export const linkButton = 'inline-flex items-center gap-1 text-[13px] text-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-sm';

/** A table: header cells are plain muted text over one hairline. */
export const table = 'w-full text-left text-[14px]';
export const headRow = 'h-10 border-b border-divider';
export const th = 'pr-4 font-normal text-content-muted last:pr-0';
export const row = 'border-b border-divider last:border-0';

export type Tone = 'danger' | 'warning' | 'success' | 'muted';
const DOT: Record<Tone, string> = { danger: 'bg-status-danger', warning: 'bg-status-warning', success: 'bg-status-success', muted: 'bg-content-muted' };
const WORD: Record<Tone, string> = { danger: 'text-status-danger', warning: 'text-status-warning', success: 'text-content-secondary', muted: 'text-content-muted' };

export function Dot({ tone }: Readonly<{ tone: Tone }>) {
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} />;
}

const CODES_KEY = 'operations.showCodes';

/**
 * Whether the ITIL codes (M1–M9, S1–S6) show beside each metric. Off by default and remembered on this device.
 * The Operations Center holds it once, so every view follows the switch on the overview.
 */
export function useShowCodes() {
  const [show, setShow] = useState(() => loadFromStorage<boolean>(CODES_KEY, false));
  return [show, () => setShow(value => { saveToStorage(CODES_KEY, !value); return !value; })] as const;
}

/** A status as a coloured dot and a word. Late and due soon keep their colour in the word too, so they stand out in a list. */
export function StatusText({ tone, children, className = '' }: Readonly<{ tone: Tone; children: ReactNode; className?: string }>) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[14px] ${WORD[tone]} ${className}`}><Dot tone={tone} />{children}</span>;
}

/** An explanation kept off the page: an ⓘ that shows it on hover, and reads it to a screen reader. */
export function InfoTip({ text }: Readonly<{ text: string }>) {
  return <span title={text} className="inline-flex shrink-0 cursor-help text-content-muted hover:text-content">
    <Info className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">{text}</span>
  </span>;
}

/** A section's name, with its explanation (when it has one) behind an ⓘ. */
export function SectionTitle({ id, title, info, actions, small = false }: Readonly<{
  id?: string; title: string; info?: string; actions?: ReactNode; small?: boolean;
}>) {
  return <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
    <div className="flex min-w-0 items-center gap-1.5">
      <h2 id={id} className={`${small ? 'text-[14px]' : 'text-[16px]'} font-semibold text-content`}>{title}</h2>
      {info && <InfoTip text={info} />}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
  </div>;
}

/** Tab-style choices with an underline, the same as the app's other view switches. Counts sit beside each label. */
export function Segmented<T extends string>({ label, options, value, onChange }: Readonly<{
  label: string; options: ReadonlyArray<{ id: T; label: string; count?: number; tone?: Tone }>; value: T; onChange: (id: T) => void;
}>) {
  return <div role="group" aria-label={label} className="flex shrink-0 gap-1 overflow-x-auto overflow-y-hidden border-b border-divider">
    {options.map(option => {
      const active = option.id === value;
      const countTone = option.count && option.tone === 'danger' ? 'text-status-danger' : option.count && option.tone === 'warning' ? 'text-status-warning' : 'text-content-muted';
      return <button key={option.id} type="button" aria-pressed={active} onClick={() => onChange(option.id)}
        className={`-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[14px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${active ? 'border-action font-medium text-content' : 'border-transparent text-content-secondary hover:text-content'}`}>
        {option.label}{option.count !== undefined && <>{' '}<span className={`tabular-nums ${countTone}`}>{option.count}</span></>}
      </button>;
    })}
  </div>;
}

/**
 * The view's name on the left; on the right, when it was last updated (with a
 * green dot while changes arrive live), the workspace filter and a refresh button.
 */
export function ViewHeader({ title, live, updated, workspaces, workspace, onWorkspace, refreshing, onRefresh }: Readonly<{
  title: string; live: boolean; updated: string | null;
  workspaces: Array<{ id: string; name: string }>; workspace: string; onWorkspace: (id: string) => void;
  refreshing: boolean; onRefresh: () => void;
}>) {
  return <header className="shrink-0 border-b border-divider bg-canvas px-5 py-4 lg:px-8">
    <div className={`${pageWidth} flex flex-wrap items-center justify-between gap-3`}>
      <h1 className="min-w-0 truncate text-[20px] font-semibold tracking-tight text-content">{title}</h1>
      <div className="flex items-center gap-2">
        {updated && <span className="inline-flex items-center gap-1.5 text-[12px] text-content-muted"
          title={live ? 'Live: changes to requests, tasks, stages and outages appear within seconds.' : 'Refreshes every minute.'}>
          {live && <Dot tone="success" />}Updated {updated}
        </span>}
        {workspaces.length > 1 && <>
          <label className="sr-only" htmlFor="ops-workspace">Workspace</label>
          <select id="ops-workspace" className={control} value={workspace} onChange={event => onWorkspace(event.target.value)}>
            <option value="all">All workspaces</option>
            {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </>}
        <button type="button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh now" title="Refresh now"
          className="grid h-9 w-9 place-items-center rounded-md text-content-muted transition-colors hover:bg-surface-high hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  </header>;
}
