import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { loadConfig } from "./config";
import { AppDb, type RepoSession } from "./db";
import { createAuthService } from "./lib/auth";
import {
  cleanupSessionWorktree,
  changedPathsBetween,
  commitAllChanges,
  commitPaths,
  createSessionRecord,
  createSessionWorktree,
  getHead,
  hasDirtyChanges,
  getSessionRepoStatus,
  listPath,
  newId,
  promoteSessionToBase,
  pushSessionBranch,
  saveUpload,
  sessionPath,
  shouldRefreshQmd,
  writeTextFile,
} from "./lib/git";
import { streamCommand } from "./lib/process";
import { createQmdManager } from "./lib/qmd";
import { renderAppPage, renderLoginPage } from "./lib/ui";

const config = loadConfig();
const db = new AppDb(config);
const auth = createAuthService(config, db);
const qmd = createQmdManager(config);
const app = new Hono();

const activeRuns = new Map<string, string>();

function nowIso() {
  return new Date().toISOString();
}

function sessionSummary(session: RepoSession) {
  return {
    ...session,
    worktreePath: session.worktreePath,
  };
}

function summarizeError(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function jsonError(c: Context, status: number, message: string) {
  return c.json({ error: message }, status);
}

function validateAgent(value: string | undefined) {
  return value === "claude" ? "claude" : "codex";
}

function hashContent(content: string) {
  return createHash("sha256").update(content).digest("hex");
}

async function ensureSession(sessionId: string) {
  const session = db.getSession(sessionId);
  if (!session) {
    throw new Error("Session not found.");
  }
  return session;
}

async function createNewSession(input?: { title?: string; agent?: "codex" | "claude"; autopush?: boolean }) {
  const settings = db.getSettings();
  const id = newId();
  const title = (input?.title || `${input?.agent || settings.defaultAgent} session`).trim();
  const agent = input?.agent || settings.defaultAgent;
  const autopush = input?.autopush ?? settings.defaultAutopush;
  const { branch, worktreePath } = await createSessionWorktree(config, id, title, agent);
  const session = createSessionRecord(id, title, agent, branch, worktreePath, config.repoBaseBranch, autopush);
  db.insertSession(session);
  return session;
}

async function getOrCreateManualSession(sessionId?: string | null) {
  if (sessionId) {
    return ensureSession(sessionId);
  }

  return createNewSession({
    title: `manual ${new Date().toISOString().slice(0, 10)}`,
  });
}

function composeAgentPrompt(session: RepoSession, userMessage: string) {
  return [
    `You are working inside the git worktree at "${session.worktreePath}" on branch "${session.branch}".`,
    `Read AGENTS.md before substantial work and follow repo rules.`,
    `Prefer ./bin/qmd search/query/get for retrieving repo context when useful.`,
    `Create meaningful commits in this session branch when you change the repo.`,
    `If you leave dirty changes behind, the web service will auto-commit them.`,
    `Do not push or merge branches yourself; the web service owns push and promotion.`,
    ``,
    `User request:`,
    userMessage,
  ].join("\n");
}

function extractEventText(event: any): string {
  if (!event) {
    return "";
  }

  if (typeof event === "string") {
    return event;
  }

  if (typeof event.delta === "string") {
    return event.delta;
  }

  if (typeof event.text === "string") {
    return event.text;
  }

  if (typeof event.message === "string") {
    return event.message;
  }

  if (typeof event.result === "string") {
    return event.result;
  }

  if (typeof event.output_text === "string") {
    return event.output_text;
  }

  const arrays = [
    event.content,
    event.message?.content,
    event.output,
    event.delta?.content,
  ].filter(Array.isArray);

  for (const content of arrays) {
    const text = content
      .map((part: any) => {
        if (typeof part === "string") {
          return part;
        }
        if (typeof part?.text === "string") {
          return part.text;
        }
        if (typeof part?.delta === "string") {
          return part.delta;
        }
        if (typeof part?.value === "string") {
          return part.value;
        }
        if (typeof part?.content === "string") {
          return part.content;
        }
        return "";
      })
      .join("");

    if (text) {
      return text;
    }
  }

  if (typeof event.error?.message === "string") {
    return event.error.message;
  }

  return "";
}

function mergeText(previous: string, nextText: string) {
  if (!nextText) {
    return { merged: previous, delta: "" };
  }

  if (!previous) {
    return { merged: nextText, delta: nextText };
  }

  if (nextText.startsWith(previous)) {
    return { merged: nextText, delta: nextText.slice(previous.length) };
  }

  if (previous.startsWith(nextText)) {
    return { merged: previous, delta: "" };
  }

  return { merged: previous + nextText, delta: nextText };
}

async function runAgent(session: RepoSession, userMessage: string, send: (event: string, data: any) => void) {
  if (activeRuns.has(session.id)) {
    throw new Error("An agent run is already active for this session.");
  }

  const isContinuation = session.conversationStarted;
  const currentSession = db.updateSession(session.id, {
    status: "running",
    lastError: null,
    conversationStarted: true,
  })!;

  activeRuns.set(session.id, "running");

  const runId = newId();
  const logPath = join(config.logsRoot, "runs", `${runId}.log`);
  const outputPath = join(config.logsRoot, "runs", `${runId}.assistant.txt`);
  const startHead = await getHead(config, currentSession);
  const prompt = composeAgentPrompt(currentSession, userMessage);
  let assistantText = "";

  db.insertMessage({
    id: newId(),
    sessionId: currentSession.id,
    role: "user",
    content: userMessage,
    createdAt: nowIso(),
  });

  db.insertRun({
    id: runId,
    sessionId: currentSession.id,
    role: "assistant",
    text: "",
    streamLogPath: logPath,
    exitCode: null,
    startedAt: nowIso(),
    finishedAt: null,
  });

  try {
    const cmd =
      currentSession.agent === "claude"
        ? [
            config.claudeBin,
            "--print",
            "--output-format",
            "stream-json",
            "--include-partial-messages",
            "--permission-mode",
            "bypassPermissions",
            "--dangerously-skip-permissions",
            "--add-dir",
            currentSession.worktreePath,
            "--session-id",
            currentSession.cliSessionId || currentSession.id,
            prompt,
          ]
        : isContinuation
          ? [
              config.codexBin,
              "-C",
              currentSession.worktreePath,
              "exec",
              "resume",
              ...(currentSession.cliSessionId ? [currentSession.cliSessionId] : ["--last"]),
              "--json",
              "--output-last-message",
              outputPath,
              "--dangerously-bypass-approvals-and-sandbox",
              prompt,
            ]
          : [
              config.codexBin,
              "-C",
              currentSession.worktreePath,
              "exec",
              "--json",
              "--output-last-message",
              outputPath,
              "--dangerously-bypass-approvals-and-sandbox",
              prompt,
            ];

    send("meta", { cmd, sessionId: currentSession.id, agent: currentSession.agent });

    const result = await streamCommand({
      cmd,
      cwd: currentSession.worktreePath,
      env: {
        ...process.env,
        ...config.agentProxyEnv,
      },
      logPath,
      onStdoutLine: async (line) => {
        if (!line.trim()) {
          return;
        }

        let parsed: any = null;
        try {
          parsed = JSON.parse(line);
        } catch {
          parsed = line;
        }

        const text = extractEventText(parsed);
        if (text) {
          const merged = mergeText(assistantText, text);
          assistantText = merged.merged;
          if (merged.delta) {
            send("text", { chunk: merged.delta });
          }
        }

        if (typeof parsed === "object" && parsed && typeof parsed.session_id === "string" && currentSession.agent === "codex") {
          db.updateSession(currentSession.id, { cliSessionId: parsed.session_id });
        }
      },
      onStderrLine: async (line) => {
        if (line.trim()) {
          send("stderr", { line });
        }
      },
    });

    if (currentSession.agent === "codex") {
      try {
        const outputFile = Bun.file(outputPath);
        if (await outputFile.exists()) {
          const finalText = await outputFile.text();
          if (finalText.trim()) {
            assistantText = finalText.trim();
          }
        }
      } catch {
        // best effort only
      }
    }

    const dirty = await hasDirtyChanges(config, currentSession);
    let autoCommit: { head: string; changedPaths: string[] } | null = null;

    if (dirty) {
      autoCommit = await commitAllChanges(
        config,
        currentSession,
        result.exitCode === 0 ? `Agent update via ${currentSession.agent}` : `WIP ${currentSession.agent} changes via web`,
      );
    }

    const endHead = await getHead(config, currentSession);
    const changedPaths = startHead !== endHead ? await changedPathsBetween(config, currentSession, startHead) : [];

    if (assistantText.trim()) {
      db.insertMessage({
        id: newId(),
        sessionId: currentSession.id,
        role: "assistant",
        content: assistantText.trim(),
        createdAt: nowIso(),
      });
    }

    db.finishRun(runId, result.exitCode, assistantText.trim());
    db.updateSession(currentSession.id, {
      status: result.exitCode === 0 ? "idle" : "error",
      lastError: result.exitCode === 0 ? null : `Agent exited with ${result.exitCode}`,
    });

    if (shouldRefreshQmd(changedPaths)) {
      qmd.scheduleInit(`agent:${currentSession.id}`);
    }

    const refreshedSession = db.getSession(currentSession.id)!;
    let autopush: null | { ok: boolean; repo?: unknown; error?: string } = null;
    if (changedPaths.length > 0 && result.exitCode === 0) {
      try {
        autopush = refreshedSession.autopushEnabled
          ? { ok: true, repo: await pushSessionBranch(config, refreshedSession) }
          : null;
      } catch (error) {
        const message = summarizeError(error);
        db.updateSession(currentSession.id, {
          lastError: `Auto-push failed: ${message}`,
        });
        autopush = { ok: false, error: message };
      }
    }

    send("done", {
      exitCode: result.exitCode,
      assistantText: assistantText.trim(),
      changedPaths,
      autoCommit,
      autopush,
      lastError: result.exitCode === 0 ? null : `Agent exited with ${result.exitCode}`,
    });
  } catch (error) {
    const message = summarizeError(error);
    db.finishRun(runId, 1, message);
    db.updateSession(currentSession.id, {
      status: "error",
      lastError: message,
    });
    send("error", { message });
  } finally {
    activeRuns.delete(session.id);
  }
}

function sseResponse(handler: (send: (event: string, data: any) => void) => Promise<void>) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        const send = (event: string, data: any) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        try {
          await handler(send);
        } catch (error) {
          send("error", {
            message: error instanceof Error ? error.message : "Unexpected streaming error.",
          });
        } finally {
          controller.close();
        }
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    },
  );
}

