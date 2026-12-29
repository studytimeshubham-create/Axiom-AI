# Product Requirements Document (PRD): Axiom AI

**Version:** 1.0  
**Date:** December 29, 2026  
**Product:** Axiom AI — Desktop Billing, Khata, GST & AI Accounting Suite for Indian MSMEs  
**Target Platforms:** Windows 10/11 (Primary), macOS & Linux (Secondary) via Electron  

---

## 1. Executive Summary & Vision

**Axiom AI** is an offline-first desktop billing, invoicing, inventory, GST compliance, and party ledger (*Khata*) application built specifically for Indian Micro, Small, and Medium Enterprises (MSMEs)—including kirana stores, wholesalers, traders, hardware shops, and local service providers.

Traditional desktop accounting tools in India either overwhelm small shopkeepers with complex double-entry jargon (e.g., Tally) or lock critical workflows behind slow cloud-only web apps that fail when shop internet drops. Meanwhile, daily operations still suffer from two massive manual bottlenecks:

1. **Keyboard & Navigation Friction at the Counter:** Shop owners prefer asking questions and recording *udhar* (credit) naturally in Hindi, Gujarati, or Hinglish rather than navigating nested accounting menus.
2. **Paper Bill Backlog:** Indian traders receive and issue hundreds of handwritten bills in English, Hindi, Gujarati, and mixed scripts every month; manually re-typing them into software causes delayed books, GST filing errors, and missed Input Tax Credit (ITC).

Axiom AI solves both through an **offline-first Material 3 desktop experience** powered by **Cloudflare D1 background sync** (with local filesystem blob storage active now and optional Cloudflare R2 cloud object storage on hold behind a pluggable adapter), an **immutable double-entry ledger engine hidden beneath a simple Khata UX**, a **Multilingual Voice Assistant**, and a **Side-by-Side Handwritten OCR Batch Workbench**.

---

## 2. Target Audience & User Personas

| Persona | Profile | Core Pain Points | Primary Axiom AI Workflows |
| :--- | :--- | :--- | :--- |
| **Shop Owner / Proprietor ("Rajeshbhai")** | Kirana, hardware, or textile trader (₹20L–₹5Cr turnover). Speaks Gujarati/Hindi/Hinglish; comfortable reading basic English UI labels. | Forgets to record *udhar*, hates typing handwritten purchase bills, stressed every month before GSTR-1/3B filing, spotty broadband. | Voice queries (*"Aaj ke total sales kitne hue?"*), voice *udhar* entries, QR-snapping handwritten bills on phone, exporting GSTR-1/3B JSON for CA, syncing with home laptop. |
| **Counter Billing Staff ("Suresh")** | Full-time shop assistant operating the main Windows counter PC. | Needs fast GST/non-GST billing, quick stock lookup, and safe boundaries so he cannot accidentally alter past ledgers or view owner P&L / API keys. | PIN-locked Staff mode, quick invoicing with auto CGST/SGST/IGST, UPI QR invoice printing, scanning/uploading handwritten bills to the OCR queue. |
| **Part-Time Accountant / CA (External Consumer)** | Reviews monthly sales, purchases, and tax summaries to upload returns on the GST portal. | Receives messy Excel sheets and missing purchase invoices from clients. | Consumes Axiom AI's clean GSTR-1, GSTR-3B, HSN summary, and NIC e-Invoice JSON/Excel/CSV exports. |

---

## 3. Product Scope & Boundaries

