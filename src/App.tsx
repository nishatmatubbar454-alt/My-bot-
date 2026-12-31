import { useCallback, useEffect, useState } from 'react';
import {
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Radio,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { BotSettings, DashboardSnapshot } from './types';
import { OverviewView } from './components/OverviewView';
import { SubscribersView } from './components/SubscribersView';
import { BroadcastsView } from './components/BroadcastsView';
import { SimulatorView } from './components/SimulatorView';
import { SettingsView } from './components/SettingsView';
import { GitHubSyncView } from './components/GitHubSyncView';

type TabId = 'overview' | 'subscribers' | 'broadcasts' | 'simulator' | 'github' | 'settings';

const NAV_ITEMS: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'subscribers', label: 'Subscribers', icon: Users },
  { id: 'broadcasts', label: 'Broadcasts', icon: Radio },
  { id: 'simulator', label: 'Simulator', icon: MessageSquareText },
  { id: 'github', label: 'GitHub Push', icon: GitBranch },
  { id: 'settings', label: 'Bot Rules', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [togglingBot, setTogglingBot] = useState(false);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard');
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach bot server');
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  // Poll faster while a broadcast is running so progress updates feel live
  useEffect(() => {
    const hasRunning = snapshot?.broadcasts.some((b) => b.status === 'running');
    const intervalMs = hasRunning ? 900 : 3000;
    const timer = setInterval(() => {
      void fetchSnapshot();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [fetchSnapshot, snapshot?.broadcasts]);

  async function handleReconnectTelegram() {
    setReconnecting(true);
    try {
      await fetch('/api/bot/reconnect', { method: 'POST' });
      await fetchSnapshot();
    } finally {
      setReconnecting(false);
    }
  }

  async function handleReconnectFirebase() {
    setReconnecting(true);
    try {
      await fetch('/api/firebase/reconnect', { method: 'POST' });
      await fetchSnapshot();
    } finally {
      setReconnecting(false);
    }
  }

  async function handleToggleBot(enabled: boolean) {
    setTogglingBot(true);
    try {
      await fetch('/api/bot/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      await fetchSnapshot();
    } finally {
      setTogglingBot(false);
    }
  }

  async function handleToggleBlock(userId: string, blocked: boolean) {
    await fetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocked }),
    });
    await fetchSnapshot();
  }

  async function handleFastForwardCooldown(userId: string) {
    await fetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fastForwardCooldown: true }),
    });
    await fetchSnapshot();
  }

  async function handleDeleteUser(userId: string) {
    await fetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    await fetchSnapshot();
  }

  async function handleReplyUser(userId: string, text: string) {
    await fetch(`/api/users/${encodeURIComponent(userId)}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    await fetchSnapshot();
  }

  async function handleStartBroadcast(
    text: string,
    targetScope: 'all' | 'real_only' | 'simulator_only',
  ) {
    const res = await fetch('/api/broadcasts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, targetScope }),
    });
    const data = await res.json().catch(() => ({}));
    await fetchSnapshot();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to start broadcast.');
    }
  }

  async function handlePauseBroadcast(id: string) {
    await fetch(`/api/broadcasts/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
    });
    await fetchSnapshot();
  }

  async function handleResumeBroadcast(id: string) {
    await fetch(`/api/broadcasts/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
    });
    await fetchSnapshot();
  }

  async function handleCancelBroadcast(id: string) {
    await fetch(`/api/broadcasts/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
    await fetchSnapshot();
  }

  async function handleSaveSettings(patch: Partial<BotSettings>) {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await fetchSnapshot();
  }

  async function handleResetSettings() {
    await fetch('/api/settings/reset', {
      method: 'POST',
    });
    await fetchSnapshot();
  }

  async function handleSimulateUserMessage(payload: {
    userId: string;
    firstName: string;
    username?: string;
    text: string;
  }) {
    const res = await fetch('/api/simulator/user-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    else await fetchSnapshot();
  }

  async function handleSimulateAdminMessage(text: string) {
    const res = await fetch('/api/simulator/admin-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    else await fetchSnapshot();
  }

  async function handleSimulateAdminCallback(callbackData: string) {
    const res = await fetch('/api/simulator/admin-callback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callbackData }),
    });
    const data = await res.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    else await fetchSnapshot();
  }

  async function handleClearMessages() {
    const res = await fetch('/api/simulator/clear-messages', { method: 'POST' });
    const data = await res.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    else await fetchSnapshot();
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  function selectTab(tab: TabId) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            MeBit Bot
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 text-slate-500 hover:text-slate-900 lg:hidden cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-sky-50 text-sky-800'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Admin Chat ID</div>
          <div className="font-mono tabular-nums text-slate-600">
            {snapshot?.status.adminChatId || '5569819998'}
          </div>
          <div className="pt-1 text-slate-400 truncate">
            {snapshot?.status.firebaseProjectId || 'me-bit'}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap shrink-0">Workspace</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{currentNav.label}</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('broadcasts')}
            className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Broadcast
          </button>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-7xl w-full mx-auto">
          {error && !snapshot ? (
            <div className="bg-white border border-red-200 rounded-lg p-6 text-center space-y-3">
              <p className="text-sm font-medium text-red-900">{error}</p>
              <button
                type="button"
                onClick={fetchSnapshot}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : !snapshot ? (
            <div className="space-y-4 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-lg" />
            </div>
          ) : activeTab === 'overview' ? (
            <OverviewView
              snapshot={snapshot}
              onNavigate={setActiveTab}
              onReconnectTelegram={handleReconnectTelegram}
              onReconnectFirebase={handleReconnectFirebase}
              onToggleBot={handleToggleBot}
              reconnecting={reconnecting}
              togglingBot={togglingBot}
            />
          ) : activeTab === 'subscribers' ? (
            <SubscribersView
              users={snapshot.users}
              settings={snapshot.settings}
              onToggleBlock={handleToggleBlock}
              onFastForwardCooldown={handleFastForwardCooldown}
              onDeleteUser={handleDeleteUser}
              onReplyUser={handleReplyUser}
              onGoToSimulator={() => setActiveTab('simulator')}
            />
          ) : activeTab === 'broadcasts' ? (
            <BroadcastsView
              broadcasts={snapshot.broadcasts}
              stats={snapshot.stats}
              settings={snapshot.settings}
              adminChatId={snapshot.status.adminChatId}
              onStartBroadcast={handleStartBroadcast}
              onPauseBroadcast={handlePauseBroadcast}
              onResumeBroadcast={handleResumeBroadcast}
              onCancelBroadcast={handleCancelBroadcast}
            />
          ) : activeTab === 'simulator' ? (
            <SimulatorView
              users={snapshot.users}
              messages={snapshot.messages}
              settings={snapshot.settings}
              adminChatId={snapshot.status.adminChatId}
              onSimulateUserMessage={handleSimulateUserMessage}
              onSimulateAdminMessage={handleSimulateAdminMessage}
              onSimulateAdminCallback={handleSimulateAdminCallback}
              onFastForwardCooldown={handleFastForwardCooldown}
              onClearMessages={handleClearMessages}
            />
          ) : activeTab === 'github' ? (
            <GitHubSyncView />
          ) : (
            <SettingsView
              settings={snapshot.settings}
              status={snapshot.status}
              onSave={handleSaveSettings}
              onReset={handleResetSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}
