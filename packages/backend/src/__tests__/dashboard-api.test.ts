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

describe('Billcraft Dashboard Summary API (/summary)', () => {
  let app: ReturnType<typeof createBillcraftApp>;

  beforeEach(async () => {
    const db = createSqliteD1Shim();
    await db.exec(migrationSql);
    app = createBillcraftApp(new D1BillcraftRepository(db));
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

  it('returns zeroed dashboard metrics on an empty database', async () => {
    const res = await req('/summary');
    expect(res.status).toBe(200);
    expect(res.data).toEqual({
      range: { from: null, to: null },
      quotes: {
        count: 0,
        totalValue: 0,
        byStatus: {
          draft: 0,
          sent: 0,
          accepted: 0,
          converted: 0,
          rejected: 0,
          expired: 0,
        },
        conversionRate: 0,
      },
      bills: {
        count: 0,
        totalBilled: 0,
        totalCollected: 0,
        tokenCollected: 0,
        billCollected: 0,
        outstandingReceivables: 0,
        dailyTrend: [],
      },
      inventory: {
        totalSkus: 0,
        totalStockValuation: 0,
        lowStockItems: [],
        categoryBreakdown: [],
      },
      customers: {
        totalCustomers: 0,
        topCustomers: [],
      },
    });
  });

  it('aggregates quotes, bills, token/bill collections, receivables, and excludes draft/void bills', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false, taxMode: 'none' },
    });

    const cust = await req('/customers', {
      method: 'POST',
      body: { name: 'Alpha Homes' },
    });

    // 3 quotes: 1 converted, 1 sent, 1 rejected -> conversionRate = 33.33%
    const q1 = await req('/quotes', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Alpha Homes' },
        issuedAt: '2026-12-01T10:00:00.000Z',
        items: [{ name: 'Sofa', qty: 1, unitPrice: 3000 }],
      },
    });
    await req(`/quotes/${q1.data.id}/payments`, {
      method: 'POST',
      body: { amount: 1000, paidAt: '2026-12-01T11:00:00.000Z' },
    });
    const b1 = await req(`/quotes/${q1.data.id}/convert`, { method: 'POST' });
    await req(`/bills/${b1.data.id}`, {
      method: 'PATCH',
      body: { issuedAt: '2026-12-02T10:00:00.000Z' },
    });
    await req(`/bills/${b1.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 500, paidAt: '2026-12-02T12:00:00.000Z' },
    });
    // Later payment on day 3
    await req(`/bills/${b1.data.id}/payments`, {
      method: 'POST',
      body: { amount: 500, paidAt: '2026-12-03T15:00:00.000Z' },
    });

    await req('/quotes', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Alpha Homes' },
        status: 'sent',
        issuedAt: '2026-12-02T09:00:00.000Z',
        items: [{ name: 'Chair', qty: 1, unitPrice: 1000 }],
      },
    });
    await req('/quotes', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Alpha Homes' },
        status: 'rejected',
        issuedAt: '2026-12-03T09:00:00.000Z',
        items: [{ name: 'Table', qty: 1, unitPrice: 2000 }],
      },
    });

    // Draft bill (5000) -> must be excluded from billed & receivables
    await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Alpha Homes' },
        issuedAt: '2026-12-02T14:00:00.000Z',
        items: [{ name: 'Draft Item', qty: 1, unitPrice: 5000 }],
      },
    });

    // Voided bill (4000, paid 4000) -> must be excluded from billed, collected, and trend
    const voidedBill = await req('/bills', {
      method: 'POST',
      body: {
        customerId: cust.data.id,
        customerSnapshot: { name: 'Alpha Homes' },
        issuedAt: '2026-12-02T16:00:00.000Z',
        items: [{ name: 'Void Item', qty: 1, unitPrice: 4000 }],
      },
    });
    await req(`/bills/${voidedBill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 4000, paidAt: '2026-12-02T16:30:00.000Z' },
    });
    await req(`/bills/${voidedBill.data.id}/void`, { method: 'POST' });

    const summary = await req('/summary');
    expect(summary.status).toBe(200);

    expect(summary.data.quotes.count).toBe(3);
    expect(summary.data.quotes.totalValue).toBe(6000);
    expect(summary.data.quotes.byStatus.converted).toBe(1);
    expect(summary.data.quotes.byStatus.sent).toBe(1);
    expect(summary.data.quotes.byStatus.rejected).toBe(1);
    expect(summary.data.quotes.conversionRate).toBe(33.33);

    expect(summary.data.bills.count).toBe(1);
    expect(summary.data.bills.totalBilled).toBe(3000);
    expect(summary.data.bills.tokenCollected).toBe(1000);
    expect(summary.data.bills.billCollected).toBe(1000);
    expect(summary.data.bills.totalCollected).toBe(2000);
    expect(summary.data.bills.outstandingReceivables).toBe(1000);

    expect(summary.data.bills.dailyTrend).toEqual([
      { date: '2026-12-01', billed: 0, collected: 1000 },
      { date: '2026-12-02', billed: 3000, collected: 500 },
      { date: '2026-12-03', billed: 0, collected: 500 },
    ]);
  });

  it('filters quotes, bills, payments, dailyTrend, and category sales by date range', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false, taxMode: 'none' },
    });

    const cat = await req('/categories', {
      method: 'POST',
      body: { name: 'Lighting' },
    });
    const lamp = await req('/items', {
      method: 'POST',
      body: {
        categoryId: cat.data.id,
        name: 'Floor Lamp',
        purchasePrice: 400,
        sellPrice: 1000,
      },
    });

    // Out-of-range November bill
    const novBill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Nov Buyer' },
        issuedAt: '2026-11-15T10:00:00.000Z',
        items: [
          { itemId: lamp.data.id, name: 'Floor Lamp', qty: 2, unitPrice: 1000 },
        ],
      },
    });
    await req(`/bills/${novBill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 2000, paidAt: '2026-11-15T10:05:00.000Z' },
    });

    // In-range December bill on end boundary date (2026-12-10T23:50:00Z)
    const decBill = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Dec Buyer' },
        issuedAt: '2026-12-10T23:50:00.000Z',
        items: [
          { itemId: lamp.data.id, name: 'Floor Lamp', qty: 1, unitPrice: 1000 },
        ],
      },
    });
    await req(`/bills/${decBill.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 600, paidAt: '2026-12-10T23:55:00.000Z' },
    });

    const res = await req('/summary?from=2026-12-01&to=2026-12-10');
    expect(res.status).toBe(200);
    expect(res.data.range).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(res.data.bills.count).toBe(1);
    expect(res.data.bills.totalBilled).toBe(1000);
    expect(res.data.bills.totalCollected).toBe(600);
    expect(res.data.bills.outstandingReceivables).toBe(400);
    expect(res.data.bills.dailyTrend).toEqual([
      { date: '2026-12-10', billed: 1000, collected: 600 },
    ]);

    const lightingCat = res.data.inventory.categoryBreakdown.find(
      (c: any) => c.categoryId === cat.data.id,
    );
    expect(lightingCat.salesTotal).toBe(1000);
  });

  it('computes inventory valuation, low-stock alerts, and category breakdown accurately', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false, taxMode: 'none' },
    });

    const cat = await req('/categories', {
      method: 'POST',
      body: { name: 'Tables' },
    });

    // Active, tracked, low stock (qty 2 <= threshold 2) -> valuation 2 * 500 = 1000
    const lowItem = await req('/items', {
      method: 'POST',
      body: {
        categoryId: cat.data.id,
        code: 'TBL-1',
        name: 'Side Table',
        purchasePrice: 500,
        sellPrice: 1200,
        trackStock: true,
        stockQty: 2,
        lowStockThreshold: 2,
      },
    });

    // Active, tracked, negative stock (-3) -> valuation clamped to 0, included in lowStockItems
    await req('/items', {
      method: 'POST',
      body: {
        categoryId: cat.data.id,
        name: 'Coffee Table',
        purchasePrice: 800,
        sellPrice: 1500,
        trackStock: true,
        stockQty: -3,
        lowStockThreshold: 1,
      },
    });

    // Active, uncategorized, untracked -> valuation 5 * 100 = 500, NOT in lowStockItems
    const serviceRes = await req('/items', {
      method: 'POST',
      body: {
        name: 'Assembly Service',
        purchasePrice: 100,
        sellPrice: 300,
        trackStock: false,
        stockQty: 5,
        lowStockThreshold: 10,
      },
    });
    expect(serviceRes.status).toBe(201);

    // Inactive item -> excluded from totalSkus, valuation, and lowStockItems
    const archivedRes = await req('/items', {
      method: 'POST',
      body: {
        categoryId: cat.data.id,
        name: 'Archived Bench',
        purchasePrice: 999,
        sellPrice: 1999,
        trackStock: true,
        stockQty: 0,
        lowStockThreshold: 5,
        isActive: false,
      },
    });
    expect(archivedRes.status).toBe(201);

    // Sell 1 Side Table -> salesTotal for Tables = 1200
    const b = await req('/bills', {
      method: 'POST',
      body: {
        customerSnapshot: { name: 'Buyer' },
        items: [
          { itemId: lowItem.data.id, name: 'Side Table', qty: 1, unitPrice: 1200 },
        ],
      },
    });
    await req(`/bills/${b.data.id}/finalize`, {
      method: 'POST',
      body: { paidAmount: 1200 },
    });

    const res = await req('/summary');
    expect(res.status).toBe(200);
    expect(res.data.inventory.totalSkus).toBe(3);
    expect(res.data.inventory.totalStockValuation).toBe(1500);
    expect(res.data.inventory.lowStockItems).toHaveLength(2);
    expect(
      res.data.inventory.lowStockItems.map((i: any) => i.name).sort(),
    ).toEqual(['Coffee Table', 'Side Table']);

    const tablesBreakdown = res.data.inventory.categoryBreakdown.find(
      (c: any) => c.categoryId === cat.data.id,
    );
    expect(tablesBreakdown).toEqual({
      categoryId: cat.data.id,
      categoryName: 'Tables',
      itemCount: 2,
      stockValuation: 1000,
      salesTotal: 1200,
    });

    const uncategorized = res.data.inventory.categoryBreakdown.find(
      (c: any) => c.categoryId === null,
    );
    expect(uncategorized).toEqual({
      categoryId: null,
      categoryName: 'Uncategorized',
      itemCount: 1,
      stockValuation: 500,
      salesTotal: 0,
    });
  });

  it('caps topCustomers at 10 sorted descending by totalBilled', async () => {
    await req('/config', {
      method: 'PUT',
      body: { requirePaymentBeforeBill: false, taxMode: 'none' },
    });

    // Create 12 customers with billed amounts 100, 200, ..., 1200
    for (let i = 1; i <= 12; i += 1) {
      const c = await req('/customers', {
        method: 'POST',
        body: { name: `Customer ${String(i).padStart(2, '0')}` },
      });
      const b = await req('/bills', {
        method: 'POST',
        body: {
          customerId: c.data.id,
          customerSnapshot: { name: c.data.name },
          items: [{ name: 'Item', qty: 1, unitPrice: i * 100 }],
        },
      });
      await req(`/bills/${b.data.id}/finalize`, {
        method: 'POST',
        body: { paidAmount: i * 50 },
      });
    }

    const res = await req('/summary');
    expect(res.status).toBe(200);
    expect(res.data.customers.totalCustomers).toBe(12);
    expect(res.data.customers.topCustomers).toHaveLength(10);
    expect(res.data.customers.topCustomers[0]).toMatchObject({
      name: 'Customer 12',
      totalBilled: 1200,
      totalPaid: 600,
      outstandingBalance: 600,
    });
    expect(res.data.customers.topCustomers[9]).toMatchObject({
      name: 'Customer 03',
      totalBilled: 300,
      totalPaid: 150,
      outstandingBalance: 150,
    });
  });
});
