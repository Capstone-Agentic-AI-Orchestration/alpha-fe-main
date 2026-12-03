import type { LucideIcon } from 'lucide-react';
import { DollarSign, FolderKanban, Globe2, Inbox, LayoutDashboard, Target, TrendingUp } from 'lucide-react';

/**
 * The Operations Center's views. They are listed in the left panel, under
 * "Operations Center", and each Operations Center tab remembers which one it
 * shows in its session state.
 */
export type OperationsView = 'overview' | 'requests' | 'projects' | 'sites' | 'improvement' | 'costs' | 'targets';

/** The tab session key holding the view. */
export const OPERATIONS_VIEW_KEY = 'operations.view';

export const OPERATIONS_VIEWS: ReadonlyArray<{ id: OperationsView; label: string; icon: LucideIcon }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'requests', label: 'Requests', icon: Inbox },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'sites', label: 'Live sites & releases', icon: Globe2 },
  { id: 'improvement', label: 'Improvement', icon: TrendingUp },
  { id: 'costs', label: 'Costs', icon: DollarSign },
  { id: 'targets', label: 'Targets', icon: Target },
];

/** A saved value as a view, falling back to the overview for anything unknown (an older or damaged tab). */
export function operationsViewOf(value: unknown): OperationsView {
  return OPERATIONS_VIEWS.find(view => view.id === value)?.id ?? 'overview';
}
