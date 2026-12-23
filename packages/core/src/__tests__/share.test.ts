import { describe, expect, it } from 'vitest';
import {
  buildShareMessage,
  buildSharePageUrl,
  buildWhatsAppUrl,
  formatCurrency,
  formatDisplayDate,
  toWhatsAppNumber,
} from '../index.js';

describe('toWhatsAppNumber', () => {
  it.each([
    ['9876543210', '919876543210'],
    ['98765 43210', '919876543210'],
    ['098765-43210', '919876543210'],
    ['+91 98765 43210', '919876543210'],
    ['919876543210', '919876543210'],
    ['0091 98765 43210', '919876543210'],
    ['+971 50 123 4567', '971501234567'],
  ])('reads %s', (typed, expected) => {
    expect(toWhatsAppNumber(typed)).toBe(expected);
  });

  it.each([
    [''],
    ['   '],
    [undefined],
    [null],
    ['12345'],
    ['98765'],
    ['1234567890'], // Indian mobiles start with 6 to 9
    ['044 2345 6789'], // landline
    ['9876543210 / 9123456789'],
    ['9876543210, 9123456789'],
    ['98765432101'],
    ['+91 12345 67890'],
    ['call Ravi'],
  ])('asks for the number instead of guessing: %s', (typed) => {
    expect(toWhatsAppNumber(typed)).toBeNull();
  });

  it('does not assume India for businesses billing in another currency', () => {
    expect(toWhatsAppNumber('9876543210', 'USD')).toBeNull();
    expect(toWhatsAppNumber('+1 415 555 0100', 'USD')).toBe('14155550100');
  });
});

describe('share message', () => {
  const base = {
    kind: 'quote' as const,
    customerName: 'Ravi',
    businessName: 'Asha & Sons',
    documentNumber: 'QT-0001',
    totalAmount: 118000,
    balanceDue: 118000,
    currency: 'INR',
    url: 'https://x.example/q/abc',
  };

  it('ends with the link and survives special characters in the WhatsApp address', () => {
    const text = buildShareMessage({ ...base, validUntil: '2027-01-05' });
    expect(text).toContain('quotation QT-0001 from Asha & Sons');
    expect(text).toContain('₹1,18,000.00');
    expect(text).toContain('Valid until: 5 Jan 2027');
    expect(text.endsWith('\nhttps://x.example/q/abc')).toBe(true);

    const url = new URL(buildWhatsAppUrl('919876543210', text));
    expect(url.pathname).toBe('/919876543210');
    expect(url.searchParams.get('text')).toBe(text);
  });

  it('says when a quote was updated, and what is due on a bill', () => {
    expect(buildShareMessage({ ...base, revised: true })).toContain('updated quotation');
    const bill = { ...base, kind: 'bill' as const, documentNumber: 'INV-0001' };
    expect(buildShareMessage({ ...bill, balanceDue: 500 })).toContain('Balance due: ₹500.00');
    const paid = buildShareMessage({ ...bill, balanceDue: 0 });
    expect(paid).toContain('Fully paid');
    expect(paid).not.toContain('pay here');
  });

  it('builds page links with or without a trailing slash', () => {
    expect(buildSharePageUrl('https://x.example/', 'quote', 'a1')).toBe('https://x.example/q/a1');
    expect(buildSharePageUrl('https://x.example', 'bill', 'a1')).toBe('https://x.example/b/a1');
  });
});

describe('display formatting', () => {
  it('groups rupees the Indian way and survives an unknown currency', () => {
    expect(formatCurrency(1234567.5)).toBe('₹12,34,567.50');
    expect(formatCurrency(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatCurrency(10, 'Rupees')).toBe('Rupees 10.00');
  });

  it('never shifts a date-only value by time zone', () => {
    expect(formatDisplayDate('2026-01-01')).toBe('1 Jan 2026');
    expect(formatDisplayDate('')).toBe('');
    expect(formatDisplayDate(null)).toBe('');
    expect(formatDisplayDate('soon')).toBe('soon');
  });
});
