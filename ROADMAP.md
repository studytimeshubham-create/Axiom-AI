# Axiom AI v1.0 Engineering Roadmap

**Version:** 1.0  
**Date:** December 29, 2026  
**Companion Docs:** [PRD.md](./PRD.md) · [architecture.md](./architecture.md) · [rules.md](./rules.md)  

This roadmap breaks **Axiom AI v1.0** into **12 small, vertical slices** grouped across **3 milestones**. Every slice ends in a concrete, runnable desktop or full-stack deliverable that you can launch, click through, and verify before moving on.

---

## Global Definition of Done (Applies to Every Slice)

Before marking any slice complete, all of the following must hold (see [rules.md](./rules.md) for full details):

1. **Builds & Typechecks Cleanly:** `npm run typecheck` and `npm run build` pass across all touched packages with zero TypeScript errors.
2. **Automated Tests Pass:** All new and existing unit/integration tests pass (`npm test`), including ledger-balance (`SUM(debit) == SUM(credit)`) and integer-paise assertions where applicable.
3. **Manual Acceptance Checks Verified:** Every manual verification step listed under the slice is executed and observed working on the running app.
4. **Offline & Security Invariants Preserved:** Renderer remains sandboxed (`contextIsolation: true`, `nodeIntegration: false`), no raw secrets leak to renderer, and offline-first slices work with network disconnected.
5. **Committed & Pushed to GitHub:** Every completed step and finished slice is committed with a Conventional Commit message (e.g., `feat(slice-01): ...`) and pushed to GitHub.

---

## Slice Dependency Graph

```mermaid
flowchart LR
    S1["S1: Electron + M3 Shell + SQLite"] --> S2["S2: Business Setup + Inventory"]
    S2 --> S3["S3: Ledger Core + Party Khata"]
    S3 --> S4["S4: Sales Billing + GST Engine"]
    S4 --> S5["S5: Offline PDF + UPI QR"]
    S4 --> S6["S6: Purchases, ITC, Expenses & P&L"]
    S6 --> S7["S7: GST Exports (GSTR-1/3B/e-Inv)"]
    S5 --> S7
    S3 --> S8["S8: Owner/Staff Role PINs"]
    S6 --> S9["S9: Cloudflare Sync + Auth"]
    S8 --> S9
    S8 --> S10["S10: BYOK AI & TTS Gateway"]
    S10 --> S11["S11: Multilingual Voice Assistant"]
    S3 --> S11
    S4 --> S11
    S10 --> S12["S12: OCR Workbench + Batch + Mobile QR"]
    S6 --> S12
    S9 --> S12
```

---

## Master Slice Index

| Slice | Milestone | Title | Runnable Deliverable |
| :--- | :--- | :--- | :--- |
| **Slice 1** | M1 | Electron + Material 3 App Shell & Local SQLite Foundation | Launch Electron desktop app with Axiom M3 Navigation Rail, Light/Dark theme, Noto fonts, typed IPC, and live SQLite WAL health screen |
| **Slice 2** | M1 | Business Onboarding, Taxpayer Regimes & Item/SKU Catalog | Complete business profile (Regular/Composition/Non-GST), manage Items/SKUs with HSN/SAC & GST slabs, adjust stock, view low-stock alerts |
| **Slice 3** | M1 | Immutable Double-Entry Ledger Core & Party Khata | Create Customer/Supplier/Dual parties, record *Jama* / *Udhar* payments, view running-balance Khata statements & ageing summary |
| **Slice 4** | M1 | Sales Billing, GST Tax Engine & Khata/Stock Integration | Issue/void Tax Invoices, Bills of Supply, Estimates, and Credit/Debit Notes with CGST/SGST/IGST, Cess, partial/credit payment, auto stock-out |
| **Slice 5** | M1 | Offline A4/A5 Invoice PDF, Dynamic UPI QR & Local Print | Preview, save, and print offline A4/A5 invoices with mixed English/Hindi/Gujarati text and scannable `upi://pay` QR codes |
| **Slice 6** | M2 | Purchase Orders, Purchase Bills, ITC, Expenses & P&L / Daybook | Create POs, convert PO -> Purchase Bill, post direct Purchase Bills (stock-in, Vendor Khata, ITC), log Expenses, view Daybook & P&L |
| **Slice 7** | M2 | Export-Only GST Compliance (GSTR-1, GSTR-3B & NIC e-Invoice JSON) | Run GST pre-flight checks, export GSTR-1/3B JSON & Excel/CSV + NIC e-Invoice JSON v1.1, and paste/print IRN & Ack details on PDF |
| **Slice 8** | M2 | Local Owner/Staff Role PINs & Privileged IPC Guard | Lock/switch Owner vs. Staff via `Ctrl+L` with Main-process IPC enforcement blocking Staff from P&L, GST exports, voiding, and Settings |
| **Slice 9** | M2 | Cloudflare Workers + D1 + KV Backend, Cloud Auth & Multi-Device Sync | Run Worker + D1 + KV (`LocalBlobStore` fallback while R2 is on hold), sign in (Email/Google), edit offline on 2 instances, reconnect, and verify conflict-free HLC delta sync |
| **Slice 10** | M3 | BYOK AI & TTS Gateway (Colab Gemma 4, AI Studio Free/Paid, Maya TTS) | Store encrypted BYOK keys/Colab URLs in `safeStorage`, run live latency tests, and verify automatic failover on `429` or Colab timeout |
| **Slice 11** | M3 | Multilingual Voice Assistant (Hindi, Gujarati, Hinglish) & Write Safety | Speak Hindi/Gujarati/Hinglish commands via FAB / `Ctrl+Space`, hear TTS replies, execute reads/navigation immediately, gate writes on M3 Confirmation Card |
| **Slice 12** | M3 | Handwritten OCR Workbench, Batch Queue & QR Mobile Uploader | Capture bills via drop, webcam, or QR mobile uploader (LAN + Cloudflare relay), process in persistent batch queue, review side-by-side & save |

