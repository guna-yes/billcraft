import { z } from 'zod';
import { DOCUMENT_LAYOUT_TEMPLATES } from './types.js';

export const taxModeSchema = z.enum(['none', 'flat', 'gst']);
export const paymentMethodSchema = z.enum([
  'cash',
  'upi',
  'bank_transfer',
  'card',
  'other',
]);
export const quoteStatusSchema = z.enum([
  'draft',
  'sent',
  'accepted',
  'converted',
  'rejected',
  'expired',
]);
export const billStatusSchema = z.enum([
  'draft',
  'finalized',
  'partially_paid',
  'paid',
  'void',
]);
export const stockMovementReasonSchema = z.enum([
  'restock',
  'bill_finalize',
  'bill_void',
  'adjustment',
]);

export const customFieldDefinitionSchema = z.object({
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(100),
  type: z.enum(['text', 'number', 'select']),
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
});

export const bankDetailsSchema = z.object({
  bankName: z.string().optional(),
  accountHolder: z.string().optional(),
  accountNumber: z.string().optional(),
  ifsc: z.string().optional(),
  branch: z.string().optional(),
});

export const documentLayoutTemplateSchema = z.enum(DOCUMENT_LAYOUT_TEMPLATES);

export const documentLayoutConfigSchema = z.object({
  quoteTemplate: documentLayoutTemplateSchema.optional(),
  billTemplate: documentLayoutTemplateSchema.optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  showLogo: z.boolean().optional(),
  showTaxColumn: z.boolean().optional(),
  showUpiQr: z.boolean().optional(),
  showBankDetails: z.boolean().optional(),
  showPaymentHistory: z.boolean().optional(),
  showSignature: z.boolean().optional(),
});

export const updateConfigSchema = z.object({
  businessName: z.string().min(1).max(200).optional(),
  businessAddress: z.string().max(500).optional(),
  businessPhone: z.string().max(50).optional(),
  businessTaxId: z.string().max(100).optional(),
  logoUrl: z.string().max(200000).optional(),
  ownerName: z.string().max(120).optional(),
  ownerSignatureUrl: z.string().max(200000).optional(),
  currency: z.string().min(1).max(10).optional(),
  quotePrefix: z.string().min(1).max(20).optional(),
  billPrefix: z.string().min(1).max(20).optional(),
  taxMode: taxModeSchema.optional(),
  requirePaymentBeforeBill: z.boolean().optional(),
  enableStockTracking: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  upiId: z.string().max(120).optional(),
  upiPayeeName: z.string().max(120).optional(),
  bankDetails: bankDetailsSchema.optional(),
  customFields: z.array(customFieldDefinitionSchema).optional(),
  units: z.array(z.string().min(1).max(32)).min(1).optional(),
  termsAndConditions: z.string().max(5000).optional(),
  quoteTermsAndConditions: z.string().max(5000).optional(),
  billTermsAndConditions: z.string().max(5000).optional(),
  layoutConfig: documentLayoutConfigSchema.optional(),
});

export const createCategorySchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  parentId: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();

export const createItemSchema = z.object({
  categoryId: z.string().min(1).nullable().optional(),
  code: z.string().min(1).max(64).nullable().optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  unit: z.string().min(1).max(32).optional(),
  purchasePrice: z.number().min(0).optional(),
  sellPrice: z.number().min(0).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  trackStock: z.boolean().optional(),
  stockQty: z.number().optional(),
  lowStockThreshold: z.number().min(0).optional(),
  customAttributes: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
});

export const updateItemSchema = createItemSchema.partial();

export const adjustStockSchema = z.object({
  deltaQty: z.number().refine((v) => v !== 0, {
    message: 'deltaQty must be non-zero',
  }),
  reason: z.enum(['restock', 'adjustment']).optional(),
  note: z.string().max(500).optional(),
});

export const createCustomerSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().max(50).optional(),
  email: z.string().email().or(z.literal('')).optional(),
  taxId: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export const customerSnapshotSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().max(50).optional(),
  email: z.string().max(200).optional(),
  taxId: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
});

