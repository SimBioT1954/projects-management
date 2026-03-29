import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "../config";
import type { RepoSession } from "../db";
import { runCommand, runCommandOrThrow } from "./process";

const TEXT_EXTENSIONS = new Set([
  ".md",
  ".txt",
  ".json",
  ".yaml",
  ".yml",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".css",
  ".html",
  ".sh",
  ".toml",
  ".xml",
  ".csv",
]);

function stamp() {
  return new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
}

function sanitizeBranchChunk(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "session";
}

function gitEnv(config: AppConfig) {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: config.gitAuthorName,
    GIT_AUTHOR_EMAIL: config.gitAuthorEmail,
    GIT_COMMITTER_NAME: config.gitAuthorName,
    GIT_COMMITTER_EMAIL: config.gitAuthorEmail,
  } as Record<string, string>;
}

async function git(config: AppConfig, cwd: string, args: string[]) {
  return runCommand({ cmd: [config.gitBin, ...args], cwd, env: gitEnv(config) });
}

async function gitOrThrow(config: AppConfig, cwd: string, args: string[]) {
  return runCommandOrThrow({ cmd: [config.gitBin, ...args], cwd, env: gitEnv(config) });
}

function ensureWithin(root: string, relativePath = "") {
  const cleaned = relativePath.replace(/^\/+/, "");
  const candidate = resolve(root, cleaned);
  if (candidate !== root && !candidate.startsWith(`${root}/`)) {
    throw new Error("Path escapes worktree root.");
  }
  return candidate;
}

