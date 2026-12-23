import {
  BillcraftError,
  calculateDocumentTotals,
  canAcceptQuote,
  canConvertQuote,
  canDeclineQuote,
  canDeleteQuote,
  canEditBill,
  canEditQuote,
  canFinalizeBill,
  canRecordBillPayment,
  canVoidBill,
  computePaymentBreakdown,
  formatDocNumber,
  quoteTermsChanged,
  resolveBillStatusAfterPayment,
  resolveDiscounts,
  roundMoney,
  type AcceptQuoteInput,
  type AdjustStockInput,
  type Bill,
  type BillcraftRepository,
  type BillWithDetails,
  type Category,
  type CreateBillInput,
  type CreateCategoryInput,
  type CreateCustomerInput,
  type CreateItemInput,
  type CreateQuoteInput,
  type Customer,
  type CustomerLedger,
  type CustomerResponse,
  type DashboardSummary,
  type DeclineQuoteInput,
  type DocumentDiscount,
  type DocumentLineItem,
  type DocumentLineItemInput,
  type FinalizeBillInput,
  type InventoryConfig,
  type Item,
  type ListBillsFilter,
  type ListCustomersFilter,
  type ListItemsFilter,
  type ListQuotesFilter,
  type LowStockWarning,
  type PaginatedResult,
  type Payment,
  type Quote,
  type QuoteStatus,
  type QuoteWithDetails,
  type RecordPaymentInput,
  type StockMovement,
  type SummaryRange,
  type UpdateBillInput,
  type UpdateCategoryInput,
  type UpdateConfigInput,
  type UpdateCustomerInput,
  type UpdateItemInput,
  type UpdateQuoteInput,
} from '@guna-yes/billcraft-core';
import type { D1DatabaseLike, D1PreparedStatementLike } from './d1-types.js';
import {
  mapBillRow,
  mapCategoryRow,
  mapConfigRow,
  mapCustomerRow,
  mapItemRow,
  mapLineItemRow,
  mapPaymentRow,
  mapQuoteRow,
  mapStockMovementRow,
} from './mappers.js';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

function newShareToken(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

const D1_MAX_BIND_PARAMS = 90;

function chunkArray<T>(items: T[], size = D1_MAX_BIND_PARAMS): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Round stock quantities to 6 decimals so fractional units (kg, sqft) stay exact. */
function roundQty(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Shift a quote's expiry so a clone issued now keeps the original validity period. */
function shiftValidUntil(
  issuedAt: string,
  validUntil: string | null,
  now: string,
): string | null {
  if (!validUntil) return null;
  const day = (value: string) => Date.parse(value.slice(0, 10));
  const period = day(validUntil) - day(issuedAt);
  if (!Number.isFinite(period) || period < 0) return null;
  return new Date(day(now) + period).toISOString().slice(0, 10);
}

/** Reject lowering a document total below what the customer has already paid. */
function assertTotalCoversPayments(
  newTotal: number,
  currentTotal: number,
  totalPaid: number,
): void {
  if (newTotal < currentTotal && newTotal < totalPaid) {
    throw new BillcraftError(
      'OVERPAYMENT',
      `Total cannot be less than the ${totalPaid.toFixed(2)} already paid`,
      422,
    );
  }
}

/** Run a write, turning a UNIQUE violation on `column` into a 409. */
async function withUniqueCheck<T>(
  column: string,
  message: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes(`UNIQUE constraint failed: ${column}`)
    ) {
      throw new BillcraftError('CONFLICT', message, 409);
    }
    throw err;
  }
}

function normalizeEndDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;
}

