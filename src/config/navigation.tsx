import React from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard, PenLine, FileText, MessageSquare, Activity,
  CheckSquare, FolderKanban, Rocket, Bot, BarChart3, BookOpen, Settings,
  Inbox, Users, BellRing, Mail
} from 'lucide-react';

import { NavigationTab, UserRole } from '@/shared/types';
import { AI_NAV_TABS, CHAT_TAB_ENABLED, aiFeaturesEnabled } from './features';
import { isDesktop } from '@/shared/desktop';

/**
 * Every fact about a navigation destination, in one place.
 *
 * This existed four times over and had already drifted. `ALL_TABS` in App.tsx
 * held titles, subtitles and icons but was missing `portal` and `intake`
 * entirely — the two views a client lands on. `NAV_META` in Sidebar.tsx held a
 * second set of labels, a second set of icons and the grouping. Two `switch`
 * statements in App.tsx mapped a tab to an icon and a title a third and fourth
 * time. `deployments` reads "CI/CD Platform" in one and "Deployments" in
 * another depending on which one you happen to be looking at.
 *
 * Four copies of a table is four chances to add a view and forget one — which
 * is exactly what happened to `portal` and `intake`. Everything below is
 * derived from this array, so a new destination is one entry.
 *
 * ## Why sections, not the old `group`
 *
 * The three groups (`primary`/`workspace`/`configure`) put eleven items in one
 * bucket. Sections come from the UI-Refactor prototype's `navigationSchema`,
 * which is the one genuinely good idea in that export: the grouping matches how
 * someone thinks about the work rather than how the code was organised.
 */

export type SectionId =
  | 'attention'
  | 'build'
  | 'portal'
  | 'my_work'
  | 'requests'
  | 'projects'
  | 'clients'
  | 'delivery'
  | 'communication'
  | 'collaboration'
  | 'documents'
  | 'automation'
  | 'resources'
  | 'operations'
  | 'insights'
  | 'workspace'
  | 'administration'
  | 'settings';

export interface NavSection {
  id: SectionId;
  label: string;
  labels?: Partial<Record<UserRole, string>>;
}

/**
 * The complete hierarchy is intentionally role-aware. A client should not see
 * an empty internal section, while a developer needs a clear split between
 * assigned work, automation, resources, and communication.
 */
export const NAV_SECTIONS: NavSection[] = [
  { id: 'attention', label: 'Needs your attention' },
  { id: 'build', label: 'Build' },
  { id: 'portal', label: 'Portal', labels: { pm: 'Overview', admin: 'Overview' } },
  { id: 'my_work', label: 'My Work' },
  { id: 'requests', label: 'Requests', labels: { pm: 'Intake' } },
  { id: 'projects', label: 'Projects' },
  { id: 'clients', label: 'Clients' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'communication', label: 'Communication' },
  { id: 'collaboration', label: 'Collaboration' },
  { id: 'documents', label: 'Documents' },
  { id: 'automation', label: 'Automation' },
  { id: 'resources', label: 'Resources' },
  { id: 'operations', label: 'Operations', labels: { admin: 'Operations Center' } },
  { id: 'insights', label: 'Insights' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'administration', label: 'Administration' },
  { id: 'settings', label: 'Settings' }
];

const ROLE_SECTION_ORDER: Record<UserRole, SectionId[]> = {
  client: ['portal', 'requests', 'communication', 'documents', 'settings'],
  dev: ['attention', 'build', 'my_work', 'automation', 'resources', 'communication', 'insights', 'settings'],
  // The PM sees the people and projects first, with incoming inquiries and project requests grouped separately.
  pm: ['attention', 'build', 'portal', 'clients', 'projects', 'requests', 'delivery', 'collaboration', 'automation', 'resources', 'operations', 'insights', 'workspace'],
  // The admin's work is the Operations Center, so its views lead the menu.
  admin: ['operations', 'attention', 'build', 'portal', 'delivery', 'collaboration', 'automation', 'resources', 'insights', 'administration']
};

