import { Database } from "bun:sqlite";
import type { AppConfig } from "./config";

export type AuthUser = {
  login: string;
  displayName: string;
  avatarUrl?: string | null;
};

export type AppSettings = {
  defaultAgent: "codex" | "claude";
  defaultAutopush: boolean;
  preferredModel: string;
  theme: "minimal";
};

export type RepoSession = {
  id: string;
  title: string;
  mode: string;
  agent: "codex" | "claude";
  baseBranch: string;
  branch: string;
  worktreePath: string;
  cliSessionId: string | null;
  autopushEnabled: boolean;
  status: string;
  conversationStarted: boolean;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
};

export type ChatMessage = {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

export type MessageRun = {
  id: string;
  sessionId: string;
  role: string;
  text: string;
  streamLogPath: string | null;
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
};

export type RunArtifact = {
  id: string;
  streamLogPath: string | null;
};

export type UploadItem = {
  id: string;
  sessionId: string | null;
  originalName: string;
  repoPath: string;
  mimeType: string | null;
  size: number;
  normalizedIntoPath: string | null;
  createdAt: string;
};

function nowIso() {
  return new Date().toISOString();
}

function mapSession(row: any): RepoSession | null {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    title: row.title,
    mode: row.mode,
    agent: row.agent,
    baseBranch: row.base_branch,
    branch: row.branch,
    worktreePath: row.worktree_path,
    cliSessionId: row.cli_session_id,
    autopushEnabled: Boolean(row.autopush_enabled),
    status: row.status,
    conversationStarted: Boolean(row.conversation_started),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastError: row.last_error,
  };
}

export class AppDb {
  readonly sqlite: Database;
  readonly defaults: AppSettings;

  constructor(config: AppConfig) {
    this.sqlite = new Database(config.databasePath, { create: true });
    this.defaults = {
      defaultAgent: config.defaultAgent,
      defaultAutopush: config.defaultAutopush,
      preferredModel: "",
      theme: "minimal",
    };

    this.migrate();
    this.ensureDefaults();
  }

