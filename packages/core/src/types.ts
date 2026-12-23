export type TaxMode = 'none' | 'flat' | 'gst';

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'card' | 'other';

export type QuoteStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'converted'
  | 'rejected'
  | 'expired';

export type BillStatus =
  | 'draft'
  | 'finalized'
  | 'partially_paid'
  | 'paid'
  | 'void';

export type StockMovementReason =
  | 'restock'
  | 'bill_finalize'
  | 'bill_void'
  | 'adjustment';

export type CustomFieldType = 'text' | 'number' | 'select';

export interface CustomFieldDefinition {
  key: string;
  label: string;
  type: CustomFieldType;
  options?: string[];
  required?: boolean;
}

export interface BankDetails {
  bankName?: string;
  accountHolder?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
}

/** Quote and bill layouts. Saved in client databases, so never rename or remove one. */
export const DOCUMENT_LAYOUT_TEMPLATES = [
  'classic',
  'modern',
  'compact',
  'elegant',
  'bold',
  'minimal',
  'sidebar',
  'traditional',
  'letterhead',
] as const;

export type DocumentLayoutTemplate = (typeof DOCUMENT_LAYOUT_TEMPLATES)[number];

export interface DocumentLayoutConfig {
  quoteTemplate: DocumentLayoutTemplate;
  billTemplate: DocumentLayoutTemplate;
  accentColor: string;
  showLogo: boolean;
  showTaxColumn: boolean;
  showUpiQr: boolean;
  showBankDetails: boolean;
  showPaymentHistory: boolean;
  showSignature: boolean;
}

export interface InventoryConfig {
  id: string;
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessTaxId: string;
  logoUrl: string;
  ownerName: string;
  ownerSignatureUrl: string;
  currency: string;
  quotePrefix: string;
  billPrefix: string;
  taxMode: TaxMode;
  requirePaymentBeforeBill: boolean;
  enableStockTracking: boolean;
  allowNegativeStock: boolean;
  upiId: string;
  upiPayeeName: string;
  bankDetails: BankDetails;
  customFields: CustomFieldDefinition[];
  units: string[];
  termsAndConditions: string;
  quoteTermsAndConditions: string;
  billTermsAndConditions: string;
  layoutConfig: DocumentLayoutConfig;
  /** Where customer pages are served. Set by the host Worker, never stored. */
  customerPageUrl?: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Item {
  id: string;
  categoryId: string | null;
  code: string | null;
  name: string;
  description: string;
  unit: string;
  purchasePrice: number;
  sellPrice: number;
  taxRate: number;
  trackStock: boolean;
  stockQty: number;
  lowStockThreshold: number;
  customAttributes: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  itemId: string;
  deltaQty: number;
  reason: StockMovementReason;
  refId: string | null;
  note: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  taxId: string;
  address: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerSnapshot {
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  address?: string;
}

export interface DocumentLineItem {
  id: string;
  itemId: string | null;
  sortOrder: number;
  name: string;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  lineTotal: number;
  customAttributes: Record<string, unknown>;
}

export type DiscountType = 'flat' | 'percent';

export interface DocumentDiscount {
  id: string;
  label: string;
  type: DiscountType;
  value: number;
  amount: number;
}

/** What the customer answered on the shared quote page. */
export interface CustomerResponse {
  type: 'accepted' | 'declined';
  name: string;
  /** Optional reason given when declining. */
  reason: string;
  respondedAt: string;
  /** Total the customer was looking at when they answered. */
  totalAmount: number;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  customerId: string | null;
  customerSnapshot: CustomerSnapshot;
  status: QuoteStatus;
  discountAmount: number;
  discounts: DocumentDiscount[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  shareToken: string;
  customerResponse: CustomerResponse | null;
  /** True when the price or items changed after the customer answered. */
  revisedAfterResponse: boolean;
  issuedAt: string;
  validUntil: string | null;
  notes: string;
  customFields: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  billNumber: string | null;
  sourceQuoteId: string | null;
  customerId: string | null;
  customerSnapshot: CustomerSnapshot;
  status: BillStatus;
  discountAmount: number;
  discounts: DocumentDiscount[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  shareToken: string;
  issuedAt: string;
  finalizedAt: string | null;
  notes: string;
  customFields: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  quoteId: string | null;
  billId: string | null;
  amount: number;
  paymentMethod: PaymentMethod | null;
  transactionRef: string;
  notes: string;
  isTokenAdvance: boolean;
  paidAt: string;
  createdAt: string;
}

export interface PaymentBreakdown {
  tokenPaid: number;
  billPaid: number;
  totalPaid: number;
  balanceDue: number;
  overpaidAmount: number;
  payments: Payment[];
}

export interface LowStockWarning {
  itemId: string;
  name: string;
  requestedQty: number;
  availableQty: number;
}

export interface QuoteWithDetails extends Quote {
  items: DocumentLineItem[];
  paymentBreakdown: PaymentBreakdown;
  lowStockWarnings: LowStockWarning[];
}

export interface BillWithDetails extends Bill {
  items: DocumentLineItem[];
  paymentBreakdown: PaymentBreakdown;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CustomerLedger {
  customer: Customer;
  quotes: Quote[];
  bills: Bill[];
  payments: Payment[];
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
}

export interface DashboardSummary {
  range: { from: string | null; to: string | null };
  quotes: {
    count: number;
    totalValue: number;
    byStatus: Record<QuoteStatus, number>;
    conversionRate: number;
  };
  bills: {
    count: number;
    totalBilled: number;
    totalCollected: number;
    tokenCollected: number;
    billCollected: number;
    outstandingReceivables: number;
    dailyTrend: Array<{ date: string; billed: number; collected: number }>;
  };
  inventory: {
    totalSkus: number;
    totalStockValuation: number;
    lowStockItems: Array<{
      id: string;
      name: string;
      code: string | null;
      stockQty: number;
      lowStockThreshold: number;
      unit: string;
    }>;
    categoryBreakdown: Array<{
      categoryId: string | null;
      categoryName: string;
      itemCount: number;
      stockValuation: number;
      salesTotal: number;
    }>;
  };
  customers: {
    totalCustomers: number;
    topCustomers: Array<{
      customerId: string;
      name: string;
      totalBilled: number;
      totalPaid: number;
      outstandingBalance: number;
    }>;
  };
}
