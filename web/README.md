# Web Layer

Минималистичный Bun/Hono слой для работы с этим же репозиторием через браузер.

## Что уже реализовано

- GitHub OAuth allowlist для single-user доступа.
- Dev login без OAuth для локальной отладки через `APP_AUTH_MODE=disabled`.
- Session model: одна чат-сессия = одна ветка + один git worktree.
- Headless CLI orchestration для `codex` и `claude`.
- Repo browser: просмотр каталогов, редактирование текстовых файлов, загрузка бинарников.
- Git actions: session push, promote branch -> `dev`, toggle auto-push.
- Session cleanup: close session removes its local worktree/branch and also prunes pushed remote `session/*` branches.
- `qmd` endpoints: `search`, `query`, `get`, `status`, `doctor`.
- Debounced `qmd:init` после коммитов в Markdown.
- Dirty changes after agent runs are auto-committed by the server so the session branch stays in git, even if the CLI exited without an explicit commit.

## Структура

- `server.ts` -> HTTP server и маршруты.
- `config.ts` -> runtime configuration.
- `db.ts` -> SQLite metadata storage outside git repo.
- `lib/git.ts` -> worktree, commit, push, file IO.
- `lib/auth.ts` -> GitHub OAuth + cookie sessions.
- `lib/qmd.ts` -> вызов repo-local `qmd`.
- `static/` -> мобильный UI.

## Переменные окружения

Смотри корневой `.env.example`. Ключевые:

- `APP_BASE_URL`
- `APP_AUTH_MODE`
- `APP_STATE_DIR`
- `REPO_ROOT`
- `REPO_REMOTE`
- `REPO_BASE_BRANCH`
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`
- `GITHUB_ALLOWED_USERS`
- `CODEX_BIN`
- `CLAUDE_BIN`
- `AGENT_PROXY_URL` / `AGENT_HTTP_PROXY` / `AGENT_HTTPS_PROXY` / `AGENT_ALL_PROXY`

`APP_STATE_DIR` должен быть вне репозитория. Там живут:

- `app.sqlite`
- `worktrees/`
- `logs/`

## VLESS / outbound network

Веб-слой сам не говорит на VLESS. Правильная схема такая:

1. На VPS поднимается твой VLESS-клиент (`xray`, `sing-box` или аналог).
2. Он открывает локальный proxy endpoint, обычно:
   - `socks5://127.0.0.1:1080`
   - или `http://127.0.0.1:8080`
3. В `EnvironmentFile` для web-сервиса задаются proxy env для agent subprocesses:

```bash
AGENT_PROXY_URL=socks5://127.0.0.1:1080
AGENT_NO_PROXY=127.0.0.1,localhost
```

Если нужен более явный контроль, можно вместо `AGENT_PROXY_URL` задать:

- `AGENT_HTTP_PROXY`
- `AGENT_HTTPS_PROXY`
- `AGENT_ALL_PROXY`
- `AGENT_NO_PROXY`

Эти значения будут прокинуты только в процессы `codex` и `claude`. Git, сам Bun-сервер и repo-local `qmd` по умолчанию остаются без proxy.

### Быстрый путь с `sing-box`

В репо есть helper scripts:

```bash
bun run web:vless:install
bun run web:vless:render -- \
  --uri 'vless://UUID@host:443?...' \
  --config-path ~/.config/projects-management-web/sing-box-vless.json \
  --env-path /apps/home/.env
```

Это делает две вещи:

- пишет `sing-box` config с локальными proxy listeners на `127.0.0.1:2080` (HTTP/mixed) и `127.0.0.1:2081` (SOCKS5)
- пишет `.env` для web-layer с:
  - `AGENT_HTTP_PROXY=http://127.0.0.1:2080`
  - `AGENT_HTTPS_PROXY=http://127.0.0.1:2080`
  - `AGENT_ALL_PROXY=socks5://127.0.0.1:2081`

Если эти порты заняты, helper поддерживает override:

```bash
bun run web:vless:render -- \
  --uri 'vless://UUID@host:443?...' \
  --config-path ~/.config/projects-management-web/sing-box-vless.json \
  --env-path /apps/home/.env \
  --http-port 2082 \
  --socks-port 2083
```

Дальше можно использовать user-level systemd service:

```bash
mkdir -p ~/.config/systemd/user
cp web/projects-management-vless.service.example ~/.config/systemd/user/projects-management-vless.service
systemctl --user daemon-reload
systemctl --user enable --now projects-management-vless.service
systemctl --user status projects-management-vless.service
```

## Локальный запуск

```bash
bun install --frozen-lockfile
bun run web:start
```

Для локальной отладки без OAuth:

```bash
APP_AUTH_MODE=disabled APP_ALLOW_DEV_LOGIN=true bun run web:start
```

## Deployment

Рекомендуемый v1-контур:

1. Linux VPS.
2. Git checkout репозитория в `/apps/home`.
3. Отдельный state dir, например `/var/lib/projects-management-web`.
4. `systemd` для Bun-процесса.
5. `Caddy` как HTTPS reverse proxy.

Примеры лежат рядом:

- `web/Caddyfile.example`
- `web/projects-management-web.service.example`

## Git Model

- Новая session создаёт ветку `session/<timestamp>-...` от `origin/dev`.
- Все edits/uploads/agent-runs работают внутри этого worktree.
- Push управляется сервером, не агентом.
- `Promote to dev` делает только fast-forward push из session branch в `dev`.
- `Close session` удаляет временный worktree и ветку `session/*`; если ветка уже была отправлена в `origin`, сервер удалит и remote branch.

## Ограничения текущей версии

- UI single-user и без granular permissions.
- Agent streaming зависит от headless output форматов `codex` и `claude`; для Codex final message дополнительно снимается через `--output-last-message`.
- `qmd:init` выполняется в фоне; состояние и последняя ошибка видны в UI, но это всё ещё один общий индексатор на весь repo, а не per-session очередь.
