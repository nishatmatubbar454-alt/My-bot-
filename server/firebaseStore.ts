import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove,
  type Database,
} from 'firebase/database';
import type {
  AdminSession,
  BotMessageLog,
  BotMetaState,
  BotSettings,
  BotUser,
  BroadcastRecord,
} from '../src/types.ts';

const DEFAULT_DATABASE_URL = 'https://me-bit-default-rtdb.firebaseio.com';

function normalizeDatabaseUrl(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/^['"]|['"]$/g, '');
  if (!cleaned) return DEFAULT_DATABASE_URL;
  try {
    const withProtocol = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    const parsed = new URL(withProtocol);
    const host = parsed.hostname.toLowerCase();
    const isFirebaseRtdbHost =
      host.endsWith('.firebaseio.com') ||
      host.endsWith('.firebasedatabase.app') ||
      host === 'localhost' ||
      host === '127.0.0.1';
    if (!isFirebaseRtdbHost || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
      return DEFAULT_DATABASE_URL;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return DEFAULT_DATABASE_URL;
  }
}

function getFirebaseConfig() {
  return {
    apiKey: process.env.FIREBASE_API_KEY || 'AIzaSyCYuxN26uJm__Qwboav0EXwtHh_9LiVoyw',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || 'me-bit.firebaseapp.com',
    databaseURL: normalizeDatabaseUrl(process.env.FIREBASE_DATABASE_URL),
    projectId: process.env.FIREBASE_PROJECT_ID || 'me-bit',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || 'me-bit.firebasestorage.app',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '235339777302',
    appId: process.env.FIREBASE_APP_ID || '1:235339777302:web:4041869160f26150253c37',
  };
}

export const DEFAULT_BOT_SETTINGS: BotSettings = {
  startGreetingTemplate: 'হ্যালো {name}\nস্যার আপনাকে কিভাবে সাহায্য করতে পারি ?',
  waitReplyText: 'কিছুক্ষণ অপেক্ষা করুন..',
  offlineFollowUpText: 'এডমিন এখন অফলাইন আছে অনলাইন হলেই তোমাকে রিপ্লাই দিবে',
  adminWelcomeText:
    '👋 স্বাগতম এডমিন!\n\nএই চ্যাটে সকল ইউজারের মেসেজ ফরওয়ার্ড হয়ে আসবে। কোনো ফরওয়ার্ড মেসেজে রিপ্লাই দিলে তা সরাসরি সেই ইউজারের কাছে পৌঁছে যাবে।\n\nনিচের বাটন থেকে ব্রডকাস্ট বা পরিসংখ্যান দেখুন:',
  broadcastPromptText:
    '📢 ব্রডকাস্ট মোড চালু হয়েছে!\n\nআপনি সকল সক্রিয় ইউজারকে যে মেসেজটি পাঠাতে চান তা এখন লিখে পাঠান।',
  adminChatIdOverride: '',
  botEnabled: true,
  boldAllMessages: true,
  cooldownMinutes: 60,
  offlineTriggerCount: 2,
  autoForwardEnabled: true,
  broadcastDelayMs: 1000,
  broadcastBatchSize: 20,
  broadcastBatchPauseMs: 5000,
};

function sanitizeKey(raw: string): string {
  return String(raw).replace(/[.#$[\]/]/g, '_');
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

export class FirebaseStore {
  private app: FirebaseApp | null = null;
  private db: Database | null = null;
  private connected = false;
  private lastError: string | undefined;

  private users = new Map<string, BotUser>();
  private messages: BotMessageLog[] = [];
  private broadcasts = new Map<string, BroadcastRecord>();
  private forwardMap = new Map<string, string>();
  private settings: BotSettings = { ...DEFAULT_BOT_SETTINGS };
  private adminSessions = new Map<string, AdminSession>();
  private meta: BotMetaState = {
    updateOffset: 0,
    lastWakeAt: new Date().toISOString(),
    lastRecoveredUpdates: 0,
  };

  async init(): Promise<void> {
    try {
      const cfg = getFirebaseConfig();
      this.app = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
      this.db = getDatabase(this.app, cfg.databaseURL);

      const loaded = await this.withTimeout(this.loadAllFromFirebase(), 5000);
      if (loaded) {
        this.connected = true;
        this.lastError = undefined;
      }
    } catch (err) {
      this.connected = false;
      this.lastError = this.formatFirebaseError(err);
    }
  }

  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Firebase RTDB request timed out')), ms);
      promise
        .then((val) => {
          clearTimeout(timer);
          resolve(val);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  private formatFirebaseError(err: unknown): string {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.toLowerCase().includes('permission_denied') ||
      msg.toLowerCase().includes('permission denied')
    ) {
      return 'Firebase Realtime Database rules denied access. Update RTDB rules for /botData in Firebase Console.';
    }
    return msg;
  }

  private async loadAllFromFirebase(): Promise<boolean> {
    if (!this.db) return false;
    const snapshot = await get(ref(this.db, 'botData'));
    if (!snapshot.exists()) {
      await set(ref(this.db, 'botData/settings'), stripUndefined(this.settings));
      return true;
    }

    const data = snapshot.val();
    if (!isPlainObject(data)) return true;

    if (isPlainObject(data.users)) {
      this.users.clear();
      for (const [key, val] of Object.entries(data.users)) {
        if (isPlainObject(val) && typeof val.id === 'string') {
          this.users.set(key, val as unknown as BotUser);
        }
      }
    }

    if (isPlainObject(data.messages)) {
      const list: BotMessageLog[] = [];
      for (const val of Object.values(data.messages)) {
        if (isPlainObject(val) && typeof val.id === 'string') {
          list.push(val as unknown as BotMessageLog);
        }
      }
      list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      this.messages = list.slice(-250);
    }

    if (isPlainObject(data.broadcasts)) {
      this.broadcasts.clear();
      for (const [key, val] of Object.entries(data.broadcasts)) {
        if (isPlainObject(val) && typeof val.id === 'string') {
          const raw = val as unknown as Partial<BroadcastRecord> & { id: string };
          this.broadcasts.set(key, {
            ...(raw as BroadcastRecord),
            queue: Array.isArray(raw.queue) ? raw.queue : [],
            deliveredUserIds: isPlainObject(raw.deliveredUserIds)
              ? (raw.deliveredUserIds as Record<string, true>)
              : {},
            processedUserIds: isPlainObject(raw.processedUserIds)
              ? (raw.processedUserIds as Record<string, true>)
              : {},
            currentIndex: typeof raw.currentIndex === 'number' ? raw.currentIndex : 0,
            batchSize: typeof raw.batchSize === 'number' ? raw.batchSize : 20,
            messageDelayMs: typeof raw.messageDelayMs === 'number' ? raw.messageDelayMs : 1000,
            batchPauseMs: typeof raw.batchPauseMs === 'number' ? raw.batchPauseMs : 5000,
            currentBatch: typeof raw.currentBatch === 'number' ? raw.currentBatch : 1,
            totalBatches: typeof raw.totalBatches === 'number' ? raw.totalBatches : 1,
            failedCount: typeof raw.failedCount === 'number' ? raw.failedCount : 0,
          });
        }
      }
    }

    if (isPlainObject(data.forwardMap)) {
      this.forwardMap.clear();
      for (const [key, val] of Object.entries(data.forwardMap)) {
        if (typeof val === 'string') {
          this.forwardMap.set(key, val);
        }
      }
    }

    if (isPlainObject(data.settings)) {
      const incoming = data.settings as Partial<BotSettings>;
      const rawWait =
        typeof incoming.waitReplyText === 'string' && incoming.waitReplyText.trim()
          ? incoming.waitReplyText.trim()
          : DEFAULT_BOT_SETTINGS.waitReplyText;
      // Migrate old default "রিপ্লাই : কিছুক্ষণ অপেক্ষা করুন.." -> "কিছুক্ষণ অপেক্ষা করুন.."
      const cleanedWait = rawWait.replace(/^রিপ্লাই\s*[:：]\s*/i, '').trim() || DEFAULT_BOT_SETTINGS.waitReplyText;
      const shouldPersistMigration =
        cleanedWait !== incoming.waitReplyText ||
        typeof incoming.boldAllMessages !== 'boolean';

      this.settings = {
        ...DEFAULT_BOT_SETTINGS,
        ...incoming,
        waitReplyText: cleanedWait,
        boldAllMessages:
          typeof incoming.boldAllMessages === 'boolean'
            ? incoming.boldAllMessages
            : true,
        broadcastDelayMs: Math.max(
          1000,
          typeof incoming.broadcastDelayMs === 'number'
            ? incoming.broadcastDelayMs
            : DEFAULT_BOT_SETTINGS.broadcastDelayMs,
        ),
        broadcastBatchSize: Math.max(
          1,
          Math.min(
            20,
            typeof incoming.broadcastBatchSize === 'number'
              ? incoming.broadcastBatchSize
              : DEFAULT_BOT_SETTINGS.broadcastBatchSize,
          ),
        ),
        broadcastBatchPauseMs: Math.max(
          5000,
          typeof incoming.broadcastBatchPauseMs === 'number'
            ? incoming.broadcastBatchPauseMs
            : DEFAULT_BOT_SETTINGS.broadcastBatchPauseMs,
        ),
      };

      if (shouldPersistMigration) {
        await set(ref(this.db, 'botData/settings'), stripUndefined(this.settings));
      }
    }

    if (isPlainObject(data.adminSessions)) {
      this.adminSessions.clear();
      for (const [key, val] of Object.entries(data.adminSessions)) {
        if (isPlainObject(val) && typeof val.chatId === 'string') {
          this.adminSessions.set(key, val as unknown as AdminSession);
        }
      }
    }

    if (isPlainObject(data.meta)) {
      const m = data.meta as Partial<BotMetaState>;
      this.meta = {
        updateOffset: typeof m.updateOffset === 'number' ? m.updateOffset : 0,
        lastWakeAt: typeof m.lastWakeAt === 'string' ? m.lastWakeAt : new Date().toISOString(),
        lastRecoveredUpdates:
          typeof m.lastRecoveredUpdates === 'number' ? m.lastRecoveredUpdates : 0,
        lastResumedBroadcastId:
          typeof m.lastResumedBroadcastId === 'string' ? m.lastResumedBroadcastId : undefined,
      };
    }

    return true;
  }

  private async safeWrite(path: string, value: unknown): Promise<void> {
    if (!this.db) return;
    try {
      await this.withTimeout(set(ref(this.db, path), stripUndefined(value)), 4000);
      this.connected = true;
      this.lastError = undefined;
    } catch (err) {
      this.connected = false;
      this.lastError = this.formatFirebaseError(err);
    }
  }

  private async safeRemove(path: string): Promise<void> {
    if (!this.db) return;
    try {
      await this.withTimeout(remove(ref(this.db, path)), 4000);
      this.connected = true;
      this.lastError = undefined;
    } catch (err) {
      this.connected = false;
      this.lastError = this.formatFirebaseError(err);
    }
  }

  getConnectionInfo() {
    const cfg = getFirebaseConfig();
    return {
      projectId: cfg.projectId,
      databaseUrl: cfg.databaseURL,
      connected: this.connected,
      error: this.lastError,
    };
  }

  async reconnect(): Promise<boolean> {
    try {
      if (!this.db) {
        const cfg = getFirebaseConfig();
        this.app = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
        this.db = getDatabase(this.app, cfg.databaseURL);
      }
      await this.withTimeout(this.loadAllFromFirebase(), 5000);
      this.connected = true;
      this.lastError = undefined;
      return true;
    } catch (err) {
      this.connected = false;
      this.lastError = this.formatFirebaseError(err);
      return false;
    }
  }

  // Meta (updateOffset persistence for sleep-mode recovery)
  getMeta(): BotMetaState {
    return { ...this.meta };
  }

  async updateMeta(patch: Partial<BotMetaState>): Promise<BotMetaState> {
    this.meta = { ...this.meta, ...patch };
    await this.safeWrite('botData/meta', this.meta);
    return { ...this.meta };
  }

  // Users
  listUsers(): BotUser[] {
    return Array.from(this.users.values()).sort((a, b) =>
      b.lastMessageAt.localeCompare(a.lastMessageAt),
    );
  }

  getUser(userId: string): BotUser | undefined {
    return this.users.get(sanitizeKey(userId));
  }

  async upsertUser(user: BotUser): Promise<BotUser> {
    const key = sanitizeKey(user.id);
    this.users.set(key, user);
    await this.safeWrite(`botData/users/${key}`, user);
    return user;
  }

  async patchUser(userId: string, patch: Partial<BotUser>): Promise<BotUser | undefined> {
    const key = sanitizeKey(userId);
    const existing = this.users.get(key);
    if (!existing) return undefined;
    const updated: BotUser = { ...existing, ...patch };
    this.users.set(key, updated);
    if (this.db) {
      try {
        await this.withTimeout(
          update(
            ref(this.db, `botData/users/${key}`),
            stripUndefined(patch) as Record<string, unknown>,
          ),
          4000,
        );
        this.connected = true;
        this.lastError = undefined;
      } catch (err) {
        this.connected = false;
        this.lastError = this.formatFirebaseError(err);
      }
    }
    return updated;
  }

  async deleteUser(userId: string): Promise<void> {
    const key = sanitizeKey(userId);
    this.users.delete(key);
    await this.safeRemove(`botData/users/${key}`);
  }

  // Messages
  listMessages(limit = 150): BotMessageLog[] {
    return this.messages.slice(-limit);
  }

  async appendMessage(message: BotMessageLog): Promise<BotMessageLog> {
    this.messages.push(message);
    if (this.messages.length > 250) {
      this.messages = this.messages.slice(-250);
    }
    await this.safeWrite(`botData/messages/${sanitizeKey(message.id)}`, message);
    return message;
  }

  async clearMessages(userId?: string): Promise<void> {
    if (!userId) {
      this.messages = [];
      await this.safeRemove('botData/messages');
      return;
    }
    this.messages = this.messages.filter((m) => m.userId !== userId);
    if (this.db && this.connected) {
      const next: Record<string, BotMessageLog> = {};
      for (const m of this.messages) {
        next[sanitizeKey(m.id)] = m;
      }
      await this.safeWrite('botData/messages', next);
    }
  }

  // Forward mapping: adminForwardedMessageId -> originalUserId
  async saveForwardMapping(forwardedMessageId: number, userId: string): Promise<void> {
    const key = sanitizeKey(String(forwardedMessageId));
    this.forwardMap.set(key, userId);
    await this.safeWrite(`botData/forwardMap/${key}`, userId);
  }

  getForwardedUserId(forwardedMessageId: number): string | undefined {
    return this.forwardMap.get(sanitizeKey(String(forwardedMessageId)));
  }

  // Broadcasts
  listBroadcasts(): BroadcastRecord[] {
    return Array.from(this.broadcasts.values()).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    );
  }

  getBroadcast(id: string): BroadcastRecord | undefined {
    return this.broadcasts.get(sanitizeKey(id));
  }

  getActiveBroadcast(): BroadcastRecord | undefined {
    return this.listBroadcasts().find(
      (b) => b.status === 'running' || b.status === 'paused',
    );
  }

  async saveBroadcast(record: BroadcastRecord): Promise<BroadcastRecord> {
    const key = sanitizeKey(record.id);
    this.broadcasts.set(key, record);
    await this.safeWrite(`botData/broadcasts/${key}`, record);
    return record;
  }

  // Settings
  getSettings(): BotSettings {
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<BotSettings>): Promise<BotSettings> {
    this.settings = {
      ...this.settings,
      ...patch,
    };
    await this.safeWrite('botData/settings', this.settings);
    return { ...this.settings };
  }

  // Admin session for /broadcast inline wizard
  getAdminSession(chatId: string): AdminSession {
    const key = sanitizeKey(chatId);
    const existing = this.adminSessions.get(key);
    if (existing) return existing;
    return {
      chatId,
      step: 'idle',
      draftText: '',
      updatedAt: new Date().toISOString(),
    };
  }

  async saveAdminSession(session: AdminSession): Promise<AdminSession> {
    const key = sanitizeKey(session.chatId);
    this.adminSessions.set(key, session);
    await this.safeWrite(`botData/adminSessions/${key}`, session);
    return session;
  }
}