---

## Milestone 1: Core Desktop, Material 3 UI, Billing, Khata & Inventory

### Slice 1 — Electron + Material 3 App Shell & Local SQLite Foundation

- **Dependencies:** None (Bootstrap slice)
- **Runnable Deliverable:** Run `npm run dev` to launch the Axiom AI Windows desktop window showing the Material 3 Navigation Rail, Light/Dark theme switch, Axiom branding (`logos/axiom_navyblue.ico`), mixed-script English/Devanagari/Gujarati font rendering check, and a System Health card confirming local SQLite WAL mode + Drizzle migrations are active over typed IPC.

#### In Scope
- Monorepo setup (`apps/desktop`, `apps/cloudflare-api` placeholder, `packages/shared`) with TypeScript strict mode, Vitest, ESLint/Prettier, and `.gitignore`.
- Electron Main + Preload + Vite/React 19 Renderer wiring with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Material 3 theme engine using `@material/material-color-utilities` seeded from Axiom Navy (`#0A215C`) and Accent Blue (`#4F96F7`), mapped to Tailwind CSS v4 tokens (`surfaceContainerLowest` -> `surfaceContainerHighest`), plus Radix UI base setup.
- Persistent M3 Navigation Rail (all 8 primary routes stubbed cleanly), Top App Bar, Light/Dark theme toggle, and bundled offline `Noto Sans`, `Noto Sans Devanagari`, and `Noto Sans Gujarati` fonts.
- `better-sqlite3` initialization in Electron Main (`WAL` mode, `synchronous = FULL`, `foreign_keys = ON`) + Drizzle ORM migration runner + `sync_state` / `local_settings` tables.
- Typed `window.axiom.system.getHealth()` IPC channel validated with Zod.

#### Out of Scope
- Business onboarding forms, inventory, parties, invoices, ledger math, role PINs, Cloudflare deployment, or any AI features.

#### Acceptance Checks
- **Automated:**
  - `npm run typecheck` and `npm test` pass cleanly.
  - Unit test confirms SQLite opens in `journal_mode = wal`, applies Drizzle migrations idempotently, and enforces `foreign_keys = ON`.
  - Unit test confirms M3 token generator outputs complete Light & Dark CSS variables from `#0A215C`.
- **Manual:**
  - Launch `npm run dev`; verify Electron window opens in < 2.5s with Axiom icon and M3 Navigation Rail.
  - Toggle Light/Dark mode and confirm tonal surfaces update cleanly without page reload.
  - Inspect DevTools console: zero CSP/preload errors, `window.require` is `undefined`, and `window.axiom.system.getHealth()` returns SQLite WAL status + DB path.
  - Verify sample English, हिन्दी, and ગુજરાતી strings render crisply without tofu/boxes while offline.

---

### Slice 2 — Business Onboarding, Taxpayer Regimes & Item/SKU Catalog

- **Dependencies:** Slice 1
- **Runnable Deliverable:** Complete first-run business onboarding (switching between Regular GST, Composition, and Unregistered modes), then create, edit, search, and adjust stock for Items/SKUs with HSN/SAC codes and low-stock alerts persisted in SQLite.

#### In Scope
- `workspaces`, `items`, and `stock_movements` tables in `packages/shared` Drizzle schema + migrations (UUIDv7 IDs, integer paise prices, integer milli-unit quantities, basis-point GST rates, `hlc_ts`, `deleted_at`).
- First-run Business Setup wizard & Business Settings screen: Legal/Trade Name, Address, 2-digit Indian State Code dropdown, UPI VPA, FY (`April 1 – March 31`), invoice prefix, optional logo upload (stored locally in AppData).
- Taxpayer Regime logic:
  - `REGULAR_GST` (enforces 15-char Indian GSTIN format + checksum validation).
  - `COMPOSITION` (enforces GSTIN; flags Bill of Supply mode).
  - `UNREGISTERED` (hides GSTIN requirement & GST filing nav items).
- Item/SKU Catalog screen: M3 dense data table (`tabular-nums`), create/edit drawer, searchable bundled Indian HSN/SAC reference dataset, GST slab selector (`0%`–`28%` + Cess), units (`PCS`, `KG`, `GM`, `LTR`, `BOX`, `DOZ`, `MTR`, `PKT`), tax-inclusive toggle, opening stock, manual stock adjustment (append-only `stock_movements`), and Low-Stock filter/badge.
- Indian number/currency formatter (`en-IN`, `₹1,23,456.00`) and `DD/MM/YYYY` date utilities in `packages/shared`.

#### Out of Scope
- Party Khata, double-entry journal postings, sales invoices, purchase orders/bills, PDF export, and cloud sync.

