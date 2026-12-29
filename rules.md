# Axiom AI — Engineering Rules & Non-Negotiables

These rules apply to **every human contributor and AI agent** working on Axiom AI. No slice, PR, or commit may violate these invariants.

---

## 1. Git & GitHub Workflow (Commit Every Step)

1. **Commit & Push Every Completed Step:**
   - Every completed step within a slice — and every finished roadmap slice — **MUST** be committed and pushed to GitHub immediately after its checks pass. Never accumulate multiple unrelated steps in an uncommitted working tree.
2. **Conventional Commits Scoped to Roadmap Slices:**
   - Format: `<type>(slice-XX): <concise imperative summary>` (or `docs:`, `chore:` for repo-wide setup).
   - Examples:
     - `feat(slice-01): scaffold electron shell with material 3 theme tokens`
     - `feat(slice-03): implement immutable double-entry ledger engine`
     - `test(slice-04): add intrastate and interstate gst rounding tests`
3. **Green Gate Before Every Commit:**
   - Run `npm run typecheck` and relevant `npm test` suites before committing. Never commit broken builds or failing tests to `main`.
4. **Zero Secrets or Local Data in Git:**
   - Never commit `.env*`, `secrets/`, `*oauth*.json`, API keys, Colab tokens, Google OAuth client secrets, local `.sqlite` / `.sqlite-wal` / `.sqlite-shm` databases, `local-blobs/`, generated test PDFs, or `safeStorage` files. Maintain a strict root `.gitignore` from the very first commit.
   - **On-Demand Credential Check:** Google OAuth credentials will be placed locally by the user in a gitignored location (e.g., `secrets/` or `.env.local`) prior to Slice 5; if not present when cloud authentication is implemented (Slice 9), pause and ask the user on the spot rather than mocking or hardcoding credentials.

---

## 2. Financial & Indian GST Integrity (Zero-Drift Accounting)

1. **Integer Paise & Milli-Units Only:**
   - Store and calculate **all** money in integer **paise** (`1 ₹ = 100 paise`), tax rates in **basis points** (`18% = 1800`), and quantities in **milli-units** (`1.5 kg = 1500`).
   - IEEE-754 floating-point arithmetic (`number` rupees) is strictly forbidden in billing, GST, ledger, stock, and report calculations.
2. **Immutable Double-Entry Invariant:**
   - Every financial event (invoice, purchase bill, payment, credit/debit note, expense, adjustment) must post balanced `journal_entries` + `journal_lines` inside a single atomic SQLite transaction asserting `SUM(debit_paise) === SUM(credit_paise)` and non-negative line amounts.
   - **Never mutate or hard-delete posted financial records.** Edits or voids must append compensating reversal entries and mark `status = VOIDED`.
3. **Indian GST & FY Rules:**
   - All billing/reporting paths must honor the active taxpayer regime (`REGULAR_GST`, `COMPOSITION`, `UNREGISTERED`).
   - Intrastate (`Business State == Place of Supply`) splits GST equally into `CGST + SGST`; interstate (`Business State != Place of Supply`) applies `IGST`.
   - Use Indian Financial Year (`April 1 – March 31`), `en-IN` currency grouping (`₹1,23,456.00`), and `DD/MM/YYYY` display dates everywhere.
   - v1.0 GST compliance is **export-only** (GSTR-1, GSTR-3B, NIC e-Invoice JSON v1.1); never block offline billing on external GST/GSP APIs.

---

## 3. Offline-First & Cloudflare Architecture

1. **Local SQLite Is Always Primary:**
   - Every core desktop workflow (billing, Khata, stock, purchases, expenses, A4/A5 PDF + UPI QR, local OCR staging) must succeed with **zero internet connection**.
2. **Crash-Safe Local Persistence:**
   - Local SQLite must run with `journal_mode = WAL`, `synchronous = FULL`, and `foreign_keys = ON`.
   - All synced tables must use **UUIDv7** primary keys, Hybrid Logical Clock (`hlc_ts`) ordering, and soft deletes (`deleted_at`).
3. **Conflict-Free Sync Classes:**
   - Financial events (`journal_entries`, `journal_lines`, `stock_movements`, `payments`) sync strictly as **append-only set unions** — never overwrite balances with naive LWW.
