import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  DEFAULT_PREFIX,
  MAX_TELEGRAM_FILE_BYTES,
  SAMPLE_FILENAME,
  formatBytes,
  formatRenamedFilename,
  formatRenamedWithExtension,
  hasPdfMagicBytes,
  isBlockedNonPdfFileName,
  isJpegBytes,
  isPngBytes,
  isValidPdfFileName,
  sanitizePrefix,
  shouldInspectBytesForPdf,
  shouldUseCaptionAsName,
  wrapJpegInPdf,
} from '../lib/rename.ts';
import type {
  AllowedUser,
  BotInfo,
  BotMode,
  BotSettings,
  BotStats,
  BotStatusResponse,
  ConversionRecord,
  NamingStyle,
  PendingUser,
  UserUsageStat,
} from '../types.ts';

const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
const TOKEN_PATTERN = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
const USER_ID_PATTERN = /^\d{4,20}$/;
const MAX_HISTORY_ITEMS = 200;
const MAX_PENDING_USERS = 50;
const ADMIN_NOTIFY_COOLDOWN_MS = 5 * 60 * 1000;

interface StoredUserUsage {
  label: string;
  username?: string;
  pdfCount: number;
  totalBytes: number;
  lastActiveAt: string;
}

interface PersistedState {
  settings: BotSettings;
  userStyles: Record<string, NamingStyle>;
  allowedUsers: Record<string, AllowedUser>;
  pendingUsers: Record<string, PendingUser>;
  userUsage: Record<string, StoredUserUsage>;
  stats: {
    totalConverted: number;
    telegramConverted: number;
    webConverted: number;
    totalBytes: number;
    totalDurationMs: number;
    uniqueUserIds: string[];
  };
  history: ConversionRecord[];
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  can_join_groups?: boolean;
}

interface TelegramDocument {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TelegramMessage {
  message_id: number;
  message_thread_id?: number;
  from?: TelegramUser;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  document?: TelegramDocument;
  forward_origin?: {
    type?: string;
    sender_user?: TelegramUser;
  };
  forward_from?: TelegramUser;
  forward_from_chat?: unknown;
  forward_sender_name?: string;
  forward_date?: number;
}

interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  channel_post?: TelegramMessage;
  edited_channel_post?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

interface TelegramFile {
  file_id: string;
  file_path?: string;
  file_size?: number;
}

const DEFAULT_SETTINGS: BotSettings = {
  defaultStyle: 'snake',
  prefix: DEFAULT_PREFIX,
  sendSuccessMessage: true,
  bilingualReplies: true,
  includeReadyCaption: false,
  includeBotTagInCaption: false,
  requireApproval: true,
  adminUserId: null,
};

function isValidNamingStyle(value: unknown): value is NamingStyle {
  return value === 'space' || value === 'snake' || value === 'prefix_space';
}

function maskToken(token: string | null): string | null {
  if (!token) return null;
  if (token.length <= 12) return '••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function safeUserLabel(user?: TelegramUser): string {
  if (!user) return 'Telegram User';
  if (user.username) return `@${user.username}`;
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return full || `User ${user.id}`;
}

export class EfaydaTelegramBot {
  private token: string | null = null;
  private tokenSource: 'env' | 'runtime' | 'none' = 'none';
  private botInfo: BotInfo | null = null;
  private mode: BotMode = 'stopped';
  private pollingActive = false;
  private pollingAbort: AbortController | null = null;
  private pollingOffset = 0;
  private webhookUrl: string | null = null;
  private webhookSecret: string;
  private lastError: string | null = null;
  private lastUpdateAt: string | null = null;
  private commandsSynced = false;

  private readonly dataDir: string;
  private readonly statePath: string;
  private state: PersistedState;
  private saveTimer: NodeJS.Timeout | null = null;
  private readonly processedUpdateIds = new Set<number>();
  private readonly pendingAdminAction = new Map<string, 'add'>();
  private readonly lastPendingNotifyAt = new Map<string, number>();
  private readonly claimCode: string;

  constructor() {
    this.dataDir = path.resolve(process.cwd(), 'data');
    this.statePath = path.resolve(this.dataDir, 'bot-state.json');
    if (!this.statePath.startsWith(this.dataDir + path.sep)) {
      throw new Error('Invalid state file path.');
    }

    const envSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    this.webhookSecret =
      envSecret && envSecret.length >= 16
        ? envSecret
        : crypto.randomBytes(24).toString('hex');

    const envClaim = process.env.ADMIN_CLAIM_CODE?.trim().toUpperCase();
    this.claimCode =
      envClaim && /^[A-Z0-9_-]{6,32}$/.test(envClaim)
        ? envClaim
        : crypto.randomBytes(4).toString('hex').toUpperCase();
    this.state = this.loadState();
    if (!this.getEffectiveAdminId()) {
      console.log(
        `[eFayda Bot] No admin configured yet. Set BOT_ADMIN_ID or send /claim ${this.claimCode} to your bot.`
      );
    }
  }

  private loadState(): PersistedState {
    const fallback: PersistedState = {
      settings: { ...DEFAULT_SETTINGS },
      userStyles: {},
      allowedUsers: {},
      pendingUsers: {},
      userUsage: {},
      stats: {
        totalConverted: 0,
        telegramConverted: 0,
        webConverted: 0,
        totalBytes: 0,
        totalDurationMs: 0,
        uniqueUserIds: [],
      },
      history: [],
    };

    try {
      if (!fs.existsSync(this.statePath)) return fallback;
      const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as Partial<PersistedState>;
      const rawAdminId =
        typeof raw.settings?.adminUserId === 'string' &&
        USER_ID_PATTERN.test(raw.settings.adminUserId.trim())
          ? raw.settings.adminUserId.trim()
          : null;

      const settings: BotSettings = {
        defaultStyle: isValidNamingStyle(raw.settings?.defaultStyle)
          ? raw.settings.defaultStyle
          : DEFAULT_SETTINGS.defaultStyle,
        prefix: sanitizePrefix(raw.settings?.prefix),
        sendSuccessMessage:
          typeof raw.settings?.sendSuccessMessage === 'boolean'
            ? raw.settings.sendSuccessMessage
            : DEFAULT_SETTINGS.sendSuccessMessage,
        bilingualReplies:
          typeof raw.settings?.bilingualReplies === 'boolean'
            ? raw.settings.bilingualReplies
            : DEFAULT_SETTINGS.bilingualReplies,
        includeReadyCaption:
          typeof raw.settings?.includeReadyCaption === 'boolean'
            ? raw.settings.includeReadyCaption
            : false,
        includeBotTagInCaption:
          typeof raw.settings?.includeReadyCaption === 'boolean' &&
          typeof raw.settings?.includeBotTagInCaption === 'boolean'
            ? raw.settings.includeBotTagInCaption
            : false,
        requireApproval:
          typeof raw.settings?.requireApproval === 'boolean'
            ? raw.settings.requireApproval
            : DEFAULT_SETTINGS.requireApproval,
        adminUserId: rawAdminId,
      };

      const userStyles: Record<string, NamingStyle> = {};
      if (raw.userStyles && typeof raw.userStyles === 'object') {
        for (const [k, v] of Object.entries(raw.userStyles)) {
          if (/^\-?\d+$/.test(k) && isValidNamingStyle(v)) {
            userStyles[k] = v;
          }
        }
      }

      const allowedUsers: Record<string, AllowedUser> = {};
      if (raw.allowedUsers && typeof raw.allowedUsers === 'object') {
        for (const [k, v] of Object.entries(raw.allowedUsers)) {
          if (USER_ID_PATTERN.test(k) && v && typeof v === 'object') {
            allowedUsers[k] = {
              userId: k,
              label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 80) : `User ${k}`,
              username: typeof v.username === 'string' ? v.username.slice(0, 64) : undefined,
              addedAt: typeof v.addedAt === 'string' ? v.addedAt : new Date().toISOString(),
              addedBy: v.addedBy === 'admin' || v.addedBy === 'claim' ? v.addedBy : 'dashboard',
            };
          }
        }
      }

      const pendingUsers: Record<string, PendingUser> = {};
      if (raw.pendingUsers && typeof raw.pendingUsers === 'object') {
        for (const [k, v] of Object.entries(raw.pendingUsers)) {
          if (USER_ID_PATTERN.test(k) && v && typeof v === 'object' && !allowedUsers[k]) {
            pendingUsers[k] = {
              userId: k,
              label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 80) : `User ${k}`,
              username: typeof v.username === 'string' ? v.username.slice(0, 64) : undefined,
              requestedAt: typeof v.requestedAt === 'string' ? v.requestedAt : new Date().toISOString(),
            };
          }
        }
      }

