import type { DocumentLineItem, Item } from '@guna-yes/billcraft-core';
import { describe, expect, it } from 'vitest';
import {
  buildCustomerSnapshot,
  lineFromCatalogItem,
  linesFromDocument,
  linesToInput,
} from '../components/editor-state.js';
import { customerStatusLabel, statusLabel } from '../components/status-label.js';

const stored: DocumentLineItem = {
  id: 'l1',
  itemId: 'i1',
  sortOrder: 0,
  name: 'Table',
  description: 'Teak finish',
  unit: 'pcs',
  qty: 2,
  unitPrice: 1500,
  taxRate: 18,
  lineTotal: 3540,
  customAttributes: { colour: 'brown' },
};

describe('document editor state', () => {
  it('keeps descriptions and custom attributes when a document is opened and saved', () => {
    const [saved] = linesToInput(linesFromDocument([stored]));
    expect(saved).toMatchObject({
      itemId: 'i1',
      name: 'Table',
      description: 'Teak finish',
      qty: 2,
      unitPrice: 1500,
      taxRate: 18,
      customAttributes: { colour: 'brown' },
    });
  });

  it('keeps customer details the form does not show', () => {
    const original = {
      name: 'Asha',
      phone: '1',
      email: 'a@example.com',
      taxId: 'T1',
      address: '5 Sample Road',
    };
    expect(buildCustomerSnapshot(original, ' Asha K ', '2')).toEqual({
      ...original,
      name: 'Asha K',
      phone: '2',
    });
    expect(buildCustomerSnapshot(null, 'Walk-in', '')).toEqual({
      name: 'Walk-in',
      phone: undefined,
    });
  });

  it('does not carry the old description to a newly picked item', () => {
    const [line] = linesFromDocument([stored]);
    const picked = lineFromCatalogItem(line!, {
      id: 'i2',
      categoryId: null,
      name: 'Chair',
      description: 'Oak',
      unit: 'pcs',
      sellPrice: 500,
      taxRate: 5,
    } as Item);
    expect(picked).toMatchObject({
      itemId: 'i2',
      name: 'Chair',
      description: 'Oak',
      customAttributes: {},
      qty: 2,
      unitPrice: 500,
    });
  });

  it('drops blank lines', () => {
    expect(linesToInput([{ ...linesFromDocument([stored])[0]!, name: ' ' }])).toEqual([]);
  });

  it('shows void bills as discarded', () => {
    expect(statusLabel('void')).toBe('discarded');
    expect(statusLabel('partially_paid')).toBe('partially paid');
    expect(statusLabel('draft')).toBe('draft');
    expect(statusLabel('sent')).toBe('waiting for reply');
    expect(statusLabel('rejected')).toBe('declined');
    // Customers never see internal words such as "draft" or "sent" on their quote
    expect(customerStatusLabel('quote', 'draft')).toBe('open');
    expect(customerStatusLabel('quote', 'sent')).toBe('open');
    expect(customerStatusLabel('bill', 'draft')).toBe('draft');
    expect(customerStatusLabel('bill', 'finalized')).toBe('unpaid');
  });
});