app.use("*", cors());
app.get("/static/*", serveStatic({ root: "./web" }));

app.get("/", (c) => {
  const user = auth.getAuthenticatedUser(c);
  if (!user) {
    return c.html(
      renderLoginPage({
        authMode: config.authMode,
        allowDevLogin: config.allowDevLogin,
        githubConfigured: auth.githubConfigured(),
      }),
    );
  }
  return c.html(renderAppPage(user));
});

app.get("/auth/login", (c) => auth.startGithubLogin(c));
app.get("/auth/callback", (c) => auth.handleGithubCallback(c));
app.get("/auth/dev-login", (c) => auth.devLogin(c));
app.post("/auth/logout", (c) => auth.logout(c));

app.use("/api/*", auth.requireAuth);

app.get("/api/me", (c) => {
  return c.json({
    user: c.get("user"),
    settings: db.getSettings(),
    qmdState: qmd.getState(),
  });
});

app.get("/api/settings", (c) => c.json(db.getSettings()));

app.put("/api/settings", async (c) => {
  const body = await c.req.json();
  const settings = db.saveSettings({
    defaultAgent: validateAgent(body.defaultAgent),
    defaultAutopush: Boolean(body.defaultAutopush),
  });
  return c.json(settings);
});

app.get("/api/sessions", async (c) => {
  return c.json({
    sessions: db.listSessions().map(sessionSummary),
  });
});

