# Billcraft — Complete Implementation Plan

A modular, adapter-ready **Inventory, Quotation, Billing & Payment** toolkit built for Tier 2/3 SMBs, designed to plug into any frontend (Angular/`crk-admin`, React, Next.js, plain HTML) and provision isolated per-project databases on **Cloudflare Workers + D1**.

---

## 1. Monorepo Structure (`/Users/guna/Documents/Personal/Projects/billcraft/`)

```text
billcraft/
├── package.json                 # npm workspaces
├── tsconfig.base.json
├── packages/
│   ├── core/                    # @guna-yes/billcraft-core — Pure TS (types, Zod schemas, math, state rules, Repo interface)
│   ├── backend/                 # @guna-yes/billcraft-backend — Runtime-agnostic Hono router + service layer
│   ├── adapter-d1/              # @guna-yes/billcraft-adapter-d1 — Cloudflare D1 repository + SQL migrations
│   └── ui/                      # @guna-yes/billcraft-ui (Phase 4) — Web Components + client-side PDF/UPI QR + SDK
├── apps/
│   └── worker-api/              # Cloudflare Worker entrypoint (wrangler.jsonc)
└── scripts/
    └── provision-instance.mjs   # (Phase 5) Super Admin CLI to create a new D1 DB, migrate, set API_KEY, and deploy
```

> [!NOTE]
> **Adapter Portability:** `@billcraft/backend` depends only on the `BillcraftRepository` interface in `@billcraft/core`. Adding Postgres (`@billcraft/adapter-pg`) later requires zero changes to core business rules or the frontend.

---

## 2. Database Schema (Cloudflare D1 / SQLite)

All money values use standard decimal numbers (`REAL`, rounded to 2 decimal places in `@billcraft/core`, e.g., `100.50`) and tax rates use standard percentages (`18` = `18%`).

| Table | Key Columns & Purpose |
| :--- | :--- |
| **`inventory_config`** | Single-row admin settings: `business_name`, `business_address`, `business_phone`, `business_tax_id`, `logo_url`, `currency`, `quote_prefix`, `bill_prefix`, `tax_mode` (`none \| flat \| gst`), `require_payment_before_bill` (`1` by default), `enable_stock_tracking` (`0` by default — optional), `allow_negative_stock` (`1` by default), `upi_id`, `upi_payee_name`, `bank_details_json`, `custom_fields_json`, `units_json`, `terms_and_conditions`. |
| **`categories`** | `id`, `name`, `description`, `parent_id` (nullable self-FK for subcategories), `sort_order`, `is_active`, `created_at`, `updated_at`. |
| **`items`** | `id`, `category_id` (nullable FK), `code`, `name`, `description`, `unit`, `purchase_price`, `sell_price`, `tax_rate`, `track_stock` (`0` by default — optional), `stock_qty`, `low_stock_threshold`, `custom_attributes_json`, `is_active`, `created_at`, `updated_at`. |
| **`customers`** | `id`, `name`, `phone`, `email`, `tax_id`, `address`, `notes`, `created_at`, `updated_at`. |
| **`quotes`** | `id`, `quote_number`, `customer_id` (nullable FK), `customer_snapshot_json`, `status` (`draft \| sent \| accepted \| converted \| rejected \| expired`), `discount_amount`, `subtotal`, `tax_amount`, `total_amount`, `share_token`, `issued_at`, `valid_until`, `notes`, `custom_fields_json`, `created_at`, `updated_at`. |
| **`quote_items`** | `id`, `quote_id`, `item_id` (nullable FK), `sort_order`, `name`, `description`, `unit`, `qty`, `unit_price`, `tax_rate`, `line_total`, `custom_attributes_json`. |
| **`bills`** | `id`, `bill_number` (assigned on finalize), `source_quote_id` (nullable FK), `customer_id` (nullable FK), `customer_snapshot_json`, `status` (`draft \| finalized \| partially_paid \| paid \| void`), `discount_amount`, `subtotal`, `tax_amount`, `total_amount`, `share_token`, `issued_at`, `finalized_at`, `notes`, `custom_fields_json`, `created_at`, `updated_at`. |
| **`bill_items`** | Same snapshotted structure as `quote_items` (editable by admin while bill is `draft`; locked once finalized). |
| **`payments`** | Unified ledger: `id`, `quote_id` (nullable), `bill_id` (nullable), `amount` **(mandatory)**, `payment_method` *(optional: `cash \| upi \| bank_transfer \| card \| other`)*, `transaction_ref` *(optional)*, `notes` *(optional)*, `is_token_advance` (`0 \| 1`), `paid_at`, `created_at`. |
| **`stock_movements`** | Optional audit ledger (only recorded when stock tracking is enabled or stock is manually adjusted): `id`, `item_id`, `delta_qty`, `reason` (`restock \| bill_finalize \| bill_void \| adjustment`), `ref_id`, `note`, `created_at`. |
| **`doc_sequences`** | `doc_type` (`quote \| bill`), `next_number` (atomic sequential numbering per instance). |