  private migrate() {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS auth_sessions (
        id TEXT PRIMARY KEY,
        github_login TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_url TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        redirect_to TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS repo_sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        agent TEXT NOT NULL,
        base_branch TEXT NOT NULL,
        branch TEXT NOT NULL,
        worktree_path TEXT NOT NULL,
        cli_session_id TEXT,
        autopush_enabled INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'idle',
        conversation_started INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_error TEXT
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS message_runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        stream_log_path TEXT,
        exit_code INTEGER,
        started_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS uploads (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        original_name TEXT NOT NULL,
        repo_path TEXT NOT NULL,
        mime_type TEXT,
        size INTEGER NOT NULL,
        normalized_into_path TEXT,
        created_at TEXT NOT NULL
      );
    `);
  }

  private ensureDefaults() {
    const existing = this.getSettings();
    this.saveSettings(existing);
  }

  private readSetting(key: string) {
    const statement = this.sqlite.query("SELECT value FROM app_settings WHERE key = ?");
    const row = statement.get(key) as { value: string } | null;
    return row?.value;
  }

  private writeSetting(key: string, value: string) {
    const statement = this.sqlite.query(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);

    statement.run(key, value, nowIso());
  }

  getSettings(): AppSettings {
    return {
      defaultAgent: (this.readSetting("defaultAgent") as "codex" | "claude") ?? this.defaults.defaultAgent,
      defaultAutopush: (this.readSetting("defaultAutopush") ?? String(this.defaults.defaultAutopush)) === "true",
      preferredModel: this.readSetting("preferredModel") ?? this.defaults.preferredModel,
      theme: "minimal",
    };
  }

  saveSettings(partial: Partial<AppSettings>) {
    const current = this.getSettings();
    const next = { ...current, ...partial };
    this.writeSetting("defaultAgent", next.defaultAgent);
    this.writeSetting("defaultAutopush", String(next.defaultAutopush));
    this.writeSetting("preferredModel", next.preferredModel);
    this.writeSetting("theme", next.theme);
    return next;
  }

  createOauthState(state: string, redirectTo?: string | null) {
    this.sqlite
      .query("INSERT INTO oauth_states (state, redirect_to, created_at) VALUES (?, ?, ?)")
      .run(state, redirectTo ?? null, nowIso());
  }

  takeOauthState(state: string) {
    const row = this.sqlite
      .query("SELECT state, redirect_to, created_at FROM oauth_states WHERE state = ?")
      .get(state) as { state: string; redirect_to: string | null } | null;

    if (row) {
      this.sqlite.query("DELETE FROM oauth_states WHERE state = ?").run(state);
    }

    return row;
  }

  createAuthSession(id: string, user: AuthUser, expiresAt: string) {
    this.sqlite
      .query(`
        INSERT INTO auth_sessions (id, github_login, display_name, avatar_url, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(id, user.login, user.displayName, user.avatarUrl ?? null, nowIso(), expiresAt);
  }

  getAuthSession(id: string) {
    const row = this.sqlite
      .query(`
        SELECT id, github_login, display_name, avatar_url, expires_at
        FROM auth_sessions
        WHERE id = ?
      `)
      .get(id) as any;

    if (!row) {
      return null;
    }

    if (new Date(row.expires_at).getTime() < Date.now()) {
      this.deleteAuthSession(id);
      return null;
    }

    return {
      user: {
        login: row.github_login,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
      } satisfies AuthUser,
      expiresAt: row.expires_at,
    };
  }

  deleteAuthSession(id: string) {
    this.sqlite.query("DELETE FROM auth_sessions WHERE id = ?").run(id);
  }

  insertSession(session: RepoSession) {
    this.sqlite
      .query(`
        INSERT INTO repo_sessions (
          id, title, mode, agent, base_branch, branch, worktree_path, cli_session_id,
          autopush_enabled, status, conversation_started, created_at, updated_at, last_error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        session.id,
        session.title,
        session.mode,
        session.agent,
        session.baseBranch,
        session.branch,
        session.worktreePath,
        session.cliSessionId,
        session.autopushEnabled ? 1 : 0,
        session.status,
        session.conversationStarted ? 1 : 0,
        session.createdAt,
        session.updatedAt,
        session.lastError,
      );
  }

  listSessions() {
    const rows = this.sqlite
      .query(`
        SELECT *
        FROM repo_sessions
        ORDER BY updated_at DESC
      `)
      .all() as any[];

    return rows.map(mapSession).filter(Boolean) as RepoSession[];
  }

  getSession(id: string) {
    const row = this.sqlite.query("SELECT * FROM repo_sessions WHERE id = ?").get(id) as any;
    return mapSession(row);
  }

  updateSession(id: string, partial: Partial<RepoSession>) {
    const current = this.getSession(id);
    if (!current) {
      return null;
    }

    const next: RepoSession = {
      ...current,
      ...partial,
      updatedAt: nowIso(),
    };

    this.sqlite
      .query(`
        UPDATE repo_sessions
        SET
          title = ?,
          mode = ?,
          agent = ?,
          base_branch = ?,
          branch = ?,
          worktree_path = ?,
          cli_session_id = ?,
          autopush_enabled = ?,
          status = ?,
          conversation_started = ?,
          updated_at = ?,
          last_error = ?
        WHERE id = ?
      `)
      .run(
        next.title,
        next.mode,
        next.agent,
        next.baseBranch,
        next.branch,
        next.worktreePath,
        next.cliSessionId,
        next.autopushEnabled ? 1 : 0,
        next.status,
        next.conversationStarted ? 1 : 0,
        next.updatedAt,
        next.lastError,
        id,
      );

    return next;
  }

  insertMessage(message: ChatMessage) {
    this.sqlite
      .query("INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(message.id, message.sessionId, message.role, message.content, message.createdAt);
  }

  listMessages(sessionId: string) {
    const rows = this.sqlite
      .query("SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC")
      .all(sessionId) as any[];

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at,
    })) as ChatMessage[];
  }

  insertRun(run: MessageRun) {
    this.sqlite
      .query(`
        INSERT INTO message_runs (id, session_id, role, text, stream_log_path, exit_code, started_at, finished_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        run.id,
        run.sessionId,
        run.role,
        run.text,
        run.streamLogPath,
        run.exitCode,
        run.startedAt,
        run.finishedAt,
      );
  }

  finishRun(id: string, exitCode: number, text: string, finishedAt = nowIso()) {
    this.sqlite
      .query("UPDATE message_runs SET exit_code = ?, text = ?, finished_at = ? WHERE id = ?")
      .run(exitCode, text, finishedAt, id);
  }

  listRuns(sessionId: string) {
    const rows = this.sqlite
      .query("SELECT * FROM message_runs WHERE session_id = ? ORDER BY started_at DESC LIMIT 20")
      .all(sessionId) as any[];

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      role: row.role,
      text: row.text,
      streamLogPath: row.stream_log_path,
      exitCode: row.exit_code,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    })) as MessageRun[];
  }

  insertUpload(upload: UploadItem) {
    this.sqlite
      .query(`
        INSERT INTO uploads (id, session_id, original_name, repo_path, mime_type, size, normalized_into_path, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        upload.id,
        upload.sessionId,
        upload.originalName,
        upload.repoPath,
        upload.mimeType,
        upload.size,
        upload.normalizedIntoPath,
        upload.createdAt,
      );
  }

  listUploads(sessionId: string) {
    const rows = this.sqlite
      .query("SELECT * FROM uploads WHERE session_id = ? ORDER BY created_at DESC")
      .all(sessionId) as any[];

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      originalName: row.original_name,
      repoPath: row.repo_path,
      mimeType: row.mime_type,
      size: row.size,
      normalizedIntoPath: row.normalized_into_path,
      createdAt: row.created_at,
    })) as UploadItem[];
  }

  listRunArtifacts(sessionId: string) {
    const rows = this.sqlite
      .query("SELECT id, stream_log_path FROM message_runs WHERE session_id = ?")
      .all(sessionId) as Array<{ id: string; stream_log_path: string | null }>;

    return rows.map((row) => ({
      id: row.id,
      streamLogPath: row.stream_log_path,
    })) as RunArtifact[];
  }

  deleteSession(sessionId: string) {
    this.sqlite.transaction(() => {
      this.sqlite.query("DELETE FROM messages WHERE session_id = ?").run(sessionId);
      this.sqlite.query("DELETE FROM message_runs WHERE session_id = ?").run(sessionId);
      this.sqlite.query("DELETE FROM uploads WHERE session_id = ?").run(sessionId);
      this.sqlite.query("DELETE FROM repo_sessions WHERE id = ?").run(sessionId);
    })();
  }
}