### 3.1 In Scope (v1.0)
- **Offline-First Desktop Core:** Full billing, Khata, inventory, expense, and PDF generation offline on local SQLite + local filesystem blob storage, with automatic background sync to Cloudflare D1 (Cloudflare R2 object storage is on hold behind a pluggable storage adapter).
- **Taxpayer Regimes:** Regular GST, Composition Scheme, and Unregistered / Non-GST modes.
- **Sales Billing & Invoicing:** GST Tax Invoices, Bills of Supply, Credit/Debit Notes, CGST/SGST/IGST auto-split, Cess, HSN/SAC codes, dynamic UPI QR codes, A4/A5 PDF generation & local print/export.
- **Customer & Supplier Khata:** Running balances, *udhar* / *jama* (debit/credit) entries, partial invoice settlement, payment history, and ageing view.
- **Purchase Management:** Purchase Orders (PO), PO-to-Purchase-Bill conversion, supplier invoices, and Input Tax Credit (ITC) eligibility tracking.
- **Inventory / Stock Management:** Item/SKU catalog with HSN/SAC, GST slabs, units, automatic stock-out on sales and stock-in on purchases, manual stock adjustments, and low-stock alerts.
- **Financial Summaries & Export-Only GST Compliance:** Daybook, Expense tracker, Profit & Loss summary, GSTR-1 JSON/Excel/CSV, GSTR-3B summary JSON/Excel/CSV, and NIC e-Invoice JSON (schema v1.1) for manual portal upload.
- **Multi-Device Sync & Local Role PINs:** Single-business workspace synced across owner's devices via Cloudflare Workers + D1 + KV (with local filesystem blob fallback while R2 is on hold), with Email/Password or Google OAuth for cloud sync and lightweight local Owner/Staff PIN switching.
- **AI Suite (BYOK + Fallback Chain):**
  - 3 configurable AI providers: (1) **Gemma 4 on Google Colab**, (2) **Google AI Studio Free Tier** (rate-limit aware fallback), (3) **Google AI Studio Paid APIs**.
  - **Multilingual Voice Assistant** (Hindi, Gujarati, Hinglish) using native multimodal audio input + mandatory confirmation cards for financial writes + pluggable TTS (Web Speech API, Google Cloud TTS, and **Maya Research TTS hosted on Google Colab**).
  - **Handwritten Invoice OCR & Batch Queue** for sales & purchase bills (English, Hindi, Gujarati, mixed script), supporting file drop, webcam capture, and a **QR-paired mobile web uploader**, with side-by-side image-to-form review.

### 3.2 Explicitly Out of Scope (v1.0 — Deferred to v2+)
- Live GSP API integration for real-time NIC IRN generation, e-Way Bill APIs, or direct GST portal filing (v1 is export-only JSON/Excel/CSV; architecture remains extensible for a future GSP adapter).
- Thermal ESC/POS 58mm/80mm receipt printer drivers, barcode scanner hardware SDKs, cash drawer/weighing scale hooks.
- WhatsApp Business API / WhatsApp Web automated bill sharing and *udhar* reminder bots.
- Multi-business / multi-GSTIN switching inside one workspace and cloud-enforced multi-user RBAC.
- Full Tally-style manual double-entry UI (manual journal vouchers, contra entries, bank reconciliation, full Balance Sheet / Trial Balance) — double-entry operates strictly as an internal accounting invariant in v1.
- Full UI localization into Hindi/Gujarati menus (v1 UI chrome is English-only; full Devanagari & Gujarati Unicode rendering is supported in all data fields, Voice, and OCR).

---

## 4. Detailed Functional Requirements

### 4.1 Business Setup & GST Taxpayer Modes
- **Business Profile:** Legal name, trade name, address, 2-digit Indian State Code (e.g., `24 - Gujarat`, `27 - Maharashtra`), phone, email, optional logo, bank details, and UPI VPA (`upi_id`) for invoice QR codes.
- **Financial Year Management:** Standard Indian Financial Year (`April 1` – `March 31`), configurable invoice prefix & sequential numbering per FY (e.g., `INV/26-27/0001`).
- **Taxpayer Regime Switcher:**
  1. **Regular GST:** Requires valid 15-character GSTIN (regex + checksum validation). Issues *Tax Invoices*, calculates CGST/SGST/IGST & Cess, tracks ITC on purchases, unlocks GSTR-1, GSTR-3B, and NIC e-Invoice JSON exports.
  2. **Composition Scheme:** Requires GSTIN. Issues *Bill of Supply* with mandatory header `"Composition taxable person, not eligible to collect tax on supplies"`. Tax columns are hidden on sales invoices; tracks quarterly turnover.
  3. **Unregistered / Non-GST:** No GSTIN required. Issues clean *Retail Bill / Bill of Supply* without tax breakdown; hides GST filing modules while keeping full billing, Khata, stock, Voice, and OCR functionality.

