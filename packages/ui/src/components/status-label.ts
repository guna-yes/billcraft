import type { BillStatus, QuoteStatus } from '@guna-yes/billcraft-core';

/** Display text for a document status. The API value `void` is shown as "discarded". */
export function statusLabel(status: QuoteStatus | BillStatus): string {
  return status === 'void' ? 'discarded' : status.replace(/_/g, ' ');
}
