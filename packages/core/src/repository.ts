import type {
  AcceptQuoteInput,
  AdjustStockInput,
  CreateBillInput,
  CreateCategoryInput,
  CreateCustomerInput,
  CreateItemInput,
  CreateQuoteInput,
  DeclineQuoteInput,
  FinalizeBillInput,
  RecordPaymentInput,
  UpdateBillInput,
  UpdateCategoryInput,
  UpdateConfigInput,
  UpdateCustomerInput,
  UpdateItemInput,
  UpdateQuoteInput,
} from './schemas.js';
import type {
  Bill,
  BillStatus,
  BillWithDetails,
  Category,
  Customer,
  CustomerLedger,
  DashboardSummary,
  InventoryConfig,
  Item,
  PaginatedResult,
  Payment,
  Quote,
  QuoteStatus,
  QuoteWithDetails,
  StockMovement,
} from './types.js';

export interface ListItemsFilter {
  categoryId?: string;
  search?: string;
  activeOnly?: boolean;
  page?: number;
  limit?: number;
}

export interface ListCustomersFilter {
  search?: string;
  page?: number;
  limit?: number;
}

export interface ListQuotesFilter {
  status?: QuoteStatus;
  customerId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface ListBillsFilter {
  status?: BillStatus;
  customerId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface SummaryRange {
  from?: string;
  to?: string;
}

/**
 * Storage-agnostic repository contract implemented by adapters (D1, Postgres, etc.).
 */
export interface BillcraftRepository {
  // Config
  getConfig(): Promise<InventoryConfig>;
  updateConfig(input: UpdateConfigInput): Promise<InventoryConfig>;

  // Categories
  listCategories(activeOnly?: boolean): Promise<Category[]>;
  getCategory(id: string): Promise<Category | null>;
  createCategory(input: CreateCategoryInput): Promise<Category>;
  updateCategory(id: string, input: UpdateCategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;

  // Items & Stock
  listItems(filter?: ListItemsFilter): Promise<PaginatedResult<Item>>;
  getItem(id: string): Promise<Item | null>;
  createItem(input: CreateItemInput): Promise<Item>;
  updateItem(id: string, input: UpdateItemInput): Promise<Item>;
  adjustStock(id: string, input: AdjustStockInput): Promise<Item>;
  listStockMovements(itemId: string): Promise<StockMovement[]>;

  // Customers
  listCustomers(filter?: ListCustomersFilter): Promise<PaginatedResult<Customer>>;
  getCustomer(id: string): Promise<Customer | null>;
  createCustomer(input: CreateCustomerInput): Promise<Customer>;
  updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer>;
  getCustomerLedger(id: string): Promise<CustomerLedger>;

  // Quotes
  listQuotes(filter?: ListQuotesFilter): Promise<PaginatedResult<Quote>>;
  getQuote(id: string): Promise<QuoteWithDetails | null>;
  getQuoteByToken(shareToken: string): Promise<QuoteWithDetails | null>;
  createQuote(input: CreateQuoteInput): Promise<QuoteWithDetails>;
  updateQuote(id: string, input: UpdateQuoteInput): Promise<QuoteWithDetails>;
  deleteQuote(id: string): Promise<void>;
  duplicateQuote(id: string): Promise<QuoteWithDetails>;
  /** Move a draft to `sent`. Any other status is left as it is. */
  markQuoteSent(id: string): Promise<QuoteWithDetails>;
  acceptQuoteByToken(
    shareToken: string,
    input: AcceptQuoteInput,
  ): Promise<QuoteWithDetails>;
  declineQuoteByToken(
    shareToken: string,
    input: DeclineQuoteInput,
  ): Promise<QuoteWithDetails>;
  recordQuotePayment(
    quoteId: string,
    input: RecordPaymentInput,
  ): Promise<Payment>;
  convertQuoteToBill(quoteId: string): Promise<BillWithDetails>;

  // Bills
  listBills(filter?: ListBillsFilter): Promise<PaginatedResult<Bill>>;
  getBill(id: string): Promise<BillWithDetails | null>;
  getBillByToken(shareToken: string): Promise<BillWithDetails | null>;
  createBill(input: CreateBillInput): Promise<BillWithDetails>;
  updateBill(id: string, input: UpdateBillInput): Promise<BillWithDetails>;
  finalizeBill(
    id: string,
    input: FinalizeBillInput,
  ): Promise<BillWithDetails>;
  recordBillPayment(
    billId: string,
    input: RecordPaymentInput,
  ): Promise<BillWithDetails>;
  voidBill(id: string): Promise<BillWithDetails>;

  // Summary
  getSummary(range?: SummaryRange): Promise<DashboardSummary>;
}
