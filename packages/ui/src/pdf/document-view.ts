import {
  amountInWords,
  buildUpiUri,
  formatCurrency,
  formatDisplayDate,
  isQuoteExpired,
  type BillWithDetails,
  type DocumentLayoutConfig,
  type DocumentLayoutTemplate,
  type QuoteWithDetails,
} from '@guna-yes/billcraft-core';
import type { PublicBusinessInfo } from '../client/billcraft-client.js';
import { customerStatusLabel } from '../components/status-label.js';
import { generateUpiQrDataUrl } from './upi-qr.js';

export interface DocumentParams {
  kind: 'quote' | 'bill';
  doc: QuoteWithDetails | BillWithDetails;
  business: PublicBusinessInfo;
}

export interface AmountRow {
  label: string;
  value: string;
  strong?: boolean;
}

/** Everything printed on a document, already formatted. Layouts only decide where it goes. */
export interface DocumentView {
  template: DocumentLayoutTemplate;
  accent: string;
  title: string;
  number: string;
  forLabel: string;
  /** Date, validity and similar, shown near the number. */
  facts: Array<{ label: string; value: string }>;
  status: { text: string; tone: 'good' | 'warn' | 'bad' | 'plain' } | null;
  business: { name: string; address: string; contact: string[]; logo: string };
  customer: { name: string; lines: string[] };
  showTax: boolean;
  items: Array<{
    name: string;
    description: string;
    qty: string;
    price: string;
    tax: string;
    total: string;
  }>;
  sums: AmountRow[];
  total: AmountRow;
  /** Payments and what is left. Empty until something is paid on a quote. */
  settled: AmountRow[];
  /** The one number the reader looks for: the balance on a bill, else the total. */
  headline: AmountRow;
  words: string;
  payments: Array<{ date: string; detail: string; amount: string }>;
  upi: { qr: string; id: string; amount: string } | null;
  bank: Array<{ label: string; value: string }>;
  terms: string;
  signature: { name: string; image: string } | null;
}

export const DEFAULT_LAYOUT: DocumentLayoutConfig = {
  quoteTemplate: 'classic',
  billTemplate: 'classic',
  accentColor: '#2563eb',
  showLogo: true,
  showTaxColumn: true,
  showUpiQr: true,
  showBankDetails: true,
  showPaymentHistory: true,
  showSignature: true,
};

const METHOD_LABELS: Record<string, string> = { upi: 'UPI' };
const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function describeStatus(kind: 'quote' | 'bill', doc: DocumentParams['doc']): DocumentView['status'] {
  const expired = kind === 'quote' && isQuoteExpired(doc as QuoteWithDetails);
  const status =
    expired && (doc.status === 'draft' || doc.status === 'sent') ? 'expired' : doc.status;
  const text = sentenceCase(customerStatusLabel(kind, status));
  if (['accepted', 'paid'].includes(status)) return { text, tone: 'good' };
  if (['finalized', 'partially_paid'].includes(status)) return { text, tone: 'warn' };
  if (['void', 'rejected', 'expired'].includes(status)) return { text, tone: 'bad' };
  // An open quote is the normal case, so a label would only add noise
  if (kind === 'quote' && status !== 'converted') return null;
  return { text, tone: 'plain' };
}

