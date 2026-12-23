import type {
  AcceptQuoteInput,
  AdjustStockInput,
  Bill,
  BillWithDetails,
  Category,
  CreateBillInput,
  CreateCategoryInput,
  CreateCustomerInput,
  CreateItemInput,
  CreateQuoteInput,
  Customer,
  CustomerLedger,
  DashboardSummary,
  DeclineQuoteInput,
  FinalizeBillInput,
  InventoryConfig,
  Item,
  ListBillsFilter,
  ListCustomersFilter,
  ListItemsFilter,
  ListQuotesFilter,
  PaginatedResult,
  Payment,
  Quote,
  QuoteWithDetails,
  RecordPaymentInput,
  StockMovement,
  SummaryRange,
  UpdateBillInput,
  UpdateCategoryInput,
  UpdateConfigInput,
  UpdateCustomerInput,
  UpdateItemInput,
  UpdateQuoteInput,
} from '@guna-yes/billcraft-core';

export interface BillcraftClientOptions {
  baseUrl: string;
  apiKey?: string;
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  getHeaders?: () =>
    | Record<string, string>
    | Promise<Record<string, string>>;
}

export interface PublicBusinessInfo {
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessTaxId: string;
  logoUrl: string;
  ownerName?: string;
  ownerSignatureUrl?: string;
  currency: string;
  upiId: string;
  upiPayeeName: string;
  bankDetails: InventoryConfig['bankDetails'];
  termsAndConditions: string;
  quoteTermsAndConditions?: string;
  billTermsAndConditions?: string;
  layoutConfig?: InventoryConfig['layoutConfig'];
}

export interface PublicQuoteResponse {
  quote: QuoteWithDetails;
  business: PublicBusinessInfo;
  upiUri: string | null;
}

export interface PublicBillResponse {
  bill: BillWithDetails;
  business: PublicBusinessInfo;
  upiUri: string | null;
}

export class BillcraftApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'BillcraftApiError';
  }
}

export class BillcraftClient {
  private readonly baseUrl: string;

  constructor(private readonly options: BillcraftClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: unknown; skipAuth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (!init.skipAuth) {
      if (this.options.getHeaders) {
        Object.assign(headers, await this.options.getHeaders());
      }
      const token = this.options.getToken
        ? await this.options.getToken()
        : this.options.apiKey;
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!res.ok) {
      const err = (data.error ?? {}) as Record<string, unknown>;
      throw new BillcraftApiError(
        res.status,
        String(err.code ?? 'API_ERROR'),
        String(err.message ?? `Request failed (${res.status})`),
        err.details,
      );
    }

    return data as T;
  }

