import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Lock, ShieldCheck, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import { formatBytes } from '../lib/rename.ts';
import type { BotStatusResponse } from '../types.ts';

interface UsersViewProps {
  status: BotStatusResponse;
  busy: boolean;
  onUpdateAdminConfig: (patch: {
    adminUserId?: string | null;
    requireApproval?: boolean;
  }) => Promise<void>;
  onAddUser: (userId: string, label?: string) => Promise<void>;
  onRemoveUser: (userId: string) => Promise<void>;
  onDismissPending: (userId: string) => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

function formatShortTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function UsersView({
  status,
  busy,
  onUpdateAdminConfig,
  onAddUser,
  onRemoveUser,
  onDismissPending,
  onNotify,
}: UsersViewProps) {
  const [adminIdInput, setAdminIdInput] = useState(status.settings.adminUserId || '');
  const [newUserId, setNewUserId] = useState('');
  const [newUserLabel, setNewUserLabel] = useState('');
  const [copiedClaim, setCopiedClaim] = useState(false);

  useEffect(() => {
    setAdminIdInput(status.settings.adminUserId || '');
  }, [status.settings.adminUserId]);

  const isEnvAdmin = status.adminIdSource === 'env';
  const activeUsersCount = status.userUsage.filter((u) => u.pdfCount > 0).length;
  const approvedTotal = status.allowedUsers.length + (status.adminConfigured ? 1 : 0);

  const handleSaveAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (isEnvAdmin) return;
    const cleaned = adminIdInput.trim();
    if (cleaned && !/^\d{4,20}$/.test(cleaned)) {
      onNotify('Telegram user ID must be numeric (4 to 20 digits).', 'error');
      return;
    }
    await onUpdateAdminConfig({ adminUserId: cleaned || null });
  };

