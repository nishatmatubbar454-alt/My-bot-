import { useEffect, useState } from 'react';
import { Check, Database, KeyRound, RotateCcw, Save } from 'lucide-react';
import type { BotRuntimeStatus, BotSettings } from '../types';

interface SettingsViewProps {
  settings: BotSettings;
  status: BotRuntimeStatus;
  onSave: (patch: Partial<BotSettings>) => Promise<void>;
  onReset: () => Promise<void>;
}

const RTDB_RULES_SNIPPET = `{
  "rules": {
    "botData": {
      ".read": true,
      ".write": true
    }
  }
}`;

export function SettingsView({ settings, status, onSave, onReset }: SettingsViewProps) {
  const [form, setForm] = useState<BotSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSave(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    setSavedNotice(false);
    try {
      await onReset();
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Full Website Admin Control</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Edit every bot message, Admin Chat ID, formatting, timing, and broadcast rule directly from this website. Changes sync live to Firebase.
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-700 flex items-center gap-1 whitespace-nowrap shrink-0">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Saved</span>
            </span>
          )}
        </div>

        <div className="p-5 space-y-5">
          {/* Core User Messages */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-800">User-Facing Messages</div>

            <div className="space-y-1.5">
              <label htmlFor="start-greeting" className="block text-xs font-medium text-slate-700">
                /start Greeting Template (use {'{name}'} for user first name)
              </label>
              <textarea
                id="start-greeting"
                rows={3}
                value={form.startGreetingTemplate}
                onChange={(e) => setForm({ ...form, startGreetingTemplate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wait-reply" className="block text-xs font-medium text-slate-700">
                Hourly Wait Reply
              </label>
              <input
                id="wait-reply"
                type="text"
                value={form.waitReplyText}
                onChange={(e) => setForm({ ...form, waitReplyText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="offline-followup" className="block text-xs font-medium text-slate-700">
                Offline Follow-up Message (sent once per cycle after N follow-ups)
              </label>
              <input
                id="offline-followup"
                type="text"
                value={form.offlineFollowUpText}
                onChange={(e) => setForm({ ...form, offlineFollowUpText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>
          </div>

          {/* Admin Messages & ID */}
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="text-xs font-semibold text-slate-800">Admin Panel Messages & Chat ID</div>

            <div className="space-y-1.5">
              <label htmlFor="admin-chat-override" className="block text-xs font-medium text-slate-700">
                Admin Chat ID (leave blank to use default {status.adminChatId})
              </label>
              <input
                id="admin-chat-override"
                type="text"
                inputMode="numeric"
                value={form.adminChatIdOverride}
                onChange={(e) => setForm({ ...form, adminChatIdOverride: e.target.value })}
                placeholder={status.adminChatId}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-welcome" className="block text-xs font-medium text-slate-700">
                Admin /start Welcome Message
              </label>
              <textarea
                id="admin-welcome"
                rows={3}
                value={form.adminWelcomeText}
                onChange={(e) => setForm({ ...form, adminWelcomeText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="broadcast-prompt" className="block text-xs font-medium text-slate-700">
                Admin /broadcast Prompt Message
              </label>
              <textarea
                id="broadcast-prompt"
                rows={2}
                value={form.broadcastPromptText}
                onChange={(e) => setForm({ ...form, broadcastPromptText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>
          </div>

          {/* Timing & Behavior */}
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="text-xs font-semibold text-slate-800">Auto-Reply Timing</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="cooldown-min" className="block text-xs font-medium text-slate-700">
                  Wait Cooldown (minutes)
                </label>
                <input
                  id="cooldown-min"
                  type="number"
                  min={1}
                  max={1440}
                  value={form.cooldownMinutes}
                  onChange={(e) =>
                    setForm({ ...form, cooldownMinutes: Number(e.target.value) || 60 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="offline-trigger" className="block text-xs font-medium text-slate-700">
                  Follow-up Trigger (messages)
                </label>
                <input
                  id="offline-trigger"
                  type="number"
                  min={1}
                  max={20}
                  value={form.offlineTriggerCount}
                  onChange={(e) =>
                    setForm({ ...form, offlineTriggerCount: Number(e.target.value) || 2 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
              </div>
            </div>
          </div>

          {/* Broadcast Rate Limits */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="text-xs font-semibold text-slate-800">
              Telegram Official Broadcast Rate Limits
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="broadcast-delay" className="block text-xs font-medium text-slate-700">
                  Per-Message Delay (ms)
                </label>
                <input
                  id="broadcast-delay"
                  type="number"
                  min={1000}
                  max={10000}
                  value={form.broadcastDelayMs}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      broadcastDelayMs: Math.max(1000, Number(e.target.value) || 1000),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
                <p className="text-[11px] text-slate-500">Min 1000ms (1s)</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="batch-size" className="block text-xs font-medium text-slate-700">
                  Batch Size (msgs)
                </label>
                <input
                  id="batch-size"
                  type="number"
                  min={1}
                  max={20}
                  value={form.broadcastBatchSize}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      broadcastBatchSize: Math.max(1, Math.min(20, Number(e.target.value) || 20)),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
                <p className="text-[11px] text-slate-500">Max 20 per batch</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="batch-pause" className="block text-xs font-medium text-slate-700">
                  Batch Pause (ms)
                </label>
                <input
                  id="batch-pause"
                  type="number"
                  min={5000}
                  max={60000}
                  value={form.broadcastBatchPauseMs}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      broadcastBatchPauseMs: Math.max(5000, Number(e.target.value) || 5000),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
                <p className="text-[11px] text-slate-500">Min 5000ms (5s)</p>
              </div>
            </div>
          </div>

          {/* Toggles */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.botEnabled !== false}
                onChange={(e) => setForm({ ...form, botEnabled: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span className="text-sm text-slate-800">
                Bot Power <strong>ON</strong> (uncheck to pause Telegram polling & auto-replies)
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.boldAllMessages}
                onChange={(e) => setForm({ ...form, boldAllMessages: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span className="text-sm text-slate-800">
                Send all bot messages in <strong>Bold</strong> formatting
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoForwardEnabled}
                onChange={(e) => setForm({ ...form, autoForwardEnabled: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span className="text-sm text-slate-800">
                Forward every incoming user message to Admin Chat{' '}
                <span className="font-mono text-xs tabular-nums">
                  {form.adminChatIdOverride.trim() || status.adminChatId}
                </span>
              </span>
            </label>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={resetting || saving}
              onClick={handleReset}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{resetting ? 'Resetting...' : 'Reset Defaults'}</span>
            </button>

            <button
              type="submit"
              disabled={saving || resetting}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Setup Guide */}
      <div className="lg:col-span-5 space-y-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-600" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Server Environment Setup</h2>
          </div>
          <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
            <p>
              For safety, your Telegram Bot Token is read exclusively on the server and never sent to the browser. Add these entries in AI Studio Settings → Secrets:
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 font-mono text-[11px] text-slate-800 space-y-1">
              <div>TELEGRAM_BOT_TOKEN=&lt;your_botfather_token&gt;</div>
              <div>ADMIN_CHAT_ID={status.adminChatId}</div>
            </div>
            <p>
              Once connected, every message template, formatting rule, cooldown, forwarding toggle, and Admin Chat ID override can be controlled right from this website.
            </p>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-600" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Firebase Realtime Database</h2>
          </div>
          <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
            <p>
              Connected project: <span className="font-mono text-slate-900">{status.firebaseProjectId}</span>
            </p>
            <p className="font-mono text-[11px] break-all text-slate-500">
              {status.firebaseDatabaseUrl}
            </p>
            <p>
              If Realtime Database denies reads or writes, set rules for the <span className="font-mono">/botData</span> path in your Firebase Console (or tighten with Firebase Auth as needed):
            </p>
            <pre className="bg-slate-50 border border-slate-200 rounded-md p-3 font-mono text-[11px] text-slate-800 overflow-x-auto">
              {RTDB_RULES_SNIPPET}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
