# System Architecture Document: Axiom AI

**Version:** 1.0  
**Date:** December 29, 2026  
**Stack:** Electron + React + TypeScript + Tailwind CSS (Material 3) + SQLite + Local Blob Storage (Local) + Cloudflare Workers / D1 / KV (Cloud Sync; R2 On Hold) + Multi-Provider AI Gateway  

---

## 1. Architectural Principles

1. **Offline-First Local Authority:** The local SQLite database inside the Electron Main process is the immediate source of truth for all UI reads and writes. The app never blocks billing, Khata, stock updates, or PDF generation on network availability.
2. **Immutable Double-Entry Accounting Core:** Although the UI presents a simple MSME Khata & billing experience, every financial transaction writes balanced (`SUM(debit) == SUM(credit)`), append-only ledger entries in integer **paise**. This guarantees zero floating-point drift and eliminates destructive balance-overwrite conflicts during multi-device sync.
3. **Strict Electron Process Isolation:** The React renderer runs in a sandboxed context (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`). All SQLite access, OS keychain secrets (`safeStorage`), file I/O, PDF generation, Cloudflare sync, and AI provider HTTP calls happen exclusively in the Electron Main process behind typed IPC contracts.
4. **Provider-Agnostic AI & TTS Routing:** Voice and OCR features speak to an internal `AIGateway` and `TTSGateway` abstraction that seamlessly routes and falls back across **Colab Gemma 4**, **Google AI Studio Free**, **Google AI Studio Paid**, and **Maya Research TTS (Colab)** without coupling UI or domain logic to a single vendor SDK.
5. **Cloudflare-Native Edge Backend (R2 On Hold):** Cloudflare Workers (Hono + TypeScript), Cloudflare D1 (relational sync database), and Cloudflare KV (ephemeral QR mobile upload sessions & relay staging) power sync and remote mobile capture. Bill images and generated PDFs use a pluggable `BlobStorageAdapter` defaulting to **Local Filesystem Storage (`LocalBlobStore`)** for now, keeping **Cloudflare R2** on hold as a drop-in adapter for later activation.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Desktop["Electron Desktop App (Windows Primary / macOS / Linux)"]
        subgraph Renderer["Renderer Process (React 19 + TypeScript + Vite)"]
            UI["Material 3 UI (Tailwind + M3 Tokens + Radix UI)"]
            Store["Client State (TanStack Query + Zustand)"]
            AudioRec["Audio Recorder & Webcam Capture"]
            OCRUI["Side-by-Side OCR Workbench"]
            VoiceUI["Voice Side Sheet & Write Confirmation Card"]
        end

        Preload["ContextBridge Preload (Typed IPC API)"]

        subgraph Main["Electron Main Process (Node.js)"]
            IPCHandler["IPC Router & Role-PIN Guard"]
            Domain["Domain Services (Billing, GST, Khata, Stock, Reports)"]
            Ledger["Immutable Double-Entry Ledger Engine"]
            PDFGen["Offline PDF & Dynamic UPI QR Engine"]
            OCRQueue["Persistent Batch OCR Queue Worker"]
            SyncEngine["Background Delta Sync Engine (Outbox + HLC)"]
            LANServer["Local LAN Upload Server (Optional Wi-Fi Fast Path)"]
            AIGateway["AI Gateway (Fallback Chain + Rate-Limit Tracker)"]
            TTSGateway["Pluggable TTS Gateway"]
            Vault["OS Keychain (Electron safeStorage)"]
            LocalDB[("Local SQLite (WAL + Drizzle ORM)")]
            LocalFiles["LocalBlobStore (AppData Images / PDFs — R2 Adapter On Hold)"]
        end
    end

    subgraph Mobile["Shopkeeper Phone"]
        QRWeb["QR-Paired Mobile Web Uploader (PWA/HTML)"]
    end

    subgraph Cloudflare["Cloudflare Edge Platform"]
        Worker["Cloudflare Worker API (Hono + TypeScript)"]
        D1[("Cloudflare D1 (Sync Store)")]
        KV[("Cloudflare KV (QR Sessions & Ephemeral Relay)")]
        R2[("Cloudflare R2 (On Hold / Future Plug-in)")]
    end

    subgraph AIProviders["Configured BYOK AI & TTS Providers"]
        ColabGemma["1. Gemma 4 on Google Colab (Tunnel URL)"]
        StudioFree["2. Google AI Studio Free Tier"]
        StudioPaid["3. Google AI Studio Paid API"]
        MayaTTS["Maya Research TTS on Google Colab"]
        CloudTTS["Web Speech / Google Cloud TTS"]
    end

    UI <--> Preload
    Preload <--> IPCHandler
    IPCHandler --> Domain
    Domain --> Ledger
    Ledger --> LocalDB
    Domain --> PDFGen
    PDFGen --> LocalFiles
    IPCHandler --> OCRQueue
    OCRQueue --> LocalDB
    OCRQueue --> LocalFiles
    OCRQueue --> AIGateway
    IPCHandler --> AIGateway
    AIGateway --> Vault
    AIGateway --> ColabGemma
    AIGateway --> StudioFree
    AIGateway --> StudioPaid
    IPCHandler --> TTSGateway
    TTSGateway --> MayaTTS
    TTSGateway --> CloudTTS

    SyncEngine <--> LocalDB
    SyncEngine <--> LocalFiles
    SyncEngine <-->|HTTPS Delta Sync| Worker
    Worker <--> D1
    Worker <--> KV
    Worker -.->|Future R2 Adapter| R2

    QRWeb -->|Same Wi-Fi Fast Path| LANServer
    QRWeb -->|Remote / Cellular Path| Worker
    LANServer --> OCRQueue
```

---

## 3. Technology Stack Specification

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Desktop Shell** | Electron (latest LTS), `electron-builder` (NSIS for Windows, DMG/AppImage) | Mature Windows desktop integration, `safeStorage` OS vault, offline SQLite & print support. |
| **Frontend** | React 19, TypeScript 5, Vite, TanStack Router, TanStack Query, Zustand | Fast HMR, strict type safety, deterministic caching over IPC queries. |
| **UI / Design System** | Tailwind CSS v4 + `@material/material-color-utilities` + Radix UI primitives | Strict Material 3 tonal surface tokens seeded from Axiom Navy (`#0A215C`) & Accent Blue (`#4F96F7`), accessible keyboard-first dialogs/sheets/popovers, crisp dense tables. |
| **Local Database** | `better-sqlite3` (WAL mode) + Drizzle ORM | Synchronous sub-millisecond reads/writes inside Electron Main, crash-safe on retail power cuts, shared schema definitions with Cloudflare D1. |
| **PDF & QR Generation** | `@react-pdf/renderer` or `pdfmake` (offline bundled Noto Sans + Devanagari + Gujarati fonts) + `qrcode` | Guaranteed offline A4/A5 GST Tax Invoice rendering with native Hindi/Gujarati glyphs and dynamic `upi://pay` QR codes. |
| **GST Exports** | Custom Zod-validated JSON serializers + `exceljs` | Strict schema compliance for GSTR-1, GSTR-3B, and NIC e-Invoice v1.1 JSON + clean `.xlsx`/`.csv` workbooks. |
| **Cloud Backend** | Cloudflare Workers + Hono + TypeScript (`wrangler.jsonc`) | Low-latency edge API in Indian PoPs, zero server maintenance, native D1/R2/KV bindings. |
| **Cloud & Blob Storage** | Cloudflare D1 (SQLite-compatible relational DB) + Cloudflare KV + `LocalBlobStore` (Electron AppData) | Schema symmetry with local SQLite; `BlobStorageAdapter` stores PDFs & bill scans locally while Cloudflare R2 is on hold (drop-in upgrade later). |
| **Validation & IPC** | Zod + typed Electron IPC channel registry | End-to-end runtime validation between Renderer, Main, AI tool calls, and Cloudflare Worker payloads. |

---

## 4. Data Architecture & Schema Design

### 4.1 Local SQLite & Cloudflare D1 Parity
Because both local storage (**SQLite**) and cloud storage (**Cloudflare D1**) run SQLite dialects, Axiom AI maintains a **shared Drizzle schema** with a small set of local-only operational tables (e.g., `sync_outbox`, `local_settings`, `ocr_queue_jobs`).

Every synced entity uses:
- **`id`**: UUIDv7 (time-sortable, globally unique across offline devices — no auto-increment collisions).
- **`workspace_id`**: Single-business tenant identifier (enables clean D1 isolation and future multi-business expansion).
- **`hlc_ts`**: Hybrid Logical Clock string (`<wall_ms>:<counter>:<device_id>`) for deterministic conflict ordering.
- **`deleted_at`**: Soft-delete timestamp (never hard-delete synced business rows).

### 4.2 Core Domain Tables

#### A. Workspace, Auth & Local Security
- `workspaces`: `id`, `legal_name`, `trade_name`, `taxpayer_type` (`REGULAR_GST` | `COMPOSITION` | `UNREGISTERED`), `gstin`, `state_code`, `address_json`, `upi_vpa`, `invoice_prefix`, `fy_start_month` (`4`), `logo_r2_key`, `hlc_ts`.
- `local_pin_profiles` *(local + optional encrypted sync)*: `id`, `role` (`OWNER` | `STAFF`), `display_name`, `pin_hash` (Argon2id/scrypt), `permissions_json`.

#### B. Parties (Customer & Supplier Khata)
- `parties`: `id`, `workspace_id`, `name`, `party_type` (`CUSTOMER` | `SUPPLIER` | `BOTH`), `phone`, `gstin`, `state_code`, `billing_address`, `opening_balance_paise`, `credit_limit_paise`, `hlc_ts`, `deleted_at`.

#### C. Inventory & Stock
- `items`: `id`, `workspace_id`, `name`, `sku`, `hsn_sac`, `unit`, `sale_price_paise`, `purchase_price_paise`, `gst_rate_bps` (basis points, e.g., `1800` = 18.00%), `cess_rate_bps`, `tax_inclusive` (bool), `low_stock_threshold`, `hlc_ts`, `deleted_at`.
- `stock_movements` *(append-only)*: `id`, `workspace_id`, `item_id`, `source_type` (`SALE` | `PURCHASE` | `CREDIT_NOTE` | `DEBIT_NOTE` | `ADJUSTMENT`), `source_id`, `qty_delta_milli` (integer milli-units, e.g. `1500` = 1.5 kg), `unit_cost_paise`, `occurred_at`, `hlc_ts`.

#### D. Sales Invoices, Purchase Orders & Purchase Bills
- `documents`: `id`, `workspace_id`, `doc_type` (`TAX_INVOICE` | `BILL_OF_SUPPLY` | `ESTIMATE` | `CREDIT_NOTE` | `DEBIT_NOTE` | `PURCHASE_ORDER` | `PURCHASE_BILL`), `doc_number`, `fy_code` (`2026-27`), `doc_date`, `party_id`, `place_of_supply_state`, `is_interstate`, `is_rcm`, `status` (`DRAFT` | `POSTED` | `PARTIALLY_PAID` | `PAID` | `VOIDED` | `CONVERTED`), `source_po_id`, `source_ocr_job_id`, `subtotal_paise`, `discount_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `cess_paise`, `round_off_paise`, `grand_total_paise`, `amount_paid_paise`, `itc_eligibility` (`ELIGIBLE` | `INELIGIBLE` | `NA`), `irn`, `irn_ack_no`, `irn_ack_date`, `irn_qr_string`, `pdf_r2_key`, `notes`, `hlc_ts`.
- `document_lines`: `id`, `document_id`, `item_id`, `description`, `hsn_sac`, `qty_milli`, `unit`, `unit_price_paise`, `discount_paise`, `taxable_value_paise`, `gst_rate_bps`, `cgst_paise`, `sgst_paise`, `igst_paise`, `cess_paise`, `line_total_paise`.

#### E. Immutable Double-Entry Ledger Core (Hidden Behind Khata UX)
- `accounts`: System-seeded Chart of Accounts (`CASH`, `BANK_UPI`, `ACCOUNTS_RECEIVABLE`, `ACCOUNTS_PAYABLE`, `SALES_REVENUE`, `PURCHASE_COGS`, `OUTPUT_CGST`, `OUTPUT_SGST`, `OUTPUT_IGST`, `INPUT_CGST`, `INPUT_SGST`, `INPUT_IGST`, `EXPENSE_*`, `ROUND_OFF`, `OPENING_EQUITY`).
- `journal_entries` *(append-only)*: `id`, `workspace_id`, `entry_date`, `ref_type` (`INVOICE` | `PURCHASE_BILL` | `PAYMENT_IN` | `PAYMENT_OUT` | `EXPENSE` | `REVERSAL`), `ref_id`, `party_id`, `narration`, `created_by_role`, `device_id`, `hlc_ts`.
- `journal_lines` *(append-only)*: `id`, `journal_entry_id`, `account_id`, `party_id`, `debit_paise`, `credit_paise`.
  - **SQLite Transaction Invariant:** Every commit asserts `SUM(debit_paise) === SUM(credit_paise)` and `debit_paise >= 0`, `credit_paise >= 0`.
  - **Khata Balance Derivation:** Party receivable/payable balance is deterministically computed from `journal_lines` (accelerated by a local materialized view / trigger-maintained cache table that can always be rebuilt from immutable journal lines).

#### F. Payments & Expenses
- `payments`: `id`, `workspace_id`, `direction` (`IN` | `OUT`), `party_id`, `payment_date`, `mode` (`CASH` | `UPI` | `BANK` | `CHEQUE`), `amount_paise`, `reference_no`, `notes`, `hlc_ts`.
- `payment_allocations`: `id`, `payment_id`, `document_id`, `allocated_paise`.
- `expenses`: `id`, `workspace_id`, `category`, `vendor_name`, `expense_date`, `amount_paise`, `gst_paise`, `itc_eligible`, `payment_mode`, `receipt_r2_key`, `notes`, `hlc_ts`.

#### G. Local OCR Batch Queue & Sync Outbox
- `ocr_jobs`: `id`, `workspace_id`, `source` (`FILE_DROP` | `WEBCAM` | `MOBILE_QR_LAN` | `MOBILE_QR_CLOUD`), `doc_hint` (`AUTO` | `SALES` | `PURCHASE`), `status` (`QUEUED` | `PROCESSING` | `NEEDS_REVIEW` | `SAVED` | `FAILED`), `local_image_path`, `r2_object_key`, `provider_used`, `extracted_json`, `confidence_json`, `validation_warnings_json`, `error_message`, `retry_count`, `created_at`, `updated_at`.
- `sync_outbox` *(local-only)*: `seq_id`, `entity_table`, `entity_id`, `operation` (`UPSERT` | `APPEND`), `payload_json`, `hlc_ts`, `synced_at`.
- `sync_state` *(local-only)*: `device_id`, `last_pulled_hlc`, `last_synced_at`.

---

## 5. Offline-First Sync Architecture (Electron <-> Cloudflare)

### 5.1 Conflict-Free Sync Strategy
Financial apps suffer severely from naive "last-write-wins" overwrites on account balances. Axiom AI solves this by splitting data into **two sync classes**:

1. **Append-Only Financial Events (`journal_entries`, `journal_lines`, `stock_movements`, `payments`):**
   - Never updated in place; voids/edits append compensating reversal entries.
   - Merged strictly by set union on UUIDv7 `id`. Two devices recording offline sales or *udhar* receipts simultaneously **never conflict**—both entries merge cleanly and balances converge identically on every device.
2. **Mutable Master & Draft Entities (`parties`, `items`, `workspaces`, `documents` in `DRAFT`):**
   - Resolved deterministically using **Hybrid Logical Clock (`hlc_ts`)** LWW at the row level (with device ID tie-breaker).
   - Once a document transitions to `POSTED`, financial fields become immutable (voiding appends a reversal entry + marks `status = VOIDED`).
3. **Invoice Numbering Offline:**
   - Each device tracks local sequence numbers; if two devices create offline invoices with the same sequence number before syncing, the sync engine retains both invoices under their unique UUIDv7s and flags a non-destructive sequence collision warning in the GST pre-flight checker (or supports per-device optional suffix like `INV/26-27/A-0042` when multi-device billing is enabled).

### 5.2 Sync Protocol Flow

```mermaid
sequenceDiagram
    participant Main as Electron SyncEngine
    participant SQLite as Local SQLite
    participant Worker as Cloudflare Worker API
    participant D1 as Cloudflare D1
    participant Blobs as LocalBlobStore (R2 On Hold)

    Main->>SQLite: Read unsynced batch from sync_outbox (limit 100)
    Main->>Worker: POST /api/v1/sync/push (JWT, deviceId, ops[])
    Worker->>D1: Idempotent batch upsert / insert-ignore in transaction
    D1-->>Worker: Ack seq_ids + server HLC watermark
    Worker-->>Main: 200 OK (ackedIds, serverHlc)
    Main->>SQLite: Mark outbox rows synced

    Main->>Worker: GET /api/v1/sync/pull?sinceHlc=<last_pulled_hlc>&deviceId=<id>
    Worker->>D1: Query rows where hlc_ts > sinceHlc AND origin_device != deviceId
    D1-->>Worker: Delta changes + nextHlc
    Worker-->>Main: 200 OK (changes[], nextHlc)
    Main->>SQLite: Apply changes in single SQLite transaction + recompute balance cache

    Note over Main,Blobs: Binary Blobs (Bill Scans & PDFs) — Stored locally via BlobStorageAdapter; PDFs regenerate deterministically on any synced device from synced D1 data while R2 is on hold
    Main->>Blobs: Save/Read compressed WebP image or PDF in AppData/blobs/
```

### 5.3 Cloudflare Worker Configuration & Observability
Following Cloudflare Workers production best practices:
- **Config (`wrangler.jsonc`):**
  - `compatibility_date`: `"2026-12-29"` (kept current)
  - `compatibility_flags`: `["nodejs_compat"]`
  - `observability`: `{ "enabled": true, "traces": { "enabled": true } }` with structured JSON logging for sync diagnostics.
  - Bindings (active): `DB` (D1), `SESSIONS` (KV). *(R2 `BLOBS` binding is on hold; desktop uses `LocalBlobStore` behind `BlobStorageAdapter`, and synced devices can regenerate any invoice PDF locally from synced D1 document rows.)*
  - Run `wrangler types` after any binding change to keep `Env` TypeScript definitions strictly aligned.
- **Auth:** Email/Password (PBKDF2/scrypt via Web Crypto) and Google OAuth 2.0 handled by Cloudflare Workers, issuing short-lived JWT access tokens (15m) + rotating opaque refresh tokens stored in `KV`/D1 and persisted on desktop inside `Electron safeStorage`.

---

## 6. AI & TTS Gateway Architecture

### 6.1 Three-Provider AI Abstraction & Fallback Chain
All AI requests originate from the **Electron Main process** through a unified `AIGateway` interface:

```ts
interface AIProviderAdapter {
  readonly id: 'colab_gemma4' | 'ai_studio_free' | 'ai_studio_paid';
  healthCheck(): Promise<{ ok: boolean; latencyMs: number; model: string }>;
  processVoiceCommand(req: VoiceMultimodalRequest): Promise<VoiceToolPlan>;
  extractInvoiceOCR(req: InvoiceOCRRequest): Promise<StructuredInvoiceExtraction>;
}
```

| Provider | Transport & Auth | Strengths | Operational Controls |
| :--- | :--- | :--- | :--- |
| **1. Gemma 4 on Google Colab** | HTTPS POST to user's Colab tunnel URL (Cloudflare Tunnel / ngrok) via OpenAI-compatible or custom FastAPI schema; optional Bearer token from `safeStorage`. | Zero marginal API cost, full control over Gemma 4 weights, multimodal audio + vision support. | Configurable connect/read timeout (Colab cold-start tolerant), automatic health ping, default batch OCR concurrency = `1`. |
| **2. Google AI Studio (Free Tier)** | Official `@google/genai` SDK using user's Free API key from `safeStorage`. | Zero cost, fast cloud inference, strong Hindi/Gujarati/Hinglish & handwriting accuracy. | Local sliding-window RPM/RPD tracker; immediately triggers fallback on HTTP `429` (`RESOURCE_EXHAUSTED`) or transient `5xx`. |
| **3. Google AI Studio (Paid API)** | Official `@google/genai` SDK using user's Paid API key from `safeStorage`. | High rate limits, reliable batch OCR throughput, access to higher-accuracy models for messy bills. | Configurable concurrency (`2–4`) and optional monthly request/token counter visible in Settings. |

**Fallback Execution Policy:**
1. Resolve ordered chain configured by Owner (e.g., `colab_gemma4 -> ai_studio_free -> ai_studio_paid`), honoring optional per-feature primary override (Voice vs. OCR).
2. Skip providers currently in cooldown (e.g., Colab unreachable for 60s, or AI Studio Free rate-limited until window reset).
3. Record `provider_used`, latency, and error telemetry locally so the user sees which provider handled each voice query or OCR job.

### 6.2 Multilingual Voice Assistant Pipeline

```mermaid
sequenceDiagram
    participant User as Shop Owner
    participant UI as Renderer (Voice Side Sheet)
    participant Main as Electron Main (Voice Orchestrator)
    participant AI as AIGateway (Gemma 4 / Gemini)
    participant DB as Local SQLite (Read Tools)
    participant TTS as TTSGateway (Web Speech / Cloud / Maya Colab)

    User->>UI: Press Ctrl+Space & speak ("Ramesh ke khate me 500 jama karo")
    UI->>Main: IPC voice:submitAudio (WebM/Opus or WAV bytes + activeRoute)
    Main->>AI: Multimodal Audio + Tool Definitions + Compact Party/Item Context
    AI-->>Main: Structured Tool Call + Transcript + Detected Language

    alt Read Query (e.g., "Aaj ke total sales kitne hue?")
        Main->>DB: Execute safe parameterized read tool
        DB-->>Main: Result JSON (e.g., ₹24,850 across 19 bills)
        Main->>AI: Synthesize short natural reply in user's language
        AI-->>Main: Localized reply text
        Main->>TTS: Synthesize reply audio (Maya Colab / Cloud / Web Speech)
        TTS-->>UI: Audio buffer + text response card
    else Navigation Intent (e.g., "Sharmaji ka khata dekhao")
        Main-->>UI: Navigate event + fuzzy-matched partyId
        Main->>TTS: Short spoken confirmation
    else Financial Write Intent (e.g., "Ramesh ke khate me 500 jama karo")
        Main->>DB: Fuzzy-lookup matching parties ("Ramesh Patel", "Ramesh Verma")
        Main-->>UI: Render M3 Confirmation Card (NO DB WRITE YET)
        User->>UI: Review card & click "Confirm & Save" (or voice confirm)
        UI->>Main: IPC ledger:commitConfirmedAction (confirmationToken, editedPayload)
        Main->>DB: Commit immutable double-entry journal & outbox event
        Main->>TTS: Speak confirmation ("Ramesh Patel ke khate me 500 rupaye jama ho gaye")
    end
```

**Voice Safety Invariants:**
- The AI model **never** receives raw SQL execution tools. It can only invoke a strict allowlist of Zod-validated domain tools (`getSalesSummary`, `getPartyBalance`, `getLowStockItems`, `navigateTo`, `proposePaymentEntry`, `proposeInvoiceDraft`).
- All write tools return a `ProposedAction` with a short-lived one-time `confirmationToken` held in Main memory; committing requires an explicit renderer IPC confirmation call triggered by the user.

### 6.3 Pluggable TTS Gateway (Including Maya Research TTS on Colab)
```ts
interface TTSProviderAdapter {
  readonly id: 'web_speech' | 'google_cloud_tts' | 'maya_research_colab';
  synthesize(text: string, lang: 'hi-IN' | 'gu-IN' | 'en-IN'): Promise<AudioPayload>;
}
```
- **Maya Research TTS (Google Colab):** Sends `{ text, language, voice_description / speaker_preset }` via HTTPS POST to the user's Maya Research Colab tunnel endpoint, receives WAV/MP3 audio stream, caches short repeated confirmations locally, and streams playback to the renderer.
- **Fallback Chain:** If Maya Colab is offline or times out (> 5s), falls back seamlessly to Web Speech API (or silent text-only display if configured) without blocking the voice workflow.

---

## 7. Handwritten OCR & QR Mobile Uploader Architecture

### 7.1 Multi-Source Ingestion & Mobile QR Pairing
1. **Desktop Drop / Webcam:** Images are compressed/normalized to lossless-clarity WebP/PNG in local AppData (`blobs/ocr/<job_id>.webp`), inserted into `ocr_jobs` (`status = QUEUED`), and processed by the background worker.
2. **QR-Paired Mobile Web Uploader (Dual-Path):**
   - Desktop creates a short-lived upload session (`session_id`, 15-minute TTL, single-workspace scoped).
   - **Fast LAN Path:** Electron starts an ephemeral local HTTPS/HTTP upload endpoint on the shop's Wi-Fi (`http://<lan-ip>:<port>/upload/<token>`). When the phone is on the same Wi-Fi, images transfer directly over LAN at zero cloud latency and work even without internet!
   - **Cloudflare Relay Path (No R2 Required):** Simultaneously registers the session token in **Cloudflare KV** (`TTL = 900s`). If the shopkeeper's phone is on mobile data (4G/5G) or outside the shop, the QR points to `https://upload.axiom-ai.workers.dev/s/<token>`. The mobile page compresses the bill photo client-side (~300–600 KB WebP) and POSTs it to the Worker, which stages it ephemerally in **Cloudflare KV** (15-minute TTL). Electron polls `/api/v1/mobile-sessions/<id>/files`, downloads new scans into `LocalBlobStore` and the local `ocr_jobs` queue, and immediately deletes the temporary KV payload.

### 7.2 OCR Extraction, Validation & Review Loop
1. **Preprocessing (Electron Main):** Auto-orient via EXIF, optional grayscale/contrast enhancement preview, resize very large camera photos (preserving handwriting legibility at ~1600–2048px longest edge) to minimize token usage and latency.
2. **Structured Vision Prompting:** Sends the image with a strict JSON Schema (Structured Outputs) instructing Gemma 4 / Gemini to extract:
   - `doc_type_guess`, `language_detected`, `invoice_number`, `date`, `party_name`, `party_gstin`, `line_items[]` (description, qty, unit, rate, gst_rate, line_total), `tax_totals`, `grand_total`, plus per-field `confidence` (`0.0–1.0`) and raw text transcription.
3. **Deterministic Post-Processing (Non-AI):**
   - Fuzzy-matches `party_name` against `parties` and item descriptions against `items` (using normalized Latin/Devanagari/Gujarati transliteration & trigram matching).
   - Verifies every line (`qty * rate == line_total`), tax splits, and grand total in integer paise.
   - Attaches structured `validation_warnings[]` (e.g., `MATH_MISMATCH_LINE_2`, `LOW_CONFIDENCE_DATE`, `UNKNOWN_PARTY`, `INVALID_GSTIN_CHECKSUM`).
4. **Side-by-Side Workbench:** Renderer displays the local image alongside the pre-filled form. Only upon explicit user click (**Approve & Save**) does Main invoke the standard Billing / Purchase domain service (creating the document, stock movements, immutable double-entry ledger entries, and sync outbox events).

---

## 8. Frontend Architecture & Material 3 Design System

### 8.1 Material 3 Implementation (`Tailwind CSS + M3 Tokens + Radix UI`)
- **Token Generation:** On app bootstrap (and Light/Dark mode toggle), `@material/material-color-utilities` (`themeFromSourceColor(argbFromHex('#0A215C'))` with accent harmony `#4F96F7`) generates the complete M3 token set and injects CSS custom properties onto `:root`:
  - `--md-sys-color-primary`, `--md-sys-color-on-primary`, `--md-sys-color-primary-container`
  - `--md-sys-color-surface`, `--md-sys-color-surface-container-lowest` through `--md-sys-color-surface-container-highest`
  - `--md-sys-color-outline`, `--md-sys-color-outline-variant`, `--md-sys-color-error`
- **Tailwind Mapping:** `tailwind.config` binds semantic utility classes (`bg-surface-container`, `text-on-surface`, `border-outline-variant`, `rounded-m3-lg`) directly to these CSS variables.
- **Component Primitives:** Built over Radix UI (`Dialog`, `Popover`, `Select`, `Tabs`, `Tooltip`, `DropdownMenu`) styled with M3 state layers (8% hover, 12% focus/press), M3 elevation levels, and strict keyboard navigation for rapid counter entry.

### 8.2 Electron IPC & Security Model
- **Preload Bridge (`preload.ts`):** Exposes a narrow, strongly typed `window.axiom` namespace grouped by domain:
  - `window.axiom.auth.*` (cloud login, local role PIN unlock/lock)
  - `window.axiom.billing.*`, `window.axiom.parties.*`, `window.axiom.purchases.*`, `window.axiom.inventory.*`
  - `window.axiom.gst.*` (GSTR-1/3B/e-Invoice JSON & Excel export)
  - `window.axiom.voice.*` (submit audio, confirm proposed action, play TTS)
  - `window.axiom.ocr.*` (enqueue files, start QR session, review & approve job)
  - `window.axiom.sync.*` (manual sync trigger, subscribe to sync status events)
  - `window.axiom.settings.*` (test AI/TTS provider connection, update encrypted keys — Main never returns raw secret strings back to Renderer, only masked previews like `AIza...9xQp`).
- **Role-PIN Enforcement:** The active session role (`OWNER` | `STAFF`) is tracked in the **Electron Main process**, not just hidden in React UI. Every privileged IPC handler (`settings:saveAiKey`, `gst:export`, `reports:getPnL`, `documents:void`) enforces `requireOwnerRole()` server-side in Main.

---

## 9. Repository & Module Structure

```text
axiom-ai/
├── apps/
│   ├── desktop/                        # Electron + React + TypeScript app
│   │   ├── src/
│   │   │   ├── main/                   # Electron Main Process
│   │   │   │   ├── db/                 # SQLite init, migrations, Drizzle client
│   │   │   │   ├── domain/             # Billing, GST math, Ledger, Khata, Stock, Purchases
│   │   │   │   ├── ai/                 # AIGateway, Colab Gemma 4, AI Studio Free/Paid adapters
│   │   │   │   ├── tts/                # TTSGateway, Maya Research Colab, Cloud/Web Speech
│   │   │   │   ├── ocr/                # Batch queue worker, preprocessor, math validator
│   │   │   │   ├── sync/               # Outbox engine, HLC clock, Cloudflare client
│   │   │   │   ├── pdf/                # Offline A4/A5 PDF & UPI QR generator + bundled fonts
│   │   │   │   ├── lan/                # Local Wi-Fi QR upload server
│   │   │   │   ├── security/           # safeStorage vault, Role PIN guard
│   │   │   │   └── ipc/                # Typed IPC handlers
│   │   │   ├── preload/                # ContextBridge typed window.axiom API
│   │   │   └── renderer/               # React 19 + Vite + Material 3 UI
│   │   │       ├── theme/              # @material/material-color-utilities M3 generator
│   │   │       ├── components/m3/      # NavigationRail, FAB, SideSheet, DataGrid, Cards
│   │   │       └── features/           # Dashboard, Billing, Khata, Purchases, Inventory, OCR, Voice, GST, Settings
│   │   └── resources/                  # Icons (logos/axiom_navyblue.ico), Noto fonts
│   └── cloudflare-api/                 # Cloudflare Workers Backend
│       ├── wrangler.jsonc              # D1, R2, KV bindings + observability logs & traces
│       ├── migrations/                 # D1 SQL migrations
│       └── src/
│           ├── index.ts                # Hono router
│           ├── auth/                   # Email/Password + Google OAuth + JWT/Refresh
│           ├── sync/                   # /sync/push and /sync/pull HLC handlers
│           ├── blobs/                  # R2 presigned upload/download endpoints
│           └── mobile-upload/          # Lightweight mobile QR uploader HTML + KV sessions
└── packages/
    └── shared/                         # Shared Drizzle schemas, Zod DTOs, GST calculator, NIC/GSTR serializers
```

---

## 10. Key Risks, Failure Modes & Mitigations

| Risk | Impact | Architectural Mitigation |
| :--- | :--- | :--- |
| **Colab Session Timeout / Tunnel URL Changes** | Colab Gemma 4 or Maya Research TTS disconnects mid-day. | Fast health check + automatic failover to AI Studio Free / Paid (and Web Speech TTS fallback), plus one-click URL update in Settings without restarting the app. |
| **AI Studio Free Tier Rate Limits (`429`)** | Batch OCR of 30 handwritten bills stalls partway. | Local rate-limit token bucket + persistent SQLite OCR queue (`retry_count` + exponential backoff) + automatic spillover to Paid API or Colab Gemma 4 when configured. |
| **Voice Mishears Amount or Wrong "Ramesh"** | Incorrect *udhar* or *jama* entry corrupting Khata. | Zero direct AI database writes; mandatory M3 Confirmation Card with party disambiguation, balance preview, and one-time confirmation token validated in Main. |
| **Handwritten OCR Math / Script Hallucinations** | Wrong quantity, rate, or GST saved to books. | Deterministic integer-paise arithmetic verifier + GSTIN checksum validator + confidence highlighting + mandatory human review in side-by-side workbench before save. |
| **Shop Power Outage Mid-Transaction** | Corrupt local database or half-written invoice. | SQLite WAL mode (`synchronous = FULL`), atomic transactions wrapping document + stock + balanced double-entry journal + outbox row, plus scheduled automated local backups. |
| **Two Offline Devices Create Colliding Invoice Numbers** | Duplicate invoice numbers in GSTR-1 export. | UUIDv7 primary keys prevent data corruption; optional per-device invoice series suffix (e.g., `INV/26-27/C1-0001`) + pre-export GSTR-1 duplicate-number validator. |
| **Missing Devanagari / Gujarati Fonts on Shop PC** | Garbled boxes on PDF tax invoices. | Bundle `Noto Sans`, `Noto Sans Devanagari`, and `Noto Sans Gujarati` inside Electron app resources for both renderer and offline PDF generator. |