#### Acceptance Checks
- **Automated:**
  - Unit tests verify Indian GSTIN regex + checksum validation (valid & invalid test vectors across states).
  - Unit tests verify stock calculation from append-only `stock_movements` (`opening + adjustments`) using integer milli-units (e.g., `1500` = `1.500 kg`) with zero floating-point drift.
  - Integration test verifies autocomplete search responds in < 30ms over a seeded 10,000-SKU SQLite table.
- **Manual:**
  - Complete onboarding as `UNREGISTERED`, verify GST nav is hidden; switch to `REGULAR_GST` in Settings, verify invalid GSTIN is rejected and valid GSTIN succeeds.
  - Add 5 items (including Hindi/Gujarati names), set low-stock threshold = `5`, adjust stock down to `3`, and confirm the item appears in the Low-Stock alert view and survives an app restart.

---

### Slice 3 — Immutable Double-Entry Ledger Core & Party Khata (Customers & Suppliers)

- **Dependencies:** Slice 2
- **Runnable Deliverable:** Add Customers, Suppliers, and Dual Parties, record standalone *Jama* (Payment In) and *Udhar* / Payout (Payment Out) entries, and view running-balance Khata statements and receivables/payables ageing—powered by an immutable double-entry ledger engine.

#### In Scope
- `accounts` (system-seeded Chart of Accounts), `parties`, `journal_entries`, `journal_lines`, `payments`, `payment_allocations`, and local materialized party balance cache table.
- Immutable Ledger Engine (`apps/desktop/src/main/domain/ledger.ts`):
  - Wraps every posting in an atomic SQLite transaction asserting `SUM(debit_paise) === SUM(credit_paise)`, `debit_paise >= 0`, `credit_paise >= 0`.
  - Voiding/reversing a payment posts a compensating reversal journal entry rather than mutating/deleting history.
- Party Directory UI: filter by Customer / Supplier / Both, search by name/phone/GSTIN, quick create/edit with opening balance & credit limit warning.
- Party Khata Statement screen: chronological running balance, *Lena Hai* (Receivable — green) vs. *Dena Hai* (Payable — red), Quick "Record Payment In / Payment Out" M3 dialog (Cash, UPI, Bank, Cheque, reference note), and Void Payment action.
- Receivables/Payables Ageing summary (`0–30`, `31–60`, `60+` days) and Dashboard Khata KPI tiles.

#### Out of Scope
- Sales invoices, purchase bills, bill-by-bill invoice settlement (payment allocation wires up in Slices 4 & 6), GST tax calculation, PDF export.

#### Acceptance Checks
- **Automated:**
  - Ledger invariant tests prove any unbalanced posting throws and rolls back the entire transaction.
  - Tests verify opening balance + multiple *Jama* / *Udhar* payments + reversal produce identical balances whether read from the cache or recomputed from scratch via `journal_lines`.
- **Manual:**
  - Create Customer *"Ramesh Patel"* (opening udhar ₹1,000) and Supplier *"Patel Traders"* (opening payable ₹5,000).
  - Record ₹500 *Jama* (Cash) for Ramesh Patel; confirm balance updates to ₹500 Receivable immediately and shows chronological statement.
  - Void the ₹500 entry; confirm original entry + reversal appear cleanly in ledger audit and balance returns to ₹1,000.

---

### Slice 4 — Sales Billing, GST Tax Engine & Khata/Stock Integration

- **Dependencies:** Slice 3
- **Runnable Deliverable:** Create, save, settle, and void Tax Invoices, Bills of Supply, Estimates (convertible to invoice), and Credit/Debit Notes across Regular GST, Composition, and Non-GST modes—automatically updating Customer Khata, stock quantities, and double-entry GST accounts.

#### In Scope
- `documents` and `document_lines` tables + FY-scoped sequential document numbering (`INV/26-27/0001`).
- Pure deterministic **GST Tax Engine** (`packages/shared/src/gst/`):
  - Intrastate (`Business State == Place of Supply`) -> 50/50 **CGST + SGST**; Interstate (`Business State != PoS`) -> 100% **IGST**.
  - Supports tax-exclusive & tax-inclusive item pricing, line discounts (`%` or flat `₹`), GST Cess, round-off to nearest `₹1`, and Reverse Charge (`RCM`) toggle.
  - Adapts automatically to Taxpayer Regime (`REGULAR_GST` Tax Invoice vs. `COMPOSITION` Bill of Supply with mandatory declaration vs. `UNREGISTERED` Retail Bill).
- Keyboard-first Billing Screen (`Tab`/`Enter` row flow, `F2` Save): party selector, Place of Supply override, item autocomplete with live stock indicator, payment settlement strip (Full Paid / Partial Paid / Full *Udhar*), and bill-by-bill payment allocation.
- Sales List screen with status badges (`DRAFT`, `POSTED`, `PARTIALLY_PAID`, `PAID`, `VOIDED`), Convert Estimate -> Invoice, Create Credit Note (sales return -> restores stock & credits Khata), and Void Invoice (posts ledger reversal + stock restoration).

#### Out of Scope
- PDF generation / UPI QR / printing (Slice 5), Purchase Orders & Purchase Bills (Slice 6), GSTR-1/3B exports (Slice 7), Voice/OCR creation (Slices 11–12).

