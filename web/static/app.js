const state = {
  user: null,
  settings: null,
  sessions: [],
  currentSession: null,
  currentSessionDetail: null,
  currentFilePath: "",
  currentFileRecord: null,
  currentDirectory: "",
  streaming: false,
};

const dom = {
  sessionList: document.getElementById("session-list"),
  sessionForm: document.getElementById("session-form"),
  sessionTitle: document.getElementById("session-title"),
  sessionAgent: document.getElementById("session-agent"),
  settingsForm: document.getElementById("settings-form"),
  defaultAgent: document.getElementById("default-agent"),
  defaultAutopush: document.getElementById("default-autopush"),
  sessionMeta: document.getElementById("session-meta"),
  messages: document.getElementById("messages"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  sendButton: document.getElementById("send-button"),
  repoCard: document.getElementById("repo-card"),
  filePath: document.getElementById("file-path"),
  openPathButton: document.getElementById("open-path-button"),
  uploadInput: document.getElementById("upload-input"),
  fileList: document.getElementById("file-list"),
  fileEditor: document.getElementById("file-editor"),
  fileSaveMessage: document.getElementById("file-save-message"),
  fileSaveButton: document.getElementById("file-save-button"),
  qmdForm: document.getElementById("qmd-form"),
  qmdMode: document.getElementById("qmd-mode"),
  qmdInput: document.getElementById("qmd-input"),
  qmdOutput: document.getElementById("qmd-output"),
  logoutButton: document.getElementById("logout-button"),
  tabs: document.getElementById("tabs"),
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload.error || payload.message || message;
    } catch {
      const text = await response.text();
      if (text) {
        message = text;
      }
    }
    throw new Error(message);
  }

  return response.json();
}

async function readEventStream(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";

    for (const chunk of chunks) {
      const lines = chunk.split("\n");
      let event = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event:")) {
          event = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          data += line.slice(5).trim();
        }
      }

      if (data) {
        onEvent(event, JSON.parse(data));
      }
    }
  }
}

function setStreaming(isStreaming) {
  state.streaming = isStreaming;
  dom.sendButton.disabled = isStreaming || !state.currentSession;
  dom.chatInput.disabled = isStreaming || !state.currentSession;
}

function renderSessionList() {
  dom.sessionList.innerHTML = "";

  if (!state.sessions.length) {
    dom.sessionList.innerHTML = `<p class="muted">Сессий пока нет.</p>`;
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const session of state.sessions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `session-item ${state.currentSession?.id === session.id ? "active" : ""}`;
    button.innerHTML = `
      <strong>${escapeHtml(session.title)}</strong>
      <span>${escapeHtml(session.agent)} · ${escapeHtml(session.branch)}</span>
    `;
    button.addEventListener("click", () => {
      void selectSession(session.id);
    });
    fragment.appendChild(button);
  }

  dom.sessionList.appendChild(fragment);
}

function renderMessages() {
  dom.messages.innerHTML = "";
  const messages = state.currentSessionDetail?.messages || [];

  if (!messages.length) {
    dom.messages.innerHTML = `<div class="message assistant"><p>Сессия готова. Отправь задачу агенту.</p></div>`;
    return;
  }

  for (const message of messages) {
    const wrapper = document.createElement("div");
    wrapper.className = `message ${message.role}`;
    wrapper.innerHTML = `
      <div class="message-meta">${escapeHtml(message.role)} · ${escapeHtml(new Date(message.createdAt).toLocaleString())}</div>
      <pre>${escapeHtml(message.content)}</pre>
    `;
    dom.messages.appendChild(wrapper);
  }

  dom.messages.scrollTop = dom.messages.scrollHeight;
}

function renderSessionMeta() {
  if (!state.currentSessionDetail) {
    dom.sessionMeta.className = "session-meta empty";
    dom.sessionMeta.textContent = "Выбери или создай сессию.";
    return;
  }

  const { session, repo } = state.currentSessionDetail;
  dom.sessionMeta.className = "session-meta";
  dom.sessionMeta.innerHTML = `
    <div>
      <p class="eyebrow">${escapeHtml(session.agent)} session</p>
      <h2>${escapeHtml(session.title)}</h2>
      <p class="muted">${escapeHtml(repo.branch)} · ${escapeHtml(repo.head || "no commits")}</p>
    </div>
    <div class="meta-pills">
      <span class="pill">${session.autopushEnabled ? "auto-push" : "manual push"}</span>
      <span class="pill">${escapeHtml(session.status)}</span>
    </div>
  `;
}

