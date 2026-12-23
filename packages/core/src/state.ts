import type { BillStatus, DocumentLineItem, Quote, QuoteStatus } from './types.js';

export type BillcraftErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'INVALID_STATE'
  | 'INSUFFICIENT_STOCK'
  | 'PAYMENT_REQUIRED'
  | 'OVERPAYMENT'
  | 'QUOTE_EXPIRED'
  | 'CONFLICT';

export class BillcraftError extends Error {
  readonly code: BillcraftErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(
    code: BillcraftErrorCode,
    message: string,
    statusCode = 400,
    details?: unknown,
  ) {
    super(message);
    this.name = 'BillcraftError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/** A quote still waiting for an answer whose last valid day has passed. */
export function isQuoteExpired(
  quote: Pick<Quote, 'status' | 'validUntil'>,
  now = new Date(),
): boolean {
  if (quote.status === 'expired') return true;
  if (quote.status !== 'draft' && quote.status !== 'sent') return false;
  if (!quote.validUntil) return false;
  // A date without a time is valid through the end of that day
  const end = /^\d{4}-\d{2}-\d{2}$/.test(quote.validUntil)
    ? `${quote.validUntil}T23:59:59.999Z`
    : quote.validUntil;
  return end < now.toISOString();
}

export function canEditQuote(_status: QuoteStatus): boolean {
  return true;
}

export function canDeleteQuote(status: QuoteStatus): boolean {
  return status === 'draft';
}

export function canAcceptQuote(status: QuoteStatus): boolean {
  return status === 'draft' || status === 'sent';
}

export function canDeclineQuote(status: QuoteStatus): boolean {
  return status === 'draft' || status === 'sent';
}

type QuoteTerms = {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  items: Array<
    Pick<DocumentLineItem, 'name' | 'qty' | 'unitPrice'> &
      Partial<Pick<DocumentLineItem, 'description' | 'unit' | 'taxRate'>>
  >;
};

/**
 * Whether an edit changed what the customer agreed to: the items or any amount.
 * Names, phone numbers, notes and dates do not count.
 */
export function quoteTermsChanged(before: QuoteTerms, after: QuoteTerms): boolean {
  const signature = (t: QuoteTerms) =>
    JSON.stringify([
      t.subtotal,
      t.discountAmount,
      t.taxAmount,
      t.totalAmount,
      t.items.map((l) => [
        l.name,
        l.description ?? '',
        l.unit ?? 'pcs',
        l.qty,
        l.unitPrice,
        l.taxRate ?? 0,
      ]),
    ]);
  return signature(before) !== signature(after);
}

export function canConvertQuote(status: QuoteStatus): boolean {
  return status === 'draft' || status === 'sent' || status === 'accepted';
}

export function canEditBill(status: BillStatus): boolean {
  return status === 'draft';
}

export function canFinalizeBill(status: BillStatus): boolean {
  return status === 'draft';
}

export function canRecordBillPayment(status: BillStatus): boolean {
  return status === 'finalized' || status === 'partially_paid';
}

export function canVoidBill(status: BillStatus): boolean {
  return (
    status === 'finalized' ||
    status === 'partially_paid' ||
    status === 'paid'
  );
}

export function resolveBillStatusAfterPayment(
  totalAmount: number,
  totalPaid: number,
): 'finalized' | 'partially_paid' | 'paid' {
  if (totalPaid >= totalAmount) {
    return 'paid';
  }
  if (totalPaid > 0) {
    return 'partially_paid';
  }
  return 'finalized';
}