export const documentLineItemInputSchema = z.object({
  itemId: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  unit: z.string().min(1).max(32).optional(),
  qty: z.number().positive(),
  unitPrice: z.number().min(0),
  taxRate: z.number().min(0).max(100).optional(),
  customAttributes: z.record(z.unknown()).optional(),
});

export const discountTypeSchema = z.enum(['flat', 'percent']);

export const documentDiscountInputSchema = z.object({
  label: z.string().min(1).max(120),
  type: discountTypeSchema.default('flat'),
  value: z.number().min(0),
});

export const createQuoteSchema = z.object({
  customerId: z.string().min(1).nullable().optional(),
  customerSnapshot: customerSnapshotSchema,
  status: quoteStatusSchema.optional(),
  discountAmount: z.number().min(0).optional(),
  discounts: z.array(documentDiscountInputSchema).optional(),
  issuedAt: z.string().min(1).optional(),
  validUntil: z.string().min(1).nullable().optional(),
  notes: z.string().max(2000).optional(),
  customFields: z.record(z.unknown()).optional(),
  items: z.array(documentLineItemInputSchema).min(1),
});

export const updateQuoteSchema = z.object({
  customerId: z.string().min(1).nullable().optional(),
  customerSnapshot: customerSnapshotSchema.optional(),
  status: quoteStatusSchema.optional(),
  discountAmount: z.number().min(0).optional(),
  discounts: z.array(documentDiscountInputSchema).optional(),
  issuedAt: z.string().min(1).optional(),
  validUntil: z.string().min(1).nullable().optional(),
  notes: z.string().max(2000).optional(),
  customFields: z.record(z.unknown()).optional(),
  items: z.array(documentLineItemInputSchema).min(1).optional(),
});

/** `version` is the quote's `updatedAt` as the customer saw it. */
export const acceptQuoteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  version: z.string().min(1),
});

export const declineQuoteSchema = z.object({
  name: z.string().trim().max(120).default(''),
  reason: z.string().trim().max(500).default(''),
  version: z.string().min(1),
});

export const createBillSchema = z.object({
  customerId: z.string().min(1).nullable().optional(),
  customerSnapshot: customerSnapshotSchema,
  discountAmount: z.number().min(0).optional(),
  discounts: z.array(documentDiscountInputSchema).optional(),
  issuedAt: z.string().min(1).optional(),
  notes: z.string().max(2000).optional(),
  customFields: z.record(z.unknown()).optional(),
  items: z.array(documentLineItemInputSchema).min(1),
});

export const updateBillSchema = z.object({
  customerId: z.string().min(1).nullable().optional(),
  customerSnapshot: customerSnapshotSchema.optional(),
  discountAmount: z.number().min(0).optional(),
  discounts: z.array(documentDiscountInputSchema).optional(),
  issuedAt: z.string().min(1).optional(),
  notes: z.string().max(2000).optional(),
  customFields: z.record(z.unknown()).optional(),
  items: z.array(documentLineItemInputSchema).min(1).optional(),
});

export const recordPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentMethod: paymentMethodSchema.nullable().optional(),
  transactionRef: z.string().max(200).optional(),
  notes: z.string().max(500).optional(),
  paidAt: z.string().min(1).optional(),
});

export const finalizeBillSchema = z.object({
  paidAmount: z.number().min(0),
  paymentMethod: paymentMethodSchema.nullable().optional(),
  transactionRef: z.string().max(200).optional(),
  notes: z.string().max(500).optional(),
  paidAt: z.string().min(1).optional(),
});

export type UpdateConfigInput = z.infer<typeof updateConfigSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type DocumentLineItemInput = z.infer<typeof documentLineItemInputSchema>;
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;
export type AcceptQuoteInput = z.input<typeof acceptQuoteSchema>;
export type DeclineQuoteInput = z.input<typeof declineQuoteSchema>;
export type CreateBillInput = z.infer<typeof createBillSchema>;
export type UpdateBillInput = z.infer<typeof updateBillSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type FinalizeBillInput = z.infer<typeof finalizeBillSchema>;
