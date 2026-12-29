import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  FileText,
  HelpCircle,
  Send,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  NAMING_STYLE_OPTIONS,
  SAMPLE_FILENAME,
  formatBytes,
  formatRenamedFilename,
  shouldUseCaptionAsName,
} from '../lib/rename.ts';
import type { BotStatusResponse, NamingStyle, NavItem } from '../types.ts';

interface OverviewViewProps {
  status: BotStatusResponse;
  onChangeDefaultStyle: (style: NamingStyle) => Promise<void>;
  onNavigate: (tab: NavItem['id']) => void;
  busy: boolean;
}

export function OverviewView({
  status,
  onChangeDefaultStyle,
  onNavigate,
  busy,
}: OverviewViewProps) {
  const [previewInput, setPreviewInput] = useState('Bruk Ameha Nigusie.pdf');
  const [previewStyle, setPreviewStyle] = useState<NamingStyle>(status.settings.defaultStyle);
  const [previewCaption, setPreviewCaption] = useState('');
  const [botReplyNote, setBotReplyNote] = useState<string | null>(null);

  const activeStyle = previewStyle;
  const welcomeExample = formatRenamedFilename(
    SAMPLE_FILENAME,
    activeStyle,
    undefined,
    status.settings.prefix
  );
  const effectiveCaption = shouldUseCaptionAsName(previewCaption, false)
    ? previewCaption.trim()
    : undefined;
  const liveOutput = formatRenamedFilename(
    previewInput || SAMPLE_FILENAME,
    activeStyle,
    effectiveCaption,
    status.settings.prefix
  );

  const isLive = status.connected && status.mode !== 'stopped';
  const recentItems = status.history.slice(0, 5);

  const handleStylePick = async (style: NamingStyle) => {
    setPreviewStyle(style);
    setBotReplyNote(null);
    await onChangeDefaultStyle(style);
  };

  return (
    <div className="space-y-8">
      {/* Unconnected prompt banner (flat, hairline border, no thick left bar) */}
      {!status.connected ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 bg-white border border-slate-200 rounded-xl">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900">
              Connect your Telegram bot to start renaming PDFs automatically
            </h2>
            <p className="text-sm text-slate-600">
              Add your token from <span className="font-mono text-slate-800">@BotFather</span> in
              Setup &amp; Token (or set <span className="font-mono text-slate-800">TELEGRAM_BOT_TOKEN</span>{' '}
              in Secrets) to activate instant replies on Telegram.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Connect Bot</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {/* Full-width 4-column KPI strip */}
      <section aria-label="Bot metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">PDFs renamed</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {status.stats.totalConverted}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {status.stats.telegramConverted} Telegram · {status.stats.webConverted} Web
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Average speed</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {status.stats.averageDurationMs > 0 ? `${status.stats.averageDurationMs} ms` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Direct in-memory relay</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total volume</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatBytes(status.stats.totalBytes)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {status.stats.todayConverted} processed today
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Telegram status</p>
          <p
            className={`mt-2 text-2xl font-bold tracking-tight ${
              isLive ? 'text-emerald-700' : status.connected ? 'text-amber-700' : 'text-slate-800'
            }`}
          >
            {isLive ? 'Active' : status.connected ? 'Paused' : 'Offline'}
          </p>
          <p className="mt-1 text-xs text-slate-500 truncate">
            {status.bot ? `@${status.bot.username}` : 'Awaiting bot token'}
          </p>
        </div>
      </section>

      {/* Main 2-column split: Interactive Naming Rules + Live Telegram Chat Preview */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Default naming style · የፋይል ስም አጻጻፍ
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Choose how the bot prepends <span className="font-mono text-slate-900">{status.settings.prefix}</span>{' '}
                to incoming PDFs. Telegram users can also tap inline buttons anytime via{' '}
                <span className="font-mono text-slate-900">/format</span>.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {NAMING_STYLE_OPTIONS.map((option) => {
                const selected = status.settings.defaultStyle === option.id;
                const sample = formatRenamedFilename(
                  SAMPLE_FILENAME,
                  option.id,
                  undefined,
                  status.settings.prefix
                );
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStylePick(option.id)}
                    className={`w-full text-left py-4 px-2 flex items-start justify-between gap-4 transition-colors cursor-pointer ${
                      selected ? 'bg-teal-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                        <span className="font-semibold text-slate-900">{option.label}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-xs text-slate-500">{option.amharicLabel}</span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-teal-800 truncate">{sample}</p>
                      <p className="mt-1 text-xs text-slate-500">{option.description}</p>
                    </div>
                    <span
                      className={`mt-1 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-teal-700 text-white'
                          : 'border border-slate-300 text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">Test PDF filename</span>
                <input
                  type="text"
                  value={previewInput}
                  onChange={(e) => setPreviewInput(e.target.value)}
                  placeholder="Simbo Takilu Tadasa.pdf"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">
                  Optional Telegram caption
                </span>
                <input
                  type="text"
                  value={previewCaption}
                  onChange={(e) => setPreviewCaption(e.target.value)}
                  placeholder="Leave empty to keep original"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-200">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Output filename</p>
              <p className="font-mono text-sm font-semibold text-slate-900 truncate">{liveOutput}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('renamer')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Test with real PDF</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Telegram chat preview matching user screenshot */}
        <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 text-slate-100 flex flex-col">
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-800">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {status.bot?.firstName || 'Convert'}
              </p>
              <p className="text-xs text-slate-400">
                {status.bot ? `@${status.bot.username} · bot` : 'Telegram chat preview'}
              </p>
            </div>
            <Send className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          <div className="flex-1 py-4 space-y-3 text-[13px] leading-relaxed">
            {/* Bot welcome message */}
            <div className="bg-slate-800/90 rounded-lg rounded-tl-sm p-3.5 max-w-[92%] space-y-2">
              <p className="text-slate-100">
                Send me any PDF file and I will prepend &quot;
                <span className="font-mono text-teal-300">{status.settings.prefix}</span>&quot; to
                its filename and send it right back.
              </p>
              <p className="text-slate-300 font-mono text-xs">
                Example: {SAMPLE_FILENAME}
                <br />
                Result: <span className="text-teal-300">{welcomeExample}</span>
              </p>
              <p className="text-xs text-slate-400">
                Tip: You can also attach a caption with a custom name when sending a PDF. Use
                /format or the buttons below to switch naming style.
              </p>
            </div>

            {/* Inline keyboard buttons (interactive!) */}
            <div className="space-y-1.5 max-w-[92%]">
              {NAMING_STYLE_OPTIONS.map((opt) => {
                const isSelected = activeStyle === opt.id;
                const label = formatRenamedFilename(
                  SAMPLE_FILENAME,
                  opt.id,
                  undefined,
                  status.settings.prefix
                );
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleStylePick(opt.id)}
                    className={`w-full py-2 px-3 rounded-md text-xs font-medium text-center transition-colors truncate cursor-pointer ${
                      isSelected
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {isSelected ? `✓ ${label}` : label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() =>
                  setBotReplyNote(
                    `Dashboard: ${status.stats.totalConverted} PDFs · ${
                      status.allowedUsers.length + (status.adminConfigured ? 1 : 0)
                    } approved users · ${status.pendingUsers.length} pending`
                  )
                }
                className="w-full py-2 px-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span>Dashboard · ዳሽቦርድ</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setBotReplyNote('Admin can add users by Telegram ID or forwarded message.')
                  }
                  className="py-2 px-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>Add User · ጨምር</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBotReplyNote('Admin can tap any approved user to remove access immediately.')
                  }
                  className="py-2 px-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserMinus className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  <span>Remove · አስወጣ</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setBotReplyNote(
                      `Stats: ${status.stats.totalConverted} PDFs renamed · ${formatBytes(
                        status.stats.totalBytes
                      )} processed`
                    )
                  }
                  className="py-2 px-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                  <span>Stats · ስታቲስቲክስ</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBotReplyNote(
                      'Send any PDF (or forward it). Add a caption to use a custom filename.'
                    )
                  }
                  className="py-2 px-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Help · እርዳታ</span>
                </button>
              </div>
            </div>

            {botReplyNote ? (
              <div className="bg-slate-800/70 rounded-md px-3 py-2 text-xs text-slate-300 max-w-[92%]">
                {botReplyNote}
              </div>
            ) : null}

            {/* Simulated user incoming PDF */}
            <div className="flex justify-end pt-1">
              <div className="bg-indigo-600/90 rounded-lg rounded-tr-sm p-3 max-w-[85%] space-y-1">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {previewInput || SAMPLE_FILENAME}
                    </p>
                    <p className="text-[11px] text-indigo-100/80 font-mono tabular-nums">1.9 MB PDF</p>
                  </div>
                </div>
                {previewCaption ? (
                  <p className="text-[11px] text-indigo-50 pt-0.5">{previewCaption}</p>
                ) : null}
              </div>
            </div>

            {/* Bot fast returned PDF */}
            <div className="space-y-1.5 max-w-[92%]">
              <div className="bg-slate-800/90 rounded-lg rounded-tl-sm p-3 space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-teal-600 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white font-mono truncate">
                      {liveOutput}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono tabular-nums">1.9 MB PDF</p>
                  </div>
                </div>
                {status.settings.includeReadyCaption ? (
                  <p className="text-[11px] text-slate-300">
                    {status.settings.bilingualReplies
                      ? '✅ Your PDF is ready · የእርስዎ PDF ዝግጁ ነው።'
                      : '✅ Your PDF is ready.'}
                  </p>
                ) : null}
                {status.settings.includeBotTagInCaption && status.bot?.username ? (
                  <p className="text-[11px] text-teal-300">@{status.bot.username}</p>
                ) : null}
              </div>

              {status.settings.sendSuccessMessage ? (
                <div className="inline-block bg-slate-800/90 rounded-lg px-3 py-1.5 text-xs text-slate-100">
                  ✅ PDF sent successfully!
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Compact Users & Access summary */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-slate-900">
              Users &amp; access · ተጠቃሚዎች
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              {status.allowedUsers.length + (status.adminConfigured ? 1 : 0)} approved ·{' '}
              {status.pendingUsers.length} pending ·{' '}
              {status.settings.requireApproval ? 'Admin-only mode ON' : 'Open access'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('users')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Manage users
          </button>
        </div>

        {status.userUsage.length === 0 ? (
          <div className="px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
            <span>
              {status.adminConfigured
                ? 'No PDF activity recorded yet.'
                : 'Set your Admin Telegram ID (or send /claim from Users & Admin) to lock the bot.'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('users')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{status.adminConfigured ? 'Add users' : 'Set up admin'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {status.userUsage.slice(0, 4).map((u) => (
              <div
                key={u.userId}
                className="px-6 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-slate-900 truncate">{u.label}</span>
                  <span className="ml-2 text-slate-400 font-mono">
                    {u.isAdmin ? 'Admin' : u.isApproved ? 'Approved' : 'Removed'}
                  </span>
                </div>
                <span className="font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                  {u.pdfCount} PDFs · {formatBytes(u.totalBytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent conversions table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Recent activity</h2>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            View all history
          </button>
        </div>

        {recentItems.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              No PDFs renamed yet. Send a PDF to your Telegram bot or test one in the browser.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('renamer')}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              Rename first PDF
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
                  <th className="py-2.5 px-6">Renamed PDF</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4 text-right">Size</th>
                  <th className="py-2.5 px-6 text-right">Speed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-6">
                      <p className="font-mono text-xs font-medium text-slate-900 truncate max-w-md">
                        {item.renamedName}
                      </p>
                      <p className="text-xs text-slate-500 truncate max-w-md">
                        From {item.originalName}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.source === 'telegram' ? 'Telegram' : 'Web'} · {item.userLabel}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {formatBytes(item.fileSizeBytes)}
                    </td>
                    <td className="py-3 px-6 text-xs font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {item.durationMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
