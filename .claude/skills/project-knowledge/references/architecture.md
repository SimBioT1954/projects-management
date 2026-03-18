# Architecture

## Purpose
Technical architecture overview for AI agents. Helps agents understand HOW the system is built.

---

## Tech Stack

**Data Format:** Markdown
- **Why:** Human-readable, AI-readable, version-controlled, easy to edit and review in PRs

**Analytics Scripts:** Python 3
- **Why:** Rich ecosystem for data analysis, database connectors, and report generation

**Databases (read-only connections):**
- PostgreSQL — primary database for all businesses
- ClickHouse — analytics database for Chatus

- **Why:** All businesses use PostgreSQL. Chatus additionally uses ClickHouse for analytical queries.

---

## Project Structure

**`businesses/`** — One subdirectory per business (chatus, cloudhit, robochat, citadello). Each contains a consistent set of files: `overview.md` (description, JTBD, team), `architecture.md` (servers, tech stack), `economics.md` (unit economics, revenue, costs), `metrics/` (SQL queries and Python scripts), `risks.md`, `credentials.md` (DB credentials, API keys, server access), and `status.md` (current tasks and priorities). Each subdirectory is self-contained, enabling future extraction into separate repositories via `git subtree split`.

**`personal/`** — Personal development tracking. Contains `education/` (course materials, notes), `proryv/` (business club "Прорыв" — declaration and progress tracking), and `goals.md` for personal development goals.

**`knowledge-base/`** — Shared knowledge applicable across all projects.

**`scripts/`** — Python scripts for analytics. `analytics/` contains scripts that pull metrics from databases. `config/` stores database connection configurations.

**`work/`** — Working directory for feature development, with `completed/` for finished work.

**Root files:** `CLAUDE.md` (AI agent instructions), `README.md` (project overview for humans), `.env.example` (environment variable template), `.gitignore`.

---

## Key Dependencies

**Critical packages (Python):**
- `psycopg2` — PostgreSQL database connector for analytics scripts
- `clickhouse-driver` — ClickHouse connector for Chatus analytics
- `pandas` — Data processing and report generation

---

## External Integrations

**PostgreSQL databases (per business)**
- **Purpose:** Source of truth for business metrics, pulled by analytics scripts
- **Auth method:** Connection strings stored in `businesses/<name>/credentials.md` and `scripts/config/`

**ClickHouse (Chatus)**
- **Purpose:** Analytical queries for Chatus traffic and conversion data
- **Auth method:** Connection string in `businesses/chatus/credentials.md`

**Yandex Cloud S3**
- **Purpose:** Object storage used by all businesses
- **Auth method:** Access keys in respective `credentials.md` files

---

## Data Flow

Analytics scripts in `scripts/analytics/` connect to business databases (PostgreSQL, ClickHouse) using credentials from `scripts/config/`, execute SQL queries defined in `businesses/<name>/metrics/`, and output results as Markdown tables or CSV files. These results are committed to the repository, making them available for AI analysis and historical tracking.

---

## Data Model

**Database:** This repository does not have its own database. It connects to existing databases of each business project in read-only mode for analytics purposes.

### Business Database Access

Each business has its own PostgreSQL instance. Connection details and schema documentation are stored in `businesses/<name>/credentials.md` and `businesses/<name>/architecture.md` respectively.

- **Chatus** — PostgreSQL (transactional) + ClickHouse (analytics)
- **CloudHit** — PostgreSQL
- **Robochat** — PostgreSQL
- **Citadello** — PostgreSQL

### Infrastructure

- **Citadello** — Kubernetes cluster in Yandex Cloud
- **Chatus, CloudHit, Robochat** — Dedicated servers in Selectel
- **All projects** — S3 storage in Yandex Cloud