app.post("/api/sessions", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const session = await createNewSession({
    title: typeof body.title === "string" ? body.title : undefined,
    agent: validateAgent(body.agent),
    autopush: typeof body.autopush === "boolean" ? body.autopush : undefined,
  });

  return c.json({
    session: sessionSummary(session),
  });
});

app.get("/api/sessions/:id", async (c) => {
  const session = await ensureSession(c.req.param("id"));
  const [messages, uploads, repo] = await Promise.all([
    db.listMessages(session.id),
    db.listUploads(session.id),
    getSessionRepoStatus(config, session),
  ]);

  return c.json({
    session: sessionSummary(session),
    messages,
    uploads,
    repo,
    runs: db.listRuns(session.id),
    qmdState: qmd.getState(),
  });
});

app.post("/api/sessions/:id/messages/stream", async (c) => {
  const session = await ensureSession(c.req.param("id"));
  const body = await c.req.json();
  if (!body?.message || typeof body.message !== "string") {
    return jsonError(c, 400, "Missing message.");
  }

  return sseResponse(async (send) => {
    await runAgent(session, body.message, send);
  });
});

app.post("/api/sessions/:id/push", async (c) => {
  const session = await ensureSession(c.req.param("id"));
  const repo = await pushSessionBranch(config, session);
  db.updateSession(session.id, {
    lastError: null,
  });
  return c.json({ ok: true, repo });
});