---

## 3. Core Business Rules & Workflows

1. **Admin Configurability:**
   * Admin configures custom item attributes (`key`, `label`, `type: text | number | select`, `required`), units, tax rules, document prefixes, UPI ID, bank details, `terms_and_conditions`, `require_payment_before_bill`, and `enable_stock_tracking`.
2. **Inventory & Categories (Optional Stock Tracking):**
   * Items belong to categories (with optional subcategories).
   * Adding initial stock (`stock_qty`) is **optional** (`track_stock = 0` by default). Stock movements are only recorded when stock tracking is enabled or when stock is manually adjusted.
3. **Quotes (Editable + No Stock Deduction):**
   * Creating/editing a Quote does **not** deduct stock (returns a live low-stock warning only if `track_stock = 1` and `qty > stock_qty`).
   * **All fields editable by admin** (item names, prices, taxes, quantities, custom attributes, discounts, customer info, dates, notes).
   * **1-Click Clone (`POST /quotes/:id/duplicate`):** Copies a quote into a new `draft` for fast revisions.
   * **Shareable Link (`GET /public/quotes/:token`):** Customer opens `/q/:token` on mobile, downloads the PDF, and can **Accept** (`POST /public/quotes/:token/accept`, body `{ name, version }`) or **Decline** (`POST /public/quotes/:token/decline`, body `{ name?, reason?, version }`).
   * **Token / Advance Payments (`POST /quotes/:id/payments`):** Records token amounts with `amount` (mandatory) + optional `payment_method`, `transaction_ref`, `notes`, and `paid_at`. Quote view/PDF shows `Total`, `Token Paid`, and `Balance Due` (with UPI QR pre-filled for the remaining balance).
4. **Quote → Bill Conversion (`POST /quotes/:id/convert`):**
   * Allowed when Quote is `draft | sent | accepted`.
   * Creates a `draft` Bill copying all snapshotted line items, sets `source_quote_id`, links existing quote token `payments` to the new Bill (`bill_id`), and marks Quote `converted`.
   * While the Bill is `draft`, **all fields remain editable by the admin**.
5. **Bill Finalization (`POST /bills/:id/finalize`):**
   * Payload requires **`paid_amount` (mandatory)** + optional **`payment_method`**, **`transaction_ref`**, **`notes`**, and `paid_at`.
   * If `require_payment_before_bill` is enabled, total paid (`token_payments + paid_amount`) must be `> 0` (partial payments are allowed; `balance_due` stays tracked and clearly displayed).
   * Executes atomically via D1 `db.batch()`:
     1. Assigns `bill_number` from `doc_sequences`.
     2. If `enable_stock_tracking` is on and `item.track_stock = 1`, deducts `items.stock_qty` and inserts `stock_movements` rows (`bill_finalize`)—checking `stock_qty >= qty` only if `allow_negative_stock = 0`.
     3. Records the new payment (if `paid_amount > 0`).
     4. Sets Bill status to `paid` (if `balance_due === 0`) or `partially_paid`.
6. **Final Bill Payment Breakdown & Voiding:**
   * `GET /bills/:id` returns the full chronological `payments` array (showing **when** and **how much** token/bill amount was paid, including dates, method, and transaction ref) plus `token_paid`, `bill_paid`, `total_paid`, and `balance_due`.
   * `POST /bills/:id/void` (shown as **Discard** in the UI) reverses recorded stock movements and reopens the source quote with its token payments.
