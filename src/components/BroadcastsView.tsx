import { useState } from 'react';
import { Pause, Play, Send, Square } from 'lucide-react';
import type { BotSettings, BroadcastRecord, DashboardSnapshot } from '../types';

interface BroadcastsViewProps {
  broadcasts: BroadcastRecord[];
  stats: DashboardSnapshot['stats'];
  settings: BotSettings;
  adminChatId: string;
  onStartBroadcast: (
    text: string,
    targetScope: 'all' | 'real_only' | 'simulator_only',
  ) => Promise<void>;
  onPauseBroadcast: (id: string) => Promise<void>;
  onResumeBroadcast: (id: string) => Promise<void>;
  onCancelBroadcast: (id: string) => Promise<void>;
}

export function BroadcastsView({
  broadcasts,
  stats,
  settings,
  adminChatId,
  onStartBroadcast,
  onPauseBroadcast,
  onResumeBroadcast,
  onCancelBroadcast,
}: BroadcastsViewProps) {
  const [text, setText] = useState('');
  const [targetScope, setTargetScope] = useState<'all' | 'real_only' | 'simulator_only'>('all');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeBroadcast = broadcasts.find((b) => b.status === 'running' || b.status === 'paused');

  const eligibleCount =
    targetScope === 'real_only'
      ? stats.realUsers
      : targetScope === 'simulator_only'
        ? stats.simulatorUsers
        : stats.activeUsers;

  async function handleConfirmSend() {
    if (!text.trim() || activeBroadcast) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onStartBroadcast(text.trim(), targetScope);
      setText('');
      setConfirmOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start broadcast.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Active Broadcast Guard Notice */}
      {activeBroadcast && (
        <div className="border border-sky-200 bg-sky-50 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-sky-950">
              Active broadcast is currently {activeBroadcast.status === 'paused' ? 'paused' : 'running'}
            </div>
            <p className="text-xs text-sky-900/90 tabular-nums">
              Sent: {activeBroadcast.sentCount} / {activeBroadcast.totalUsers} · Waiting: {activeBroadcast.waitingCount} · Batch {activeBroadcast.currentBatch}/{activeBroadcast.totalBatches}. Starting a new broadcast is locked until this queue finishes or is stopped.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeBroadcast.status === 'running' ? (
              <button
                type="button"
                onClick={() => onPauseBroadcast(activeBroadcast.id)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pause</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onResumeBroadcast(activeBroadcast.id)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Resume</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onCancelBroadcast(activeBroadcast.id)}
              className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="border border-red-200 bg-red-50 text-red-900 rounded-lg px-5 py-3 text-xs font-medium">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Composer */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Compose Queue Broadcast</h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Persisted in Firebase and executed sequentially from admin chat{' '}
              <span className="font-mono tabular-nums">{adminChatId}</span>. Enforces{' '}
              <span className="font-mono tabular-nums">{Math.max(1000, settings.broadcastDelayMs) / 1000}s</span> delay per message, max{' '}
              <span className="font-mono tabular-nums">{settings.broadcastBatchSize}</span> per batch,{' '}
              <span className="font-mono tabular-nums">{settings.broadcastBatchPauseMs / 1000}s</span> pause between batches, and prioritizes Telegram <span className="font-mono">429 retry_after</span>.
            </p>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">Audience (Active Opt-in Users)</label>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                {(
                  [
                    { id: 'all', label: `Active (${stats.activeUsers})` },
                    { id: 'real_only', label: `Telegram (${stats.realUsers})` },
                    { id: 'simulator_only', label: `Simulator (${stats.simulatorUsers})` },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      setTargetScope(option.id);
                      setConfirmOpen(false);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      targetScope === option.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="broadcast-message" className="block text-xs font-medium text-slate-700">
                Broadcast Message
              </label>
              <textarea
                id="broadcast-message"
                rows={5}
                value={text}
                disabled={Boolean(activeBroadcast)}
                onChange={(e) => {
                  setText(e.target.value);
                  setConfirmOpen(false);
                }}
                placeholder={
                  activeBroadcast
                    ? 'Finish or stop the active broadcast before writing a new post...'
                    : 'আপনার ব্রডকাস্ট মেসেজ এখানে লিখুন...'
                }
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 resize-y disabled:bg-slate-50 disabled:text-slate-400"
              />
            </div>

            {!confirmOpen ? (
              <div className="flex items-center justify-between gap-4 pt-1">
                <span className="text-xs text-slate-500 tabular-nums">
                  {text.trim().length} characters · {eligibleCount} eligible queued
                </span>
                <button
                  type="button"
                  disabled={!text.trim() || Boolean(activeBroadcast)}
                  onClick={() => setConfirmOpen(true)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Review Broadcast
                </button>
              </div>
            ) : (
              <div className="border border-sky-200 bg-sky-50/70 rounded-md p-4 space-y-3">
                <div className="text-xs font-semibold text-sky-950 tabular-nums">
                  Queue this post for {eligibleCount} active users with official rate limits?
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting || Boolean(activeBroadcast)}
                    onClick={handleConfirmSend}
                    className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{submitting ? 'Queueing...' : `Start Queue (${eligibleCount})`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    Edit Message
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Live Telegram Preview */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Message Preview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Same preview and inline controls shown in Admin Chat.
            </p>
          </div>
          <div className="p-5 bg-slate-50 space-y-3">
            <div className="bg-white border border-slate-200 rounded-lg p-4 text-sm text-slate-900 whitespace-pre-wrap leading-relaxed min-h-24">
              {text.trim() ? (
                text
              ) : (
                <span className="text-slate-400">
                  Start typing on the left to preview your broadcast message and Telegram inline buttons.
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              <div className="bg-slate-200/80 text-slate-800 text-xs font-medium text-center py-2 rounded-md">
                🚀 এখনই ব্রডকাস্ট করুন ({eligibleCount} জন)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="bg-slate-200/80 text-slate-800 text-xs font-medium text-center py-2 rounded-md">
                  ⏸️ Pause
                </div>
                <div className="bg-slate-200/80 text-slate-800 text-xs font-medium text-center py-2 rounded-md">
                  ⏹️ Stop
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Broadcast Queue History & Controls */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Broadcast Queue Log & Live Statistics</h2>
        </div>

        {broadcasts.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-700">No broadcasts yet</p>
            <p className="text-xs text-slate-500">
              Start a queued broadcast above or run /broadcast in the Admin Chat.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {broadcasts.map((bc) => {
              const completed = bc.sentCount + bc.blockedCount + (bc.failedCount || 0);
              const pct =
                bc.totalUsers === 0
                  ? 100
                  : Math.min(100, Math.round((completed / bc.totalUsers) * 100));
              return (
                <div key={bc.id} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-6 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600">
                        {bc.status.charAt(0).toUpperCase() + bc.status.slice(1)} · {bc.initiatedBy}
                        {bc.isSimulated ? ' · Simulated' : ''}
                        {bc.totalBatches > 0 ? ` · Batch ${bc.currentBatch}/${bc.totalBatches}` : ''}
                      </span>

                      <div className="flex items-center gap-2">
                        {bc.status === 'running' && (
                          <button
                            type="button"
                            onClick={() => onPauseBroadcast(bc.id)}
                            className="text-xs font-medium text-amber-800 hover:text-amber-950 flex items-center gap-1 cursor-pointer"
                          >
                            <Pause className="w-3 h-3" aria-hidden="true" />
                            <span>Pause</span>
                          </button>
                        )}
                        {bc.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => onResumeBroadcast(bc.id)}
                            className="text-xs font-medium text-sky-700 hover:text-sky-900 flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            <span>Resume</span>
                          </button>
                        )}
                        {(bc.status === 'running' || bc.status === 'paused') && (
                          <button
                            type="button"
                            onClick={() => onCancelBroadcast(bc.id)}
                            className="text-xs font-medium text-red-700 hover:text-red-900 flex items-center gap-1 cursor-pointer"
                          >
                            <Square className="w-3 h-3" aria-hidden="true" />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                      {bc.text}
                    </p>

                    <div className="space-y-1">
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            bc.status === 'paused' ? 'bg-amber-500' : 'bg-sky-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums font-mono">
                        <span>Sent: {bc.sentCount}/{bc.totalUsers}</span>
                        <span>Blocked: {bc.blockedCount}</span>
                        <span>Failed: {bc.failedCount || 0}</span>
                        <span>Waiting: {bc.waitingCount}</span>
                      </div>
                    </div>

                    {bc.lastError && (
                      <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                        Last issue: {bc.lastError}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-6">
                    <pre className="text-xs font-mono leading-relaxed text-slate-800 whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-md p-3.5 tabular-nums">
                      {bc.progressText}
                    </pre>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