#### Acceptance Checks
- **Automated:**
  - Exhaustive unit test suite for GST Tax Engine: intrastate vs. interstate, tax-inclusive reverse calculation, mixed GST slabs (`0%`, `5%`, `12%`, `18%`, `28%`), Cess, flat/% discounts, paise rounding edge cases, Composition & Unregistered zero-tax rules.
  - Integration test verifies posting a ₹1,180 Tax Invoice with ₹500 partial cash payment creates balanced journal lines (`AR`, `Cash`, `Sales`, `Output CGST/SGST`), deducts item stock, and increases Customer Khata by ₹680; voiding reverses all three cleanly.
- **Manual:**
  - Create one intrastate invoice (confirm CGST + SGST split) and one interstate invoice (confirm IGST) in < 25 seconds using keyboard navigation.
  - Save an invoice on partial UPI payment; open Customer Khata and Inventory to verify balance due and deducted stock match to the exact paisa.
  - Convert an Estimate to a Tax Invoice and issue a Credit Note for 1 returned item; verify stock increments back.

---

### Slice 5 — Offline A4/A5 Invoice PDF, Dynamic UPI QR & Local Print/Export

- **Dependencies:** Slice 4
- **Runnable Deliverable:** Click **Print / Export PDF** on any saved Tax Invoice, Bill of Supply, or Credit Note to preview, save as PDF, and print an A4 or A5 Indian GST invoice 100% offline with crisp English/Hindi/Gujarati text and a scannable dynamic UPI QR code.

#### In Scope
- Offline PDF rendering engine in Electron Main (`apps/desktop/src/main/pdf/`) bundling `Noto Sans`, `Noto Sans Devanagari`, and `Noto Sans Gujarati` fonts + Axiom/Shop logo embedding.
- A4 and A5 GST-compliant templates covering:
  - Business & Buyer GSTIN, State Name + 2-digit State Code, Place of Supply, Invoice No./Date, Reverse Charge flag, Composition disclaimer (when applicable).
  - Itemized HSN/SAC table, Tax Summary table grouped by HSN/rate, Amount in Indian Words (*"Rupees One Thousand One Hundred Eighty Only"*), Bank Details, and Terms/Signature block.
  - Placeholder slot for IRN / Ack No. / Signed QR (populated in Slice 7).
- Dynamic UPI QR generator (`qrcode`): encodes `upi://pay?pa=<vpa>&pn=<shop>&am=<balance_due>&cu=INR&tn=<doc_no>` whenever UPI VPA is set and balance due > 0.
- Local PDF cache (`AppData/blobs/pdfs/`), Save-As OS dialog, in-app PDF preview modal, and OS native Print dialog (`Ctrl+P`).

#### Out of Scope
- Thermal 58mm/80mm ESC/POS drivers, WhatsApp sharing, Cloudflare R2 cloud blob sync (on hold — uses `LocalBlobStore`), live NIC IRN API.

#### Acceptance Checks
- **Automated:**
  - Unit tests verify UPI URI encoding (special characters, exact 2-decimal rupee amount, omitted when `balance_due === 0`) and Indian amount-in-words converter (Lakhs/Crores).
  - Integration test renders A4 & A5 PDFs for Regular GST, Composition, and Unregistered invoices containing English + हिन्दी + ગુજરાતી text and asserts non-empty valid `%PDF` output.
- **Manual:**
  - Disconnect internet; open a mixed-script invoice with ₹680 balance due, generate A4 and A5 PDFs, inspect in preview and external PDF reader to confirm crisp Hindi/Gujarati glyphs and zero layout overflow.
  - Scan the printed/on-screen UPI QR code with any Indian UPI app (GPay/PhonePe/Paytm) to confirm payee VPA, shop name, invoice note, and `₹680.00` pre-fill accurately.

---

## Milestone 2: Purchases, Expenses, GST Exports, PINs & Cloudflare Sync

### Slice 6 — Purchase Orders, Purchase Bills, ITC, Expenses & P&L / Daybook

- **Dependencies:** Slice 4
- **Runnable Deliverable:** Manage the full supplier side (create PO -> convert to Purchase Bill -> stock-in + Vendor Khata + ITC), record shop Expenses, and inspect real-time Daybook and Profit & Loss reports.

#### In Scope
- Purchase Order (PO) lifecycle (`DRAFT -> SENT -> PARTIALLY_RECEIVED -> COMPLETED / CANCELLED`) + offline PO PDF export.
- One-click **Convert PO -> Purchase Bill** pre-filling supplier, items, HSN, and GST rates while allowing received qty/rate edits.
- Direct Purchase Bill creation & voiding: automatically increments SKU stock (`PURCHASE` movement), credits Supplier Khata (minus immediate payout), posts `Input CGST / SGST / IGST` ledger lines, and tags ITC eligibility (`ELIGIBLE` vs. `INELIGIBLE` under Sec 17(5)).
- `expenses` table & Expenses screen: categorized overheads (Rent, Electricity, Salary, Transport, Packaging, Misc), optional GST + ITC flag, payment mode, and local receipt image attachment.
- **Daybook Screen:** Chronological feed of every invoice, purchase bill, payment, and expense for any date range with cash/UPI/bank totals.
- **Profit & Loss Summary Screen:** Revenue (net of returns & GST) − COGS − Operating Expenses = Net Profit for any date range or Indian FY.

#### Out of Scope
- OCR-ing supplier bills (Slice 12), GSTR-1/3B JSON exports (Slice 7), multi-device sync (Slice 9), full Balance Sheet / Trial Balance (v2).

