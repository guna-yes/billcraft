# Billcraft — Complete Data Model & Column Definitions

All money columns use standard decimal numbers (`REAL`, rounded to 2 decimal places in `@billcraft/core`, e.g., `100.50`) and tax rates use standard percentages (e.g., `18` = `18%`).

---

## 1. `inventory_config` (Single-Row Instance Settings)
Stores admin-configurable rules, branding, custom item fields, terms, and payment details.

| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | Fixed `'default'` for single-instance config. |
| `business_name` | `TEXT` | `NOT NULL` | Display name shown on Quotes, Bills, and PDFs. |
| `business_address` | `TEXT` | `DEFAULT ''` | Business address printed on documents. |
| `business_phone` | `TEXT` | `DEFAULT ''` | Contact phone printed on documents. |
| `business_tax_id` | `TEXT` | `DEFAULT ''` | GSTIN / VAT / Tax registration number. |
| `logo_url` | `TEXT` | `DEFAULT ''` | Optional logo URL/data URI for PDF header. |
| `owner_name` | `TEXT` | `NOT NULL DEFAULT ''` | Optional owner / authorized signatory name. |
| `owner_signature_url` | `TEXT` | `NOT NULL DEFAULT ''` | Optional digital signature image data URI. |
| `currency` | `TEXT` | `NOT NULL DEFAULT 'INR'` | ISO currency code (`INR`, `USD`, `SAR`, etc.). |
| `quote_prefix` | `TEXT` | `NOT NULL DEFAULT 'QT-'` | Prefix for generated quote numbers (`QT-0001`). |
| `bill_prefix` | `TEXT` | `NOT NULL DEFAULT 'INV-'` | Prefix for generated bill numbers (`INV-0001`). |
| `tax_mode` | `TEXT` | `NOT NULL DEFAULT 'flat'` | `'none' \| 'flat' \| 'gst'` tax calculation mode. |
| `require_payment_before_bill` | `INTEGER` | `NOT NULL DEFAULT 1` | `1` = must have `total_paid > 0` to finalize bill; `0` = allow credit billing. |
| `enable_stock_tracking` | `INTEGER` | `NOT NULL DEFAULT 0` | `0` = stock optional/not enforced (default); `1` = track & deduct stock for tracked items. |
| `allow_negative_stock` | `INTEGER` | `NOT NULL DEFAULT 1` | `1` = never block billing even if `stock_qty` is `0`; `0` = block when stock is insufficient. |
| `upi_id` | `TEXT` | `DEFAULT ''` | Merchant UPI ID for dynamic QR codes on Quotes. |
| `upi_payee_name` | `TEXT` | `DEFAULT ''` | Payee name encoded in UPI QR (`pn=`). |
| `bank_details_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | JSON: `{ bankName, accountHolder, accountNumber, ifsc, branch }`. |
| `custom_fields_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON array of admin-defined item fields: `[{ key, label, type, options?, required }]`. |
| `units_json` | `TEXT` | `NOT NULL DEFAULT '["pcs","kg","box","sqft"]'` | JSON array of allowed item units. |
| `terms_and_conditions` | `TEXT` | `DEFAULT ''` | Default/fallback Terms & conditions. |
| `quote_terms_and_conditions` | `TEXT` | `NOT NULL DEFAULT ''` | Terms & conditions printed on Quotes and Quote PDFs. |
| `bill_terms_and_conditions` | `TEXT` | `NOT NULL DEFAULT ''` | Terms & conditions printed on Bills and Bill PDFs. |
| `layout_config_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | JSON layout settings: `{ quoteTemplate, billTemplate, accentColor, showLogo, showTaxColumn, showUpiQr, showBankDetails, showPaymentHistory, showSignature }`. Template values are listed in `DOCUMENT_LAYOUT_TEMPLATES`; never rename or remove one, because client databases store them. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp of last config update. |

---

## 2. `categories`
Groups inventory items (with optional parent-child subcategories).

| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `name` | `TEXT` | `NOT NULL UNIQUE` | Category display name (e.g., `"Sofas"`). |
| `description` | `TEXT` | `DEFAULT ''` | Optional category description. |
| `parent_id` | `TEXT` | `REFERENCES categories(id)` | Optional parent category ID for subcategories. |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Display ordering in UI. |
| `is_active` | `INTEGER` | `NOT NULL DEFAULT 1` | `1` = active, `0` = archived/hidden. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 creation timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 last update timestamp. |

---

## 3. `items`
Product/service catalog. Adding stock is **optional** (`track_stock = 0` by default).

| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `category_id` | `TEXT` | `REFERENCES categories(id)` | Optional category link. |
| `code` | `TEXT` | `UNIQUE` | Optional item code / SKU / barcode. |
| `name` | `TEXT` | `NOT NULL` | Item name. |
| `description` | `TEXT` | `DEFAULT ''` | Default item description. |
| `unit` | `TEXT` | `NOT NULL DEFAULT 'pcs'` | Unit of measure (`pcs`, `kg`, `sqft`, etc.). |
| `purchase_price` | `REAL` | `NOT NULL DEFAULT 0` | Cost price per unit (optional, used for stock valuation). |
| `sell_price` | `REAL` | `NOT NULL DEFAULT 0` | Default selling price per unit. |
| `tax_rate` | `REAL` | `NOT NULL DEFAULT 0` | Default tax percentage (e.g., `18` = `18%`). |
| `track_stock` | `INTEGER` | `NOT NULL DEFAULT 0` | `0` = no stock tracking required; `1` = track & deduct `stock_qty`. |
| `stock_qty` | `REAL` | `NOT NULL DEFAULT 0` | Optional current on-hand quantity. |
| `low_stock_threshold` | `REAL` | `NOT NULL DEFAULT 0` | Triggers low-stock alert when `track_stock = 1` and `stock_qty <= threshold`. |
| `custom_attributes_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | JSON map matching admin `custom_fields_json` (e.g., `{"material":"Teak"}`). |
| `is_active` | `INTEGER` | `NOT NULL DEFAULT 1` | `1` = active, `0` = archived. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 creation timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 last update timestamp. |

