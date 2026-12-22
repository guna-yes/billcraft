import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import {
  D1BillcraftRepository,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
} from '@guna-yes/billcraft-adapter-d1';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBillcraftApp } from '../app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationSql = [
  readFileSync(
    resolve(__dirname, '../../../adapter-d1/migrations/0001_init.sql'),
    'utf8',
  ),
  readFileSync(
    resolve(__dirname, '../../../adapter-d1/migrations/0002_layout_config.sql'),
    'utf8',
  ),
  readFileSync(
    resolve(__dirname, '../../../adapter-d1/migrations/0003_separate_terms.sql'),
    'utf8',
  ),
  readFileSync(
    resolve(__dirname, '../../../adapter-d1/migrations/0004_document_discounts.sql'),
    'utf8',
  ),
  readFileSync(
    resolve(__dirname, '../../../adapter-d1/migrations/0005_owner_signature.sql'),
    'utf8',
  ),
].join('\n');

/**
 * Lightweight in-memory SQLite shim implementing D1DatabaseLike for tests.
 */
function createSqliteD1Shim(): D1DatabaseLike {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const assertParamLimit = (values: SQLInputValue[]) => {
    if (values.length > 100) {
      throw new Error(
        `D1_ERROR: too many SQL variables (${values.length} > 100)`,
      );
    }
  };

  type InternalStmt = D1PreparedStatementLike & { _runSync: () => D1ResultLike<any> };

  const makeStmt = (
    query: string,
    boundValues: SQLInputValue[] = [],
  ): InternalStmt => ({
    bind(...values: unknown[]) {
      const next = values as SQLInputValue[];
      assertParamLimit(next);
      return makeStmt(query, next);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = sqlite.prepare(query);
      const row = stmt.get(...boundValues) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      const stmt = sqlite.prepare(query);
      const rows = stmt.all(...boundValues) as T[];
      return { results: rows, success: true };
    },
    _runSync() {
      const stmt = sqlite.prepare(query);
      stmt.run(...boundValues);
      return { results: [], success: true };
    },
    async run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
      return this._runSync();
    },
  });

  return {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatementLike[],
    ): Promise<D1ResultLike<T>[]> {
      sqlite.exec('BEGIN');
      try {
        const results: D1ResultLike<T>[] = [];
        for (const s of statements) {
          results.push((s as InternalStmt)._runSync());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);
    },
  };
}