### 4.2 Sales Billing & Invoicing
- **Document Types:** Tax Invoice, Bill of Supply, Estimate/Quotation (convertible to invoice), Credit Note (sales return), Debit Note.
- **GST Calculation Engine:**
  - Compares Business State Code vs. Customer Place of Supply (PoS) State Code:
    - **Intrastate** (`Business State == PoS`): Splits GST rate equally into **CGST (50%) + SGST (50%)**.
    - **Interstate** (`Business State != PoS`): Applies full rate as **IGST (100%)**.
  - Supports Indian GST slabs (`0%`, `0.1%`, `0.25%`, `3%`, `5%`, `12%`, `18%`, `28%`), optional GST Cess (`%` or fixed per unit), item-level discounts (`%` or flat `₹`), tax-inclusive vs. tax-exclusive unit pricing, round-off adjustment (nearest `₹1`), and Reverse Charge Mechanism (RCM) flag.
  - All monetary math uses integer **paise** (`1 ₹ = 100 paise`) internally to eliminate IEEE-754 floating-point drift.
- **Payment Settlement at Billing:** Supports Full Cash/UPI/Bank payment, Partial payment (remainder auto-posted to Customer Khata), or Full Credit (*Udhar*).
- **Invoice PDF & UPI QR Output:**
  - Generates clean A4 and A5 PDF invoices locally (works 100% offline) with bundled **Noto Sans**, **Noto Sans Devanagari**, and **Noto Sans Gujarati** fonts so mixed-script party/item names never render as boxes.
  - Embeds a scannable **Dynamic UPI QR Code** (`upi://pay?pa=<vpa>&pn=<shop>&am=<balance_due>&cu=INR&tn=<inv_no>`) when balance due > 0 and UPI VPA is configured.
  - Supports local system print preview, direct OS print, and Save as PDF.

### 4.3 Customer & Supplier Khata (Party Ledgers)
- **Unified Party Directory:** Manage Customers, Suppliers/Vendors, or Dual Parties (both customer & vendor) with phone, billing/shipping address, State Code, optional GSTIN, opening balance, and credit limit warning.
- **Khata Statement:** Chronological running balance view showing all invoices, purchase bills, payments received (*Jama*), payments made (*Udhar* / Payout), credit/debit notes, and opening balance.
- **Quick Entry:** Fast "Record Payment In / Payment Out" modal supporting Cash, UPI, Bank Transfer, Cheque, with optional invoice allocation (FIFO or manual bill-by-bill tagging) and reference notes.
- **Ageing & Outstanding Dashboard:** Highlights top receivables (*Lena Hai*), top payables (*Dena Hai*), and overdue buckets (0–30, 31–60, 60+ days).
- **Internal Double-Entry Integrity:** Every invoice, purchase bill, payment, and adjustment generates balanced, immutable double-entry postings behind the scenes. Edits/cancellations post reversing entries rather than destructively mutating history, ensuring auditability and conflict-free offline sync.

### 4.4 Purchase Orders & Purchase Bill Management
- **Purchase Orders (PO):** Create and print/export POs for suppliers with expected delivery date, ordered quantities, and agreed rates. Status lifecycle: `Draft -> Sent -> Partially Received -> Completed / Cancelled`.
- **PO to Purchase Bill Conversion:** One-click conversion of an open PO into a Purchase Bill, pre-populating supplier, items, HSN codes, and GST rates while allowing actual received quantities/prices to be adjusted.
- **Direct & OCR Purchase Bills:** Enter supplier bills manually or ingest them via the Handwritten/Printed OCR Queue.
- **Automatic Side Effects:** Saving a Purchase Bill automatically:
  1. Increments SKU stock quantities and updates weighted average / latest purchase cost.
  2. Credits the Supplier Khata (minus any immediate payment made).
  3. Records CGST/SGST/IGST paid as eligible **Input Tax Credit (ITC)** (with flag for ineligible/blocked ITC under Section 17(5) if applicable).

