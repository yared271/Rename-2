import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { EfaydaTelegramBot } from './src/server/telegramBot.ts';
import { formatRenamedFilename } from './src/lib/rename.ts';
import type { NamingStyle } from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const bot = new EfaydaTelegramBot();

function isSameOrigin(req: Request): boolean {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'efayda-dashboard') return true;

  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser / direct server health call

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    const host = (req.headers.host || '').toLowerCase();
    return originHost === forwardedHost || originHost === host;
  } catch {
    return false;
  }
}

function requireDashboardRequest(req: Request, res: Response, next: NextFunction): void {
  if (!isSameOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }
  next();
}

function parseStyle(value: unknown): NamingStyle {
  if (value === 'space' || value === 'snake' || value === 'prefix_space') {
    return value;
  }
  return 'snake';
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Lightweight health check for Render & UptimeRobot keep-alive pings
  app.get(['/health', '/api/health'], (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, uptime: Math.round(process.uptime()) });
  });

  // Public Telegram webhook endpoint — verified with secret token header
  app.post('/api/telegram/webhook', (req: Request, res: Response) => {
    const secretHeader = req.headers['x-telegram-bot-api-secret-token'];
    if (!bot.verifyWebhookSecret(secretHeader)) {
      res.status(401).json({ ok: false });
      return;
    }

    // Respond 200 immediately so Telegram does not retry while PDF relays
    res.status(200).json({ ok: true });

    const update = req.body;
    if (update && typeof update === 'object' && typeof update.update_id === 'number') {
      void bot.handleUpdate(update).catch(() => {
        // Error recorded inside bot.lastError
      });
    }
  });

  // Read live bot status (never includes raw bot token)
  app.get('/api/bot/status', (_req: Request, res: Response) => {
    res.json(bot.getStatus());
  });

  // Connect bot token securely into server memory and verify with getMe
  app.post('/api/bot/connect', requireDashboardRequest, async (req: Request, res: Response) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const autoStart = req.body?.autoStart !== false;
      const status = await bot.connect(token, 'runtime', autoStart);
      res.json(status);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to connect Telegram bot.',
      });
    }
  });

  // Disconnect and clear token from server memory
  app.post('/api/bot/disconnect', requireDashboardRequest, async (_req: Request, res: Response) => {
    try {
      const status = await bot.disconnect();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to disconnect bot.',
      });
    }
  });

  // Switch delivery mode: polling, webhook, or stopped
  app.post('/api/bot/mode', requireDashboardRequest, async (req: Request, res: Response) => {
    try {
      const requestedMode = req.body?.mode;
      if (requestedMode === 'polling') {
        await bot.startPolling();
      } else if (requestedMode === 'webhook') {
        const appUrl =
          process.env.APP_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() || '';
        await bot.setWebhook(appUrl);
      } else if (requestedMode === 'stopped') {
        await bot.stopAll();
      } else {
        res.status(400).json({ error: 'Invalid mode. Choose polling, webhook, or stopped.' });
        return;
      }
      res.json(bot.getStatus());
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not change bot mode.',
      });
    }
  });

  // Sync Telegram slash commands menu
  app.post('/api/bot/sync-commands', requireDashboardRequest, async (_req: Request, res: Response) => {
    try {
      await bot.syncBotCommands();
      res.json(bot.getStatus());
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not sync Telegram commands.',
      });
    }
  });

  // Update bot settings
  app.post('/api/bot/settings', requireDashboardRequest, (req: Request, res: Response) => {
    const body = req.body || {};
    bot.updateSettings({
      defaultStyle: body.defaultStyle ? parseStyle(body.defaultStyle) : undefined,
      prefix: typeof body.prefix === 'string' ? body.prefix : undefined,
      sendSuccessMessage:
        typeof body.sendSuccessMessage === 'boolean' ? body.sendSuccessMessage : undefined,
      bilingualReplies:
        typeof body.bilingualReplies === 'boolean' ? body.bilingualReplies : undefined,
      includeReadyCaption:
        typeof body.includeReadyCaption === 'boolean' ? body.includeReadyCaption : undefined,
      includeBotTagInCaption:
        typeof body.includeBotTagInCaption === 'boolean'
          ? body.includeBotTagInCaption
          : undefined,
      requireApproval:
        typeof body.requireApproval === 'boolean' ? body.requireApproval : undefined,
    });
    res.json(bot.getStatus());
  });

  // Update admin owner ID and approval requirement
  app.post('/api/bot/admin', requireDashboardRequest, (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const adminUserId =
        body.adminUserId === null
          ? null
          : typeof body.adminUserId === 'string'
            ? body.adminUserId
            : undefined;
      const requireApproval =
        typeof body.requireApproval === 'boolean' ? body.requireApproval : undefined;
      bot.setAdminConfig({ adminUserId, requireApproval });
      res.json(bot.getStatus());
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update admin configuration.',
      });
    }
  });

  // Add an approved Telegram user
  app.post('/api/bot/users', requireDashboardRequest, (req: Request, res: Response) => {
    try {
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const label = typeof req.body?.label === 'string' ? req.body.label.trim() : undefined;
      if (!userId) {
        res.status(400).json({ error: 'Telegram user ID is required.' });
        return;
      }
      bot.addAllowedUser(userId, { label: label || undefined, addedBy: 'dashboard' });
      res.json(bot.getStatus());
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to add user.',
      });
    }
  });

  // Remove an approved Telegram user
  app.delete('/api/bot/users/:userId', requireDashboardRequest, (req: Request, res: Response) => {
    const userId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
    if (!/^\d{4,20}$/.test(userId)) {
      res.status(400).json({ error: 'Telegram user ID must be numeric (4 to 20 digits).' });
      return;
    }
    const removed = bot.removeAllowedUser(userId);
    if (!removed) {
      res.status(404).json({ error: 'User not found in approved list.' });
      return;
    }
    res.json(bot.getStatus());
  });

  // Dismiss a pending access request
  app.delete('/api/bot/pending/:userId', requireDashboardRequest, (req: Request, res: Response) => {
    const userId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
    if (!/^\d{4,20}$/.test(userId)) {
      res.status(400).json({ error: 'Telegram user ID must be numeric (4 to 20 digits).' });
      return;
    }
    bot.dismissPendingUser(userId);
    res.json(bot.getStatus());
  });

  // Log browser-side instant PDF renames into shared stats/history
  app.post('/api/history/web', requireDashboardRequest, (req: Request, res: Response) => {
    const originalName = typeof req.body?.originalName === 'string' ? req.body.originalName.trim() : '';
    const customCaption =
      typeof req.body?.customCaption === 'string' ? req.body.customCaption.trim() : undefined;
    const style = parseStyle(req.body?.style);
    const fileSizeBytes = Number(req.body?.fileSizeBytes) || 0;
    const durationMs = Number(req.body?.durationMs) || 1;

    if (!originalName) {
      res.status(400).json({ error: 'Original filename is required.' });
      return;
    }

    const status = bot.getStatus();
    const renamedName = formatRenamedFilename(
      originalName,
      style,
      customCaption,
      status.settings.prefix
    );

    const record = bot.recordConversion({
      originalName,
      renamedName,
      fileSizeBytes,
      style,
      source: 'web',
      durationMs,
      usedCustomCaption: Boolean(customCaption),
      userLabel: 'Browser Test',
    });

    res.json({ record, status: bot.getStatus() });
  });

  // Clear conversion history
  app.delete('/api/history', requireDashboardRequest, (_req: Request, res: Response) => {
    bot.clearHistory();
    res.json(bot.getStatus());
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // Graceful shutdown
  const shutdown = () => {
    bot.stopPolling();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`eFayda Bot server running on http://localhost:${PORT}`);
    // Auto-connect in production/Render; keep dev preview idle so it never conflicts with Render
    const isRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
    if (isProduction || isRender || process.env.BOT_AUTO_START === 'true') {
      void bot.initFromEnv();
    }
  });
}

void startServer();
