import { describe, expect, it } from 'vitest';
import { amountInWords, isQuoteExpired, updateConfigSchema, DOCUMENT_LAYOUT_TEMPLATES } from '../index.js';

describe('amountInWords', () => {
  it.each([
    [0, 'Rupees Zero Only'],
    [1, 'Rupees One Only'],
    [19, 'Rupees Nineteen Only'],
    [40, 'Rupees Forty Only'],
    [100, 'Rupees One Hundred Only'],
    [100000, 'Rupees One Lakh Only'],
    [118000.5, 'Rupees One Lakh Eighteen Thousand and Fifty Paise Only'],
    [1234567.89, 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only'],
    [10000000, 'Rupees One Crore Only'],
    [12345678901, 'Rupees One Thousand Two Hundred Thirty Four Crore Fifty Six Lakh Seventy Eight Thousand Nine Hundred One Only'],
    [0.05, 'Five Paise Only'],
    [1.005, 'Rupees One and One Paise Only'],
    [0.999, 'Rupees One Only'],
  ])('%d', (amount, words) => {
    expect(amountInWords(amount)).toBe(words);
  });

  it('stays silent when it has no correct wording', () => {
    expect(amountInWords(100, 'USD')).toBe('');
    expect(amountInWords(-5)).toBe('');
    expect(amountInWords(NaN)).toBe('');
    expect(amountInWords(1e20)).toBe('');
  });
});

describe('isQuoteExpired', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');
  it('counts the last day as valid, and only open quotes as expired', () => {
    expect(isQuoteExpired({ status: 'sent', validUntil: '2026-12-22' }, now)).toBe(false);
    expect(isQuoteExpired({ status: 'sent', validUntil: '2026-12-21' }, now)).toBe(true);
    expect(isQuoteExpired({ status: 'draft', validUntil: '2026-12-22T11:00:00.000Z' }, now)).toBe(true);
    expect(isQuoteExpired({ status: 'sent', validUntil: null }, now)).toBe(false);
    expect(isQuoteExpired({ status: 'accepted', validUntil: '2020-01-01' }, now)).toBe(false);
    expect(isQuoteExpired({ status: 'expired', validUntil: null }, now)).toBe(true);
  });
});

describe('layout settings', () => {
  it('accepts every layout, keeps the first three names, and rejects unknown ones', () => {
    expect(DOCUMENT_LAYOUT_TEMPLATES.slice(0, 3)).toEqual(['classic', 'modern', 'compact']);
    for (const quoteTemplate of DOCUMENT_LAYOUT_TEMPLATES) {
      expect(updateConfigSchema.safeParse({ layoutConfig: { quoteTemplate } }).success).toBe(true);
    }
    expect(updateConfigSchema.safeParse({ layoutConfig: { billTemplate: 'fancy' } }).success).toBe(false);
  });
});
