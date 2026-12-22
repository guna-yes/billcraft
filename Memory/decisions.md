# Billcraft — Project Plan & Architecture Log

**Status:** Phases 1–5 implemented & verified (package distribution, production Worker config, and per-client provisioning CLI ready)  
**Target Directory:** `/Users/guna/Documents/Personal/Projects/billcraft/`  
**Full Specs (Conversation Artifacts):**
- Implementation Plan: `/Users/guna/.gemini/antigravity/brain/398c9a51-dbf0-4a94-90d0-70c7c8be08c4/implementation_plan.md`
- Data Model: `/Users/guna/.gemini/antigravity/brain/398c9a51-dbf0-4a94-90d0-70c7c8be08c4/data_model.md`

---

## Core Decisions
1. **Architecture (Adapter-Ready Monorepo):**
   - `@guna-yes/billcraft-core` — Pure TypeScript (types, Zod schemas, decimal math/tax helpers, state machine guards, `BillcraftRepository` interface).
   - `@guna-yes/billcraft-backend` — Runtime-agnostic Hono router + service layer.
   - `@guna-yes/billcraft-adapter-d1` — Cloudflare D1 (SQLite) repository + SQL migrations (first v1 driver; Postgres adapter can be added later).
   - `apps/worker-api` (`@guna-yes/billcraft-worker-api`) — Cloudflare Worker entrypoint (`wrangler.jsonc`, with `env.production` block).
   - `@guna-yes/billcraft-ui` (Phase 4) — Framework-agnostic **Lit** Web Components (`<billcraft-app>`, `<billcraft-public-view>`) + `BillcraftClient` SDK + `jsPDF`/`qrcode` PDF generator + self-contained Vite library bundle (`dist/billcraft-ui.js`, `dist/billcraft-client.js`) + local Vite preview (`packages/ui/demo/`), published to GitHub Packages and integrated into `CRK Project/crk-admin` (`app-billcraft-panel`).
2. **Package Distribution & GitHub Packages (`npm.pkg.github.com`):**
   - Packages are scoped under `@guna-yes/*` (`publishConfig.registry = https://npm.pkg.github.com`, `files` allowlists including `migrations/` on `adapter-d1`).
   - `.github/workflows/publish.yml` runs `npm ci` → `npm run build` → `npm run typecheck` → `npm test` → `npm run publish:gh` on `v*` tags (build runs before typecheck because `dist/` is gitignored).
   - Consumer apps (e.g. `crk-admin`) configure `.npmrc` with `@guna-yes:registry=https://npm.pkg.github.com` and `//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}` (classic PAT with `read:packages` stored outside git).