7. **Dashboard Summary (`GET /summary?from=&to=`):**
   * Date-range filtered summary returning:
     * **Quotes:** Count, total value, status breakdown, Quote → Bill conversion rate (%).
     * **Bills & Payments:** Total billed, total collected (split by token vs. bill payments), outstanding receivables, daily revenue trend.
     * **Inventory:** Total SKUs, total stock valuation, low-stock items list, and category-wise stock & sales breakdown.
     * **Customers:** Top customers & outstanding balances.

---

## 4. API Endpoints (`@billcraft/backend`)

* **Config:** `GET /config`, `PUT /config`
* **Categories:** `GET /categories`, `POST /categories`, `PATCH /categories/:id`, `DELETE /categories/:id`
* **Items:** `GET /items` *(paginated + `search`, `categoryId`, `activeOnly`)*, `POST /items`, `PATCH /items/:id`, `POST /items/:id/adjust-stock`, `GET /items/:id/movements`
* **Customers:** `GET /customers` *(paginated + `search`)*, `POST /customers`, `PATCH /customers/:id`, `GET /customers/:id/ledger`
* **Quotes:** `GET /quotes` *(paginated + `search`, `status`, `from`, `to`)*, `GET /quotes/:id`, `POST /quotes`, `PATCH /quotes/:id`, `DELETE /quotes/:id`, `POST /quotes/:id/duplicate`, `POST /quotes/:id/send`, `POST /quotes/:id/payments`, `POST /quotes/:id/convert`
* **Bills:** `GET /bills` *(paginated + `search`, `status`, `from`, `to`)*, `GET /bills/:id`, `POST /bills`, `PATCH /bills/:id`, `POST /bills/:id/finalize`, `POST /bills/:id/payments`, `POST /bills/:id/void`
* **Summary:** `GET /summary?from=&to=`
* **Public Share:** `GET /public/quotes/:token`, `POST /public/quotes/:token/accept`, `POST /public/quotes/:token/decline`, `GET /public/bills/:token`
* **Customer Pages (`apps/worker-api` only):** `GET /q/:token`, `GET /b/:token`, `GET /customer-assets/:file`

---

## 5. Local Run & Debug

- Run from the repo root (Node 24): `dev:api` (8787, debugger 9230, local D1), `dev:ui` (5175), `prod:ui` and `prod:logs` (**live** `crk-homes`). VS Code entries are in `.vscode/launch.json`; `ALL: DEV` / `ALL: PROD` are in `Personal Projects.code-workspace`.
- `dev:api` and `dev:ui` alias the packages to `src/`, so no rebuild is needed. Vitest still uses `dist/`: run `npm run build` before testing package changes.
- `crk-admin` installs the published `@guna-yes/billcraft-ui`, so UI changes reach it only after a release and a version bump.

---

## 6. Phased Execution & Verification Plan

| Phase | Scope | Verification |
| :--- | :--- | :--- |
| **Phase 1: `@billcraft/core`** | Types, Zod schemas, decimal math/tax helpers, state machine guards, `BillcraftRepository` interface. | Vitest unit tests for all calculations, rounding, and state transitions. |
| **Phase 2: `@billcraft/backend` & `@billcraft/adapter-d1`** | SQL migrations (`0001_init.sql`), atomic `db.batch()` D1 adapter, Hono routes, `GET /summary`, payment & token carry-over logic. | Vitest integration tests against local SQLite/Miniflare D1 covering quote→token→bill→finalize→void & optional stock tracking. |
| **Phase 3: `apps/worker-api`** | `wrangler.jsonc` Worker app, local D1 migrations, and API smoke tests. | Local `wrangler dev` + `curl`/test suite against a live local D1 database. |
| **Phase 4: `@billcraft/ui` & PDF/Sharing** | Framework-agnostic Web Components (`<billcraft-app>`), `@billcraft/client` SDK, client-side PDF (`pdf-lib`/`jsPDF`) with UPI QR + payment date breakdown, Capacitor `@capacitor/share` guide for `crk-admin`. | Build check + test harness in browser + integration check with `crk-admin` (Angular). |
| **Phase 5: Super Admin Provisioning & Packaging** | `scripts/provision-instance.mjs` CLI to spin up an isolated D1 DB, migrate, set `API_KEY`, and deploy; `@guna-yes/billcraft-*` GitHub Packages publishing via `.github/workflows/publish.yml`. | Dry-run provisioning + GitHub Actions `v0.1.0` publish verified (`@guna-yes/billcraft-ui@0.1.0` consumed in `crk-admin`). |
