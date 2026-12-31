import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, GitBranch, KeyRound, RefreshCw, Upload } from 'lucide-react';

interface GitHubStatus {
  tokenConfigured: boolean;
  defaultRepoUrl: string;
  defaultOwnerRepo: string;
  defaultBranch: string;
  fileCount: number;
}

interface PushResult {
  ok: boolean;
  ownerRepo: string;
  branch: string;
  commitSha: string;
  commitUrl: string;
  filesPushed: number;
}

export function GitHubSyncView() {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [commitMessage, setCommitMessage] = useState('Update MeBit Telegram Bot Manager');
  const [pushing, setPushing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [result, setResult] = useState<PushResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/github/status');
      if (!res.ok) throw new Error(`Status check failed (${res.status})`);
      const data = (await res.json()) as GitHubStatus;
      setStatus(data);
      setRepoUrl((prev) => prev || data.defaultRepoUrl);
      setBranch((prev) => prev || data.defaultBranch || 'main');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check GitHub status.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handlePush(e: React.FormEvent) {
    e.preventDefault();
    if (!status?.tokenConfigured || pushing) return;
    setPushing(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch('/api/github/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: repoUrl.trim(),
          branch: branch.trim() || 'main',
          commitMessage: commitMessage.trim() || 'Update MeBit Telegram Bot Manager',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'GitHub push failed.');
      }
      setResult(data as PushResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub push failed.');
    } finally {
      setPushing(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handlePush}
        className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Push Project to GitHub</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Uses <span className="font-mono">GITHUB_TOKEN</span> from server environment secrets. No tokens are entered or shown in the browser.
            </p>
          </div>
          <button
            type="button"
            onClick={loadStatus}
            disabled={refreshing}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Check Env</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          {!status ? (
            <div className="text-xs text-slate-500 py-4">Checking server GitHub configuration...</div>
          ) : !status.tokenConfigured ? (
            <div className="border border-amber-200 bg-amber-50 rounded-md px-4 py-3 text-xs text-amber-950 leading-relaxed">
              <strong>GITHUB_TOKEN</strong> is not configured in server Secrets yet. Add it in <strong>Settings → Secrets</strong> (name: <span className="font-mono">GITHUB_TOKEN</span>), then click <strong>Check Env</strong>.
            </div>
          ) : (
            <div className="border border-emerald-200 bg-emerald-50 rounded-md px-4 py-3 text-xs text-emerald-950 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>
                <strong>GITHUB_TOKEN</strong> detected on server · Ready to sync{' '}
                <span className="font-mono tabular-nums">{status.fileCount}</span> project files (secret <span className="font-mono">.env</span> files excluded).
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="gh-repo" className="block text-xs font-medium text-slate-700">
              Repository URL (or owner/repo)
            </label>
            <input
              id="gh-repo"
              type="text"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo.git"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="gh-branch" className="block text-xs font-medium text-slate-700">
                Branch
              </label>
              <div className="relative">
                <GitBranch
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="gh-branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gh-commit" className="block text-xs font-medium text-slate-700">
                Commit Message
              </label>
              <input
                id="gh-commit"
                type="text"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Update MeBit Telegram Bot Manager"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
              />
            </div>
          </div>

          {error && (
            <div className="border border-red-200 bg-red-50 text-red-900 rounded-md px-4 py-3 text-xs font-medium">
              {error}
            </div>
          )}

          {result && (
            <div className="border border-emerald-200 bg-emerald-50 text-emerald-950 rounded-md px-4 py-3 space-y-1.5 text-xs">
              <div className="font-semibold">
                Pushed {result.filesPushed} files to {result.ownerRepo} ({result.branch})
              </div>
              <div className="font-mono text-[11px] text-emerald-900 flex items-center gap-2">
                <span>Commit: {result.commitSha.slice(0, 7)}</span>
                <a
                  href={result.commitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline hover:text-emerald-950"
                >
                  <span>View on GitHub</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={!status?.tokenConfigured || pushing || !repoUrl.trim()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{pushing ? 'Pushing...' : 'Push to GitHub'}</span>
            </button>
          </div>
        </div>
      </form>

      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-slate-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Server Env Variables</h2>
        </div>
        <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
          <p>
            Configure these variables in AI Studio <strong>Settings → Secrets</strong>. Your token stays strictly on the server and is never displayed on this website:
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 font-mono text-[11px] text-slate-800 space-y-1">
            <div>TELEGRAM_BOT_TOKEN=&lt;your_bot_token&gt;</div>
            <div>ADMIN_CHAT_ID=5569819998</div>
            <div>FIREBASE_DATABASE_URL=https://me-bit-default-rtdb.firebaseio.com</div>
            <div>GITHUB_TOKEN=&lt;your_github_pat&gt;</div>
            <div>GITHUB_REPO_URL=https://github.com/nishatmatubbar454-alt/My-bot-.git</div>
          </div>
          <p>
            When you click <strong>Push to GitHub</strong>, only project code and the empty <span className="font-mono">.env.example</span> template are pushed. The server skips <span className="font-mono">node_modules</span>, <span className="font-mono">dist</span>, <span className="font-mono">.git</span>, and all secret <span className="font-mono">.env</span> files, and blocks accidental raw tokens automatically.
          </p>
        </div>
      </section>
    </div>
  );
}
