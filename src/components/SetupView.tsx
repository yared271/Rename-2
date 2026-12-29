import { useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, RefreshCw, ShieldAlert } from 'lucide-react';
import type { BotSettings, BotStatusResponse } from '../types.ts';

interface SetupViewProps {
  status: BotStatusResponse;
  onConnect: (token: string, autoStart: boolean) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onChangeMode: (mode: 'polling' | 'webhook' | 'stopped') => Promise<void>;
  onSyncCommands: () => Promise<void>;
  onUpdateSettings: (patch: Partial<BotSettings>) => Promise<void>;
  busy: boolean;
}

export function SetupView({
  status,
  onConnect,
  onDisconnect,
  onChangeMode,
  onSyncCommands,
  onUpdateSettings,
  busy,
}: SetupViewProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [prefixInput, setPrefixInput] = useState(status.settings.prefix);

  const handleSubmitToken = async (e: FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    await onConnect(tokenInput.trim(), true);
    setTokenInput('');
  };

  const handleSavePrefix = async (e: FormEvent) => {
    e.preventDefault();
    if (!prefixInput.trim()) return;
    await onUpdateSettings({ prefix: prefixInput.trim() });
  };

  return (
    <div className="space-y-6">
      {/* Telegram Bot Connection */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              Telegram Bot Token · የቴሌግራም ቦት ማገናኛ
            </h2>
            <p className="text-sm text-slate-600">
              Your token stays strictly in server memory and is never sent back to the browser or
              written to disk. For automatic reconnect after restarts, save{' '}
              <span className="font-mono text-slate-900">TELEGRAM_BOT_TOKEN</span> in Settings →
              Secrets.
            </p>
          </div>
          {status.connected ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDisconnect()}
              className="px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Disconnect
            </button>
          ) : null}
        </div>

        {status.connected && status.bot ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-slate-200 text-sm">
            <div>
              <p className="text-xs text-slate-500">Connected bot</p>
              <p className="mt-1 font-semibold text-slate-900">{status.bot.firstName}</p>
              <p className="font-mono text-xs text-teal-800">@{status.bot.username}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Active token</p>
              <p className="mt-1 font-mono text-xs text-slate-800">
                {status.maskedToken || 'Configured'}
              </p>
              <p className="text-xs text-slate-500">
                Source: {status.tokenSource === 'env' ? 'Environment secret' : 'Current session'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Bot commands menu</p>
              <p className="mt-1 text-xs font-medium text-slate-900">
                {status.commandsSynced ? 'Synced (/start, /format, /stats, /help)' : 'Not synced yet'}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSyncCommands()}
                className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sync commands now</span>
              </button>
            </div>
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmitToken(e)} className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">
              {status.connected ? 'Replace bot token' : 'Paste Telegram bot token from @BotFather'}
            </span>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="123456789:AA..."
                  autoComplete="off"
                  className="w-full pl-3 pr-10 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={busy || !tokenInput.trim()}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {status.connected ? 'Reconnect bot' : 'Connect & start'}
              </button>
            </div>
          </label>
        </form>

        <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-200/80 rounded-lg text-xs text-amber-900">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p>
            If your bot token was previously pasted into a chat or screenshot, open{' '}
            <span className="font-mono font-semibold">@BotFather</span> on Telegram, run{' '}
            <span className="font-mono">/revoke</span> to issue a fresh token, then paste the new
            token above or into Settings → Secrets.
          </p>
        </div>

        {status.lastError ? (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            Last bot error: {status.lastError}
          </div>
        ) : null}
      </section>

      {/* Delivery mode */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Delivery mode</h2>
          <p className="mt-1 text-sm text-slate-600">
            Fast Long Polling works everywhere right away. Webhook mode pushes updates straight to{' '}
            <span className="font-mono text-slate-800">/api/telegram/webhook</span> with secret
            header verification.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'polling' as const,
                title: 'Long Polling',
                desc: 'Recommended. Fast in-memory updates without public SSL setup.',
              },
              {
                id: 'webhook' as const,
                title: 'Webhook',
                desc: status.appUrlConfigured
                  ? 'Uses your HTTPS APP_URL with secret-verified updates.'
                  : 'Requires a deployed HTTPS APP_URL.',
              },
              {
                id: 'stopped' as const,
                title: 'Paused',
                desc: 'Keeps token connected but stops responding to Telegram updates.',
              },
            ]
          ).map((option) => {
            const active = status.mode === option.id;
            const disabled =
              busy || !status.connected || (option.id === 'webhook' && !status.appUrlConfigured);
            return (
              <button
                key={option.id}
                type="button"
                disabled={disabled}
                onClick={() => void onChangeMode(option.id)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{option.title}</span>
                  {active ? <Check className="w-4 h-4 text-teal-700" /> : null}
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{option.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Renaming & reply preferences */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Bot reply preferences</h2>

        <form onSubmit={(e) => void handleSavePrefix(e)} className="flex flex-col sm:flex-row sm:items-end gap-3 pb-5 border-b border-slate-200">
          <label className="block space-y-1.5 flex-1 max-w-xs">
            <span className="text-xs font-medium text-slate-700">Filename prefix</span>
            <input
              type="text"
              value={prefixInput}
              onChange={(e) => setPrefixInput(e.target.value)}
              maxLength={32}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !prefixInput.trim()}
            className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save prefix
          </button>
        </form>

        <div className="divide-y divide-slate-100">
          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Send &quot;PDF sent successfully!&quot; follow-up message
              </p>
              <p className="text-xs text-slate-500">
                Turn off for fewer chat messages and slightly faster reply flow.
              </p>
            </div>
            <input
              type="checkbox"
              checked={status.settings.sendSuccessMessage}
              onChange={(e) =>
                void onUpdateSettings({ sendSuccessMessage: e.target.checked })
              }
              className="w-4 h-4 accent-teal-700 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Bilingual replies (English + Amharic · አማርኛ)
              </p>
              <p className="text-xs text-slate-500">
                Shows &quot;Your PDF is ready · የእርስዎ PDF ዝግጁ ነው።&quot; under renamed PDFs.
              </p>
            </div>
            <input
              type="checkbox"
              checked={status.settings.bilingualReplies}
              onChange={(e) =>
                void onUpdateSettings({ bilingualReplies: e.target.checked })
              }
              className="w-4 h-4 accent-teal-700 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Show &quot;Your PDF is ready&quot; caption under PDF
              </p>
              <p className="text-xs text-slate-500">
                Off by default so the sent PDF bubble stays clean with no text underneath.
              </p>
            </div>
            <input
              type="checkbox"
              checked={status.settings.includeReadyCaption}
              onChange={(e) =>
                void onUpdateSettings({ includeReadyCaption: e.target.checked })
              }
              className="w-4 h-4 accent-teal-700 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-slate-900">
                Include @bot username in PDF caption
              </p>
              <p className="text-xs text-slate-500">
                Off by default. Turn on to show your bot handle beneath the PDF.
              </p>
            </div>
            <input
              type="checkbox"
              checked={status.settings.includeBotTagInCaption}
              onChange={(e) =>
                void onUpdateSettings({ includeBotTagInCaption: e.target.checked })
              }
              className="w-4 h-4 accent-teal-700 cursor-pointer"
            />
          </label>
        </div>
      </section>
    </div>
  );
}