export interface NavItem {
  id: NavigationTab;
  /** Sidebar label — short, because it sits in a 240px column. */
  label: string;
  /**
   * What a client sees instead.
   *
   * Same destination, named the way that reader recognises it: a client has
   * "Messages", not an "Agent Chat Canvas". Was scattered as `clientLabel` in
   * the sidebar and a `role === 'client' ? … : …` ternary in App.tsx.
   */
  clientLabel?: string;
  /** Tab-strip title — longer, because a tab has room and needs to be unique. */
  title: string;
  /** One line under the title in the tab bar. */
  subtitle: string;
  section: SectionId;
  /** Override the hierarchy for a persona without duplicating the item. */
  sectionByRole?: Partial<Record<UserRole, SectionId>>;
  /** Reader-friendly labels for the same destination. */
  labels?: Partial<Record<UserRole, string>>;
  /**
   * False for a screen other screens open but the menus do not list: the sidebar, the
   * new-tab picker and search leave it out, while roles that can reach it still open it.
   */
  inMenus?: false;
  /**
   * The sidebar's current three-way grouping.
   *
   * Kept alongside `section` so single-sourcing the table changes no pixels.
   * `section` is the finer grouping the sidebar moves to next; when it does,
   * this field and the old three-label markup go together.
   */
  group: 'primary' | 'workspace' | 'configure';
  /**
   * The Lucide component, not a rendered element.
   *
   * The tab strip draws these at `w-3.5` and the sidebar at `w-4`. Storing a
   * finished element would force one size on both, which is why the icon table
   * was duplicated between them in the first place.
   */
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'portal', label: 'Overview', labels: { client: 'My Projects' }, title: 'Overview', subtitle: 'Your requests, progress, and project status', group: 'primary', section: 'portal', icon: LayoutDashboard },
  // Chat is where developers, project managers and admins build with Alpha and the
  // agents, in the desktop app only (AI_NAV_TABS). Clients talk to the team in the portal.
  { id: 'chat', label: 'Chat', clientLabel: 'Messages', title: 'Agent Chat Canvas', subtitle: 'Plan and build with Alpha and your agents', group: 'primary', section: 'build', sectionByRole: { client: 'communication' }, icon: MessageSquare },

  { id: 'intake', label: 'New request', title: 'New Request', subtitle: 'Describe what you need in plain language', group: 'primary', section: 'requests', icon: PenLine },

  // Inquiries is where new prospects and project proposals are answered. With the Inbox archived it is
  // the menu's way in again; Clients still opens a client's own proposals there.
  { id: 'inquiries', label: 'Inquiries', title: 'Inquiries', subtitle: 'Review requests that have not yet become a client project', group: 'workspace', section: 'requests', icon: Inbox },
  { id: 'clients', label: 'Clients', title: 'Clients', subtitle: 'Clients, their projects and requests', group: 'workspace', section: 'clients', icon: Users },
  { id: 'issues', label: 'Tasks', labels: { pm: 'All Tasks', admin: 'All Tasks' }, title: 'Tasks', subtitle: 'Assigned work across your projects', group: 'workspace', section: 'my_work', sectionByRole: { pm: 'projects', admin: 'projects' }, icon: CheckSquare },
  { id: 'projects', label: 'Projects', labels: { dev: 'Projects', pm: 'All Projects', admin: 'All Projects' }, title: 'Projects & Milestones', subtitle: 'Project roadmap & deliverable progress', group: 'workspace', section: 'my_work', sectionByRole: { pm: 'projects', admin: 'projects' }, icon: FolderKanban },

  { id: 'agents', label: 'Agents', labels: { dev: 'Agent Directory' }, title: 'Agent Studio', subtitle: 'Manage personas, models, and autonomy', group: 'configure', section: 'resources', icon: Bot },
  { id: 'skills', label: 'Skills', labels: { pm: 'Integrations', admin: 'Integrations' }, title: 'System Skills & MCP', subtitle: 'Tool registry, bash, browser, & MCP', group: 'configure', section: 'resources', sectionByRole: { pm: 'operations', admin: 'administration' }, icon: BookOpen },

  // The sidebar lists its views (features/operations/operationsViews.ts) under an "Operations Center" heading.
  { id: 'operations', label: 'Operations Center', title: 'Operations Center', subtitle: 'Service levels, client requests, projects and live sites', group: 'workspace', section: 'operations', icon: Activity },

  { id: 'settings', label: 'Settings', labels: { admin: 'Workspace Settings' }, title: 'Workspace Settings', subtitle: 'Preferences, keys, and autonomy governance', group: 'configure', section: 'settings', sectionByRole: { pm: 'workspace', admin: 'administration' }, icon: Settings }
];

