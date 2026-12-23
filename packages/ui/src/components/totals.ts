import { html } from 'lit';
import type { BillWithDetails, QuoteWithDetails } from '@guna-yes/billcraft-core';

/** Amount summary under a document's items. Lines that are zero and add nothing are left out. */
export function renderTotals(
  doc: QuoteWithDetails | BillWithDetails,
  kind: 'quote' | 'bill',
  money: (value: number) => string,
) {
  const { tokenPaid, billPaid, totalPaid, balanceDue } = doc.paymentBreakdown;
  const line = (label: string, value: string, strong = false) =>
    html`<dt class=${strong ? 'strong' : ''}>${label}</dt>
      <dd class=${strong ? 'strong' : ''}>${value}</dd>`;

  return html`<dl class="totals">
    ${doc.discountAmount > 0 || doc.taxAmount > 0
      ? line('Subtotal', money(doc.subtotal))
      : ''}
    ${doc.discounts.length > 0
      ? doc.discounts.map((d) =>
          line(
            `${d.label}${d.type === 'percent' ? ` (${d.value}%)` : ''}`,
            `- ${money(d.amount)}`,
          ),
        )
      : doc.discountAmount > 0
        ? line('Discount', `- ${money(doc.discountAmount)}`)
        : ''}
    ${doc.taxAmount > 0 ? line('Tax', money(doc.taxAmount)) : ''}
    ${line('Total', money(doc.totalAmount), true)}
    ${tokenPaid > 0 ? line('Advance paid', money(tokenPaid)) : ''}
    ${billPaid > 0 ? line('Paid', money(billPaid)) : ''}
    ${totalPaid > 0 || kind === 'bill'
      ? line('Balance due', money(balanceDue), true)
      : ''}
  </dl>`;
}
