import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Flag, ListChecks, Minus, Monitor, PanelRightClose, PanelRightOpen, Plus } from 'lucide-react';
import './pmTickets.css';

/**
 * The PM's scrollable side panel beside a project conversation.
 * Ticket context comes first, followed by the project stage and preview. The
 * whole panel folds to a slim strip so the conversation can take the width.
 */

const RAIL_STORAGE = 'alpha.pm.rail.';

/** Whether a folding card is open, remembered on this device; open the first time unless told otherwise. */
export function usePmRailCollapsible(id: string, initiallyOpen = true): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(() => {
    try {
      const saved = window.localStorage.getItem(RAIL_STORAGE + id);
      return saved === null ? initiallyOpen : saved === '1';
    } catch { return initiallyOpen; }
  });
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    try { window.localStorage.setItem(RAIL_STORAGE + id, next ? '1' : '0'); } catch { /* Storage can be unavailable; the choice lasts for this page. */ }
  }, [id]);
  return [open, setOpen];
}

/** A card in the panel: an icon and a title, then its content. */
export function PmRailCard({ icon, title, aside, children, label, section }: Readonly<{
  icon: ReactNode; title: ReactNode; aside?: ReactNode; children?: ReactNode; label?: string;
  /** Names the card so the folded panel's shortcuts can scroll to it. */
  section?: string;
}>) {
  return <section className="pm-rail-card" aria-label={label} data-rail-section={section}>
    <h2 className="pm-rail-card__head">
      <span className="pm-rail-card__icon" aria-hidden="true">{icon}</span>
      <span className="pm-rail-card__title">{title}</span>
      {aside}
    </h2>
    {children}
  </section>;
}

/** A card the PM can fold away; its title is the toggle. */
export function PmCollapsibleRailCard({ id, icon, title, aside, children, initiallyOpen = true, nested = false, section }: Readonly<{
  id: string; icon: ReactNode; title: ReactNode; aside?: ReactNode; children: ReactNode; initiallyOpen?: boolean; nested?: boolean;
  section?: string;
}>) {
  const [open, setOpen] = usePmRailCollapsible(id, initiallyOpen);
  const bodyId = useId();
  const [mounted, setMounted] = useState(open);
  const Heading = nested ? 'h3' : 'h2';
  return <section className={'pm-rail-card is-collapsible' + (open ? ' is-open' : '') + (nested ? ' is-nested' : '')} data-rail-section={section}>
    <Heading className="pm-rail-card__head">
      <button type="button" className="pm-rail-card__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => { if (!open) setMounted(true); setOpen(!open); }}>
        <span className="pm-rail-card__icon" aria-hidden="true">{icon}</span>
        <span className="pm-rail-card__title">{title}</span>
        {aside}
        {nested ? <ChevronDown size={14} aria-hidden="true" className="pm-rail-card__chevron" />
          : open ? <Minus size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
      </button>
    </Heading>
    <div id={bodyId} hidden={!open} className="pm-rail-card__body">{mounted && children}</div>
  </section>;
}

export interface PmConversationRailProps {
  projectName: string;
  /** The stage card: its title (the stage's name) and its body, or null when the project has no stage yet. */
  stage?: { title: string; prompt?: string | null; content: ReactNode } | null;
  /** Whether a preview is shared with the client; undefined hides the card. */
  previewShared?: boolean;
  ticketsTitle: string;
  tickets: ReactNode;
  selected?: ReactNode;
  /** Folded to a slim strip, giving the conversation the room. */
  collapsed?: boolean;
  /** Fold or unfold the panel; without it the panel can't be folded. */
  onCollapsedChange?: (collapsed: boolean) => void;
}

/** Tickets first, followed by project-level context. */
export function PmConversationRail({ projectName, stage, previewShared, ticketsTitle, tickets, selected, collapsed = false,
  onCollapsedChange }: Readonly<PmConversationRailProps>) {
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  // After folding or unfolding, keep the keyboard on the button that undoes it.
  useEffect(() => { if (toggled.current) toggleRef.current?.focus({ preventScroll: true }); }, [collapsed]);
  const fold = (next: boolean, section?: string) => {
    toggled.current = true;
    onCollapsedChange?.(next);
    if (section) window.requestAnimationFrame(() =>
      document.getElementById(panelId)?.querySelector(`[data-rail-section="${section}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  const label = `Project tickets and details for ${projectName}`;
  if (collapsed && onCollapsedChange) return <aside className="pm-rail is-collapsed" aria-label={label}>
    <button ref={toggleRef} type="button" className="pm-rail-toggle" aria-expanded="false" title="Show panel" onClick={() => fold(false)}>
      <PanelRightOpen size={16} aria-hidden="true" /><span className="pm-rail-toggle__text">Show tickets and details</span>
    </button>
    <div className="pm-rail-strip" role="group" aria-label="Open the panel at">
      <button type="button" className="pm-rail-toggle" title={ticketsTitle} aria-label={ticketsTitle} onClick={() => fold(false, 'tickets')}>
        <ListChecks size={16} aria-hidden="true" /></button>
      {stage && <button type="button" className="pm-rail-toggle" title={stage.title} aria-label={stage.title} onClick={() => fold(false, 'stage')}>
        <Flag size={16} aria-hidden="true" /></button>}
      {previewShared !== undefined && <button type="button" className="pm-rail-toggle" title="Preview" aria-label="Preview" onClick={() => fold(false, 'preview')}>
        <Monitor size={16} aria-hidden="true" /></button>}
    </div>
  </aside>;
  return <aside id={panelId} className="pm-rail" aria-label={label}>
    <section className="pm-rail-tickets" aria-label="Tickets" data-rail-section="tickets">
      <div className="pm-rail-tickets__head">
        <h2 className="pm-rail-card__head">
          <ListChecks size={16} className="pm-rail-card__icon" aria-hidden="true" />
          <span>{ticketsTitle}</span>
        </h2>
        {onCollapsedChange && <button ref={toggleRef} type="button" className="pm-rail-toggle" aria-expanded="true" aria-controls={panelId}
          aria-label="Hide panel" title="Hide panel" onClick={() => fold(true)}><PanelRightClose size={16} aria-hidden="true" /></button>}
      </div>
      {tickets}
    </section>
    {selected}
    {stage && <PmCollapsibleRailCard id="stage" icon={<Flag size={16} />} title={stage.title} section="stage">
      {stage.prompt && <p className="pm-rail-note is-attention">{stage.prompt}</p>}
      {stage.content}
    </PmCollapsibleRailCard>}
    {previewShared !== undefined && <PmRailCard icon={<Monitor size={16} />} title="Preview" section="preview"
      aside={<span className={'pm-rail-pill' + (previewShared ? ' is-success' : '')}>{previewShared ? 'Shared' : 'Not shared'}</span>}>
      <p className="pm-rail-note">{previewShared
        ? 'The client can try the latest version you shared, beside this conversation.'
        : 'Nothing shared yet. Once you share a version, the client sees it beside this conversation.'}</p>
    </PmRailCard>}
  </aside>;
}