### 4.5 Inventory / Stock & Expenses
- **Item / SKU Catalog:** Name (supports English/Hindi/Gujarati), SKU/Item Code, HSN/SAC code (with built-in searchable Indian HSN/SAC reference list), primary unit (`PCS`, `KG`, `GM`, `LTR`, `BOX`, `DOZ`, `MTR`, `PKT`), default sale price, purchase price, GST rate, opening stock, and low-stock threshold.
- **Stock Ledger:** Tracks every stock movement (`SALE`, `PURCHASE`, `SALES_RETURN`, `PURCHASE_RETURN`, `MANUAL_ADJUSTMENT`) with timestamp and source document link.
- **Low-Stock Alerts:** Dashboard badge and filterable reorder list with quick "Create PO" action.
- **Expenses & Financial Summaries:**
  - Record shop overheads (Rent, Electricity, Staff Salary, Transport/Hamali, Packaging, Misc) with optional GST ITC flag.
  - **Daybook:** Chronological view of all financial activity for any selected date or range.
  - **Profit & Loss Summary:** Revenue (net of returns & GST) − Cost of Goods Sold (COGS) − Operating Expenses = Net Profit for any date range / FY.

### 4.6 Export-Only GST Compliance & Reporting
- **GSTR-1 Export (Outward Supplies):**
  - Auto-categorizes Regular GST sales into official GST tables: **B2B** (registered buyers with GSTIN), **B2CL** (interstate unregistered > ₹2.5L), **B2CS** (all other unregistered grouped by state & rate), **CDNR/CDNUR** (credit/debit notes), **EXP** (if applicable), **HSN-wise Summary**, and **Document Summary**.
  - Exports as **GST Portal-compliant JSON** and multi-sheet **Excel (.xlsx) / CSV** for CA review.
- **GSTR-3B Summary Export:**
  - Auto-computes Table 3.1 (Outward supplies & RCM liability), Table 3.2 (Inter-state supplies to unregistered/composition), Table 4 (Eligible ITC from Purchase Bills & Expenses, Net ITC), and Net Tax Payable (CGST/SGST/IGST).
  - Exports as **JSON**, **Excel (.xlsx)**, and **PDF summary**.
- **NIC e-Invoice JSON Export (Schema v1.1):**
  - For B2B / Credit Note / Debit Note documents, validates mandatory NIC fields (Seller/Buyer GSTIN, PIN codes, State codes, HSN, item totals, document date) and exports valid **NIC IRP Bulk Upload JSON (v1.1)** for manual upload to the e-Invoice portal.
  - Allows the user to manually paste/import back the generated **IRN**, **Ack No.**, **Ack Date**, and **Signed QR String** onto the invoice so the printed Tax Invoice displays the official IRN block.

### 4.7 Multilingual Voice Assistant (Hindi, Gujarati, Hinglish)
- **Activation:** Floating Action Button (FAB) in the bottom-right corner or global keyboard shortcut (`Ctrl+Space` / configurable push-to-talk).
- **Audio Capture & Multimodal Understanding:**
  - Records short push-to-talk audio clips in the desktop app and sends audio directly to the active multimodal AI provider (**Gemma 4 on Colab**, **Google AI Studio Free**, or **Google AI Studio Paid**), avoiding brittle text-only transcription errors on code-mixed Hinglish (*"Ramesh ke khate me 500 jama karo"*) and Gujarati (*"Aaj no total sale ketlo thayo?"*).
  - Displays live waveform state (`Listening -> Thinking -> Responding`) and native-script / Romanized transcript in an M3 Side Sheet.
- **Supported Intent Categories:**
  1. **Business Q&A (Read — Immediate Execution):** Daily/monthly sales totals, cash vs. credit split, party outstanding balance (*"Ramesh pe kitna udhar hai?"*), low-stock items, top selling items, GST liability estimate. Executes safe parameterized local SQLite read tools and speaks/displays the answer in the user's spoken language.
  2. **App Navigation (Navigate — Immediate Execution):** *"Sharmaji ka khata dekhao"*, *"Aaj ke bill dekhao"*, *"Purchase bills kholo"*, *"Low stock dikhao"*. Opens the exact route with filters pre-applied.
  3. **Financial Write Actions (Write — Mandatory Confirmation):** *"Ramesh ke khate me 500 jama karo"*, *"Patel Traders ko 2000 UPI kiya"*, *"Naya bill banao Sharma ji ke naam"*.
     - **Strict Safety Guardrail:** The AI **never** commits directly to the database. It returns a structured proposed action, which renders a high-contrast **M3 Confirmation Card** displaying:
       - Action type (e.g., *Customer Payment Received — Jama*)
       - Matched party (with disambiguation selector if multiple matches exist, e.g., *Ramesh Patel* vs. *Ramesh Verma*)
       - Amount (`₹500.00`), payment mode (defaults to Cash, editable), and date
       - Resulting new balance preview
     - The user confirms by clicking **Confirm & Save** (or pressing `Enter` / saying *"Haan, confirm karo"* when voice-confirm is enabled) or clicks **Cancel / Edit**.
