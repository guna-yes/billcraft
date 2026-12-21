import { describe, expect, it } from 'vitest';
import {
  adjustStockSchema,
  buildUpiUri,
  calculateDocumentTotals,
  calculateLineItem,
  canAcceptQuote,
  canConvertQuote,
  canDeleteQuote,
  canEditBill,
  canEditQuote,
  canFinalizeBill,
  canRecordBillPayment,
  canVoidBill,
  computePaymentBreakdown,
  finalizeBillSchema,
  formatDocNumber,
  recordPaymentSchema,
  resolveBillStatusAfterPayment,
  resolveDiscounts,
  roundMoney,
  type Payment,
} from '../index.js';

describe('@billcraft/core math & helpers', () => {
  it('rounds money to 2 decimal places accurately', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(100.456)).toBe(100.46);
    expect(roundMoney(99.994)).toBe(99.99);
  });

  it('calculates line item totals across tax modes', () => {
    expect(calculateLineItem({ qty: 2, unitPrice: 150, taxRate: 18 }, 'none')).toEqual({
      lineSubtotal: 300,
      lineTax: 0,
      lineTotal: 300,
    });

    expect(calculateLineItem({ qty: 2, unitPrice: 150, taxRate: 18 }, 'flat')).toEqual({
      lineSubtotal: 300,
      lineTax: 54,
      lineTotal: 354,
    });

    expect(calculateLineItem({ qty: 3, unitPrice: 33.33, taxRate: 5 }, 'gst')).toEqual({
      lineSubtotal: 99.99,
      lineTax: 5,
      lineTotal: 104.99,
    });
  });

  it('calculates document totals with discount and clamps negative totals to 0', () => {
    const res = calculateDocumentTotals(
      [
        { qty: 2, unitPrice: 500, taxRate: 18 },
        { qty: 1, unitPrice: 200, taxRate: 12 },
      ],
      100,
      'gst',
    );
    expect(res.subtotal).toBe(1200);
    expect(res.taxAmount).toBe(204);
    expect(res.discountAmount).toBe(100);
    expect(res.totalAmount).toBe(1304);

    const clamped = calculateDocumentTotals(
      [{ qty: 1, unitPrice: 50, taxRate: 0 }],
      100,
      'flat',
    );
    expect(clamped.totalAmount).toBe(0);
  });

  it('resolves multiple flat and percentage discount rows', () => {
    const res = resolveDiscounts(2000, [
      { label: 'Festive', type: 'percent', value: 10 },
      { label: 'Loyalty', type: 'flat', value: 150 },
    ]);
    expect(res.discounts[0]?.amount).toBe(200);
    expect(res.discounts[1]?.amount).toBe(150);
    expect(res.totalDiscount).toBe(350);
  });

  it('computes payment breakdown splitting token and bill payments', () => {
    const payments: Payment[] = [
      {
        id: 'p1',
        quoteId: 'q1',
        billId: 'b1',
        amount: 500,
        paymentMethod: 'upi',
        transactionRef: 'UTR123',
        notes: 'Token',
        isTokenAdvance: true,
        paidAt: '2026-12-01T10:00:00.000Z',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'p2',
        quoteId: null,
        billId: 'b1',
        amount: 700.5,
        paymentMethod: null,
        transactionRef: '',
        notes: '',
        isTokenAdvance: false,
        paidAt: '2026-12-05T14:00:00.000Z',
        createdAt: '2026-12-05T14:00:00.000Z',
      },
    ];

    const breakdown = computePaymentBreakdown(1500, payments);
    expect(breakdown.tokenPaid).toBe(500);
    expect(breakdown.billPaid).toBe(700.5);
    expect(breakdown.totalPaid).toBe(1200.5);
    expect(breakdown.balanceDue).toBe(299.5);
  });

  it('formats document numbers and builds UPI URIs', () => {
    expect(formatDocNumber('QT-', 1)).toBe('QT-0001');
    expect(formatDocNumber('INV-', 42)).toBe('INV-0042');
    expect(formatDocNumber('INV-', 12345)).toBe('INV-12345');

    const uri = buildUpiUri({
      upiId: 'merchant@upi',
      payeeName: 'Acme Store',
      amount: 1250.5,
      note: 'QT-0001',
    });
    expect(uri).toContain('upi://pay?');
    expect(uri).toContain('pa=merchant%40upi');
    expect(uri).toContain('am=1250.50');
    expect(uri).toContain('tn=QT-0001');
  });
});

describe('@billcraft/core state machine guards', () => {
  it('enforces quote state transitions', () => {
    expect(canEditQuote('draft')).toBe(true);
    expect(canEditQuote('sent')).toBe(true);
    expect(canEditQuote('accepted')).toBe(true);
    expect(canEditQuote('converted')).toBe(true);

    expect(canDeleteQuote('draft')).toBe(true);
    expect(canDeleteQuote('sent')).toBe(false);
    expect(canDeleteQuote('converted')).toBe(false);

    expect(canAcceptQuote('draft')).toBe(true);
    expect(canAcceptQuote('sent')).toBe(true);
    expect(canAcceptQuote('converted')).toBe(false);

    expect(canConvertQuote('draft')).toBe(true);
    expect(canConvertQuote('accepted')).toBe(true);
    expect(canConvertQuote('rejected')).toBe(false);
    expect(canConvertQuote('converted')).toBe(false);
  });

  it('enforces bill state transitions and payment status resolution', () => {
    expect(canEditBill('draft')).toBe(true);
    expect(canEditBill('finalized')).toBe(false);
    expect(canFinalizeBill('draft')).toBe(true);
    expect(canFinalizeBill('paid')).toBe(false);

    expect(canRecordBillPayment('finalized')).toBe(true);
    expect(canRecordBillPayment('partially_paid')).toBe(true);
    expect(canRecordBillPayment('paid')).toBe(false);
    expect(canRecordBillPayment('void')).toBe(false);

    expect(canVoidBill('finalized')).toBe(true);
    expect(canVoidBill('paid')).toBe(true);
    expect(canVoidBill('draft')).toBe(false);

    expect(resolveBillStatusAfterPayment(1000, 0)).toBe('finalized');
    expect(resolveBillStatusAfterPayment(1000, 400)).toBe('partially_paid');
    expect(resolveBillStatusAfterPayment(1000, 1000)).toBe('paid');
    expect(resolveBillStatusAfterPayment(1000, 1200)).toBe('paid');
  });
});

describe('@billcraft/core schemas', () => {
  it('validates payment inputs with mandatory amount and optional method/ref', () => {
    expect(recordPaymentSchema.safeParse({ amount: 500 }).success).toBe(true);
    expect(recordPaymentSchema.safeParse({ amount: 0 }).success).toBe(false);
    expect(finalizeBillSchema.safeParse({ paidAmount: 0 }).success).toBe(true);
    expect(
      finalizeBillSchema.safeParse({
        paidAmount: 250,
        paymentMethod: 'cash',
        notes: 'Advance settled',
      }).success,
    ).toBe(true);
  });

  it('rejects zero stock adjustment', () => {
    expect(adjustStockSchema.safeParse({ deltaQty: 0 }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ deltaQty: 10, reason: 'restock' }).success).toBe(true);
  });
});