---

## 4. `customers`
Customer/party directory for fast selection, tax IDs, and receivable tracking.

| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `name` | `TEXT` | `NOT NULL` | Customer or company name. |
| `phone` | `TEXT` | `DEFAULT ''` | Phone / WhatsApp number. |
| `email` | `TEXT` | `DEFAULT ''` | Optional email address. |
| `tax_id` | `TEXT` | `DEFAULT ''` | Customer GSTIN / VAT number. |
| `address` | `TEXT` | `DEFAULT ''` | Billing/shipping address. |
| `notes` | `TEXT` | `DEFAULT ''` | Internal notes about the customer. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 creation timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 last update timestamp. |

---

## 5. `quotes` & `quote_items`
All fields are editable by the admin. Quotes do **not** deduct stock.

### `quotes`
| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `quote_number` | `TEXT` | `NOT NULL UNIQUE` | Sequential number (e.g., `QT-0001`). |
| `customer_id` | `TEXT` | `REFERENCES customers(id)` | Optional link to `customers`. |
| `customer_snapshot_json` | `TEXT` | `NOT NULL` | Snapshotted `{ name, phone, email, taxId, address }`. |
| `status` | `TEXT` | `NOT NULL DEFAULT 'draft'` | `'draft' \| 'sent' \| 'accepted' \| 'converted' \| 'rejected' \| 'expired'`. |
| `discount_amount` | `REAL` | `NOT NULL DEFAULT 0` | Total document-level discount amount (sum of `discounts_json` or manual override). |
| `discounts_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON array of discount rows: `[{ id, label, type: 'flat' \| 'percent', value, amount }]`. |
| `subtotal` | `REAL` | `NOT NULL DEFAULT 0` | Sum of line items `(qty * unit_price)` before tax/discount. |
| `tax_amount` | `REAL` | `NOT NULL DEFAULT 0` | Total computed tax amount. |
| `total_amount` | `REAL` | `NOT NULL DEFAULT 0` | Final quote total (`subtotal - discount_amount + tax_amount`). |
| `share_token` | `TEXT` | `NOT NULL UNIQUE` | Unguessable token for public share/accept URL. |
| `customer_response_json` | `TEXT` | `DEFAULT NULL` | Latest customer answer: `{ type: 'accepted' \| 'declined', name, reason, respondedAt, totalAmount }`. Added in `0006`. |
| `revised_after_response` | `INTEGER` | `NOT NULL DEFAULT 0` | `1` = price or items changed after the customer answered, so they must answer again. Added in `0006`. |
| `issued_at` | `TEXT` | `NOT NULL` | Editable quote date (ISO-8601). |
| `valid_until` | `TEXT` | `DEFAULT NULL` | Optional expiry date (ISO-8601). |
| `notes` | `TEXT` | `DEFAULT ''` | Customer-visible notes. |
| `custom_fields_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | Admin-editable extra document fields. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 creation timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 last update timestamp. |

