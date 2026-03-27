# Agent Instructions

This repository is a Markdown-based operating system for the user's businesses and life management. It is not a deployable application.

## Start Here

- Trust the real filesystem tree over older architectural notes.
- Use this file as the default startup context for Codex.
- Treat this file as the single canonical guide for repo-level agent behavior.
- Read only the narrowest relevant sources for the task instead of loading large parts of the repo.

## Canonical Context Map

- `README.md` -> owner-facing overview of the repository.
- `businesses/README.md` -> portfolio map and the rule that business context lives under `businesses/`.
- `businesses/rents/README.md` -> map of income-producing real-estate / rent context.
- `businesses/rents/tatyana-makarova-commerce/README.md` -> canonical operating context for the commercial property at Татьяны Макаровой 3.
- `personal/README.md` -> life-management structure and placement rules for personal information.
- `MEMORY.md` -> durable user operating preferences.
- `memory/YYYY-MM-DD.md` -> dated timeline of new durable facts learned in conversation.
- `businesses/AGENTS.md` -> scoped rules for everything under `businesses/`.
- `personal/AGENTS.md` -> scoped rules for everything under `personal/`.
- `memory/AGENTS.md` -> scoped rules for everything under `memory/`.

## Repository Shape

- Top-level sections:
  - `businesses/` for company, product, team, economics, architecture, and business risks.
  - `personal/` for the user's life system, projects, routines, budgets, contacts, and planning.
  - `memory/` for durable dated facts captured from conversations.
  - `work/` for scratch work.
- `businesses/` currently contains compact Markdown business profiles, not software services.
- `personal/` is organized by `areas/`, `projects/`, `tasks/`, `routines/`, `assets/`, and `education/`.
- There is no app runtime, no deployment target, and no internal database for this repo.

## Working Rules

- Keep one source of truth per topic. Update the canonical file instead of scattering the same fact across multiple places.
- When the user adds durable source files such as `.xlsx`, `.pdf`, or document dumps, normalize the important facts into canonical Markdown files so they remain visible to AI and retrievable through `qmd`.
- If the user shares a new durable fact, write it down in `memory/<today>.md`.
- If the fact changes how the user likes to operate, also update `MEMORY.md`.
- When you update a canonical planning or reference file, keep the related memory entry aligned with the new state.
- Preserve the repo split:
  - `businesses/` stores company, product, team, architecture, metrics, economics, and business risks.
  - `personal/` stores the user's life system, personal projects, routines, budgets, contacts, and planning.
- Prefer Russian when editing Russian-language files. Match the surrounding language and tone.
- Do not create parallel agent-doc systems. Repo-level guidance lives here in `AGENTS.md`.

## File Placement

- New business or product context -> relevant file under `businesses/`.
- New life area or personal responsibility -> `personal/areas/`.
- New active personal effort with an outcome or deadline -> `personal/projects/`.
- New next action -> `personal/tasks/by-area.md`.
- New recurring action -> `personal/routines/`.
- New reference registry or standing budget sheet -> `personal/assets/`.
- New durable preference about how the user operates -> `MEMORY.md`.
- New durable factual update from conversation -> `memory/YYYY-MM-DD.md`.

## Repo Operations

- `qmd` is installed as a repo-local dependency and should be used via `./bin/qmd` or `npm run qmd:*`.
- Initialize or refresh repo search with `npm run qmd:init`; this reindexes existing collections and refreshes contexts.
- Build the full retrieval stack with `npm run qmd:bootstrap`; this runs init plus embeddings, and it skips re-embedding when the index is already ready.
- Check search health with `npm run qmd:doctor`.
- `bin/qmd` serializes access with a lock file, so concurrent calls wait instead of corrupting or racing on SQLite.
- Prefer `./bin/qmd search`, `./bin/qmd query`, and `./bin/qmd get` over manual grepping when retrieving known repo context.
- For doc-only changes, verification is mainly file placement, internal consistency, and targeted `qmd` or `rg` checks.

## Important User Context

- The user prefers direct, low-noise output.
- Monthly income is at least `7M RUB`; budgeting should optimize for leverage, not austerity.
- `Chatus.org` is being handed over to the user's brother Nikita; the user stays as a technical/helper and occasional strategic contributor.
- `Robochat` is frozen and mainly acts as a payment storefront for Chatus.
- Income-producing real-estate context belongs under `businesses/rents/`; the current critical object is the commercial property in Moscow at `ул. Татьяны Макаровой, 3`.