  const handleAddUserSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedId = newUserId.trim();
    if (!/^\d{4,20}$/.test(cleanedId)) {
      onNotify('Enter a valid numeric Telegram user ID (4 to 20 digits).', 'error');
      return;
    }
    await onAddUser(cleanedId, newUserLabel.trim() || undefined);
    setNewUserId('');
    setNewUserLabel('');
  };

  const handleCopyClaim = async () => {
    if (!status.claimCode) return;
    const cmd = `/claim ${status.claimCode}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedClaim(true);
      onNotify(`Copied ${cmd}`, 'success');
      setTimeout(() => setCopiedClaim(false), 2500);
    } catch {
      onNotify(`Send this to your bot: ${cmd}`, 'success');
    }
  };

  return (
    <div className="space-y-8">
      {/* 4-column KPI strip */}
      <section aria-label="User and PDF metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total PDFs · ጠቅላላ PDF</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {status.stats.totalConverted}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {status.stats.todayConverted} today · {formatBytes(status.stats.totalBytes)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Approved users · የተፈቀዱ</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {approvedTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {status.adminConfigured ? '1 admin' : 'No admin'} · {status.allowedUsers.length} added
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active users · እየተጠቀሙ ያሉ</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {activeUsersCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">With at least 1 renamed PDF</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Pending requests · በመጠባበቅ ላይ</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {status.pendingUsers.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {status.settings.requireApproval ? 'Admin approval required' : 'Open access mode'}
          </p>
        </div>
      </section>

      {/* Admin Access & Add User 2-column grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Admin & Access Control */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <h2 className="text-base font-semibold text-slate-900">
                  Admin &amp; access control · የአድሚን ቁጥጥር
                </h2>
              </div>
              <p className="text-sm text-slate-600">
                Only the owner/admin and approved users can start the bot or rename PDFs when
                admin-only mode is enabled.
              </p>
            </div>
          </div>

          {/* One-time claim code prompt while no admin is set */}
          {!status.adminConfigured && status.claimCode ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-900">
                  Claim owner access from Telegram · እራስዎን አድሚን ያድርጉ
                </p>
                <p className="text-xs text-slate-600">
                  Send this one-time command to your bot in Telegram, or enter your numeric
                  Telegram user ID below.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <code className="px-3 py-1.5 bg-white border border-slate-200 rounded-md font-mono text-sm font-semibold text-teal-800 tracking-wide">
                  /claim {status.claimCode}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyClaim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedClaim ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy command</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSaveAdmin(e)} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Owner / Admin Telegram User ID</span>
                <span className="text-slate-400">
                  {status.adminIdSource === 'env'
                    ? 'Locked by BOT_ADMIN_ID env'
                    : status.adminIdSource === 'settings'
                      ? 'Saved in dashboard'
                      : 'Not configured'}
                </span>
              </span>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={isEnvAdmin || busy}
                  value={isEnvAdmin ? 'Set via BOT_ADMIN_ID' : adminIdInput}
                  onChange={(e) => setAdminIdInput(e.target.value)}
                  placeholder="e.g. 123456789 (send /myid to bot)"
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isEnvAdmin || busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  Save Admin ID
                </button>
              </div>
            </label>
          </form>

          {/* Require approval toggle */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Admin-only mode · ለተፈቀዱ ብቻ</span>
              </div>
              <p className="text-xs text-slate-600">
                Block unknown users on <span className="font-mono">/start</span> and PDF uploads
                until added by admin.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={status.settings.requireApproval}
              disabled={busy}
              onClick={() =>
                void onUpdateAdminConfig({ requireApproval: !status.settings.requireApproval })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none disabled:opacity-50 ${
                status.settings.requireApproval ? 'bg-teal-700' : 'bg-slate-200'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  status.settings.requireApproval ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Add User Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-teal-700 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900">
                Add user · ተጠቃሚ ጨምር
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Enter a numeric Telegram user ID to allow instant access. Users can find their ID by
              sending <span className="font-mono text-slate-800">/myid</span> to your bot.
            </p>
          </div>

          <form onSubmit={(e) => void handleAddUserSubmit(e)} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600">Telegram User ID</span>
              <input
                type="text"
                inputMode="numeric"
                required
                disabled={busy}
                value={newUserId}
                onChange={(e) => setNewUserId(e.target.value)}
                placeholder="e.g. 987654321"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600">Name or note (optional)</span>
              <input
                type="text"
                disabled={busy}
                value={newUserLabel}
                onChange={(e) => setNewUserLabel(e.target.value)}
                placeholder="e.g. Abebe Kebede"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add User · ጨምር</span>
            </button>
          </form>

          <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            In Telegram, admin can also tap <span className="font-medium text-slate-700">Add User</span>,
            forward any message from the user, or reply to request alerts.
          </p>
        </div>
      </section>

      {/* Pending Access Requests */}
      {status.pendingUsers.length > 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">
              Pending requests · ፍቃድ የጠየቁ ({status.pendingUsers.length})
            </h2>
            <span className="text-xs text-slate-500">Tap Add to grant instant bot access</span>
          </div>

          <div className="divide-y divide-slate-100">
            {status.pendingUsers.map((pending) => (
              <div
                key={pending.userId}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {pending.label}
                    {pending.username ? (
                      <span className="ml-2 text-xs font-normal font-mono text-slate-500">
                        @{pending.username}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    ID {pending.userId} · {formatShortTime(pending.requestedAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onAddUser(pending.userId, pending.label)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDismissPending(pending.userId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Users & PDF Counts Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              Users &amp; PDF counts · የተጠቃሚዎች ዝርዝር
            </h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {status.userUsage.length} total tracked
          </span>
        </div>

        {status.userUsage.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-800">No users yet</p>
            <p className="text-xs text-slate-500">
              Add your Admin ID above and approve users to start tracking per-user PDF counts.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
                  <th className="py-2.5 px-6">User</th>
                  <th className="py-2.5 px-4">Telegram ID</th>
                  <th className="py-2.5 px-4">Access</th>
                  <th className="py-2.5 px-4 text-right">PDFs</th>
                  <th className="py-2.5 px-4 text-right">Volume</th>
                  <th className="py-2.5 px-4">Last active</th>
                  <th className="py-2.5 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {status.userUsage.map((user) => (
                  <tr key={user.userId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-6">
                      <p className="font-medium text-slate-900 truncate max-w-[200px]">
                        {user.label}
                      </p>
                      {user.username ? (
                        <p className="text-xs font-mono text-slate-500 truncate">
                          @{user.username}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {user.userId}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          user.isAdmin
                            ? 'font-semibold text-teal-800'
                            : user.isApproved
                              ? 'font-medium text-emerald-700'
                              : 'text-slate-500'
                        }
                      >
                        {user.isAdmin ? 'Admin' : user.isApproved ? 'Approved' : 'Removed'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {user.pdfCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatBytes(user.totalBytes)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {user.lastActiveAt ? formatShortTime(user.lastActiveAt) : '—'}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      {user.isAdmin ? (
                        <span className="text-xs text-slate-400">Owner</span>
                      ) : user.isApproved ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onRemoveUser(user.userId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onAddUser(user.userId, user.label)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Re-add</span>
                        </button>
                      )}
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
