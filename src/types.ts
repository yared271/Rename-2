export type NamingStyle = 'space' | 'snake' | 'prefix_space';

export type BotMode = 'polling' | 'webhook' | 'stopped';

export type ConversionSource = 'telegram' | 'web';

export interface BotSettings {
  defaultStyle: NamingStyle;
  prefix: string;
  sendSuccessMessage: boolean;
  bilingualReplies: boolean;
  includeReadyCaption: boolean;
  includeBotTagInCaption: boolean;
  requireApproval: boolean;
  adminUserId: string | null;
}

export interface AllowedUser {
  userId: string;
  label: string;
  username?: string;
  addedAt: string;
  addedBy: 'admin' | 'dashboard' | 'claim';
}

export interface PendingUser {
  userId: string;
  label: string;
  username?: string;
  requestedAt: string;
}

export interface UserUsageStat {
  userId: string;
  label: string;
  username?: string;
  pdfCount: number;
  totalBytes: number;
  lastActiveAt: string;
  isApproved: boolean;
  isAdmin: boolean;
}

export interface ConversionRecord {
  id: string;
  originalName: string;
  renamedName: string;
  fileSizeBytes: number;
  style: NamingStyle;
  source: ConversionSource;
  durationMs: number;
  usedCustomCaption: boolean;
  userLabel: string;
  userId?: string;
  timestamp: string;
}

export interface BotStats {
  totalConverted: number;
  telegramConverted: number;
  webConverted: number;
  totalBytes: number;
  averageDurationMs: number;
  uniqueUsers: number;
  todayConverted: number;
}

export interface BotInfo {
  id: number;
  username: string;
  firstName: string;
  canJoinGroups: boolean;
}

export interface BotStatusResponse {
  configured: boolean;
  tokenSource: 'env' | 'runtime' | 'none';
  maskedToken: string | null;
  connected: boolean;
  mode: BotMode;
  pollingActive: boolean;
  webhookUrl: string | null;
  lastError: string | null;
  lastUpdateAt: string | null;
  commandsSynced: boolean;
  bot: BotInfo | null;
  settings: BotSettings;
  adminConfigured: boolean;
  adminIdSource: 'env' | 'settings' | 'none';
  claimCode: string | null;
  allowedUsers: AllowedUser[];
  pendingUsers: PendingUser[];
  userUsage: UserUsageStat[];
  stats: BotStats;
  history: ConversionRecord[];
  appUrlConfigured: boolean;
}

export interface NavItem {
  id: 'overview' | 'users' | 'renamer' | 'history' | 'setup';
  label: string;
  amharic: string;
}
