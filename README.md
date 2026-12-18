<div align="center">

# TradeBridge (豫链山海)

**Offline-First Multi-Role Cross-Border Logistics & Container Consolidation Workbench**

*Exact 0/1 MILP Container Optimization · Audit-Gated 4-Role State Machine · Code 128 Barcode Verification · Local Ollama Structured Document Extraction*

**English** | [简体中文](./README.zh-CN.md)

[![CI](https://github.com/radioarson-blip/tradebridge/actions/workflows/ci.yml/badge.svg)](https://github.com/radioarson-blip/tradebridge/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0A84FF.svg)](https://radioarson-blip.github.io/tradebridge/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0A84FF.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-1%20(MILP)-64D2FF.svg)](#architecture)
[![Tests](https://img.shields.io/badge/Tests-203%20Unit%20%2B%2014%20API-0A84FF.svg)](#testing)

**[Try Live Interactive Demo](https://radioarson-blip.github.io/tradebridge/)** · **[Preview Completed Control Wall](https://radioarson-blip.github.io/tradebridge/?role=BOARD&demo=completed)**

![TradeBridge Portal Home](./docs/screenshots/portal-home.png)

</div>

---

## Why TradeBridge?

Cross-border intermodal shipping to inland dry ports (e.g., Qingdao → Djibouti → Modjo Dry Port) routinely fails at the handoffs between commercial budgeting, container consolidation, shipping documentation, warehouse dispatch, and freight settlement. When a carrier unexpectedly cancels slots before port cutoff, ad-hoc single-container rebooking breaks budgets, leaves dozens of document fields out of sync, causes misloaded containers on the dock, and lets duplicate agent surcharges slip into payables.

**TradeBridge** models the complete 9-stage fulfillment loop in a **zero-database, offline-first, single-binary Node.js + vanilla JS workbench** (plus a static browser demo build for GitHub Pages):

- **Exact 0/1 MILP Optimization (`src/core/optimizer.js`)**: Enumerates feasible order/container/service subsets with explicit exclusion reasons, solves zero-tolerance global consolidation via `javascript-lp-solver` inside a Web Worker (with server-side re-verification), and quantifies global re-consolidation savings against local single-container rebooking.
- **Hard-Gated 4-Role Separation of Duties (`src/core/workflow.js`)**: Enforces maker-checker and approval-vs-payment boundaries across **Commercial Lead (A)**, **Intermodal Planner (B)**, **Document Compliance (C)**, and **Fulfillment Ops (D)**, plus a read-only **Live Control Wall (BOARD)**. Any upstream change automatically invalidates downstream approvals, document reviews, and invoices via canonical fingerprints.
- **Private Local AI with Deterministic Fallback (`scripts/four-host-server.mjs`)**: Integrates with local **Ollama** (`127.0.0.1:11434`) using strict JSON Schema output constraints to extract source-voucher fields without commercial documents ever leaving the LAN—automatically falling back to a deterministic rule engine after 12 seconds if Ollama is offline or slow.
- **7S Dock Barcode Verification (`src/core/code128.js`, `src/core/enhancements.js`)**: Pure-JavaScript ISO/IEC 15417 Code 128 SVG generator and verification gate distinguishing wrong-container old labels, duplicate scans, format errors, and IME full-width typos.
- **Same-Code Duplicate Charge Detection & Payable Audit (`src/core/finance.js`)**: Integer-only accounting (`cents`, `grams`, `liters`) with zero floating-point drift, duplicate charge dispute tracking, authority-escalation gates, and zero-variance payment reconciliation.
- **3-Tier Atomic Persistence & Optimistic Locking**: Atomic write-rename snapshots (`dist/.runtime/state.json`), automatic fallback to OS temp directory or memory-only mode on disk failures, and monotonic version locks (`HTTP 409`) against concurrent overwrites.

---

## Screenshots

### Multi-Role Workbench & Container Consolidation (Role B · Intermodal Planner)
![TradeBridge Planner Workbench](./docs/screenshots/workbench-planner.png)

### Live Control Wall (Read-Only Executive Dashboard)
![TradeBridge Live Control Wall](./docs/screenshots/control-wall.png)

---

## Quick Start

### Prerequisites
- **Node.js >= 20**
- Optional: **Python 3** (only if generating QR SVGs via `scripts/qr.py`; Code 128 runs in pure JS)
- Optional: **Ollama** (`ollama pull qwen2.5:3b`) for local LLM document field extraction (if absent, the built-in deterministic rule engine takes over seamlessly)

### 1. Run Locally (Single Machine or Multi-Role LAN Server)

```bash
git clone https://github.com/radioarson-blip/tradebridge.git
cd tradebridge
npm install
npm run build
npm start
```

Open **`http://127.0.0.1:4570/`** in your browser:
- Portal Home: `http://127.0.0.1:4570/`
- Direct Role Workstations: `/?role=A` (COM), `/?role=B` (PLN), `/?role=C` (DOC), `/?role=D` (OPS), `/?role=BOARD` (Live Wall)
- Solo exploration: click any role in the left sidebar to switch roles seamlessly.
- Multi-machine LAN collaboration (locked seats): start with `npm run start:lan` and append `&lock=1` (e.g., `http://<LAN-IP>:4570/?role=A&lock=1`).

### 2. Build Static Interactive Demo (GitHub Pages Ready)

```bash
npm run build:pages
```

This generates a zero-backend static bundle in `pages/` that runs entirely in the browser using `localStorage` and Web Workers:
- Open `pages/index.html` via any static file server (or deploy via the included `.github/workflows/pages.yml`).
- Append `?role=BOARD&demo=completed` to jump directly into the completed 9-stage Control Wall showcase.

---

## Architecture

```mermaid
flowchart LR
  A["Role A · Commercial (COM)"] & B["Role B · Planner (PLN)"] & C["Role C · Docs (DOC)"] & D["Role D · Ops (OPS)"] & W["Live Wall (BOARD)"] <--> API["Node HTTP API + Serial Queue + Version Lock"]
  API --> FSM["Workflow FSM & Gate Engine"]
  FSM --> MILP["Exact 0/1 MILP Optimizer"]
  FSM --> FIN["Payable & Duplicate-Charge Audit"]
  API --> FS["3-Tier Atomic JSON Persistence"]
  API -. "Optional Local AI (12s Guard)" .-> OLLAMA["Local Ollama (JSON Schema)"]
  OLLAMA -. "Auto-Fallback" .-> RULES["Deterministic Rule Engine"]
```

Read the full technical deep dive in [`docs/architecture.md`](./docs/architecture.md) and the dark-glass UI design specification in [`docs/DESIGN.md`](./docs/DESIGN.md).

---

## Testing

TradeBridge ships with **203 unit tests** (zero external test framework—powered by Node's built-in `node:test`) and **14 end-to-end server API checks** (covering RBAC enforcement, optimistic locking `409`, Ollama fallback & strict mode, Code 128/QR generation, atomic persistence, and read-only board enforcement):

```bash
npm run build
npm test
npm run test:api
```

---

## Project Structure

```text
tradebridge/
├── .github/workflows/       # GitHub Actions CI & GitHub Pages deployment
├── assets/                  # Corridor maps, Lucide icons, Natural Earth geometry
├── data/                    # Sanitized demonstration scenarios (8-order & 3-order)
├── docs/                    # Architecture guide, visual design system, screenshots
├── scripts/                 # esbuild bundler, LAN authoritative server, QR utility
├── src/
│   ├── core/                # Pure domain engines (MILP, loading, FSM, docs, finance, Code 128)
│   └── ui/                  # Dark-glass portal, 4-role workbench, live control wall, exports
└── tests/                   # 21 unit test suites + server API integration suite
```

---

## Disclaimer

All organizations, counterparties, container numbers, cargo orders, carrier tariffs, schedules, and financial vouchers bundled in `data/` are **fictional, sanitized demonstration fixtures** created for software demonstration, algorithm validation, and supply-chain education. They do not represent real commercial contracts, settled invoices, or actual corporate financial performance.

---

## License

Released under the [MIT License](./LICENSE). See [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md) for bundled third-party notices.
