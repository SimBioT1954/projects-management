import type { AuthUser } from "../db";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function pageShell(title: string, body: string) {
  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="/static/styles.css" />
  </head>
  <body>
    ${body}
  </body>
</html>`;
}

export function renderLoginPage(options: {
  authMode: "github" | "disabled";
  allowDevLogin: boolean;
  githubConfigured: boolean;
}) {
  const authMessage =
    options.authMode === "github"
      ? options.githubConfigured
        ? `<a class="button primary" href="/auth/login">Continue with GitHub</a>`
        : `<p class="muted">GitHub OAuth is not configured yet. Fill <code>.env</code> and restart the service.</p>`
      : `<a class="button primary" href="/auth/dev-login">Open local session</a>`;

  const devButton =
    options.allowDevLogin && options.authMode === "github"
      ? `<a class="button ghost" href="/auth/dev-login">Local dev login</a>`
      : "";

  return pageShell(
    "Projects Management Web",
    `
      <main class="login-page">
        <div class="login-card">
          <p class="eyebrow">Projects Management Web</p>
          <h1>Репозиторий как интерфейс</h1>
          <p class="muted">
            Bun-веб-слой поверх реального git-репозитория, с CLI-агентами, qmd и мобильным доступом.
          </p>
          <div class="login-actions">
            ${authMessage}
            ${devButton}
          </div>
        </div>
      </main>
    `,
  );
}

export function renderAppPage(user: AuthUser) {
  return pageShell(
    "Projects Management Web",
    `
      <div id="app" data-user-login="${escapeHtml(user.login)}">
        <header class="topbar">
          <div>
            <p class="eyebrow">Projects Management Web</p>
            <h1>Репозиторий</h1>
          </div>
          <div class="topbar-actions">
            <span class="pill">${escapeHtml(user.displayName)}</span>
            <button id="logout-button" class="button ghost" type="button">Log out</button>
          </div>
        </header>

        <main class="layout">
          <aside class="panel sessions-panel">
            <div class="panel-header">
              <h2>Sessions</h2>
            </div>
            <form id="session-form" class="stack compact">
              <input id="session-title" name="title" type="text" placeholder="Новая сессия" />
              <div class="inline-fields">
                <select id="session-agent" name="agent">
                  <option value="codex">Codex</option>
                  <option value="claude">Claude</option>
                </select>
                <button class="button primary" type="submit">Create</button>
              </div>
            </form>
            <div id="session-list" class="session-list"></div>
            <form id="settings-form" class="stack settings-card">
              <h3>Defaults</h3>
              <label class="field">
                <span>Default agent</span>
                <select id="default-agent" name="defaultAgent">
                  <option value="codex">Codex</option>
                  <option value="claude">Claude</option>
                </select>
              </label>
              <label class="field checkbox">
                <input id="default-autopush" name="defaultAutopush" type="checkbox" />
                <span>Auto-push new sessions</span>
              </label>
              <button class="button ghost" type="submit">Save defaults</button>
            </form>
          </aside>

          <section class="panel chat-panel">
            <div id="session-meta" class="session-meta empty">Выбери или создай сессию.</div>
            <div id="messages" class="messages"></div>
            <form id="chat-form" class="chat-form">
              <textarea id="chat-input" name="message" rows="5" placeholder="Задача для агента"></textarea>
              <div class="chat-actions">
                <button id="send-button" class="button primary" type="submit">Send</button>
              </div>
            </form>
          </section>

          <section class="panel tools-panel">
            <nav class="tabs" id="tabs">
              <button class="tab active" data-tab="repo" type="button">Repo</button>
              <button class="tab" data-tab="files" type="button">Files</button>
              <button class="tab" data-tab="search" type="button">QMD</button>
            </nav>

            <div id="tab-repo" class="tab-panel active">
              <div id="repo-card" class="stack"></div>
            </div>

            <div id="tab-files" class="tab-panel">
              <div class="stack compact">
                <div id="files-toolbar" class="inline-fields">
                  <input id="file-path" type="text" placeholder="Путь" />
                  <button id="open-path-button" class="button ghost" type="button">Open</button>
                </div>
                <input id="upload-input" type="file" />
                <div id="file-list" class="file-list"></div>
                <textarea id="file-editor" rows="14" placeholder="Текстовый файл"></textarea>
                <div class="inline-fields">
                  <input id="file-save-message" type="text" placeholder="Commit message" />
                  <button id="file-save-button" class="button primary" type="button">Save</button>
                </div>
              </div>
            </div>

            <div id="tab-search" class="tab-panel">
              <form id="qmd-form" class="stack compact">
                <div class="inline-fields">
                  <select id="qmd-mode">
                    <option value="search">search</option>
                    <option value="query">query</option>
                    <option value="get">get</option>
                    <option value="status">status</option>
                    <option value="doctor">doctor</option>
                  </select>
                  <button class="button ghost" type="submit">Run</button>
                </div>
                <input id="qmd-input" type="text" placeholder="Строка или путь" />
              </form>
              <pre id="qmd-output" class="code-block"></pre>
            </div>
          </section>
        </main>
      </div>
      <script type="module" src="/static/app.js"></script>
    `,
  );
}