### `quote_items`
| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `quote_id` | `TEXT` | `NOT NULL REFERENCES quotes(id) ON DELETE CASCADE` | Parent quote ID. |
| `item_id` | `TEXT` | `REFERENCES items(id)` | Source catalog item (nullable for custom/ad-hoc lines). |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Line order on the quote. |
| `name` | `TEXT` | `NOT NULL` | Snapshotted/edited item name. |
| `description` | `TEXT` | `DEFAULT ''` | Snapshotted/edited item description. |
| `unit` | `TEXT` | `NOT NULL DEFAULT 'pcs'` | Snapshotted/edited unit. |
| `qty` | `REAL` | `NOT NULL` | Quantity quoted. |
| `unit_price` | `REAL` | `NOT NULL` | Price per unit. |
| `tax_rate` | `REAL` | `NOT NULL DEFAULT 0` | Tax percentage (`18` = `18%`). |
| `line_total` | `REAL` | `NOT NULL` | Computed line total including tax. |
| `custom_attributes_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | Snapshotted/edited custom attributes. |

---

## 6. `bills` & `bill_items`
Editable by admin while `status = 'draft'`. Locked on finalization (`bill_number` assigned).

### `bills`
| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `bill_number` | `TEXT` | `UNIQUE` | `NULL` while `draft`; assigned sequentially (`INV-0001`) inside the finalize batch, without gaps. |
| `source_quote_id` | `TEXT` | `REFERENCES quotes(id)` | Source quote if converted from a quote. |
| `customer_id` | `TEXT` | `REFERENCES customers(id)` | Optional link to `customers`. |
| `customer_snapshot_json` | `TEXT` | `NOT NULL` | Snapshotted `{ name, phone, email, taxId, address }`. |
| `status` | `TEXT` | `NOT NULL DEFAULT 'draft'` | `'draft' \| 'finalized' \| 'partially_paid' \| 'paid' \| 'void'` (`void` is shown as "Discarded"). |
| `discount_amount` | `REAL` | `NOT NULL DEFAULT 0` | Total document-level discount amount (sum of `discounts_json` or manual override). |
| `discounts_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON array of discount rows: `[{ id, label, type: 'flat' \| 'percent', value, amount }]`. |
| `subtotal` | `REAL` | `NOT NULL DEFAULT 0` | Sum of line items before tax/discount. |
| `tax_amount` | `REAL` | `NOT NULL DEFAULT 0` | Total computed tax amount. |
| `total_amount` | `REAL` | `NOT NULL DEFAULT 0` | Final bill total. |
| `share_token` | `TEXT` | `NOT NULL UNIQUE` | Unguessable token for public share URL. |
| `issued_at` | `TEXT` | `NOT NULL` | Editable bill date (ISO-8601). |
| `finalized_at` | `TEXT` | `DEFAULT NULL` | Timestamp when bill was finalized. |
| `notes` | `TEXT` | `DEFAULT ''` | Customer-visible notes. |
| `custom_fields_json` | `TEXT` | `NOT NULL DEFAULT '{}'` | Admin-editable extra document fields. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 creation timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 last update timestamp. |

### `bill_items`
Same columns as `quote_items`, with `bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE` instead of `quote_id`.

---

## 7. `payments` (Unified Token + Bill Payment Ledger)
Records token advances on Quotes and payments on Bills, with full dates for the final bill breakdown.

| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `quote_id` | `TEXT` | `REFERENCES quotes(id)` | Set when paid as a token/advance on a Quote. |
| `bill_id` | `TEXT` | `REFERENCES bills(id)` | Set when paid on a Bill (or linked during Quote → Bill conversion). |
| `amount` | `REAL` | `NOT NULL` | **Mandatory** payment amount (`> 0`). |
| `payment_method` | `TEXT` | `DEFAULT NULL` | **Optional**: `'cash' \| 'upi' \| 'bank_transfer' \| 'card' \| 'other'`. |
| `transaction_ref` | `TEXT` | `DEFAULT ''` | **Optional** UTR / transaction / cheque reference number. |
| `notes` | `TEXT` | `DEFAULT ''` | **Optional** payment notes. |
| `is_token_advance` | `INTEGER` | `NOT NULL DEFAULT 0` | `1` = token/advance paid on Quote; `0` = bill payment. |
| `paid_at` | `TEXT` | `NOT NULL` | Date/timestamp when customer made the payment (shown on Bill). |
| `created_at` | `TEXT` | `NOT NULL` | Record creation timestamp. |

---

## 8. `stock_movements` & `doc_sequences`

### `stock_movements` *(Optional — only recorded when stock tracking is enabled or stock is manually adjusted)*
| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | UUID/ULID identifier. |
| `item_id` | `TEXT` | `NOT NULL REFERENCES items(id)` | Item whose stock changed. |
| `delta_qty` | `REAL` | `NOT NULL` | Positive (`+50`) for restock/void, negative (`-2`) for bill finalize. |
| `reason` | `TEXT` | `NOT NULL` | `'restock' \| 'bill_finalize' \| 'bill_void' \| 'adjustment'`. |
| `ref_id` | `TEXT` | `DEFAULT NULL` | Related `bill_id` or adjustment reference. |
| `note` | `TEXT` | `DEFAULT ''` | Optional explanation. |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 timestamp. |

### `doc_sequences` (Atomic Sequential Numbering)
| Column | Type | Constraints | Definition |
| :--- | :--- | :--- | :--- |
| `doc_type` | `TEXT` | `PRIMARY KEY` | `'quote' \| 'bill'`. |
| `next_number` | `INTEGER` | `NOT NULL DEFAULT 1` | Next integer to format with `quote_prefix` / `bill_prefix`. |