export async function createSessionWorktree(config: AppConfig, sessionId: string, title: string, agent: string) {
  await gitOrThrow(config, config.repoRoot, ["fetch", config.repoRemote, config.repoBaseBranch]);

  const slug = sanitizeBranchChunk(`${agent}-${title || "chat"}-${sessionId.slice(0, 8)}`);
  const branch = `session/${stamp()}-${slug}`;
  const worktreePath = join(config.worktreesRoot, branch.replace(/\//g, "__"));

  await gitOrThrow(config, config.repoRoot, [
    "worktree",
    "add",
    "-b",
    branch,
    worktreePath,
    `${config.repoRemote}/${config.repoBaseBranch}`,
  ]);

  return { branch, worktreePath };
}

export async function getHead(config: AppConfig, session: RepoSession) {
  const result = await gitOrThrow(config, session.worktreePath, ["rev-parse", "HEAD"]);
  return result.stdout.trim();
}

export async function getSessionRepoStatus(config: AppConfig, session: RepoSession) {
  const [statusResult, branchResult, headResult, lastCommitResult, aheadResult] = await Promise.all([
    git(config, session.worktreePath, ["status", "--short"]),
    git(config, session.worktreePath, ["branch", "--show-current"]),
    git(config, session.worktreePath, ["rev-parse", "--short", "HEAD"]),
    git(config, session.worktreePath, ["log", "-1", "--pretty=%h %s"]),
    git(config, session.worktreePath, [
      "rev-list",
      "--left-right",
      "--count",
      `${config.repoRemote}/${session.branch}...HEAD`,
    ]),
  ]);

  let ahead = { behind: 0, ahead: 0 };
  if (aheadResult.exitCode === 0) {
    const parts = aheadResult.stdout.trim().split(/\s+/).map(Number);
    ahead = { behind: parts[0] ?? 0, ahead: parts[1] ?? 0 };
  }

  return {
    branch: branchResult.stdout.trim() || session.branch,
    head: headResult.stdout.trim(),
    lastCommit: lastCommitResult.stdout.trim(),
    statusLines: statusResult.stdout.split(/\r?\n/).filter(Boolean),
    ahead,
  };
}

export async function pushSessionBranch(config: AppConfig, session: RepoSession) {
  await gitOrThrow(config, session.worktreePath, ["push", "-u", config.repoRemote, session.branch]);
  return getSessionRepoStatus(config, session);
}

export async function promoteSessionToBase(config: AppConfig, session: RepoSession) {
  await gitOrThrow(config, config.repoRoot, ["fetch", config.repoRemote, session.baseBranch]);

  const ancestorCheck = await git(config, config.repoRoot, [
    "merge-base",
    "--is-ancestor",
    `${config.repoRemote}/${session.baseBranch}`,
    session.branch,
  ]);

  if (ancestorCheck.exitCode !== 0) {
    return {
      ok: false,
      message: `Branch ${session.branch} diverged from ${config.repoRemote}/${session.baseBranch}.`,
    };
  }

  const pushResult = await git(config, config.repoRoot, [
    "push",
    config.repoRemote,
    `refs/heads/${session.branch}:refs/heads/${session.baseBranch}`,
  ]);

  if (pushResult.exitCode !== 0) {
    return {
      ok: false,
      message: pushResult.stderr.trim() || pushResult.stdout.trim(),
    };
  }

  return {
    ok: true,
    message: `Promoted ${session.branch} to ${session.baseBranch}.`,
  };
}

export async function hasDirtyChanges(config: AppConfig, session: RepoSession) {
  const result = await gitOrThrow(config, session.worktreePath, ["status", "--short"]);
  return result.stdout.trim().length > 0;
}

export async function commitAllChanges(config: AppConfig, session: RepoSession, message: string) {
  await gitOrThrow(config, session.worktreePath, ["add", "-A"]);
  const staged = await git(config, session.worktreePath, ["diff", "--cached", "--name-only", "--"]);

  if (!staged.stdout.trim()) {
    return null;
  }

  await gitOrThrow(config, session.worktreePath, ["commit", "-m", message]);
  return {
    head: await getHead(config, session),
    changedPaths: staged.stdout.split(/\r?\n/).filter(Boolean),
  };
}

export async function commitPaths(
  config: AppConfig,
  session: RepoSession,
  paths: string[],
  message: string,
) {
  const normalized = [...new Set(paths.map((path) => path.replace(/^\/+/, "")))];
  if (normalized.length === 0) {
    return null;
  }

  await gitOrThrow(config, session.worktreePath, ["add", "--", ...normalized]);
  const staged = await git(config, session.worktreePath, ["diff", "--cached", "--name-only", "--"]);

  if (!staged.stdout.trim()) {
    return null;
  }

  await gitOrThrow(config, session.worktreePath, ["commit", "-m", message]);
  const changed = staged.stdout.split(/\r?\n/).filter(Boolean);

  return {
    head: await getHead(config, session),
    changedPaths: changed,
  };
}

export async function changedPathsBetween(config: AppConfig, session: RepoSession, fromRef: string, toRef = "HEAD") {
  const result = await gitOrThrow(config, session.worktreePath, ["diff", "--name-only", `${fromRef}..${toRef}`]);
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

export function shouldRefreshQmd(paths: string[]) {
  return paths.some((path) => path.endsWith(".md"));
}

export function sessionPath(session: RepoSession, relativePath?: string) {
  return ensureWithin(session.worktreePath, relativePath ?? "");
}

export async function listPath(session: RepoSession, relativePath = "") {
  const targetPath = sessionPath(session, relativePath);
  const targetStat = await stat(targetPath);

  if (targetStat.isDirectory()) {
    const entries = await readdir(targetPath, { withFileTypes: true });
    const items = await Promise.all(
      entries
        .filter((entry) => entry.name !== ".git")
        .map(async (entry) => {
          const entryPath = join(targetPath, entry.name);
          const entryStat = await stat(entryPath);
          const relative = entryPath.slice(session.worktreePath.length + 1);
          return {
            name: entry.name,
            path: relative,
            isDirectory: entry.isDirectory(),
            size: entryStat.size,
            modifiedAt: entryStat.mtime.toISOString(),
          };
        }),
    );

    items.sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) {
        return left.isDirectory ? -1 : 1;
      }
      return left.name.localeCompare(right.name);
    });

    return {
      kind: "directory" as const,
      path: relativePath,
      items,
    };
  }

  const extension = extname(targetPath).toLowerCase();
  const isText = TEXT_EXTENSIONS.has(extension);
  const payload = isText ? await readFile(targetPath, "utf8") : null;

  return {
    kind: "file" as const,
    path: relativePath,
    name: basename(targetPath),
    isText,
    content: payload,
    size: targetStat.size,
    modifiedAt: targetStat.mtime.toISOString(),
  };
}