3. **Deployment / Tenancy Model:**
   - **Option B (Separate D1 DB per client project)** for clean isolation and easy client handoff.
   - **Phase 5 Provisioning (`scripts/provision-instance.mjs`):** Generates `instances/<slug>/wrangler.jsonc` + `.env.client` (gitignored) and with `--deploy` creates the D1 DB, auto-confirms remote migrations (`--remote`), uploads `API_KEY` secret, and deploys the Worker (requires `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in non-interactive shells, or active `wrangler login`).
   - **Optional Auth (`apps/worker-api`):** `API_KEY` env secret protects admin routes via `Authorization: Bearer <token>` or `X-Billcraft-Key`; `/health` and `/public/*` remain open.
4. **Data Model Conventions:**
   - Plain, familiar column names (`purchase_price`, `sell_price`, `tax_rate`, `unit_price`, `line_total`, `discount_amount`, `subtotal`, `tax_amount`, `total_amount`, `amount`, `code`).
   - Separate `quote_terms_and_conditions` and `bill_terms_and_conditions` (plus fallback `terms_and_conditions`), `bank_details_json`, `logo_url`, `owner_name`, `owner_signature_url`, and `layout_config_json` live in `inventory_config`.
   - **Categories + Items:** `categories` (with optional `parent_id` subcategories) and `items` linked via `category_id`. Line-item editors provide per-row optional Category filtering + Item `<datalist>` autocomplete or custom text.
   - **Optional Stock Tracking:** `enable_stock_tracking` (default `0`) and `allow_negative_stock` (default `1`) in `inventory_config`, plus `track_stock` (default `0`) on `items`. Adding stock is optional; `stock_movements` is only recorded when tracking is enabled or stock is manually adjusted.
5. **Quote → Payment → Bill Rules:**
   - **All Quotes (including `converted`) and Draft Bills are editable by admin** (Bills lock once finalized). Only `draft` quotes without recorded payments can be deleted (`DELETE /quotes/:id`).
   - **Multiple Discount Rows:** Quotes and Draft Bills support multiple discount rows (`discounts_json`, each `flat` or `percent` of subtotal), summed into `discount_amount` and carried over on Quote → Bill conversion.
   - **Payment-First Flow (`require_payment_before_bill = 1`):**
     - Quotes show UPI QR code + bank details + shareable link (`GET /public/quotes/:token`) with customer **Accept Quote** action and 1-click **Clone Quote**.
     - **Token / Advance Payments** recorded against Quotes in the unified `payments` table (`amount` mandatory; `payment_method`, `transaction_ref`, `notes` optional) and carried over on Quote → Bill conversion.
     - **Bill Finalization** requires `paid_amount` (mandatory) + optional `payment_method`, `transaction_ref`, `notes`. **Partial payments are allowed** (`total_paid > 0`), with `balance_due` tracked.
     - **Payments never exceed the total:** token payments, bill payments, and finalize return `422 OVERPAYMENT` above the balance (paying exactly the total is allowed). A quote or draft bill total cannot be edited below what is already paid.
     - **Bill numbers are gap-free:** `bill_number` is assigned inside the finalize batch, so a failed or repeated finalize uses no number. Quote numbers may have gaps.
     - **Discard (API/DB value `void`):** the UI says "Discard" and asks for confirmation. The bill keeps its number, stock is returned, the source quote reopens as `accepted` with its token payments, and direct bill payments stay on the discarded bill (refund manually).
     - **Clone Quote** is issued today and keeps the original validity period. A date-only `valid_until` is valid through the end of that day.
     - **Customer GSTIN is not collected in the UI** (GSTIN is a business-level setting). Existing snapshot details (`address`, `email`, `taxId`), line descriptions, and custom attributes are preserved on edit.
     - **Final Bill Breakdown** returns chronological `payments` showing when and how much token/bill amount was paid (including dates).
6. **Layouts, PDF & Dashboard Summary:**
   - **3 Selectable Templates (`classic`, `modern`, `compact`):** Configurable independently for Quotes & Bills in Settings with `accentColor`, client-side resized Business Icon (`logo_url`), optional Owner Name & Digital Signature (`owner_name`, `owner_signature_url`), section toggles, and live **Show Preview** modal + Sample PDF download.
   - **No server-side PDF storage:** JSON data is stored in D1; PDFs (with UPI QR, payment date breakdown, bank details, and authorized signatory) are rendered on demand client-side (`jsPDF` + `qrcode`) and shared via Web Share / Capacitor `@capacitor/share`.
   - **Pagination & Filters:** `GET /quotes`, `GET /bills`, `GET /items`, and `GET /customers` return `PaginatedResult<T>` (`{ items, total, page, limit, totalPages }`) with SQL `LIMIT/OFFSET` + `search` / `status` / `categoryId` / `from` / `to` filters. Categories remain unpaginated (small list needed for dropdowns).
   - **Mobile-First UX:** Zero-overflow responsive layout (`3×2` tab grid on mobile, `r-table` stacked key-value cards with `data-label`, `.editor-line-card` stacked line items, and grouped `.btn-group` + `.danger-soft` action buttons).
   - **Native Summary (`GET /summary?from=&to=`):** Date-range filtered KPIs for Quotes (conversion rate), Bills (collected, receivables computed per active bill, daily/monthly trend), Inventory (SKUs, stock valuation, low-stock, category breakdown), and Customers. Dashboard UI renders date presets, clickable KPI cards with inline drill-downs, SVG Pie/Donut charts, and Monthly Progress Bar chart.

---

## Phased Roadmap
- **Phase 1:** `@billcraft/core` + Vitest unit tests
- **Phase 2:** `@billcraft/backend` + `@billcraft/adapter-d1` + integration tests
- **Phase 3:** `apps/worker-api` + local D1 verification
- **Phase 4:** `@billcraft/ui` (Web Components) + client-side PDF/UPI QR + `crk-admin` integration
- **Phase 5:** Super Admin provisioning CLI (`scripts/provision-instance.mjs`) + distribution-ready package manifests (`files`, `migrations`, `pack:all`) + `apps/worker-api` production `wrangler.jsonc` env
- **Quality & Testing Gate (Ongoing SDLC Rule):** Every money, tax, discount, stock, state-machine, concurrency, and auth rule must have comprehensive unit + integration tests covering edge cases and failure paths, running in CI on every push.