#### Acceptance Checks
- **Automated:**
  - Integration test verifies PO -> Purchase Bill conversion updates PO status, increases stock qty, updates Supplier Khata payable, and posts balanced Input GST + COGS/Inventory journal entries.
  - Unit tests verify P&L calculation excludes GST collected/paid from revenue/expenses and accounts for Credit Notes/voids accurately.
- **Manual:**
  - Create a PO for *"Patel Traders"* for 10 units @ ₹100 + 18% GST; convert to Purchase Bill with 8 received units -> verify PO shows `PARTIALLY_RECEIVED`, stock rises by 8, Supplier Khata increases by ₹944, and ₹144 appears in Eligible ITC.
  - Log a ₹2,000 Rent expense (Cash); open Daybook and P&L for today and verify all numbers reconcile cleanly.

---

### Slice 7 — Export-Only GST Compliance Suite (GSTR-1, GSTR-3B & NIC e-Invoice JSON v1.1)

- **Dependencies:** Slice 5, Slice 6
- **Runnable Deliverable:** Open **GST & Reports**, run the Pre-Flight Validator, export GST-portal-ready GSTR-1 (JSON + `.xlsx`/`.csv`), GSTR-3B summary (JSON + `.xlsx` + PDF), and NIC e-Invoice Bulk JSON v1.1, plus paste an IRN/Ack back onto an invoice and see it render on the printed PDF.

#### In Scope
- **GST Pre-Flight Validator:** Flags missing HSN/SAC codes, invalid buyer GSTINs, interstate PoS mismatches, negative/unreconciled totals, or duplicate invoice numbers before export.
- **GSTR-1 Serializer (`packages/shared/src/gst/gstr1.ts`):**
  - Classifies Regular GST outward supplies into **B2B**, **B2CL** (interstate unregistered > ₹2.5L), **B2CS** (grouped by state & rate), **CDNR / CDNUR**, **HSN-wise Summary**, and **Document Summary**.
  - Exports Zod-validated GST Portal JSON + multi-sheet `.xlsx` (`exceljs`) + `.csv`.
- **GSTR-3B Serializer:** Computes Table 3.1 (Outward & RCM), Table 3.2 (Interstate unregistered/composition), Table 4 (Eligible ITC from Purchase Bills & Expenses minus ineligible), and Net Tax Payable (CGST/SGST/IGST); exports JSON, `.xlsx`, and offline PDF summary.
- **NIC e-Invoice JSON v1.1 Exporter:** Validates mandatory NIC fields (Seller/Buyer GSTIN, PIN, State, HSN, totals) and exports NIC IRP Bulk Upload JSON v1.1 for selected B2B invoices & Credit/Debit Notes.
- **Manual IRN Recording:** Modal on posted B2B invoices to paste/import `IRN`, `Ack No.`, `Ack Date`, and `Signed QR String`, immediately rendering the official IRN block + signed QR on the Slice 5 invoice PDF.

#### Out of Scope
- Live GSP/NIC API calls for automated IRN generation, e-Way Bill generation, or direct portal upload (deferred to v2; interface remains cleanly pluggable).

#### Acceptance Checks
- **Automated:**
  - Snapshot/schema tests validate generated GSTR-1 JSON, GSTR-3B JSON, and NIC e-Invoice v1.1 JSON against strict Zod schemas covering B2B, B2CL, B2CS, CDNR, RCM, and ITC edge cases.
  - Pre-flight validator tests verify missing HSN and duplicate invoice numbers are caught deterministically.
- **Manual:**
  - Seed a sample month with B2B intrastate, B2B interstate, B2CS retail, Credit Note, and Purchase Bill with ITC; export GSTR-1 & GSTR-3B JSON + Excel and verify totals reconcile to the exact rupee/paisa against the Sales & Purchase ledgers.
  - Export NIC e-Invoice JSON v1.1 for a B2B invoice; paste a test IRN + Ack No. + QR string back onto the invoice and verify the re-generated PDF displays the IRN header and QR code cleanly.

---

### Slice 8 — Local Owner/Staff Role PINs & Privileged IPC Guard

- **Dependencies:** Slice 3
- **Runnable Deliverable:** Set up Owner & Staff PINs, lock/switch active user via the Top App Bar or `Ctrl+L`, and verify Staff can bill and receive customer payments while Owner-only screens and Main-process IPC handlers strictly reject unauthorized calls.

#### In Scope
- `local_pin_profiles` table with Argon2id/scrypt PIN hashing (never plaintext).
- Main-process Session & Role Guard (`apps/desktop/src/main/security/roleGuard.ts`): tracks active role (`OWNER` | `STAFF`) in Main memory and wraps all privileged IPC handlers (`settings:*`, `reports:getPnL`, `gst:export*`, `documents:void`, `ledger:voidPayment`, `inventory:manualAdjust`, `pins:manage`) with `requireOwnerRole()`.
- Lock Screen / Quick Role Switcher overlay (`Ctrl+L`) + optional idle auto-lock timeout setting.
- UI role adaptation: Staff sees Billing, Customers/Khata (receive payments), Stock (read-only), and OCR Queue; Owner-only sections show lock indicator or require quick Owner PIN elevation.

#### Out of Scope
- Cloud-enforced multi-user RBAC accounts, multi-business switching, or biometric Windows Hello integration (v2).

