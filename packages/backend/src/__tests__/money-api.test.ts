import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  D1BillcraftRepository,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
} from '@guna-yes/billcraft-adapter-d1';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBillcraftApp } from '../app.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationSql = [
  '0001_init.sql',
  '0002_layout_config.sql',
  '0003_separate_terms.sql',
  '0004_document_discounts.sql',
  '0005_owner_signature.sql',
]
  .map((file) =>
    readFileSync(
      resolve(__dirname, `../../../adapter-d1/migrations/${file}`),
      'utf8',
    ),
  )
  .join('\n');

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

  type InternalStmt = D1PreparedStatementLike & {
    _runSync: () => D1ResultLike<any>;
  };

  const makeStmt = (
    query: string,
    boundValues: SQLInputValue[] = [],
  ): InternalStmt => ({
    bind(...values: unknown[]) {
      const next = values as SQLInputValue[];
      assertParamLimit(next);
      return makeStmt(query, next);
    },
    async first<T = Record<string, unknown>>(
      colName?: string,
    ): Promise<T | null> {
      const stmt = sqlite.prepare(query);
      const row = stmt.get(...boundValues) as
        | Record<string, unknown>
        | undefined;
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

describe('Billcraft APIs — Money Operations & Edge Cases', () => {
  let app: ReturnType<typeof createBillcraftApp>;

  beforeEach(async () => {
    const db = createSqliteD1Shim();
    await db.exec(migrationSql);
    app = createBillcraftApp(new D1BillcraftRepository(db));
  });

  async function req(
    path: string,
    init?: { method?: string; body?: unknown; rawBody?: string },
  ): Promise<{ status: number; data: any }> {
    const hasBody = init?.body !== undefined || init?.rawBody !== undefined;
    const res = await app.request(path, {
      method: init?.method ?? 'GET',
      headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
      body:
        init?.rawBody !== undefined
          ? init.rawBody
          : init?.body !== undefined
            ? JSON.stringify(init.body)
            : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('recalculates quote totals across multiple discounts and tax modes on create, patch, and duplicate', async () => {
    await req('/config', {
      method: 'PUT',
      body: { taxMode: 'gst' },
    });

    // 2 * 500 = 1000 (18% GST), 1 * 400 = 400 (5% GST) => subtotal = 1400
    // Discounts: 10% (140) + flat 60 = 200
    const created = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Discount Co' },
        discounts: [
          { label: 'Festive', type: 'percent', value: 10 },
          { label: 'Coupon', type: 'flat', value: 60 },
        ],
        items: [
          { name: 'Desk', qty: 2, unitPrice: 500, taxRate: 18 },
          { name: 'Lamp', qty: 1, unitPrice: 400, taxRate: 5 },
        ],
      },
    });
    expect(created.status).toBe(201);
    expect(created.data.subtotal).toBe(1400);
    expect(created.data.discountAmount).toBe(200);
    // Proportional discount: 1000/1400*200 = 142.86 -> 857.14 * 18% = 154.29
    // Remaining discount: 200 - 142.86 = 57.14 -> 342.86 * 5% = 17.14
    // Total tax = 171.43, Total = 1400 - 200 + 171.43 = 1371.43
    expect(created.data.taxAmount).toBe(171.43);
    expect(created.data.totalAmount).toBe(1371.43);

    // Record a token advance on original quote
    const tok = await req(`/quotes/${created.data.id}/payments`, {
      method: 'POST',
      body: { amount: 300, paymentMethod: 'upi' },
    });
    expect(tok.status).toBe(201);

    // Duplicate must copy totals/discounts as draft, WITHOUT copying token payments
    const dup = await req(`/quotes/${created.data.id}/duplicate`, {
      method: 'POST',
    });
    expect(dup.status).toBe(201);
    expect(dup.data.status).toBe('draft');
    expect(dup.data.totalAmount).toBe(1371.43);
    expect(dup.data.paymentBreakdown.tokenPaid).toBe(0);
    expect(dup.data.paymentBreakdown.balanceDue).toBe(1371.43);

    // Patching quote items and clearing discounts recalculates totals
    const patched = await req(`/quotes/${dup.data.id}`, {
      method: 'PATCH',
      body: {
        discounts: [],
        discountAmount: 0,
        items: [{ name: 'Desk', qty: 1, unitPrice: 500, taxRate: 18 }],
      },
    });
    expect(patched.status).toBe(200);
    expect(patched.data.subtotal).toBe(500);
    expect(patched.data.discountAmount).toBe(0);
    expect(patched.data.taxAmount).toBe(90);
    expect(patched.data.totalAmount).toBe(590);
  });

  it('handles multiple token advances, quote payment state guards, and token-satisfied bill finalization', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: true, taxMode: 'none' },
    });

    const q = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Advance Client' },
        items: [{ name: 'Wardrobe', qty: 1, unitPrice: 10000 }],
      },
    });
    expect(q.status).toBe(201);

    // Invalid token payment amount (<= 0) -> 400
    const zeroPay = await req(`/quotes/${q.data.id}/payments`, {
      method: 'POST',
      body: { amount: 0 },
    });
    expect(zeroPay.status).toBe(400);

    // Missing quote -> 404
    const missingPay = await req('/quotes/nonexistent-id/payments', {
      method: 'POST',
      body: { amount: 500 },
    });
    expect(missingPay.status).toBe(404);

    // Two token payments: 1500 + 2500 = 4000
    await req(`/quotes/${q.data.id}/payments`, {
      method: 'POST',
      body: { amount: 1500, paymentMethod: 'cash' },
    });
    await req(`/quotes/${q.data.id}/payments`, {
      method: 'POST',
      body: { amount: 2500, paymentMethod: 'bank_transfer' },
    });

    const qAfterTok = await req(`/quotes/${q.data.id}`);
    expect(qAfterTok.data.paymentBreakdown.tokenPaid).toBe(4000);
    expect(qAfterTok.data.paymentBreakdown.balanceDue).toBe(6000);

    // Convert to draft bill
    const conv = await req(`/quotes/${q.data.id}/convert`, { method: 'POST' });
    expect(conv.status).toBe(201);
    expect(conv.data.paymentBreakdown.tokenPaid).toBe(4000);
    expect(conv.data.paymentBreakdown.balanceDue).toBe(6000);

    // Token payment on converted quote must fail with 409
    const payConvertedQuote = await req(`/quotes/${q.data.id}/payments`, {
      method: 'POST',
      body: { amount: 500 },
    });
    expect(payConvertedQuote.status).toBe(409);

    // Token payment on rejected quote must also fail with 409
    const rejectedQ = await req('/quotes', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Rejected' },
        status: 'rejected',
        items: [{ name: 'Stool', qty: 1, unitPrice: 500 }],
      },
    });
    const payRejected = await req(`/quotes/${rejectedQ.data.id}/payments`, {
      method: 'POST',
      body: { amount: 100 },
    });
    expect(payRejected.status).toBe(409);

    // Finalizing converted bill with paidAmount: 0 SUCCEEDS even with requirePaymentBeforeBill: true
    // because tokenPaid (4000) > 0!
    const fin = await req(`/bills/${conv.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });
    expect(fin.status).toBe(200);
    expect(fin.data.status).toBe('partially_paid');
    expect(fin.data.billNumber).toBe('INV-0001');
    expect(fin.data.paymentBreakdown.totalPaid).toBe(4000);
    expect(fin.data.paymentBreakdown.balanceDue).toBe(6000);
  });

  it('enforces bill payment state transitions, fractional overpayment guards, and void rules', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false, taxMode: 'flat' },
    });

    const b = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Installment Buyer' },
        items: [{ name: 'Cabinet', qty: 1, unitPrice: 1000, taxRate: 18 }],
      },
    });
    expect(b.status).toBe(201);
    expect(b.data.totalAmount).toBe(1180);

    // Cannot record payment on draft bill -> 409
    const payDraft = await req(`/bills/${b.data.id}/payments`, {
      method: 'POST',
      body: { amount: 100 },
    });
    expect(payDraft.status).toBe(409);

    // Cannot void draft bill -> 409
    const voidDraft = await req(`/bills/${b.data.id}/void`, {
      method: 'POST',
    });
    expect(voidDraft.status).toBe(409);

    // Finalize with 0 payment -> status 'finalized'
    const fin = await req(`/bills/${b.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });
    expect(fin.status).toBe(200);
    expect(fin.data.status).toBe('finalized');

    // Re-finalizing must fail with 409
    const reFin = await req(`/bills/${b.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 0 },
    });
    expect(reFin.status).toBe(409);

    // Partial payment 1: 500 -> 'partially_paid'
    const p1 = await req(`/bills/${b.data.id}/payments`, {
      method: 'POST',
      body: { amount: 500, paymentMethod: 'card' },
    });
    expect(p1.status).toBe(201);
    expect(p1.data.status).toBe('partially_paid');
    expect(p1.data.paymentBreakdown.balanceDue).toBe(680);

    // Fractional overpayment by 0.01 -> 422 OVERPAYMENT
    const overPaisa = await req(`/bills/${b.data.id}/payments`, {
      method: 'POST',
      body: { amount: 680.01 },
    });
    expect(overPaisa.status).toBe(422);
    expect(overPaisa.data.error.code).toBe('OVERPAYMENT');

    // Exact remaining payment: 680 -> 'paid'
    const p2 = await req(`/bills/${b.data.id}/payments`, {
      method: 'POST',
      body: { amount: 680, paymentMethod: 'upi' },
    });
    expect(p2.status).toBe(201);
    expect(p2.data.status).toBe('paid');
    expect(p2.data.paymentBreakdown.balanceDue).toBe(0);

    // Cannot record payment on paid bill -> 409
    const payPaid = await req(`/bills/${b.data.id}/payments`, {
      method: 'POST',
      body: { amount: 1 },
    });
    expect(payPaid.status).toBe(409);

    // Voiding a paid bill succeeds -> 'void'
    const voidPaid = await req(`/bills/${b.data.id}/void`, {
      method: 'POST',
    });
    expect(voidPaid.status).toBe(200);
    expect(voidPaid.data.status).toBe('void');

    // Voiding an already voided bill fails -> 409
    const voidAgain = await req(`/bills/${b.data.id}/void`, {
      method: 'POST',
    });
    expect(voidAgain.status).toBe(409);
  });

  it('allows negative stock when allowNegativeStock is enabled', async () => {
    await req('/config', {
      method: 'PUT',
      body: {
        enableStockTracking: true,
        allowNegativeStock: true,
        requirePaymentBeforeBill: false,
      },
    });

    const item = await req('/items', {
      method: 'POST',
      body: {
        name: 'Custom Timber',
        sellPrice: 250,
        trackStock: true,
        stockQty: 2,
      },
    });

    const bill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Builder' },
        items: [
          { itemId: item.data.id, name: 'Custom Timber', qty: 5, unitPrice: 250 },
        ],
      },
    });

    const fin = await req(`/bills/${bill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 1250 },
    });
    expect(fin.status).toBe(200);

    const itemsAfter = await req('/items');
    const updated = itemsAfter.data.items.find((i: any) => i.id === item.data.id);
    expect(updated.stockQty).toBe(-3);
  });

  it('computes dynamic UPI URI on public bill/quote endpoints and omits it when balanceDue is 0', async () => {
    await req('/config', {
      method: 'PUT',
      body: {
        businessName: 'Craft Studio',
        upiId: 'craft@upi',
        upiPayeeName: 'Craft Studio',
        currency: 'INR',
        requirePaymentBeforeBill: false,
      },
    });

    const bill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Public Viewer' },
        items: [{ name: 'Chair', qty: 1, unitPrice: 2000 }],
      },
    });
    const fin = await req(`/bills/${bill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 500 },
    });

    const pubPartial = await req(`/public/bills/${fin.data.shareToken}`);
    expect(pubPartial.status).toBe(200);
    expect(pubPartial.data.upiUri).toContain('am=1500.00');
    expect(pubPartial.data.upiUri).toContain('pa=craft%40upi');

    // Pay remaining 1500 -> balanceDue becomes 0 -> upiUri becomes null
    await req(`/bills/${bill.data.id}/payments`, {
      method: 'POST',
      body: { amount: 1500 },
    });
    const pubPaid = await req(`/public/bills/${fin.data.shareToken}`);
    expect(pubPaid.status).toBe(200);
    expect(pubPaid.data.upiUri).toBeNull();

    // Unknown public token -> 404
    const missing = await req('/public/bills/does-not-exist');
    expect(missing.status).toBe(404);
  });

  it('calculates customer ledger excluding draft and void bills while counting valid payments', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false },
    });

    const cust = await req('/customers', {
      method: 'POST',
      body: { name: 'Multi-Bill Customer' },
    });

    // 1. Draft bill (1000) -> excluded from totalBilled
    await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Multi-Bill Customer' },
        items: [{ name: 'Draft Item', qty: 1, unitPrice: 1000 }],
      },
    });

    // 2. Finalized bill (2000) with 750 paid
    const b2 = await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Multi-Bill Customer' },
        items: [{ name: 'Final Item', qty: 2, unitPrice: 1000 }],
      },
    });
    await req(`/bills/${b2.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 750 },
    });

    // 3. Unconverted quote (5000) with 500 token advance
    const q = await req('/quotes', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Multi-Bill Customer' },
        items: [{ name: 'Quote Item', qty: 1, unitPrice: 5000 }],
      },
    });
    await req(`/quotes/${q.data.id}/payments`, {
      method: 'POST',
      body: { amount: 500 },
    });

    const ledger = await req(`/customers/${cust.data.id}/ledger`);
    expect(ledger.status).toBe(200);
    expect(ledger.data.totalBilled).toBe(2000);
    expect(ledger.data.totalPaid).toBe(1250);
    expect(ledger.data.outstandingBalance).toBe(750);
    expect(ledger.data.bills).toHaveLength(2);
    expect(ledger.data.quotes).toHaveLength(1);
    expect(ledger.data.payments).toHaveLength(2);

    const missingLedger = await req('/customers/missing-cust/ledger');
    expect(missingLedger.status).toBe(404);
  });

  it('returns 400 for malformed JSON / invalid schemas and 404 for missing resources', async () => {
    const badJson = await req('/bills', {
      method: 'POST',
      rawBody: '{not valid json',
    });
    expect(badJson.status).toBe(400);
    expect(badJson.data.error.code).toBe('VALIDATION_ERROR');

    const badSchema = await req('/bills', {
      method: 'POST',
      body: { customerSnapshot: { name: 'No Items' }, items: [] },
    });
    expect(badSchema.status).toBe(400);
    expect(badSchema.data.error.code).toBe('VALIDATION_ERROR');

    expect((await req('/quotes/missing-id')).status).toBe(404);
    expect((await req('/bills/missing-id')).status).toBe(404);
    expect(
      (
        await req('/items/missing-id/adjust-stock', {
          method: 'POST',
          body: { deltaQty: 5 },
        })
      ).status,
    ).toBe(404);
  });
});
