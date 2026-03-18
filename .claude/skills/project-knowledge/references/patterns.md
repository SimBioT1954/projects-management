# Patterns & Conventions

Coding conventions, development workflow, and project-specific practices.

---

## Project-Specific Code Patterns

### Markdown Conventions

- All business documentation follows a consistent structure per `businesses/<name>/` directory
- Credentials files use a standardized format with connection strings, usernames, and access details
- Metrics SQL files include a header comment with description, target database, and expected output

### Python Scripts

- Analytics scripts live in `scripts/analytics/` and read config from `scripts/config/`
- Scripts output Markdown tables or CSV — no custom formats
- All DB connections are read-only

---

## Git Workflow

### Branch Structure

- **`main`** — Stable, reviewed content. Protected branch. Represents the current verified state of all documentation and scripts.
- **`dev`** — Active work branch. New content, updates, and script changes go here first.
- **`feature/XXX-name`** — For large additions (e.g., filling out an entire business profile, new analytics pipeline).

### Branch Decision Criteria

**Direct to `dev`:** Small updates to existing docs, fixing typos, updating metrics data, adding notes, minor script fixes.

**Feature branch:** Adding a new business profile from scratch, building a new analytics pipeline, restructuring directories, any change touching multiple businesses.

### Testing Requirements

- **On commit:** Python scripts must run without errors. SQL queries must be syntactically valid.
- **On merge to dev:** Scripts tested against dev/staging databases where available.
- **On merge to main:** All scripts verified, documentation reviewed for accuracy.

### Security & Quality Gates

- **Pre-commit:** Gitleaks scans for accidentally committed secrets outside of designated `credentials.md` files. Commit blocked if detected in wrong locations.
- **Credentials handling:** All sensitive data lives exclusively in `businesses/<name>/credentials.md` and `scripts/config/` files. These paths are tracked in git (private repo) but monitored by gitleaks patterns.

---

## Testing & Verification

### Test Infrastructure

Python scripts are tested by running them with `--dry-run` flag against real databases to verify connectivity and query validity without writing output.

### Agent Verification Methods

Agents verify documentation by cross-referencing `credentials.md` connection strings with actual database connectivity, and checking that SQL queries in `metrics/` execute successfully.

### User Verification Methods

Owner reviews business descriptions, economics, and risk assessments for accuracy — these contain subjective judgments that agents cannot verify.

---

## Business Rules

Business rules are specific to each project and documented in `businesses/<name>/overview.md` under the JTBD and business model sections.