app.post("/api/sessions/:id/promote", async (c) => {
  const session = await ensureSession(c.req.param("id"));
  const result = await promoteSessionToBase(config, session);
  return c.json(result, result.ok ? 200 : 409);
});

app.delete("/api/sessions/:id", async (c) => {
  const session = await ensureSession(c.req.param("id"));
  if (activeRuns.has(session.id)) {
    return jsonError(c, 409, "Session is currently running.");
  }

  const runArtifacts = db.listRunArtifacts(session.id);
  await cleanupSessionWorktree(config, session);
  db.deleteSession(session.id);

  for (const artifact of runArtifacts) {
    try {
      if (artifact.streamLogPath) {
        await unlink(artifact.streamLogPath);
      }
      await unlink(join(config.logsRoot, "runs", `${artifact.id}.assistant.txt`));
    } catch {
      // best effort
    }
  }

  return c.json({ ok: true });
});

app.post("/api/sessions/:id/autopush", async (c) => {
  const body = await c.req.json();
  const session = db.updateSession(c.req.param("id"), {
    autopushEnabled: Boolean(body.enabled),
  });

  if (!session) {
    return jsonError(c, 404, "Session not found.");
  }

  return c.json({ session: sessionSummary(session) });
});

app.get("/api/files", async (c) => {
  const sessionId = c.req.query("sessionId");
  if (!sessionId) {
    return jsonError(c, 400, "Missing sessionId.");
  }

  const session = await ensureSession(sessionId);
  const relativePath = c.req.query("path") ?? "";
  const download = c.req.query("download") === "1";

  const target = await listPath(session, relativePath);
  if (target.kind === "file" && download) {
    return new Response(Bun.file(sessionPath(session, relativePath)));
  }

  return c.json(target);
});