4. **Cloudflare Workers Standards & Blob Fallback:**
   - Configure Workers via `wrangler.jsonc` with a current `compatibility_date`, `observability.enabled: true`, and `observability.traces.enabled: true` with structured JSON logs.
   - Run `wrangler types` after every binding change (`DB` for D1, `SESSIONS` for KV) to keep `Env` types in sync.
   - **Cloudflare R2 Is On Hold:** Use a pluggable `BlobStorageAdapter` defaulting to `LocalBlobStore` (Electron AppData) for PDFs and bill scans until the user activates R2. Never introduce hard runtime dependencies on R2 in v1.0.

---

## 4. Electron Security & Local Role-PIN Enforcement

1. **Strict Process Isolation:**
   - Every `BrowserWindow` must enforce `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
   - Renderer interacts with Main exclusively via a Zod-validated `contextBridge` API (`window.axiom.*`). Zero raw SQL, zero direct filesystem access, and zero Node APIs in Renderer.
2. **Secret Storage (`safeStorage`):**
   - All BYOK AI keys, Colab tunnel tokens, and Cloudflare OAuth/refresh tokens must be encrypted at rest via Electron `safeStorage` in Main and **never** returned in plaintext to Renderer (only masked previews).
3. **Server-Side (Main-Process) Role Enforcement:**
   - Owner vs. Staff PIN restrictions must be enforced inside **Electron Main IPC handlers** (`requireOwnerRole()`), never merely by hiding React buttons or routes.

---

## 5. AI, Voice Assistant & OCR Safety Guardrails

1. **Zero Unconfirmed Financial Writes:**
   - Neither the Voice Assistant nor the OCR engine may ever write directly to `documents`, `payments`, `journal_entries`, or `stock_movements`.
   - **Voice writes** must produce a `ProposedAction` + one-time `confirmationToken` rendered as an M3 Confirmation Card (with party disambiguation) and commit only after explicit user confirmation.
   - **OCR extractions** must land in `ocr_jobs` (`NEEDS_REVIEW`) and commit only after explicit user **Approve & Save** in the Side-by-Side Workbench.
2. **Strict Tool Allowlist:**
   - AI models may only call predefined, Zod-validated parameterized domain tools — never arbitrary SQL or shell/file tools.
3. **Deterministic Math & GSTIN Gate:**
   - Every OCR extraction must pass deterministic integer-paise arithmetic verification and GSTIN checksum validation; unresolved arithmetic mismatches block save unless explicitly reconciled.
4. **Provider-Agnostic Gateway & Fallback:**
   - All AI calls route through `AIGateway` supporting all 3 BYOK providers (**Colab Gemma 4**, **Google AI Studio Free**, **Google AI Studio Paid**) with rate-limit tracking and ordered fallback.
   - All speech replies route through `TTSGateway` supporting **Web Speech**, **Google Cloud TTS**, and **Maya Research TTS (Colab)** with graceful fallback to text-only display.

---

## 6. Google Material 3 UI & Script Support

1. **Material 3 Fidelity:**
   - Implement Google Material 3 via Tailwind CSS + `@material/material-color-utilities` (seeded from Axiom Navy `#0A215C` and Accent Blue `#4F96F7` in `logos/axiom_favicon_navyblue.svg`) + Radix UI headless primitives.
   - Use M3 tonal surface hierarchy (`surfaceContainerLowest` -> `surfaceContainerHighest`), Navigation Rail, M3 FAB, Side Sheets, Light & Dark modes, and `font-variant-numeric: tabular-nums` on every financial/numeric column.
2. **English UI Chrome + Offline Indic Script Rendering:**
   - Keep UI chrome in English for v1.0, while bundling offline `Noto Sans`, `Noto Sans Devanagari`, and `Noto Sans Gujarati` fonts so user-entered data, Voice transcripts, OCR review, and offline PDFs render Hindi and Gujarati cleanly without internet.

---

## 7. Scope Discipline & Verification

1. **Respect Slice Boundaries:**
   - Follow [ROADMAP.md](./ROADMAP.md) one slice at a time. Do not implement v2 Parking Lot items (live GSP IRN API, thermal ESC/POS printing, WhatsApp bots, multi-business switching, full UI localization) unless explicitly approved.
2. **Verify Before Declaring Done:**
   - Never mark a step or slice complete without running typecheck, automated tests, and the slice's manual acceptance checks, then committing and pushing to GitHub.