      const userUsage: Record<string, StoredUserUsage> = {};
      if (raw.userUsage && typeof raw.userUsage === 'object') {
        for (const [k, v] of Object.entries(raw.userUsage)) {
          if (USER_ID_PATTERN.test(k) && v && typeof v === 'object') {
            userUsage[k] = {
              label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 80) : `User ${k}`,
              username: typeof v.username === 'string' ? v.username.slice(0, 64) : undefined,
              pdfCount: Math.max(0, Number(v.pdfCount) || 0),
              totalBytes: Math.max(0, Number(v.totalBytes) || 0),
              lastActiveAt: typeof v.lastActiveAt === 'string' ? v.lastActiveAt : new Date().toISOString(),
            };
          }
        }
      }

      const history = Array.isArray(raw.history)
        ? raw.history.slice(0, MAX_HISTORY_ITEMS)
        : [];

      const uniqueUserIds = Array.isArray(raw.stats?.uniqueUserIds)
        ? raw.stats.uniqueUserIds.filter((id): id is string => typeof id === 'string').slice(0, 5000)
        : [];

      return {
        settings,
        userStyles,
        allowedUsers,
        pendingUsers,
        userUsage,
        stats: {
          totalConverted: Number(raw.stats?.totalConverted) || 0,
          telegramConverted: Number(raw.stats?.telegramConverted) || 0,
          webConverted: Number(raw.stats?.webConverted) || 0,
          totalBytes: Number(raw.stats?.totalBytes) || 0,
          totalDurationMs: Number(raw.stats?.totalDurationMs) || 0,
          uniqueUserIds,
        },
        history,
      };
    } catch {
      return fallback;
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        if (!fs.existsSync(this.dataDir)) {
          fs.mkdirSync(this.dataDir, { recursive: true });
        }
        const tempPath = path.resolve(this.dataDir, 'bot-state.json.tmp');
        if (!tempPath.startsWith(this.dataDir + path.sep)) return;
        fs.writeFileSync(tempPath, JSON.stringify(this.state, null, 2), 'utf8');
        fs.renameSync(tempPath, this.statePath);
      } catch {
        // Ignore transient write failures; runtime state remains intact
      }
    }, 300);
  }

  async initFromEnv(): Promise<void> {
    const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!envToken) return;
    if (!TOKEN_PATTERN.test(envToken)) {
      this.lastError = 'TELEGRAM_BOT_TOKEN in environment does not match expected Telegram format.';
      return;
    }

    try {
      const publicUrl =
        process.env.RENDER_EXTERNAL_URL?.trim() || process.env.APP_URL?.trim() || '';
      const useWebhook =
        Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL) &&
        /^https:\/\//i.test(publicUrl) &&
        !publicUrl.includes('MY_APP_URL') &&
        process.env.BOT_FORCE_POLLING !== 'true';

      if (useWebhook) {
        await this.connect(envToken, 'env', false);
        try {
          await this.setWebhook(publicUrl);
        } catch {
          await this.startPolling();
        }
      } else {
        await this.connect(envToken, 'env', true);
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to connect bot from environment.';
    }
  }

  private getApiUrl(token: string, method: string): string {
    return `${TELEGRAM_API_ORIGIN}/bot${token}/${method}`;
  }

  private async callTelegram<T>(
    method: string,
    body?: Record<string, unknown> | FormData,
    options?: { token?: string; signal?: AbortSignal; timeoutMs?: number }
  ): Promise<TelegramResponse<T>> {
    const activeToken = options?.token ?? this.token;
    if (!activeToken) {
      throw new Error('Telegram bot token is not configured.');
    }

    const controller = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 20000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        throw new Error('Request aborted.');
      }
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      const isFormData = body instanceof FormData;
      const res = await fetch(this.getApiUrl(activeToken, method), {
        method: body ? 'POST' : 'GET',
        headers: isFormData || !body ? undefined : { 'Content-Type': 'application/json' },
        body: isFormData ? body : body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const data = (await res.json()) as TelegramResponse<T>;
      if (!data.ok) {
        const err = new Error(data.description || `Telegram API error (${res.status}).`) as Error & {
          errorCode?: number;
          retryAfterSec?: number;
        };
        err.errorCode = data.error_code ?? res.status;
        const retryAfter = (data as { parameters?: { retry_after?: number } }).parameters
          ?.retry_after;
        if (typeof retryAfter === 'number') {
          err.retryAfterSec = retryAfter;
        }
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  private async callTelegramWithRetry<T>(
    method: string,
    bodyFactory: () => Record<string, unknown> | FormData,
    options?: { timeoutMs?: number; retries?: number }
  ): Promise<TelegramResponse<T>> {
    const retries = options?.retries ?? 2;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.callTelegram<T>(method, bodyFactory(), {
          timeoutMs: options?.timeoutMs,
        });
      } catch (err) {
        const coded = err as Error & { errorCode?: number; retryAfterSec?: number };
        const code = coded.errorCode;
        const isTransient =
          code === 429 ||
          (typeof code === 'number' && code >= 500) ||
          !code;
        if (!isTransient || attempt === retries) {
          throw err;
        }
        const delayMs = coded.retryAfterSec
          ? Math.min(coded.retryAfterSec * 1000, 10000)
          : 500 * (attempt + 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    throw new Error(`Telegram ${method} failed after retries.`);
  }

  async connect(
    rawToken: string,
    source: 'env' | 'runtime' = 'runtime',
    autoStartPolling = true
  ): Promise<BotStatusResponse> {
    const trimmed = rawToken.trim();
    if (!TOKEN_PATTERN.test(trimmed)) {
      throw new Error('Invalid Telegram bot token format. Copy the full token from @BotFather.');
    }

    // Verify token against Telegram before storing
    const meRes = await this.callTelegram<TelegramUser>('getMe', undefined, {
      token: trimmed,
      timeoutMs: 12000,
    });
    const me = meRes.result;
    if (!me || !me.username) {
      throw new Error('Telegram did not return valid bot information.');
    }

    // Cleanly stop any previous loop before replacing token
    this.stopPolling();

    this.token = trimmed;
    this.tokenSource = source;
    this.botInfo = {
      id: me.id,
      username: me.username,
      firstName: me.first_name || me.username,
      canJoinGroups: Boolean(me.can_join_groups),
    };
    this.lastError = null;
    this.commandsSynced = false;

    await this.syncBotCommands().catch(() => {
      // Non-fatal if command sync fails momentarily
    });

    if (autoStartPolling) {
      await this.startPolling();
    } else {
      this.mode = 'stopped';
    }

    return this.getStatus();
  }

  async disconnect(): Promise<BotStatusResponse> {
    this.stopPolling();
    if (this.token && this.webhookUrl) {
      await this.callTelegram('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
    }
    this.token = null;
    this.tokenSource = 'none';
    this.botInfo = null;
    this.mode = 'stopped';
    this.webhookUrl = null;
    this.lastError = null;
    this.commandsSynced = false;
    return this.getStatus();
  }

  async syncBotCommands(): Promise<void> {
    if (!this.token) {
      throw new Error('Connect a Telegram bot first.');
    }
    await this.callTelegram('setMyCommands', {
      commands: [
        { command: 'start', description: 'Welcome & naming style selector' },
        { command: 'dashboard', description: 'Admin dashboard & user counts' },
        { command: 'format', description: 'Switch efayda PDF naming style' },
        { command: 'myid', description: 'Show your Telegram user ID' },
        { command: 'help', description: 'How to use this bot' },
      ],
    });
    this.commandsSynced = true;
  }

  async startPolling(): Promise<void> {
    if (!this.token) {
      throw new Error('Connect a Telegram bot token first.');
    }
    if (this.pollingActive) return;

    // Ensure no webhook conflicts with long polling
    await this.callTelegram('deleteWebhook', { drop_pending_updates: false });
    this.webhookUrl = null;
    this.mode = 'polling';
    this.pollingActive = true;
    this.lastError = null;
    const abort = new AbortController();
    this.pollingAbort = abort;

    void this.runPollingLoop(abort);
  }

  stopPolling(): void {
    this.pollingActive = false;
    if (this.pollingAbort) {
      this.pollingAbort.abort();
      this.pollingAbort = null;
    }
    if (this.mode === 'polling') {
      this.mode = 'stopped';
    }
  }

  async setWebhook(appUrl: string): Promise<void> {
    if (!this.token) {
      throw new Error('Connect a Telegram bot token first.');
    }

    let parsed: URL;
    try {
      parsed = new URL(appUrl);
    } catch {
      throw new Error('APP_URL is missing or invalid for webhook setup.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('Telegram webhooks require an HTTPS APP_URL.');
    }

    this.stopPolling();
    const webhookUrl = `${parsed.origin}/api/telegram/webhook`;
    await this.callTelegram('setWebhook', {
      url: webhookUrl,
      secret_token: this.webhookSecret,
      allowed_updates: [
        'message',
        'edited_message',
        'channel_post',
        'edited_channel_post',
        'callback_query',
      ],
      max_connections: 40,
      drop_pending_updates: false,
    });
    this.webhookUrl = webhookUrl;
    this.mode = 'webhook';
    this.lastError = null;
  }

  async stopAll(): Promise<void> {
    this.stopPolling();
    if (this.token && this.webhookUrl) {
      await this.callTelegram('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
      this.webhookUrl = null;
    }
    this.mode = 'stopped';
  }

  verifyWebhookSecret(headerValue?: string | string[]): boolean {
    const provided = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!provided || typeof provided !== 'string') return false;
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(this.webhookSecret, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private async runPollingLoop(abort: AbortController): Promise<void> {
    let backoffMs = 500;

    while (this.pollingActive && !abort.signal.aborted && this.token) {
      try {
        const res = await this.callTelegram<TelegramUpdate[]>(
          'getUpdates',
          {
            offset: this.pollingOffset,
            timeout: 25,
            allowed_updates: [
              'message',
              'edited_message',
              'channel_post',
              'edited_channel_post',
              'callback_query',
            ],
          },
          { signal: abort.signal, timeoutMs: 32000 }
        );

        backoffMs = 500;
        const updates = res.result || [];
        if (updates.length > 0) {
          for (const update of updates) {
            if (update.update_id >= this.pollingOffset) {
              this.pollingOffset = update.update_id + 1;
            }
            // Dispatch each update concurrently for maximum throughput
            void this.handleUpdate(update).catch((err) => {
              this.lastError = err instanceof Error ? err.message : 'Failed handling update.';
            });
          }
        }
      } catch (err) {
        if (abort.signal.aborted || !this.pollingActive) break;
        const message = err instanceof Error ? err.message : 'Polling connection error.';
        if (!message.toLowerCase().includes('aborted')) {
          this.lastError = message;
        }
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        backoffMs = Math.min(backoffMs * 2, 8000);
      }
    }

    if (this.pollingAbort === abort) {
      this.pollingActive = false;
      if (this.mode === 'polling') {
        this.mode = 'stopped';
      }
    }
  }

  private getEffectiveAdminId(): string | null {
    const envId = process.env.BOT_ADMIN_ID?.trim();
    if (envId && USER_ID_PATTERN.test(envId)) {
      return envId;
    }
    return this.state.settings.adminUserId;
  }

  private getAdminIdSource(): 'env' | 'settings' | 'none' {
    const envId = process.env.BOT_ADMIN_ID?.trim();
    if (envId && USER_ID_PATTERN.test(envId)) return 'env';
    if (this.state.settings.adminUserId) return 'settings';
    return 'none';
  }

  isAdmin(userId?: number | string): boolean {
    if (userId === undefined || userId === null) return false;
    const adminId = this.getEffectiveAdminId();
    if (!adminId) return false;
    return String(userId) === adminId;
  }

  isUserAllowed(userId?: number | string): boolean {
    if (!this.state.settings.requireApproval) return true;
    if (userId === undefined || userId === null) return false;
    const id = String(userId);
    if (this.isAdmin(id)) return true;
    return Boolean(this.state.allowedUsers[id]);
  }

  setAdminConfig(patch: { adminUserId?: string | null; requireApproval?: boolean }): void {
    if (typeof patch.requireApproval === 'boolean') {
      this.state.settings.requireApproval = patch.requireApproval;
    }
    if (patch.adminUserId !== undefined) {
      if (this.getAdminIdSource() === 'env') {
        throw new Error('Admin ID is controlled by BOT_ADMIN_ID environment variable.');
      }
      if (patch.adminUserId === null || patch.adminUserId.trim() === '') {
        this.state.settings.adminUserId = null;
      } else {
        const cleaned = patch.adminUserId.trim();
        if (!USER_ID_PATTERN.test(cleaned)) {
          throw new Error('Telegram user ID must be numeric (4 to 20 digits).');
        }
        this.state.settings.adminUserId = cleaned;
        delete this.state.pendingUsers[cleaned];
      }
    }
    this.scheduleSave();
  }

  addAllowedUser(
    rawUserId: string,
    options?: { label?: string; username?: string; addedBy?: 'admin' | 'dashboard' | 'claim' }
  ): AllowedUser {
    const id = rawUserId.trim();
    if (!USER_ID_PATTERN.test(id)) {
      throw new Error('Telegram user ID must be numeric (4 to 20 digits).');
    }
    const pending = this.state.pendingUsers[id];
    const usage = this.state.userUsage[id];
    const username = options?.username ?? pending?.username ?? usage?.username;
    const fallbackLabel = username ? `@${username}` : pending?.label || usage?.label || `User ${id}`;
    const label = (options?.label?.trim() || fallbackLabel).slice(0, 80);

    const entry: AllowedUser = {
      userId: id,
      label,
      username,
      addedAt: new Date().toISOString(),
      addedBy: options?.addedBy ?? 'dashboard',
    };
    this.state.allowedUsers[id] = entry;
    delete this.state.pendingUsers[id];
    this.scheduleSave();
    return entry;
  }

  removeAllowedUser(rawUserId: string): boolean {
    const id = rawUserId.trim();
    if (!this.state.allowedUsers[id]) return false;
    delete this.state.allowedUsers[id];
    this.scheduleSave();
    return true;
  }

  dismissPendingUser(rawUserId: string): boolean {
    const id = rawUserId.trim();
    if (!this.state.pendingUsers[id]) return false;
    delete this.state.pendingUsers[id];
    this.scheduleSave();
    return true;
  }

  private recordPendingRequest(user: TelegramUser): PendingUser {
    const id = String(user.id);
    const label = safeUserLabel(user);
    const entry: PendingUser = {
      userId: id,
      label,
      username: user.username,
      requestedAt: new Date().toISOString(),
    };
    this.state.pendingUsers[id] = entry;

    // Trim oldest pending entries beyond cap
    const entries = Object.values(this.state.pendingUsers);
    if (entries.length > MAX_PENDING_USERS) {
      entries
        .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
        .slice(0, entries.length - MAX_PENDING_USERS)
        .forEach((old) => delete this.state.pendingUsers[old.userId]);
    }
    this.scheduleSave();
    return entry;
  }

  private async handleUnauthorizedAccess(
    chatId: number,
    user?: TelegramUser,
    threadId?: number
  ): Promise<void> {
    const idStr = user ? String(user.id) : 'Unknown';
    const hasAdmin = Boolean(this.getEffectiveAdminId());
    const userMsg = hasAdmin
      ? [
          '🔒 <b>Access Restricted</b>',
          'Only approved users can use this bot. Your request has been sent to the admin for approval.',
          '',
          '🔒 ይህ ቦት ለተፈቀዱ ተጠቃሚዎች ብቻ ነው። ጥያቄዎ ለአድሚኑ ተልኳል፤ እባክዎ ሲፈቀድልዎት ይጠብቁ።',
        ].join('\n')
      : [
          '🔒 <b>Admin Setup Required</b>',
          'Only the owner and approved users can use this bot.',
          '',
          'Owner: open your dashboard → <b>Users &amp; Admin</b> to save your Admin ID or copy the one-time <code>/claim</code> code shown there (or set <code>BOT_ADMIN_ID</code> in your server environment variables).',
        ].join('\n');

    await this.callTelegram('sendMessage', {
      chat_id: chatId,
      ...(threadId ? { message_thread_id: threadId } : {}),
      text: userMsg,
      parse_mode: 'HTML',
    }).catch(() => {});

    if (!user || !USER_ID_PATTERN.test(idStr)) return;
    const pending = this.recordPendingRequest(user);

    // Notify admin once per cooldown window with one-tap Add / Dismiss buttons
    const adminId = this.getEffectiveAdminId();
    if (!adminId) return;
    const lastNotified = this.lastPendingNotifyAt.get(idStr) || 0;
    if (Date.now() - lastNotified < ADMIN_NOTIFY_COOLDOWN_MS) return;
    this.lastPendingNotifyAt.set(idStr, Date.now());

    const usernameLine = pending.username ? `@${escapeHtml(pending.username)}` : 'No username';
    await this.callTelegram('sendMessage', {
      chat_id: Number(adminId),
      text: [
        '🔔 <b>New Access Request · አዲስ የተጠቃሚ ጥያቄ</b>',
        '',
        `Name: <b>${escapeHtml(pending.label)}</b>`,
        `Username: ${usernameLine}`,
        `User ID: <code>${escapeHtml(pending.userId)}</code>`,
      ].join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Add User · ጨምር', callback_data: `approve:${pending.userId}` },
            { text: '❌ Dismiss · ተው', callback_data: `dismiss:${pending.userId}` },
          ],
        ],
      },
    }).catch(() => {});
  }

  private getUserStyle(userId?: number): NamingStyle {
    if (!userId) return this.state.settings.defaultStyle;
    return this.state.userStyles[String(userId)] ?? this.state.settings.defaultStyle;
  }

  private buildWelcomeText(style: NamingStyle): string {
    const prefix = sanitizePrefix(this.state.settings.prefix);
    const result = formatRenamedFilename(SAMPLE_FILENAME, style, undefined, prefix);
    const lines = [
      `<b>Welcome to eFayda PDF Renamer Bot</b>`,
      '',
      `Send me any PDF file and I will prepend "<code>${escapeHtml(prefix)}</code>" to its filename and send it right back.`,
      '',
      `Example: <code>${escapeHtml(SAMPLE_FILENAME)}</code>`,
      `Result: <code>${escapeHtml(result)}</code>`,
      '',
      `Use /format or the buttons below to switch naming style.`,
    ];

    if (this.state.settings.bilingualReplies) {
      lines.push(
        '',
        `ማንኛውንም PDF ይላኩልኝ፤ ስሙ መጀመሪያ ላይ "<b>${escapeHtml(prefix)}</b>" ጨምሬ በፍጥነት እመልስልዎታለሁ።`
      );
    }

    return lines.join('\n');
  }

  private buildStyleKeyboard(activeStyle: NamingStyle, isOwnerAdmin = false) {
    const prefix = sanitizePrefix(this.state.settings.prefix);
    const makeLabel = (style: NamingStyle) => {
      const sample = formatRenamedFilename(SAMPLE_FILENAME, style, undefined, prefix);
      return style === activeStyle ? `✓ ${sample}` : sample;
    };

    const rows: Array<Array<{ text: string; callback_data: string }>> = [
      [{ text: makeLabel('space'), callback_data: 'style:space' }],
      [{ text: makeLabel('snake'), callback_data: 'style:snake' }],
      [{ text: makeLabel('prefix_space'), callback_data: 'style:prefix_space' }],
    ];

    if (isOwnerAdmin) {
      rows.push([{ text: '📊 Dashboard · ዳሽቦርድ', callback_data: 'admin:dashboard' }]);
      rows.push([
        { text: '➕ Add User · ጨምር', callback_data: 'admin:add' },
        { text: '➖ Remove User · አስወጣ', callback_data: 'admin:remove' },
      ]);
      rows.push([
        { text: '📊 Stats · ስታቲስቲክስ', callback_data: 'action:stats' },
        { text: '❓ Help · እርዳታ', callback_data: 'action:help' },
      ]);
    } else {
      rows.push([{ text: '❓ Help · እርዳታ', callback_data: 'action:help' }]);
    }

    return { inline_keyboard: rows };
  }

  private buildAdminDashboardPayload() {
    const stats = this.computeStats();
    const usageList = this.computeUserUsageList();
    const approvedCount = Object.keys(this.state.allowedUsers).length;
    const pendingCount = Object.keys(this.state.pendingUsers).length;
    const activeConverters = usageList.filter((u) => u.pdfCount > 0).length;

    const lines = [
      '<b>📊 Admin Dashboard · የአድሚን ዳሽቦርድ</b>',
      '',
      `Total PDFs renamed: <b>${stats.totalConverted}</b> (Telegram: <b>${stats.telegramConverted}</b>)`,
      `Today: <b>${stats.todayConverted}</b> · Volume: <b>${escapeHtml(formatBytes(stats.totalBytes))}</b>`,
      `Approved users: <b>${approvedCount}</b> · Active users: <b>${activeConverters}</b>`,
      `Pending requests: <b>${pendingCount}</b>`,
      `Access mode: <b>${this.state.settings.requireApproval ? 'Admin Only (Locked)' : 'Open to All'}</b>`,
      '',
      '<b>👥 Users &amp; PDF Counts · የተጠቃሚዎች ብዛት</b>',
    ];

    if (usageList.length === 0) {
      lines.push('No users yet.');
    } else {
      usageList.slice(0, 25).forEach((u, index) => {
        const roleTag = u.isAdmin ? ' (Admin)' : '';
        lines.push(
          `${index + 1}. <b>${escapeHtml(u.label)}</b>${roleTag} · <code>${escapeHtml(u.userId)}</code> — <b>${u.pdfCount}</b> PDF (${escapeHtml(formatBytes(u.totalBytes))})`
        );
      });
      if (usageList.length > 25) {
        lines.push(`…and ${usageList.length - 25} more users`);
      }
    }

    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: '➕ Add User · ጨምር', callback_data: 'admin:add' },
            { text: '➖ Remove User · አስወጣ', callback_data: 'admin:remove' },
          ],
          [{ text: '🔄 Refresh · አድስ', callback_data: 'admin:dashboard' }],
        ],
      },
    };
  }

  private buildRemoveUsersPayload() {
    const allowed = Object.values(this.state.allowedUsers);
    if (allowed.length === 0) {
      return {
        text: 'No approved users to remove yet.\n\nእስካሁን የተጨመረ ተጠቃሚ የለም።',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '➕ Add User · ጨምር', callback_data: 'admin:add' },
              { text: '📊 Dashboard · ዳሽቦርድ', callback_data: 'admin:dashboard' },
            ],
          ],
        },
      };
    }

    const rows = allowed.slice(0, 20).map((u) => {
      const count = this.state.userUsage[u.userId]?.pdfCount || 0;
      const shortLabel = `${u.label} (${count} PDF)`.slice(0, 48);
      return [{ text: `🗑 ${shortLabel}`, callback_data: `rmuser:${u.userId}` }];
    });
    rows.push([{ text: '📊 Back to Dashboard · ተመለስ', callback_data: 'admin:dashboard' }]);

    return {
      text: [
        '<b>➖ Remove User · ተጠቃሚ አስወጣ</b>',
        '',
        'Tap a user below to revoke their access, or send <code>/remove USER_ID</code>.',
      ].join('\n'),
      reply_markup: { inline_keyboard: rows },
    };
  }

  private buildAddUserPromptPayload() {
    const pending = Object.values(this.state.pendingUsers)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .slice(0, 10);

    const rows = pending.map((p) => [
      { text: `✅ Add ${p.label} (${p.userId})`.slice(0, 56), callback_data: `approve:${p.userId}` },
    ]);
    rows.push([{ text: '📊 Back to Dashboard · ተመለስ', callback_data: 'admin:dashboard' }]);

    const lines = [
      '<b>➕ Add User · ተጠቃሚ ጨምር</b>',
      '',
      'Send the user’s numeric <b>Telegram ID</b> (example: <code>123456789</code> or <code>123456789 Abebe</code>),',
      'OR forward any message from that user.',
      'Send /cancel to exit.',
    ];
    if (pending.length > 0) {
      lines.push('', 'Or tap a pending user below to approve immediately:');
    }

    return {
      text: lines.join('\n'),
      reply_markup: { inline_keyboard: rows },
    };
  }

  private buildStatsText(): string {
    const stats = this.computeStats();
    const lines = [
      '<b>📊 eFayda Bot Statistics · ስታቲስቲክስ</b>',
      '',
      `Total PDFs renamed: <b>${stats.totalConverted}</b>`,
      `Telegram PDFs: <b>${stats.telegramConverted}</b>`,
      `Today: <b>${stats.todayConverted}</b>`,
      `Total volume: <b>${escapeHtml(formatBytes(stats.totalBytes))}</b>`,
      `Avg speed: <b>${stats.averageDurationMs > 0 ? `${stats.averageDurationMs} ms` : '—'}</b>`,
      `Active users: <b>${stats.uniqueUsers}</b>`,
    ];
    return lines.join('\n');
  }

  private buildHelpText(): string {
    const prefix = sanitizePrefix(this.state.settings.prefix);
    const activeExample = formatRenamedFilename(
      'Simbo Takilu Tadasa.pdf',
      this.state.settings.defaultStyle,
      undefined,
      prefix
    );
    return [
      '<b>❓ Help · እርዳታ</b>',
      '',
      '1. Send or forward any PDF (or Fayda .bin) file to this chat.',
      `2. I immediately prepend <code>${escapeHtml(prefix)}</code> and send it back.`,
      `   Example: <code>Simbo Takilu Tadasa.pdf</code> → <code>${escapeHtml(activeExample)}</code>`,
      '3. Use /format to switch between the 3 naming styles anytime.',
      '4. Use /myid to see your numeric Telegram user ID.',
      '',
      'ማንኛውንም የፒዲኤፍ ወይም .bin ፋይል ሲልኩ ስሙ ላይ efayda ጨምሬ በፍጥነት እመልስልዎታለሁ።',
    ].join('\n');
  }

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (this.processedUpdateIds.has(update.update_id)) return;
    this.processedUpdateIds.add(update.update_id);
    if (this.processedUpdateIds.size > 500) {
      const first = this.processedUpdateIds.values().next().value;
      if (typeof first === 'number') this.processedUpdateIds.delete(first);
    }

    this.lastUpdateAt = new Date().toISOString();

    if (update.callback_query) {
      await this.handleCallbackQuery(update.callback_query);
      return;
    }

    const incomingMessage =
      update.message ||
      update.edited_message ||
      update.channel_post ||
      update.edited_channel_post;
    if (incomingMessage) {
      await this.handleMessage(incomingMessage);
    }
  }

  private async handleCallbackQuery(query: TelegramCallbackQuery): Promise<void> {
    const data = query.data || '';
    const chatId = query.message?.chat.id;
    const messageId = query.message?.message_id;
    const userId = query.from.id;
    const ownerAdmin = this.isAdmin(userId);

    // Strictly gate all admin callbacks on the server
    if (
      data.startsWith('admin:') ||
      data.startsWith('approve:') ||
      data.startsWith('dismiss:') ||
      data.startsWith('rmuser:') ||
      data === 'action:stats'
    ) {
      if (!ownerAdmin) {
        await this.callTelegram('answerCallbackQuery', {
          callback_query_id: query.id,
          text: '🔒 Admin only.',
          show_alert: true,
        }).catch(() => {});
        return;
      }
    }

    if (data === 'admin:dashboard') {
      this.pendingAdminAction.delete(String(userId));
      const payload = this.buildAdminDashboardPayload();
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
      }).catch(() => {});
      if (chatId) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: payload.text,
          parse_mode: 'HTML',
          reply_markup: payload.reply_markup,
        }).catch(() => {});
      }
      return;
    }

    if (data === 'admin:add') {
      this.pendingAdminAction.set(String(userId), 'add');
      const payload = this.buildAddUserPromptPayload();
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
      }).catch(() => {});
      if (chatId) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: payload.text,
          parse_mode: 'HTML',
          reply_markup: payload.reply_markup,
        }).catch(() => {});
      }
      return;
    }

    if (data === 'admin:remove') {
      this.pendingAdminAction.delete(String(userId));
      const payload = this.buildRemoveUsersPayload();
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
      }).catch(() => {});
      if (chatId) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: payload.text,
          parse_mode: 'HTML',
          reply_markup: payload.reply_markup,
        }).catch(() => {});
      }
      return;
    }

    if (data.startsWith('approve:')) {
      const targetId = data.slice('approve:'.length);
      try {
        const added = this.addAllowedUser(targetId, { addedBy: 'admin' });
        this.pendingAdminAction.delete(String(userId));
        await this.callTelegram('answerCallbackQuery', {
          callback_query_id: query.id,
          text: `Added ${added.label}!`,
        }).catch(() => {});
        if (chatId && messageId) {
          await this.callTelegram('editMessageText', {
            chat_id: chatId,
            message_id: messageId,
            text: `✅ Approved <b>${escapeHtml(added.label)}</b> (<code>${escapeHtml(added.userId)}</code>). They can now use the bot!`,
            parse_mode: 'HTML',
          }).catch(() => {});
        }
        await this.callTelegram('sendMessage', {
          chat_id: Number(added.userId),
          text: '✅ Your access has been approved! Send /start or any PDF file to begin.\n✅ ተፈቅዶልዎታል! ለመጀመር /start ወይም PDF ይላኩ።',
        }).catch(() => {});
      } catch (err) {
        await this.callTelegram('answerCallbackQuery', {
          callback_query_id: query.id,
          text: err instanceof Error ? err.message : 'Failed to add user.',
          show_alert: true,
        }).catch(() => {});
      }
      return;
    }

    if (data.startsWith('dismiss:')) {
      const targetId = data.slice('dismiss:'.length);
      this.dismissPendingUser(targetId);
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
        text: 'Request dismissed.',
      }).catch(() => {});
      if (chatId && messageId) {
        await this.callTelegram('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: `❌ Dismissed request from <code>${escapeHtml(targetId)}</code>.`,
          parse_mode: 'HTML',
        }).catch(() => {});
      }
      return;
    }

    if (data.startsWith('rmuser:')) {
      const targetId = data.slice('rmuser:'.length);
      const removed = this.removeAllowedUser(targetId);
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
        text: removed ? `Removed ${targetId}` : 'User not found.',
      }).catch(() => {});
      if (chatId && messageId) {
        const updated = this.buildRemoveUsersPayload();
        await this.callTelegram('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: updated.text,
          parse_mode: 'HTML',
          reply_markup: updated.reply_markup,
        }).catch(() => {});
      }
      return;
    }

    // Check access for regular style/help actions
    if (!this.isUserAllowed(userId)) {
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
        text: '🔒 Only approved users can use this bot.',
        show_alert: true,
      }).catch(() => {});
      return;
    }

    if (data.startsWith('style:')) {
      const chosen = data.slice('style:'.length);
      if (!isValidNamingStyle(chosen)) {
        await this.callTelegram('answerCallbackQuery', {
          callback_query_id: query.id,
          text: 'Unknown style.',
        }).catch(() => {});
        return;
      }

      this.state.userStyles[String(userId)] = chosen;
      this.scheduleSave();

      const previewName = formatRenamedFilename(
        SAMPLE_FILENAME,
        chosen,
        undefined,
        this.state.settings.prefix
      );

      await Promise.all([
        this.callTelegram('answerCallbackQuery', {
          callback_query_id: query.id,
          text: `Saved: ${previewName}`,
        }).catch(() => {}),
        chatId && messageId
          ? this.callTelegram('editMessageText', {
              chat_id: chatId,
              message_id: messageId,
              text: this.buildWelcomeText(chosen),
              parse_mode: 'HTML',
              reply_markup: this.buildStyleKeyboard(chosen, ownerAdmin),
            }).catch(() => {})
          : Promise.resolve(),
      ]);
      return;
    }

    if (data === 'action:stats') {
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
      }).catch(() => {});
      if (chatId) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: this.buildStatsText(),
          parse_mode: 'HTML',
        });
      }
      return;
    }

    if (data === 'action:help') {
      await this.callTelegram('answerCallbackQuery', {
        callback_query_id: query.id,
      }).catch(() => {});
      if (chatId) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: this.buildHelpText(),
          parse_mode: 'HTML',
        });
      }
      return;
    }

    await this.callTelegram('answerCallbackQuery', {
      callback_query_id: query.id,
    }).catch(() => {});
  }

  private async handleMessage(message: TelegramMessage): Promise<void> {
    const chatId = message.chat.id;
    const threadId = message.message_thread_id;
    const userId = message.from?.id;
    const text = (message.text || '').trim();
    const command = text.split(/\s+/)[0]?.toLowerCase().split('@')[0];
    const args = text.split(/\s+/).slice(1);

    // Public utility: let anyone inspect their own numeric Telegram ID
    if (command === '/myid') {
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        ...(threadId ? { message_thread_id: threadId } : {}),
        text: `Your Telegram ID: <code>${escapeHtml(String(userId ?? chatId))}</code>`,
        parse_mode: 'HTML',
      }).catch(() => {});
      return;
    }

    // One-time owner claim when no admin has been configured yet
    if (command === '/claim' && userId && !this.getEffectiveAdminId()) {
      const provided = (args[0] || '').trim().toUpperCase();
      const expected = this.claimCode;
      const match =
        provided.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
      if (match) {
        this.state.settings.adminUserId = String(userId);
        this.scheduleSave();
        const style = this.getUserStyle(userId);
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: '✅ You are now registered as the Bot Admin! Only you and users you add can use this bot.',
          reply_markup: this.buildStyleKeyboard(style, true),
        }).catch(() => {});
        return;
      }
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: '❌ Invalid claim code. Check the Users & Admin tab on your dashboard.',
      }).catch(() => {});
      return;
    }

    const ownerAdmin = this.isAdmin(userId);

    // Admin interactive Add User flow (accepts numeric ID or forwarded message)
    if (ownerAdmin && userId && this.pendingAdminAction.get(String(userId)) === 'add' && !message.document) {
      if (command === '/cancel') {
        this.pendingAdminAction.delete(String(userId));
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: 'Cancelled.',
        }).catch(() => {});
        return;
      }
      if (!command?.startsWith('/')) {
        const forwardedUser = message.forward_origin?.sender_user || message.forward_from;
        let targetId = '';
        let targetLabel = '';
        let targetUsername: string | undefined;

        if (forwardedUser?.id) {
          targetId = String(forwardedUser.id);
          targetLabel = safeUserLabel(forwardedUser);
          targetUsername = forwardedUser.username;
        } else {
          const match = text.match(/^(\d{4,20})(?:\s+(.+))?$/);
          if (match) {
            targetId = match[1];
            targetLabel = (match[2] || '').trim();
          }
        }

        if (targetId) {
          const added = this.addAllowedUser(targetId, {
            label: targetLabel || undefined,
            username: targetUsername,
            addedBy: 'admin',
          });
          this.pendingAdminAction.delete(String(userId));
          await this.callTelegram('sendMessage', {
            chat_id: chatId,
            text: `✅ Added <b>${escapeHtml(added.label)}</b> (<code>${escapeHtml(added.userId)}</code>)!`,
            parse_mode: 'HTML',
            reply_markup: this.buildAdminDashboardPayload().reply_markup,
          }).catch(() => {});
          await this.callTelegram('sendMessage', {
            chat_id: Number(added.userId),
            text: '✅ Your access has been approved! Send /start or any PDF file to begin.\n✅ ተፈቅዶልዎታል! ለመጀመር /start ወይም PDF ይላኩ።',
          }).catch(() => {});
          return;
        }
      }
    }

    // Strict access check for ALL documents, /start, /format, and commands
    if (!this.isUserAllowed(userId)) {
      if (message.chat.type === 'private') {
        await this.handleUnauthorizedAccess(chatId, message.from, threadId);
      }
      return;
    }

    if (message.document) {
      await this.handleDocumentMessage(message);
      return;
    }

    // Admin commands
    if (command === '/dashboard' || command === '/admin' || command === '/users') {
      if (!ownerAdmin) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: '🔒 Admin only.',
        }).catch(() => {});
        return;
      }
      const payload = this.buildAdminDashboardPayload();
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: payload.text,
        parse_mode: 'HTML',
        reply_markup: payload.reply_markup,
      }).catch(() => {});
      return;
    }

    if (command === '/add') {
      if (!ownerAdmin) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: '🔒 Admin only.',
        }).catch(() => {});
        return;
      }
      const targetId = args[0] || '';
      const label = args.slice(1).join(' ').trim();
      if (!USER_ID_PATTERN.test(targetId)) {
        if (userId) this.pendingAdminAction.set(String(userId), 'add');
        const payload = this.buildAddUserPromptPayload();
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: payload.text,
          parse_mode: 'HTML',
          reply_markup: payload.reply_markup,
        }).catch(() => {});
        return;
      }
      const added = this.addAllowedUser(targetId, { label: label || undefined, addedBy: 'admin' });
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: `✅ Added <b>${escapeHtml(added.label)}</b> (<code>${escapeHtml(added.userId)}</code>)!`,
        parse_mode: 'HTML',
      }).catch(() => {});
      await this.callTelegram('sendMessage', {
        chat_id: Number(added.userId),
        text: '✅ Your access has been approved! Send /start or any PDF file to begin.\n✅ ተፈቅዶልዎታል! ለመጀመር /start ወይም PDF ይላኩ።',
      }).catch(() => {});
      return;
    }

    if (command === '/remove') {
      if (!ownerAdmin) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: '🔒 Admin only.',
        }).catch(() => {});
        return;
      }
      const targetId = args[0] || '';
      if (!USER_ID_PATTERN.test(targetId)) {
        const payload = this.buildRemoveUsersPayload();
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: payload.text,
          parse_mode: 'HTML',
          reply_markup: payload.reply_markup,
        }).catch(() => {});
        return;
      }
      const removed = this.removeAllowedUser(targetId);
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: removed
          ? `✅ Removed user <code>${escapeHtml(targetId)}</code>.`
          : `User <code>${escapeHtml(targetId)}</code> was not in the approved list.`,
        parse_mode: 'HTML',
      }).catch(() => {});
      return;
    }

    if (command === '/start' || command === '/format' || command === '/style') {
      const style = this.getUserStyle(userId);
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: this.buildWelcomeText(style),
        parse_mode: 'HTML',
        reply_markup: this.buildStyleKeyboard(style, ownerAdmin),
      });
      return;
    }

    if (command === '/stats') {
      if (!ownerAdmin) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          text: '🔒 Admin only.',
        }).catch(() => {});
        return;
      }
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: this.buildStatsText(),
        parse_mode: 'HTML',
      });
      return;
    }

    if (command === '/help') {
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        text: this.buildHelpText(),
        parse_mode: 'HTML',
      });
      return;
    }

    // In groups/channels, ignore plain non-command chat messages to avoid noise
    if (message.chat.type !== 'private') {
      return;
    }

    const style = this.getUserStyle(userId);
    const tip = this.state.settings.bilingualReplies
      ? 'Please send a PDF file and I will rename it right away.\nእባክዎ የፒዲኤፍ (PDF) ፋይል ይላኩልኝ።'
      : 'Please send a PDF file and I will rename it right away.';

    await this.callTelegram('sendMessage', {
      chat_id: chatId,
      text: tip,
      reply_markup: this.buildStyleKeyboard(style),
    });
  }

  private async handleDocumentMessage(message: TelegramMessage): Promise<void> {
    const doc = message.document!;
    const chatId = message.chat.id;
    const threadId = message.message_thread_id;
    const userId = message.from?.id;
    const originalName = (doc.file_name || '').trim() || 'document.pdf';
    const isKnownPdf = isValidPdfFileName(originalName, doc.mime_type);
    const inspectBytes = !isKnownPdf && shouldInspectBytesForPdf(originalName, doc.mime_type);

    if (!isKnownPdf && !inspectBytes) {
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        ...(threadId ? { message_thread_id: threadId } : {}),
        text: this.state.settings.bilingualReplies
          ? '⚠️ Only PDF files are supported. Please send a .pdf document.\n⚠️ የሚደገፈው የPDF ፋይል ብቻ ነው።'
          : '⚠️ Only PDF files are supported. Please send a .pdf document.',
      }).catch(() => {});
      return;
    }

    if (doc.file_size && doc.file_size > MAX_TELEGRAM_FILE_BYTES) {
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        ...(threadId ? { message_thread_id: threadId } : {}),
        text: this.state.settings.bilingualReplies
          ? `⚠️ This file is ${formatBytes(doc.file_size)}. Telegram bots can only process files up to 20 MB.\n⚠️ ይህ ፋይል ${formatBytes(doc.file_size)} ነው፤ Telegram bot እስከ 20 MB ብቻ ይቀበላል።`
          : `⚠️ This file is ${formatBytes(doc.file_size)}. Telegram bots can only download files up to 20 MB.`,
      }).catch(() => {});
      return;
    }

    const startedAt = Date.now();
    const style = this.getUserStyle(userId);
    const isForwarded = Boolean(
      message.forward_origin ||
        message.forward_from ||
        message.forward_from_chat ||
        message.forward_sender_name ||
        message.forward_date
    );
    const rawCaption = message.caption?.trim();
    // Always keep the PDF's real filename when forwarded or when caption is from another bot
    const customCaption =
      rawCaption && shouldUseCaptionAsName(rawCaption, isForwarded)
        ? rawCaption
        : undefined;
    const renamedName = formatRenamedFilename(
      originalName,
      style,
      customCaption,
      this.state.settings.prefix
    );

    try {
      // Fire upload indicator in parallel with getFile for snappier UX
      const [, fileMetaRes] = await Promise.all([
        this.callTelegram('sendChatAction', {
          chat_id: chatId,
          ...(threadId ? { message_thread_id: threadId } : {}),
          action: 'upload_document',
        }).catch(() => {}),
        this.callTelegramWithRetry<TelegramFile>('getFile', () => ({
          file_id: doc.file_id,
        })),
      ]);

      const filePath = fileMetaRes.result?.file_path;
      if (!filePath || !this.token) {
        throw new Error('Could not retrieve file path from Telegram.');
      }

      // Download straight into memory with a single retry on transient failure
      const downloadUrl = `${TELEGRAM_API_ORIGIN}/file/bot${this.token}/${filePath}`;
      let fileBuffer: ArrayBuffer | null = null;
      let lastDownloadErr: unknown;
      for (let attempt = 0; attempt <= 1; attempt++) {
        try {
          const downloadRes = await fetch(downloadUrl, {
            signal: AbortSignal.timeout(45000),
          });
          if (!downloadRes.ok) {
            throw new Error(`Failed downloading PDF from Telegram (${downloadRes.status}).`);
          }
          fileBuffer = await downloadRes.arrayBuffer();
          break;
        } catch (err) {
          lastDownloadErr = err;
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }
      }
      if (!fileBuffer) {
        throw lastDownloadErr instanceof Error
          ? lastDownloadErr
          : new Error('Failed downloading file from Telegram.');
      }

      // Handle extensionless, octet-stream, or .bin files (such as @FaydaIdDownloaderbot uv.bin)
      let outputName = renamedName;
      let outputBytes: ArrayBuffer | Uint8Array = fileBuffer;
      let outputMime = 'application/pdf';

      if (inspectBytes && !hasPdfMagicBytes(fileBuffer)) {
        if (isJpegBytes(fileBuffer)) {
          const wrappedPdf = wrapJpegInPdf(fileBuffer);
          if (wrappedPdf) {
            outputBytes = wrappedPdf;
            outputName = renamedName;
            outputMime = 'application/pdf';
          } else {
            outputName = formatRenamedWithExtension(
              originalName,
              style,
              customCaption,
              this.state.settings.prefix,
              '.jpg'
            );
            outputMime = 'image/jpeg';
          }
        } else if (isPngBytes(fileBuffer)) {
          outputName = formatRenamedWithExtension(
            originalName,
            style,
            customCaption,
            this.state.settings.prefix,
            '.png'
          );
          outputMime = 'image/png';
        } else if (!isBlockedNonPdfFileName(originalName, doc.mime_type)) {
          // Accept any PDF-wrapper/bin/extensionless/unknown document and always return it cleanly as .pdf
          outputName = renamedName;
          outputMime = 'application/pdf';
        } else {
          await this.callTelegram('sendMessage', {
            chat_id: chatId,
            ...(threadId ? { message_thread_id: threadId } : {}),
            text: this.state.settings.bilingualReplies
              ? '⚠️ Only PDF files are supported. Please send a .pdf document.\n⚠️ የሚደገፈው የPDF ፋይል ብቻ ነው።'
              : '⚠️ Only PDF files are supported. Please send a .pdf document.',
          }).catch(() => {});
          return;
        }
      }

      const blobPart: BlobPart =
        outputBytes instanceof Uint8Array
          ? Uint8Array.from(outputBytes).buffer
          : outputBytes;
      const outputBlob = new Blob([blobPart], { type: outputMime });

      const captionParts: string[] = [];
      if (this.state.settings.includeReadyCaption) {
        captionParts.push(
          this.state.settings.bilingualReplies
            ? '✅ Your PDF is ready · የእርስዎ PDF ዝግጁ ነው።'
            : '✅ Your PDF is ready.'
        );
      }
      if (this.state.settings.includeBotTagInCaption && this.botInfo?.username) {
        captionParts.push(`@${this.botInfo.username}`);
      }

      const buildForm = (filename: string) => {
        const form = new FormData();
        form.append('chat_id', String(chatId));
        if (threadId) {
          form.append('message_thread_id', String(threadId));
        }
        form.append('disable_content_type_detection', 'true');
        form.append('document', outputBlob, filename);
        if (captionParts.length > 0) {
          form.append('caption', captionParts.join('\n'));
        }
        return form;
      };

      let finalSentName = outputName;
      try {
        await this.callTelegramWithRetry('sendDocument', () => buildForm(outputName), {
          timeoutMs: 90000,
          retries: 2,
        });
      } catch (uploadErr) {
        const coded = uploadErr as Error & { errorCode?: number };
        // If Telegram rejects a rare Unicode/special filename, fall back to a clean ASCII name so the user always gets their file
        if (coded.errorCode === 400) {
          const extMatch = outputName.match(/\.[a-z0-9]+$/i);
          const ext = extMatch ? extMatch[0].toLowerCase() : '.pdf';
          const asciiSafe = outputName
            .normalize('NFKD')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\s+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_+|_+$/g, '');
          const fallbackName =
            asciiSafe && asciiSafe.toLowerCase().endsWith(ext) && asciiSafe.length > ext.length
              ? asciiSafe
              : `${sanitizePrefix(this.state.settings.prefix)}_document${ext}`;
          finalSentName = fallbackName;
          await this.callTelegramWithRetry('sendDocument', () => buildForm(fallbackName), {
            timeoutMs: 90000,
            retries: 1,
          });
        } else {
          throw uploadErr;
        }
      }

      const durationMs = Math.max(1, Date.now() - startedAt);

      this.recordConversion({
        originalName,
        renamedName: finalSentName,
        fileSizeBytes: doc.file_size || fileBuffer.byteLength,
        style,
        source: 'telegram',
        durationMs,
        usedCustomCaption: Boolean(customCaption),
        userLabel: safeUserLabel(message.from),
        userId: userId ? String(userId) : undefined,
        username: message.from?.username,
      });

      if (this.state.settings.sendSuccessMessage) {
        await this.callTelegram('sendMessage', {
          chat_id: chatId,
          ...(threadId ? { message_thread_id: threadId } : {}),
          text: '✅ PDF sent successfully!',
        }).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error while renaming PDF.';
      this.lastError = msg;
      const isTooBig = /file is too big/i.test(msg);
      const replyText = isTooBig
        ? '⚠️ This PDF is larger than 20 MB. Telegram bots can only download files up to 20 MB.\n⚠️ ይህ PDF ከ 20 MB ይበልጣል፤ Telegram bot እስከ 20 MB ብቻ ይቀበላል።'
        : `❌ Could not process that PDF: ${msg}`;
      await this.callTelegram('sendMessage', {
        chat_id: chatId,
        ...(threadId ? { message_thread_id: threadId } : {}),
        text: replyText,
      }).catch(() => {});
    }
  }

  recordConversion(params: {
    originalName: string;
    renamedName: string;
    fileSizeBytes: number;
    style: NamingStyle;
    source: 'telegram' | 'web';
    durationMs: number;
    usedCustomCaption: boolean;
    userLabel: string;
    userId?: string;
    username?: string;
  }): ConversionRecord {
    const now = new Date().toISOString();
    const entry: ConversionRecord = {
      id: crypto.randomUUID(),
      originalName: params.originalName.slice(0, 200),
      renamedName: params.renamedName.slice(0, 200),
      fileSizeBytes: Math.max(0, Math.round(params.fileSizeBytes)),
      style: isValidNamingStyle(params.style) ? params.style : 'snake',
      source: params.source,
      durationMs: Math.max(0, Math.round(params.durationMs)),
      usedCustomCaption: Boolean(params.usedCustomCaption),
      userLabel: params.userLabel.slice(0, 80),
      userId: params.userId,
      timestamp: now,
    };

    this.state.history.unshift(entry);
    if (this.state.history.length > MAX_HISTORY_ITEMS) {
      this.state.history.length = MAX_HISTORY_ITEMS;
    }

    this.state.stats.totalConverted += 1;
    if (params.source === 'telegram') {
      this.state.stats.telegramConverted += 1;
    } else {
      this.state.stats.webConverted += 1;
    }
    this.state.stats.totalBytes += entry.fileSizeBytes;
    this.state.stats.totalDurationMs += entry.durationMs;

    if (params.userId) {
      if (!this.state.stats.uniqueUserIds.includes(params.userId)) {
        this.state.stats.uniqueUserIds.push(params.userId);
      }
      if (params.source === 'telegram' && USER_ID_PATTERN.test(params.userId)) {
        const prev = this.state.userUsage[params.userId];
        this.state.userUsage[params.userId] = {
          label: params.userLabel.slice(0, 80),
          username: params.username ?? prev?.username,
          pdfCount: (prev?.pdfCount || 0) + 1,
          totalBytes: (prev?.totalBytes || 0) + entry.fileSizeBytes,
          lastActiveAt: now,
        };
      }
    }

    this.scheduleSave();
    return entry;
  }

  updateSettings(patch: Partial<BotSettings>): BotSettings {
    if (patch.defaultStyle && isValidNamingStyle(patch.defaultStyle)) {
      this.state.settings.defaultStyle = patch.defaultStyle;
    }
    if (typeof patch.prefix === 'string') {
      this.state.settings.prefix = sanitizePrefix(patch.prefix);
    }
    if (typeof patch.sendSuccessMessage === 'boolean') {
      this.state.settings.sendSuccessMessage = patch.sendSuccessMessage;
    }
    if (typeof patch.bilingualReplies === 'boolean') {
      this.state.settings.bilingualReplies = patch.bilingualReplies;
    }
    if (typeof patch.includeReadyCaption === 'boolean') {
      this.state.settings.includeReadyCaption = patch.includeReadyCaption;
    }
    if (typeof patch.includeBotTagInCaption === 'boolean') {
      this.state.settings.includeBotTagInCaption = patch.includeBotTagInCaption;
    }
    if (typeof patch.requireApproval === 'boolean') {
      this.state.settings.requireApproval = patch.requireApproval;
    }
    this.scheduleSave();
    return { ...this.state.settings };
  }

  clearHistory(): void {
    this.state.history = [];
    this.scheduleSave();
  }

  private computeStats(): BotStats {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayConverted = this.state.history.filter((item) =>
      item.timestamp.startsWith(todayPrefix)
    ).length;

    const avg =
      this.state.stats.totalConverted > 0
        ? Math.round(this.state.stats.totalDurationMs / this.state.stats.totalConverted)
        : 0;

    return {
      totalConverted: this.state.stats.totalConverted,
      telegramConverted: this.state.stats.telegramConverted,
      webConverted: this.state.stats.webConverted,
      totalBytes: this.state.stats.totalBytes,
      averageDurationMs: avg,
      uniqueUsers: this.state.stats.uniqueUserIds.length,
      todayConverted,
    };
  }

  private computeUserUsageList(): UserUsageStat[] {
    const ids = new Set<string>([
      ...Object.keys(this.state.allowedUsers),
      ...Object.keys(this.state.userUsage),
    ]);
    const adminId = this.getEffectiveAdminId();
    if (adminId) ids.add(adminId);

    return Array.from(ids)
      .map((id) => {
        const usage = this.state.userUsage[id];
        const allowed = this.state.allowedUsers[id];
        const isOwner = adminId === id;
        return {
          userId: id,
          label: allowed?.label || usage?.label || (isOwner ? `Admin ${id}` : `User ${id}`),
          username: allowed?.username || usage?.username,
          pdfCount: usage?.pdfCount || 0,
          totalBytes: usage?.totalBytes || 0,
          lastActiveAt: usage?.lastActiveAt || allowed?.addedAt || '',
          isApproved: Boolean(allowed) || isOwner,
          isAdmin: isOwner,
        };
      })
      .sort((a, b) => {
        if (b.pdfCount !== a.pdfCount) return b.pdfCount - a.pdfCount;
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        return a.label.localeCompare(b.label);
      });
  }

  getStatus(): BotStatusResponse {
    const appUrl =
      process.env.APP_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() || '';
    const appUrlConfigured = /^https:\/\//i.test(appUrl) && !appUrl.includes('MY_APP_URL');
    const adminId = this.getEffectiveAdminId();
    const adminIdSource = this.getAdminIdSource();

    return {
      configured: Boolean(this.token),
      tokenSource: this.tokenSource,
      maskedToken: maskToken(this.token),
      connected: Boolean(this.token && this.botInfo),
      mode: this.mode,
      pollingActive: this.pollingActive,
      webhookUrl: this.webhookUrl,
      lastError: this.lastError,
      lastUpdateAt: this.lastUpdateAt,
      commandsSynced: this.commandsSynced,
      bot: this.botInfo,
      settings: {
        ...this.state.settings,
        adminUserId: adminId,
      },
      adminConfigured: Boolean(adminId),
      adminIdSource,
      claimCode: adminId ? null : this.claimCode,
      allowedUsers: Object.values(this.state.allowedUsers).sort((a, b) =>
        b.addedAt.localeCompare(a.addedAt)
      ),
      pendingUsers: Object.values(this.state.pendingUsers).sort((a, b) =>
        b.requestedAt.localeCompare(a.requestedAt)
      ),
      userUsage: this.computeUserUsageList(),
      stats: this.computeStats(),
      history: this.state.history.slice(0, 100),
      appUrlConfigured,
    };
  }
}