app.put("/api/files", async (c) => {
  const body = await c.req.json();
  const session = await getOrCreateManualSession(body.sessionId);

  if (typeof body.path !== "string" || typeof body.content !== "string") {
    return jsonError(c, 400, "Missing file path or content.");
  }

  const before = await listPath(session, body.path).catch(() => null);
  if (before?.kind === "directory") {
    return jsonError(c, 409, "Cannot overwrite a directory with file content.");
  }

  if (before?.kind === "file" && !before.isText) {
    return jsonError(c, 409, "Binary files cannot be edited in the text editor.");
  }

  await writeTextFile(session, body.path, body.content);
  const afterHash = hashContent(body.content);
  const beforeHash = before?.kind === "file" && before.isText && typeof before.content === "string" ? hashContent(before.content) : null;

  let commit = null;
  if (beforeHash !== afterHash) {
    commit = await commitPaths(
      config,
      session,
      [body.path],
      typeof body.message === "string" && body.message.trim() ? body.message.trim() : `Update ${body.path}`,
    );
  }

  if (commit && shouldRefreshQmd(commit.changedPaths)) {
    qmd.scheduleInit(`file:${session.id}`);
  }

  let autopush: null | { ok: boolean; repo?: unknown; error?: string } = null;
  if (commit) {
    try {
      const refreshedSession = db.getSession(session.id)!;
      autopush = refreshedSession.autopushEnabled
        ? { ok: true, repo: await pushSessionBranch(config, refreshedSession) }
        : null;
      db.updateSession(session.id, {
        lastError: null,
      });
    } catch (error) {
      const message = summarizeError(error);
      db.updateSession(session.id, {
        lastError: `Auto-push failed: ${message}`,
      });
      autopush = { ok: false, error: message };
    }
  }

  return c.json({
    ok: true,
    session: sessionSummary(db.getSession(session.id)!),
    commit,
    autopush,
  });
});

app.post("/api/uploads", async (c) => {
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return jsonError(c, 400, "Missing file.");
  }

  const session = await getOrCreateManualSession(typeof form.get("sessionId") === "string" ? String(form.get("sessionId")) : null);
  const preferredPath = typeof form.get("path") === "string" ? String(form.get("path")) : null;
  const saved = await saveUpload(session, file.name, await file.arrayBuffer(), preferredPath);

  const uploadId = newId();
  db.insertUpload({
    id: uploadId,
    sessionId: session.id,
    originalName: file.name,
    repoPath: saved.relativePath,
    mimeType: file.type || null,
    size: file.size,
    normalizedIntoPath: null,
    createdAt: nowIso(),
  });

  const commit = await commitPaths(
    config,
    session,
    [saved.relativePath],
    `Upload ${file.name}`,
  );

  if (commit && shouldRefreshQmd(commit.changedPaths)) {
    qmd.scheduleInit(`upload:${session.id}`);
  }

  let autopush: null | { ok: boolean; repo?: unknown; error?: string } = null;
  if (commit) {
    try {
      const refreshedSession = db.getSession(session.id)!;
      autopush = refreshedSession.autopushEnabled
        ? { ok: true, repo: await pushSessionBranch(config, refreshedSession) }
        : null;
      db.updateSession(session.id, {
        lastError: null,
      });
    } catch (error) {
      const message = summarizeError(error);
      db.updateSession(session.id, {
        lastError: `Auto-push failed: ${message}`,
      });
      autopush = { ok: false, error: message };
    }
  }

  return c.json({
    ok: true,
    session: sessionSummary(db.getSession(session.id)!),
    upload: db.listUploads(session.id).find((item) => item.id === uploadId),
    commit,
    autopush,
  });
});

app.get("/api/qmd/search", async (c) => {
  return c.json(await qmd.run("search", c.req.query("q") ?? ""));
});

app.get("/api/qmd/query", async (c) => {
  return c.json(await qmd.run("query", c.req.query("q") ?? ""));
});

app.get("/api/qmd/get", async (c) => {
  return c.json(await qmd.run("get", c.req.query("path") ?? ""));
});

app.get("/api/qmd/status", async (c) => {
  const kind = c.req.query("doctor") === "1" ? "doctor" : "status";
  return c.json(await qmd.run(kind));
});

app.onError((error, c) => {
  console.error(error);
  return c.json({ error: error.message || "Internal error" }, 500);
});

const server = Bun.serve({
  hostname: config.host,
  port: config.port,
  fetch: app.fetch,
});

console.log(`Projects Management Web listening on ${config.host}:${config.port}`);

export default server;