  private qs(params: Record<string, string | number | boolean | undefined>): string {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') {
        search.set(k, String(v));
      }
    }
    const str = search.toString();
    return str ? `?${str}` : '';
  }

  // Config
  getConfig(): Promise<InventoryConfig> {
    return this.request('/config');
  }
  updateConfig(input: UpdateConfigInput): Promise<InventoryConfig> {
    return this.request('/config', { method: 'PUT', body: input });
  }

  // Categories
  listCategories(activeOnly = false): Promise<Category[]> {
    return this.request(`/categories${this.qs({ activeOnly: activeOnly || undefined })}`);
  }
  createCategory(input: CreateCategoryInput): Promise<Category> {
    return this.request('/categories', { method: 'POST', body: input });
  }
  updateCategory(id: string, input: UpdateCategoryInput): Promise<Category> {
    return this.request(`/categories/${id}`, { method: 'PATCH', body: input });
  }
  deleteCategory(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/categories/${id}`, { method: 'DELETE' });
  }

  // Items
  listItems(filter?: ListItemsFilter): Promise<PaginatedResult<Item>> {
    return this.request(
      `/items${this.qs({
        categoryId: filter?.categoryId,
        search: filter?.search,
        activeOnly: filter?.activeOnly || undefined,
        page: filter?.page,
        limit: filter?.limit,
      })}`,
    );
  }
  createItem(input: CreateItemInput): Promise<Item> {
    return this.request('/items', { method: 'POST', body: input });
  }
  updateItem(id: string, input: UpdateItemInput): Promise<Item> {
    return this.request(`/items/${id}`, { method: 'PATCH', body: input });
  }
  adjustStock(id: string, input: AdjustStockInput): Promise<Item> {
    return this.request(`/items/${id}/adjust-stock`, {
      method: 'POST',
      body: input,
    });
  }
  listStockMovements(id: string): Promise<StockMovement[]> {
    return this.request(`/items/${id}/movements`);
  }

  // Customers
  listCustomers(
    filter?: ListCustomersFilter,
  ): Promise<PaginatedResult<Customer>> {
    return this.request(
      `/customers${this.qs({
        search: filter?.search,
        page: filter?.page,
        limit: filter?.limit,
      })}`,
    );
  }
  createCustomer(input: CreateCustomerInput): Promise<Customer> {
    return this.request('/customers', { method: 'POST', body: input });
  }
  updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer> {
    return this.request(`/customers/${id}`, { method: 'PATCH', body: input });
  }
  getCustomerLedger(id: string): Promise<CustomerLedger> {
    return this.request(`/customers/${id}/ledger`);
  }

  // Quotes
  listQuotes(filter?: ListQuotesFilter): Promise<PaginatedResult<Quote>> {
    return this.request(
      `/quotes${this.qs({
        status: filter?.status,
        customerId: filter?.customerId,
        search: filter?.search,
        from: filter?.from,
        to: filter?.to,
        page: filter?.page,
        limit: filter?.limit,
      })}`,
    );
  }
  getQuote(id: string): Promise<QuoteWithDetails> {
    return this.request(`/quotes/${id}`);
  }
  createQuote(input: CreateQuoteInput): Promise<QuoteWithDetails> {
    return this.request('/quotes', { method: 'POST', body: input });
  }
  updateQuote(id: string, input: UpdateQuoteInput): Promise<QuoteWithDetails> {
    return this.request(`/quotes/${id}`, { method: 'PATCH', body: input });
  }
  deleteQuote(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/quotes/${id}`, { method: 'DELETE' });
  }
  duplicateQuote(id: string): Promise<QuoteWithDetails> {
    return this.request(`/quotes/${id}/duplicate`, { method: 'POST' });
  }
  markQuoteSent(id: string): Promise<QuoteWithDetails> {
    return this.request(`/quotes/${id}/send`, { method: 'POST' });
  }
  recordQuotePayment(id: string, input: RecordPaymentInput): Promise<Payment> {
    return this.request(`/quotes/${id}/payments`, {
      method: 'POST',
      body: input,
    });
  }
  convertQuoteToBill(id: string): Promise<BillWithDetails> {
    return this.request(`/quotes/${id}/convert`, { method: 'POST' });
  }

  // Bills
  listBills(filter?: ListBillsFilter): Promise<PaginatedResult<Bill>> {
    return this.request(
      `/bills${this.qs({
        status: filter?.status,
        customerId: filter?.customerId,
        search: filter?.search,
        from: filter?.from,
        to: filter?.to,
        page: filter?.page,
        limit: filter?.limit,
      })}`,
    );
  }
  getBill(id: string): Promise<BillWithDetails> {
    return this.request(`/bills/${id}`);
  }
  createBill(input: CreateBillInput): Promise<BillWithDetails> {
    return this.request('/bills', { method: 'POST', body: input });
  }
  updateBill(id: string, input: UpdateBillInput): Promise<BillWithDetails> {
    return this.request(`/bills/${id}`, { method: 'PATCH', body: input });
  }
  finalizeBill(id: string, input: FinalizeBillInput): Promise<BillWithDetails> {
    return this.request(`/bills/${id}/finalize`, {
      method: 'POST',
      body: input,
    });
  }
  recordBillPayment(
    id: string,
    input: RecordPaymentInput,
  ): Promise<BillWithDetails> {
    return this.request(`/bills/${id}/payments`, {
      method: 'POST',
      body: input,
    });
  }
  voidBill(id: string): Promise<BillWithDetails> {
    return this.request(`/bills/${id}/void`, { method: 'POST' });
  }

  // Summary
  getSummary(range?: SummaryRange): Promise<DashboardSummary> {
    return this.request(
      `/summary${this.qs({ from: range?.from, to: range?.to })}`,
    );
  }

  // Public Share Links
  getPublicQuote(token: string): Promise<PublicQuoteResponse> {
    return this.request(`/public/quotes/${token}`, { skipAuth: true });
  }
  acceptPublicQuote(
    token: string,
    input: AcceptQuoteInput,
  ): Promise<QuoteWithDetails> {
    return this.request(`/public/quotes/${token}/accept`, {
      method: 'POST',
      body: input,
      skipAuth: true,
    });
  }
  declinePublicQuote(
    token: string,
    input: DeclineQuoteInput,
  ): Promise<QuoteWithDetails> {
    return this.request(`/public/quotes/${token}/decline`, {
      method: 'POST',
      body: input,
      skipAuth: true,
    });
  }
  getPublicBill(token: string): Promise<PublicBillResponse> {
    return this.request(`/public/bills/${token}`, { skipAuth: true });
  }
}
