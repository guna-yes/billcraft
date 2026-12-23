import type {
  BankDetails,
  Bill,
  Category,
  CustomFieldDefinition,
  Customer,
  CustomerResponse,
  CustomerSnapshot,
  DocumentDiscount,
  DocumentLayoutConfig,
  DocumentLineItem,
  InventoryConfig,
  Item,
  Payment,
  PaymentMethod,
  Quote,
  StockMovement,
  StockMovementReason,
  TaxMode,
} from '@guna-yes/billcraft-core';

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapConfigRow(row: Record<string, unknown>): InventoryConfig {
  return {
    id: String(row.id),
    businessName: String(row.business_name),
    businessAddress: String(row.business_address ?? ''),
    businessPhone: String(row.business_phone ?? ''),
    businessTaxId: String(row.business_tax_id ?? ''),
    logoUrl: String(row.logo_url ?? ''),
    ownerName: String(row.owner_name ?? ''),
    ownerSignatureUrl: String(row.owner_signature_url ?? ''),
    currency: String(row.currency ?? 'INR'),
    quotePrefix: String(row.quote_prefix ?? 'QT-'),
    billPrefix: String(row.bill_prefix ?? 'INV-'),
    taxMode: (row.tax_mode as TaxMode) ?? 'flat',
    requirePaymentBeforeBill: Number(row.require_payment_before_bill) === 1,
    enableStockTracking: Number(row.enable_stock_tracking) === 1,
    allowNegativeStock: Number(row.allow_negative_stock) === 1,
    upiId: String(row.upi_id ?? ''),
    upiPayeeName: String(row.upi_payee_name ?? ''),
    bankDetails: parseJson<BankDetails>(row.bank_details_json as string, {}),
    customFields: parseJson<CustomFieldDefinition[]>(
      row.custom_fields_json as string,
      [],
    ),
    units: parseJson<string[]>(row.units_json as string, [
      'pcs',
      'kg',
      'box',
      'sqft',
    ]),
    termsAndConditions: String(row.terms_and_conditions ?? ''),
    quoteTermsAndConditions: String(row.quote_terms_and_conditions ?? ''),
    billTermsAndConditions: String(row.bill_terms_and_conditions ?? ''),
    layoutConfig: {
      quoteTemplate: 'classic',
      billTemplate: 'classic',
      accentColor: '#2563eb',
      showLogo: true,
      showTaxColumn: true,
      showUpiQr: true,
      showBankDetails: true,
      showPaymentHistory: true,
      showSignature: true,
      ...parseJson<Partial<DocumentLayoutConfig>>(
        row.layout_config_json as string,
        {},
      ),
    },
    updatedAt: String(row.updated_at),
  };
}

export function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    parentId: row.parent_id ? String(row.parent_id) : null,
    sortOrder: Number(row.sort_order ?? 0),
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapItemRow(row: Record<string, unknown>): Item {
  return {
    id: String(row.id),
    categoryId: row.category_id ? String(row.category_id) : null,
    code: row.code ? String(row.code) : null,
    name: String(row.name),
    description: String(row.description ?? ''),
    unit: String(row.unit ?? 'pcs'),
    purchasePrice: Number(row.purchase_price ?? 0),
    sellPrice: Number(row.sell_price ?? 0),
    taxRate: Number(row.tax_rate ?? 0),
    trackStock: Number(row.track_stock) === 1,
    stockQty: Number(row.stock_qty ?? 0),
    lowStockThreshold: Number(row.low_stock_threshold ?? 0),
    customAttributes: parseJson<Record<string, unknown>>(
      row.custom_attributes_json as string,
      {},
    ),
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapStockMovementRow(
  row: Record<string, unknown>,
): StockMovement {
  return {
    id: String(row.id),
    itemId: String(row.item_id),
    deltaQty: Number(row.delta_qty),
    reason: row.reason as StockMovementReason,
    refId: row.ref_id ? String(row.ref_id) : null,
    note: String(row.note ?? ''),
    createdAt: String(row.created_at),
  };
}

export function mapCustomerRow(row: Record<string, unknown>): Customer {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    taxId: String(row.tax_id ?? ''),
    address: String(row.address ?? ''),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapLineItemRow(row: Record<string, unknown>): DocumentLineItem {
  return {
    id: String(row.id),
    itemId: row.item_id ? String(row.item_id) : null,
    sortOrder: Number(row.sort_order ?? 0),
    name: String(row.name),
    description: String(row.description ?? ''),
    unit: String(row.unit ?? 'pcs'),
    qty: Number(row.qty),
    unitPrice: Number(row.unit_price),
    taxRate: Number(row.tax_rate ?? 0),
    lineTotal: Number(row.line_total),
    customAttributes: parseJson<Record<string, unknown>>(
      row.custom_attributes_json as string,
      {},
    ),
  };
}

export function mapQuoteRow(row: Record<string, unknown>): Quote {
  return {
    id: String(row.id),
    quoteNumber: String(row.quote_number),
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerSnapshot: parseJson<CustomerSnapshot>(
      row.customer_snapshot_json as string,
      { name: '' },
    ),
    status: row.status as Quote['status'],
    discountAmount: Number(row.discount_amount ?? 0),
    discounts: parseJson<DocumentDiscount[]>(row.discounts_json as string, []),
    subtotal: Number(row.subtotal ?? 0),
    taxAmount: Number(row.tax_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    shareToken: String(row.share_token),
    issuedAt: String(row.issued_at),
    customerResponse: parseJson<CustomerResponse | null>(
      row.customer_response_json as string,
      null,
    ),
    revisedAfterResponse: Number(row.revised_after_response ?? 0) === 1,
    validUntil: row.valid_until ? String(row.valid_until) : null,
    notes: String(row.notes ?? ''),
    customFields: parseJson<Record<string, unknown>>(
      row.custom_fields_json as string,
      {},
    ),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapBillRow(row: Record<string, unknown>): Bill {
  return {
    id: String(row.id),
    billNumber: row.bill_number ? String(row.bill_number) : null,
    sourceQuoteId: row.source_quote_id ? String(row.source_quote_id) : null,
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerSnapshot: parseJson<CustomerSnapshot>(
      row.customer_snapshot_json as string,
      { name: '' },
    ),
    status: row.status as Bill['status'],
    discountAmount: Number(row.discount_amount ?? 0),
    discounts: parseJson<DocumentDiscount[]>(row.discounts_json as string, []),
    subtotal: Number(row.subtotal ?? 0),
    taxAmount: Number(row.tax_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    shareToken: String(row.share_token),
    issuedAt: String(row.issued_at),
    finalizedAt: row.finalized_at ? String(row.finalized_at) : null,
    notes: String(row.notes ?? ''),
    customFields: parseJson<Record<string, unknown>>(
      row.custom_fields_json as string,
      {},
    ),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapPaymentRow(row: Record<string, unknown>): Payment {
  return {
    id: String(row.id),
    quoteId: row.quote_id ? String(row.quote_id) : null,
    billId: row.bill_id ? String(row.bill_id) : null,
    amount: Number(row.amount),
    paymentMethod: row.payment_method
      ? (String(row.payment_method) as PaymentMethod)
      : null,
    transactionRef: String(row.transaction_ref ?? ''),
    notes: String(row.notes ?? ''),
    isTokenAdvance: Number(row.is_token_advance) === 1,
    paidAt: String(row.paid_at),
    createdAt: String(row.created_at),
  };
}
