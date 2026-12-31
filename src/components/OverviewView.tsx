import {
  ArrowRight,
  Database,
  MessageSquare,
  Power,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { DashboardSnapshot } from '../types';

interface OverviewViewProps {
  snapshot: DashboardSnapshot;
  onNavigate: (tab: 'overview' | 'subscribers' | 'broadcasts' | 'simulator' | 'settings') => void;
  onReconnectTelegram: () => Promise<void>;
  onReconnectFirebase: () => Promise<void>;
  onToggleBot: (enabled: boolean) => Promise<void>;
  reconnecting: boolean;
  togglingBot: boolean;
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function directionLabel(direction: string): string {
  switch (direction) {
    case 'in':
      return 'Incoming';
    case 'out':
      return 'Greeting / Reply';
    case 'forwarded':
      return 'Forwarded to Admin';
    case 'auto_reply':
      return 'Auto-Reply';
    case 'broadcast':
      return 'Broadcast';
    case 'admin_reply':
      return 'Admin Reply';
    default:
      return direction;
  }
}

export function OverviewView({
  snapshot,
  onNavigate,
  onReconnectTelegram,
  onReconnectFirebase,
  onToggleBot,
  reconnecting,
  togglingBot,
}: OverviewViewProps) {
  const { status, settings, stats, broadcasts, messages } = snapshot;
  const latestBroadcast = broadcasts[0];
  const recentMessages = [...messages].reverse().slice(0, 8);
  const botEnabled = status.botEnabled !== false;

  return (
    <div className="space-y-6">
      {/* Bot Power ON / OFF Control */}
      <section className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${
              botEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
            }`}
          >
            <Power className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm font-semibold text-slate-900">
                Bot Power: {botEnabled ? 'ON' : 'OFF'}
              </h2>
              {status.botUsername && (
                <span className="text-xs font-mono text-slate-500">@{status.botUsername}</span>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {botEnabled
                ? status.pollingActive
                  ? 'Telegram polling is active. Incoming messages are being forwarded and replied to automatically.'
                  : status.telegramConfigured
                    ? status.lastError || 'Connecting to Telegram Bot API...'
                    : 'Waiting for TELEGRAM_BOT_TOKEN secret on the server.'
                : 'Bot polling is stopped. Pending Telegram messages stay safely queued and will be recovered automatically when turned back ON.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={togglingBot}
          onClick={() => void onToggleBot(!botEnabled)}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
            botEnabled
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          <Power className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {togglingBot
              ? botEnabled
                ? 'Turning Off...'
                : 'Turning On...'
              : botEnabled
                ? 'Turn Bot Off'
                : 'Turn Bot On'}
          </span>
        </button>
      </section>
      {/* Setup notice when TELEGRAM_BOT_TOKEN is not yet added to Secrets */}
      {!status.telegramConfigured && (
        <div className="border border-amber-200 bg-amber-50 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-amber-950">
              Live Telegram bot token not configured yet
            </h2>
            <p className="text-sm text-amber-900/90 leading-relaxed">
              Add <span className="font-mono text-xs font-medium">TELEGRAM_BOT_TOKEN</span> in Settings → Secrets to connect your Telegram bot live. Admin Chat ID{' '}
              <span className="font-mono text-xs font-medium tabular-nums">{status.adminChatId}</span> is already bound. You can test every Bengali rule right now in the Simulator.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-900 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Simulator
            </button>
          </div>
        </div>
      )}

      {/* Firebase RTDB rules warning if write/read failed */}
      {!status.firebaseConnected && status.firebaseError && (
        <div className="border border-red-200 bg-red-50 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-950">
              Firebase Realtime Database needs attention
            </h2>
            <p className="text-sm text-red-900/90 leading-relaxed">
              {status.firebaseError} Data is temporarily cached in server memory until access is enabled.
            </p>
          </div>
          <button
            type="button"
            onClick={onReconnectFirebase}
            disabled={reconnecting}
            className="px-4 py-2 text-xs font-semibold text-red-900 border border-red-300 bg-white hover:bg-red-100/50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            Retry Firebase
          </button>
        </div>
      )}

      {/* 4-column flat KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Subscribers</span>
            <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 tabular-nums">
            {stats.totalUsers}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {stats.realUsers} Telegram · {stats.simulatorUsers} Simulator
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active Recipients</span>
            <ShieldCheck className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 tabular-nums">
            {stats.activeUsers}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {stats.blockedUsers} blocked or deactivated
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Logged Messages</span>
            <MessageSquare className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 tabular-nums">
            {stats.totalMessages}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Forwarded to {status.adminChatId}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Broadcast Campaigns</span>
            <Radio className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 tabular-nums">
            {stats.totalBroadcasts}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {Math.max(1000, settings.broadcastDelayMs) / 1000}s/msg · {settings.broadcastBatchSize}/batch · {settings.broadcastBatchPauseMs / 1000}s pause
          </div>
        </div>
      </div>

      {/* Main 2-column split: Connection & Rules vs Latest Broadcast Statistics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Active Bot Automation Rules</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every user message follows these exact rules in order.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Edit rules</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                01. Admin Forwarding
              </div>
              <div className="sm:col-span-8 text-sm text-slate-800">
                {settings.autoForwardEnabled ? 'Enabled' : 'Disabled'} · Every message forwarded to{' '}
                <span className="font-mono text-xs tabular-nums">{status.adminChatId}</span>. Replying to a forwarded message relays your answer back to the user.
              </div>
            </div>

            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                02. /start Greeting
              </div>
              <div
                className={`sm:col-span-8 text-sm text-slate-900 whitespace-pre-line ${
                  settings.boldAllMessages ? 'font-bold' : ''
                }`}
              >
                {settings.startGreetingTemplate}
              </div>
            </div>

            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                03. Hourly Wait Reply
              </div>
              <div className="sm:col-span-8 space-y-1">
                <div
                  className={`text-sm text-slate-900 ${
                    settings.boldAllMessages ? 'font-bold' : ''
                  }`}
                >
                  {settings.waitReplyText}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {settings.boldAllMessages ? 'Bold HTML (All bot messages)' : 'Plain text'} · Sent once every {settings.cooldownMinutes} minutes per user
                </div>
              </div>
            </div>

            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                04. Offline Follow-up
              </div>
              <div className="sm:col-span-8 space-y-1">
                <div
                  className={`text-sm text-slate-900 ${
                    settings.boldAllMessages ? 'font-bold' : ''
                  }`}
                >
                  {settings.offlineFollowUpText}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {settings.boldAllMessages ? 'Bold HTML · ' : ''}Sent once per cycle after {settings.offlineTriggerCount} follow-up messages
                </div>
              </div>
            </div>

            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                05. Queue Broadcast
              </div>
              <div className="sm:col-span-8 text-sm text-slate-800">
                Admin <span className="font-mono text-xs tabular-nums">{status.adminChatId}</span> only · Persistent Firebase queue, 1s per message, max 20/batch with 5s batch pause, HTTP 429 priority, Pause/Resume/Stop controls.
              </div>
            </div>

            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 text-xs font-medium text-slate-500">
                06. Sleep Recovery
              </div>
              <div className="sm:col-span-8 text-sm text-slate-800 tabular-nums">
                Offset <span className="font-mono text-xs">{status.updateOffset}</span> persisted in Firebase · Pending messages sent while asleep are automatically fetched, forwarded, and replied to upon wake.
                {status.lastRecoveredUpdates > 0
                  ? ` Last wake recovered ${status.lastRecoveredUpdates} missed update(s).`
                  : ''}
              </div>
            </div>
          </div>
        </section>

        <div className="lg:col-span-5 space-y-6">
          {/* Connections */}
          <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            <div className="px-5 py-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Service Connections</h2>
              <button
                type="button"
                onClick={() => {
                  void onReconnectTelegram();
                  void onReconnectFirebase();
                }}
                disabled={reconnecting}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Send className="w-4 h-4 text-sky-600 mt-0.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">Telegram Bot API</div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {!botEnabled
                      ? `${status.botUsername ? `@${status.botUsername} · ` : ''}Turned OFF (polling stopped)`
                      : status.telegramConnected
                        ? `@${status.botUsername || status.botFirstName} · Long polling active`
                        : status.telegramConfigured
                          ? status.lastError || 'Verification pending'
                          : 'Awaiting TELEGRAM_BOT_TOKEN secret'}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                  !botEnabled
                    ? 'text-slate-500'
                    : status.telegramConnected
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {!botEnabled ? 'OFF' : status.telegramConnected ? 'Connected' : 'Setup Needed'}
              </span>
            </div>

            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Database className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">Firebase Realtime DB</div>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono truncate">
                    {status.firebaseProjectId}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                  status.firebaseConnected ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {status.firebaseConnected ? 'Connected' : 'Local Cache'}
              </span>
            </div>
          </section>

          {/* Latest Broadcast Statistics */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-slate-900">Latest Broadcast Statistics</h2>
              <button
                type="button"
                onClick={() => onNavigate('broadcasts')}
                className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Manage
              </button>
            </div>
            <div className="p-5">
              {latestBroadcast ? (
                <pre className="text-xs font-mono leading-relaxed text-slate-800 whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-md p-4 tabular-nums">
                  {latestBroadcast.progressText}
                </pre>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600 leading-relaxed">
                    No broadcasts sent yet. Run <span className="font-mono text-xs">/broadcast</span> from Admin Chat{' '}
                    <span className="font-mono text-xs tabular-nums">{status.adminChatId}</span> or start one from Broadcasts.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('broadcasts')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors cursor-pointer"
                  >
                    Create Broadcast
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Recent Activity Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900">Recent Bot Activity</h2>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test in Simulator
          </button>
        </div>
        {recentMessages.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">No messages recorded yet</p>
            <p className="text-xs text-slate-500">
              Send a message to your live bot on Telegram or try the built-in Simulator to verify every rule.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Time</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-5">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentMessages.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-5 text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatShortTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-900 whitespace-nowrap">
                      {log.userName}
                      {log.isSimulated ? ' · Sim' : ''}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {directionLabel(log.direction)}
                    </td>
                    <td className="py-2.5 px-5 text-xs text-slate-700 max-w-md truncate">
                      {log.parseMode === 'HTML' ? (
                        <span className="font-bold">{log.text}</span>
                      ) : (
                        log.text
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