function renderRepoCard() {
  if (!state.currentSessionDetail) {
    dom.repoCard.innerHTML = `<p class="muted">Нужна активная сессия.</p>`;
    return;
  }

  const { session, repo, uploads, qmdState } = state.currentSessionDetail;
  const statusLines = repo.statusLines?.length
    ? repo.statusLines.map((line) => `<li><code>${escapeHtml(line)}</code></li>`).join("")
    : `<li><span class="muted">Рабочее дерево чистое.</span></li>`;

  const uploadLines = uploads.length
    ? uploads
        .slice(0, 5)
        .map((item) => `<li><code>${escapeHtml(item.repoPath)}</code></li>`)
        .join("")
    : `<li><span class="muted">Загрузок нет.</span></li>`;

  const qmdLabel = qmdState?.running
    ? `indexing ${qmdState.lastReason || ""}`.trim()
    : qmdState?.scheduledReason
      ? `queued ${qmdState.scheduledReason}`
      : qmdState?.lastError
        ? `qmd error`
        : `qmd ready`;

  dom.repoCard.innerHTML = `
    <div class="stack compact">
      <div class="repo-actions">
        <button id="push-button" class="button primary" type="button">Push branch</button>
        <button id="promote-button" class="button ghost" type="button">Promote to dev</button>
        <button id="delete-session-button" class="button ghost" type="button">Close session</button>
      </div>
      <label class="field checkbox">
        <input id="autopush-toggle" type="checkbox" ${session.autopushEnabled ? "checked" : ""} />
        <span>Auto-push after commits in this session</span>
      </label>
      <div class="repo-grid">
        <div><span class="muted">Branch</span><strong>${escapeHtml(repo.branch)}</strong></div>
        <div><span class="muted">Head</span><strong>${escapeHtml(repo.lastCommit || repo.head || "-")}</strong></div>
        <div><span class="muted">Ahead</span><strong>${repo.ahead?.ahead ?? 0}</strong></div>
        <div><span class="muted">Behind</span><strong>${repo.ahead?.behind ?? 0}</strong></div>
      </div>
      <div>
        <p class="section-label">Worktree status</p>
        <ul class="plain-list">${statusLines}</ul>
      </div>
      <div>
        <p class="section-label">Recent uploads</p>
        <ul class="plain-list">${uploadLines}</ul>
      </div>
      <div>
        <p class="section-label">QMD</p>
        <p class="muted">${escapeHtml(qmdLabel)}</p>
        ${qmdState?.lastError ? `<pre>${escapeHtml(qmdState.lastError)}</pre>` : ""}
      </div>
    </div>
  `;

  document.getElementById("push-button")?.addEventListener("click", async () => {
    try {
      await api(`/api/sessions/${session.id}/push`, { method: "POST" });
      await selectSession(session.id);
    } catch (error) {
      alert(error.message);
    }
  });

  document.getElementById("promote-button")?.addEventListener("click", async () => {
    try {
      await api(`/api/sessions/${session.id}/promote`, { method: "POST" });
      await selectSession(session.id);
      alert("Promoted to dev.");
    } catch (error) {
      alert(error.message);
    }
  });

  document.getElementById("delete-session-button")?.addEventListener("click", async () => {
    if (!confirm(`Close session "${session.title}"? Local branch/worktree will be removed.`)) {
      return;
    }

    try {
      await api(`/api/sessions/${session.id}`, {
        method: "DELETE",
      });

      state.currentSession = null;
      state.currentSessionDetail = null;
      state.currentDirectory = "";
      await refreshSessions();
      if (state.sessions.length) {
        await selectSession(state.sessions[0].id);
      } else {
        renderSessionMeta();
        renderRepoCard();
        renderFileResult(null);
      }
    } catch (error) {
      alert(error.message);
    }
  });

  document.getElementById("autopush-toggle")?.addEventListener("change", async (event) => {
    const enabled = event.currentTarget.checked;
    try {
      await api(`/api/sessions/${session.id}/autopush`, {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      await refreshSessions();
      await selectSession(session.id);
    } catch (error) {
      alert(error.message);
    }
  });
}

function renderFileResult(result) {
  if (!result) {
    dom.fileList.innerHTML = `<p class="muted">Открой путь.</p>`;
    return;
  }

  if (result.kind === "directory") {
    dom.fileEditor.value = "";
    state.currentFileRecord = null;
    dom.fileEditor.disabled = false;
    dom.fileSaveButton.disabled = false;
    const items = result.items
      .map((item) => {
        const label = item.isDirectory ? `${item.name}/` : item.name;
        return `
          <button class="file-item" type="button" data-path="${escapeHtml(item.path)}" data-dir="${item.isDirectory ? "1" : "0"}">
            <span>${escapeHtml(label)}</span>
            <small>${escapeHtml(item.modifiedAt)}</small>
          </button>
        `;
      })
      .join("");

    dom.fileList.innerHTML = `
      <div class="directory-header">
        <strong>${escapeHtml(result.path || "/")}</strong>
      </div>
      ${items || `<p class="muted">Папка пуста.</p>`}
    `;

    dom.fileList.querySelectorAll(".file-item").forEach((button) => {
      button.addEventListener("click", () => {
        const path = button.dataset.path || "";
        void openPath(path);
      });
    });
    return;
  }

  state.currentFileRecord = result;
  dom.fileEditor.value = result.content || "";
  dom.fileEditor.disabled = !result.isText;
  dom.fileSaveButton.disabled = !result.isText;
  dom.fileList.innerHTML = `
    <div class="directory-header">
      <strong>${escapeHtml(result.path)}</strong>
      ${result.isText ? "" : `<a class="button ghost" href="/api/files?sessionId=${encodeURIComponent(state.currentSession.id)}&path=${encodeURIComponent(result.path)}&download=1">Download</a>`}
    </div>
    ${result.isText ? "" : `<p class="muted">Бинарные файлы доступны только для скачивания.</p>`}
  `;
}

async function openPath(path = "") {
  if (!state.currentSession) {
    return;
  }

  const result = await api(`/api/files?sessionId=${encodeURIComponent(state.currentSession.id)}&path=${encodeURIComponent(path)}`);
  state.currentDirectory = result.kind === "directory" ? result.path : path.includes("/") ? path.split("/").slice(0, -1).join("/") : "";
  state.currentFilePath = path;
  dom.filePath.value = path;
  renderFileResult(result);
}

async function refreshSessions() {
  const payload = await api("/api/sessions");
  state.sessions = payload.sessions;
  renderSessionList();
}

async function selectSession(id) {
  const payload = await api(`/api/sessions/${id}`);
  state.currentSessionDetail = payload;
  state.currentSession = payload.session;
  renderSessionList();
  renderSessionMeta();
  renderMessages();
  renderRepoCard();
  try {
    await openPath(state.currentDirectory || "");
  } catch {
    state.currentDirectory = "";
    await openPath("");
  }
  setStreaming(state.streaming);
}

async function boot() {
  const me = await api("/api/me");
  state.user = me.user;
  state.settings = me.settings;
  dom.defaultAgent.value = me.settings.defaultAgent;
  dom.defaultAutopush.checked = me.settings.defaultAutopush;
  dom.sessionAgent.value = me.settings.defaultAgent;
  await refreshSessions();

  if (state.sessions.length) {
    await selectSession(state.sessions[0].id);
  } else {
    renderSessionMeta();
    renderRepoCard();
    renderFileResult(null);
  }

  bindEvents();
}

function bindEvents() {
  dom.logoutButton.addEventListener("click", async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "same-origin" });
    window.location.reload();
  });

  dom.sessionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const payload = await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify({
          title: dom.sessionTitle.value,
          agent: dom.sessionAgent.value,
        }),
      });
      dom.sessionTitle.value = "";
      await refreshSessions();
      await selectSession(payload.session.id);
    } catch (error) {
      alert(error.message);
    }
  });

  dom.settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      state.settings = await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          defaultAgent: dom.defaultAgent.value,
          defaultAutopush: dom.defaultAutopush.checked,
        }),
      });
      dom.sessionAgent.value = state.settings.defaultAgent;
    } catch (error) {
      alert(error.message);
    }
  });

  dom.chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.currentSession || state.streaming) {
      return;
    }

    const message = dom.chatInput.value.trim();
    if (!message) {
      return;
    }

    state.currentSessionDetail.messages.push({
      id: `local-user-${Date.now()}`,
      role: "user",
      content: message,
      createdAt: new Date().toISOString(),
    });

    const draft = {
      id: `local-assistant-${Date.now()}`,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    };
    state.currentSessionDetail.messages.push(draft);
    renderMessages();
    dom.chatInput.value = "";
    setStreaming(true);

    try {
      const response = await fetch(`/api/sessions/${state.currentSession.id}/messages/stream`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      await readEventStream(response, async (eventName, data) => {
        if (eventName === "text") {
          draft.content += data.chunk;
          renderMessages();
        } else if (eventName === "stderr") {
          draft.content += `\n[stderr] ${data.line}`;
          renderMessages();
        } else if (eventName === "error") {
          draft.content += `\n[error] ${data.message}`;
          renderMessages();
        } else if (eventName === "done") {
          if (data.assistantText) {
            draft.content = data.assistantText;
            renderMessages();
          }
          if (data.autopush && data.autopush.ok === false) {
            alert(`Auto-push failed: ${data.autopush.error}`);
          }
          await refreshSessions();
          await selectSession(state.currentSession.id);
        }
      });
    } catch (error) {
      alert(error.message);
    } finally {
      setStreaming(false);
    }
  });

  dom.openPathButton.addEventListener("click", () => {
    void openPath(dom.filePath.value.trim());
  });

  dom.fileSaveButton.addEventListener("click", async () => {
    if (!state.currentSession || !dom.filePath.value.trim()) {
      return;
    }

    if (state.currentFileRecord && state.currentFileRecord.kind === "file" && state.currentFileRecord.isText === false) {
      alert("Binary files cannot be edited in the text editor.");
      return;
    }

    try {
      const payload = await api("/api/files", {
        method: "PUT",
        body: JSON.stringify({
          sessionId: state.currentSession.id,
          path: dom.filePath.value.trim(),
          content: dom.fileEditor.value,
          message: dom.fileSaveMessage.value.trim(),
        }),
      });
      if (payload.autopush && payload.autopush.ok === false) {
        alert(`Auto-push failed: ${payload.autopush.error}`);
      }
      dom.fileSaveMessage.value = "";
      await refreshSessions();
      await selectSession(state.currentSession.id);
      await openPath(dom.filePath.value.trim());
    } catch (error) {
      alert(error.message);
    }
  });

  dom.uploadInput.addEventListener("change", async () => {
    if (!state.currentSession || !dom.uploadInput.files?.[0]) {
      return;
    }

    const form = new FormData();
    form.append("sessionId", state.currentSession.id);
    form.append("file", dom.uploadInput.files[0]);

    try {
      const response = await fetch("/api/uploads", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const payload = await response.json();
      if (payload.autopush && payload.autopush.ok === false) {
        alert(`Auto-push failed: ${payload.autopush.error}`);
      }

      await refreshSessions();
      await selectSession(state.currentSession.id);
      await openPath("work/inbox");
      dom.uploadInput.value = "";
    } catch (error) {
      alert(error.message);
    }
  });

  dom.qmdForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const mode = dom.qmdMode.value;
      let path = "/api/qmd/status";
      if (mode === "search") {
        path = `/api/qmd/search?q=${encodeURIComponent(dom.qmdInput.value)}`;
      } else if (mode === "query") {
        path = `/api/qmd/query?q=${encodeURIComponent(dom.qmdInput.value)}`;
      } else if (mode === "get") {
        path = `/api/qmd/get?path=${encodeURIComponent(dom.qmdInput.value)}`;
      } else if (mode === "doctor") {
        path = "/api/qmd/status?doctor=1";
      }

      const payload = await api(path);
      dom.qmdOutput.textContent = [payload.stdout, payload.stderr].filter(Boolean).join("\n");
    } catch (error) {
      dom.qmdOutput.textContent = error.message;
    }
  });

  dom.tabs.addEventListener("click", (event) => {
    const button = event.target.closest(".tab");
    if (!button) {
      return;
    }

    const tabName = button.dataset.tab;
    document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab === button));
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
  });
}

void boot();