export async function writeTextFile(session: RepoSession, relativePath: string, content: string) {
  const targetPath = sessionPath(session, relativePath);
  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, content, "utf8");
}

export async function saveUpload(session: RepoSession, fileName: string, data: ArrayBuffer, preferredPath?: string | null) {
  const now = new Date();
  const relativeBase =
    preferredPath?.replace(/^\/+/, "") ||
    join(
      "work",
      "inbox",
      String(now.getUTCFullYear()),
      String(now.getUTCMonth() + 1).padStart(2, "0"),
      String(now.getUTCDate()).padStart(2, "0"),
      fileName,
    );

  let relativePath = relativeBase;
  let targetPath = sessionPath(session, relativePath);
  let counter = 1;

  while (existsSync(targetPath)) {
    const extension = extname(fileName);
    const stem = basename(fileName, extension);
    const nextName = `${stem}-${counter}${extension}`;
    const nextRelative = join(dirname(relativeBase), nextName);
    relativePath = nextRelative;
    targetPath = sessionPath(session, relativePath);
    counter += 1;
  }

  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, Buffer.from(data));

  return { relativePath, absolutePath: targetPath };
}

export async function cleanupSessionWorktree(config: AppConfig, session: RepoSession) {
  const managedBranch = session.branch.startsWith("session/");
  const worktreeList = await git(config, config.repoRoot, ["worktree", "list", "--porcelain"]);
  const worktreeRegistered = worktreeList.stdout
    .split(/\r?\n/)
    .some((line) => line === `worktree ${session.worktreePath}`);

  if (worktreeRegistered) {
    await gitOrThrow(config, config.repoRoot, ["worktree", "remove", "--force", session.worktreePath]);
  } else {
    const absoluteWorktree = resolve(session.worktreePath);
    const absoluteRoot = resolve(config.worktreesRoot);
    if (absoluteWorktree.startsWith(`${absoluteRoot}/`)) {
      await rm(absoluteWorktree, { recursive: true, force: true });
    }
  }

  if (managedBranch) {
    const localBranch = await git(config, config.repoRoot, ["show-ref", "--verify", "--quiet", `refs/heads/${session.branch}`]);
    if (localBranch.exitCode === 0) {
      await gitOrThrow(config, config.repoRoot, ["branch", "-D", session.branch]);
    }

    const remoteBranch = await git(config, config.repoRoot, [
      "ls-remote",
      "--exit-code",
      "--heads",
      config.repoRemote,
      session.branch,
    ]);
    if (remoteBranch.exitCode === 0) {
      await gitOrThrow(config, config.repoRoot, ["push", config.repoRemote, "--delete", session.branch]);
    }
  }
}

export function createSessionRecord(
  id: string,
  title: string,
  agent: "codex" | "claude",
  branch: string,
  worktreePath: string,
  baseBranch: string,
  autopushEnabled: boolean,
): RepoSession {
  const now = new Date().toISOString();
  return {
    id,
    title,
    mode: "chat",
    agent,
    baseBranch,
    branch,
    worktreePath,
    cliSessionId: agent === "claude" ? id : null,
    autopushEnabled,
    status: "idle",
    conversationStarted: false,
    createdAt: now,
    updatedAt: now,
    lastError: null,
  };
}

export function newId() {
  return randomUUID();
}
