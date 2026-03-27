# Agent Context

Canonical agent instructions live in `AGENTS.md`. Do not create a parallel instruction system here.

## Startup Order

Read these first:

1. `AGENTS.md`
2. Relevant scoped rules:
   - `businesses/AGENTS.md`
   - `personal/AGENTS.md`
   - `memory/AGENTS.md`
3. Canonical context files relevant to the task from the map in `AGENTS.md`

## Repo Reality

- This repository is a Markdown-based operating system for businesses, personal management, and durable memory.
- It is not a deployable application.
- Trust the real filesystem tree over older notes.
- Keep one source of truth per topic.

## Retrieval

- Use `qmd` as the default retrieval layer for repo context: `./bin/qmd search`, `./bin/qmd query`, `./bin/qmd get`.
- If the user adds important `.xlsx`, `.pdf`, or document sources, extract the durable facts into canonical Markdown files and reindex with `npm run qmd:init`.

## Critical Current Context

- Income-producing real-estate context lives under `businesses/rents/`.
- The current critical property is `businesses/rents/tatyana-makarova-commerce/README.md` for the commercial premises at `ул. Татьяны Макаровой, 3`.
