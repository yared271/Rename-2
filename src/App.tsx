import { useCallback, useEffect, useState } from 'react';
import { Menu, Pause, Play } from 'lucide-react';
import {
  addAllowedUser,
  changeBotMode,
  clearBotHistory,
  connectBot,
  disconnectBot,
  dismissPendingUser,
  fetchBotStatus,
  logWebConversion,
  removeAllowedUser,
  syncBotCommands,
  updateAdminConfig,
  updateBotSettings,
} from './lib/api.ts';
import { NAV_ITEMS, Sidebar } from './components/Sidebar.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { UsersView } from './components/UsersView.tsx';
import { RenamerView } from './components/RenamerView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { SetupView } from './components/SetupView.tsx';
import type { BotSettings, BotStatusResponse, NamingStyle, NavItem } from './types.ts';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavItem['id']>('overview');
  const [status, setStatus] = useState<BotStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadStatus = useCallback(async (silent = false) => {
    try {
      const next = await fetchBotStatus();
      setStatus(next);
      setLoadError(null);
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : 'Unable to reach bot server.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const interval = setInterval(() => {
      void loadStatus(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [loadStatus]);

  const runAction = async (
    action: () => Promise<BotStatusResponse>,
    successMessage?: string
  ) => {
    setBusy(true);
    try {
      const next = await action();
      setStatus(next);
      if (successMessage) notify(successMessage, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = (token: string, autoStart: boolean) =>
    runAction(() => connectBot(token, autoStart), 'Telegram bot connected and running.');

  const handleDisconnect = () =>
    runAction(() => disconnectBot(), 'Bot disconnected and token cleared from memory.');

  const handleChangeMode = (mode: 'polling' | 'webhook' | 'stopped') =>
    runAction(
      () => changeBotMode(mode),
      mode === 'polling'
        ? 'Fast long polling started.'
        : mode === 'webhook'
          ? 'Webhook registered with Telegram.'
          : 'Bot paused.'
    );

  const handleSyncCommands = () =>
    runAction(() => syncBotCommands(), 'Telegram command menu updated.');

  const handleUpdateSettings = (patch: Partial<BotSettings>) =>
    runAction(() => updateBotSettings(patch), 'Settings saved.');

  const handleChangeDefaultStyle = (style: NamingStyle) =>
    runAction(() => updateBotSettings({ defaultStyle: style }), 'Default naming style updated.');

  const handleClearHistory = () =>
    runAction(() => clearBotHistory(), 'Conversion history cleared.');

  const handleUpdateAdminConfig = (patch: {
    adminUserId?: string | null;
    requireApproval?: boolean;
  }) => runAction(() => updateAdminConfig(patch), 'Admin access settings saved.');

  const handleAddUser = (userId: string, label?: string) =>
    runAction(() => addAllowedUser(userId, label), 'User approved.');

  const handleRemoveUser = (userId: string) =>
    runAction(() => removeAllowedUser(userId), 'User removed.');

  const handleDismissPending = (userId: string) =>
    runAction(() => dismissPendingUser(userId), 'Request dismissed.');

  const handleLogWebConversion = async (payload: {
    originalName: string;
    customCaption?: string;
    style: NamingStyle;
    fileSizeBytes: number;
    durationMs: number;
  }) => {
    try {
      const res = await logWebConversion(payload);
      setStatus(res.status);
    } catch {
      // Non-fatal; browser download already succeeded
    }
  };

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const isLive = Boolean(status?.connected && status.mode !== 'stopped');

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        status={status}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="md:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">eFayda Bot</span>
              <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {status?.connected ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleChangeMode(isLive ? 'stopped' : 'polling')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isLive
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    : 'bg-teal-700 hover:bg-teal-800 text-white'
                }`}
              >
                {isLive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isLive ? 'Pause Bot' : 'Start Bot'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('setup')}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Connect Bot
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8">
          {loading ? (
            <div className="space-y-6" aria-busy="true">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : loadError || !status ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <h2 className="text-base font-semibold text-slate-900">
                Could not load bot status
              </h2>
              <p className="text-sm text-slate-600">{loadError || 'Server did not respond.'}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadStatus();
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : activeTab === 'overview' ? (
            <OverviewView
              status={status}
              onChangeDefaultStyle={handleChangeDefaultStyle}
              onNavigate={setActiveTab}
              busy={busy}
            />
          ) : activeTab === 'users' ? (
            <UsersView
              status={status}
              busy={busy}
              onUpdateAdminConfig={handleUpdateAdminConfig}
              onAddUser={handleAddUser}
              onRemoveUser={handleRemoveUser}
              onDismissPending={handleDismissPending}
              onNotify={notify}
            />
          ) : activeTab === 'renamer' ? (
            <RenamerView
              status={status}
              onLogConversion={handleLogWebConversion}
              onNotify={notify}
            />
          ) : activeTab === 'history' ? (
            <HistoryView
              status={status}
              onClearHistory={handleClearHistory}
              onNavigate={setActiveTab}
              busy={busy}
            />
          ) : (
            <SetupView
              status={status}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
              onChangeMode={handleChangeMode}
              onSyncCommands={handleSyncCommands}
              onUpdateSettings={handleUpdateSettings}
              busy={busy}
            />
          )}
        </main>
      </div>

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-lg text-sm font-medium border shadow-sm transition-opacity ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-slate-900 border-slate-800 text-white'
          }`}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
