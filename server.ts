import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { FirebaseStore, DEFAULT_BOT_SETTINGS } from './server/firebaseStore.ts';
import { TelegramBotEngine } from './server/botEngine.ts';
import { getGitHubStatus, pushProjectToGitHub } from './server/githubSync.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// When bundled to dist/server.mjs, __dirname ends with /dist — resolve project root safely.
const appRootDir =
  path.basename(__dirname) === 'dist' ? path.resolve(__dirname, '..') : __dirname;

const PORT = Number(process.env.PORT) || 3000;

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const store = new FirebaseStore();
  const botEngine = new TelegramBotEngine(store);

  // Fast health check endpoint for hosting platforms & UptimeRobot
  app.get('/health', (_req: Request, res: Response) => {
    const status = botEngine.getRuntimeStatus();
    res.json({
      ok: true,
      botEnabled: status.botEnabled,
      telegramConfigured: status.telegramConfigured,
      telegramConnected: status.telegramConnected,
      pollingActive: status.pollingActive,
      firebaseConnected: status.firebaseConnected,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // Dashboard snapshot
  app.get('/api/dashboard', (_req: Request, res: Response) => {
    res.json(botEngine.getDashboardSnapshot());
  });

  // Update bot rules & templates
  app.put('/api/settings', async (req: Request, res: Response) => {
    try {
      const updated = await botEngine.updateSettings(req.body || {});
      res.json({ ok: true, settings: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid settings' });
    }
  });

  // Reset all bot settings to defaults
  app.post('/api/settings/reset', async (_req: Request, res: Response) => {
    try {
      const updated = await botEngine.updateSettings({ ...DEFAULT_BOT_SETTINGS });
      res.json({ ok: true, settings: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Reset failed' });
    }
  });

  // Retry Firebase RTDB connection
  app.post('/api/firebase/reconnect', async (_req: Request, res: Response) => {
    const ok = await store.reconnect();
    res.json({ ok, status: botEngine.getRuntimeStatus() });
  });

  // Re-check / restart Telegram bot connection
  app.post('/api/bot/reconnect', async (_req: Request, res: Response) => {
    botEngine.stop();
    await botEngine.start();
    res.json({ ok: true, status: botEngine.getRuntimeStatus() });
  });

  // Turn bot ON or OFF (stops/starts Telegram polling immediately & persists in Firebase)
  app.post('/api/bot/toggle', async (req: Request, res: Response) => {
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json({ ok: false, error: 'enabled boolean is required.' });
      return;
    }
    try {
      const status = await botEngine.setBotEnabled(req.body.enabled);
      res.json({ ok: true, status });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to toggle bot state.',
      });
    }
  });

  // Start broadcast from dashboard (enforces single active broadcast)
  app.post('/api/broadcasts', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const targetScope =
      req.body?.targetScope === 'real_only' || req.body?.targetScope === 'simulator_only'
        ? req.body.targetScope
        : 'all';

    if (!text) {
      res.status(400).json({ ok: false, error: 'Broadcast message text is required.' });
      return;
    }

    try {
      const record = await botEngine.startBroadcast({
        text,
        initiatedBy: 'web_dashboard',
        targetScope,
        isSimulated: targetScope === 'simulator_only',
        notifyAdminInTelegram: targetScope !== 'simulator_only',
      });
      res.json({ ok: true, broadcast: record });
    } catch (err) {
      res.status(409).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Another broadcast is currently active.',
      });
    }
  });

  // Pause running broadcast
  app.post('/api/broadcasts/:id/pause', async (req: Request, res: Response) => {
    const updated = await botEngine.pauseBroadcast(String(req.params.id));
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Running broadcast not found.' });
      return;
    }
    res.json({ ok: true, broadcast: updated });
  });

  // Resume paused broadcast
  app.post('/api/broadcasts/:id/resume', async (req: Request, res: Response) => {
    const updated = await botEngine.resumeBroadcast(String(req.params.id));
    if (!updated) {
      res.status(409).json({ ok: false, error: 'Broadcast cannot be resumed right now.' });
      return;
    }
    res.json({ ok: true, broadcast: updated });
  });

  // Stop running or paused broadcast
  app.post('/api/broadcasts/:id/cancel', async (req: Request, res: Response) => {
    const stopped = await botEngine.cancelBroadcast(String(req.params.id));
    res.json({ ok: stopped });
  });

  // Toggle user blocked status or reset cooldown
  app.patch('/api/users/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (req.body?.fastForwardCooldown) {
      const updated = await botEngine.fastForwardUserCooldown(id);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'User not found' });
        return;
      }
      res.json({ ok: true, user: updated });
      return;
    }

    if (typeof req.body?.blocked === 'boolean') {
      const updated = await store.patchUser(id, { blocked: req.body.blocked });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'User not found' });
        return;
      }
      res.json({ ok: true, user: updated });
      return;
    }

    res.status(400).json({ ok: false, error: 'No valid update field provided' });
  });

  // Delete user record
  app.delete('/api/users/:id', async (req: Request, res: Response) => {
    await store.deleteUser(String(req.params.id));
    res.json({ ok: true });
  });

  // Manual admin reply to a specific user from dashboard
  app.post('/api/users/:id/reply', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ ok: false, error: 'Reply text is required.' });
      return;
    }
    const log = await botEngine.sendManualReplyToUser(String(req.params.id), text);
    if (!log) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    res.json({ ok: true, log });
  });

  // Simulator endpoints to test exact bot rules without waiting on real Telegram
  app.post('/api/simulator/user-message', async (req: Request, res: Response) => {
    const userId = String(req.body?.userId || '900101').trim();
    const firstName = String(req.body?.firstName || 'রাহিম').trim();
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : undefined;
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (!text) {
      res.status(400).json({ ok: false, error: 'Message text is required.' });
      return;
    }

    const result = await botEngine.simulateUserMessage({ userId, firstName, username, text });
    res.json({ ok: true, ...result, snapshot: botEngine.getDashboardSnapshot() });
  });

  app.post('/api/simulator/admin-message', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ ok: false, error: 'Admin message text is required.' });
      return;
    }
    const result = await botEngine.simulateAdminMessage(text);
    res.json({ ok: true, ...result, snapshot: botEngine.getDashboardSnapshot() });
  });

  app.post('/api/simulator/admin-callback', async (req: Request, res: Response) => {
    const callbackData = typeof req.body?.callbackData === 'string' ? req.body.callbackData.trim() : '';
    if (!callbackData) {
      res.status(400).json({ ok: false, error: 'callbackData is required.' });
      return;
    }
    const result = await botEngine.simulateAdminCallback(callbackData);
    res.json({ ok: true, ...result, snapshot: botEngine.getDashboardSnapshot() });
  });

  app.post('/api/simulator/clear-messages', async (_req: Request, res: Response) => {
    await store.clearMessages();
    res.json({ ok: true, snapshot: botEngine.getDashboardSnapshot() });
  });

  // Server-side GitHub sync (reads GITHUB_TOKEN strictly from process.env)
  app.get('/api/github/status', (_req: Request, res: Response) => {
    res.json(getGitHubStatus(appRootDir));
  });

  app.post('/api/github/push', async (req: Request, res: Response) => {
    try {
      const repoUrl = typeof req.body?.repoUrl === 'string' ? req.body.repoUrl.trim() : undefined;
      const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
      const commitMessage =
        typeof req.body?.commitMessage === 'string' ? req.body.commitMessage.trim() : undefined;

      const result = await pushProjectToGitHub({
        rootDir: appRootDir,
        repoInput: repoUrl,
        branch,
        commitMessage,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GitHub push failed.',
      });
    }
  });

  // Vite integration in development; static serving in production
  const distPath = path.join(appRootDir, 'dist');
  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
  const mountStaticDist = () => {
    if (!hasDistBuild) {
      app.get('*', (_req: Request, res: Response) => {
        res
          .status(200)
          .send('MeBit Telegram Bot Manager backend is running. Run "npm run build" to serve the web dashboard.');
      });
      return;
    }
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  };

  if (process.env.NODE_ENV === 'production') {
    mountStaticDist();
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (err) {
      console.warn(
        'Vite dev middleware unavailable; falling back to static dist build.',
        err instanceof Error ? err.message : String(err),
      );
      mountStaticDist();
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MeBit Telegram Bot Manager running on http://0.0.0.0:${PORT}`);
    void (async () => {
      try {
        await store.init();
        await botEngine.start();
        const status = botEngine.getRuntimeStatus();
        console.log(
          `[Startup] Mode=${process.env.NODE_ENV || 'development'} | Firebase=${status.firebaseConnected ? 'connected' : 'disconnected'} | Telegram=${status.telegramConnected ? `@${status.botUsername}` : status.telegramConfigured ? 'error' : 'missing TELEGRAM_BOT_TOKEN'} | AdminID=${status.adminChatId}`,
        );
      } catch (err) {
        console.error('[Startup] Background initialization failed:', err);
      }
    })();
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
