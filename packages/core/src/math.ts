import type {
  DiscountType,
  Payment,
  PaymentBreakdown,
  TaxMode,
} from './types.js';

/**
 * Round a numeric monetary value to 2 decimal places.
 */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface LineCalcInput {
  qty: number;
  unitPrice: number;
  taxRate?: number;
}

export interface LineCalcResult {
  lineSubtotal: number;
  lineTax: number;
  lineTotal: number;
}

/**
 * Compute subtotal, tax, and total for a single line item.
 */
export function calculateLineItem(
  input: LineCalcInput,
  taxMode: TaxMode,
): LineCalcResult {
  const lineSubtotal = roundMoney(input.qty * input.unitPrice);
  const rate = taxMode === 'none' ? 0 : (input.taxRate ?? 0);
  const lineTax = roundMoney(lineSubtotal * (rate / 100));
  const lineTotal = roundMoney(lineSubtotal + lineTax);
  return { lineSubtotal, lineTax, lineTotal };
}

export interface DocumentTotalsResult {
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  lines: LineCalcResult[];
}

/**
 * Compute document-level totals from line items and discount.
 */
export function calculateDocumentTotals(
  items: LineCalcInput[],
  discountAmount: number,
  taxMode: TaxMode,
): DocumentTotalsResult {
  const lines = items.map((item) => calculateLineItem(item, taxMode));
  const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.lineSubtotal, 0));
  const taxAmount = roundMoney(lines.reduce((sum, l) => sum + l.lineTax, 0));
  const discount = roundMoney(Math.max(0, discountAmount));
  const totalAmount = roundMoney(Math.max(0, subtotal - discount + taxAmount));

  return {
    subtotal,
    taxAmount,
    discountAmount: discount,
    totalAmount,
    lines,
  };
}

export interface DiscountCalcInput {
  id?: string;
  label: string;
  type?: DiscountType;
  value: number;
}

export interface ResolvedDiscountRow {
  id?: string;
  label: string;
  type: DiscountType;
  value: number;
  amount: number;
}

/**
 * Resolve multiple flat or percentage discount rows against a document subtotal.
 */
export function resolveDiscounts(
  subtotal: number,
  inputs: DiscountCalcInput[],
): { totalDiscount: number; discounts: ResolvedDiscountRow[] } {
  const discounts = inputs.map((d) => {
    const type: DiscountType = d.type === 'percent' ? 'percent' : 'flat';
    const value = Math.max(0, d.value);
    const amount =
      type === 'percent'
        ? roundMoney(subtotal * (Math.min(100, value) / 100))
        : roundMoney(value);
    return {
      ...(d.id ? { id: d.id } : {}),
      label: d.label,
      type,
      value,
      amount,
    };
  });
  const totalDiscount = roundMoney(
    discounts.reduce((sum, d) => sum + d.amount, 0),
  );
  return { totalDiscount, discounts };
}

/**
 * Compute token, bill, total paid, and remaining balance from a payment list.
 */
export function computePaymentBreakdown(
  totalAmount: number,
  payments: Payment[],
): PaymentBreakdown {
  let tokenPaid = 0;
  let billPaid = 0;

  for (const p of payments) {
    if (p.isTokenAdvance) {
      tokenPaid += p.amount;
    } else {
      billPaid += p.amount;
    }
  }

  tokenPaid = roundMoney(tokenPaid);
  billPaid = roundMoney(billPaid);
  const totalPaid = roundMoney(tokenPaid + billPaid);
  const balanceDue = roundMoney(Math.max(0, totalAmount - totalPaid));

  return {
    tokenPaid,
    billPaid,
    totalPaid,
    balanceDue,
    payments,
  };
}

/**
 * Format a sequential document number with prefix and zero-padding.
 */
export function formatDocNumber(
  prefix: string,
  sequence: number,
  padLength = 4,
): string {
  return `${prefix}${String(sequence).padStart(padLength, '0')}`;
}

/**
 * Build a standard UPI payment URI for dynamic QR code generation.
 */
export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
  currency?: string;
}): string {
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: roundMoney(params.amount).toFixed(2),
    cu: params.currency ?? 'INR',
  });
  if (params.note) {
    query.set('tn', params.note);
  }
  return `upi://pay?${query.toString()}`;
}