- **Pluggable TTS Voice Replies:**
  - Speaks concise answers back in Hindi, Gujarati, or Hinglish.
  - Configurable TTS engines in Settings:
    1. **System / Web Speech API** (zero-config local/OS voices)
    2. **Google Cloud TTS** (optional BYOK high-quality Indian voices)
    3. **Maya Research TTS (Hosted on Google Colab)** — user supplies their Colab tunnel URL + optional auth token to synthesize expressive multilingual audio from Maya Research's TTS model.
  - Graceful fallback: If TTS fails or is muted, the text response still displays cleanly in the Voice Side Sheet.

### 4.8 Handwritten Invoice Digitization (OCR) & Batch Queue
- **Supported Documents:** Handwritten, semi-printed, or printed **Sales Bills** and **Purchase Bills** in English, Hindi, Gujarati, or mixed script.
- **Multi-Source Ingestion:**
  1. **Desktop File Picker & Drag-and-Drop:** Single or bulk select (JPG, PNG, WebP, HEIC, multi-page PDF).
  2. **USB Webcam Capture:** Live camera viewfinder inside Electron with capture & retake.
  3. **QR-Paired Mobile Web Uploader:** Desktop generates a time-limited QR code pointing to a lightweight mobile upload web page (served via local LAN server when on same Wi-Fi, or via Cloudflare Worker + ephemeral KV/D1 relay when on cellular/different network, saving directly to local desktop storage). Shopkeeper scans with phone camera, snaps 1–20 paper bills in rapid succession, and images stream directly into the desktop Batch Queue.
- **Batch Queue Processing:**
  - Persistent local SQLite queue with states: `QUEUED -> UPLOADING/PROCESSING -> NEEDS_REVIEW -> APPROVED/SAVED` (or `FAILED` with retry).
  - Configurable concurrency (default `1` for Colab Gemma 4, `2–3` for AI Studio Paid) with rate-limit backoff and automatic provider fallback when configured.
  - Images staged locally while offline automatically begin OCR processing once connectivity/provider is available.
- **Side-by-Side Review Workbench:**
  - **Left Pane:** Interactive image viewer with zoom, pan, 90° rotate, contrast boost, and multi-page switcher.
  - **Right Pane:** Structured form pre-filled by the AI extraction schema:
    - Document type toggle (`Sales Bill` / `Purchase Bill`), Bill No., Date, Party Name (fuzzy-matched against existing Khata parties with inline "Create New Party" button), GSTIN (if detected).
    - Line items table: Description, matched SKU (or one-click create), HSN, Qty, Unit, Rate, GST %, Line Total.
    - **Automated Sanity Checks:** Highlights low-confidence fields in amber, flags arithmetic mismatches (`Qty × Rate ≠ Line Total` or `Sum(Lines) + Tax ≠ Grand Total`) in red, and blocks save until math reconciles or user explicitly accepts a round-off difference.
  - **Batch Velocity:** "Save & Next" shortcut advances immediately to the next `NEEDS_REVIEW` bill in the queue.

