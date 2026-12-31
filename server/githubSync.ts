import fs from 'fs';
import path from 'path';

export interface GitHubStatus {
  tokenConfigured: boolean;
  defaultRepoUrl: string;
  defaultOwnerRepo: string;
  defaultBranch: string;
  fileCount: number;
}

export interface GitHubPushResult {
  ok: boolean;
  ownerRepo: string;
  branch: string;
  commitSha: string;
  commitUrl: string;
  filesPushed: number;
}

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  'coverage',
  '.aistudio',
]);

const SKIP_FILES = new Set(['.DS_Store']);

function shouldSkipFileName(name: string): boolean {
  if (SKIP_FILES.has(name)) return true;
  if (name.endsWith('.log')) return true;
  // Never push secret env files — allow only .env.example
  if (name.startsWith('.env') && name !== '.env.example') return true;
  return false;
}

function isSafeSegment(seg: string): boolean {
  return /^[A-Za-z0-9_.-]+$/.test(seg) && seg !== '.' && seg !== '..';
}

export function parseOwnerRepo(input: string): { owner: string; repo: string } | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  // Accept https://github.com/owner/repo(.git) or owner/repo
  let rawPath = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase() !== 'github.com') return null;
      rawPath = parsed.pathname;
    } catch {
      return null;
    }
  }

  rawPath = rawPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  const parts = rawPath.split('/');
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!isSafeSegment(owner) || !isSafeSegment(repo)) return null;
  return { owner, repo };
}

function isValidBranch(branch: string): boolean {
  return (
    branch.length > 0 &&
    branch.length <= 100 &&
    /^[A-Za-z0-9._/-]+$/.test(branch) &&
    !branch.includes('..') &&
    !branch.startsWith('/') &&
    !branch.endsWith('/') &&
    !branch.endsWith('.lock')
  );
}

export function collectProjectFiles(rootDir: string): Array<{ relPath: string; absPath: string; size: number }> {
  const baseDir = path.resolve(rootDir);
  const results: Array<{ relPath: string; absPath: string; size: number }> = [];

  function walk(currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.resolve(currentDir, entry.name);
      if (!fullPath.startsWith(baseDir + path.sep)) continue;

      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        if (shouldSkipFileName(entry.name)) continue;
        const stat = fs.statSync(fullPath);
        // Skip oversized binary blobs (> 2MB) to stay safe with GitHub API limits
        if (stat.size > 2 * 1024 * 1024) continue;
        const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
        results.push({ relPath, absPath: fullPath, size: stat.size });
      }
    }
  }

  walk(baseDir);
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

export function getGitHubStatus(rootDir: string): GitHubStatus {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const defaultRepoUrl =
    (process.env.GITHUB_REPO_URL || 'https://github.com/nishatmatubbar454-alt/My-bot-.git').trim();
  const parsed = parseOwnerRepo(defaultRepoUrl);
  const files = collectProjectFiles(rootDir);

  return {
    tokenConfigured: Boolean(token),
    defaultRepoUrl,
    defaultOwnerRepo: parsed ? `${parsed.owner}/${parsed.repo}` : '',
    defaultBranch: 'main',
    fileCount: files.length,
  };
}

async function ghRequest<T>(
  apiPath: string,
  token: string,
  options: { method?: string; body?: unknown } = {},
): Promise<{ ok: boolean; status: number; data?: T; message?: string }> {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'MeBit-Telegram-Bot-Manager',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errMsg =
      json && typeof json === 'object' && 'message' in json && typeof (json as { message?: unknown }).message === 'string'
        ? (json as { message: string }).message
        : `GitHub API returned HTTP ${res.status}`;
    return { ok: false, status: res.status, message: errMsg };
  }

  return { ok: true, status: res.status, data: json as T };
}

