import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

function env(name: string, fallback?: string) {
  const value = process.env[name];
  if (value === undefined || value === "") {
    return fallback;
  }
  return value;
}

function envBoolean(name: string, fallback: boolean) {
  const value = env(name);
  if (value === undefined) {
    return fallback;
  }
  return TRUE_VALUES.has(value.toLowerCase());
}

function envNumber(name: string, fallback: number) {
  const value = env(name);
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function ensureDir(path: string) {
  mkdirSync(path, { recursive: true });
  return path;
}

export type AppConfig = {
  host: string;
  port: number;
  baseUrl: string;
  secureCookies: boolean;
  authMode: "github" | "disabled";
  allowDevLogin: boolean;
  sessionTtlDays: number;
  sessionCookieName: string;
  sessionSecret: string;
  repoRoot: string;
  repoRemote: string;
  repoBaseBranch: string;
  defaultAgent: "codex" | "claude";
  defaultAutopush: boolean;
  stateDir: string;
  databasePath: string;
  worktreesRoot: string;
  logsRoot: string;
  uploadsRoot: string;
  staticRoot: string;
  qmdInitDebounceMs: number;
  githubClientId?: string;
  githubClientSecret?: string;
  githubAllowedUsers: string[];
  codexBin: string;
  claudeBin: string;
  gitBin: string;
  bunBin: string;
  gitAuthorName: string;
  gitAuthorEmail: string;
  agentProxyEnv: Record<string, string>;
};

function proxyEnv(prefix: string) {
  const shared = env(`${prefix}_PROXY_URL`);
  const httpProxy = env(`${prefix}_HTTP_PROXY`, shared);
  const httpsProxy = env(`${prefix}_HTTPS_PROXY`, shared);
  const allProxy = env(`${prefix}_ALL_PROXY`, shared);
  const explicitNoProxy = env(`${prefix}_NO_PROXY`);
  const anyProxyConfigured = Boolean(shared || httpProxy || httpsProxy || allProxy || explicitNoProxy);
  if (!anyProxyConfigured) {
    return {};
  }

  const noProxy = explicitNoProxy ?? "127.0.0.1,localhost";

  const values = {
    HTTP_PROXY: httpProxy,
    HTTPS_PROXY: httpsProxy,
    ALL_PROXY: allProxy,
    NO_PROXY: noProxy,
  };

  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!value) {
      continue;
    }
    output[key] = value;
    output[key.toLowerCase()] = value;
  }

  return output;
}

export function loadConfig(): AppConfig {
  const baseUrl = env("APP_BASE_URL", "http://127.0.0.1:3040")!;
  const stateDir = resolve(env("APP_STATE_DIR", join(homedir(), ".local", "share", "projects-management-web"))!);
  const repoRoot = resolve(env("REPO_ROOT", process.cwd())!);
  const githubAllowedUsers = (env("GITHUB_ALLOWED_USERS", "") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const authMode = (env("APP_AUTH_MODE", "github") ?? "github") === "disabled" ? "disabled" : "github";

  const config: AppConfig = {
    host: env("APP_HOST", "127.0.0.1")!,
    port: envNumber("APP_PORT", 3040),
    baseUrl,
    secureCookies: new URL(baseUrl).protocol === "https:",
    authMode,
    allowDevLogin: envBoolean("APP_ALLOW_DEV_LOGIN", false),
    sessionTtlDays: envNumber("APP_SESSION_TTL_DAYS", 30),
    sessionCookieName: "home_web_session",
    sessionSecret: env("APP_SESSION_SECRET", "development-session-secret")!,
    repoRoot,
    repoRemote: env("REPO_REMOTE", "origin")!,
    repoBaseBranch: env("REPO_BASE_BRANCH", "dev")!,
    defaultAgent: (env("DEFAULT_AGENT", "codex") === "claude" ? "claude" : "codex") as "codex" | "claude",
    defaultAutopush: envBoolean("DEFAULT_AUTOPUSH", true),
    stateDir: ensureDir(stateDir),
    databasePath: join(stateDir, "app.sqlite"),
    worktreesRoot: ensureDir(join(stateDir, "worktrees")),
    logsRoot: ensureDir(join(stateDir, "logs")),
    uploadsRoot: ensureDir(join(stateDir, "uploads")),
    staticRoot: join(import.meta.dir, "static"),
    qmdInitDebounceMs: envNumber("QMD_INIT_DEBOUNCE_MS", 4000),
    githubClientId: env("GITHUB_CLIENT_ID"),
    githubClientSecret: env("GITHUB_CLIENT_SECRET"),
    githubAllowedUsers,
    codexBin: env("CODEX_BIN", "codex")!,
    claudeBin: env("CLAUDE_BIN", "claude")!,
    gitBin: env("GIT_BIN", "git")!,
    bunBin: env("BUN_BIN", "bun")!,
    gitAuthorName: env("GIT_AUTHOR_NAME", "Projects Management Web")!,
    gitAuthorEmail: env("GIT_AUTHOR_EMAIL", "home-web@local")!,
    agentProxyEnv: proxyEnv("AGENT"),
  };

  ensureDir(join(config.logsRoot, "runs"));
  ensureDir(join(config.logsRoot, "qmd"));

  return config;
}