### 4.9 AI Provider Management (BYOK + Ordered Fallback)
Users configure AI settings in **Settings -> AI & Voice** (Owner PIN required):
1. **Gemma 4 on Google Colab:** Base URL (e.g., `https://<tunnel>.trycloudflare.com` or ngrok URL), optional Bearer token, model identifier, custom timeout, and "Test Connection" latency check.
2. **Google AI Studio (Free Tier):** User API key, model selector (e.g., Gemini Flash family), local daily/minute quota tracker, and automatic fallback trigger on HTTP `429` / quota exhaustion.
3. **Google AI Studio (Paid API):** User API key, model selector (Flash for fast voice/OCR, Pro option for difficult handwritten bills), concurrency limit.
- **Routing Policy:** Users can define an ordered fallback chain (e.g., `1. Colab Gemma 4 -> 2. AI Studio Free -> 3. AI Studio Paid`) and optionally override preferred provider per capability (**Voice Assistant** vs. **Batch OCR**).
- **Security:** All API keys and Colab tokens are encrypted at rest via OS keychain (`Electron safeStorage`) and never exposed to the React renderer process.

### 4.10 Local Role PINs & Multi-Device Cloudflare Sync
- **Local Role PINs (No Cloud Latency at Counter):**
  - **Owner Mode (4–6 digit PIN):** Unrestricted access to all modules, P&L, GST exports, AI keys, sync settings, stock adjustments, and deleting/voiding entries.
  - **Staff Mode (4–6 digit PIN):** Can create sales bills, record customer receipts, scan/upload OCR bills, and view stock levels. Cannot view Owner P&L, edit/void historical entries, modify GST settings, or view/change AI keys.
  - Quick role switch in the top app bar (`Ctrl+L` to lock/switch).
- **Cloudflare Sync:**
  - Sign in with Email/Password or Google OAuth to bind the local workspace to a Cloudflare account.
  - Background delta sync pushes local relational changes to **Cloudflare D1** when online. Original bill images and generated PDFs are stored in **local desktop storage** (`LocalBlobStore` fallback while **Cloudflare R2** is on hold, with a pluggable adapter ready for future R2 activation).
  - Non-intrusive sync status indicator in the Navigation Rail (`Synced • 2m ago`, `Syncing...`, `Offline — 4 pending changes`).

---

## 5. UX & Design Guidelines (Google Material 3)

Axiom AI strictly implements **Google Material 3 (M3)** adapted for high-density desktop accounting workflows:

- **Color System (Dynamic Tonal Palette):** Seeded via `@material/material-color-utilities` from the official Axiom AI brand colors found in `logos/axiom_favicon_navyblue.svg`:
  - **Primary Brand Seed:** Axiom Navy (`#0A215C`) paired with Accent Blue (`#4F96F7`).
  - Uses M3 tonal surface elevation (`surface`, `surfaceContainerLowest` -> `surfaceContainerHighest`) rather than heavy drop shadows to separate navigation, cards, and modals.
  - Semantic Indian accounting status tokens: **Receivable / Jama (Green)**, **Payable / Udhar (Red/Coral)**, **Low Confidence / Pending Sync (Amber)**.
  - Full **Light Mode** (default for bright retail counters) and **Dark Mode** support.
- **Navigation Architecture:**
  - Persistent left **M3 Navigation Rail** (expandable to Navigation Drawer) with core destinations: *Dashboard*, *Billing*, *Parties (Khata)*, *Purchases*, *Inventory*, *OCR Queue* (with badge count), *GST & Reports*, and *Settings*.
  - Persistent **M3 Extended/Standard FAB** for Voice Assistant (`Ctrl+Space`) + secondary quick-action for *New Invoice* (`Ctrl+N`).
  - Contextual **M3 Side Sheets** for Voice Assistant conversation/confirmation and quick Party Khata preview without losing current billing screen state.
- **Typography & Locale Formatting:**
  - UI Typeface: `Roboto` / `Inter` + bundled `Noto Sans Devanagari` & `Noto Sans Gujarati` fallbacks.
  - Strict `font-variant-numeric: tabular-nums` on every currency, quantity, GST, and balance column.
  - Indian numbering system (`₹12,34,567.89`), `DD/MM/YYYY` dates, and keyboard-first counter entry (`Tab`, `Enter`, `F2` Save, `Ctrl+P` Print).

---

## 6. Non-Functional Requirements (NFRs)