/**
 * Reversible archive: keep the destination metadata and view implementation
 * available while removing archived pages from active menus and the tab picker.
 * Restore it by moving this entry back into NAV_ITEMS and re-adding it to the
 * desired roles in ROLE_NAV_ALL.
 */
export const ARCHIVED_NAV_ITEMS: NavItem[] = [
  { id: 'inbox', label: 'Inbox', title: 'Inbox', subtitle: 'Everything clients and prospects have asked for', group: 'workspace', section: 'requests', icon: Mail },
  { id: 'attention', label: 'Needs your attention', title: 'Needs your attention', subtitle: 'Everything waiting on you, across projects', group: 'primary', section: 'attention', icon: BellRing },
  { id: 'documents', label: 'Specifications', labels: { client: 'Shared Documents' }, title: 'Specifications', subtitle: 'Requirement documents & acceptance criteria', group: 'workspace', section: 'communication', sectionByRole: { client: 'documents' }, icon: FileText },
  { id: 'deployments', label: 'CI/CD Platform', labels: { dev: 'CI/CD & Deployments', pm: 'Deployments', admin: 'Deployments' }, title: 'CI/CD Platform', subtitle: 'Release pipelines & preview builds', group: 'workspace', section: 'my_work', sectionByRole: { pm: 'operations', admin: 'operations' }, icon: Rocket },
  // Delivery Health (agent run statistics and AI usage): the Operations Center is the admin's view.
  { id: 'analytics', label: 'Analytics', labels: { admin: 'Delivery Health' }, title: 'Operational Analytics', subtitle: 'Run health, delivery activity, and performance', group: 'workspace', section: 'insights', icon: BarChart3 }
];

const BY_ID = new Map(NAV_ITEMS.map(item => [item.id, item]));

/** The entry for a destination. Throws on an unknown id — see the assertion below. */
export function navItem(id: NavigationTab): NavItem {
  const item = BY_ID.get(id);
  if (!item) throw new Error(`No navigation entry for "${id}"`);
  return item;
}

/** The label this reader recognises. */
export const navLabel = (id: NavigationTab, role: UserRole): string => {
  const item = BY_ID.get(id);
  if (!item) return id;
  return item.labels?.[role] ?? (role === 'client' && item.clientLabel ? item.clientLabel : item.label);
};

export const navTitle = (id: NavigationTab): string => BY_ID.get(id)?.title ?? id;
export const navSubtitle = (id: NavigationTab): string => BY_ID.get(id)?.subtitle ?? '';
/** Rendered at the caller's size, because the two call sites differ. */
export function navIcon(id: NavigationTab, className = 'w-4 h-4'): React.ReactNode {
  const Icon = BY_ID.get(id)?.icon;
  return Icon ? <Icon className={className} /> : null;
}

/**
 * Which destinations each role may reach.
 *
 * Order matters — it is the order of the sidebar and decides the landing view,
 * so it is written out rather than derived from NAV_ITEMS.
 *
 * This is *navigation* only. What someone may **do** once they arrive is the
 * `Capability` union in AppContext, which is deliberately separate: hiding a
 * tab is not a permission, and a role that can open Analytics is not
 * necessarily one that can change workspace settings.
 */
const ROLE_NAV_ALL: Record<UserRole, NavigationTab[]> = {
  client: ['portal', 'intake', 'settings'],
  dev: ['issues', 'projects', 'agents', 'skills', 'chat', 'settings'],
  // Client work starts with the client and project conversation; inquiries remain separate pre-project intake.
  pm: [
    'clients', 'inquiries', 'projects', 'issues',
    'chat', 'agents', 'skills', 'settings'
  ],
  // Admins oversee service levels across workspaces; tasks and projects are worked on by PMs and developers.
  admin: ['operations', 'chat', 'agents', 'skills', 'settings']
};

