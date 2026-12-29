import type { BotSettings, BotStatusResponse, NamingStyle } from '../types.ts';

const HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'efayda-dashboard',
};

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function fetchBotStatus(): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/status', { cache: 'no-store' });
  return handleJson<BotStatusResponse>(res);
}

export async function connectBot(token: string, autoStart = true): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/connect', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ token, autoStart }),
  });
  return handleJson<BotStatusResponse>(res);
}

export async function disconnectBot(): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/disconnect', {
    method: 'POST',
    headers: HEADERS,
  });
  return handleJson<BotStatusResponse>(res);
}

export async function changeBotMode(mode: 'polling' | 'webhook' | 'stopped'): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/mode', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ mode }),
  });
  return handleJson<BotStatusResponse>(res);
}

export async function syncBotCommands(): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/sync-commands', {
    method: 'POST',
    headers: HEADERS,
  });
  return handleJson<BotStatusResponse>(res);
}

export async function updateBotSettings(patch: Partial<BotSettings>): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/settings', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(patch),
  });
  return handleJson<BotStatusResponse>(res);
}

export async function logWebConversion(payload: {
  originalName: string;
  customCaption?: string;
  style: NamingStyle;
  fileSizeBytes: number;
  durationMs: number;
}): Promise<{ status: BotStatusResponse }> {
  const res = await fetch('/api/history/web', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(payload),
  });
  return handleJson<{ status: BotStatusResponse }>(res);
}

export async function clearBotHistory(): Promise<BotStatusResponse> {
  const res = await fetch('/api/history', {
    method: 'DELETE',
    headers: HEADERS,
  });
  return handleJson<BotStatusResponse>(res);
}

export async function updateAdminConfig(patch: {
  adminUserId?: string | null;
  requireApproval?: boolean;
}): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/admin', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(patch),
  });
  return handleJson<BotStatusResponse>(res);
}

export async function addAllowedUser(
  userId: string,
  label?: string
): Promise<BotStatusResponse> {
  const res = await fetch('/api/bot/users', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ userId, label }),
  });
  return handleJson<BotStatusResponse>(res);
}

export async function removeAllowedUser(userId: string): Promise<BotStatusResponse> {
  const res = await fetch(`/api/bot/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: HEADERS,
  });
  return handleJson<BotStatusResponse>(res);
}

export async function dismissPendingUser(userId: string): Promise<BotStatusResponse> {
  const res = await fetch(`/api/bot/pending/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: HEADERS,
  });
  return handleJson<BotStatusResponse>(res);
}
