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
    expect(res.taxAmount).toBe(187);
    expect(res.discountAmount).toBe(100);
    expect(res.totalAmount).toBe(1287);

    // Exact GST-after-discount check: 1000 - 10% (100) = 900 taxable * 18% = 162
    const gstAfterDiscount = calculateDocumentTotals(
      [{ qty: 1, unitPrice: 1000, taxRate: 18 }],
      100,
      'gst',
    );
    expect(gstAfterDiscount.taxAmount).toBe(162);
    expect(gstAfterDiscount.totalAmount).toBe(1062);

    const clamped = calculateDocumentTotals(
      [{ qty: 1, unitPrice: 50, taxRate: 18 }],
      100,
      'flat',
    );
    expect(clamped.taxAmount).toBe(0);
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
    expect(breakdown.overpaidAmount).toBe(0);

    const overpaid = computePaymentBreakdown(1000, payments);
    expect(overpaid.balanceDue).toBe(0);
    expect(overpaid.overpaidAmount).toBe(200.5);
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
    expect(uri).toContain('pa=merchant@upi');
    expect(uri).toContain('pn=Acme%20Store');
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

import {
  createBillSchema,
  createQuoteSchema,
  documentLineItemInputSchema,
} from '../index.js';

describe('@billcraft/core money & validation edge cases', () => {
  it('avoids IEEE-754 floating point drift when rounding money', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(19.99 * 3)).toBe(59.97);
    expect(roundMoney(0.004)).toBe(0);
    expect(roundMoney(0.005)).toBe(0.01);
    expect(roundMoney(2.675)).toBe(2.68);
  });

  it('allocates proportional discount across heterogeneous tax rates with remainder penny on last positive line', () => {
    // 3 equal lines of 100 each (subtotal 300), discount 100:
    // Line 0: 33.33 discount -> 66.67 taxable * 18% = 12.00
    // Line 1: 33.33 discount -> 66.67 taxable * 12% = 8.00
    // Line 2 (last positive): 100 - 66.66 = 33.34 discount -> 66.66 taxable * 5% = 3.33
    const res = calculateDocumentTotals(
      [
        { qty: 1, unitPrice: 100, taxRate: 18 },
        { qty: 1, unitPrice: 100, taxRate: 12 },
        { qty: 1, unitPrice: 100, taxRate: 5 },
      ],
      100,
      'gst',
    );
    expect(res.subtotal).toBe(300);
    expect(res.discountAmount).toBe(100);
    expect(res.taxAmount).toBe(23.33);
    expect(res.totalAmount).toBe(223.33);
  });

  it('skips zero-price lines during discount allocation and handles zero-subtotal documents', () => {
    const withFreeItem = calculateDocumentTotals(
      [
        { qty: 1, unitPrice: 200, taxRate: 18 },
        { qty: 1, unitPrice: 0, taxRate: 18 },
      ],
      50,
      'flat',
    );
    // 200 - 50 = 150 taxable * 18% = 27
    expect(withFreeItem.subtotal).toBe(200);
    expect(withFreeItem.taxAmount).toBe(27);
    expect(withFreeItem.totalAmount).toBe(177);

    const zeroSubtotal = calculateDocumentTotals(
      [{ qty: 2, unitPrice: 0, taxRate: 18 }],
      10,
      'gst',
    );
    expect(zeroSubtotal.subtotal).toBe(0);
    expect(zeroSubtotal.taxAmount).toBe(0);
    expect(zeroSubtotal.totalAmount).toBe(0);
  });

  it('treats negative discountAmount as 0 and ignores tax when taxMode is none', () => {
    const res = calculateDocumentTotals(
      [{ qty: 2, unitPrice: 250, taxRate: 18 }],
      -50,
      'none',
    );
    expect(res.discountAmount).toBe(0);
    expect(res.taxAmount).toBe(0);
    expect(res.totalAmount).toBe(500);
  });

  it('clamps percentage discounts to [0, 100] and flat discounts to >= 0 in resolveDiscounts', () => {
    const res = resolveDiscounts(1000, [
      { id: 'd1', label: 'Over 100%', type: 'percent', value: 150 },
      { label: 'Negative flat', type: 'flat', value: -200 },
      { label: 'Valid flat', type: 'flat', value: 75.555 },
    ]);
    expect(res.discounts[0]?.amount).toBe(1000);
    expect(res.discounts[1]?.amount).toBe(0);
    expect(res.discounts[2]?.amount).toBe(75.56);
    expect(res.totalDiscount).toBe(1075.56);

    expect(resolveDiscounts(1000, [])).toEqual({
      totalDiscount: 0,
      discounts: [],
    });
  });

  it('computes payment breakdown with empty payments and fractional amounts', () => {
    expect(computePaymentBreakdown(500, [])).toEqual({
      tokenPaid: 0,
      billPaid: 0,
      totalPaid: 0,
      balanceDue: 500,
      overpaidAmount: 0,
      payments: [],
    });

    const p: Payment[] = [
      {
        id: 'p1',
        quoteId: 'q1',
        billId: 'b1',
        amount: 33.33,
        paymentMethod: 'cash',
        transactionRef: '',
        notes: '',
        isTokenAdvance: true,
        paidAt: '2026-12-01T00:00:00.000Z',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'p2',
        quoteId: null,
        billId: 'b1',
        amount: 66.67,
        paymentMethod: 'upi',
        transactionRef: '',
        notes: '',
        isTokenAdvance: false,
        paidAt: '2026-12-02T00:00:00.000Z',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
    ];
    const exact = computePaymentBreakdown(100, p);
    expect(exact.totalPaid).toBe(100);
    expect(exact.balanceDue).toBe(0);
    expect(exact.overpaidAmount).toBe(0);
  });

  it('builds UPI URI without optional note and with custom currency', () => {
    const uri = buildUpiUri({
      upiId: 'shop@okaxis',
      payeeName: 'Shop',
      amount: 99.996,
      currency: 'USD',
    });
    expect(uri).toContain('am=100.00');
    expect(uri).toContain('cu=USD');
    expect(uri).not.toContain('tn=');
  });

  it('enforces money & line-item validation boundaries in Zod schemas', () => {
    expect(recordPaymentSchema.safeParse({ amount: -10 }).success).toBe(false);
    expect(
      recordPaymentSchema.safeParse({ amount: 10, paymentMethod: 'crypto' })
        .success,
    ).toBe(false);

    expect(finalizeBillSchema.safeParse({ paidAmount: -1 }).success).toBe(false);

    expect(
      documentLineItemInputSchema.safeParse({
        name: 'Item',
        qty: 0,
        unitPrice: 100,
      }).success,
    ).toBe(false);
    expect(
      documentLineItemInputSchema.safeParse({
        name: 'Item',
        qty: 1,
        unitPrice: -5,
      }).success,
    ).toBe(false);
    expect(
      documentLineItemInputSchema.safeParse({
        name: 'Item',
        qty: 1,
        unitPrice: 10,
        taxRate: 105,
      }).success,
    ).toBe(false);

    expect(
      createQuoteSchema.safeParse({
        customerSnapshot: { name: 'A' },
        items: [],
      }).success,
    ).toBe(false);
    expect(
      createBillSchema.safeParse({
        customerSnapshot: { name: 'A' },
        discountAmount: -5,
        items: [{ name: 'Item', qty: 1, unitPrice: 10 }],
      }).success,
    ).toBe(false);
  });
});