describe('Billcraft backend + D1 integration', () => {
  let app: ReturnType<typeof createBillcraftApp>;

  beforeEach(async () => {
    const db = createSqliteD1Shim();
    await db.exec(migrationSql);
    const repo = new D1BillcraftRepository(db);
    app = createBillcraftApp(repo);
  });

  async function req(
    path: string,
    init?: { method?: string; body?: unknown },
  ): Promise<{ status: number; data: any }> {
    const res = await app.request(path, {
      method: init?.method ?? 'GET',
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('handles full quote -> token -> convert -> edit draft -> finalize -> pay -> void flow', async () => {
    // 1. Update config (enable stock tracking, UPI, terms)
    const cfgRes = await req('/config', {
      method: 'PUT',
      body: {
        businessName: 'Teak & Craft Furniture',
        currency: 'INR',
        taxMode: 'gst',
        enableStockTracking: true,
        allowNegativeStock: false,
        requirePaymentBeforeBill: true,
        upiId: 'teakcraft@upi',
        upiPayeeName: 'Teak & Craft',
        termsAndConditions: '50% advance on order confirmation.',
      },
    });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.data.businessName).toBe('Teak & Craft Furniture');

    // 2. Create category & items (one tracked, one untracked)
    const catRes = await req('/categories', {
      method: 'POST',
      body: { name: 'Sofas' },
    });
    expect(catRes.status).toBe(201);

    const sofaRes = await req('/items', {
      method: 'POST',
      body: {
        categoryId: catRes.data.id,
        code: 'SOFA-3S',
        name: '3-Seater Teak Sofa',
        purchasePrice: 12000,
        sellPrice: 20000,
        taxRate: 18,
        trackStock: true,
        stockQty: 5,
        lowStockThreshold: 2,
      },
    });
    expect(sofaRes.status).toBe(201);

    const deliveryRes = await req('/items', {
      method: 'POST',
      body: {
        name: 'Local Delivery',
        sellPrice: 500,
        taxRate: 0,
        trackStock: false,
      },
    });
    expect(deliveryRes.status).toBe(201);

    // Deleting category with items should fail with 409
    const delCatRes = await req(`/categories/${catRes.data.id}`, {
      method: 'DELETE',
    });
    expect(delCatRes.status).toBe(409);

    // 3. Create customer
    const custRes = await req('/customers', {
      method: 'POST',
      body: { name: 'Ramesh Traders', phone: '9876543210' },
    });
    expect(custRes.status).toBe(201);

    // 4. Create quote requesting 2 sofas (no stock deduction yet)
    const quoteRes = await req('/quotes', {
      method: 'POST',
      body: {
        customerId: custRes.data.id,
        customerSnapshot: { name: 'Ramesh Traders', phone: '9876543210' },
        items: [
          {
            itemId: sofaRes.data.id,
            name: '3-Seater Teak Sofa',
            qty: 2,
            unitPrice: 20000,
            taxRate: 18,
          },
          {
            itemId: deliveryRes.data.id,
            name: 'Local Delivery',
            qty: 1,
            unitPrice: 500,
            taxRate: 0,
          },
        ],
      },
    });
    expect(quoteRes.status).toBe(201);
    expect(quoteRes.data.quoteNumber).toBe('QT-0001');
    expect(quoteRes.data.totalAmount).toBe(47700); // (40000 + 7200) + 500
    expect(quoteRes.data.lowStockWarnings).toHaveLength(0);

    // Verify stock untouched after quote creation
    const itemsAfterQuote = await req('/items');
    const sofaAfterQuote = itemsAfterQuote.data.items.find(
      (i: any) => i.id === sofaRes.data.id,
    );
    expect(sofaAfterQuote.stockQty).toBe(5);

    // 5. Duplicate quote
    const dupRes = await req(`/quotes/${quoteRes.data.id}/duplicate`, {
      method: 'POST',
    });
    expect(dupRes.status).toBe(201);
    expect(dupRes.data.quoteNumber).toBe('QT-0002');

    // 6. Public quote view + customer accept
    const pubQuoteRes = await req(
      `/public/quotes/${quoteRes.data.shareToken}`,
    );
    expect(pubQuoteRes.status).toBe(200);
    expect(pubQuoteRes.data.upiUri).toContain('am=47700.00');

    const acceptRes = await req(
      `/public/quotes/${quoteRes.data.shareToken}/accept`,
      { method: 'POST' },
    );
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.data.status).toBe('accepted');

    // 7. Record token payment on quote (amount mandatory, method optional)
    const tokenPayRes = await req(`/quotes/${quoteRes.data.id}/payments`, {
      method: 'POST',
      body: { amount: 10000, paymentMethod: 'upi', notes: 'Booking token' },
    });
    expect(tokenPayRes.status).toBe(201);
    expect(tokenPayRes.data.isTokenAdvance).toBe(true);

    // 8. Convert quote to draft bill
    const convRes = await req(`/quotes/${quoteRes.data.id}/convert`, {
      method: 'POST',
    });
    expect(convRes.status).toBe(201);
    expect(convRes.data.status).toBe('draft');
    expect(convRes.data.billNumber).toBeNull();
    expect(convRes.data.paymentBreakdown.tokenPaid).toBe(10000);
    expect(convRes.data.paymentBreakdown.balanceDue).toBe(37700);

    // 9. Edit draft bill (add discount)
    const editBillRes = await req(`/bills/${convRes.data.id}`, {
      method: 'PATCH',
      body: { discountAmount: 700 },
    });
    expect(editBillRes.status).toBe(200);
    expect(editBillRes.data.totalAmount).toBe(46875.56);

    // 10. Finalize bill with partial payment (20000 + 10000 token = 30000)
    const finRes = await req(`/bills/${convRes.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 20000, paymentMethod: 'cash' },
    });
    expect(finRes.status).toBe(200);
    expect(finRes.data.billNumber).toBe('INV-0001');
    expect(finRes.data.status).toBe('partially_paid');
    expect(finRes.data.paymentBreakdown.tokenPaid).toBe(10000);
    expect(finRes.data.paymentBreakdown.billPaid).toBe(20000);
    expect(finRes.data.paymentBreakdown.totalPaid).toBe(30000);
    expect(finRes.data.paymentBreakdown.balanceDue).toBe(16875.56);
    expect(finRes.data.paymentBreakdown.payments).toHaveLength(2);

    // Verify stock deducted from 5 -> 3
    const movementsRes = await req(`/items/${sofaRes.data.id}/movements`);
    expect(movementsRes.status).toBe(200);
    expect(movementsRes.data.some((m: any) => m.reason === 'bill_finalize' && m.deltaQty === -2)).toBe(true);

    // Editing finalized bill must fail
    const editFinalRes = await req(`/bills/${convRes.data.id}`, {
      method: 'PATCH',
      body: { notes: 'Should fail' },
    });
    expect(editFinalRes.status).toBe(409);

    // 11. Pay remaining balance -> status becomes 'paid'
    const payRestRes = await req(`/bills/${convRes.data.id}/payments`, {
      method: 'POST',
      body: { amount: 16875.56 },
    });
    expect(payRestRes.status).toBe(201);
    expect(payRestRes.data.status).toBe('paid');
    expect(payRestRes.data.paymentBreakdown.balanceDue).toBe(0);

    // 12. Summary endpoint
    const summaryRes = await req('/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.data.quotes.count).toBe(2);
    expect(summaryRes.data.quotes.conversionRate).toBe(50);
    expect(summaryRes.data.bills.totalBilled).toBe(46875.56);
    expect(summaryRes.data.bills.totalCollected).toBe(46875.56);
    expect(summaryRes.data.bills.tokenCollected).toBe(10000);
    expect(summaryRes.data.bills.billCollected).toBe(36875.56);

    // 13. Void bill -> stock restored
    const voidRes = await req(`/bills/${convRes.data.id}/void`, {
      method: 'POST',
    });
    expect(voidRes.status).toBe(200);
    expect(voidRes.data.status).toBe('void');

    const itemsAfterVoid = await req('/items');
    const sofaAfterVoid = itemsAfterVoid.data.items.find(
      (i: any) => i.id === sofaRes.data.id,
    );
    expect(sofaAfterVoid.stockQty).toBe(5);
  });

  it('enforces payment-first rule on direct bill finalization when enabled', async () => {
    const billRes = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Walk-in' },
        items: [{ name: 'Chair', qty: 1, unitPrice: 1000 }],
      },
    });
    expect(billRes.status).toBe(201);

    const finRes = await req(`/bills/${billRes.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });
    expect(finRes.status).toBe(422);
    expect(finRes.data.error.code).toBe('PAYMENT_REQUIRED');
  });

  it('allows deleting draft quotes, blocks deleting converted quotes, and allows editing converted quotes', async () => {
    const q1 = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Draft Customer' },
        items: [{ name: 'Desk', qty: 1, unitPrice: 5000 }],
      },
    });
    expect(q1.status).toBe(201);

    // Draft quote can be deleted
    const delDraft = await req(`/quotes/${q1.data.id}`, { method: 'DELETE' });
    expect(delDraft.status).toBe(200);
    expect(delDraft.data.deleted).toBe(true);

    // Create and convert another quote
    const q2 = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Converted Customer' },
        items: [{ name: 'Table', qty: 1, unitPrice: 8000 }],
      },
    });
    const conv = await req(`/quotes/${q2.data.id}/convert`, { method: 'POST' });
    expect(conv.status).toBe(201);

    // Converted quote cannot be deleted
    const delConv = await req(`/quotes/${q2.data.id}`, { method: 'DELETE' });
    expect(delConv.status).toBe(409);

    // Converted quote CAN be edited
    const editConv = await req(`/quotes/${q2.data.id}`, {
      method: 'PATCH',
      body: { notes: 'Updated after conversion' },
    });
    expect(editConv.status).toBe(200);
    expect(editConv.data.notes).toBe('Updated after conversion');

    // Pagination & search
    const pageRes = await req('/quotes?search=Converted&page=1&limit=10');
    expect(pageRes.status).toBe(200);
    expect(pageRes.data.total).toBe(1);
    expect(pageRes.data.items).toHaveLength(1);
    expect(pageRes.data.totalPages).toBe(1);
  });

  it('computes GST on post-discount subtotal and rejects reopening/double-converting quotes', async () => {
    await req('/config', {
      method: 'PUT',
      body: { taxMode: 'gst' },
    });

    const q = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Discount Test' },
        discounts: [{ label: '10% Off', type: 'percent', value: 10 }],
        items: [{ name: 'Chair', qty: 1, unitPrice: 1000, taxRate: 18 }],
      },
    });
    expect(q.status).toBe(201);
    expect(q.data.subtotal).toBe(1000);
    expect(q.data.discountAmount).toBe(100);
    expect(q.data.taxAmount).toBe(162);
    expect(q.data.totalAmount).toBe(1062);

    const conv1 = await req(`/quotes/${q.data.id}/convert`, { method: 'POST' });
    expect(conv1.status).toBe(201);

    // Reopening converted quote status must fail with 409
    const reopen = await req(`/quotes/${q.data.id}`, {
      method: 'PATCH',
      body: { status: 'draft' },
    });
    expect(reopen.status).toBe(409);

    // Second conversion must also fail with 409
    const conv2 = await req(`/quotes/${q.data.id}/convert`, { method: 'POST' });
    expect(conv2.status).toBe(409);
  });

  it('excludes voided bill payments from customer ledger and rejects overpayments', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false },
    });

    const cust = await req('/customers', {
      method: 'POST',
      body: { name: 'Ledger Customer' },
    });

    // Bill 1: 1000, paid 1000, then voided
    const b1 = await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Ledger Customer' },
        items: [{ name: 'Item A', qty: 1, unitPrice: 1000 }],
      },
    });
    await req(`/bills/${b1.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 1000 },
    });
    await req(`/bills/${b1.data.id}/void`, { method: 'POST' });

    // Bill 2: 900, finalized with 0 paid
    const b2 = await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Ledger Customer' },
        items: [{ name: 'Item B', qty: 1, unitPrice: 900 }],
      },
    });
    await req(`/bills/${b2.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });

    // Customer must still owe 900
    const ledger = await req(`/customers/${cust.data.id}/ledger`);
    expect(ledger.status).toBe(200);
    expect(ledger.data.totalBilled).toBe(900);
    expect(ledger.data.totalPaid).toBe(0);
    expect(ledger.data.outstandingBalance).toBe(900);

    // Overpayment on finalize must be rejected with 422
    const b3 = await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Ledger Customer' },
        items: [{ name: 'Item C', qty: 1, unitPrice: 100 }],
      },
    });
    const overFin = await req(`/bills/${b3.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 5000 },
    });
    expect(overFin.status).toBe(422);
    expect(overFin.data.error.code).toBe('OVERPAYMENT');

    // Overpayment on recordBillPayment must be rejected with 422
    const overPay = await req(`/bills/${b2.data.id}/payments`, {
      method: 'POST',
      body: { amount: 950 },
    });
    expect(overPay.status).toBe(422);
    expect(overPay.data.error.code).toBe('OVERPAYMENT');
  });

  it('aggregates duplicate item lines for stock check and restores stock on void even if tracking is later disabled', async () => {
    await req('/config', {
      method: 'PUT',
      body: {
        enableStockTracking: true,
        allowNegativeStock: false,
        requirePaymentBeforeBill: false,
      },
    });

    const item = await req('/items', {
      method: 'POST',
      body: {
        name: 'Oak Plank',
        sellPrice: 500,
        trackStock: true,
        stockQty: 10,
      },
    });

    // Two lines of 6 = 12 requested > 10 available -> 409 INSUFFICIENT_STOCK
    const overBill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Stock Test' },
        items: [
          { itemId: item.data.id, name: 'Oak Plank', qty: 6, unitPrice: 500 },
          { itemId: item.data.id, name: 'Oak Plank', qty: 6, unitPrice: 500 },
        ],
      },
    });
    const overFin = await req(`/bills/${overBill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });
    expect(overFin.status).toBe(409);
    expect(overFin.data.error.code).toBe('INSUFFICIENT_STOCK');

    // Valid bill of 4 -> stock becomes 6
    const validBill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Stock Test' },
        items: [
          { itemId: item.data.id, name: 'Oak Plank', qty: 4, unitPrice: 500 },
        ],
      },
    });
    await req(`/bills/${validBill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 2000 },
    });

    // Turn stock tracking OFF, then void bill -> stock must still restore to 10
    await req('/config', {
      method: 'PUT',
      body: { enableStockTracking: false },
    });
    await req(`/bills/${validBill.data.id}/void`, { method: 'POST' });

    const itemsAfter = await req('/items');
    const updatedItem = itemsAfter.data.items.find(
      (i: any) => i.id === item.data.id,
    );
    expect(updatedItem.stockQty).toBe(10);
  });

  it('handles concurrent quote creation, >100 bills in summary, date-range inclusivity, and expired/public quotes', async () => {
    await req('/config', {
      method: 'PUT',
      body: { enableStockTracking: true, requirePaymentBeforeBill: false },
    });

    // 1. Concurrent quote creation (6 simultaneous requests -> all succeed with unique numbers)
    const concurrentQuotes = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        req('/quotes', {
          method: 'POST',
          body: {
            customerSnapshot: { name: `Concurrent ${i}` },
            items: [{ name: 'Chair', qty: 1, unitPrice: 100 }],
          },
        }),
      ),
    );
    expect(concurrentQuotes.every((r) => r.status === 201)).toBe(true);
    const quoteNumbers = new Set(
      concurrentQuotes.map((r) => r.data.quoteNumber),
    );
    expect(quoteNumbers.size).toBe(6);

    // 2. Expired quote cannot be accepted, and public link hides stock levels
    const item = await req('/items', {
      method: 'POST',
      body: { name: 'Limited Vase', sellPrice: 200, trackStock: true, stockQty: 1 },
    });
    const expiredQuote = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Late Customer' },
        validUntil: '2020-01-01T00:00:00.000Z',
        items: [{ itemId: item.data.id, name: 'Limited Vase', qty: 5, unitPrice: 200 }],
      },
    });
    const pubExpired = await req(`/public/quotes/${expiredQuote.data.shareToken}`);
    expect(pubExpired.status).toBe(200);
    expect(pubExpired.data.quote.lowStockWarnings).toBeUndefined();

    const acceptExpired = await req(
      `/public/quotes/${expiredQuote.data.shareToken}/accept`,
      { method: 'POST' },
    );
    expect(acceptExpired.status).toBe(409);
    expect(acceptExpired.data.error.code).toBe('QUOTE_EXPIRED');

    // 3. Summary with > 100 bills (tests D1 100-param limit) and YYYY-MM-DD 'to' inclusivity
    for (let i = 0; i < 105; i += 1) {
      const b = await req('/bills', {
        method: 'POST',
        body: {
          customerSnapshot: { name: `Bulk ${i}` },
          items: [{ name: 'Item', qty: 1, unitPrice: 10 }],
        },
      });
      await req(`/bills/${b.data.id}/finalize`, {
        method: 'POST',
        body: { paidAmount: 10 },
      });
    }

    const today = new Date().toISOString().slice(0, 10);
    const summaryRes = await req(`/summary?from=${today}&to=${today}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.data.bills.totalBilled).toBe(1050);
    expect(summaryRes.data.bills.totalCollected).toBe(1050);
    expect(summaryRes.data.bills.outstandingReceivables).toBe(0);
  });
});