#### Acceptance Checks
- **Automated:**
  - Unit tests confirm PIN hashing/verification (rejects wrong PIN, handles lockout backoff after 5 failed attempts).
  - IPC security tests invoke every privileged Main handler while active session is `STAFF` and assert `ERR_FORBIDDEN_ROLE` is returned with zero DB mutation.
- **Manual:**
  - Configure Owner PIN (`1234`) and Staff PIN (`5678`); press `Ctrl+L` and log in as Staff.
  - Create a sales bill and record a customer receipt as Staff (succeeds); attempt to open P&L, Settings, or void a bill (blocked cleanly with Owner PIN prompt).

---

### Slice 9 — Cloudflare Workers + D1 + KV Backend, Cloud Auth & Multi-Device Sync

- **Dependencies:** Slice 6, Slice 8 *(User prerequisite check: confirm Google OAuth credentials are in the local gitignored folder — e.g. `secrets/` or `.env.local` — before wiring Google Sign-In; if missing, prompt the user on the spot.)*
- **Runnable Deliverable:** Run the Cloudflare Worker (`wrangler dev` or deployed Workers URL) backed by D1 and KV (with `LocalBlobStore` active while Cloudflare R2 is on hold); sign in with Email/Password or Google OAuth; make concurrent offline edits on **two Electron instances**; reconnect and observe bidirectional HLC + append-only ledger delta sync converge both databases with zero balance discrepancies.

#### In Scope
- `apps/cloudflare-api/` Hono + TypeScript Worker configured via `wrangler.jsonc`:
  - Current `compatibility_date` (`2026-12-29`), `nodejs_compat`, `observability.enabled: true`, `observability.traces.enabled: true`, structured JSON logs, and `wrangler types` generated `Env`.
  - Active bindings: `DB` (D1 with shared Drizzle SQL migrations) and `SESSIONS` (KV for refresh token metadata & future QR upload sessions). *(Cloudflare R2 `BLOBS` binding is paused/on hold.)*
- Pluggable `BlobStorageAdapter` interface in Electron Main with **`LocalBlobStore`** (`AppData/blobs/`) as the active implementation so PDFs and images persist reliably locally and R2 can drop in later without refactoring domain services.
- Cloud Authentication Endpoints: Email/Password (Web Crypto PBKDF2/scrypt) + Google OAuth 2.0 -> short-lived JWT access token + rotating refresh token stored on desktop via `Electron safeStorage`.
- Sync Endpoints (`/api/v1/sync/push`, `/api/v1/sync/pull`).
- Desktop Background Sync Engine (`apps/desktop/src/main/sync/`):
  - `sync_outbox` writer hooked into all domain mutations, Hybrid Logical Clock (`hlc_ts`) generator, idempotent batch push/pull, append-only union merge for financial events (`journal_entries`, `journal_lines`, `stock_movements`, `payments`), and HLC LWW merge for master/draft records.
  - Non-intrusive Sync Status pill in Navigation Rail (`Synced • 1m ago`, `Syncing...`, `Offline — N pending`) + manual "Sync Now" button + optional per-device invoice series suffix setting.

#### Out of Scope
- Cloudflare R2 cloud object upload/sync (on hold; PDFs regenerate deterministically on any synced device from synced D1 document rows), real-time WebSocket push sync, mobile QR uploader web page (Slice 12), AI provider proxying.

#### Acceptance Checks
- **Automated:**
  - Worker integration tests (Vitest + Cloudflare Workers test runner / Miniflare) verify auth flows, JWT validation, idempotent repeated pushes, and HLC delta pulls.
  - Conflict-convergence test simulates Device A and Device B both offline: Device A posts a ₹1,000 invoice for Ramesh and Device B records a ₹400 *Jama* for Ramesh; after bidirectional sync, both SQLite DBs have identical journal rows, stock levels, and ₹600 Khata balance.
- **Manual:**
  - Start two separate Electron instances with distinct user-data directories signed into the same workspace.
  - Disconnect both from network; create an invoice on Instance A and a Purchase Bill on Instance B; reconnect both and click **Sync Now** -> confirm both instances converge within seconds and Instance B can immediately generate & preview the matching invoice PDF locally from the synced record.

---

## Milestone 3: AI Gateway, Multilingual Voice Assistant & Batch OCR Workbench

### Slice 10 — BYOK AI & TTS Gateway (Colab Gemma 4, AI Studio Free/Paid, Maya TTS)

- **Dependencies:** Slice 8
- **Runnable Deliverable:** Open **Settings -> AI & Voice** (Owner PIN protected), configure credentials/URLs for all 3 AI providers and TTS options (including Maya Research TTS on Colab), run live "Test Connection" latency checks, and execute a built-in Failover Simulator proving `429` / timeout automatically falls back down the configured chain.