export class D1BillcraftRepository implements BillcraftRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  // ── Config ──────────────────────────────────────────────────────────

  async getConfig(): Promise<InventoryConfig> {
    const row = await this.db
      .prepare('SELECT * FROM inventory_config WHERE id = ?')
      .bind('default')
      .first();
    if (!row) {
      throw new BillcraftError('NOT_FOUND', 'Inventory config not found', 404);
    }
    return mapConfigRow(row);
  }

  async updateConfig(input: UpdateConfigInput): Promise<InventoryConfig> {
    const current = await this.getConfig();
    const updatedAt = nowIso();

    await this.db
      .prepare(
        `UPDATE inventory_config SET
          business_name = ?,
          business_address = ?,
          business_phone = ?,
          business_tax_id = ?,
          logo_url = ?,
          owner_name = ?,
          owner_signature_url = ?,
          currency = ?,
          quote_prefix = ?,
          bill_prefix = ?,
          tax_mode = ?,
          require_payment_before_bill = ?,
          enable_stock_tracking = ?,
          allow_negative_stock = ?,
          upi_id = ?,
          upi_payee_name = ?,
          bank_details_json = ?,
          custom_fields_json = ?,
          units_json = ?,
          terms_and_conditions = ?,
          quote_terms_and_conditions = ?,
          bill_terms_and_conditions = ?,
          layout_config_json = ?,
          updated_at = ?
        WHERE id = 'default'`,
      )
      .bind(
        input.businessName ?? current.businessName,
        input.businessAddress ?? current.businessAddress,
        input.businessPhone ?? current.businessPhone,
        input.businessTaxId ?? current.businessTaxId,
        input.logoUrl ?? current.logoUrl,
        input.ownerName ?? current.ownerName,
        input.ownerSignatureUrl ?? current.ownerSignatureUrl,
        input.currency ?? current.currency,
        input.quotePrefix ?? current.quotePrefix,
        input.billPrefix ?? current.billPrefix,
        input.taxMode ?? current.taxMode,
        (input.requirePaymentBeforeBill ?? current.requirePaymentBeforeBill)
          ? 1
          : 0,
        (input.enableStockTracking ?? current.enableStockTracking) ? 1 : 0,
        (input.allowNegativeStock ?? current.allowNegativeStock) ? 1 : 0,
        input.upiId ?? current.upiId,
        input.upiPayeeName ?? current.upiPayeeName,
        JSON.stringify(input.bankDetails ?? current.bankDetails),
        JSON.stringify(input.customFields ?? current.customFields),
        JSON.stringify(input.units ?? current.units),
        input.termsAndConditions ?? current.termsAndConditions,
        input.quoteTermsAndConditions ?? current.quoteTermsAndConditions,
        input.billTermsAndConditions ?? current.billTermsAndConditions,
        JSON.stringify({
          ...current.layoutConfig,
          ...(input.layoutConfig ?? {}),
        }),
        updatedAt,
      )
      .run();

    return this.getConfig();
  }

  // ── Categories ──────────────────────────────────────────────────────

  async listCategories(activeOnly = false): Promise<Category[]> {
    const sql = activeOnly
      ? 'SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC'
      : 'SELECT * FROM categories ORDER BY sort_order ASC, name ASC';
    const res = await this.db.prepare(sql).all();
    return res.results.map(mapCategoryRow);
  }

  async getCategory(id: string): Promise<Category | null> {
    const row = await this.db
      .prepare('SELECT * FROM categories WHERE id = ?')
      .bind(id)
      .first();
    return row ? mapCategoryRow(row) : null;
  }

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO categories (id, name, description, parent_id, sort_order, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.name,
        input.description ?? '',
        input.parentId ?? null,
        input.sortOrder ?? 0,
        (input.isActive ?? true) ? 1 : 0,
        now,
        now,
      )
      .run();

    const created = await this.getCategory(id);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Category not found', 404);
    return created;
  }

  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
  ): Promise<Category> {
    const current = await this.getCategory(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Category not found', 404);
    }

    await this.db
      .prepare(
        `UPDATE categories SET name = ?, description = ?, parent_id = ?, sort_order = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        input.name ?? current.name,
        input.description ?? current.description,
        input.parentId !== undefined ? input.parentId : current.parentId,
        input.sortOrder ?? current.sortOrder,
        (input.isActive ?? current.isActive) ? 1 : 0,
        nowIso(),
        id,
      )
      .run();

    const updated = await this.getCategory(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Category not found', 404);
    return updated;
  }

  async deleteCategory(id: string): Promise<void> {
    const current = await this.getCategory(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Category not found', 404);
    }
    const itemsUsing = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM items WHERE category_id = ?')
      .bind(id)
      .first();
    if (Number(itemsUsing?.cnt ?? 0) > 0) {
      throw new BillcraftError(
        'CONFLICT',
        'Cannot delete category with assigned items; archive it instead',
        409,
      );
    }
    await this.db.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
  }

  // ── Items & Stock ───────────────────────────────────────────────────

  async listItems(filter?: ListItemsFilter): Promise<PaginatedResult<Item>> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.activeOnly) {
      clauses.push('is_active = 1');
    }
    if (filter?.categoryId) {
      clauses.push('category_id = ?');
      params.push(filter.categoryId);
    }
    if (filter?.search) {
      clauses.push('(name LIKE ? OR code LIKE ? OR description LIKE ?)');
      const like = `%${filter.search}%`;
      params.push(like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(100, Math.max(1, Math.floor(filter?.limit ?? 20)));
    const page = Math.max(1, Math.floor(filter?.page ?? 1));
    const offset = (page - 1) * limit;

    const [countRow, rowsRes] = await Promise.all([
      this.db
        .prepare(`SELECT COUNT(*) as cnt FROM items ${where}`)
        .bind(...params)
        .first(),
      this.db
        .prepare(
          `SELECT * FROM items ${where} ORDER BY name ASC LIMIT ? OFFSET ?`,
        )
        .bind(...params, limit, offset)
        .all(),
    ]);

    const total = Number(countRow?.cnt ?? 0);
    return {
      items: rowsRes.results.map(mapItemRow),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getItem(id: string): Promise<Item | null> {
    const row = await this.db
      .prepare('SELECT * FROM items WHERE id = ?')
      .bind(id)
      .first();
    return row ? mapItemRow(row) : null;
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const id = newId();
    const now = nowIso();
    const stockQty = input.stockQty ?? 0;

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO items (
            id, category_id, code, name, description, unit,
            purchase_price, sell_price, tax_rate, track_stock,
            stock_qty, low_stock_threshold, custom_attributes_json,
            is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          input.categoryId ?? null,
          input.code ?? null,
          input.name,
          input.description ?? '',
          input.unit ?? 'pcs',
          roundMoney(input.purchasePrice ?? 0),
          roundMoney(input.sellPrice ?? 0),
          input.taxRate ?? 0,
          (input.trackStock ?? false) ? 1 : 0,
          stockQty,
          input.lowStockThreshold ?? 0,
          JSON.stringify(input.customAttributes ?? {}),
          (input.isActive ?? true) ? 1 : 0,
          now,
          now,
        ),
    ];

    if (stockQty !== 0) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO stock_movements (id, item_id, delta_qty, reason, ref_id, note, created_at)
             VALUES (?, ?, ?, 'restock', NULL, 'Initial stock', ?)`,
          )
          .bind(newId(), id, stockQty, now),
      );
    }

    await withUniqueCheck('items.code', 'Item code is already in use', () =>
      this.db.batch(stmts),
    );
    const created = await this.getItem(id);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Item not found', 404);
    return created;
  }

  async updateItem(id: string, input: UpdateItemInput): Promise<Item> {
    const current = await this.getItem(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Item not found', 404);
    }

    const update = this.db
      .prepare(
        `UPDATE items SET
          category_id = ?,
          code = ?,
          name = ?,
          description = ?,
          unit = ?,
          purchase_price = ?,
          sell_price = ?,
          tax_rate = ?,
          track_stock = ?,
          low_stock_threshold = ?,
          custom_attributes_json = ?,
          is_active = ?,
          updated_at = ?
        WHERE id = ?`,
      )
      .bind(
        input.categoryId !== undefined ? input.categoryId : current.categoryId,
        input.code !== undefined ? input.code : current.code,
        input.name ?? current.name,
        input.description ?? current.description,
        input.unit ?? current.unit,
        roundMoney(input.purchasePrice ?? current.purchasePrice),
        roundMoney(input.sellPrice ?? current.sellPrice),
        input.taxRate ?? current.taxRate,
        (input.trackStock ?? current.trackStock) ? 1 : 0,
        input.lowStockThreshold ?? current.lowStockThreshold,
        JSON.stringify(input.customAttributes ?? current.customAttributes),
        (input.isActive ?? current.isActive) ? 1 : 0,
        nowIso(),
        id,
      );
    await withUniqueCheck('items.code', 'Item code is already in use', () =>
      update.run(),
    );

    const updated = await this.getItem(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Item not found', 404);
    return updated;
  }

  async adjustStock(id: string, input: AdjustStockInput): Promise<Item> {
    const current = await this.getItem(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Item not found', 404);
    }
    const now = nowIso();
    const reason = input.reason ?? 'adjustment';

    await this.db.batch([
      this.db
        .prepare(
          'UPDATE items SET stock_qty = ROUND(stock_qty + ?, 6), updated_at = ? WHERE id = ?',
        )
        .bind(input.deltaQty, now, id),
      this.db
        .prepare(
          `INSERT INTO stock_movements (id, item_id, delta_qty, reason, ref_id, note, created_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        )
        .bind(newId(), id, input.deltaQty, reason, input.note ?? '', now),
    ]);

    const updated = await this.getItem(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Item not found', 404);
    return updated;
  }

  async listStockMovements(itemId: string): Promise<StockMovement[]> {
    const res = await this.db
      .prepare(
        'SELECT * FROM stock_movements WHERE item_id = ? ORDER BY created_at DESC',
      )
      .bind(itemId)
      .all();
    return res.results.map(mapStockMovementRow);
  }

  // ── Customers ───────────────────────────────────────────────────────

  async listCustomers(
    filter?: ListCustomersFilter,
  ): Promise<PaginatedResult<Customer>> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.search) {
      clauses.push('(name LIKE ? OR phone LIKE ? OR email LIKE ?)');
      const like = `%${filter.search}%`;
      params.push(like, like, like);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(100, Math.max(1, Math.floor(filter?.limit ?? 20)));
    const page = Math.max(1, Math.floor(filter?.page ?? 1));
    const offset = (page - 1) * limit;

    const [countRow, rowsRes] = await Promise.all([
      this.db
        .prepare(`SELECT COUNT(*) as cnt FROM customers ${where}`)
        .bind(...params)
        .first(),
      this.db
        .prepare(
          `SELECT * FROM customers ${where} ORDER BY name ASC LIMIT ? OFFSET ?`,
        )
        .bind(...params, limit, offset)
        .all(),
    ]);

    const total = Number(countRow?.cnt ?? 0);
    return {
      items: rowsRes.results.map(mapCustomerRow),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getCustomer(id: string): Promise<Customer | null> {
    const row = await this.db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .bind(id)
      .first();
    return row ? mapCustomerRow(row) : null;
  }

  async createCustomer(input: CreateCustomerInput): Promise<Customer> {
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO customers (id, name, phone, email, tax_id, address, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.name,
        input.phone ?? '',
        input.email ?? '',
        input.taxId ?? '',
        input.address ?? '',
        input.notes ?? '',
        now,
        now,
      )
      .run();

    const created = await this.getCustomer(id);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Customer not found', 404);
    return created;
  }

  async updateCustomer(
    id: string,
    input: UpdateCustomerInput,
  ): Promise<Customer> {
    const current = await this.getCustomer(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Customer not found', 404);
    }

    await this.db
      .prepare(
        `UPDATE customers SET name = ?, phone = ?, email = ?, tax_id = ?, address = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        input.name ?? current.name,
        input.phone ?? current.phone,
        input.email ?? current.email,
        input.taxId ?? current.taxId,
        input.address ?? current.address,
        input.notes ?? current.notes,
        nowIso(),
        id,
      )
      .run();

    const updated = await this.getCustomer(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Customer not found', 404);
    return updated;
  }

  async getCustomerLedger(id: string): Promise<CustomerLedger> {
    const customer = await this.getCustomer(id);
    if (!customer) {
      throw new BillcraftError('NOT_FOUND', 'Customer not found', 404);
    }

    const [quotesRes, billsRes, paymentsRes] = await Promise.all([
      this.db
        .prepare(
          'SELECT * FROM quotes WHERE customer_id = ? ORDER BY issued_at DESC',
        )
        .bind(id)
        .all(),
      this.db
        .prepare(
          'SELECT * FROM bills WHERE customer_id = ? ORDER BY issued_at DESC',
        )
        .bind(id)
        .all(),
      this.db
        .prepare(
          `SELECT p.* FROM payments p
           LEFT JOIN quotes q ON p.quote_id = q.id
           LEFT JOIN bills b ON p.bill_id = b.id
           WHERE (q.customer_id = ? OR b.customer_id = ?)
             AND (b.id IS NULL OR b.status != 'void')
           ORDER BY p.paid_at ASC`,
        )
        .bind(id, id)
        .all(),
    ]);

    const quotes = quotesRes.results.map(mapQuoteRow);
    const bills = billsRes.results.map(mapBillRow);
    const payments = paymentsRes.results.map(mapPaymentRow);

    const activeBills = bills.filter(
      (b) => b.status !== 'draft' && b.status !== 'void',
    );
    const totalBilled = roundMoney(
      activeBills.reduce((sum, b) => sum + b.totalAmount, 0),
    );
    const totalPaid = roundMoney(
      payments.reduce((sum, p) => sum + p.amount, 0),
    );
    const outstandingBalance = roundMoney(Math.max(0, totalBilled - totalPaid));

    return {
      customer,
      quotes,
      bills,
      payments,
      totalBilled,
      totalPaid,
      outstandingBalance,
    };
  }

  // ── Quotes ──────────────────────────────────────────────────────────

  private async listDocumentsPaginated<T>(
    table: 'quotes' | 'bills',
    numberCol: 'quote_number' | 'bill_number',
    mapper: (row: Record<string, unknown>) => T,
    filter?: {
      status?: string;
      customerId?: string;
      search?: string;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    },
  ): Promise<PaginatedResult<T>> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.status) {
      clauses.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.customerId) {
      clauses.push('customer_id = ?');
      params.push(filter.customerId);
    }
    if (filter?.search) {
      clauses.push(
        `(${numberCol} LIKE ? OR customer_snapshot_json LIKE ?)`,
      );
      const like = `%${filter.search}%`;
      params.push(like, like);
    }
    if (filter?.from) {
      clauses.push('issued_at >= ?');
      params.push(filter.from);
    }
    if (filter?.to) {
      clauses.push('issued_at <= ?');
      params.push(normalizeEndDate(filter.to));
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(100, Math.max(1, Math.floor(filter?.limit ?? 20)));
    const page = Math.max(1, Math.floor(filter?.page ?? 1));
    const offset = (page - 1) * limit;

    const [countRow, rowsRes] = await Promise.all([
      this.db
        .prepare(`SELECT COUNT(*) as cnt FROM ${table} ${where}`)
        .bind(...params)
        .first(),
      this.db
        .prepare(
          `SELECT * FROM ${table} ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        )
        .bind(...params, limit, offset)
        .all(),
    ]);

    const total = Number(countRow?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      items: rowsRes.results.map(mapper),
      total,
      page,
      limit,
      totalPages,
    };
  }

  async listQuotes(filter?: ListQuotesFilter): Promise<PaginatedResult<Quote>> {
    return this.listDocumentsPaginated(
      'quotes',
      'quote_number',
      mapQuoteRow,
      filter,
    );
  }

  async getQuote(id: string): Promise<QuoteWithDetails | null> {
    const row = await this.db
      .prepare('SELECT * FROM quotes WHERE id = ?')
      .bind(id)
      .first();
    if (!row) return null;
    return this.hydrateQuote(mapQuoteRow(row));
  }

  async getQuoteByToken(shareToken: string): Promise<QuoteWithDetails | null> {
    const row = await this.db
      .prepare('SELECT * FROM quotes WHERE share_token = ?')
      .bind(shareToken)
      .first();
    if (!row) return null;
    return this.hydrateQuote(mapQuoteRow(row));
  }

  private async hydrateQuote(quote: Quote): Promise<QuoteWithDetails> {
    const [itemsRes, paymentsRes] = await Promise.all([
      this.db
        .prepare(
          'SELECT * FROM quote_items WHERE quote_id = ? ORDER BY sort_order ASC',
        )
        .bind(quote.id)
        .all(),
      this.db
        .prepare(
          'SELECT * FROM payments WHERE quote_id = ? ORDER BY paid_at ASC, created_at ASC',
        )
        .bind(quote.id)
        .all(),
    ]);

    const items = itemsRes.results.map(mapLineItemRow);
    const payments = paymentsRes.results.map(mapPaymentRow);
    const paymentBreakdown = computePaymentBreakdown(quote.totalAmount, payments);
    const lowStockWarnings = await this.computeLowStockWarnings(items);

    return {
      ...quote,
      items,
      paymentBreakdown,
      lowStockWarnings,
    };
  }

  private async computeLowStockWarnings(
    lineItems: DocumentLineItem[],
  ): Promise<LowStockWarning[]> {
    const itemIds = [
      ...new Set(lineItems.map((l) => l.itemId).filter((id): id is string => !!id)),
    ];
    if (itemIds.length === 0) return [];

    const itemMap = new Map<
      string,
      { name: string; trackStock: boolean; stockQty: number }
    >();
    for (const chunk of chunkArray(itemIds)) {
      const placeholders = chunk.map(() => '?').join(',');
      const res = await this.db
        .prepare(
          `SELECT id, name, track_stock, stock_qty FROM items WHERE id IN (${placeholders})`,
        )
        .bind(...chunk)
        .all();
      for (const r of res.results) {
        itemMap.set(String(r.id), {
          name: String(r.name),
          trackStock: Number(r.track_stock) === 1,
          stockQty: Number(r.stock_qty ?? 0),
        });
      }
    }

    const warnings: LowStockWarning[] = [];
    for (const line of lineItems) {
      if (!line.itemId) continue;
      const catalogItem = itemMap.get(line.itemId);
      if (catalogItem && catalogItem.trackStock && line.qty > catalogItem.stockQty) {
        warnings.push({
          itemId: line.itemId,
          name: catalogItem.name,
          requestedQty: line.qty,
          availableQty: catalogItem.stockQty,
        });
      }
    }
    return warnings;
  }

  private async nextSequence(docType: 'quote'): Promise<number> {
    const row = await this.db
      .prepare(
        'UPDATE doc_sequences SET next_number = next_number + 1 WHERE doc_type = ? RETURNING next_number - 1 AS seq',
      )
      .bind(docType)
      .first<{ seq: number }>();
    if (row && typeof row.seq === 'number') {
      return row.seq;
    }
    await this.db
      .prepare(
        'INSERT OR IGNORE INTO doc_sequences (doc_type, next_number) VALUES (?, 2)',
      )
      .bind(docType)
      .run();
    return 1;
  }

  private computeWithDiscounts(
    items: DocumentLineItemInput[],
    discountsInput: Array<{ id?: string; label: string; type?: 'flat' | 'percent'; value: number }> | undefined,
    fallbackDiscountAmount: number,
    taxMode: InventoryConfig['taxMode'],
  ): {
    discounts: DocumentDiscount[];
    totals: ReturnType<typeof calculateDocumentTotals>;
  } {
    const pre = calculateDocumentTotals(items, 0, taxMode);
    if (discountsInput && discountsInput.length > 0) {
      const resolved = resolveDiscounts(pre.subtotal, discountsInput);
      const discounts: DocumentDiscount[] = resolved.discounts.map((d) => ({
        id: d.id ?? newId(),
        label: d.label,
        type: d.type,
        value: d.value,
        amount: d.amount,
      }));
      return {
        discounts,
        totals: calculateDocumentTotals(items, resolved.totalDiscount, taxMode),
      };
    }
    return {
      discounts: [],
      totals: calculateDocumentTotals(items, fallbackDiscountAmount, taxMode),
    };
  }

  async createQuote(input: CreateQuoteInput): Promise<QuoteWithDetails> {
    const config = await this.getConfig();
    const seq = await this.nextSequence('quote');
    const quoteNumber = formatDocNumber(config.quotePrefix, seq);
    const id = newId();
    const now = nowIso();
    const issuedAt = input.issuedAt ?? now;

    const { discounts, totals } = this.computeWithDiscounts(
      input.items,
      input.discounts,
      input.discountAmount ?? 0,
      config.taxMode,
    );

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO quotes (
            id, quote_number, customer_id, customer_snapshot_json, status,
            discount_amount, discounts_json, subtotal, tax_amount, total_amount,
            share_token, issued_at, valid_until, notes, custom_fields_json,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          quoteNumber,
          input.customerId ?? null,
          JSON.stringify(input.customerSnapshot),
          input.status ?? 'draft',
          totals.discountAmount,
          JSON.stringify(discounts),
          totals.subtotal,
          totals.taxAmount,
          totals.totalAmount,
          newShareToken(),
          issuedAt,
          input.validUntil ?? null,
          input.notes ?? '',
          JSON.stringify(input.customFields ?? {}),
          now,
          now,
        ),
    ];

    input.items.forEach((line, idx) => {
      const calc = totals.lines[idx]!;
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO quote_items (
              id, quote_id, item_id, sort_order, name, description,
              unit, qty, unit_price, tax_rate, line_total, custom_attributes_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newId(),
            id,
            line.itemId ?? null,
            line.sortOrder ?? idx,
            line.name,
            line.description ?? '',
            line.unit ?? 'pcs',
            line.qty,
            roundMoney(line.unitPrice),
            line.taxRate ?? 0,
            calc.lineTotal,
            JSON.stringify(line.customAttributes ?? {}),
          ),
      );
    });

    await this.db.batch(stmts);
    const created = await this.getQuote(id);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    return created;
  }

  async updateQuote(
    id: string,
    input: UpdateQuoteInput,
  ): Promise<QuoteWithDetails> {
    const current = await this.getQuote(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    if (!canEditQuote(current.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        'Converted quotes cannot be edited',
        409,
      );
    }
    if (
      current.status === 'converted' &&
      input.status !== undefined &&
      input.status !== 'converted'
    ) {
      throw new BillcraftError(
        'INVALID_STATE',
        'Converted quote status cannot be changed back',
        409,
      );
    }

    const config = await this.getConfig();
    const linesInput: DocumentLineItemInput[] =
      input.items ??
      current.items.map((l) => ({
        itemId: l.itemId,
        sortOrder: l.sortOrder,
        name: l.name,
        description: l.description,
        unit: l.unit,
        qty: l.qty,
        unitPrice: l.unitPrice,
        taxRate: l.taxRate,
        customAttributes: l.customAttributes,
      }));

    const discountsSource =
      input.discounts !== undefined
        ? input.discounts
        : input.discountAmount !== undefined
          ? []
          : current.discounts;
    const { discounts, totals } = this.computeWithDiscounts(
      linesInput,
      discountsSource,
      input.discountAmount ?? current.discountAmount,
      config.taxMode,
    );
    assertTotalCoversPayments(
      totals.totalAmount,
      current.totalAmount,
      current.paymentBreakdown.totalPaid,
    );
    const now = nowIso();
    const termsChanged = quoteTermsChanged(current, {
      ...totals,
      items: linesInput.map((l) => ({ ...l, unitPrice: roundMoney(l.unitPrice) })),
    })
      ? 1
      : 0;
    const explicitStatus = input.status ?? null;

    // A new price or item needs a new answer from the customer. Decided inside the
    // UPDATE so an answer that arrives while the admin is editing is not lost.
    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `UPDATE quotes SET
            customer_id = ?,
            customer_snapshot_json = ?,
            status = CASE
              WHEN ? = 1 AND status = 'accepted' AND COALESCE(?, 'accepted') = 'accepted' THEN 'sent'
              WHEN ? IS NOT NULL THEN ?
              WHEN ? = 1 AND status = 'rejected' THEN 'sent'
              ELSE status
            END,
            revised_after_response = CASE
              WHEN ? = 1 AND (customer_response_json IS NOT NULL OR status = 'accepted') THEN 1
              ELSE revised_after_response
            END,
            discount_amount = ?,
            discounts_json = ?,
            subtotal = ?,
            tax_amount = ?,
            total_amount = ?,
            issued_at = ?,
            valid_until = ?,
            notes = ?,
            custom_fields_json = ?,
            updated_at = ?
          WHERE id = ?`,
        )
        .bind(
          input.customerId !== undefined ? input.customerId : current.customerId,
          JSON.stringify(input.customerSnapshot ?? current.customerSnapshot),
          termsChanged,
          explicitStatus,
          explicitStatus,
          explicitStatus,
          termsChanged,
          termsChanged,
          totals.discountAmount,
          JSON.stringify(discounts),
          totals.subtotal,
          totals.taxAmount,
          totals.totalAmount,
          input.issuedAt ?? current.issuedAt,
          input.validUntil !== undefined ? input.validUntil : current.validUntil,
          input.notes ?? current.notes,
          JSON.stringify(input.customFields ?? current.customFields),
          now,
          id,
        ),
    ];

    if (
      input.items !== undefined ||
      input.discountAmount !== undefined ||
      input.discounts !== undefined
    ) {
      stmts.push(
        this.db.prepare('DELETE FROM quote_items WHERE quote_id = ?').bind(id),
      );
      linesInput.forEach((line, idx) => {
        const calc = totals.lines[idx]!;
        stmts.push(
          this.db
            .prepare(
              `INSERT INTO quote_items (
                id, quote_id, item_id, sort_order, name, description,
                unit, qty, unit_price, tax_rate, line_total, custom_attributes_json
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              newId(),
              id,
              line.itemId ?? null,
              line.sortOrder ?? idx,
              line.name,
              line.description ?? '',
              line.unit ?? 'pcs',
              line.qty,
              roundMoney(line.unitPrice),
              line.taxRate ?? 0,
              calc.lineTotal,
              JSON.stringify(line.customAttributes ?? {}),
            ),
        );
      });
    }

    await this.db.batch(stmts);
    const updated = await this.getQuote(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    return updated;
  }

  async deleteQuote(id: string): Promise<void> {
    const current = await this.getQuote(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    if (!canDeleteQuote(current.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        'Only draft quotes can be deleted',
        409,
      );
    }
    if (current.paymentBreakdown.payments.length > 0) {
      throw new BillcraftError(
        'CONFLICT',
        'Cannot delete a quote that already has recorded payments',
        409,
      );
    }
    await this.db.prepare('DELETE FROM quotes WHERE id = ?').bind(id).run();
  }

  async duplicateQuote(id: string): Promise<QuoteWithDetails> {
    const source = await this.getQuote(id);
    if (!source) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }

    const now = nowIso();
    return this.createQuote({
      customerId: source.customerId,
      customerSnapshot: source.customerSnapshot,
      status: 'draft',
      discountAmount: source.discountAmount,
      discounts: source.discounts.map((d) => ({
        label: d.label,
        type: d.type,
        value: d.value,
      })),
      issuedAt: now,
      validUntil: shiftValidUntil(source.issuedAt, source.validUntil, now),
      notes: source.notes,
      customFields: source.customFields,
      items: source.items.map((l) => ({
        itemId: l.itemId,
        sortOrder: l.sortOrder,
        name: l.name,
        description: l.description,
        unit: l.unit,
        qty: l.qty,
        unitPrice: l.unitPrice,
        taxRate: l.taxRate,
        customAttributes: l.customAttributes,
      })),
    });
  }

  async markQuoteSent(id: string): Promise<QuoteWithDetails> {
    await this.db
      .prepare(
        "UPDATE quotes SET status = 'sent', updated_at = ? WHERE id = ? AND status = 'draft'",
      )
      .bind(nowIso(), id)
      .run();
    const quote = await this.getQuote(id);
    if (!quote) throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    return quote;
  }

  async acceptQuoteByToken(
    shareToken: string,
    input: AcceptQuoteInput,
  ): Promise<QuoteWithDetails> {
    return this.recordCustomerResponse(shareToken, input.version, {
      type: 'accepted',
      name: input.name,
      reason: '',
    });
  }

  async declineQuoteByToken(
    shareToken: string,
    input: DeclineQuoteInput,
  ): Promise<QuoteWithDetails> {
    return this.recordCustomerResponse(shareToken, input.version, {
      type: 'declined',
      name: input.name ?? '',
      reason: input.reason ?? '',
    });
  }

  /** Save the customer's answer, but only for the exact version of the quote they were looking at. */
  private async recordCustomerResponse(
    shareToken: string,
    version: string,
    answer: Pick<CustomerResponse, 'type' | 'name' | 'reason'>,
  ): Promise<QuoteWithDetails> {
    const quote = await this.getQuoteByToken(shareToken);
    if (!quote) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    const accepting = answer.type === 'accepted';
    const allowed = accepting
      ? canAcceptQuote(quote.status)
      : canDeclineQuote(quote.status);
    if (!allowed) {
      throw new BillcraftError(
        'INVALID_STATE',
        `Quote cannot be ${answer.type} in status '${quote.status}'`,
        409,
      );
    }
    const now = nowIso();
    if (quote.validUntil && normalizeEndDate(quote.validUntil) < now) {
      throw new BillcraftError(
        'QUOTE_EXPIRED',
        `This quote has expired and can no longer be ${answer.type}`,
        409,
      );
    }

    const response: CustomerResponse = {
      ...answer,
      respondedAt: now,
      totalAmount: quote.totalAmount,
    };
    const responseJson = JSON.stringify(response);
    // The WHERE clause makes this safe against an edit or a second answer landing first
    await this.db
      .prepare(
        `UPDATE quotes SET
          status = ?, customer_response_json = ?, revised_after_response = 0, updated_at = ?
        WHERE id = ? AND updated_at = ? AND status IN ('draft', 'sent')`,
      )
      .bind(accepting ? 'accepted' : 'rejected', responseJson, now, quote.id, version)
      .run();

    const saved = await this.db
      .prepare('SELECT customer_response_json FROM quotes WHERE id = ?')
      .bind(quote.id)
      .first();
    if (saved?.customer_response_json !== responseJson) {
      throw new BillcraftError(
        'CONFLICT',
        'This quote was just updated. Please check it again before you answer.',
        409,
      );
    }

    const updated = await this.getQuote(quote.id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    return updated;
  }

  async recordQuotePayment(
    quoteId: string,
    input: RecordPaymentInput,
  ): Promise<Payment> {
    const quote = await this.getQuote(quoteId);
    if (!quote) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    if (quote.status === 'converted' || quote.status === 'rejected') {
      throw new BillcraftError(
        'INVALID_STATE',
        `Cannot record token payment on a '${quote.status}' quote`,
        409,
      );
    }

    const amount = roundMoney(input.amount);
    if (roundMoney(quote.paymentBreakdown.totalPaid + amount) > quote.totalAmount) {
      throw new BillcraftError(
        'OVERPAYMENT',
        `Payment exceeds quote balance: maximum payable is ${quote.paymentBreakdown.balanceDue}`,
        422,
      );
    }

    const id = newId();
    const now = nowIso();
    const paidAt = input.paidAt ?? now;

    await this.db
      .prepare(
        `INSERT INTO payments (
          id, quote_id, bill_id, amount, payment_method, transaction_ref,
          notes, is_token_advance, paid_at, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        id,
        quoteId,
        amount,
        input.paymentMethod ?? null,
        input.transactionRef ?? '',
        input.notes ?? '',
        paidAt,
        now,
      )
      .run();

    const row = await this.db
      .prepare('SELECT * FROM payments WHERE id = ?')
      .bind(id)
      .first();
    if (!row) throw new BillcraftError('NOT_FOUND', 'Payment not found', 404);
    return mapPaymentRow(row);
  }

  async convertQuoteToBill(quoteId: string): Promise<BillWithDetails> {
    const quote = await this.getQuote(quoteId);
    if (!quote) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    if (!canConvertQuote(quote.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        `Quote cannot be converted in status '${quote.status}'`,
        409,
      );
    }
    const existingBill = await this.db
      .prepare(
        "SELECT id FROM bills WHERE source_quote_id = ? AND status != 'void' LIMIT 1",
      )
      .bind(quote.id)
      .first();
    if (existingBill) {
      throw new BillcraftError(
        'INVALID_STATE',
        'An active bill already exists for this quote',
        409,
      );
    }

    const billId = newId();
    const now = nowIso();

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO bills (
            id, bill_number, source_quote_id, customer_id, customer_snapshot_json,
            status, discount_amount, discounts_json, subtotal, tax_amount, total_amount,
            share_token, issued_at, finalized_at, notes, custom_fields_json,
            created_at, updated_at
          ) VALUES (?, NULL, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        )
        .bind(
          billId,
          quote.id,
          quote.customerId,
          JSON.stringify(quote.customerSnapshot),
          quote.discountAmount,
          JSON.stringify(quote.discounts),
          quote.subtotal,
          quote.taxAmount,
          quote.totalAmount,
          newShareToken(),
          now,
          quote.notes,
          JSON.stringify(quote.customFields),
          now,
          now,
        ),
      this.db
        .prepare('UPDATE payments SET bill_id = ? WHERE quote_id = ?')
        .bind(billId, quote.id),
      this.db
        .prepare("UPDATE quotes SET status = 'converted', updated_at = ? WHERE id = ?")
        .bind(now, quote.id),
    ];

    for (const line of quote.items) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO bill_items (
              id, bill_id, item_id, sort_order, name, description,
              unit, qty, unit_price, tax_rate, line_total, custom_attributes_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newId(),
            billId,
            line.itemId,
            line.sortOrder,
            line.name,
            line.description,
            line.unit,
            line.qty,
            line.unitPrice,
            line.taxRate,
            line.lineTotal,
            JSON.stringify(line.customAttributes),
          ),
      );
    }

    await this.db.batch(stmts);
    const created = await this.getBill(billId);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return created;
  }

  // ── Bills ───────────────────────────────────────────────────────────

  async listBills(filter?: ListBillsFilter): Promise<PaginatedResult<Bill>> {
    return this.listDocumentsPaginated(
      'bills',
      'bill_number',
      mapBillRow,
      filter,
    );
  }

  async getBill(id: string): Promise<BillWithDetails | null> {
    const row = await this.db
      .prepare('SELECT * FROM bills WHERE id = ?')
      .bind(id)
      .first();
    if (!row) return null;
    return this.hydrateBill(mapBillRow(row));
  }

  async getBillByToken(shareToken: string): Promise<BillWithDetails | null> {
    const row = await this.db
      .prepare('SELECT * FROM bills WHERE share_token = ?')
      .bind(shareToken)
      .first();
    if (!row) return null;
    return this.hydrateBill(mapBillRow(row));
  }

  private async hydrateBill(bill: Bill): Promise<BillWithDetails> {
    const [itemsRes, paymentsRes] = await Promise.all([
      this.db
        .prepare(
          'SELECT * FROM bill_items WHERE bill_id = ? ORDER BY sort_order ASC',
        )
        .bind(bill.id)
        .all(),
      this.db
        .prepare(
          'SELECT * FROM payments WHERE bill_id = ? ORDER BY paid_at ASC, created_at ASC',
        )
        .bind(bill.id)
        .all(),
    ]);

    const items = itemsRes.results.map(mapLineItemRow);
    const payments = paymentsRes.results.map(mapPaymentRow);
    const paymentBreakdown = computePaymentBreakdown(bill.totalAmount, payments);

    return {
      ...bill,
      items,
      paymentBreakdown,
    };
  }

  async createBill(input: CreateBillInput): Promise<BillWithDetails> {
    const config = await this.getConfig();
    const id = newId();
    const now = nowIso();
    const issuedAt = input.issuedAt ?? now;

    const { discounts, totals } = this.computeWithDiscounts(
      input.items,
      input.discounts,
      input.discountAmount ?? 0,
      config.taxMode,
    );

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO bills (
            id, bill_number, source_quote_id, customer_id, customer_snapshot_json,
            status, discount_amount, discounts_json, subtotal, tax_amount, total_amount,
            share_token, issued_at, finalized_at, notes, custom_fields_json,
            created_at, updated_at
          ) VALUES (?, NULL, NULL, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          input.customerId ?? null,
          JSON.stringify(input.customerSnapshot),
          totals.discountAmount,
          JSON.stringify(discounts),
          totals.subtotal,
          totals.taxAmount,
          totals.totalAmount,
          newShareToken(),
          issuedAt,
          input.notes ?? '',
          JSON.stringify(input.customFields ?? {}),
          now,
          now,
        ),
    ];

    input.items.forEach((line, idx) => {
      const calc = totals.lines[idx]!;
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO bill_items (
              id, bill_id, item_id, sort_order, name, description,
              unit, qty, unit_price, tax_rate, line_total, custom_attributes_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newId(),
            id,
            line.itemId ?? null,
            line.sortOrder ?? idx,
            line.name,
            line.description ?? '',
            line.unit ?? 'pcs',
            line.qty,
            roundMoney(line.unitPrice),
            line.taxRate ?? 0,
            calc.lineTotal,
            JSON.stringify(line.customAttributes ?? {}),
          ),
      );
    });

    await this.db.batch(stmts);
    const created = await this.getBill(id);
    if (!created) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return created;
  }

  async updateBill(
    id: string,
    input: UpdateBillInput,
  ): Promise<BillWithDetails> {
    const current = await this.getBill(id);
    if (!current) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }
    if (!canEditBill(current.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        'Only draft bills can be edited',
        409,
      );
    }

    const config = await this.getConfig();
    const linesInput: DocumentLineItemInput[] =
      input.items ??
      current.items.map((l) => ({
        itemId: l.itemId,
        sortOrder: l.sortOrder,
        name: l.name,
        description: l.description,
        unit: l.unit,
        qty: l.qty,
        unitPrice: l.unitPrice,
        taxRate: l.taxRate,
        customAttributes: l.customAttributes,
      }));

    const discountsSource =
      input.discounts !== undefined
        ? input.discounts
        : input.discountAmount !== undefined
          ? []
          : current.discounts;
    const { discounts, totals } = this.computeWithDiscounts(
      linesInput,
      discountsSource,
      input.discountAmount ?? current.discountAmount,
      config.taxMode,
    );
    assertTotalCoversPayments(
      totals.totalAmount,
      current.totalAmount,
      current.paymentBreakdown.totalPaid,
    );
    const now = nowIso();

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `UPDATE bills SET
            customer_id = ?,
            customer_snapshot_json = ?,
            discount_amount = ?,
            discounts_json = ?,
            subtotal = ?,
            tax_amount = ?,
            total_amount = ?,
            issued_at = ?,
            notes = ?,
            custom_fields_json = ?,
            updated_at = ?
          WHERE id = ?`,
        )
        .bind(
          input.customerId !== undefined ? input.customerId : current.customerId,
          JSON.stringify(input.customerSnapshot ?? current.customerSnapshot),
          totals.discountAmount,
          JSON.stringify(discounts),
          totals.subtotal,
          totals.taxAmount,
          totals.totalAmount,
          input.issuedAt ?? current.issuedAt,
          input.notes ?? current.notes,
          JSON.stringify(input.customFields ?? current.customFields),
          now,
          id,
        ),
    ];

    if (
      input.items !== undefined ||
      input.discountAmount !== undefined ||
      input.discounts !== undefined
    ) {
      stmts.push(
        this.db.prepare('DELETE FROM bill_items WHERE bill_id = ?').bind(id),
      );
      linesInput.forEach((line, idx) => {
        const calc = totals.lines[idx]!;
        stmts.push(
          this.db
            .prepare(
              `INSERT INTO bill_items (
                id, bill_id, item_id, sort_order, name, description,
                unit, qty, unit_price, tax_rate, line_total, custom_attributes_json
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              newId(),
              id,
              line.itemId ?? null,
              line.sortOrder ?? idx,
              line.name,
              line.description ?? '',
              line.unit ?? 'pcs',
              line.qty,
              roundMoney(line.unitPrice),
              line.taxRate ?? 0,
              calc.lineTotal,
              JSON.stringify(line.customAttributes ?? {}),
            ),
        );
      });
    }

    await this.db.batch(stmts);
    const updated = await this.getBill(id);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return updated;
  }

  async finalizeBill(
    id: string,
    input: FinalizeBillInput,
  ): Promise<BillWithDetails> {
    const bill = await this.getBill(id);
    if (!bill) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }
    if (!canFinalizeBill(bill.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        `Bill cannot be finalized in status '${bill.status}'`,
        409,
      );
    }

    const config = await this.getConfig();
    const newPaid = roundMoney(input.paidAmount);
    const totalPaidAfter = roundMoney(bill.paymentBreakdown.totalPaid + newPaid);

    if (config.requirePaymentBeforeBill && totalPaidAfter <= 0) {
      throw new BillcraftError(
        'PAYMENT_REQUIRED',
        'Enter the amount received. A payment is needed before this bill can be issued.',
        422,
      );
    }
    if (totalPaidAfter > bill.totalAmount) {
      throw new BillcraftError(
        'OVERPAYMENT',
        `Payment exceeds bill balance: maximum payable is ${bill.paymentBreakdown.balanceDue}`,
        422,
      );
    }

    const now = nowIso();
    const paidAt = input.paidAt ?? now;
    const nextStatus = resolveBillStatusAfterPayment(
      bill.totalAmount,
      totalPaidAfter,
    );

    // The number is taken inside the batch, so a failed finalize never leaves a gap,
    // and every write requires the bill to still be a draft, so a repeated finalize
    // is a no-op. printf('%04d') matches formatDocNumber's padding.
    const stillDraft =
      "EXISTS (SELECT 1 FROM bills WHERE id = ? AND status = 'draft')";
    const nextNumber =
      "(SELECT next_number FROM doc_sequences WHERE doc_type = 'bill')";

    const stmts: D1PreparedStatementLike[] = [
      this.db.prepare(
        "INSERT OR IGNORE INTO doc_sequences (doc_type, next_number) VALUES ('bill', 1)",
      ),
    ];

    // Stock deduction if enabled
    if (config.enableStockTracking) {
      const itemIds = [
        ...new Set(
          bill.items.map((l) => l.itemId).filter((itemId): itemId is string => !!itemId),
        ),
      ];
      if (itemIds.length > 0) {
        const itemMap = new Map<string, Item>();
        for (const chunk of chunkArray(itemIds)) {
          const placeholders = chunk.map(() => '?').join(',');
          const itemsRes = await this.db
            .prepare(`SELECT * FROM items WHERE id IN (${placeholders})`)
            .bind(...chunk)
            .all();
          for (const r of itemsRes.results) {
            itemMap.set(String(r.id), mapItemRow(r));
          }
        }

        // Aggregate requested qty per itemId so duplicate lines on the same bill cannot bypass stock checks
        const requestedByItem = new Map<string, number>();
        for (const line of bill.items) {
          if (!line.itemId) continue;
          const catalogItem = itemMap.get(line.itemId);
          if (!catalogItem || !catalogItem.trackStock) continue;
          requestedByItem.set(
            line.itemId,
            roundQty((requestedByItem.get(line.itemId) ?? 0) + line.qty),
          );
        }

        for (const [itemId, totalQty] of requestedByItem.entries()) {
          const catalogItem = itemMap.get(itemId)!;
          if (!config.allowNegativeStock && catalogItem.stockQty < totalQty) {
            throw new BillcraftError(
              'INSUFFICIENT_STOCK',
              `Insufficient stock for '${catalogItem.name}': available ${catalogItem.stockQty}, requested ${totalQty}`,
              409,
            );
          }

          stmts.push(
            this.db
              .prepare(
                `UPDATE items SET stock_qty = ROUND(stock_qty - ?, 6), updated_at = ?
                 WHERE id = ? AND ${stillDraft}`,
              )
              .bind(totalQty, now, catalogItem.id, bill.id),
            this.db
              .prepare(
                `INSERT INTO stock_movements (id, item_id, delta_qty, reason, ref_id, note, created_at)
                 SELECT ?, ?, ?, 'bill_finalize', ?, 'Finalized ' || ? || printf('%04d', ${nextNumber}), ?
                 WHERE ${stillDraft}`,
              )
              .bind(
                newId(),
                catalogItem.id,
                -totalQty,
                bill.id,
                config.billPrefix,
                now,
                bill.id,
              ),
          );
        }
      }
    }

    // Record payment if paidAmount > 0
    if (newPaid > 0) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO payments (
              id, quote_id, bill_id, amount, payment_method, transaction_ref,
              notes, is_token_advance, paid_at, created_at
            ) SELECT ?, NULL, ?, ?, ?, ?, ?, 0, ?, ? WHERE ${stillDraft}`,
          )
          .bind(
            newId(),
            bill.id,
            newPaid,
            input.paymentMethod ?? null,
            input.transactionRef ?? '',
            input.notes ?? '',
            paidAt,
            now,
            bill.id,
          ),
      );
    }

    stmts.push(
      this.db
        .prepare(
          `UPDATE doc_sequences SET next_number = next_number + 1
           WHERE doc_type = 'bill' AND ${stillDraft}`,
        )
        .bind(bill.id),
      this.db
        .prepare(
          `UPDATE bills SET
            bill_number = ? || printf('%04d', ${nextNumber} - 1),
            status = ?,
            finalized_at = ?,
            updated_at = ?
          WHERE id = ? AND status = 'draft'`,
        )
        .bind(config.billPrefix, nextStatus, now, now, bill.id),
    );

    await this.db.batch(stmts);
    const finalized = await this.getBill(bill.id);
    if (!finalized) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return finalized;
  }

  async recordBillPayment(
    billId: string,
    input: RecordPaymentInput,
  ): Promise<BillWithDetails> {
    const bill = await this.getBill(billId);
    if (!bill) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }
    if (!canRecordBillPayment(bill.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        `Cannot record payment on bill in status '${bill.status}'`,
        409,
      );
    }

    const now = nowIso();
    const paidAt = input.paidAt ?? now;
    const amount = roundMoney(input.amount);
    const nextTotalPaid = roundMoney(bill.paymentBreakdown.totalPaid + amount);
    if (nextTotalPaid > bill.totalAmount) {
      throw new BillcraftError(
        'OVERPAYMENT',
        `Payment exceeds bill balance: maximum payable is ${bill.paymentBreakdown.balanceDue}`,
        422,
      );
    }
    const nextStatus = resolveBillStatusAfterPayment(
      bill.totalAmount,
      nextTotalPaid,
    );

    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO payments (
            id, quote_id, bill_id, amount, payment_method, transaction_ref,
            notes, is_token_advance, paid_at, created_at
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .bind(
          newId(),
          billId,
          amount,
          input.paymentMethod ?? null,
          input.transactionRef ?? '',
          input.notes ?? '',
          paidAt,
          now,
        ),
      this.db
        .prepare('UPDATE bills SET status = ?, updated_at = ? WHERE id = ?')
        .bind(nextStatus, now, billId),
    ]);

    const updated = await this.getBill(billId);
    if (!updated) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return updated;
  }

  async voidBill(id: string): Promise<BillWithDetails> {
    const bill = await this.getBill(id);
    if (!bill) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }
    if (!canVoidBill(bill.status)) {
      throw new BillcraftError(
        'INVALID_STATE',
        `Bill cannot be discarded in status '${bill.status}'`,
        409,
      );
    }

    const now = nowIso();
    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare("UPDATE bills SET status = 'void', updated_at = ? WHERE id = ?")
        .bind(now, id),
    ];

    // Reopen the source quote and hand its advance back, so it can be billed again
    if (bill.sourceQuoteId) {
      stmts.push(
        this.db
          .prepare(
            'UPDATE payments SET bill_id = NULL WHERE bill_id = ? AND quote_id = ?',
          )
          .bind(id, bill.sourceQuoteId),
        this.db
          .prepare(
            `UPDATE quotes SET
              status = CASE WHEN revised_after_response = 1 THEN 'sent' ELSE 'accepted' END,
              updated_at = ?
            WHERE id = ? AND status = 'converted'`,
          )
          .bind(now, bill.sourceQuoteId),
      );
    }

    // Restore stock based on recorded bill_finalize movements (even if stock tracking was later toggled off)
    const finalizedMovementsRes = await this.db
      .prepare(
        "SELECT item_id, delta_qty FROM stock_movements WHERE ref_id = ? AND reason = 'bill_finalize'",
      )
      .bind(bill.id)
      .all();

    for (const row of finalizedMovementsRes.results) {
      const itemId = String(row.item_id);
      const restoreQty = roundQty(-Number(row.delta_qty ?? 0));
      if (restoreQty <= 0) continue;

      stmts.push(
        this.db
          .prepare(
            'UPDATE items SET stock_qty = ROUND(stock_qty + ?, 6), updated_at = ? WHERE id = ?',
          )
          .bind(restoreQty, now, itemId),
        this.db
          .prepare(
            `INSERT INTO stock_movements (id, item_id, delta_qty, reason, ref_id, note, created_at)
             VALUES (?, ?, ?, 'bill_void', ?, ?, ?)`,
          )
          .bind(
            newId(),
            itemId,
            restoreQty,
            bill.id,
            `Discarded ${bill.billNumber ?? bill.id}`,
            now,
          ),
      );
    }

    await this.db.batch(stmts);
    const voided = await this.getBill(id);
    if (!voided) throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    return voided;
  }

  // ── Summary ─────────────────────────────────────────────────────────

  async getSummary(range?: SummaryRange): Promise<DashboardSummary> {
    const quoteClauses: string[] = [];
    const quoteParams: unknown[] = [];
    const billClauses: string[] = ["status IN ('finalized', 'partially_paid', 'paid')"];
    const billParams: unknown[] = [];
    const payClauses: string[] = [];
    const payParams: unknown[] = [];

    if (range?.from) {
      quoteClauses.push('issued_at >= ?');
      quoteParams.push(range.from);
      billClauses.push('issued_at >= ?');
      billParams.push(range.from);
      payClauses.push('paid_at >= ?');
      payParams.push(range.from);
    }
    if (range?.to) {
      const normalizedTo = normalizeEndDate(range.to);
      quoteClauses.push('issued_at <= ?');
      quoteParams.push(normalizedTo);
      billClauses.push('issued_at <= ?');
      billParams.push(normalizedTo);
      payClauses.push('paid_at <= ?');
      payParams.push(normalizedTo);
    }

    const qWhere =
      quoteClauses.length > 0 ? `WHERE ${quoteClauses.join(' AND ')}` : '';
    const bWhere = `WHERE ${billClauses.join(' AND ')}`;
    const pWhere =
      payClauses.length > 0 ? `WHERE ${payClauses.join(' AND ')}` : '';

    const [
      quotesRes,
      billsRes,
      paymentsRes,
      itemsRes,
      categoriesRes,
      customersRes,
      billItemsRes,
    ] = await Promise.all([
      this.db.prepare(`SELECT * FROM quotes ${qWhere}`).bind(...quoteParams).all(),
      this.db.prepare(`SELECT * FROM bills ${bWhere}`).bind(...billParams).all(),
      this.db
        .prepare(
          `SELECT p.* FROM payments p
           LEFT JOIN bills b ON p.bill_id = b.id
           WHERE (b.id IS NULL OR b.status != 'void')${payClauses.length > 0 ? ` AND ${payClauses.map((c) => `p.${c}`).join(' AND ')}` : ''}`,
        )
        .bind(...payParams)
        .all(),
      this.db.prepare('SELECT * FROM items WHERE is_active = 1').all(),
      this.db.prepare('SELECT * FROM categories').all(),
      this.db.prepare('SELECT * FROM customers').all(),
      this.db
        .prepare(
          `SELECT bi.item_id, bi.line_total, i.category_id
           FROM bill_items bi
           JOIN bills b ON bi.bill_id = b.id
           LEFT JOIN items i ON bi.item_id = i.id
           ${bWhere.replace(/issued_at/g, 'b.issued_at').replace(/status/g, 'b.status')}`,
        )
        .bind(...billParams)
        .all(),
    ]);

    const quotes = quotesRes.results.map(mapQuoteRow);
    const bills = billsRes.results.map(mapBillRow);
    const payments = paymentsRes.results.map(mapPaymentRow);
    const items = itemsRes.results.map(mapItemRow);
    const categories = categoriesRes.results.map(mapCategoryRow);
    const customers = customersRes.results.map(mapCustomerRow);

    // Quotes summary
    const byStatus: Record<QuoteStatus, number> = {
      draft: 0,
      sent: 0,
      accepted: 0,
      converted: 0,
      rejected: 0,
      expired: 0,
    };
    let quoteTotalValue = 0;
    for (const q of quotes) {
      byStatus[q.status] = (byStatus[q.status] ?? 0) + 1;
      quoteTotalValue += q.totalAmount;
    }
    const conversionRate =
      quotes.length > 0
        ? roundMoney(((byStatus.converted ?? 0) / quotes.length) * 100)
        : 0;

    // Bills & Payments summary
    const totalBilled = roundMoney(
      bills.reduce((sum, b) => sum + b.totalAmount, 0),
    );
    let tokenCollected = 0;
    let billCollected = 0;
    const trendMap = new Map<string, { billed: number; collected: number }>();

    for (const b of bills) {
      const day = b.issuedAt.slice(0, 10);
      const entry = trendMap.get(day) ?? { billed: 0, collected: 0 };
      entry.billed = roundMoney(entry.billed + b.totalAmount);
      trendMap.set(day, entry);
    }

    for (const p of payments) {
      if (p.isTokenAdvance) tokenCollected += p.amount;
      else billCollected += p.amount;

      const day = p.paidAt.slice(0, 10);
      const entry = trendMap.get(day) ?? { billed: 0, collected: 0 };
      entry.collected = roundMoney(entry.collected + p.amount);
      trendMap.set(day, entry);
    }

    tokenCollected = roundMoney(tokenCollected);
    billCollected = roundMoney(billCollected);
    const totalCollected = roundMoney(tokenCollected + billCollected);

    // Compute receivables per active bill via chunked IN queries (respecting D1 100-param limit)
    const activeBillIds = bills.map((b) => b.id);
    const paidByBill = new Map<string, number>();
    for (const chunk of chunkArray(activeBillIds)) {
      const ph = chunk.map(() => '?').join(',');
      const allBillPaymentsRes = await this.db
        .prepare(
          `SELECT bill_id, SUM(amount) as paid_sum FROM payments WHERE bill_id IN (${ph}) GROUP BY bill_id`,
        )
        .bind(...chunk)
        .all();
      for (const row of allBillPaymentsRes.results) {
        if (row.bill_id) {
          paidByBill.set(String(row.bill_id), Number(row.paid_sum ?? 0));
        }
      }
    }

    const outstandingReceivables = roundMoney(
      bills.reduce(
        (sum, b) =>
          sum + Math.max(0, b.totalAmount - (paidByBill.get(b.id) ?? 0)),
        0,
      ),
    );
    const dailyTrend = [...trendMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, billed: v.billed, collected: v.collected }));

    // Inventory summary
    const totalStockValuation = roundMoney(
      items.reduce(
        (sum, item) => sum + Math.max(0, item.stockQty) * item.purchasePrice,
        0,
      ),
    );
    const lowStockItems = items
      .filter((i) => i.trackStock && i.stockQty <= i.lowStockThreshold)
      .map((i) => ({
        id: i.id,
        name: i.name,
        code: i.code,
        stockQty: i.stockQty,
        lowStockThreshold: i.lowStockThreshold,
        unit: i.unit,
      }));

    const catNameMap = new Map(categories.map((c) => [c.id, c.name]));
    const catAgg = new Map<
      string,
      {
        categoryId: string | null;
        categoryName: string;
        itemCount: number;
        stockValuation: number;
        salesTotal: number;
      }
    >();

    for (const item of items) {
      const key = item.categoryId ?? '__uncategorized__';
      const entry = catAgg.get(key) ?? {
        categoryId: item.categoryId,
        categoryName: item.categoryId
          ? (catNameMap.get(item.categoryId) ?? 'Unknown')
          : 'Uncategorized',
        itemCount: 0,
        stockValuation: 0,
        salesTotal: 0,
      };
      entry.itemCount += 1;
      entry.stockValuation = roundMoney(
        entry.stockValuation + Math.max(0, item.stockQty) * item.purchasePrice,
      );
      catAgg.set(key, entry);
    }

    for (const row of billItemsRes.results) {
      const catId = row.category_id ? String(row.category_id) : null;
      const key = catId ?? '__uncategorized__';
      const entry = catAgg.get(key) ?? {
        categoryId: catId,
        categoryName: catId
          ? (catNameMap.get(catId) ?? 'Unknown')
          : 'Uncategorized',
        itemCount: 0,
        stockValuation: 0,
        salesTotal: 0,
      };
      entry.salesTotal = roundMoney(
        entry.salesTotal + Number(row.line_total ?? 0),
      );
      catAgg.set(key, entry);
    }

    // Customer summary
    const custBilled = new Map<string, number>();
    const custPaid = new Map<string, number>();
    const billToCust = new Map<string, string>();
    for (const b of bills) {
      if (b.customerId) {
        billToCust.set(b.id, b.customerId);
        custBilled.set(
          b.customerId,
          roundMoney((custBilled.get(b.customerId) ?? 0) + b.totalAmount),
        );
      }
    }
    for (const p of payments) {
      if (p.billId) {
        const cid = billToCust.get(p.billId);
        if (cid) {
          custPaid.set(cid, roundMoney((custPaid.get(cid) ?? 0) + p.amount));
        }
      }
    }

    const topCustomers = customers
      .map((c) => {
        const billed = custBilled.get(c.id) ?? 0;
        const paid = custPaid.get(c.id) ?? 0;
        return {
          customerId: c.id,
          name: c.name,
          totalBilled: billed,
          totalPaid: paid,
          outstandingBalance: roundMoney(Math.max(0, billed - paid)),
        };
      })
      .sort((a, b) => b.totalBilled - a.totalBilled)
      .slice(0, 10);

    return {
      range: { from: range?.from ?? null, to: range?.to ?? null },
      quotes: {
        count: quotes.length,
        totalValue: roundMoney(quoteTotalValue),
        byStatus,
        conversionRate,
      },
      bills: {
        count: bills.length,
        totalBilled,
        totalCollected,
        tokenCollected,
        billCollected,
        outstandingReceivables,
        dailyTrend,
      },
      inventory: {
        totalSkus: items.length,
        totalStockValuation,
        lowStockItems,
        categoryBreakdown: [...catAgg.values()],
      },
      customers: {
        totalCustomers: customers.length,
        topCustomers,
      },
    };
  }
}
