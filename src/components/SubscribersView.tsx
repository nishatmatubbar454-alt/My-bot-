import { useMemo, useState } from 'react';
import { Clock, Search, Send, Trash2, UserCheck, UserX } from 'lucide-react';
import type { BotSettings, BotUser } from '../types';

interface SubscribersViewProps {
  users: BotUser[];
  settings: BotSettings;
  onToggleBlock: (userId: string, blocked: boolean) => Promise<void>;
  onFastForwardCooldown: (userId: string) => Promise<void>;
  onDeleteUser: (userId: string) => Promise<void>;
  onReplyUser: (userId: string, text: string) => Promise<void>;
  onGoToSimulator: () => void;
}

type FilterMode = 'all' | 'active' | 'blocked' | 'telegram' | 'simulator';

function cooldownRemainingText(user: BotUser, cooldownMinutes: number): string {
  if (!user.lastWaitReplyAt) return 'Ready';
  const cooldownMs = Math.max(1, cooldownMinutes) * 60 * 1000;
  const remainingMs = user.lastWaitReplyAt + cooldownMs - Date.now();
  if (remainingMs <= 0) return 'Ready';
  const mins = Math.ceil(remainingMs / 60000);
  return `${mins}m left`;
}

export function SubscribersView({
  users,
  settings,
  onToggleBlock,
  onFastForwardCooldown,
  onDeleteUser,
  onReplyUser,
  onGoToSimulator,
}: SubscribersViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [replyingUser, setReplyingUser] = useState<BotUser | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'active' && u.blocked) return false;
      if (filter === 'blocked' && !u.blocked) return false;
      if (filter === 'telegram' && u.source !== 'telegram') return false;
      if (filter === 'simulator' && u.source !== 'simulator') return false;
      if (!q) return true;
      return (
        u.firstName.toLowerCase().includes(q) ||
        (u.lastName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      );
    });
  }, [users, search, filter]);

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!replyingUser || !replyText.trim()) return;
    setSending(true);
    try {
      await onReplyUser(replyingUser.id, replyText.trim());
      setReplyText('');
      setReplyingUser(null);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'blocked', label: 'Blocked' },
              { id: 'telegram', label: 'Telegram' },
              { id: 'simulator', label: 'Simulator' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, @username, or ID"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
          />
        </div>
      </div>

      {/* Inline Reply Drawer when replying to a subscriber */}
      {replyingUser && (
        <form
          onSubmit={handleSendReply}
          className="bg-white border border-sky-200 rounded-lg p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-slate-900">
              Send direct reply to {replyingUser.firstName}{' '}
              <span className="font-mono text-xs font-normal text-slate-500 tabular-nums">
                ({replyingUser.id})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplyingUser(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write your reply in Bengali or English..."
              className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              autoFocus
            />
            <button
              type="submit"
              disabled={sending || !replyText.trim()}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{sending ? 'Sending...' : 'Send Reply'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Subscribers Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">No subscribers match this view</p>
            <p className="text-xs text-slate-500">
              Users are automatically saved to Firebase Realtime Database as soon as they send /start or any message.
            </p>
            <button
              type="button"
              onClick={onGoToSimulator}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors cursor-pointer"
            >
              Add Test User via Simulator
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">User</th>
                  <th className="py-3 px-4">Chat ID</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Msgs</th>
                  <th className="py-3 px-4">Wait Cooldown</th>
                  <th className="py-3 px-4">Follow-up Cycle</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((user) => {
                  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
                  const cooldownLabel = cooldownRemainingText(user, settings.cooldownMinutes);
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">{fullName}</div>
                        <div className="text-xs text-slate-500">
                          {user.username ? `@${user.username}` : 'No username'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {user.chatId}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {user.source === 'telegram' ? 'Telegram' : 'Simulator'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span className={user.blocked ? 'text-red-700' : 'text-emerald-700'}>
                          {user.blocked ? 'Blocked' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-700 text-right tabular-nums">
                        {user.messageCount}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-600 tabular-nums">
                        {cooldownLabel}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                        {user.messagesSinceWait} / {settings.offlineTriggerCount}
                        {user.offlineNoticeSentForCycle ? ' · Offline sent' : ''}
                      </td>
                      <td className="py-3 px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingUser(user);
                              setReplyText('');
                            }}
                            title="Reply to user"
                            className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded cursor-pointer"
                          >
                            <Send className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onFastForwardCooldown(user.id)}
                            title="Expire 1-hour wait cooldown"
                            className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded cursor-pointer"
                          >
                            <Clock className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleBlock(user.id, !user.blocked)}
                            title={user.blocked ? 'Mark active' : 'Mark blocked'}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          >
                            {user.blocked ? (
                              <UserCheck className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <UserX className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteUser(user.id)}
                            title="Delete user"
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
