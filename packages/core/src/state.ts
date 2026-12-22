import type { BillStatus, QuoteStatus } from './types.js';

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

export function canEditQuote(_status: QuoteStatus): boolean {
  return true;
}

export function canDeleteQuote(status: QuoteStatus): boolean {
  return status === 'draft';
}

export function canAcceptQuote(status: QuoteStatus): boolean {
  return status === 'draft' || status === 'sent';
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
