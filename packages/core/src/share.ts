import { roundMoney } from './math.js';

/** Format an amount for people, e.g. `₹1,18,000.00`. Falls back to `CODE 0.00` for unknown currencies. */
export function formatCurrency(amount: number, currency = 'INR'): string {
  const code = currency.trim().toUpperCase() || 'INR';
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: code,
    }).format(roundMoney(amount));
  } catch {
    return `${currency} ${roundMoney(amount).toFixed(2)}`;
  }
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Format an ISO date or timestamp as `22 Dec 2026`.
 * Date-only values are never shifted by time zone; timestamps use the viewer's local day.
 */
export function formatDisplayDate(value: string | null | undefined): string {
  if (!value) return '';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const month = MONTHS[Number(dateOnly[2]) - 1];
    return month ? `${Number(dateOnly[3])} ${month} ${dateOnly[1]}` : value;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Turn a typed phone number into the digits WhatsApp links need (country code, no `+`).
 * Returns null when the number is missing or cannot be trusted, so the caller can ask for it.
 * Ten-digit Indian mobiles get `91` only when the business bills in INR.
 */
export function toWhatsAppNumber(
  phone: string | null | undefined,
  currency = 'INR',
): string | null {
  const raw = (phone ?? '').trim();
  if (!raw || /[a-z/,;]/i.test(raw)) return null;

  const international = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);

  if (!international && currency.trim().toUpperCase() === 'INR') {
    const local = digits.replace(/^0/, '');
    if (/^[6-9]\d{9}$/.test(local)) return `91${local}`;
    return /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  }

  if (!international) return null;
  if (digits.startsWith('91')) {
    return /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export function buildWhatsAppUrl(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Address of the customer page for a quote or bill. */
export function buildSharePageUrl(
  baseUrl: string,
  kind: 'quote' | 'bill',
  shareToken: string,
): string {
  return `${baseUrl.replace(/\/+$/, '')}/${kind === 'quote' ? 'q' : 'b'}/${encodeURIComponent(shareToken)}`;
}

export interface ShareMessageInput {
  kind: 'quote' | 'bill';
  customerName: string;
  businessName: string;
  documentNumber: string;
  totalAmount: number;
  balanceDue: number;
  currency: string;
  url: string;
  validUntil?: string | null;
  /** The customer already answered an earlier version of this quote. */
  revised?: boolean;
}

/** WhatsApp message that goes with the customer page link. */
export function buildShareMessage(input: ShareMessageInput): string {
  const money = (value: number) => formatCurrency(value, input.currency);
  const lines = [`Hello ${input.customerName.trim() || 'there'},`, ''];

  if (input.kind === 'quote') {
    lines.push(
      `Here is your ${input.revised ? 'updated ' : ''}quotation ${input.documentNumber} from ${input.businessName}.`,
      `Total: ${money(input.totalAmount)}`,
    );
    if (input.validUntil) {
      lines.push(`Valid until: ${formatDisplayDate(input.validUntil)}`);
    }
    lines.push('', 'View it, download the PDF, and accept or decline here:');
  } else {
    lines.push(
      `Here is your bill ${input.documentNumber} from ${input.businessName}.`,
      `Total: ${money(input.totalAmount)}`,
      input.balanceDue > 0
        ? `Balance due: ${money(input.balanceDue)}`
        : 'Fully paid. Thank you!',
      '',
      input.balanceDue > 0
        ? 'View it, download the PDF, and pay here:'
        : 'View it and download the PDF here:',
    );
  }

  lines.push(input.url);
  return lines.join('\n');
}