export async function buildDocumentView(
  { kind, doc, business }: DocumentParams,
  makeQr: (uri: string) => Promise<string> = generateUpiQrDataUrl,
): Promise<DocumentView> {
  const layout = { ...DEFAULT_LAYOUT, ...(business.layoutConfig ?? {}) };
  const currency = business.currency || 'INR';
  const money = (n: number) => formatCurrency(n, currency).replace(/[\u00a0\u202f]/g, ' ');
  const quote = kind === 'quote' ? (doc as QuoteWithDetails) : null;
  const number = quote
    ? quote.quoteNumber
    : ((doc as BillWithDetails).billNumber ?? 'DRAFT');
  const { tokenPaid, billPaid, totalPaid, balanceDue, payments } = doc.paymentBreakdown;
  const customer = doc.customerSnapshot;
  const bank = business.bankDetails;

  const sums: AmountRow[] = [];
  if (doc.discountAmount > 0 || doc.taxAmount > 0) {
    sums.push({ label: 'Subtotal', value: money(doc.subtotal) });
  }
  if (doc.discounts?.length > 0) {
    for (const d of doc.discounts) {
      const rate = d.type === 'percent' ? ` (${d.value}%)` : '';
      sums.push({ label: `${d.label}${rate}`, value: `- ${money(d.amount)}` });
    }
  } else if (doc.discountAmount > 0) {
    sums.push({ label: 'Discount', value: `- ${money(doc.discountAmount)}` });
  }
  if (doc.taxAmount > 0) sums.push({ label: 'Tax', value: money(doc.taxAmount) });

  const total: AmountRow = { label: 'Total', value: money(doc.totalAmount), strong: true };
  const balance: AmountRow = { label: 'Balance due', value: money(balanceDue), strong: true };
  const settled: AmountRow[] = [];
  if (tokenPaid > 0) settled.push({ label: 'Advance paid', value: money(tokenPaid) });
  if (billPaid > 0) settled.push({ label: 'Paid', value: money(billPaid) });
  if (totalPaid > 0) settled.push(balance);

  const payable = !['void', 'rejected'].includes(doc.status) && balanceDue > 0;
  const upi =
    layout.showUpiQr && business.upiId && payable
      ? {
          id: business.upiId,
          amount: money(balanceDue),
          qr: await makeQr(
            buildUpiUri({
              upiId: business.upiId,
              payeeName: business.upiPayeeName || business.businessName,
              amount: balanceDue,
              note: number,
              currency,
            }),
          ),
        }
      : null;

  const terms =
    (kind === 'quote' ? business.quoteTermsAndConditions : business.billTermsAndConditions) ||
    business.termsAndConditions ||
    '';

  return {
    template: (kind === 'quote' ? layout.quoteTemplate : layout.billTemplate) ?? 'classic',
    accent: layout.accentColor,
    title: kind === 'quote' ? 'Quotation' : 'Invoice',
    number,
    forLabel: kind === 'quote' ? 'Quotation for' : 'Bill to',
    facts: [
      { label: 'Date', value: formatDisplayDate(doc.issuedAt) },
      ...(quote?.validUntil
        ? [{ label: 'Valid until', value: formatDisplayDate(quote.validUntil) }]
        : []),
    ],
    status: describeStatus(kind, doc),
    business: {
      name: business.businessName || 'Billcraft',
      address: business.businessAddress ?? '',
      contact: [
        business.businessPhone ? `Phone: ${business.businessPhone}` : '',
        business.businessTaxId ? `Tax ID: ${business.businessTaxId}` : '',
      ].filter(Boolean),
      logo: layout.showLogo ? (business.logoUrl ?? '') : '',
    },
    customer: {
      name: customer.name,
      lines: [
        customer.address ?? '',
        [customer.phone, customer.email].filter(Boolean).join('  •  '),
        customer.taxId ? `Tax ID: ${customer.taxId}` : '',
      ].filter(Boolean),
    },
    showTax: layout.showTaxColumn,
    items: doc.items.map((item) => ({
      name: item.name,
      description: item.description ?? '',
      qty: `${item.qty} ${item.unit}`,
      price: money(item.unitPrice),
      tax: `${item.taxRate}%`,
      total: money(item.lineTotal),
    })),
    sums,
    total,
    settled,
    headline: totalPaid > 0 ? balance : total,
    words: amountInWords(doc.totalAmount, currency),
    payments: layout.showPaymentHistory
      ? payments.map((p) => ({
          date: formatDisplayDate(p.paidAt),
          detail: [
            p.isTokenAdvance ? 'Advance' : 'Payment',
            p.paymentMethod
              ? (METHOD_LABELS[p.paymentMethod] ??
                sentenceCase(p.paymentMethod.replace(/_/g, ' ')))
              : '',
            p.transactionRef ? `Ref: ${p.transactionRef}` : '',
          ]
            .filter(Boolean)
            .join('  •  '),
          amount: money(p.amount),
        }))
      : [],
    upi,
    bank:
      layout.showBankDetails && bank?.accountNumber
        ? [
            { label: 'Bank', value: [bank.bankName, bank.branch].filter(Boolean).join(', ') },
            { label: 'Name', value: bank.accountHolder ?? '' },
            { label: 'A/C no.', value: bank.accountNumber },
            { label: 'IFSC', value: bank.ifsc ?? '' },
          ].filter((row) => row.value)
        : [],
    terms: terms.trim(),
    signature:
      layout.showSignature && (business.ownerName || business.ownerSignatureUrl)
        ? { name: business.ownerName ?? '', image: business.ownerSignatureUrl ?? '' }
        : null,
  };
}