/**
 * What each role may actually reach in a given runtime: ROLE_NAV_ALL without
 * the AI destinations for a role whose AI features are off there
 * (`config/features.ts`). Filtering here also stops saved tabs and deep links
 * from opening them.
 */
export function roleNav(desktopApp: boolean): Record<UserRole, NavigationTab[]> {
  return Object.fromEntries(
    (Object.entries(ROLE_NAV_ALL) as Array<[UserRole, NavigationTab[]]>).map(([role, tabs]) => [
      role,
      (aiFeaturesEnabled(role, desktopApp) ? tabs : tabs.filter(tab => !AI_NAV_TABS.includes(tab)))
        // The board owns builds while the Chat tab is off; the view itself is kept.
        .filter(tab => CHAT_TAB_ENABLED || tab !== 'chat')
    ])
  ) as Record<UserRole, NavigationTab[]>;
}

/** The running app's navigation: desktop or hosted is fixed for the life of the page. */
export const ROLE_NAV: Record<UserRole, NavigationTab[]> = roleNav(isDesktop);
const NAV_BY_RUNTIME = { desktop: roleNav(true), web: roleNav(false) };
const navFor = (desktopApp: boolean) => desktopApp === isDesktop ? ROLE_NAV : NAV_BY_RUNTIME[desktopApp ? 'desktop' : 'web'];

/** The view a role lands on, and falls back to when it opens one it may not. */
export const landingTab = (role: UserRole, desktopApp: boolean = isDesktop): NavigationTab => navFor(desktopApp)[role][0];

/** Whether menus list this destination (see NavItem.inMenus). */
export const listedInMenus = (item: NavItem): boolean => item.inMenus !== false;

/** A role's destinations, grouped for the sidebar, empty sections dropped. */
export function sectionsFor(role: UserRole, desktopApp: boolean = isDesktop): Array<{ section: NavSection; items: NavItem[] }> {
  const allowed = new Set(navFor(desktopApp)[role]);
  const byId = new Map(NAV_SECTIONS.map(section => [section.id, section]));
  return ROLE_SECTION_ORDER[role]
    .map(sectionId => {
      const section = byId.get(sectionId);
      if (!section) return null;
      return {
        section: { ...section, label: section.labels?.[role] ?? section.label },
        items: NAV_ITEMS.filter(item =>
          allowed.has(item.id) && listedInMenus(item) && (item.sectionByRole?.[role] ?? item.section) === sectionId
        )
      };
    })
    .filter((group): group is { section: NavSection; items: NavItem[] } => Boolean(group))
    .filter(group => group.items.length > 0);
}

/**
 * Catch at module load what would otherwise be invisible.
 *
 * The sidebar is the only route to most views, so a destination missing from
 * NAV_ITEMS — or reachable by a role but absent from the table — hides a whole
 * feature, silently, and only for that role. Exactly the class of bug nobody
 * finds until a demo.
 *
 * Development only: a shipped build should not refuse to start over a menu.
 */
if (import.meta.env.DEV) {
  const known = new Set(NAV_ITEMS.map(i => i.id));

  for (const [role, tabs] of Object.entries(ROLE_NAV)) {
    for (const tab of tabs) {
      if (!known.has(tab)) {
        console.error(`[navigation] role "${role}" can reach "${tab}", which has no entry in NAV_ITEMS.`);
      }
    }
  }

  const sectionIds = new Set(NAV_SECTIONS.map(s => s.id));
  for (const item of NAV_ITEMS) {
    if (!sectionIds.has(item.section)) {
      console.error(`[navigation] "${item.id}" is in section "${item.section}", which is not in NAV_SECTIONS.`);
    }
  }

  // An entry no role can reach is dead weight, and usually a forgotten ROLE_NAV edit.
  // Reachable in either runtime: a desktop-only destination is not dead on the web.
  const reachable = new Set([...Object.values(NAV_BY_RUNTIME.desktop), ...Object.values(NAV_BY_RUNTIME.web)].flat());
  for (const item of NAV_ITEMS) {
    if (!reachable.has(item.id)) {
      console.warn(`[navigation] "${item.id}" is defined but no role can reach it.`);
    }
  }
}