| Category | Target Requirement |
| :--- | :--- |
| **Offline Reliability** | 100% of core billing, Khata, stock, purchase, PDF/UPI QR, and local OCR queuing must work indefinitely with zero internet connectivity. |
| **Performance** | Cold start < 2.5s on mid-range Windows 10/11 PC (8 GB RAM, SSD); invoice save + SQLite ledger commit < 50ms; party/item autocomplete < 30ms across 10,000+ SKUs. |
| **Financial Accuracy** | Zero floating-point rounding drift (integer paise storage); immutable double-entry ledger invariant checked on every commit (`SUM(debit) == SUM(credit)`). |
| **Data Durability & Sync** | SQLite WAL mode with periodic local snapshots; idempotent Cloudflare D1 delta sync; zero data loss on abrupt power cuts (common in Indian retail shops). |
| **Security & Privacy** | Renderer has `contextIsolation: true`, `nodeIntegration: false`; AI keys & auth tokens stored via `Electron safeStorage`; TLS 1.3 for all Cloudflare/AI calls; local DB backup export encrypted or user-controlled. |
| **AI Latency & Resilience** | Voice read-query end-to-end < 3.5s on AI Studio; automatic retry with exponential backoff and ordered fallback across the 3 AI providers; graceful degradation when offline (non-AI features unaffected). |

---

## 7. Phased Release Roadmap (v1.0)

### Milestone 1: Core Desktop, M3 UI, Billing, Khata & Inventory
- Electron + React + TypeScript + Vite shell with M3 design system (`@material/material-color-utilities` + Tailwind + Radix UI) and Axiom brand theme.
- Local SQLite database with Drizzle ORM and immutable internal double-entry ledger engine.
- Business setup & Taxpayer Regimes (Regular GST, Composition, Unregistered).
- Item/SKU catalog with HSN/SAC, stock ledger, and low-stock alerts.
- Customer & Supplier Khata with running balances and payment recording.
- Sales Billing (Tax Invoice / Bill of Supply, CGST/SGST/IGST math), A4/A5 offline PDF generation with Devanagari/Gujarati fonts, and dynamic UPI QR codes.

### Milestone 2: Purchases, Expenses, GST Exports, PINs & Cloudflare Sync
- Purchase Orders, PO-to-Purchase-Bill conversion, ITC tracking, Expenses, Daybook, and P&L summary.
- Export-only GST Compliance suite: GSTR-1 (JSON/Excel/CSV), GSTR-3B (JSON/Excel/PDF), and NIC e-Invoice JSON v1.1 + manual IRN recording.
- Local Owner/Staff PIN locking and role-scoped permissions.
- Cloudflare Workers API + Cloudflare D1 + KV deployment (with `LocalBlobStore` fallback while R2 is on hold), Email/Google authentication, and bidirectional offline-first HLC/outbox delta sync.

### Milestone 3: AI Providers, Multilingual Voice Assistant & Batch OCR Workbench
- Electron Main-process AI Gateway with BYOK encrypted storage (`safeStorage`) and ordered fallback chain across: (1) Colab Gemma 4, (2) Google AI Studio Free Tier, (3) Google AI Studio Paid APIs.
- Multilingual Voice Assistant (Hindi, Gujarati, Hinglish): native multimodal audio-in, local SQLite read tools, navigation router, mandatory M3 write-confirmation cards, and pluggable TTS (Web Speech, Cloud TTS, and **Maya Research TTS on Google Colab**).
- Handwritten OCR engine for Sales & Purchase bills, persistent Batch OCR Queue, side-by-side image/form review workbench with math/confidence validation.
- Multi-source bill ingestion: drag-drop, USB webcam capture, and QR-paired mobile web uploader (LAN + Cloudflare Worker KV/D1 ephemeral relay into local storage).

---

## 8. Success Metrics (v1.0)

- **Billing Speed:** Create and print a 5-item GST invoice with UPI QR in < 25 seconds offline.
- **Voice Utility:** > 90% intent & entity accuracy on Hindi, Gujarati, and Hinglish shop commands; 0% unconfirmed financial mutations.
- **OCR Time Savings:** > 70% reduction in data-entry time per handwritten bill compared to manual typing, with 100% arithmetic verification before ledger commit.
- **Sync Integrity:** Zero ledger balance discrepancies after concurrent offline edits across 2 synced devices.
