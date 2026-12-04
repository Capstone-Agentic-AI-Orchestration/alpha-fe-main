import type { LucideIcon } from 'lucide-react';
import { BarChart3, Globe2, Inbox, ListChecks, Settings2 } from 'lucide-react';

/**
 * The Operations Center's views. They are listed in the left panel, under
 * "Operations Center", and each Operations Center tab remembers which one it
 * shows in its session state.
 *
 * Today is what needs doing now; Reports holds the service levels, projects and
 * trends; Settings holds the targets and which projects are counted.
 */
export type OperationsView = 'today' | 'requests' | 'sites' | 'reports' | 'settings';

/** The tab session key holding the view. */
export const OPERATIONS_VIEW_KEY = 'operations.view';

export const OPERATIONS_VIEWS: ReadonlyArray<{ id: OperationsView; label: string; icon: LucideIcon }> = [
  { id: 'today', label: 'Today', icon: ListChecks },
  { id: 'requests', label: 'Requests', icon: Inbox },
  { id: 'sites', label: 'Live sites & releases', icon: Globe2 },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

/** Views from before Today and Reports, so a tab saved on one opens where it moved. */
const MOVED: Readonly<Record<string, OperationsView>> = { overview: 'today', projects: 'reports', improvement: 'reports', targets: 'settings' };

/** A saved value as a view: a moved view's new place, and Today for anything unknown (an older or damaged tab). */
export function operationsViewOf(value: unknown): OperationsView {
  const id = typeof value === 'string' ? MOVED[value] ?? value : value;
  return OPERATIONS_VIEWS.find(view => view.id === id)?.id ?? 'today';
}
