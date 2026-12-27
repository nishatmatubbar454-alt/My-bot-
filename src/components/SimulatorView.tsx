import { useMemo, useState } from 'react';
import { Clock, RotateCcw, Send, Trash2 } from 'lucide-react';
import type { BotMessageLog, BotSettings, BotUser } from '../types';

interface SimulatorViewProps {
  users: BotUser[];
  messages: BotMessageLog[];
  settings: BotSettings;
  adminChatId: string;
  onSimulateUserMessage: (payload: {
    userId: string;
    firstName: string;
    username?: string;
    text: string;
  }) => Promise<void>;
  onSimulateAdminMessage: (text: string) => Promise<void>;
  onSimulateAdminCallback: (callbackData: string) => Promise<void>;
  onFastForwardCooldown: (userId: string) => Promise<void>;
  onClearMessages: () => Promise<void>;
}

const PRESET_USERS = [
  { userId: '900101', firstName: 'রাহিম', username: 'rahim_bd' },
  { userId: '900102', firstName: 'করিম', username: 'karim_bd' },
  { userId: '900103', firstName: 'সুমাইয়া', username: 'sumaiya_bd' },
];

export function SimulatorView({
  users,
  messages,
  settings,
  adminChatId,
  onSimulateUserMessage,
  onSimulateAdminMessage,
  onSimulateAdminCallback,
  onFastForwardCooldown,
  onClearMessages,
}: SimulatorViewProps) {
  const [selectedUserId, setSelectedUserId] = useState(PRESET_USERS[0].userId);
  const [customName, setCustomName] = useState(PRESET_USERS[0].firstName);
  const [customUsername, setCustomUsername] = useState(PRESET_USERS[0].username);
  const [userInput, setUserInput] = useState('');
  const [adminInput, setAdminInput] = useState('');
  const [busy, setBusy] = useState(false);

  const activeUserRecord = users.find((u) => u.id === selectedUserId);

  const userThread = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.userId === selectedUserId &&
          (m.direction === 'in' ||
            m.direction === 'out' ||
            m.direction === 'auto_reply' ||
            m.direction === 'admin_reply'),
      ),
    [messages, selectedUserId],
  );

  const adminThread = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.userId === adminChatId ||
          m.direction === 'forwarded' ||
          m.direction === 'broadcast',
      ),
    [messages, adminChatId],
  );

  async function sendAsUser(text: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSimulateUserMessage({
        userId: selectedUserId,
        firstName: customName.trim() || 'User',
        username: customUsername.trim() || undefined,
        text: text.trim(),
      });
      setUserInput('');
    } finally {
      setBusy(false);
    }
  }

  async function sendAsAdmin(text: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSimulateAdminMessage(text.trim());
      setAdminInput('');
    } finally {
      setBusy(false);
    }
  }

  async function clickInlineButton(callbackData: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onSimulateAdminCallback(callbackData);
    } finally {
      setBusy(false);
    }
  }

  const cooldownLeftMinutes = useMemo(() => {
    if (!activeUserRecord?.lastWaitReplyAt) return 0;
    const ms =
      activeUserRecord.lastWaitReplyAt +
      Math.max(1, settings.cooldownMinutes) * 60 * 1000 -
      Date.now();
    return ms > 0 ? Math.ceil(ms / 60000) : 0;
  }, [activeUserRecord, settings.cooldownMinutes]);

  return (
    <div className="space-y-5">
      {/* Top toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-5 py-3.5">
        <div className="text-xs text-slate-600 leading-relaxed">
          Test the exact bot logic offline or before connecting Telegram: send <span className="font-mono">/start</span>, watch every message forward to <span className="font-mono tabular-nums">{adminChatId}</span>, test the bold hourly wait reply, send 2 follow-up messages for the offline notice, and try <span className="font-mono">/broadcast</span> with inline buttons.
        </div>
        <button
          type="button"
          onClick={onClearMessages}
          className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Clear Logs</span>
        </button>
      </div>

      {/* Split-pane User vs Admin */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Left: User Chat Simulator */}
        <section className="bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden min-h-[580px]">
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">User Chat</h2>
                <p className="text-xs text-slate-500">
                  Simulate any Telegram user messaging the bot.
                </p>
              </div>
              <button
                type="button"
                disabled={!activeUserRecord || busy}
                onClick={() => activeUserRecord && onFastForwardCooldown(activeUserRecord.id)}
                className="px-2.5 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Fast-forward 1h</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {PRESET_USERS.map((preset) => (
                  <button
                    key={preset.userId}
                    type="button"
                    onClick={() => {
                      setSelectedUserId(preset.userId);
                      setCustomName(preset.firstName);
                      setCustomUsername(preset.username);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                      selectedUserId === preset.userId
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {preset.firstName}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                aria-label="Test user display name"
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-md w-28 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {cooldownLeftMinutes > 0
                  ? `Wait cooldown: ${cooldownLeftMinutes}m · Follow-ups: ${activeUserRecord?.messagesSinceWait || 0}/${settings.offlineTriggerCount}`
                  : 'Cooldown: Ready'}
              </span>
            </div>
          </div>

          <div className="flex-1 p-4 bg-slate-50 overflow-y-auto space-y-2.5 max-h-[380px]">
            {userThread.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-2">
                <p className="text-sm font-medium text-slate-600">Conversation is empty</p>
                <p className="text-xs text-slate-400">
                  Click /start below to test the greeting and forwarding rules.
                </p>
              </div>
            ) : (
              userThread.map((msg) => {
                const isUser = msg.direction === 'in';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-sky-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-900'
                      }`}
                    >
                      {msg.parseMode === 'HTML' ? (
                        <strong className="font-bold">{msg.text}</strong>
                      ) : (
                        msg.text
                      )}
                      <div
                        className={`text-[11px] mt-1 font-mono tabular-nums ${
                          isUser ? 'text-sky-100' : 'text-slate-400'
                        }`}
                      >
                        {isUser
                          ? customName
                          : msg.direction === 'admin_reply'
                            ? 'Admin Reply'
                            : 'Bot'}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-4 border-t border-slate-200 space-y-2.5 bg-white">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsUser('/start')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                /start
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsUser('হ্যালো ভাই, সাহায্য লাগবে')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                Send msg 1
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsUser('রিপ্লাই দেন ভাই')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                Follow-up msg
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendAsUser(userInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder="Write a message as the user..."
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={busy || !userInput.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right: Admin Chat Simulator */}
        <section className="bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden min-h-[580px]">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Admin Chat · <span className="font-mono tabular-nums">{adminChatId}</span>
              </h2>
              <p className="text-xs text-slate-500">
                Receives forwarded user messages and runs the inline /broadcast wizard.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAsAdmin('/broadcast')}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              /broadcast
            </button>
          </div>

          <div className="flex-1 p-4 bg-slate-50 overflow-y-auto space-y-3 max-h-[380px]">
            {adminThread.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-2">
                <p className="text-sm font-medium text-slate-600">No admin events yet</p>
                <p className="text-xs text-slate-400">
                  User messages will appear here forwarded immediately. Click /broadcast to test the inline button flow.
                </p>
              </div>
            ) : (
              adminThread.map((msg) => {
                const isAdmin = msg.direction === 'in';
                const isForwarded = msg.direction === 'forwarded';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        isAdmin
                          ? 'bg-slate-900 text-white'
                          : isForwarded
                            ? 'bg-amber-50 border border-amber-200 text-amber-950 text-xs'
                            : msg.direction === 'broadcast'
                              ? 'bg-white border border-sky-200 text-slate-900 font-mono text-xs tabular-nums'
                              : 'bg-white border border-slate-200 text-slate-900'
                      }`}
                    >
                      {msg.text}
                    </div>
                    {msg.buttons && msg.buttons.length > 0 && (
                      <div className="mt-1.5 space-y-1 w-full max-w-[90%]">
                        {msg.buttons.map((row, rowIdx) => (
                          <div key={rowIdx} className="flex gap-1.5">
                            {row.map((btn) => (
                              <button
                                key={btn.callbackData}
                                type="button"
                                disabled={busy}
                                onClick={() => clickInlineButton(btn.callbackData)}
                                className="flex-1 py-2 px-3 text-xs font-medium text-slate-800 bg-slate-200 hover:bg-slate-300 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {btn.text}
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="p-4 border-t border-slate-200 space-y-2.5 bg-white">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsAdmin('/broadcast')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                /broadcast
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsAdmin('/stats')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                /stats
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAsAdmin('/cancel')}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>/cancel</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendAsAdmin(adminInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={adminInput}
                onChange={(e) => setAdminInput(e.target.value)}
                placeholder="Type admin command or broadcast message..."
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={busy || !adminInput.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
