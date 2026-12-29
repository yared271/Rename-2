import { FileOutput, History, LayoutDashboard, Settings, Users, X } from 'lucide-react';
import type { BotStatusResponse, NavItem } from '../types.ts';

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', amharic: 'አጠቃላይ' },
  { id: 'users', label: 'Users & Admin', amharic: 'ተጠቃሚዎች' },
  { id: 'renamer', label: 'Try Renamer', amharic: 'ሙከራ' },
  { id: 'history', label: 'Bot History', amharic: 'ታሪክ' },
  { id: 'setup', label: 'Setup & Token', amharic: 'ማዋቀሪያ' },
];

function NavIcon({ id, active }: { id: NavItem['id']; active: boolean }) {
  const cls = active ? 'w-4 h-4 text-teal-700 shrink-0' : 'w-4 h-4 text-slate-400 shrink-0';
  if (id === 'overview') return <LayoutDashboard className={cls} />;
  if (id === 'users') return <Users className={cls} />;
  if (id === 'renamer') return <FileOutput className={cls} />;
  if (id === 'history') return <History className={cls} />;
  return <Settings className={cls} />;
}

interface SidebarProps {
  activeTab: NavItem['id'];
  onSelect: (tab: NavItem['id']) => void;
  status: BotStatusResponse | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelect,
  status,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const isLive = Boolean(status?.connected && status.mode !== 'stopped');
  const statusText = isLive
    ? status?.mode === 'webhook'
      ? 'Live · Webhook'
      : 'Live · Polling'
    : status?.connected
      ? 'Paused'
      : 'Not connected';

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between h-16 px-5 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            onSelect('overview');
            onCloseMobile();
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          eFayda Bot
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="md:hidden p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-teal-50 text-teal-800 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <NavIcon id={item.id} active={active} />
                <span>{item.label}</span>
              </span>
              <span className={`text-xs tabular-nums ${active ? 'text-teal-700/80' : 'text-slate-400'}`}>
                {item.id === 'users' && (status?.pendingUsers.length ?? 0) > 0
                  ? `${item.amharic} · ${status?.pendingUsers.length}`
                  : item.amharic}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="p-5 border-t border-slate-200 text-xs text-slate-500 space-y-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
              isLive ? 'bg-emerald-600' : status?.connected ? 'bg-amber-500' : 'bg-slate-300'
            }`}
            aria-hidden="true"
          />
          <span className="font-medium text-slate-700 truncate">{statusText}</span>
        </div>
        {status?.bot?.username ? (
          <p className="font-mono text-[11px] text-slate-500 truncate">@{status.bot.username}</p>
        ) : (
          <p className="text-[11px] text-slate-400">Connect token in Setup</p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block w-60 shrink-0 h-screen sticky top-0">{content}</aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <button
            type="button"
            aria-label="Dismiss navigation"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-900/30"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{content}</aside>
        </div>
      ) : null}
    </>
  );
}