#### In Scope
- Encrypted Credential Vault (`apps/desktop/src/main/security/vault.ts`) wrapping `Electron safeStorage` (Windows DPAPI / macOS Keychain / Linux libsecret); Renderer only ever sees masked previews (e.g., `AIza...9xQp`).
- `AIGateway` (`apps/desktop/src/main/ai/`):
  - Adapter 1: **Gemma 4 on Google Colab** (HTTPS POST to user's Cloudflare Tunnel / ngrok URL, optional Bearer token, cold-start timeout config, multimodal audio + image + structured JSON support).
  - Adapter 2: **Google AI Studio Free Tier** (`@google/genai` SDK, local RPM/RPD sliding-window tracker, immediate cooldown + fallback on HTTP `429`).
  - Adapter 3: **Google AI Studio Paid API** (`@google/genai` SDK, configurable concurrency & local request/token usage counter).
  - User-configurable ordered fallback chain + optional per-capability primary override (Voice vs. OCR).
- `TTSGateway` (`apps/desktop/src/main/tts/`):
  - Adapter 1: **System / Web Speech API** (renderer playback).
  - Adapter 2: **Google Cloud TTS** (optional BYOK).
  - Adapter 3: **Maya Research TTS (Hosted on Google Colab)** — HTTPS POST to user's Colab tunnel URL returning playable WAV/MP3 audio with timeout fallback to Web Speech / text-only.
- **Settings -> AI & Voice UI:** Provider cards, drag/reorder fallback chain, "Test Connection" latency badge, "Test Voice Sample" button for TTS, and Staff-role access lock.

#### Out of Scope
- Live Voice Assistant UI / tool execution (Slice 11), Handwritten OCR extraction prompts / batch queue (Slice 12).

#### Acceptance Checks
- **Automated:**
  - Unit tests with mocked HTTP servers verify fallback order (`Colab timeout -> AI Studio Free 429 -> AI Studio Paid 200`), cooldown skipping, and TTS fallback (`Maya Colab 503 -> Web Speech`).
  - Security test verifies `settings:getAiConfig` IPC never returns raw keys/tokens to Renderer and `safeStorage` encrypts persisted secrets on disk.
- **Manual:**
  - Configure at least two providers (e.g., Colab Gemma 4 URL + AI Studio Free key) and Maya Research Colab TTS URL (or Web Speech).
  - Click **Test Connection** on each and verify green status + latency ms; break the #1 Colab URL intentionally, run the Diagnostics ping, and verify automatic failover to #2 with clear telemetry log.

---

### Slice 11 — Multilingual Voice Assistant (Hindi, Gujarati, Hinglish) & Write Safety

- **Dependencies:** Slice 3, Slice 4, Slice 10
- **Runnable Deliverable:** Press `Ctrl+Space` or click the M3 Voice FAB, speak real Hindi, Gujarati, or Hinglish commands, inspect the transcript and localized response in the M3 Voice Side Sheet, hear TTS replies, watch read/navigation commands execute immediately, and verify financial write commands always require an explicit M3 Confirmation Card before touching SQLite.

#### In Scope
- Persistent **M3 Voice FAB** + global `Ctrl+Space` push-to-talk hotkey + MediaRecorder audio capture (WebM/Opus or WAV) in Renderer with live waveform state (`Listening -> Thinking -> Responding`).
- **Voice Orchestrator** (`apps/desktop/src/main/ai/voiceOrchestrator.ts`):
  - Sends native multimodal audio + compact party/item vocabulary hints + strict Zod-validated tool allowlist directly to `AIGateway`.
  - **Read Tools (Immediate Execution):** `getSalesSummary`, `getPartyBalance`, `getLowStockItems`, `getTopSellingItems`, `getGstLiabilityEstimate` (parameterized SQLite queries only — zero arbitrary SQL).
  - **Navigation Tools (Immediate Execution):** `navigateTo` supporting party Khata (*"Sharmaji ka khata dekhao"*), filtered bills (*"Aaj ke bill dekhao"*), purchases, and low-stock screens.
  - **Write Tools (Draft Proposal Only):** `proposePaymentEntry` (*"Ramesh ke khate me 500 jama karo"*, *"Patel Traders ko 2000 UPI kiya"*), `proposeInvoiceDraft` (*"Naya bill banao Sharma ji ke naam"*).
- **Mandatory Write Confirmation Guardrail:**
  - Main generates a short-lived one-time `confirmationToken` in memory and sends a structured proposal to Renderer.
  - Renderer displays a high-contrast **M3 Confirmation Card** showing action type, matched party (with disambiguation dropdown if multiple parties match *"Ramesh"*), editable amount/mode/date, and resulting new balance preview.
  - User confirms via **Confirm & Save** button (`Enter`) or optional voice *"Haan / Confirm"*; Main validates token and commits through the standard Ledger/Billing domain service.
- **TTS Reply Integration:** Speaks short localized answers in Hindi/Gujarati/Hinglish via `TTSGateway` (Maya Research Colab / Cloud / Web Speech) with mute toggle and graceful text-only fallback.

#### Out of Scope
- Wake-word background always-on microphone listening, handwritten bill OCR (Slice 12), arbitrary free-form SQL generation.

#### Acceptance Checks
- **Automated:**
  - Tool-router unit tests confirm write tools (`proposePaymentEntry`) NEVER mutate SQLite until `voice:commitConfirmedAction` is called with a valid, unexpired, unused `confirmationToken`.
  - Disambiguation tests confirm speaking *"Ramesh"* when *"Ramesh Patel"* and *"Ramesh Verma"* both exist returns both candidates and refuses auto-selection.
  - Staff-role test confirms a Staff user cannot voice-trigger Owner-only queries (e.g., P&L) or void actions.
- **Manual:**
  - Speak *"Aaj ke total sales kitne hue?"* and *"Ramesh pe kitna udhar hai?"* -> verify accurate localized answer spoken aloud and displayed in the Voice Side Sheet.
  - Speak *"Sharmaji ka khata dekhao"* -> verify app navigates straight to Sharma's Khata screen.
  - Speak *"Ramesh ke khate me 500 jama karo"* -> verify Confirmation Card opens with zero DB change yet; cancel once (verify balance unchanged), repeat and click **Confirm & Save** (verify ₹500 *Jama* posts to Khata & immutable ledger and queues for Cloudflare sync).

---

### Slice 12 — Handwritten OCR Workbench, Persistent Batch Queue & QR Mobile Uploader

- **Dependencies:** Slice 6, Slice 9, Slice 10
- **Runnable Deliverable:** Drop a batch of handwritten English/Hindi/Gujarati sales & purchase bills, snap one via USB webcam, and upload a batch from your phone via the QR-paired mobile web uploader (testing both LAN Wi-Fi and Cloudflare KV ephemeral relay into local storage); watch the persistent queue extract structured JSON with provider fallback; review side-by-side with zoom/rotate and math/confidence highlights; and click **Approve & Save** to post straight into Billing/Purchases, Stock, and Khata.

#### In Scope
- `ocr_jobs` persistent local SQLite queue + background worker (`apps/desktop/src/main/ocr/`) with states `QUEUED -> PROCESSING -> NEEDS_REVIEW -> SAVED | FAILED`, configurable concurrency (`1` for Colab Gemma 4, `2–3` for AI Studio Paid), rate-limit backoff, provider fallback, and automatic resume after offline/restart.
- **Multi-Source Ingestion:**
  1. Drag-and-drop & file picker (JPG, PNG, WebP, HEIC, multi-page PDF) with EXIF orientation & optimal image resizing.
  2. USB Webcam viewfinder capture modal inside Electron.
  3. **QR-Paired Mobile Web Uploader:**
     - **LAN Fast Path:** Ephemeral local Wi-Fi HTTP upload server in Electron Main (`http://<lan-ip>:<port>/upload/<token>`) working offline without internet.
     - **Cloudflare Relay Path (No R2 Required):** Time-limited 15-minute session in Cloudflare KV + lightweight mobile upload HTML served by Worker -> client-side compressed WebP POSTed to ephemeral KV staging -> desktop polls/downloads into `LocalBlobStore` & `ocr_jobs` and immediately deletes the temporary KV entry.
- **Structured Vision Extraction & Deterministic Validator:**
  - Extracts document type (`Sales` / `Purchase`), bill number, date, party name, GSTIN, line items, taxes, grand total, and per-field confidence (`0.0–1.0`).
  - Fuzzy-matches parties & SKUs (Latin/Devanagari/Gujarati normalization) with inline one-click "Create New Party / Item".
  - Integer-paise arithmetic verifier flagging `Qty × Rate ≠ Line Total` and `Lines + Tax ≠ Grand Total` in red, low-confidence fields in amber, and invalid GSTIN checksums.
- **Side-by-Side Review Workbench UI:**
  - Left pane: zoom, pan, 90° rotate, contrast boost, multi-page navigation.
  - Right pane: editable structured Sales/Purchase form with confidence badges, math warnings, **Approve & Save**, and **Save & Next** batch workflow (saves original scan linked to document in `LocalBlobStore`).

#### Out of Scope
- Fully automated zero-review posting of OCR bills, WhatsApp photo-forwarding bot, automatic supplier invoice reconciliation against GSTR-2B (v2).

#### Acceptance Checks
- **Automated:**
  - Queue persistence tests confirm `QUEUED` jobs survive app restart, retry with backoff on `429`, and spill over to the next configured AI provider.
  - Deterministic validator unit tests catch line-item math errors, grand-total mismatches, invalid GSTINs, and low-confidence fields (`< 0.75`).
  - Fuzzy-matcher tests match Romanized/Devanagari/Gujarati party & item variants accurately.
- **Manual:**
  - Queue 5 handwritten bills (mix of English, Hindi, Gujarati; both sales and purchase bills) while offline -> confirm they stay safely `QUEUED`; reconnect -> confirm queue processes all 5 automatically into `NEEDS_REVIEW`.
  - Scan the desktop QR code from a phone on the same Wi-Fi (LAN path) and on mobile data (Cloudflare KV ephemeral relay path); snap 2 bills and confirm they appear in the desktop OCR Queue within seconds and save locally.
  - Open Side-by-Side Workbench, introduce an intentional ₹10 arithmetic mismatch (confirm Save is blocked with red warning), fix it, click **Save & Next**, and verify the posted Purchase/Sales bill updated Stock, Khata, and Daybook accurately.

---

## Post-v1.0 Parking Lot (Explicitly Deferred to v2+)

Do not pull these into v1.0 slices unless the roadmap is explicitly amended:
- **Cloudflare R2 Cloud Blob Sync** (currently on hold; `BlobStorageAdapter` uses `LocalBlobStore` now and will support R2 as a drop-in adapter once enabled).
- Live GSP API integration for real-time NIC IRN generation, e-Way Bills, and direct GSTR-1/3B portal upload.
- Thermal 58mm/80mm ESC/POS receipt printers, barcode scanners, cash drawers, and weighing scales.
- WhatsApp Business API / WhatsApp Web automated bill sharing and *udhar* reminders.
- Multi-business / multi-GSTIN workspace switching and cloud-enforced multi-user RBAC.
- Full Tally-style manual double-entry vouchers, bank reconciliation, Trial Balance, and Balance Sheet.
- Full Hindi & Gujarati UI menu localization.
