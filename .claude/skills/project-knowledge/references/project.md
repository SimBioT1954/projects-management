# Project Context

## Purpose
This file provides high-level project overview for AI agents. Helps agents understand WHAT we're building and WHY.

---

## Project Overview

**Name:** Projects Management

**Description:** Unified repository-workspace ("second brain") for managing all businesses, education, and personal development — a single source of truth accessible for AI analysis.

This is a knowledge base and operational control center, not a software application. It stores structured information about multiple IT businesses, personal development goals, education progress, metrics, economics, infrastructure details, and team composition. AI agents can analyze, summarize, and provide insights across all projects.

---

## Target Audience

**Primary users:** Repository owner (entrepreneur/CEO) and business partners/co-founders with full access.

**Use case:** Centralized management of multiple IT businesses and personal growth initiatives. Need a single place to track everything — from server architecture to unit economics to personal goals — that AI can analyze and help make decisions.

---

## Core Problem

Managing multiple IT businesses simultaneously means critical information is scattered across heads, chats, spreadsheets, and various tools. There is no single source of truth that gives a complete picture of how each business operates, what the risks are, what the metrics show, and where attention is needed. This repository solves it by digitizing everything into a structured, AI-readable format that enables analysis, delegation, and conscious scaling.

---

## Key Features

- **Full Business Profiles** — Complete description of each business from A to Z: how it works, team, architecture, servers, risks, JTBD, credentials
- **Live Metrics & Analytics** — Python scripts connected to real PostgreSQL/ClickHouse databases, generating up-to-date reports and dashboards
- **Unit Economics & Financials** — Revenue, costs, unit economics per business, tracked and calculated from real data
- **Personal Development Tracking** — Goals, education progress (courses, business club "Прорыв"), declarations, knowledge base with notes and insights
- **Modular Architecture** — Each business is a self-contained directory, ready to be split into a separate repository and handed to a team

### MVP Scope

**High priority (fill first):**
- Chatus.org — full profile + analytics scripts (PostgreSQL + ClickHouse)
- CloudHit — full profile + MVP tracking

**Low priority (structure + basic info):**
- Robochat — structure created, filled gradually
- Citadello.io — structure created, filled gradually

---

## Out of Scope

- Automated Telegram chat parsing (future feature)
- Web UI or dashboard application — all interaction through files and AI agents
- Real-time monitoring or alerting systems
- Mobile access or apps
