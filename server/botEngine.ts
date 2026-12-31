import crypto from 'crypto';
import type {
  BotMessageLog,
  BotRuntimeStatus,
  BotSettings,
  BotUser,
  BroadcastRecord,
  DashboardSnapshot,
  InlineButton,
} from '../src/types.ts';
import { FirebaseStore } from './firebaseStore.ts';

interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number;
  type: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
  caption?: string;
  reply_to_message?: TelegramMessage;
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
  callback_query?: TelegramCallbackQuery;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

export function formatBroadcastProgress(record: {
  totalUsers: number;
  sentCount: number;
  blockedCount: number;
  waitingCount: number;
  failedCount?: number;
  currentBatch?: number;
  totalBatches?: number;
  updatedAt: string;
  status?: string;
  lastRetryAfterSec?: number;
  rateLimitUntil?: string;
}): string {
  const total = Math.max(record.totalUsers, 0);
  const completedCount = record.sentCount + record.blockedCount + (record.failedCount || 0);
  const pct = total === 0 ? 100 : Math.min(100, Math.round((completedCount / total) * 100));

  let heading = `🕒 Sending of the broadcast post to ${total} users is started!`;
  if (record.status === 'paused') {
    heading = `⏸️ Broadcast to ${total} users is paused.`;
  } else if (record.status === 'cancelled') {
    heading = `⏹️ Broadcast to ${total} users was stopped.`;
  } else if (record.status === 'completed') {
    heading = `✅ Broadcast post to ${total} users is completed!`;
  }

  const lines = [
    heading,
    '',
    `Sent: ${record.sentCount} from ${total} (${pct}%)`,
    `Blocked: ${record.blockedCount}`,
    `Failed: ${record.failedCount || 0}`,
    `Waiting: ${record.waitingCount}`,
  ];

  if (record.totalBatches && record.totalBatches > 0) {
    lines.push(`Batch: ${Math.min(record.currentBatch || 1, record.totalBatches)} / ${record.totalBatches}`);
  }

  if (record.lastRetryAfterSec && record.rateLimitUntil) {
    const untilMs = new Date(record.rateLimitUntil).getTime();
    if (untilMs > Date.now()) {
      lines.push(`Rate limit wait (429): ${record.lastRetryAfterSec}s retry_after`);
    }
  }

  lines.push(`Date and time of statistics update: ${record.updatedAt}`);
  return lines.join('\n');
}

function buildBroadcastControlButtons(record: BroadcastRecord): InlineButton[][] | undefined {
  if (record.status === 'running') {
    return [
      [
        { text: '⏸️ Pause', callbackData: `bc_pause:${record.id}` },
        { text: '⏹️ Stop', callbackData: `bc_stop:${record.id}` },
      ],
    ];
  }
  if (record.status === 'paused') {
    return [
      [
        { text: '▶️ Resume', callbackData: `bc_resume:${record.id}` },
        { text: '⏹️ Stop', callbackData: `bc_stop:${record.id}` },
      ],
    ];
  }
  return undefined;
}

export class TelegramBotEngine {
  private readonly store: FirebaseStore;
  private token: string;
  private adminChatId: string;
  private pollingActive = false;
  private pollAbort = false;
  private updateOffset = 0;
  private telegramConnected = false;
  private botUsername?: string;
  private botFirstName?: string;
  private lastError?: string;
  private activeWorkerIds = new Set<string>();
  private pauseRequested = new Map<string, boolean>();
  private stopRequested = new Map<string, boolean>();
  private firstPollSinceWake = true;
  private wakeAtIso = new Date().toISOString();
  private lastPollErrorLogAt = 0;
  private pollAbortController: AbortController | null = null;
  private pollGeneration = 0;

  constructor(store: FirebaseStore) {
    this.store = store;
    this.token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    this.adminChatId = (process.env.ADMIN_CHAT_ID || '5569819998').trim();
  }

  private getApiBase(): string {
    return `https://api.telegram.org/bot${this.token}`;
  }

  private getEffectiveAdminChatId(): string {
    const override = this.store.getSettings().adminChatIdOverride?.trim();
    return override && /^-?\d+$/.test(override) ? override : this.adminChatId;
  }

  private isAdmin(chatId: string | number): boolean {
    return String(chatId) === String(this.getEffectiveAdminChatId());
  }

  private formatOutgoingText(text: string): { text: string; parse_mode?: 'HTML' } {
    if (this.store.getSettings().boldAllMessages !== false) {
      return {
        text: `<b>${escapeHtml(text)}</b>`,
        parse_mode: 'HTML',
      };
    }
    return { text };
  }

  private getOutgoingLogParseMode(): 'HTML' | 'plain' {
    return this.store.getSettings().boldAllMessages !== false ? 'HTML' : 'plain';
  }

