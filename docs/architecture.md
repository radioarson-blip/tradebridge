# TradeBridge Architecture

TradeBridge is designed around four engineering principles: **zero-tolerance exact optimization**, **upstream-bound state invalidation**, **offline-first persistence resilience**, and **human-in-the-loop local AI extraction**.

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Clients["Browser Workstations & Control Wall"]
    A["Role A · Commercial Lead (COM)"]
    B["Role B · Intermodal Planner (PLN)"]
    C["Role C · Document Compliance (DOC)"]
    D["Role D · Fulfillment Ops (OPS)"]
    W["Read-Only Live Control Wall (BOARD)"]
  end

  subgraph Runtime["Node.js Zero-DB Authoritative Server (dist/server.mjs)"]
    API["HTTP API + Optimistic Version Lock + Serial Write Queue"]
    FSM["Deterministic Workflow FSM (src/core/workflow.js)"]
    MILP["Exact 0/1 MILP Optimizer (src/core/optimizer.js)"]
    FIN["Duplicate-Charge & Payable Audit (src/core/finance.js)"]
    BC["Code 128 SVG + QR Encoder (src/core/code128.js)"]
    FS["3-Tier Atomic JSON Persistence (.runtime/state.json)"]
  end

  subgraph AI["Private Local AI (Optional)"]
    OLLAMA["Local Ollama (127.0.0.1:11434) · JSON Schema Constrained"]
    RULES["Deterministic Source-Voucher Rule Engine (Auto Fallback)"]
  end

  A & B & C & D & W <--> API
  API --> FSM
  FSM --> MILP
  FSM --> FIN
  API --> BC
  API --> FS
  API -- "12s Timeout / Schema Guard" --> OLLAMA
  OLLAMA -. "Auto-Fallback on Error/Offline" .-> RULES
```

## 2. Core Engine Modules (`src/core/`)

| Module | Responsibility |
| :--- | :--- |
| `values.js` | Integer-only accounting (`cents`, `grams`, `liters`) and canonical JSON fingerprinting to eliminate floating-point drift. |
| `validation.js` | Strict input & physical schema validation (container CSC tare/payload/max-gross checks, order time windows, pallet constraints). |
| `loading.js` | Pallet & grid layout verification (container internal dimensions, layer height, top-load support). |
| `optimizer.js` | Feasible subset enumeration with explicit exclusion reasons + exact 0/1 MILP (`javascript-lp-solver`, zero tolerance) + independent post-solve coverage & capacity verification + baseline local-replan comparison. |
| `workflow.js` | Deterministic multi-role state machine enforcing separation of duties (maker-checker & approval-vs-payment), automatic downstream invalidation on upstream revision changes, and full immutable audit trails. |
| `cooperation.js` | Multi-stage disruption recovery gates (proposal drafts, change-basis clause review, serial vs. parallel rehandling schedule assessment against port cutoff windows, commercial margin/authority redlines). |
| `documents.js` | Source-bound document expectation generator (89 fields across 13 groups) with mandatory per-field evidence attribution and version history. |
| `finance.js` | Same-code duplicate charge detection, initial invoice return workflow, corrected invoice reconciliation, management escalation when legitimate costs exceed authority, and zero-variance payment ledger verification. |
| `enhancements.js` | Structured source-voucher extraction helpers, Code 128 barcode verification distinguishing input-method errors / wrong-container intercepts / duplicate scans, and decision comparison metrics. |
| `code128.js` | Pure JavaScript ISO/IEC 15417 Code 128 SVG barcode generator (zero external runtime dependency). |

## 3. Dual Runtime Modes

1. **Multi-Host LAN Server Mode (`npm start` / `npm run start:lan`)**:
   - Single Node.js process serving both static assets and the stateful `/api/*` endpoints.
   - All mutations are serialized through an in-process promise queue with optimistic locking (`batchId` + monotonic `version`). Stale writes receive `HTTP 409` without overwriting newer state.
   - Persistence writes atomically via temp-file + rename with retry, automatically degrading to OS temp storage and finally in-memory operation if the primary disk path becomes unavailable.
   - Optional local Ollama integration runs outside the write lock with strict JSON Schema output enforcement, a 12-second timeout, and transparent fallback to the deterministic rule engine (unless `strict: true` is requested).

2. **Static Browser Demo Mode (`npm run build:pages`)**:
   - Bundles the entire core engine and Web Worker MILP solver into static HTML/CSS/JS under `pages/`.
   - Persists state in browser `localStorage` with cross-tab `navigator.locks` protection.
   - Exposes all four roles plus the Live Control Wall in a single browser tab for zero-install exploration (ideal for GitHub Pages).
