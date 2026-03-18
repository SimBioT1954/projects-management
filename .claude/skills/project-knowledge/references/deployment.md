# Deployment & Operations

## Purpose
Deployment process, infrastructure, and production operations for AI agents.

---

## Deployment Platform

**Platform:** GitHub (private repository) + local execution of analytics scripts

**Type:** Knowledge base repository — no traditional deployment. Scripts run locally or via GitHub Actions.

**Why this platform:** Git provides version control, collaboration via PRs, and history tracking. GitHub Actions can automate periodic analytics updates.

---

## Access Information

**Repository:** `github.com/SimBioT1954/projects-management` (private)

**Credentials location:** Stored directly in repository files (`businesses/<name>/credentials.md` and `scripts/config/`). Repository is private with access limited to owner and trusted partners.

---

## Environment Variables

**See:** [.env.example](../../.env.example) in project root

Required variables for analytics scripts:
- `CHATUS_PG_DSN` — PostgreSQL connection string for Chatus
- `CHATUS_CH_DSN` — ClickHouse connection string for Chatus analytics
- `CLOUDHIT_PG_DSN` — PostgreSQL connection string for CloudHit
- `ROBOCHAT_PG_DSN` — PostgreSQL connection string for Robochat
- `CITADELLO_PG_DSN` — PostgreSQL connection string for Citadello
- `S3_ACCESS_KEY` — Yandex Cloud S3 access key
- `S3_SECRET_KEY` — Yandex Cloud S3 secret key

---

## Deployment Triggers

**Production (main):** Manual merge from `dev` after review. No automated deployment — content becomes the "current truth."

**Analytics updates (hybrid):** Baseline metrics will be refreshed automatically via GitHub Actions on a cron schedule. For real-time data, scripts can be run manually on demand — they connect directly to databases and return fresh results without caching. GitHub Actions workflow is not yet implemented — will be set up when analytics scripts are ready.

---

## Pre-Deploy Checklist

- [ ] All credentials in `credentials.md` files are valid and connections tested
- [ ] Python scripts execute without errors (`--dry-run`)
- [ ] No secrets leaked outside designated credential files (gitleaks check)

---

## Rollback Procedure

**Platform rollback:** `git revert` or `git checkout <prev-commit>` — standard git operations.

**Approximate time:** Instant — this is a documentation repository.

---

## Environments

**Production:** `main` branch — verified, stable documentation and scripts

**Development:** `dev` branch — work in progress, draft content

---

## Monitoring & Observability

### Logging

**Where:** Script execution logs output to stdout. GitHub Actions logs available in Actions tab.
**Format:** Plain text with timestamps.

### Error Tracking

**Tool:** None — scripts are run manually or via CI. Errors are visible in console output or GitHub Actions logs.

### Health Checks

**Endpoint:** N/A — not a web service.
**Checks:** Analytics scripts include connection health checks to verify database accessibility.

### Metrics

**Analytics:** Business metrics are pulled from project databases and stored as Markdown/CSV in `businesses/<name>/metrics/`.
**Key metrics:** Revenue, costs, unit economics, user counts — specific to each business.

### Alerts

**Tool:** Not yet configured.
**Future:** GitHub Actions can notify on failed analytics runs via Telegram or email.
