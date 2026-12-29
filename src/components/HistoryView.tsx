import { useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { formatBytes } from '../lib/rename.ts';
import type { BotStatusResponse, ConversionSource, NavItem } from '../types.ts';

interface HistoryViewProps {
  status: BotStatusResponse;
  onClearHistory: () => Promise<void>;
  onNavigate: (tab: NavItem['id']) => void;
  busy: boolean;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function styleLabel(style: string): string {
  if (style === 'space') return 'Space';
  if (style === 'prefix_space') return 'Prefix_Orig';
  return 'snake_case';
}

export function HistoryView({ status, onClearHistory, onNavigate, busy }: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | ConversionSource>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return status.history.filter((row) => {
      if (sourceFilter !== 'all' && row.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        row.originalName.toLowerCase().includes(q) ||
        row.renamedName.toLowerCase().includes(q) ||
        row.userLabel.toLowerCase().includes(q)
      );
    });
  }, [status.history, query, sourceFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search filename or Telegram user"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(['all', 'telegram', 'web'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setSourceFilter(filter)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  sourceFilter === filter
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {filter === 'all' ? 'All' : filter === 'telegram' ? 'Telegram' : 'Web'}
              </button>
            ))}
          </div>
        </div>

        {status.history.length > 0 ? (
          confirmClear ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  await onClearHistory();
                  setConfirmClear(false);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap cursor-pointer"
              >
                Confirm clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-50 hover:bg-red-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear history</span>
            </button>
          )
        ) : null}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {status.history.length === 0
                ? 'No conversion history yet'
                : 'No entries match your search'}
            </p>
            <p className="text-xs text-slate-500">
              {status.history.length === 0
                ? 'Every PDF renamed through Telegram or the browser tool will be logged here.'
                : 'Try clearing the search box or switching source filter.'}
            </p>
            {status.history.length === 0 ? (
              <button
                type="button"
                onClick={() => onNavigate('renamer')}
                className="mt-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
              >
                Try PDF Renamer
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium bg-slate-50/60">
                  <th className="py-3 px-6">Output filename</th>
                  <th className="py-3 px-4">Original</th>
                  <th className="py-3 px-4">Style</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4 text-right">Speed</th>
                  <th className="py-3 px-6 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-6 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {item.renamedName}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-[220px] truncate">
                      {item.originalName}
                      {item.usedCustomCaption ? ' · custom caption' : ''}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {styleLabel(item.style)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.source === 'telegram' ? 'Telegram' : 'Web'} · {item.userLabel}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {formatBytes(item.fileSizeBytes)}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {item.durationMs} ms
                    </td>
                    <td className="py-3 px-6 text-xs text-slate-500 text-right tabular-nums whitespace-nowrap">
                      {formatTimestamp(item.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