  private async sendBotMessage(
    chatId: string | number,
    plainText: string,
    buttons?: InlineButton[][],
  ): Promise<TelegramApiResponse<TelegramMessage>> {
    const formatted = this.formatOutgoingText(plainText);
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text: formatted.text,
    };
    if (formatted.parse_mode) {
      payload.parse_mode = formatted.parse_mode;
    }
    if (buttons && buttons.length > 0) {
      payload.reply_markup = this.toTelegramReplyMarkup(buttons);
    }
    return this.tgCall<TelegramMessage>('sendMessage', payload);
  }

  private async editBotMessage(
    chatId: string | number,
    messageId: number,
    plainText: string,
    buttons?: InlineButton[][],
  ): Promise<TelegramApiResponse<TelegramMessage>> {
    const formatted = this.formatOutgoingText(plainText);
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text: formatted.text,
    };
    if (formatted.parse_mode) {
      payload.parse_mode = formatted.parse_mode;
    }
    if (buttons && buttons.length > 0) {
      payload.reply_markup = this.toTelegramReplyMarkup(buttons);
    }
    return this.tgCall<TelegramMessage>('editMessageText', payload);
  }

  private async registerAdminCommands(): Promise<void> {
    if (!this.telegramConnected) return;
    const effectiveAdmin = this.getEffectiveAdminChatId();
    await this.tgCall('setMyCommands', {
      scope: { type: 'chat', chat_id: Number(effectiveAdmin) || effectiveAdmin },
      commands: [
        { command: 'start', description: 'বট চালু করুন' },
        { command: 'broadcast', description: 'সকল ইউজারকে ব্রডকাস্ট পাঠান' },
        { command: 'stats', description: 'ইউজার ও ব্রডকাস্ট পরিসংখ্যান' },
        { command: 'cancel', description: 'চলমান ধাপ বাতিল করুন' },
      ],
    });
  }

  private async tgCall<T>(
    method: string,
    payload: Record<string, unknown>,
    externalSignal?: AbortSignal,
  ): Promise<TelegramApiResponse<T>> {
    if (!this.token) {
      return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not configured' };
    }
    try {
      const timeoutMs = method === 'getUpdates' ? 40_000 : 15_000;
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = externalSignal
        ? AbortSignal.any([timeoutSignal, externalSignal])
        : timeoutSignal;
      const response = await fetch(`${this.getApiBase()}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });
      const data = (await response.json()) as TelegramApiResponse<T>;
      return data;
    } catch (err) {
      return {
        ok: false,
        description: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private toTelegramReplyMarkup(buttons?: InlineButton[][]) {
    if (!buttons || buttons.length === 0) return undefined;
    return {
      inline_keyboard: buttons.map((row) =>
        row.map((btn) => ({ text: btn.text, callback_data: btn.callbackData })),
      ),
    };
  }

  async start(): Promise<void> {
    const gen = ++this.pollGeneration;
    this.wakeAtIso = new Date().toISOString();
    this.firstPollSinceWake = true;

    // Load persisted updateOffset so missed updates sent while sleeping are recovered!
    const meta = this.store.getMeta();
    this.updateOffset = meta.updateOffset || 0;
    await this.store.updateMeta({
      lastWakeAt: this.wakeAtIso,
      lastRecoveredUpdates: 0,
    });

    const settings = this.store.getSettings();
    if (settings.botEnabled === false) {
      this.pollAbort = true;
      this.pollingActive = false;
      this.lastError = undefined;
      console.log('[Telegram] Bot is OFF (paused from dashboard). Polling not started.');
      return;
    }

    // Resume any interrupted running broadcast from its saved queue index
    const active = this.store.getActiveBroadcast();
    if (active && active.status === 'running') {
      await this.store.updateMeta({ lastResumedBroadcastId: active.id });
      this.spawnBroadcastWorker(active.id, !active.isSimulated);
    }

    if (!this.token) {
      this.telegramConnected = false;
      this.pollingActive = false;
      this.lastError =
        'Add TELEGRAM_BOT_TOKEN in Settings → Secrets to connect your live Telegram bot.';
      console.warn('[Telegram] TELEGRAM_BOT_TOKEN is missing. Bot polling is disabled.');
      return;
    }

    const me = await this.tgCall<TelegramUser>('getMe', {});
    if (gen !== this.pollGeneration || this.store.getSettings().botEnabled === false) {
      return;
    }
    if (!me.ok || !me.result) {
      this.telegramConnected = false;
      this.pollingActive = false;
      this.lastError = me.description || 'Failed to verify Telegram bot token';
      console.error(`[Telegram] getMe failed: ${this.lastError}`);
      return;
    }

    this.telegramConnected = true;
    this.botUsername = me.result.username;
    this.botFirstName = me.result.first_name;
    this.lastError = undefined;

    await this.tgCall('setMyCommands', {
      commands: [{ command: 'start', description: 'বট চালু করুন' }],
    });

    await this.registerAdminCommands();

    // Crucial for sleep-mode recovery: NEVER drop pending updates!
    await this.tgCall('deleteWebhook', { drop_pending_updates: false });

    if (gen !== this.pollGeneration || this.store.getSettings().botEnabled === false) {
      return;
    }

    this.pollAbort = false;
    this.pollingActive = true;
    void this.pollLoop(gen);
  }

  stop(): void {
    this.pollGeneration += 1;
    this.pollAbort = true;
    this.pollingActive = false;
    if (this.pollAbortController) {
      this.pollAbortController.abort();
      this.pollAbortController = null;
    }
  }

  async setBotEnabled(enabled: boolean): Promise<BotRuntimeStatus> {
    await this.store.updateSettings({ botEnabled: enabled });
    if (enabled) {
      this.stop();
      await this.start();
    } else {
      this.stop();
      this.lastError = undefined;
      console.log('[Telegram] Bot turned OFF from dashboard. Polling stopped.');
    }
    return this.getRuntimeStatus();
  }

  private async pollLoop(gen: number): Promise<void> {
    while (!this.pollAbort && this.token && gen === this.pollGeneration) {
      const controller = new AbortController();
      this.pollAbortController = controller;
      try {
        const res = await this.tgCall<TelegramUpdate[]>(
          'getUpdates',
          {
            offset: this.updateOffset,
            timeout: this.firstPollSinceWake ? 5 : 25,
            allowed_updates: ['message', 'callback_query'],
          },
          controller.signal,
        );

        if (this.pollAbort || gen !== this.pollGeneration) {
          break;
        }

        if (!res.ok) {
          this.lastError = res.description || 'Polling error';
          const now = Date.now();
          if (now - this.lastPollErrorLogAt >= 30_000) {
            this.lastPollErrorLogAt = now;
            if (res.error_code === 409) {
              console.error(
                '[Telegram] 409 Conflict: Another server/instance (e.g. AI Studio preview) is polling this same bot token. Stop the other instance to receive updates here.',
              );
            } else {
              console.error(
                `[Telegram] Polling error (${res.error_code || 'network'}): ${this.lastError}`,
              );
            }
          }
          if (res.error_code === 429) {
            const waitSec = res.parameters?.retry_after || 3;
            await sleep(waitSec * 1000 + 300);
          } else if (res.error_code === 409) {
            await sleep(5000);
          } else {
            await sleep(3000);
          }
          continue;
        }

        this.telegramConnected = true;
        this.lastError = undefined;

        const updates = res.result || [];
        if (this.firstPollSinceWake) {
          this.firstPollSinceWake = false;
          if (updates.length > 0) {
            await this.store.updateMeta({
              lastRecoveredUpdates: updates.length,
            });
          }
        }

        for (const update of updates) {
          // Strict dedupe against persisted offset
          if (update.update_id < this.updateOffset) {
            continue;
          }

          try {
            if (update.callback_query) {
              await this.handleCallbackQuery(update.callback_query, false);
            } else if (update.message) {
              await this.handleIncomingMessage(update.message, false);
            }
          } catch (innerErr) {
            this.lastError =
              innerErr instanceof Error ? innerErr.message : String(innerErr);
          } finally {
            this.updateOffset = update.update_id + 1;
            // Persist offset immediately so restarts/sleep never lose or replay processed updates
            await this.store.updateMeta({ updateOffset: this.updateOffset });
          }

          // Small polite pacing when flushing a backlog after waking from sleep
          if (updates.length > 1) {
            await sleep(150);
          }
        }
      } catch (err) {
        if (this.pollAbort || gen !== this.pollGeneration) {
          break;
        }
        this.lastError = err instanceof Error ? err.message : String(err);
        await sleep(3000);
      } finally {
        if (this.pollAbortController === controller) {
          this.pollAbortController = null;
        }
      }
    }
    if (gen === this.pollGeneration) {
      this.pollingActive = false;
    }
  }

  private async logMessage(params: {
    userId: string;
    userName: string;
    direction: BotMessageLog['direction'];
    text: string;
    parseMode?: 'HTML' | 'plain';
    telegramMessageId?: number;
    isSimulated?: boolean;
    buttons?: InlineButton[][];
  }): Promise<BotMessageLog> {
    const entry: BotMessageLog = {
      id: makeId('msg'),
      userId: params.userId,
      userName: params.userName,
      direction: params.direction,
      text: params.text,
      parseMode: params.parseMode || 'plain',
      createdAt: new Date().toISOString(),
      telegramMessageId: params.telegramMessageId,
      isSimulated: params.isSimulated || false,
      buttons: params.buttons,
    };
    return this.store.appendMessage(entry);
  }

  private buildStartGreeting(firstName: string): string {
    const settings = this.store.getSettings();
    const safeName = firstName.trim() || 'বন্ধু';
    return settings.startGreetingTemplate.replace(/\{name\}/g, safeName);
  }

  async handleIncomingMessage(
    message: TelegramMessage,
    isSimulated: boolean,
  ): Promise<{ logs: BotMessageLog[] }> {
    const logs: BotMessageLog[] = [];
    const from = message.from;
    const chatId = String(message.chat.id);
    const userId = from ? String(from.id) : chatId;
    const firstName = from?.first_name || message.chat.first_name || 'User';
    const lastName = from?.last_name || message.chat.last_name || '';
    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || firstName;
    const rawText = (message.text || message.caption || '[মিডিয়া মেসেজ]').trim();
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    if (this.isAdmin(chatId)) {
      const adminLogs = await this.handleAdminMessage(message, rawText, isSimulated);
      if (adminLogs !== null) {
        return { logs: adminLogs };
      }
      return { logs };
    }

    // Register / reactivate user who actively messaged the bot (Telegram policy opt-in)
    let user = this.store.getUser(userId);
    if (!user) {
      user = {
        id: userId,
        chatId,
        firstName,
        lastName,
        username: from?.username,
        joinedAt: nowIso,
        lastMessageAt: nowIso,
        lastWaitReplyAt: 0,
        messagesSinceWait: 0,
        offlineNoticeSentForCycle: false,
        blocked: false,
        optedIn: true,
        messageCount: 1,
        source: isSimulated ? 'simulator' : 'telegram',
      };
    } else {
      user = {
        ...user,
        chatId,
        firstName,
        lastName: lastName || user.lastName,
        username: from?.username || user.username,
        lastMessageAt: nowIso,
        blocked: false,
        optedIn: true,
        messageCount: (user.messageCount || 0) + 1,
      };
    }
    await this.store.upsertUser(user);

    logs.push(
      await this.logMessage({
        userId,
        userName: fullName,
        direction: 'in',
        text: rawText,
        telegramMessageId: message.message_id,
        isSimulated,
      }),
    );

    const settings = this.store.getSettings();

    // Always forward user message immediately to Admin Chat ID (even for messages recovered from sleep)
    const effectiveAdminId = this.getEffectiveAdminChatId();
    if (settings.autoForwardEnabled) {
      if (!isSimulated && this.telegramConnected) {
        const fwd = await this.tgCall<TelegramMessage>('forwardMessage', {
          chat_id: effectiveAdminId,
          from_chat_id: chatId,
          message_id: message.message_id,
        });
        if (fwd.ok && fwd.result) {
          await this.store.saveForwardMapping(fwd.result.message_id, userId);
        } else {
          const usernameLabel = from?.username ? ` (@${from.username})` : '';
          const fallbackText = `📩 নতুন মেসেজ — ${fullName}${usernameLabel} (ID: ${userId})\n\n${rawText}`;
          const sentNote = await this.sendBotMessage(effectiveAdminId, fallbackText);
          if (sentNote.ok && sentNote.result) {
            await this.store.saveForwardMapping(sentNote.result.message_id, userId);
          }
        }
      }

      logs.push(
        await this.logMessage({
          userId,
          userName: fullName,
          direction: 'forwarded',
          text: `ফরওয়ার্ড → এডমিন (${effectiveAdminId}): ${fullName} — "${rawText}"`,
          isSimulated,
        }),
      );
    }

    // Rule 1: /start greeting (bold)
    if (/^\/start(\s|$|@)/i.test(rawText)) {
      const greeting = this.buildStartGreeting(firstName);
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(chatId, greeting);
      }
      logs.push(
        await this.logMessage({
          userId,
          userName: fullName,
          direction: 'out',
          text: greeting,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
      return { logs };
    }

    // Rule 2: Bold hourly wait reply ("কিছুক্ষণ অপেক্ষা করুন..")
    const cooldownMs = Math.max(1, settings.cooldownMinutes) * 60 * 1000;
    const elapsed = nowMs - (user.lastWaitReplyAt || 0);

    if (user.lastWaitReplyAt === 0 || elapsed >= cooldownMs) {
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(chatId, settings.waitReplyText);
      }
      await this.store.patchUser(userId, {
        lastWaitReplyAt: nowMs,
        messagesSinceWait: 0,
        offlineNoticeSentForCycle: false,
      });

      logs.push(
        await this.logMessage({
          userId,
          userName: fullName,
          direction: 'auto_reply',
          text: settings.waitReplyText,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
      return { logs };
    }

    // Rule 3: Within 1-hour window -> offline follow-up after N messages once per cycle (bold)
    const nextCount = (user.messagesSinceWait || 0) + 1;
    const triggerAt = Math.max(1, settings.offlineTriggerCount);

    if (nextCount >= triggerAt && !user.offlineNoticeSentForCycle) {
      const offlineMsg = settings.offlineFollowUpText;
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(chatId, offlineMsg);
      }
      await this.store.patchUser(userId, {
        messagesSinceWait: nextCount,
        offlineNoticeSentForCycle: true,
      });
      logs.push(
        await this.logMessage({
          userId,
          userName: fullName,
          direction: 'auto_reply',
          text: offlineMsg,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
    } else {
      await this.store.patchUser(userId, {
        messagesSinceWait: nextCount,
      });
    }

    return { logs };
  }

  private async handleAdminMessage(
    message: TelegramMessage,
    rawText: string,
    isSimulated: boolean,
  ): Promise<BotMessageLog[] | null> {
    const logs: BotMessageLog[] = [];
    const adminChatId = String(message.chat.id);
    const session = this.store.getAdminSession(adminChatId);

    logs.push(
      await this.logMessage({
        userId: adminChatId,
        userName: 'Admin',
        direction: 'in',
        text: rawText,
        isSimulated,
      }),
    );

    // Reply-back routing: Admin replied directly to a forwarded message
    if (message.reply_to_message && !rawText.startsWith('/')) {
      const targetUserId = this.store.getForwardedUserId(message.reply_to_message.message_id);
      if (targetUserId) {
        const targetUser = this.store.getUser(targetUserId);
        if (targetUser) {
          if (!isSimulated && this.telegramConnected && targetUser.source === 'telegram') {
            const res = await this.sendBotMessage(targetUser.chatId, rawText);
            if (!res.ok && res.error_code === 403) {
              await this.store.patchUser(targetUser.id, { blocked: true, optedIn: false });
            }
          }
          logs.push(
            await this.logMessage({
              userId: targetUser.id,
              userName: targetUser.firstName,
              direction: 'admin_reply',
              text: rawText,
              parseMode: this.getOutgoingLogParseMode(),
              isSimulated,
            }),
          );
          return logs;
        }
      }
    }

    if (/^\/cancel(\s|$|@)/i.test(rawText)) {
      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'idle',
        draftText: '',
        updatedAt: new Date().toISOString(),
      });
      const text = '❌ চলমান ব্রডকাস্ট প্রক্রিয়া বাতিল করা হয়েছে।';
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
      return logs;
    }

    if (/^\/broadcast(\s|$|@)/i.test(rawText)) {
      const existingActive = this.store.getActiveBroadcast();
      if (existingActive) {
        const text = `⚠️ একটি ব্রডকাস্ট ইতোমধ্যেই ${
          existingActive.status === 'paused' ? 'বিরতিতে (Paused)' : 'চলমান (Running)'
        } আছে।\n\nনতুন ব্রডকাস্ট শুরু করার আগে বর্তমানটি শেষ করুন অথবা বন্ধ (Stop) করুন।`;
        const buttons = buildBroadcastControlButtons(existingActive);
        if (!isSimulated && this.telegramConnected) {
          await this.sendBotMessage(adminChatId, text, buttons);
        }
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'out',
            text,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
            buttons,
          }),
        );
        return logs;
      }

      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'awaiting_broadcast_text',
        draftText: '',
        updatedAt: new Date().toISOString(),
      });

      const settings = this.store.getSettings();
      const basePrompt =
        settings.broadcastPromptText?.trim() ||
        '📢 ব্রডকাস্ট মোড চালু হয়েছে!\n\nআপনি সকল সক্রিয় ইউজারকে যে মেসেজটি পাঠাতে চান তা এখন লিখে পাঠান।';
      const promptText = `${basePrompt}\n(নিয়ম: প্রতি মেসেজে ${Math.max(1000, settings.broadcastDelayMs) / 1000}s বিরতি · প্রতি ${settings.broadcastBatchSize}টি মেসেজে ${settings.broadcastBatchPauseMs / 1000}s বিরতি)`;
      const buttons: InlineButton[][] = [
        [{ text: '❌ বাতিল করুন', callbackData: 'bc_cancel' }],
      ];

      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, promptText, buttons);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text: promptText,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return logs;
    }

    if (/^\/stats(\s|$|@)/i.test(rawText)) {
      const text = this.buildStatsSummaryText();
      const buttons: InlineButton[][] = [
        [
          { text: '📢 নতুন ব্রডকাস্ট', callbackData: 'bc_new' },
          { text: '🔄 রিফ্রেশ', callbackData: 'bc_stats_refresh' },
        ],
      ];
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text, buttons);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return logs;
    }

    if (/^\/start(\s|$|@)/i.test(rawText)) {
      const text =
        this.store.getSettings().adminWelcomeText?.trim() ||
        '👋 স্বাগতম এডমিন!\n\nএই চ্যাটে সকল ইউজারের মেসেজ ফরওয়ার্ড হয়ে আসবে। কোনো ফরওয়ার্ড মেসেজে রিপ্লাই দিলে তা সরাসরি সেই ইউজারের কাছে পৌঁছে যাবে।\n\nনিচের বাটন থেকে ব্রডকাস্ট বা পরিসংখ্যান দেখুন:';
      const buttons: InlineButton[][] = [
        [
          { text: '📢 ব্রডকাস্ট শুরু করুন', callbackData: 'bc_new' },
          { text: '📊 পরিসংখ্যান দেখুন', callbackData: 'bc_stats_refresh' },
        ],
      ];
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text, buttons);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return logs;
    }

    if (session.step === 'awaiting_broadcast_text') {
      const users = this.getEligibleBroadcastUsers(isSimulated ? 'all' : 'real_only');
      const total = users.length;
      const previewText = [
        `👁️ ব্রডকাস্ট প্রিভিউ — মোট ${total} জন সক্রিয় ইউজার পাবেন`,
        '────────────────────',
        rawText,
        '────────────────────',
        'নিচের বাটনে ক্লিক করে পরবর্তী ধাপ নির্বাচন করুন:',
      ].join('\n');

      const buttons: InlineButton[][] = [
        [{ text: `🚀 এখনই ব্রডকাস্ট করুন (${total} জন)`, callbackData: 'bc_send' }],
        [
          { text: '✏️ আবার লিখুন', callbackData: 'bc_edit' },
          { text: '❌ বাতিল করুন', callbackData: 'bc_cancel' },
        ],
      ];

      let previewMessageId: number | undefined;
      if (!isSimulated && this.telegramConnected) {
        const res = await this.sendBotMessage(adminChatId, previewText, buttons);
        if (res.ok && res.result) {
          previewMessageId = res.result.message_id;
        }
      }

      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'awaiting_broadcast_confirm',
        draftText: rawText,
        previewMessageId,
        updatedAt: new Date().toISOString(),
      });

      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text: previewText,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return logs;
    }

    return logs;
  }

  async handleCallbackQuery(
    query: TelegramCallbackQuery,
    isSimulated: boolean,
  ): Promise<{ logs: BotMessageLog[]; broadcast?: BroadcastRecord }> {
    const logs: BotMessageLog[] = [];
    const data = query.data || '';
    const adminChatId = String(query.message?.chat.id || query.from.id);

    if (!isSimulated && this.telegramConnected) {
      await this.tgCall('answerCallbackQuery', { callback_query_id: query.id });
    }

    if (!this.isAdmin(adminChatId)) {
      return { logs };
    }

    if (data === 'bc_cancel') {
      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'idle',
        draftText: '',
        updatedAt: new Date().toISOString(),
      });
      const text = '❌ ব্রডকাস্ট বাতিল করা হয়েছে।';
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
      return { logs };
    }

    if (data === 'bc_new' || data === 'bc_edit') {
      const existingActive = this.store.getActiveBroadcast();
      if (existingActive) {
        const text =
          '⚠️ একটি ব্রডকাস্ট ইতোমধ্যেই চলছে বা বিরতিতে আছে। নতুনটি শুরু করার আগে বর্তমানটি Stop করুন।';
        const buttons = buildBroadcastControlButtons(existingActive);
        if (!isSimulated && this.telegramConnected) {
          await this.sendBotMessage(adminChatId, text, buttons);
        }
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'out',
            text,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
            buttons,
          }),
        );
        return { logs };
      }

      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'awaiting_broadcast_text',
        draftText: '',
        updatedAt: new Date().toISOString(),
      });
      const text =
        data === 'bc_edit'
          ? '✏️ নতুন করে ব্রডকাস্ট মেসেজটি লিখে পাঠান:'
          : this.store.getSettings().broadcastPromptText?.trim() ||
            '📢 ব্রডকাস্ট শুরু করতে আপনার মেসেজটি লিখে পাঠান:';
      const buttons: InlineButton[][] = [
        [{ text: '❌ বাতিল করুন', callbackData: 'bc_cancel' }],
      ];
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text, buttons);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return { logs };
    }

    if (data === 'bc_stats_refresh') {
      const text = this.buildStatsSummaryText();
      const buttons: InlineButton[][] = [
        [
          { text: '📢 নতুন ব্রডকাস্ট', callbackData: 'bc_new' },
          { text: '🔄 রিফ্রেশ', callbackData: 'bc_stats_refresh' },
        ],
      ];
      if (!isSimulated && this.telegramConnected) {
        await this.sendBotMessage(adminChatId, text, buttons);
      }
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
          buttons,
        }),
      );
      return { logs };
    }

    if (data.startsWith('bc_pause:')) {
      const bcId = data.slice('bc_pause:'.length);
      const updated = await this.pauseBroadcast(bcId);
      if (updated) {
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'broadcast',
            text: updated.progressText,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
            buttons: buildBroadcastControlButtons(updated),
          }),
        );
      }
      return { logs, broadcast: updated || undefined };
    }

    if (data.startsWith('bc_resume:')) {
      const bcId = data.slice('bc_resume:'.length);
      const updated = await this.resumeBroadcast(bcId);
      if (updated) {
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'broadcast',
            text: updated.progressText,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
            buttons: buildBroadcastControlButtons(updated),
          }),
        );
      }
      return { logs, broadcast: updated || undefined };
    }

    if (data.startsWith('bc_stop:')) {
      const bcId = data.slice('bc_stop:'.length);
      const stopped = await this.cancelBroadcast(bcId);
      const text = stopped
        ? `⏹️ ব্রডকাস্ট বন্ধ করা হয়েছে (${bcId})।`
        : `ℹ️ এই ব্রডকাস্টটি এখন সক্রিয় নেই (${bcId})।`;
      logs.push(
        await this.logMessage({
          userId: adminChatId,
          userName: 'Admin',
          direction: 'out',
          text,
          parseMode: this.getOutgoingLogParseMode(),
          isSimulated,
        }),
      );
      return { logs };
    }

    if (data === 'bc_send') {
      const session = this.store.getAdminSession(adminChatId);
      if (!session.draftText.trim()) {
        const text = '⚠️ কোনো ব্রডকাস্ট মেসেজ পাওয়া যায়নি। আবার /broadcast দিন।';
        if (!isSimulated && this.telegramConnected) {
          await this.sendBotMessage(adminChatId, text);
        }
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'out',
            text,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
          }),
        );
        return { logs };
      }

      const draftText = session.draftText;
      await this.store.saveAdminSession({
        chatId: adminChatId,
        step: 'idle',
        draftText: '',
        updatedAt: new Date().toISOString(),
      });

      try {
        const broadcast = await this.startBroadcast({
          text: draftText,
          initiatedBy: isSimulated ? 'admin_simulator' : 'telegram_admin',
          targetScope: isSimulated ? 'all' : 'real_only',
          isSimulated,
          notifyAdminInTelegram: !isSimulated && this.telegramConnected,
        });

        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'broadcast',
            text: broadcast.progressText,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
            buttons: buildBroadcastControlButtons(broadcast),
          }),
        );
        return { logs, broadcast };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ব্রডকাস্ট শুরু করা যায়নি।';
        if (!isSimulated && this.telegramConnected) {
          await this.sendBotMessage(adminChatId, msg);
        }
        logs.push(
          await this.logMessage({
            userId: adminChatId,
            userName: 'Admin',
            direction: 'out',
            text: msg,
            parseMode: this.getOutgoingLogParseMode(),
            isSimulated,
          }),
        );
        return { logs };
      }
    }

    return { logs };
  }

  // Telegram Policy: Only active opted-in users who started/messaged the bot
  private getEligibleBroadcastUsers(scope: 'all' | 'real_only' | 'simulator_only'): BotUser[] {
    const all = this.store.listUsers();
    const scoped =
      scope === 'real_only'
        ? all.filter((u) => u.source === 'telegram')
        : scope === 'simulator_only'
          ? all.filter((u) => u.source === 'simulator')
          : all;

    return scoped.filter((u) => !u.blocked && u.optedIn !== false);
  }

  private buildStatsSummaryText(): string {
    const users = this.store.listUsers();
    const blocked = users.filter((u) => u.blocked).length;
    const active = users.length - blocked;
    const lastBc = this.store.listBroadcasts()[0];

    const lines = [
      '📊 বট ও ফায়ারবেস পরিসংখ্যান',
      `মোট ইউজার: ${users.length}`,
      `সক্রিয় ইউজার (ব্রডকাস্টযোগ্য): ${active}`,
      `ব্লক করা / Inactive ইউজার: ${blocked}`,
      `মেসেজ লগ: ${this.store.listMessages(250).length}`,
    ];

    if (lastBc) {
      lines.push('', 'সর্বশেষ ব্রডকাস্ট:', lastBc.progressText);
    }

    return lines.join('\n');
  }

  async pauseBroadcast(broadcastId: string): Promise<BroadcastRecord | null> {
    const bc = this.store.getBroadcast(broadcastId);
    if (!bc || bc.status !== 'running') return null;
    this.pauseRequested.set(broadcastId, true);
    bc.status = 'paused';
    bc.pausedAt = new Date().toISOString();
    bc.updatedAt = bc.pausedAt;
    bc.progressText = formatBroadcastProgress(bc);
    await this.store.saveBroadcast(bc);
    await this.updateTelegramProgressMessage(bc);
    return bc;
  }

  async resumeBroadcast(broadcastId: string): Promise<BroadcastRecord | null> {
    const bc = this.store.getBroadcast(broadcastId);
    if (!bc || bc.status !== 'paused') return null;

    // Ensure no other running broadcast exists
    const otherActive = this.store
      .listBroadcasts()
      .find((b) => b.id !== bc.id && b.status === 'running');
    if (otherActive) return null;

    this.pauseRequested.set(broadcastId, false);
    this.stopRequested.set(broadcastId, false);
    bc.status = 'running';
    bc.pausedAt = undefined;
    bc.updatedAt = new Date().toISOString();
    bc.progressText = formatBroadcastProgress(bc);
    await this.store.saveBroadcast(bc);
    await this.updateTelegramProgressMessage(bc);
    this.spawnBroadcastWorker(bc.id, !bc.isSimulated);
    return bc;
  }

  async cancelBroadcast(broadcastId: string): Promise<boolean> {
    const bc = this.store.getBroadcast(broadcastId);
    if (!bc || (bc.status !== 'running' && bc.status !== 'paused')) return false;
    this.stopRequested.set(broadcastId, true);
    this.pauseRequested.set(broadcastId, false);

    // If paused, finalize immediately because no worker loop is running
    if (bc.status === 'paused' || !this.activeWorkerIds.has(broadcastId)) {
      bc.status = 'cancelled';
      bc.waitingCount = Math.max(0, bc.totalUsers - bc.currentIndex);
      bc.updatedAt = new Date().toISOString();
      bc.completedAt = bc.updatedAt;
      bc.progressText = formatBroadcastProgress(bc);
      await this.store.saveBroadcast(bc);
      await this.updateTelegramProgressMessage(bc);
    }
    return true;
  }

  async startBroadcast(params: {
    text: string;
    initiatedBy: string;
    targetScope: 'all' | 'real_only' | 'simulator_only';
    isSimulated?: boolean;
    notifyAdminInTelegram?: boolean;
  }): Promise<BroadcastRecord> {
    // Enforce rule: only one active broadcast at a time
    const active = this.store.getActiveBroadcast();
    if (active) {
      throw new Error(
        `A broadcast is already ${active.status}. Pause, resume, or stop it before starting a new one.`,
      );
    }

    const targets = this.getEligibleBroadcastUsers(params.targetScope);
    const uniqueQueue = Array.from(new Set(targets.map((u) => u.id)));
    const total = uniqueQueue.length;
    const settings = this.store.getSettings();
    const messageDelayMs = Math.max(1000, settings.broadcastDelayMs || 1000);
    const batchSize = Math.max(1, Math.min(20, settings.broadcastBatchSize || 20));
    const batchPauseMs = Math.max(5000, settings.broadcastBatchPauseMs || 5000);
    const totalBatches = total === 0 ? 0 : Math.ceil(total / batchSize);
    const nowIso = new Date().toISOString();
    const id = makeId('bc');

    const record: BroadcastRecord = {
      id,
      text: params.text.trim(),
      status: total === 0 ? 'completed' : 'running',
      totalUsers: total,
      sentCount: 0,
      blockedCount: 0,
      waitingCount: total,
      failedCount: 0,
      currentIndex: 0,
      queue: uniqueQueue,
      deliveredUserIds: {},
      processedUserIds: {},
      batchSize,
      messageDelayMs,
      batchPauseMs,
      currentBatch: total === 0 ? 0 : 1,
      totalBatches,
      startedAt: nowIso,
      updatedAt: nowIso,
      completedAt: total === 0 ? nowIso : undefined,
      initiatedBy: params.initiatedBy,
      adminChatId: this.getEffectiveAdminChatId(),
      isSimulated: params.isSimulated || false,
      targetScope: params.targetScope,
      progressText: formatBroadcastProgress({
        totalUsers: total,
        sentCount: 0,
        blockedCount: 0,
        failedCount: 0,
        waitingCount: total,
        currentBatch: total === 0 ? 0 : 1,
        totalBatches,
        updatedAt: nowIso,
        status: total === 0 ? 'completed' : 'running',
      }),
    };

    await this.store.saveBroadcast(record);
    this.pauseRequested.set(id, false);
    this.stopRequested.set(id, false);

    if (params.notifyAdminInTelegram && this.telegramConnected) {
      const sent = await this.sendBotMessage(
        this.getEffectiveAdminChatId(),
        record.progressText,
        buildBroadcastControlButtons(record),
      );
      if (sent.ok && sent.result) {
        record.progressMessageId = sent.result.message_id;
        await this.store.saveBroadcast(record);
      }
    }

    if (total > 0) {
      this.spawnBroadcastWorker(id, Boolean(params.notifyAdminInTelegram));
    }

    return record;
  }

  private async updateTelegramProgressMessage(record: BroadcastRecord): Promise<void> {
    if (record.isSimulated || !record.progressMessageId || !this.telegramConnected) return;
    await this.editBotMessage(
      record.adminChatId || this.getEffectiveAdminChatId(),
      record.progressMessageId,
      record.progressText,
      buildBroadcastControlButtons(record),
    );
  }

  private spawnBroadcastWorker(broadcastId: string, notifyAdminInTelegram: boolean): void {
    if (this.activeWorkerIds.has(broadcastId)) return;
    this.activeWorkerIds.add(broadcastId);
    void this.executeBroadcastWorker(broadcastId, notifyAdminInTelegram).finally(() => {
      this.activeWorkerIds.delete(broadcastId);
    });
  }

  private async sleepInterruptible(broadcastId: string, ms: number): Promise<void> {
    let remaining = Math.max(0, ms);
    while (remaining > 0) {
      if (this.pauseRequested.get(broadcastId) || this.stopRequested.get(broadcastId)) {
        return;
      }
      const chunk = Math.min(250, remaining);
      await sleep(chunk);
      remaining -= chunk;
    }
  }

  private async executeBroadcastWorker(
    broadcastId: string,
    notifyAdminInTelegram: boolean,
  ): Promise<void> {
    const record = this.store.getBroadcast(broadcastId);
    if (!record) return;

    const messageDelayMs = Math.max(1000, record.messageDelayMs || 1000);
    const batchSize = Math.max(1, Math.min(20, record.batchSize || 20));
    const batchPauseMs = Math.max(5000, record.batchPauseMs || 5000);
    let lastEditMs = Date.now();
    let sentInCurrentBatch = 0;

    while (record.currentIndex < record.queue.length) {
      if (this.stopRequested.get(broadcastId)) {
        record.status = 'cancelled';
        break;
      }
      if (this.pauseRequested.get(broadcastId)) {
        record.status = 'paused';
        break;
      }

      const idx = record.currentIndex;
      const userId = record.queue[idx];
      record.currentBatch = Math.floor(idx / batchSize) + 1;

      // Deduplication check: never send twice to the same user in the same broadcast
      if (record.deliveredUserIds[userId] || record.processedUserIds[userId]) {
        record.currentIndex += 1;
        record.waitingCount = Math.max(0, record.totalUsers - record.currentIndex);
        continue;
      }

      const user = this.store.getUser(userId);
      if (!user || user.blocked || user.optedIn === false) {
        record.blockedCount += 1;
        record.processedUserIds[userId] = true;
      } else if (user.source === 'telegram' && !record.isSimulated) {
        if (!this.telegramConnected) {
          // Pause safely if Telegram disconnects instead of silently dropping users
          record.status = 'paused';
          record.lastError = 'Telegram bot disconnected. Broadcast paused safely.';
          break;
        }

        let delivered = false;
        let serverRetries = 0;
        let rateRetries = 0;

        while (!delivered) {
          if (this.stopRequested.get(broadcastId) || this.pauseRequested.get(broadcastId)) {
            break;
          }

          const res = await this.sendBotMessage(user.chatId, record.text);

          if (res.ok) {
            record.sentCount += 1;
            record.deliveredUserIds[userId] = true;
            record.processedUserIds[userId] = true;
            record.lastRetryAfterSec = undefined;
            record.rateLimitUntil = undefined;
            delivered = true;
            sentInCurrentBatch += 1;
          } else if (res.error_code === 429) {
            // Highest priority: always obey Telegram's retry_after duration
            rateRetries += 1;
            const retryAfterSec = Math.max(1, res.parameters?.retry_after || 5);
            record.lastRetryAfterSec = retryAfterSec;
            record.rateLimitUntil = new Date(Date.now() + retryAfterSec * 1000 + 300).toISOString();
            record.updatedAt = new Date().toISOString();
            record.progressText = formatBroadcastProgress(record);
            await this.store.saveBroadcast(record);
            if (notifyAdminInTelegram) {
              await this.updateTelegramProgressMessage(record);
            }
            await this.sleepInterruptible(broadcastId, retryAfterSec * 1000 + 300);
            if (rateRetries >= 6) {
              record.status = 'paused';
              record.lastError = `Paused after repeated 429 rate limits (retry_after=${retryAfterSec}s).`;
              break;
            }
          } else if (res.error_code === 403) {
            // Mark user inactive / blocked in Firebase
            record.blockedCount += 1;
            record.processedUserIds[userId] = true;
            await this.store.patchUser(user.id, { blocked: true, optedIn: false });
            delivered = true;
          } else if ((res.error_code || 0) >= 500 && serverRetries < 3) {
            serverRetries += 1;
            const backoff = 1500 * Math.pow(2, serverRetries - 1);
            await this.sleepInterruptible(broadcastId, backoff);
          } else {
            // Permanent error (e.g., 400 chat not found) -> skip user safely
            record.failedCount += 1;
            record.lastError = res.description || `Error ${res.error_code || 'unknown'}`;
            record.processedUserIds[userId] = true;
            delivered = true;
          }
        }

        if (this.stopRequested.get(broadcastId)) {
          record.status = 'cancelled';
          break;
        }
        if (this.pauseRequested.get(broadcastId) || record.status === 'paused') {
          record.status = 'paused';
          break;
        }
      } else {
        // Simulator user delivery follows the exact same 1s delay & batch pacing rules
        record.sentCount += 1;
        record.deliveredUserIds[userId] = true;
        record.processedUserIds[userId] = true;
        sentInCurrentBatch += 1;
      }

      record.currentIndex += 1;
      record.waitingCount = Math.max(0, record.totalUsers - record.currentIndex);
      record.updatedAt = new Date().toISOString();
      record.progressText = formatBroadcastProgress(record);
      await this.store.saveBroadcast(record);

      const shouldEdit =
        Date.now() - lastEditMs >= 2000 || record.currentIndex >= record.queue.length;
      if (shouldEdit && notifyAdminInTelegram) {
        lastEditMs = Date.now();
        await this.updateTelegramProgressMessage(record);
      }

      // Apply strict delay rules before the next user
      if (record.currentIndex < record.queue.length) {
        if (sentInCurrentBatch >= batchSize) {
          sentInCurrentBatch = 0;
          await this.sleepInterruptible(broadcastId, batchPauseMs);
        } else {
          await this.sleepInterruptible(broadcastId, messageDelayMs);
        }
      }
    }

    if (record.currentIndex >= record.queue.length && record.status === 'running') {
      record.status = 'completed';
      record.waitingCount = 0;
      record.completedAt = new Date().toISOString();
    }

    record.updatedAt = new Date().toISOString();
    record.progressText = formatBroadcastProgress(record);
    await this.store.saveBroadcast(record);

    if (notifyAdminInTelegram) {
      await this.updateTelegramProgressMessage(record);
    }
  }

  async simulateUserMessage(params: {
    userId: string;
    firstName: string;
    text: string;
    username?: string;
  }) {
    const numericId = Number(params.userId) || Math.abs(hashString(params.userId));
    return this.handleIncomingMessage(
      {
        message_id: Math.floor(Date.now() / 1000) + Math.floor(Math.random() * 100),
        from: {
          id: numericId,
          first_name: params.firstName,
          username: params.username,
        },
        chat: {
          id: numericId,
          type: 'private',
          first_name: params.firstName,
          username: params.username,
        },
        date: Math.floor(Date.now() / 1000),
        text: params.text,
      },
      true,
    );
  }

  async simulateAdminMessage(text: string) {
    const adminNum = Number(this.getEffectiveAdminChatId()) || 5569819998;
    return this.handleIncomingMessage(
      {
        message_id: Math.floor(Date.now() / 1000),
        from: { id: adminNum, first_name: 'Admin' },
        chat: { id: adminNum, type: 'private', first_name: 'Admin' },
        date: Math.floor(Date.now() / 1000),
        text,
      },
      true,
    );
  }

  async simulateAdminCallback(callbackData: string) {
    const adminNum = Number(this.getEffectiveAdminChatId()) || 5569819998;
    return this.handleCallbackQuery(
      {
        id: makeId('cb'),
        from: { id: adminNum, first_name: 'Admin' },
        message: {
          message_id: Math.floor(Date.now() / 1000),
          chat: { id: adminNum, type: 'private', first_name: 'Admin' },
          date: Math.floor(Date.now() / 1000),
        },
        data: callbackData,
      },
      true,
    );
  }

  async sendManualReplyToUser(userId: string, text: string): Promise<BotMessageLog | null> {
    const user = this.store.getUser(userId);
    if (!user) return null;

    const clean = text.trim();
    if (!clean) return null;

    if (user.source === 'telegram' && this.telegramConnected) {
      const res = await this.sendBotMessage(user.chatId, clean);
      if (!res.ok && res.error_code === 403) {
        await this.store.patchUser(userId, { blocked: true, optedIn: false });
      }
    }

    return this.logMessage({
      userId: user.id,
      userName: user.firstName,
      direction: 'admin_reply',
      text: clean,
      parseMode: this.getOutgoingLogParseMode(),
      isSimulated: user.source === 'simulator',
    });
  }

  async fastForwardUserCooldown(userId: string): Promise<BotUser | undefined> {
    const user = this.store.getUser(userId);
    if (!user) return undefined;
    const settings = this.store.getSettings();
    const pastTime = Date.now() - (Math.max(1, settings.cooldownMinutes) * 60 * 1000 + 5000);
    return this.store.patchUser(userId, {
      lastWaitReplyAt: pastTime,
      messagesSinceWait: 0,
      offlineNoticeSentForCycle: false,
    });
  }

  getRuntimeStatus(): BotRuntimeStatus {
    const fb = this.store.getConnectionInfo();
    const meta = this.store.getMeta();
    const activeBc = this.store.getActiveBroadcast();
    return {
      telegramConfigured: Boolean(this.token),
      telegramConnected: this.telegramConnected,
      botUsername: this.botUsername,
      botFirstName: this.botFirstName,
      adminChatId: this.getEffectiveAdminChatId(),
      botEnabled: this.store.getSettings().botEnabled !== false,
      pollingActive: this.pollingActive,
      lastError: this.lastError,
      firebaseProjectId: fb.projectId,
      firebaseDatabaseUrl: fb.databaseUrl,
      firebaseConnected: fb.connected,
      firebaseError: fb.error,
      serverTime: new Date().toISOString(),
      updateOffset: this.updateOffset,
      lastWakeAt: meta.lastWakeAt || this.wakeAtIso,
      lastRecoveredUpdates: meta.lastRecoveredUpdates || 0,
      activeBroadcastId: activeBc?.id,
      activeBroadcastStatus: activeBc?.status,
    };
  }

  getDashboardSnapshot(): DashboardSnapshot {
    const users = this.store.listUsers();
    const messages = this.store.listMessages(150);
    const broadcasts = this.store.listBroadcasts();
    const blockedUsers = users.filter((u) => u.blocked).length;
    const realUsers = users.filter((u) => u.source === 'telegram').length;
    const simulatorUsers = users.length - realUsers;

    return {
      status: this.getRuntimeStatus(),
      settings: this.store.getSettings(),
      users,
      messages,
      broadcasts,
      adminSession: this.store.getAdminSession(this.getEffectiveAdminChatId()),
      stats: {
        totalUsers: users.length,
        activeUsers: users.length - blockedUsers,
        blockedUsers,
        realUsers,
        simulatorUsers,
        totalMessages: messages.length,
        totalBroadcasts: broadcasts.length,
      },
    };
  }

  async updateSettings(patch: Partial<BotSettings>): Promise<BotSettings> {
    const prevAdminId = this.getEffectiveAdminChatId();
    const prevBotEnabled = this.store.getSettings().botEnabled !== false;
    const sanitized: Partial<BotSettings> = {};
    if (typeof patch.startGreetingTemplate === 'string' && patch.startGreetingTemplate.trim()) {
      sanitized.startGreetingTemplate = patch.startGreetingTemplate.trim().slice(0, 1000);
    }
    if (typeof patch.waitReplyText === 'string' && patch.waitReplyText.trim()) {
      sanitized.waitReplyText = patch.waitReplyText.trim().slice(0, 500);
    }
    if (typeof patch.offlineFollowUpText === 'string' && patch.offlineFollowUpText.trim()) {
      sanitized.offlineFollowUpText = patch.offlineFollowUpText.trim().slice(0, 500);
    }
    if (typeof patch.adminWelcomeText === 'string' && patch.adminWelcomeText.trim()) {
      sanitized.adminWelcomeText = patch.adminWelcomeText.trim().slice(0, 1500);
    }
    if (typeof patch.broadcastPromptText === 'string' && patch.broadcastPromptText.trim()) {
      sanitized.broadcastPromptText = patch.broadcastPromptText.trim().slice(0, 1000);
    }
    if (typeof patch.adminChatIdOverride === 'string') {
      const cleaned = patch.adminChatIdOverride.trim();
      if (cleaned === '' || /^-?\d+$/.test(cleaned)) {
        sanitized.adminChatIdOverride = cleaned;
      }
    }
    if (typeof patch.botEnabled === 'boolean') {
      sanitized.botEnabled = patch.botEnabled;
    }
    if (typeof patch.boldAllMessages === 'boolean') {
      sanitized.boldAllMessages = patch.boldAllMessages;
    }
    if (typeof patch.cooldownMinutes === 'number' && Number.isFinite(patch.cooldownMinutes)) {
      sanitized.cooldownMinutes = Math.max(1, Math.min(1440, Math.round(patch.cooldownMinutes)));
    }
    if (
      typeof patch.offlineTriggerCount === 'number' &&
      Number.isFinite(patch.offlineTriggerCount)
    ) {
      sanitized.offlineTriggerCount = Math.max(1, Math.min(20, Math.round(patch.offlineTriggerCount)));
    }
    if (typeof patch.autoForwardEnabled === 'boolean') {
      sanitized.autoForwardEnabled = patch.autoForwardEnabled;
    }
    // Enforce Telegram official policy minimums: >= 1000ms per msg, <= 20 batch, >= 5000ms batch pause
    if (typeof patch.broadcastDelayMs === 'number' && Number.isFinite(patch.broadcastDelayMs)) {
      sanitized.broadcastDelayMs = Math.max(1000, Math.min(10000, Math.round(patch.broadcastDelayMs)));
    }
    if (typeof patch.broadcastBatchSize === 'number' && Number.isFinite(patch.broadcastBatchSize)) {
      sanitized.broadcastBatchSize = Math.max(1, Math.min(20, Math.round(patch.broadcastBatchSize)));
    }
    if (
      typeof patch.broadcastBatchPauseMs === 'number' &&
      Number.isFinite(patch.broadcastBatchPauseMs)
    ) {
      sanitized.broadcastBatchPauseMs = Math.max(
        5000,
        Math.min(60000, Math.round(patch.broadcastBatchPauseMs)),
      );
    }
    const updated = await this.store.updateSettings(sanitized);
    if (this.getEffectiveAdminChatId() !== prevAdminId) {
      await this.registerAdminCommands();
    }
    if (typeof sanitized.botEnabled === 'boolean' && sanitized.botEnabled !== prevBotEnabled) {
      if (sanitized.botEnabled) {
        this.stop();
        await this.start();
      } else {
        this.stop();
        this.lastError = undefined;
      }
    }
    return updated;
  }
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.max(100000, Math.abs(hash));
}
