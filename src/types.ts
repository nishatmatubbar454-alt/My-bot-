export interface BotUser {
  id: string;
  chatId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  joinedAt: string;
  lastMessageAt: string;
  lastWaitReplyAt: number;
  messagesSinceWait: number;
  offlineNoticeSentForCycle: boolean;
  blocked: boolean;
  optedIn?: boolean;
  messageCount: number;
  source: 'telegram' | 'simulator';
}

export type MessageDirection =
  | 'in'
  | 'out'
  | 'forwarded'
  | 'auto_reply'
  | 'broadcast'
  | 'admin_reply';

export interface BotMessageLog {
  id: string;
  userId: string;
  userName: string;
  direction: MessageDirection;
  text: string;
  parseMode?: 'HTML' | 'plain';
  createdAt: string;
  telegramMessageId?: number;
  isSimulated?: boolean;
  buttons?: InlineButton[][];
}

export interface InlineButton {
  text: string;
  callbackData: string;
}

export type BroadcastStatus =
  | 'draft'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface BroadcastRecord {
  id: string;
  text: string;
  status: BroadcastStatus;
  totalUsers: number;
  sentCount: number;
  blockedCount: number;
  waitingCount: number;
  failedCount: number;
  currentIndex: number;
  queue: string[];
  deliveredUserIds: Record<string, true>;
  processedUserIds: Record<string, true>;
  batchSize: number;
  messageDelayMs: number;
  batchPauseMs: number;
  currentBatch: number;
  totalBatches: number;
  progressMessageId?: number;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  pausedAt?: string;
  initiatedBy: string;
  adminChatId: string;
  isSimulated?: boolean;
  progressText: string;
  targetScope: 'all' | 'real_only' | 'simulator_only';
  lastError?: string;
  lastRetryAfterSec?: number;
  rateLimitUntil?: string;
}

export interface BotSettings {
  startGreetingTemplate: string;
  waitReplyText: string;
  offlineFollowUpText: string;
  adminWelcomeText: string;
  broadcastPromptText: string;
  adminChatIdOverride: string;
  botEnabled: boolean;
  boldAllMessages: boolean;
  cooldownMinutes: number;
  offlineTriggerCount: number;
  autoForwardEnabled: boolean;
  broadcastDelayMs: number;
  broadcastBatchSize: number;
  broadcastBatchPauseMs: number;
}

export interface AdminSession {
  chatId: string;
  step: 'idle' | 'awaiting_broadcast_text' | 'awaiting_broadcast_confirm';
  draftText: string;
  previewMessageId?: number;
  updatedAt: string;
}

export interface BotMetaState {
  updateOffset: number;
  lastWakeAt: string;
  lastRecoveredUpdates: number;
  lastResumedBroadcastId?: string;
}

export interface BotRuntimeStatus {
  telegramConfigured: boolean;
  telegramConnected: boolean;
  botUsername?: string;
  botFirstName?: string;
  adminChatId: string;
  botEnabled: boolean;
  pollingActive: boolean;
  lastError?: string;
  firebaseProjectId: string;
  firebaseDatabaseUrl: string;
  firebaseConnected: boolean;
  firebaseError?: string;
  serverTime: string;
  updateOffset: number;
  lastWakeAt: string;
  lastRecoveredUpdates: number;
  activeBroadcastId?: string;
  activeBroadcastStatus?: BroadcastStatus;
}

export interface DashboardSnapshot {
  status: BotRuntimeStatus;
  settings: BotSettings;
  users: BotUser[];
  messages: BotMessageLog[];
  broadcasts: BroadcastRecord[];
  adminSession: AdminSession;
  stats: {
    totalUsers: number;
    activeUsers: number;
    blockedUsers: number;
    realUsers: number;
    simulatorUsers: number;
    totalMessages: number;
    totalBroadcasts: number;
  };
}
