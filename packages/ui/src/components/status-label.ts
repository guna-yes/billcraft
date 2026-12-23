import type { BillStatus, QuoteStatus } from '@guna-yes/billcraft-core';

const ADMIN_LABELS: Partial<Record<QuoteStatus | BillStatus, string>> = {
  sent: 'waiting for reply',
  rejected: 'declined',
  void: 'discarded',
};

const CUSTOMER_LABELS: Partial<Record<QuoteStatus | BillStatus, string>> = {
  sent: 'open',
  rejected: 'declined',
  converted: 'billed',
  finalized: 'unpaid',
  void: 'cancelled',
};

/** Status text for the business. The API values stay `sent`, `rejected` and `void`. */
export function statusLabel(status: QuoteStatus | BillStatus): string {
  return ADMIN_LABELS[status] ?? status.replace(/_/g, ' ');
}

/** Status text on anything the customer sees: the shared page and the PDF. */
export function customerStatusLabel(
  kind: 'quote' | 'bill',
  status: QuoteStatus | BillStatus,
): string {
  if (kind === 'quote' && status === 'draft') return 'open';
  return CUSTOMER_LABELS[status] ?? status.replace(/_/g, ' ');
}
