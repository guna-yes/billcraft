import type {
  CustomerSnapshot,
  DocumentLineItem,
  DocumentLineItemInput,
  Item,
} from '@guna-yes/billcraft-core';

export interface EditableLine {
  categoryId?: string;
  itemId: string | null;
  name: string;
  /** Not editable in the form, but carried through so saving never erases it. */
  description?: string;
  unit: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  /** Not editable in the form, but carried through so saving never erases it. */
  customAttributes?: Record<string, unknown>;
}

export function linesFromDocument(items: DocumentLineItem[]): EditableLine[] {
  return items.map((l) => ({
    itemId: l.itemId,
    name: l.name,
    description: l.description,
    unit: l.unit,
    qty: l.qty,
    unitPrice: l.unitPrice,
    taxRate: l.taxRate,
    customAttributes: l.customAttributes,
  }));
}

export function lineFromCatalogItem(
  line: EditableLine,
  item: Item,
): EditableLine {
  return {
    ...line,
    categoryId: item.categoryId ?? '',
    itemId: item.id,
    name: item.name,
    description: item.description,
    unit: item.unit,
    unitPrice: item.sellPrice,
    taxRate: item.taxRate,
    customAttributes: {},
  };
}

export function linesToInput(lines: EditableLine[]): DocumentLineItemInput[] {
  return lines
    .filter((l) => l.name.trim())
    .map((l, idx) => ({
      itemId: l.itemId,
      sortOrder: idx,
      name: l.name.trim(),
      description: l.description ?? '',
      unit: l.unit || 'pcs',
      qty: Number(l.qty) || 1,
      unitPrice: Number(l.unitPrice) || 0,
      taxRate: Number(l.taxRate) || 0,
      customAttributes: l.customAttributes ?? {},
    }));
}

/** Merge the edited name and phone over the customer details already on the document. */
export function buildCustomerSnapshot(
  original: CustomerSnapshot | null,
  name: string,
  phone: string,
): CustomerSnapshot {
  return {
    ...(original ?? {}),
    name: name.trim(),
    phone: phone.trim() || undefined,
  };
}
