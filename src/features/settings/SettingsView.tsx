import React, { useEffect, useState } from 'react';
import { useApp, useTabSessionState } from '@/app/AppContext';
import { 
  Key, 
  Server, 
  Save, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  Layers,
  Shield,
  Plug,
  Users,
  RefreshCw
} from 'lucide-react';
import { AgentAutonomyLevel } from '@/shared/types';
import { desktop, isDesktop, type UpdateCheck } from '@/shared/desktop';
import { aiFeaturesEnabled } from '@/config/features';
import { GitHubConnectionPanel } from './GitHubConnectionPanel';
import { McpServersPanel } from './McpServersPanel';
import { WorkspaceAccessPanel } from './WorkspaceAccessPanel';
import { ProjectFoldersPanel } from './ProjectFoldersPanel';
import { AppearancePanel } from './AppearancePanel';
import { ProvidersPanel } from './ProvidersPanel';

type SettingsSection = 'general' | 'appearance' | 'members' | 'project_access' | 'integrations' | 'keys' | 'providers' | 'runtimes' | 'autonomy';

export const SettingsView: React.FC<{ defaultSection?: SettingsSection }> = ({ defaultSection = 'general' }) => {
  const { settings, updateSettings, role, can, activeWorkspaceId, activeWorkspace } = useApp();
  const canManageSettings = can('manage_settings');
  const canManageAutonomySettings = can('manage_agents');
  const canManageMcp = can('manage_mcp');
  const [requestedTab, setActiveTab] = useTabSessionState<SettingsSection>('settings.section', defaultSection);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (requestedTab === 'runtimes') setActiveTab('providers');
  }, [requestedTab, setActiveTab]);

  const [formData, setFormData] = useState({
    workspaceName: settings.workspaceName,
    workspaceSlug: settings.workspaceSlug,
    localRuntimeUrl: settings.localRuntimeUrl,
    defaultAutonomy: settings.defaultAutonomy,
    enableAutoTriage: settings.enableAutoTriage,
    notificationsEnabled: settings.notificationsEnabled,
    telemetryEnabled: settings.telemetryEnabled,
    maxParallelAgentRuns: settings.maxParallelAgentRuns,
    apiKeys: { ...settings.apiKeys }
  });

  const toggleShowKey = (provider: string) => {
    setShowKeys(prev => ({ ...prev, [provider]: !prev[provider] }));
  };

  /** The Windows installer uses automatic updates; unsigned Mac builds use DMGs. */
  const [updateCheck, setUpdateCheck] = useState<UpdateCheck | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [appVersion, setAppVersion] = useState('');

  useEffect(() => {
    // Asked for once, from the main process: the renderer is served over HTTP
    // in both builds and cannot read package.json out of the asar.
    void desktop?.appVersion?.().then(setAppVersion).catch(() => undefined);
  }, []);

  const checkForUpdates = async () => {
    if (!desktop?.checkForUpdates) return;
    setUpdateChecking(true);
    try {
      setUpdateCheck(await desktop.checkForUpdates());
    } catch (err) {
      setUpdateCheck({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setUpdateChecking(false);
    }
  };

  const updateMessage = (check: UpdateCheck): string => {
    switch (check.status) {
      case 'current': return `Alpha ${check.version ?? ''} is the newest release.`.replace('  ', ' ');
      case 'available': return `${check.version ? `Alpha ${check.version}` : 'A new Alpha release'} is available. It will install the next time Alpha starts.`;
      case 'downloading': return `Alpha ${check.version ?? 'update'} is downloading. It will install the next time Alpha starts.`;
      case 'unsupported': return check.reason;
      case 'error': return `Could not check: ${check.message}`;
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(formData);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  // Secrets and agent governance belong to whoever administers the workspace.
  // A client's settings are their own profile and how they want to be contacted.
  const allTabs = [
    { id: 'appearance', label: 'Appearance', icon: <Eye className="w-4 h-4" />, roles: ['client', 'dev', 'pm', 'admin'] },
    { id: 'general', label: 'Workspace General', icon: <Layers className="w-4 h-4" />, roles: ['client', 'dev', 'pm', 'admin'] },
    // Developers see the team too: knowing your colleagues is not privileged,
    // and the panel shows them the list without the controls.
    { id: 'members', label: 'Members & Roles', icon: <Users className="w-4 h-4" />, roles: ['dev', 'pm', 'admin'] },
    { id: 'project_access', label: 'Project Access', icon: <Shield className="w-4 h-4" />, roles: ['pm', 'admin'] },
    // Connecting GitHub is per-person and per-machine, so anyone who ships
    // code needs it — not just whoever administers the workspace.
    { id: 'integrations', label: 'Connected Accounts', icon: <Plug className="w-4 h-4 text-emerald-400" />, roles: ['dev', 'pm', 'admin'] },
    { id: 'keys', label: 'API Keys Vault', icon: <Key className="w-4 h-4 text-amber-400" />, roles: ['admin'] },
    { id: 'providers', label: 'Providers', icon: <Server className="w-4 h-4 text-content-secondary" />, roles: ['dev'], ai: true },
    { id: 'autonomy', label: 'Autonomy Governance', icon: <Shield className="w-4 h-4 text-indigo-400" />, roles: ['pm', 'admin'], ai: true },
  ];
  // AI sections follow config/features.ts: a hosted PM has no agents to govern.
  const tabs = allTabs.filter(t => t.roles.includes(role) && (!t.ai || aiFeaturesEnabled(role)));

  // A tab this role may not open resolves to the first one it can, derived
  // rather than stored so no render-time state write is needed.
  const normalizedRequestedTab = requestedTab === 'runtimes' ? 'providers' : requestedTab;
  const activeTab = tabs.some(t => t.id === normalizedRequestedTab)
    ? normalizedRequestedTab
    : (tabs[0]?.id as typeof requestedTab);
  const isAccessTab = activeTab === 'members' || activeTab === 'project_access';
  const canEditActiveSettings = activeTab === 'providers'
    ? canManageSettings
    : activeTab === 'autonomy'
      ? canManageAutonomySettings
      : canManageSettings;

  return (
    <div className="h-full flex flex-col md:flex-row overflow-hidden bg-background">
      {/* Settings Navigation Sidebar */}
      <div className="w-full md:w-64 bg-surface/50 border-r border-divider p-4 space-y-1 flex-shrink-0">
        <div className="text-xs font-bold uppercase tracking-wider text-content px-3 py-2 mb-2">
          {/* Settings belong to the workspace picked in the sidebar, not to every workspace the Operations Center covers. */}
          {activeWorkspace ? `Settings · ${activeWorkspace.name}` : 'Settings'}
        </div>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
              activeTab === tab.id
                ? 'bg-action text-on-action shadow-glow-brand font-semibold'
                : 'text-content-secondary hover:text-content hover:bg-surface-high'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Settings Content Area */}
      <div className="min-w-0 flex-1 space-y-5 overflow-y-auto p-6 md:p-7">
        <div className="flex items-center justify-between border-b border-divider pb-4">
          <div>
            <h2 className="text-lg font-bold text-content capitalize">
              {tabs.find(t => t.id === activeTab)?.label}
            </h2>
            <p className="text-xs text-content-secondary mt-0.5">
              {activeTab === 'appearance' ? 'Personal appearance for this device. No workspace administration permission is required.' : activeTab === 'providers' ? 'Manage the AI runtimes and provider accounts available on this desktop.' : 'Configure system parameters and preferences for your Alpha workspace.'}
            </p>
          </div>

          {savedSuccess && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-medium animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Saved!</span>
            </div>
          )}
        </div>

        {activeTab === 'appearance' ? <AppearancePanel /> : isAccessTab ? (
          <WorkspaceAccessPanel key={activeWorkspaceId ?? 'none'} mode={activeTab === 'members' ? 'members' : 'project_access'} />
        ) : (
        <form onSubmit={handleSave} className="space-y-5">
          {/* General Tab */}
          {activeTab === 'general' && (
            <div className="space-y-4 rounded-2xl border border-divider bg-surface/50 p-5">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-content-secondary uppercase tracking-wider mb-1">Workspace Name</label>
                  <input
                    type="text"
                    value={formData.workspaceName}
                    disabled={!canManageSettings}
                    onChange={(e) => setFormData({ ...formData, workspaceName: e.target.value })}
                    className="w-full bg-surface-raised border border-control rounded-lg px-3.5 py-2 text-sm text-content focus:outline-none focus:border-focus"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-content-secondary uppercase tracking-wider mb-1">Workspace Slug</label>
                  <input
                    type="text"
                    value={formData.workspaceSlug}
                    disabled={!canManageSettings}
                    onChange={(e) => setFormData({ ...formData, workspaceSlug: e.target.value })}
                    className="w-full bg-surface-raised border border-control rounded-lg px-3.5 py-2 text-sm text-content font-mono text-xs focus:outline-none focus:border-focus"
                  />
                </div>

                <div className="pt-2">
                  <label className="block text-xs font-semibold text-content-secondary uppercase tracking-wider mb-1">Max Parallel Agent Runs</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={formData.maxParallelAgentRuns}
                    disabled={!canManageSettings}
                    onChange={(e) => setFormData({ ...formData, maxParallelAgentRuns: parseInt(e.target.value) || 4 })}
                    className="w-32 bg-surface-raised border border-control rounded-lg px-3 py-1.5 text-xs text-content font-mono focus:outline-none focus:border-focus"
                  />
                </div>

                {/* Updates, on the desktop only. The web app has no version to
                    update -- Vercel serves whatever main last built -- so a
                    version number and an update button would both be fiction
                    in a browser tab. */}
                {isDesktop && (
                  <div className="pt-4 border-t border-divider">
                    <div className="mb-4"><ProjectFoldersPanel /></div>
                    <div className="p-4 rounded-xl bg-well border border-divider space-y-3">
                      <div>
                        <div className="text-xs font-semibold text-content flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                          Alpha Desktop
                        </div>
                        <div className="text-[11px] font-mono text-content-secondary mt-0.5">
                          {appVersion ? `Version ${appVersion}` : 'Reading version…'} · local daemon
                        </div>
                      </div>

                      <p className="text-[11px] text-content-secondary leading-relaxed">
                        {desktop?.platform === 'darwin'
                          ? 'macOS updates are manual while this app is unsigned. Download the latest DMG, quit Alpha, and replace the app in Applications.'
                          : 'Alpha checks for updates before opening your workspace. Available updates install automatically; updates found while Alpha is open wait until the next launch.'}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {desktop?.platform === 'darwin' ? (
                          <a
                            href="https://github.com/Capstone-Agentic-AI-Orchestration/alpha-desktop/releases/latest"
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised hover:bg-surface-high text-xs text-content font-medium transition-colors"
                          >
                            Download latest DMG
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={checkForUpdates}
                            disabled={updateChecking}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-raised hover:bg-surface-high text-xs text-content font-medium transition-colors disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
                            {updateChecking ? 'Checking…' : 'Check for updates'}
                          </button>
                        )}
                        {updateCheck && (
                          <span className={`text-[11px] ${updateCheck.status === 'error' ? 'text-amber-300' : 'text-content-secondary'}`}>
                            {updateMessage(updateCheck)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Connected Accounts: external wiring, per machine. GitHub is an
              account Alpha signs into; MCP servers are tools it may spawn.
              Both are 'what this machine can reach', so they share a tab. */}
          {activeTab === 'integrations' && (
            <div className="space-y-8">
              <GitHubConnectionPanel />
              {/* MCP servers live on this computer, so only the desktop app can manage them. */}
              {canManageMcp && isDesktop && (
                <div className="border-t border-divider pt-6">
                  <McpServersPanel />
                </div>
              )}
            </div>
          )}

          {activeTab === 'keys' && (
            <div className="p-6 rounded-2xl bg-surface/50 border border-divider space-y-4">
              <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/20 rounded-lg px-3 py-2 leading-relaxed">
                Stored as plain text in this browser&apos;s local storage — not encrypted.
                Prefer signing into a local CLI (see Connected Accounts) so no key is
                held here at all.
              </p>

              <div className="space-y-3">
                {[
                  { id: 'anthropic', label: 'Anthropic Claude API Key', placeholder: 'sk-ant-api03-...' },
                  { id: 'openai', label: 'OpenAI API Key', placeholder: 'sk-proj-...' },
                  { id: 'gemini', label: 'Google Gemini API Key', placeholder: 'AIzaSy...' },
                  { id: 'groq', label: 'Groq Cloud API Key', placeholder: 'gsk_...' },
                  { id: 'huggingface', label: 'Hugging Face Token', placeholder: 'hf_...' },
                ].map((k) => (
                  <div key={k.id} className="relative">
                    <label className="block text-xs font-semibold text-content-secondary mb-1">{k.label}</label>
                    <div className="relative flex items-center">
                      <input
                        type={showKeys[k.id] ? 'text' : 'password'}
                        value={(formData.apiKeys as any)[k.id] || ''}
                        disabled={!canManageSettings}
                        onChange={(e) => setFormData({
                          ...formData,
                          apiKeys: { ...formData.apiKeys, [k.id]: e.target.value }
                        })}
                        placeholder={k.placeholder}
                        className="w-full bg-surface-raised border border-control rounded-lg pl-3.5 pr-10 py-2 text-xs font-mono text-content focus:outline-none focus:border-focus"
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(k.id)}
                        className="absolute right-3 text-content-secondary hover:text-content p-0.5"
                      >
                        {showKeys[k.id] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Providers and local runtimes */}
          {activeTab === 'providers' && (
            <ProvidersPanel />
          )}

          {/* Autonomy Governance Tab */}
          {activeTab === 'autonomy' && (
            <div className="p-6 rounded-2xl bg-surface/50 border border-divider space-y-4">
              <div>
                <label className="block text-xs font-semibold text-content-secondary uppercase tracking-wider mb-1.5">Default Agent Autonomy Tier</label>
                <select
                  value={formData.defaultAutonomy}
                  disabled={!canManageAutonomySettings}
                  onChange={(e) => setFormData({ ...formData, defaultAutonomy: e.target.value as AgentAutonomyLevel })}
                  className="w-full bg-surface-raised border border-control rounded-lg px-3 py-2 text-xs text-content focus:outline-none focus:border-focus"
                >
                  <option value="Supervised">Supervised (Human Step-by-Step Confirmation)</option>
                  <option value="Semi-Autonomous (Requires Approval)">Semi-Autonomous (Requires Approval for Merging)</option>
                  <option value="Full Autonomy">Full Autonomy (Autonomous Commit & Deploy)</option>
                </select>
              </div>

              <div className="space-y-3 pt-2">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.enableAutoTriage}
                    disabled={!canManageAutonomySettings}
                    onChange={(e) => setFormData({ ...formData, enableAutoTriage: e.target.checked })}
                    className="accent-brand-500 rounded"
                  />
                  <span className="text-xs text-gray-200">
                    Enable <b>AI Auto-Triage</b> for newly queued issues
                  </span>
                </label>

                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.telemetryEnabled}
                    disabled={!canManageAutonomySettings}
                    onChange={(e) => setFormData({ ...formData, telemetryEnabled: e.target.checked })}
                    className="accent-brand-500 rounded"
                  />
                  <span className="text-xs text-gray-200">
                    Collect local inference latency and run telemetry for operational analytics
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* Save Button */}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={!canEditActiveSettings}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-action hover:bg-action-hover text-on-action font-medium text-xs shadow-glow-brand transition-all"
            >
              <Save className="w-4 h-4" />
              <span>Save Preferences</span>
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
};