export async function pushProjectToGitHub(params: {
  rootDir: string;
  repoInput?: string;
  branch?: string;
  commitMessage?: string;
}): Promise<GitHubPushResult> {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  if (!token) {
    throw new Error('GITHUB_TOKEN is not set in Settings → Secrets on the server.');
  }

  const repoRaw =
    (params.repoInput || process.env.GITHUB_REPO_URL || 'https://github.com/nishatmatubbar454-alt/My-bot-.git').trim();
  const parsed = parseOwnerRepo(repoRaw);
  if (!parsed) {
    throw new Error('Invalid GitHub repository URL. Use https://github.com/owner/repo.git or owner/repo.');
  }

  const branch = (params.branch || 'main').trim();
  if (!isValidBranch(branch)) {
    throw new Error('Invalid branch name.');
  }

  const commitMessage =
    (params.commitMessage || 'Update MeBit Telegram Bot Manager').trim().slice(0, 200);

  const { owner, repo } = parsed;
  const repoMeta = await ghRequest<{ default_branch?: string; size?: number }>(
    `/repos/${owner}/${repo}`,
    token,
  );
  if (!repoMeta.ok) {
    throw new Error(`Unable to access ${owner}/${repo}: ${repoMeta.message}`);
  }

  const files = collectProjectFiles(params.rootDir);
  if (files.length === 0) {
    throw new Error('No project files found to push.');
  }

  // Check if branch already exists
  let existingRef = await ghRequest<{ object?: { sha?: string } }>(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    token,
  );

  // GitHub's Git Data API (/git/blobs, /git/trees) rejects completely empty repos with 409 "Git Repository is empty."
  // Bootstrap the repository with one initial file via the Contents API so Git Data API works cleanly.
  if (!existingRef.ok && (existingRef.status === 404 || existingRef.status === 409)) {
    const checkDefault = repoMeta.data?.default_branch
      ? await ghRequest<{ object?: { sha?: string } }>(
          `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(repoMeta.data.default_branch)}`,
          token,
        )
      : { ok: false, status: 404 };

    if (!checkDefault.ok && (checkDefault.status === 404 || checkDefault.status === 409)) {
      const bootstrapFile = files.find((f) => f.relPath === '.gitignore') || files[0];
      const bootstrapContent = fs.readFileSync(bootstrapFile.absPath).toString('base64');
      const encodedPath = bootstrapFile.relPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');

      const initRes = await ghRequest<{ commit?: { sha?: string } }>(
        `/repos/${owner}/${repo}/contents/${encodedPath}`,
        token,
        {
          method: 'PUT',
          body: {
            message: commitMessage,
            content: bootstrapContent,
            branch,
          },
        },
      );
      if (!initRes.ok) {
        throw new Error(`Failed initializing empty repository: ${initRes.message}`);
      }

      // Re-fetch ref now that the repository has an initial commit
      existingRef = await ghRequest<{ object?: { sha?: string } }>(
        `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
        token,
      );
    } else if (checkDefault.ok) {
      // Repo has commits on default branch; branch off that commit
      existingRef = checkDefault;
    }
  }

  let parentCommitSha = existingRef.ok ? existingRef.data?.object?.sha : undefined;
  let baseTreeSha: string | undefined;
  if (parentCommitSha) {
    const parentCommit = await ghRequest<{ tree?: { sha?: string } }>(
      `/repos/${owner}/${repo}/git/commits/${parentCommitSha}`,
      token,
    );
    if (parentCommit.ok) {
      baseTreeSha = parentCommit.data?.tree?.sha;
    }
  }

  // Pre-push safety scan: block accidental hardcoded tokens from ever reaching GitHub
  const secretPatterns = [
    /\bghp_[A-Za-z0-9]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/,
  ];

  // Upload blobs via GitHub Git Data API
  const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
  for (const file of files) {
    const rawBuffer = fs.readFileSync(file.absPath);
    if (!/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|zip)$/i.test(file.relPath)) {
      const textSample = rawBuffer.toString('utf8');
      if (secretPatterns.some((re) => re.test(textSample))) {
        throw new Error(
          `Blocked push for safety: ${file.relPath} appears to contain a raw token. Move it to environment variables (env / Secrets) first.`,
        );
      }
    }
    const contentBase64 = rawBuffer.toString('base64');
    const blobRes = await ghRequest<{ sha: string }>(`/repos/${owner}/${repo}/git/blobs`, token, {
      method: 'POST',
      body: {
        content: contentBase64,
        encoding: 'base64',
      },
    });
    if (!blobRes.ok || !blobRes.data?.sha) {
      throw new Error(`Failed uploading ${file.relPath}: ${blobRes.message}`);
    }
    treeEntries.push({
      path: file.relPath,
      mode: '100644',
      type: 'blob',
      sha: blobRes.data.sha,
    });
  }

  // Create tree
  const treeRes = await ghRequest<{ sha: string }>(`/repos/${owner}/${repo}/git/trees`, token, {
    method: 'POST',
    body: baseTreeSha
      ? { base_tree: baseTreeSha, tree: treeEntries }
      : { tree: treeEntries },
  });
  if (!treeRes.ok || !treeRes.data?.sha) {
    throw new Error(`Failed creating git tree: ${treeRes.message}`);
  }

  // Create commit
  const commitRes = await ghRequest<{ sha: string; html_url?: string }>(
    `/repos/${owner}/${repo}/git/commits`,
    token,
    {
      method: 'POST',
      body: {
        message: commitMessage,
        tree: treeRes.data.sha,
        parents: parentCommitSha ? [parentCommitSha] : [],
      },
    },
  );
  if (!commitRes.ok || !commitRes.data?.sha) {
    throw new Error(`Failed creating commit: ${commitRes.message}`);
  }

  const newSha = commitRes.data.sha;

  // Check specifically whether the target branch ref already exists
  const targetBranchRef = await ghRequest<{ object?: { sha?: string } }>(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    token,
  );

  // Update existing target branch ref or create new branch ref
  if (targetBranchRef.ok) {
    const updateRefRes = await ghRequest(
      `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      token,
      {
        method: 'PATCH',
        body: { sha: newSha, force: false },
      },
    );
    if (!updateRefRes.ok) {
      throw new Error(`Failed updating branch ${branch}: ${updateRefRes.message}`);
    }
  } else {
    const createRefRes = await ghRequest(`/repos/${owner}/${repo}/git/refs`, token, {
      method: 'POST',
      body: { ref: `refs/heads/${branch}`, sha: newSha },
    });
    if (!createRefRes.ok) {
      throw new Error(`Failed creating branch ${branch}: ${createRefRes.message}`);
    }
  }

  return {
    ok: true,
    ownerRepo: `${owner}/${repo}`,
    branch,
    commitSha: newSha,
    commitUrl: `https://github.com/${owner}/${repo}/commit/${newSha}`,
    filesPushed: treeEntries.length,
  };
}
