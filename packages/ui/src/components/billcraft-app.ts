import { LitElement, html } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { customElement, property, state } from 'lit/decorators.js';
import {
  DOCUMENT_LAYOUT_TEMPLATES,
  buildShareMessage,
  buildSharePageUrl,
  buildWhatsAppUrl,
  calculateDocumentTotals,
  canConvertQuote,
  formatCurrency,
  formatDisplayDate,
  isQuoteExpired,
  resolveDiscounts,
  toWhatsAppNumber,
  type Bill,
  type BillStatus,
  type BillWithDetails,
  type Category,
  type Customer,
  type CustomerLedger,
  type DashboardSummary,
  type DiscountType,
  type DocumentLayoutTemplate,
  type CustomerSnapshot,
  type InventoryConfig,
  type Item,
  type PaymentMethod,
  type Quote,
  type QuoteStatus,
  type QuoteWithDetails,
  type TaxMode,
} from '@guna-yes/billcraft-core';
import {
  BillcraftClient,
  type PublicBusinessInfo,
} from '../client/billcraft-client.js';
import {
  emitPdfOrDownload,
  generateDocumentPdf,
  renderDocumentPages,
} from '../pdf/document-pdf.js';
import type { DocumentParams } from '../pdf/document-view.js';
import {
  buildCustomerSnapshot,
  lineFromCatalogItem,
  linesFromDocument,
  linesToInput,
  type EditableLine,
} from './editor-state.js';
import { LAYOUT_OPTIONS } from './layout-options.js';
import { getPaginationInfo } from './pagination.js';
import { statusLabel } from './status-label.js';
import { renderMonthlyBarChart, renderPieChart } from './dashboard-charts.js';
import { billcraftStyles } from './styles.js';
import { renderTotals } from './totals.js';

type TabKey = 'dashboard' | 'quotes' | 'bills' | 'catalog' | 'customers' | 'settings';

/**
 * Options for a select whose choices load later. Marking the option itself keeps
 * the saved choice selected; setting the select's value before its options exist does not.
 */
function renderOptions(
  choices: Array<{ id: string; name: string }>,
  selectedId: string,
  emptyLabel: string,
) {
  return html`<option value="" .selected=${!selectedId}>${emptyLabel}</option>
    ${choices.map(
      (c) =>
        html`<option value=${c.id} .selected=${c.id === selectedId}>${c.name}</option>`,
    )}`;
}

@customElement('billcraft-app')
export class BillcraftApp extends LitElement {
  static styles = billcraftStyles;

  @property({ type: String, attribute: 'api-url' }) apiUrl = '';
  @property({ type: String, attribute: 'api-key' }) apiKey = '';
  @property({ attribute: false }) client?: BillcraftClient;

  @state() private tab: TabKey = 'dashboard';
  @state() private error = '';
  @state() private notice = '';
  /** True while a change is being saved, so a double tap cannot save it twice. */
  @state() private busy = false;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private searchTimer?: ReturnType<typeof setTimeout>;
  /** Latest request per list, so a slow old search never overwrites a newer one. */
  private listRequest = { items: 0, customers: 0, quotes: 0, bills: 0 };

  @state() private config: InventoryConfig | null = null;
  @state() private summary: DashboardSummary | null = null;
  @state() private categories: Category[] = [];
  @state() private items: Item[] = [];
  @state() private customers: Customer[] = [];
  @state() private itemSearch = '';
  @state() private itemCategoryFilter = '';
  @state() private itemPage = 1;
  @state() private itemLimit = 20;
  @state() private itemTotal = 0;
  @state() private itemTotalPages = 1;

  @state() private custSearch = '';
  @state() private custPage = 1;
  @state() private custLimit = 20;
  @state() private custTotal = 0;
  @state() private custTotalPages = 1;
  @state() private quotes: Quote[] = [];
  @state() private bills: Bill[] = [];
  @state() private quoteSearch = '';
  @state() private quoteStatus: QuoteStatus | '' = '';
  @state() private quoteFrom = '';
  @state() private quoteTo = '';
  @state() private quotePage = 1;
  @state() private quoteLimit = 20;
  @state() private quoteTotal = 0;
  @state() private quoteTotalPages = 1;

  @state() private billSearch = '';
  @state() private billStatus: BillStatus | '' = '';
  @state() private billFrom = '';
  @state() private billTo = '';
  @state() private billPage = 1;
  @state() private billLimit = 20;
  @state() private billTotal = 0;
  @state() private billTotalPages = 1;

  @state() private selectedQuote: QuoteWithDetails | null = null;
  @state() private selectedBill: BillWithDetails | null = null;
  @state() private selectedLedger: CustomerLedger | null = null;

  /** Phone prompt for WhatsApp, open for the selected document when its number is missing. */
  @state() private askPhone = false;
  @state() private phoneDraft = '';

  // Document editor state
  /** Every customer and active item, not just the page shown in their own tabs. */
  @state() private pickerCustomers: Customer[] = [];
  @state() private pickerItems: Item[] = [];
  /** Set when editing a quote the customer already accepted. */
  @state() private editingAccepted = false;
  @state() private editorMode: 'none' | 'quote' | 'bill' = 'none';
  @state() private editingId: string | null = null;
  @state() private formCustomerId = '';
  @state() private formCustomerName = '';
  @state() private formCustomerPhone = '';
  @state() private formCustomerBase: CustomerSnapshot | null = null;
  @state() private formDiscounts: Array<{
    label: string;
    type: DiscountType;
    value: number;
  }> = [];
  @state() private formNotes = '';
  @state() private formValidUntil = '';
  @state() private formLines: EditableLine[] = [];

  // Payment / finalize inputs
  @state() private payAmount = 0;
  @state() private payMethod: PaymentMethod | '' = '';
  @state() private payRef = '';
  @state() private payNotes = '';

  // Catalog / customer quick forms
  @state() private newCatName = '';
  @state() private newItemName = '';
  @state() private newItemCategoryId = '';
  @state() private newItemPrice = 0;
  @state() private newItemTax = 0;
  @state() private newItemTrackStock = false;
  @state() private newItemStockQty = 0;
  @state() private newCustName = '';
  @state() private newCustPhone = '';
  @state() private logoDraft = '';
  @state() private signatureDraft = '';
  @state() private layoutKind: 'quote' | 'bill' = 'quote';
  /** First page of each layout as SVG, for the picker. */
  @state() private layoutPages: Partial<Record<DocumentLayoutTemplate, string>> = {};
  @state() private preview: { params: DocumentParams; pages: string[] } | null = null;
  private layoutTimer?: ReturnType<typeof setTimeout>;
  private layoutRequest = 0;
  @state() private dashFrom = '';
  @state() private dashTo = '';
  @state() private dashDrill:
    | 'none'
    | 'quotes'
    | 'bills'
    | 'receivables'
    | 'inventory' = 'none';
  @state() private drillQuotes: Quote[] = [];
  @state() private drillBills: Bill[] = [];

  private getClient(): BillcraftClient {
    if (this.client) return this.client;
    return new BillcraftClient({
      baseUrl: this.apiUrl,
      apiKey: this.apiKey || undefined,
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this.noticeTimer);
    clearTimeout(this.searchTimer);
  }

  private money = (value: number): string =>
    formatCurrency(value, this.config?.currency);

  /** Run one change at a time and show a readable error if it fails. */
  private async run(failMessage: string, task: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await task();
    } catch (e) {
      this.error = e instanceof Error ? e.message : failMessage;
    } finally {
      this.busy = false;
    }
  }

  private searchSoon(reload: () => Promise<void>) {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void reload(), 300);
  }

  updated(changed: Map<string, unknown>) {
    if ((changed.has('apiUrl') || changed.has('apiKey') || changed.has('client')) && (this.apiUrl || this.client)) {
      void this.refreshAll();
    }
    if (changed.has('notice') && this.notice) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = setTimeout(() => (this.notice = ''), 5000);
    }
    if (changed.has('error') && this.error) {
      this.renderRoot
        .querySelector('.alert.error')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (changed.has('askPhone') && this.askPhone) {
      this.renderRoot.querySelector<HTMLInputElement>('#whatsapp-phone')?.focus();
    }
    if ((changed.has('tab') || changed.has('config')) && this.tab === 'settings') {
      this.refreshLayouts(0);
    }
    if (changed.has('preview') && this.preview) {
      this.renderRoot.querySelector<HTMLButtonElement>('.preview-bar .primary')?.focus();
    }
  }

  async refreshAll() {
    this.error = '';
    try {
      const api = this.getClient();
      const [config, summary, categories, items, customers, quotes, bills] =
        await Promise.all([
          api.getConfig(),
          api.getSummary({
            from: this.dashFrom ? `${this.dashFrom}T00:00:00.000Z` : undefined,
            to: this.dashTo ? `${this.dashTo}T23:59:59.999Z` : undefined,
          }),
          api.listCategories(),
          api.listItems({
            categoryId: this.itemCategoryFilter || undefined,
            search: this.itemSearch || undefined,
            page: this.itemPage,
            limit: this.itemLimit,
          }),
          api.listCustomers({
            search: this.custSearch || undefined,
            page: this.custPage,
            limit: this.custLimit,
          }),
          api.listQuotes({
            search: this.quoteSearch || undefined,
            status: this.quoteStatus || undefined,
            from: this.quoteFrom ? `${this.quoteFrom}T00:00:00.000Z` : undefined,
            to: this.quoteTo ? `${this.quoteTo}T23:59:59.999Z` : undefined,
            page: this.quotePage,
            limit: this.quoteLimit,
          }),
          api.listBills({
            search: this.billSearch || undefined,
            status: this.billStatus || undefined,
            from: this.billFrom ? `${this.billFrom}T00:00:00.000Z` : undefined,
            to: this.billTo ? `${this.billTo}T23:59:59.999Z` : undefined,
            page: this.billPage,
            limit: this.billLimit,
          }),
        ]);
      this.config = config;
      this.logoDraft = config.logoUrl;
      this.signatureDraft = config.ownerSignatureUrl;
      this.summary = summary;
      this.categories = categories;
      this.items = items.items;
      this.itemTotal = items.total;
      this.itemTotalPages = items.totalPages;
      this.customers = customers.items;
      this.custTotal = customers.total;
      this.custTotalPages = customers.totalPages;
      this.quotes = quotes.items;
      this.quoteTotal = quotes.total;
      this.quoteTotalPages = quotes.totalPages;
      this.bills = bills.items;
      this.billTotal = bills.total;
      this.billTotalPages = bills.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load Billcraft data';
    }
  }

  private async reloadItems() {
    const request = ++this.listRequest.items;
    try {
      const res = await this.getClient().listItems({
        categoryId: this.itemCategoryFilter || undefined,
        search: this.itemSearch || undefined,
        page: this.itemPage,
        limit: this.itemLimit,
      });
      if (request !== this.listRequest.items) return;
      this.items = res.items;
      this.itemTotal = res.total;
      this.itemTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load items';
    }
  }

  private async reloadCustomers() {
    const request = ++this.listRequest.customers;
    try {
      const res = await this.getClient().listCustomers({
        search: this.custSearch || undefined,
        page: this.custPage,
        limit: this.custLimit,
      });
      if (request !== this.listRequest.customers) return;
      this.customers = res.items;
      this.custTotal = res.total;
      this.custTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load customers';
    }
  }

  private async reloadQuotes() {
    const request = ++this.listRequest.quotes;
    try {
      const res = await this.getClient().listQuotes({
        search: this.quoteSearch || undefined,
        status: this.quoteStatus || undefined,
        from: this.quoteFrom ? `${this.quoteFrom}T00:00:00.000Z` : undefined,
        to: this.quoteTo ? `${this.quoteTo}T23:59:59.999Z` : undefined,
        page: this.quotePage,
        limit: this.quoteLimit,
      });
      if (request !== this.listRequest.quotes) return;
      this.quotes = res.items;
      this.quoteTotal = res.total;
      this.quoteTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load quotes';
    }
  }

  private async reloadBills() {
    const request = ++this.listRequest.bills;
    try {
      const res = await this.getClient().listBills({
        search: this.billSearch || undefined,
        status: this.billStatus || undefined,
        from: this.billFrom ? `${this.billFrom}T00:00:00.000Z` : undefined,
        to: this.billTo ? `${this.billTo}T23:59:59.999Z` : undefined,
        page: this.billPage,
        limit: this.billLimit,
      });
      if (request !== this.listRequest.bills) return;
      this.bills = res.items;
      this.billTotal = res.total;
      this.billTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load bills';
    }
  }

  private setTab(t: TabKey) {
    this.tab = t;
    this.editorMode = 'none';
    this.selectedQuote = null;
    this.selectedBill = null;
    this.selectedLedger = null;
    this.askPhone = false;
    this.error = '';
    this.notice = '';
  }

  /** Jump to the quote list showing one status. */
  private showQuotesWithStatus(status: QuoteStatus) {
    this.setTab('quotes');
    this.quoteSearch = '';
    this.quoteFrom = this.dashFrom;
    this.quoteTo = this.dashTo;
    this.quoteStatus = status;
    this.quotePage = 1;
    void this.reloadQuotes();
  }

  /** Load all customers and items for the editor's pickers (the tabs load one page at a time). */
  private async loadPickers() {
    const loadAll = async <T>(
      fetchPage: (page: number) => Promise<{ items: T[]; totalPages: number }>,
    ): Promise<T[]> => {
      const first = await fetchPage(1);
      const all = [...first.items];
      for (let page = 2; page <= first.totalPages; page += 1) {
        all.push(...(await fetchPage(page)).items);
      }
      return all;
    };
    try {
      const api = this.getClient();
      [this.pickerCustomers, this.pickerItems] = await Promise.all([
        loadAll((page) => api.listCustomers({ page, limit: 100 })),
        loadAll((page) => api.listItems({ page, limit: 100, activeOnly: true })),
      ]);
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load customers and items';
    }
  }

  private getBusinessInfo(): PublicBusinessInfo {
    const c = this.config!;
    return {
      businessName: c.businessName,
      businessAddress: c.businessAddress,
      businessPhone: c.businessPhone,
      businessTaxId: c.businessTaxId,
      logoUrl: c.logoUrl,
      ownerName: c.ownerName,
      ownerSignatureUrl: c.ownerSignatureUrl,
      currency: c.currency,
      upiId: c.upiId,
      upiPayeeName: c.upiPayeeName,
      bankDetails: c.bankDetails,
      termsAndConditions: c.termsAndConditions,
      quoteTermsAndConditions: c.quoteTermsAndConditions,
      billTermsAndConditions: c.billTermsAndConditions,
      layoutConfig: c.layoutConfig,
    };
  }

  private startNewDoc(mode: 'quote' | 'bill') {
    this.editorMode = mode;
    void this.loadPickers();
    this.editingId = null;
    this.editingAccepted = false;
    this.formValidUntil = '';
    this.formCustomerId = '';
    this.formCustomerName = '';
    this.formCustomerPhone = '';
    this.formCustomerBase = null;
    this.formDiscounts = [];
    this.formNotes = '';
    this.formLines = [
      { itemId: null, name: '', unit: 'pcs', qty: 1, unitPrice: 0, taxRate: 0 },
    ];
  }

  private startEditQuote(q: QuoteWithDetails) {
    this.editorMode = 'quote';
    void this.loadPickers();
    this.editingId = q.id;
    this.editingAccepted = q.status === 'accepted';
    this.formValidUntil = q.validUntil?.slice(0, 10) ?? '';
    this.formCustomerId = q.customerId ?? '';
    this.formCustomerName = q.customerSnapshot.name;
    this.formCustomerPhone = q.customerSnapshot.phone ?? '';
    this.formCustomerBase = q.customerSnapshot;
    this.formDiscounts =
      q.discounts.length > 0
        ? q.discounts.map((d) => ({ label: d.label, type: d.type, value: d.value }))
        : q.discountAmount > 0
          ? [{ label: 'Discount', type: 'flat', value: q.discountAmount }]
          : [];
    this.formNotes = q.notes;
    this.formLines = linesFromDocument(q.items);
  }

  private startEditBill(b: BillWithDetails) {
    this.editorMode = 'bill';
    void this.loadPickers();
    this.editingId = b.id;
    this.editingAccepted = false;
    this.formCustomerId = b.customerId ?? '';
    this.formCustomerName = b.customerSnapshot.name;
    this.formCustomerPhone = b.customerSnapshot.phone ?? '';
    this.formCustomerBase = b.customerSnapshot;
    this.formDiscounts =
      b.discounts.length > 0
        ? b.discounts.map((d) => ({ label: d.label, type: d.type, value: d.value }))
        : b.discountAmount > 0
          ? [{ label: 'Discount', type: 'flat', value: b.discountAmount }]
          : [];
    this.formNotes = b.notes;
    this.formLines = linesFromDocument(b.items);
  }

  private onSelectCustomer(customerId: string) {
    this.formCustomerId = customerId;
    const cust = this.pickerCustomers.find((c) => c.id === customerId);
    if (cust) {
      this.formCustomerName = cust.name;
      this.formCustomerPhone = cust.phone;
    }
    // Details of the previously selected customer must not follow a new one
    this.formCustomerBase = cust
      ? {
          name: cust.name,
          ...(cust.email ? { email: cust.email } : {}),
          ...(cust.address ? { address: cust.address } : {}),
        }
      : null;
  }

  private onPickCatalogItem(index: number, itemId: string) {
    const item = this.pickerItems.find((i) => i.id === itemId);
    const next = [...this.formLines];
    if (item) {
      next[index] = lineFromCatalogItem(next[index]!, item);
    } else {
      next[index] = { ...next[index]!, itemId: null };
    }
    this.formLines = next;
  }

  private updateLine(index: number, patch: Partial<EditableLine>) {
    const next = [...this.formLines];
    next[index] = { ...next[index]!, ...patch };
    this.formLines = next;
  }

  private async saveDocument() {
    this.error = '';
    this.notice = '';
    if (!this.formCustomerName.trim()) {
      this.error = 'Customer name is required';
      return;
    }
    const items = linesToInput(this.formLines);
    if (items.length === 0) {
      this.error = 'At least one line item is required';
      return;
    }

    const discounts = this.formDiscounts
      .filter((d) => d.label.trim() && Number(d.value) > 0)
      .map((d) => ({
        label: d.label.trim(),
        type: d.type,
        value: Number(d.value),
      }));

    const payload = {
      customerId: this.formCustomerId || null,
      customerSnapshot: buildCustomerSnapshot(
        this.formCustomerBase,
        this.formCustomerName,
        this.formCustomerPhone,
      ),
      discountAmount: discounts.length === 0 ? 0 : undefined,
      discounts,
      notes: this.formNotes,
      items,
    };

    await this.run('Failed to save', async () => {
      const api = this.getClient();
      if (this.editorMode === 'quote') {
        const quotePayload = { ...payload, validUntil: this.formValidUntil || null };
        const saved = this.editingId
          ? await api.updateQuote(this.editingId, quotePayload)
          : await api.createQuote(quotePayload);
        this.selectedQuote = saved;
        this.editorMode = 'none';
        this.notice =
          this.editingAccepted && saved.status !== 'accepted'
            ? `Saved ${saved.quoteNumber}. The customer needs to accept it again.`
            : `Saved quote ${saved.quoteNumber}`;
      } else if (this.editorMode === 'bill') {
        const saved = this.editingId
          ? await api.updateBill(this.editingId, payload)
          : await api.createBill(payload);
        this.selectedBill = saved;
        this.editorMode = 'none';
        this.notice = 'Saved draft bill';
      }
      await this.refreshAll();
    });
  }

  /** The amount always starts empty, so a payment is only recorded when someone types it. */
  private resetDocumentForms() {
    this.askPhone = false;
    this.payAmount = 0;
    this.payMethod = '';
    this.payRef = '';
    this.payNotes = '';
  }

  private openQuote(id: string) {
    return this.run('Failed to open quote', async () => {
      const quote = await this.getClient().getQuote(id);
      this.tab = 'quotes';
      this.selectedQuote = quote;
      this.resetDocumentForms();
      this.scrollIntoView({ block: 'start' });
    });
  }

  private openBill(id: string) {
    return this.run('Failed to open bill', async () => {
      const bill = await this.getClient().getBill(id);
      this.tab = 'bills';
      this.selectedBill = bill;
      this.resetDocumentForms();
      this.scrollIntoView({ block: 'start' });
    });
  }

  private openLedger(customerId: string) {
    return this.run('Failed to open ledger', async () => {
      const ledger = await this.getClient().getCustomerLedger(customerId);
      this.tab = 'customers';
      this.selectedLedger = ledger;
      this.scrollIntoView({ block: 'start' });
    });
  }

  private async duplicateSelectedQuote() {
    const quote = this.selectedQuote;
    if (!quote) return;
    await this.run('Failed to clone quote', async () => {
      const cloned = await this.getClient().duplicateQuote(quote.id);
      this.selectedQuote = cloned;
      this.notice = `Cloned as ${cloned.quoteNumber}`;
      await this.refreshAll();
    });
  }

  private async deleteDraftQuote(id: string, quoteNumber: string) {
    if (!window.confirm(`Delete draft quote ${quoteNumber}? This cannot be undone.`)) {
      return;
    }
    await this.run('Failed to delete quote', async () => {
      await this.getClient().deleteQuote(id);
      if (this.selectedQuote?.id === id) {
        this.selectedQuote = null;
      }
      this.notice = 'Draft quote deleted';
      await this.refreshAll();
    });
  }

  private async recordQuoteTokenPayment() {
    const quote = this.selectedQuote;
    if (!quote) return;
    await this.run('Failed to record payment', async () => {
      await this.getClient().recordQuotePayment(quote.id, {
        amount: Number(this.payAmount),
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedQuote = await this.getClient().getQuote(quote.id);
      this.payAmount = 0;
      this.payRef = '';
      this.payNotes = '';
      this.notice = 'Advance payment recorded';
      await this.refreshAll();
    });
  }

  private async convertSelectedQuote() {
    const quote = this.selectedQuote;
    if (!quote) return;
    if (
      quote.revisedAfterResponse &&
      !window.confirm(
        'The customer has not accepted the changed quote yet. Convert it to a bill anyway?',
      )
    ) {
      return;
    }
    await this.run('Failed to convert quote', async () => {
      const bill = await this.getClient().convertQuoteToBill(quote.id);
      this.selectedQuote = null;
      this.selectedBill = bill;
      this.tab = 'bills';
      this.resetDocumentForms();
      this.notice = 'Converted quote to draft bill';
      await this.refreshAll();
    });
  }

  private async finalizeSelectedBill() {
    const bill = this.selectedBill;
    if (!bill) return;
    await this.run('Failed to finalize bill', async () => {
      const finalized = await this.getClient().finalizeBill(bill.id, {
        paidAmount: Number(this.payAmount) || 0,
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedBill = finalized;
      this.resetDocumentForms();
      this.notice = `Finalized as ${finalized.billNumber}`;
      await this.refreshAll();
    });
  }

  private async recordBillPayment() {
    const bill = this.selectedBill;
    if (!bill) return;
    await this.run('Failed to record payment', async () => {
      const updated = await this.getClient().recordBillPayment(bill.id, {
        amount: Number(this.payAmount),
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedBill = updated;
      this.resetDocumentForms();
      this.notice = 'Payment recorded';
      await this.refreshAll();
    });
  }

  private async discardSelectedBill() {
    const bill = this.selectedBill;
    if (!bill) return;
    const { billPaid, tokenPaid } = bill.paymentBreakdown;
    const { money } = this;
    const message = [
      `Discard bill ${bill.billNumber}? This cannot be undone.`,
      'The bill number stays on record and any stock is returned.',
      bill.sourceQuoteId
        ? `The quote is reopened${tokenPaid > 0 ? ` with its ${money(tokenPaid)} advance` : ''}.`
        : '',
      billPaid > 0
        ? `${money(billPaid)} was paid on this bill. Refund it to the customer yourself.`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!window.confirm(message)) return;
    await this.run('Failed to void bill', async () => {
      this.selectedBill = await this.getClient().voidBill(bill.id);
      this.notice = 'Bill discarded';
      await this.refreshAll();
    });
  }

  private async downloadDocPdf(
    kind: 'quote' | 'bill',
    doc: QuoteWithDetails | BillWithDetails,
  ) {
    if (!this.config) return;
    const blob = await generateDocumentPdf({
      kind,
      doc,
      business: this.getBusinessInfo(),
    });
    const num =
      kind === 'quote'
        ? (doc as QuoteWithDetails).quoteNumber
        : ((doc as BillWithDetails).billNumber ?? 'DRAFT');
    await emitPdfOrDownload(this, {
      blob,
      filename: `${num}.pdf`,
      title: num,
      kind,
    });
  }

  private sharePageUrl(kind: 'quote' | 'bill', shareToken: string): string | null {
    const base = this.config?.customerPageUrl;
    return base ? buildSharePageUrl(base, kind, shareToken) : null;
  }

  /** A quote counts as sent once its link has been handed out. */
  private async markSent(quote: QuoteWithDetails) {
    if (quote.status !== 'draft') return;
    this.selectedQuote = await this.getClient().markQuoteSent(quote.id);
    await this.refreshAll();
  }

  private async shareLink(kind: 'quote' | 'bill', doc: QuoteWithDetails | BillWithDetails) {
    const url = this.sharePageUrl(kind, doc.shareToken);
    this.dispatchEvent(
      new CustomEvent('billcraft-share', {
        detail: { kind, shareToken: doc.shareToken, ...(url ? { url } : {}) },
        bubbles: true,
        composed: true,
      }),
    );
    if (url) {
      try {
        await navigator.clipboard.writeText(url);
        this.notice = 'Customer link copied';
      } catch {
        this.notice = `Customer link: ${url}`;
      }
    } else {
      this.notice = `Share token: ${doc.shareToken}`;
    }
    if (kind === 'quote') {
      await this.run('Failed to mark quote as sent', () =>
        this.markSent(doc as QuoteWithDetails),
      );
    }
  }

  /**
   * Open WhatsApp on the customer's own chat with the message and link filled in.
   * The host app can take over by cancelling the `billcraft-whatsapp` event.
   */
  private async sendOnWhatsApp(
    kind: 'quote' | 'bill',
    doc: QuoteWithDetails | BillWithDetails,
    typedPhone?: string,
  ) {
    const config = this.config;
    const pageUrl = this.sharePageUrl(kind, doc.shareToken);
    if (!config || !pageUrl || this.busy) return;
    this.error = '';

    const quote = kind === 'quote' ? (doc as QuoteWithDetails) : null;
    if (quote && isQuoteExpired(quote)) {
      this.error = `${quote.quoteNumber} has expired, so the customer cannot accept it. Edit it and set a new "Valid until" date first.`;
      return;
    }

    const phone = typedPhone ?? doc.customerSnapshot.phone ?? '';
    const number = toWhatsAppNumber(phone, config.currency);
    if (!number) {
      if (this.askPhone && typedPhone !== undefined) {
        this.error =
          'Enter one valid WhatsApp number, for example 98765 43210 or +971 50 123 4567.';
      }
      this.phoneDraft = phone;
      this.askPhone = true;
      return;
    }

    const text = buildShareMessage({
      kind,
      customerName: doc.customerSnapshot.name,
      businessName: config.businessName,
      documentNumber: quote
        ? quote.quoteNumber
        : ((doc as BillWithDetails).billNumber ?? ''),
      totalAmount: doc.totalAmount,
      balanceDue: doc.paymentBreakdown.balanceDue,
      currency: config.currency,
      url: pageUrl,
      validUntil: quote?.validUntil,
      revised: quote?.revisedAfterResponse,
    });
    const url = buildWhatsAppUrl(number, text);
    // Opened straight from the tap: after a network call, browsers would block it
    const proceed = this.dispatchEvent(
      new CustomEvent('billcraft-whatsapp', {
        detail: { kind, phone: number, text, url },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (proceed) window.open(url, '_blank', 'noopener');
    this.askPhone = false;

    if (!quote) return;
    await this.run('Failed to update quote', async () => {
      let current = quote;
      if (typedPhone !== undefined) {
        current = await this.getClient().updateQuote(quote.id, {
          customerSnapshot: { ...quote.customerSnapshot, phone: typedPhone.trim() },
        });
        this.selectedQuote = current;
      }
      await this.markSent(current);
    });
  }

  private async reopenDeclinedQuote(quote: QuoteWithDetails) {
    await this.run('Failed to reopen quote', async () => {
      this.selectedQuote = await this.getClient().updateQuote(quote.id, {
        status: 'sent',
      });
      this.notice = 'Reopened. The customer can answer again.';
      await this.refreshAll();
    });
  }

  private async addCategory() {
    if (!this.newCatName.trim()) return;
    await this.run('Failed to add category', async () => {
      await this.getClient().createCategory({ name: this.newCatName.trim() });
      this.newCatName = '';
      this.notice = 'Category added';
      await this.refreshAll();
    });
  }

  private async addItem() {
    if (!this.newItemName.trim()) return;
    await this.run('Failed to add item', async () => {
      await this.getClient().createItem({
        name: this.newItemName.trim(),
        categoryId: this.newItemCategoryId || null,
        sellPrice: Number(this.newItemPrice) || 0,
        taxRate: Number(this.newItemTax) || 0,
        trackStock: this.newItemTrackStock,
        stockQty: Number(this.newItemStockQty) || 0,
      });
      this.newItemName = '';
      this.newItemPrice = 0;
      this.newItemTax = 0;
      this.newItemStockQty = 0;
      this.notice = 'Item added';
      await this.refreshAll();
    });
  }

  private async adjustItemStock(itemId: string, delta: number) {
    await this.run('Failed to adjust stock', async () => {
      await this.getClient().adjustStock(itemId, {
        deltaQty: delta,
        reason: delta > 0 ? 'restock' : 'adjustment',
      });
      await this.refreshAll();
    });
  }

  private async addCustomer() {
    if (!this.newCustName.trim()) return;
    await this.run('Failed to add customer', async () => {
      await this.getClient().createCustomer({
        name: this.newCustName.trim(),
        phone: this.newCustPhone.trim(),
      });
      this.newCustName = '';
      this.newCustPhone = '';
      this.notice = 'Customer added';
      await this.refreshAll();
    });
  }

  private onLogoFileChange(e: Event) {
    this.resizeImageUpload(e, 200, 200, (dataUrl) => {
      this.logoDraft = dataUrl;
      this.refreshLayouts();
    });
  }

  private onSignatureFileChange(e: Event) {
    this.resizeImageUpload(e, 280, 100, (dataUrl) => {
      this.signatureDraft = dataUrl;
      this.refreshLayouts();
    });
  }

  private resizeImageUpload(
    e: Event,
    maxW: number,
    maxH: number,
    onDone: (dataUrl: string) => void,
  ) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          onDone(canvas.toDataURL('image/png'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  /** Business details as typed in the settings form, saved or not. */
  private readBusinessDraft(): PublicBusinessInfo {
    const form = this.renderRoot.querySelector<HTMLFormElement>('form.settings');
    const fd = form ? new FormData(form) : null;
    const c = this.config!;
    return {
      businessName: fd
        ? String(fd.get('businessName') ?? c.businessName)
        : c.businessName,
      businessAddress: fd
        ? String(fd.get('businessAddress') ?? c.businessAddress)
        : c.businessAddress,
      businessPhone: fd
        ? String(fd.get('businessPhone') ?? c.businessPhone)
        : c.businessPhone,
      businessTaxId: fd
        ? String(fd.get('businessTaxId') ?? c.businessTaxId)
        : c.businessTaxId,
      logoUrl: this.logoDraft,
      ownerName: fd ? String(fd.get('ownerName') ?? c.ownerName) : c.ownerName,
      ownerSignatureUrl: this.signatureDraft,
      currency: fd ? String(fd.get('currency') ?? c.currency) : c.currency,
      upiId: fd ? String(fd.get('upiId') ?? c.upiId) : c.upiId,
      upiPayeeName: fd
        ? String(fd.get('upiPayeeName') ?? c.upiPayeeName)
        : c.upiPayeeName,
      bankDetails: fd
        ? {
            bankName: String(fd.get('bankName') ?? ''),
            accountHolder: String(fd.get('accountHolder') ?? ''),
            accountNumber: String(fd.get('accountNumber') ?? ''),
            ifsc: String(fd.get('ifsc') ?? ''),
            branch: String(fd.get('branch') ?? ''),
          }
        : c.bankDetails,
      termsAndConditions: fd
        ? String(fd.get('quoteTermsAndConditions') ?? c.termsAndConditions)
        : c.termsAndConditions,
      quoteTermsAndConditions: fd
        ? String(fd.get('quoteTermsAndConditions') ?? c.quoteTermsAndConditions)
        : c.quoteTermsAndConditions,
      billTermsAndConditions: fd
        ? String(fd.get('billTermsAndConditions') ?? c.billTermsAndConditions)
        : c.billTermsAndConditions,
      layoutConfig: fd
        ? {
            quoteTemplate: String(
              fd.get('quoteTemplate') ?? 'classic',
            ) as DocumentLayoutTemplate,
            billTemplate: String(
              fd.get('billTemplate') ?? 'classic',
            ) as DocumentLayoutTemplate,
            accentColor: String(fd.get('accentColor') ?? '#2563eb'),
            showLogo: fd.get('showLogo') === 'on',
            showTaxColumn: fd.get('showTaxColumn') === 'on',
            showUpiQr: fd.get('showUpiQr') === 'on',
            showBankDetails: fd.get('showBankDetails') === 'on',
            showPaymentHistory: fd.get('showPaymentHistory') === 'on',
            showSignature: fd.get('showSignature') === 'on',
          }
        : c.layoutConfig,
    };
  }

  /** A made-up document for showing layouts. */
  private sampleDocument(kind: 'quote' | 'bill'): QuoteWithDetails | BillWithDetails {
    const c = this.config!;
    const now = new Date().toISOString();
    const base = {
      id: 'sample-1',
      customerId: null,
      customerSnapshot: {
        name: 'Ramesh Traders',
        phone: '+91 98765 43210',
        address: '42 MG Road, Mysuru',
      },
      discountAmount: 500,
      discounts: [
        {
          id: 'd1',
          label: 'Festive Offer',
          type: 'flat' as const,
          value: 500,
          amount: 500,
        },
      ],
      subtotal: 25000,
      taxAmount: 4500,
      totalAmount: 29000,
      shareToken: 'sample-token',
      issuedAt: now,
      notes: 'Sample preview document',
      customFields: {},
      createdAt: now,
      updatedAt: now,
      items: [
        {
          id: 'l1',
          itemId: null,
          sortOrder: 0,
          name: '3-Seater Teak Sofa',
          description: '',
          unit: 'pcs',
          qty: 1,
          unitPrice: 20000,
          taxRate: 18,
          lineTotal: 23600,
          customAttributes: {},
        },
        {
          id: 'l2',
          itemId: null,
          sortOrder: 1,
          name: 'Coffee Table',
          description: '',
          unit: 'pcs',
          qty: 1,
          unitPrice: 5000,
          taxRate: 18,
          lineTotal: 5900,
          customAttributes: {},
        },
      ],
      paymentBreakdown: {
        tokenPaid: 10000,
        billPaid: kind === 'bill' ? 9000 : 0,
        totalPaid: kind === 'bill' ? 19000 : 10000,
        balanceDue: kind === 'bill' ? 10000 : 19000,
        overpaidAmount: 0,
        payments: [
          {
            id: 'p1',
            quoteId: 'sample-1',
            billId: kind === 'bill' ? 'sample-1' : null,
            amount: 10000,
            paymentMethod: 'upi' as const,
            transactionRef: 'UTR421009',
            notes: 'Advance token',
            isTokenAdvance: true,
            paidAt: now,
            createdAt: now,
          },
          ...(kind === 'bill'
            ? [
                {
                  id: 'p2',
                  quoteId: null,
                  billId: 'sample-1',
                  amount: 9000,
                  paymentMethod: 'cash' as const,
                  transactionRef: '',
                  notes: 'Part payment',
                  isTokenAdvance: false,
                  paidAt: now,
                  createdAt: now,
                },
              ]
            : []),
        ],
      },
    };

    return kind === 'quote'
      ? ({
          ...base,
          quoteNumber: `${c.quotePrefix}0001`,
          status: 'sent',
          validUntil: null,
          customerResponse: null,
          revisedAfterResponse: false,
          lowStockWarnings: [],
        } as QuoteWithDetails)
      : ({
          ...base,
          billNumber: `${c.billPrefix}0001`,
          sourceQuoteId: 'sample-1',
          status: 'partially_paid',
          finalizedAt: now,
        } as BillWithDetails);
  }

  /** Draws every layout with the current form values. Waits until typing stops. */
  private refreshLayouts(delay = 300) {
    clearTimeout(this.layoutTimer);
    this.layoutTimer = setTimeout(() => void this.drawLayouts(), delay);
  }

  private async drawLayouts() {
    const request = ++this.layoutRequest;
    if (!this.config || this.tab !== 'settings') return;
    const kind = this.layoutKind;
    const business = this.readBusinessDraft();
    const doc = this.sampleDocument(kind);
    try {
      for (const template of DOCUMENT_LAYOUT_TEMPLATES) {
        const [page] = await renderDocumentPages({
          kind,
          doc,
          business: {
            ...business,
            layoutConfig: {
              ...business.layoutConfig!,
              quoteTemplate: template,
              billTemplate: template,
            },
          },
        });
        // A newer change has started its own drawing, or the user left
        if (request !== this.layoutRequest) return;
        this.layoutPages = { ...this.layoutPages, [template]: page };
      }
    } catch (err) {
      console.error('Billcraft: layout samples failed', err);
    }
  }

  private showLayoutKind(kind: 'quote' | 'bill') {
    this.layoutKind = kind;
    this.refreshLayouts(0);
  }

  private async openLayoutPreview(kind: 'quote' | 'bill') {
    const params = { kind, business: this.readBusinessDraft(), doc: this.sampleDocument(kind) };
    await this.run('Failed to show the preview', async () => {
      this.preview = { params, pages: await renderDocumentPages(params) };
    });
  }

  private renderLayoutPicker(layout: InventoryConfig['layoutConfig']) {
    const picker = (kind: 'quote' | 'bill', field: string, saved: string) => html`
      <div
        class="layouts"
        role="radiogroup"
        aria-label=${kind === 'quote' ? 'Quotation layout' : 'Bill layout'}
        ?hidden=${this.layoutKind !== kind}
      >
        ${DOCUMENT_LAYOUT_TEMPLATES.map(
          (template) => html`<label class="layout">
            <input
              type="radio"
              class="sr-only"
              name=${field}
              value=${template}
              .checked=${template === saved}
            />
            <span class="paper">
              ${this.layoutPages[template] ? unsafeHTML(this.layoutPages[template]) : ''}
            </span>
            <strong>${LAYOUT_OPTIONS[template].name}</strong>
            <span class="muted">${LAYOUT_OPTIONS[template].hint}</span>
          </label>`,
        )}
      </div>
    `;
    return html`
      <div class="between" style="margin-bottom:10px">
        <div class="row">
          <button
            type="button"
            class=${this.layoutKind === 'quote' ? 'primary' : ''}
            aria-pressed=${this.layoutKind === 'quote'}
            @click=${() => this.showLayoutKind('quote')}
          >
            Quotation layout
          </button>
          <button
            type="button"
            class=${this.layoutKind === 'bill' ? 'primary' : ''}
            aria-pressed=${this.layoutKind === 'bill'}
            @click=${() => this.showLayoutKind('bill')}
          >
            Bill layout
          </button>
        </div>
        <button
          type="button"
          ?disabled=${this.busy}
          @click=${() => this.openLayoutPreview(this.layoutKind)}
        >
          Full-size preview
        </button>
      </div>
      ${picker('quote', 'quoteTemplate', layout.quoteTemplate)}
      ${picker('bill', 'billTemplate', layout.billTemplate)}
    `;
  }

  private renderLayoutPreviewPanel() {
    if (!this.preview) return '';
    const { params, pages } = this.preview;
    const layout = params.business.layoutConfig!;
    const template = params.kind === 'quote' ? layout.quoteTemplate : layout.billTemplate;
    const close = () => (this.preview = null);
    return html`
      <div
        class="modal-backdrop"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) close();
        }}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Escape') close();
        }}
      >
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Layout preview">
          <div class="between preview-bar">
            <strong>
              ${LAYOUT_OPTIONS[template].name} ${params.kind === 'quote' ? 'quotation' : 'bill'}
            </strong>
            <div class="row">
              <button
                type="button"
                ?disabled=${this.busy}
                @click=${() =>
                  this.run('Failed to create the PDF', async () => {
                    await emitPdfOrDownload(this, {
                      blob: await generateDocumentPdf(params),
                      filename: `sample-${template}.pdf`,
                      title: `sample-${template}`,
                      kind: params.kind,
                    });
                  })}
              >
                Download sample
              </button>
              <button type="button" class="primary" @click=${close}>Close</button>
            </div>
          </div>
          ${pages.map((page) => html`<div class="paper">${unsafeHTML(page)}</div>`)}
        </div>
      </div>
    `;
  }

  private async saveSettings(e: SubmitEvent) {
    e.preventDefault();
    if (!this.config) return;
    const form = e.target as HTMLFormElement;
    const fd = new FormData(form);
    try {
      this.config = await this.getClient().updateConfig({
        businessName: String(fd.get('businessName') ?? ''),
        businessAddress: String(fd.get('businessAddress') ?? ''),
        businessPhone: String(fd.get('businessPhone') ?? ''),
        businessTaxId: String(fd.get('businessTaxId') ?? ''),
        logoUrl: this.logoDraft,
        ownerName: String(fd.get('ownerName') ?? ''),
        ownerSignatureUrl: this.signatureDraft,
        currency: String(fd.get('currency') ?? 'INR'),
        quotePrefix: String(fd.get('quotePrefix') ?? 'QT-'),
        billPrefix: String(fd.get('billPrefix') ?? 'INV-'),
        taxMode: String(fd.get('taxMode') ?? 'flat') as TaxMode,
        upiId: String(fd.get('upiId') ?? ''),
        upiPayeeName: String(fd.get('upiPayeeName') ?? ''),
        bankDetails: {
          bankName: String(fd.get('bankName') ?? ''),
          accountHolder: String(fd.get('accountHolder') ?? ''),
          accountNumber: String(fd.get('accountNumber') ?? ''),
          ifsc: String(fd.get('ifsc') ?? ''),
          branch: String(fd.get('branch') ?? ''),
        },
        quoteTermsAndConditions: String(fd.get('quoteTermsAndConditions') ?? ''),
        billTermsAndConditions: String(fd.get('billTermsAndConditions') ?? ''),
        requirePaymentBeforeBill: fd.get('requirePaymentBeforeBill') === 'on',
        enableStockTracking: fd.get('enableStockTracking') === 'on',
        allowNegativeStock: fd.get('allowNegativeStock') === 'on',
        layoutConfig: {
          quoteTemplate: String(
            fd.get('quoteTemplate') ?? 'classic',
          ) as DocumentLayoutTemplate,
          billTemplate: String(
            fd.get('billTemplate') ?? 'classic',
          ) as DocumentLayoutTemplate,
          accentColor: String(fd.get('accentColor') ?? '#2563eb'),
          showLogo: fd.get('showLogo') === 'on',
          showTaxColumn: fd.get('showTaxColumn') === 'on',
          showUpiQr: fd.get('showUpiQr') === 'on',
          showBankDetails: fd.get('showBankDetails') === 'on',
          showPaymentHistory: fd.get('showPaymentHistory') === 'on',
          showSignature: fd.get('showSignature') === 'on',
        },
      });
      this.logoDraft = this.config.logoUrl;
      this.signatureDraft = this.config.ownerSignatureUrl;
      this.notice = 'Settings saved';
      await this.refreshAll();
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Failed to save settings';
    }
  }

  private async reloadSummary() {
    if (this.dashDrill !== 'none') void this.loadDrill();
    try {
      this.summary = await this.getClient().getSummary({
        from: this.dashFrom ? `${this.dashFrom}T00:00:00.000Z` : undefined,
        to: this.dashTo ? `${this.dashTo}T23:59:59.999Z` : undefined,
      });
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load summary';
    }
  }

  private applyDatePreset(preset: 'month' | '3m' | 'year' | 'all') {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    if (preset === 'all') {
      this.dashFrom = '';
      this.dashTo = '';
    } else if (preset === 'month') {
      this.dashFrom = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
      this.dashTo = to;
    } else if (preset === '3m') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 3);
      this.dashFrom = d.toISOString().slice(0, 10);
      this.dashTo = to;
    } else {
      this.dashFrom = `${now.getUTCFullYear()}-01-01`;
      this.dashTo = to;
    }
    void this.reloadSummary();
  }

  private toggleDrill(
    target: 'quotes' | 'bills' | 'receivables' | 'inventory',
  ) {
    this.dashDrill = this.dashDrill === target ? 'none' : target;
    void this.loadDrill();
  }

  /** Fetch the rows behind a KPI card for the chosen dates, independent of the list tabs. */
  private async loadDrill() {
    const range = {
      from: this.dashFrom ? `${this.dashFrom}T00:00:00.000Z` : undefined,
      to: this.dashTo ? `${this.dashTo}T23:59:59.999Z` : undefined,
      limit: 10,
    };
    const drill = this.dashDrill;
    try {
      const api = this.getClient();
      if (drill === 'quotes') {
        this.drillQuotes = (await api.listQuotes(range)).items;
      } else if (drill === 'receivables') {
        const [finalized, partial] = await Promise.all([
          api.listBills({ ...range, status: 'finalized' }),
          api.listBills({ ...range, status: 'partially_paid' }),
        ]);
        this.drillBills = [...finalized.items, ...partial.items]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 10);
      } else if (drill === 'bills') {
        this.drillBills = (await api.listBills(range)).items.filter(
          (b) => b.status !== 'void',
        );
      }
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load details';
    }
  }

  private renderDashboardDrillDown(s: DashboardSummary) {
    const { money } = this;
    if (this.dashDrill === 'none') return html``;

    if (this.dashDrill === 'quotes') {
      return html`
        <div class="card">
          <div class="between" style="margin-bottom:8px">
            <h3>Latest quotes</h3>
            <button @click=${() => (this.dashDrill = 'none')}>Close</button>
          </div>
          <table class="r-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Customer</th>
                <th>Status</th>
                <th class="num">Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${this.drillQuotes.map(
                (q) => html`
                  <tr>
                    <td class="cell-title"><strong>${q.quoteNumber}</strong></td>
                    <td data-label="Customer">${q.customerSnapshot.name}</td>
                    <td data-label="Status"><span class="badge ${q.status}">${statusLabel(q.status)}</span></td>
                    <td class="num" data-label="Total">${money(q.totalAmount)}</td>
                    <td class="num">
                      <button
                        @click=${() => this.openQuote(q.id)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      `;
    }

    if (this.dashDrill === 'bills' || this.dashDrill === 'receivables') {
      return html`
        <div class="card">
          <div class="between" style="margin-bottom:8px">
            <h3>
              ${this.dashDrill === 'receivables'
                ? 'Latest unpaid bills'
                : 'Latest bills'}
            </h3>
            <button @click=${() => (this.dashDrill = 'none')}>Close</button>
          </div>
          <table class="r-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Customer</th>
                <th>Status</th>
                <th class="num">Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${this.drillBills.map(
                (b) => html`
                  <tr>
                    <td class="cell-title"><strong>${b.billNumber ?? 'DRAFT'}</strong></td>
                    <td data-label="Customer">${b.customerSnapshot.name}</td>
                    <td data-label="Status"><span class="badge ${b.status}">${statusLabel(b.status)}</span></td>
                    <td class="num" data-label="Total">${money(b.totalAmount)}</td>
                    <td class="num">
                      <button
                        @click=${() => this.openBill(b.id)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      `;
    }

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:8px">
          <h3>
            Inventory & Categories (Valuation: ${money(s.inventory.totalStockValuation)})
          </h3>
          <button @click=${() => (this.dashDrill = 'none')}>Close</button>
        </div>
        <table class="r-table">
          <thead>
            <tr>
              <th>Category</th>
              <th class="num">Items</th>
              <th class="num">Stock Value</th>
              <th class="num">Sales</th>
            </tr>
          </thead>
          <tbody>
            ${s.inventory.categoryBreakdown.map(
              (c) => html`
                <tr>
                  <td class="cell-title">${c.categoryName}</td>
                  <td class="num" data-label="Items">${c.itemCount}</td>
                  <td class="num" data-label="Stock value">${money(c.stockValuation)}</td>
                  <td class="num" data-label="Sales">${money(c.salesTotal)}</td>
                </tr>
              `,
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderDashboard() {
    const s = this.summary;
    const { money } = this;
    const cur = this.config?.currency ?? 'INR';
    if (!s) return '';
    const accepted = s.quotes.byStatus.accepted ?? 0;
    const waiting = s.quotes.byStatus.sent ?? 0;

    return html`
      ${accepted > 0 || waiting > 0
        ? html`<div class="row" style="margin-bottom:16px">
            ${accepted > 0
              ? html`<button
                  class="nudge ok"
                  @click=${() => this.showQuotesWithStatus('accepted')}
                >
                  <strong>${accepted}</strong> accepted, ready to bill
                </button>`
              : ''}
            ${waiting > 0
              ? html`<button
                  class="nudge warn"
                  @click=${() => this.showQuotesWithStatus('sent')}
                >
                  <strong>${waiting}</strong> waiting for reply
                </button>`
              : ''}
          </div>`
        : ''}
      <div class="card">
        <div class="between">
          <div class="grid-2 dates" style="flex:1;min-width:220px">
            <label class="field">
              From
              <input
                type="date"
                .value=${this.dashFrom}
                @change=${(e: Event) => {
                  this.dashFrom = (e.target as HTMLInputElement).value;
                  void this.reloadSummary();
                }}
              />
            </label>
            <label class="field">
              To
              <input
                type="date"
                .value=${this.dashTo}
                @change=${(e: Event) => {
                  this.dashTo = (e.target as HTMLInputElement).value;
                  void this.reloadSummary();
                }}
              />
            </label>
          </div>
          <div class="row">
            <button @click=${() => this.applyDatePreset('month')}>
              This Month
            </button>
            <button @click=${() => this.applyDatePreset('3m')}>
              Last 3 Months
            </button>
            <button @click=${() => this.applyDatePreset('year')}>
              This Year
            </button>
            <button @click=${() => this.applyDatePreset('all')}>
              All Time
            </button>
          </div>
        </div>
      </div>

      <div class="grid-4">
        <div
          class="card kpi-card ${this.dashDrill === 'quotes' ? 'active' : ''}"
          role="button"
          tabindex="0"
          aria-expanded=${this.dashDrill === 'quotes'}
          @click=${() => this.toggleDrill('quotes')}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            this.toggleDrill('quotes');
          }}
        >
          <div class="kpi-label">Quotes</div>
          <div class="kpi-val">${s.quotes.count}</div>
          <div class="kpi-sub">
            Worth ${money(s.quotes.totalValue)}, ${s.quotes.conversionRate}% billed
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'bills' ? 'active' : ''}"
          role="button"
          tabindex="0"
          aria-expanded=${this.dashDrill === 'bills'}
          @click=${() => this.toggleDrill('bills')}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            this.toggleDrill('bills');
          }}
        >
          <div class="kpi-label">Total Billed</div>
          <div class="kpi-val">${money(s.bills.totalBilled)}</div>
          <div class="kpi-sub">
            ${s.bills.count} ${s.bills.count === 1 ? 'bill' : 'bills'}, ${money(s.bills.totalCollected)} collected
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'receivables' ? 'active' : ''}"
          role="button"
          tabindex="0"
          aria-expanded=${this.dashDrill === 'receivables'}
          @click=${() => this.toggleDrill('receivables')}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            this.toggleDrill('receivables');
          }}
        >
          <div class="kpi-label">Receivables</div>
          <div class="kpi-val">
            ${money(s.bills.outstandingReceivables)}
          </div>
          <div class="kpi-sub">
            Still to be collected
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'inventory' ? 'active' : ''}"
          role="button"
          tabindex="0"
          aria-expanded=${this.dashDrill === 'inventory'}
          @click=${() => this.toggleDrill('inventory')}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            this.toggleDrill('inventory');
          }}
        >
          <div class="kpi-label">Inventory</div>
          <div class="kpi-val">${s.inventory.totalSkus} items</div>
          <div class="kpi-sub">
            ${s.inventory.lowStockItems.length} low on stock, worth ${money(s.inventory.totalStockValuation)}
          </div>
        </div>
      </div>

      ${this.renderDashboardDrillDown(s)}

      <div class="grid-2">
        ${renderPieChart(
          'Payment Collection Mix',
          [
            { label: 'Advance paid', value: s.bills.tokenCollected, color: '#2563eb' },
            { label: 'Paid on bills', value: s.bills.billCollected, color: '#16a34a' },
            {
              label: 'Still due',
              value: s.bills.outstandingReceivables,
              color: '#f59e0b',
            },
          ],
          (v) => `${money(v)}`,
        )}
        ${renderPieChart(
          'Quote Pipeline',
          [
            { label: 'Draft', value: s.quotes.byStatus.draft ?? 0, color: '#94a3b8' },
            { label: 'Waiting for reply', value: s.quotes.byStatus.sent ?? 0, color: '#f59e0b' },
            { label: 'Accepted', value: s.quotes.byStatus.accepted ?? 0, color: '#16a34a' },
            { label: 'Converted', value: s.quotes.byStatus.converted ?? 0, color: '#2563eb' },
            { label: 'Declined', value: s.quotes.byStatus.rejected ?? 0, color: '#dc2626' },
          ],
          (v) => `${v}`,
        )}
      </div>

      ${renderMonthlyBarChart(
        'Monthly Progress (Billed vs. Collected)',
        s.bills.dailyTrend,
        cur,
      )}

      ${s.customers.topCustomers.length > 0
        ? html`
            <div class="card">
              <h3>Top Customers</h3>
              <table class="r-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th class="num">Billed</th>
                    <th class="num">Paid</th>
                    <th class="num">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  ${s.customers.topCustomers.map(
                    (c) => html`
                      <tr
                        style="cursor:pointer"
                        @click=${() => this.openLedger(c.customerId)}
                      >
                        <td data-label="Customer"><strong>${c.name}</strong></td>
                        <td class="num" data-label="Billed">${money(c.totalBilled)}</td>
                        <td class="num" data-label="Paid">${money(c.totalPaid)}</td>
                        <td class="num" data-label="Outstanding">
                          ${money(c.outstandingBalance)}
                        </td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            </div>
          `
        : ''}

      ${s.inventory.lowStockItems.length > 0
        ? html`
            <div class="card">
              <h3>Low Stock Alerts</h3>
              <table class="r-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th class="num">On Hand</th>
                    <th class="num">Threshold</th>
                    <th class="num">Quick Restock</th>
                  </tr>
                </thead>
                <tbody>
                  ${s.inventory.lowStockItems.map(
                    (i) => html`
                      <tr>
                        <td data-label="Item">${i.name}</td>
                        <td class="num" data-label="On Hand">${i.stockQty} ${i.unit}</td>
                        <td class="num" data-label="Threshold">${i.lowStockThreshold} ${i.unit}</td>
                        <td class="num" data-label="Restock">
                          <button
                            ?disabled=${this.busy}
                            @click=${() => this.adjustItemStock(i.id, 5)}
                          >
                            +5
                          </button>
                        </td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            </div>
          `
        : ''}
    `;
  }

  /** Show customer details that are saved with the document but not editable here. */
  private renderSavedCustomerDetails() {
    const base = this.formCustomerBase;
    const details = [base?.address, base?.email, base?.taxId].filter(Boolean);
    if (details.length === 0) return '';
    return html`<div class="row muted" style="margin-bottom:12px">
      <span>Also saved with this customer: ${details.join(' • ')}</span>
      <button type="button" @click=${() => (this.formCustomerBase = null)}>
        Remove
      </button>
    </div>`;
  }

  private renderEditor() {
    const { money } = this;
    const cur = this.config?.currency ?? 'INR';
    const taxMode = this.config?.taxMode ?? 'flat';
    const preTotals = calculateDocumentTotals(this.formLines, 0, taxMode);
    const resolvedDiscounts = resolveDiscounts(
      preTotals.subtotal,
      this.formDiscounts.filter((d) => Number(d.value) > 0),
    );
    const totals = calculateDocumentTotals(
      this.formLines,
      resolvedDiscounts.totalDiscount,
      taxMode,
    );

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:12px">
          <h3>
            ${this.editingId ? 'Edit' : 'New'}
            ${this.editorMode === 'quote' ? 'Quote' : 'Draft Bill'}
          </h3>
          <button @click=${() => (this.editorMode = 'none')}>Cancel</button>
        </div>

        ${this.editingAccepted
          ? html`<div class="alert warn">
              The customer has accepted this quote. If you change the price or
              items, they will need to accept it again.
            </div>`
          : ''}

        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Saved Customer (optional)
            <select
              @change=${(e: Event) =>
                this.onSelectCustomer((e.target as HTMLSelectElement).value)}
            >
              ${renderOptions(
                this.pickerCustomers,
                this.formCustomerId,
                'New or walk-in customer',
              )}
            </select>
          </label>
          <label class="field">
            Customer Name *
            <input
              .value=${this.formCustomerName}
              @input=${(e: Event) =>
                (this.formCustomerName = (e.target as HTMLInputElement).value)}
            />
          </label>
          <label class="field">
            Customer Phone (for WhatsApp)
            <input
              type="tel"
              autocomplete="off"
              .value=${this.formCustomerPhone}
              @input=${(e: Event) =>
                (this.formCustomerPhone = (e.target as HTMLInputElement).value)}
            />
          </label>
          <label class="field">
            Notes
            <input
              .value=${this.formNotes}
              @input=${(e: Event) =>
                (this.formNotes = (e.target as HTMLInputElement).value)}
            />
          </label>
          ${this.editorMode === 'quote'
            ? html`<label class="field">
                Valid until (optional)
                <input
                  type="date"
                  .value=${this.formValidUntil}
                  @change=${(e: Event) =>
                    (this.formValidUntil = (e.target as HTMLInputElement).value)}
                />
              </label>`
            : ''}
        </div>

        ${this.renderSavedCustomerDetails()}

        <div class="editor-lines">
          ${this.formLines.map((line, idx) => {
            const filteredItems = line.categoryId
              ? this.pickerItems.filter((i) => i.categoryId === line.categoryId)
              : this.pickerItems;
            const listId = `billcraft-catalog-items-${idx}`;
            return html`
              <div class="editor-line-card">
                <label class="field span-full">
                  Category (optional)
                  <select
                    @change=${(e: Event) =>
                      this.updateLine(idx, {
                        categoryId: (e.target as HTMLSelectElement).value,
                      })}
                  >
                    ${renderOptions(
                      this.categories,
                      line.categoryId ?? '',
                      'All Categories',
                    )}
                  </select>
                </label>
                <label class="field span-full">
                  Item
                  <datalist id=${listId}>
                    ${filteredItems.map(
                      (i) => html`<option value=${i.name}></option>`,
                    )}
                  </datalist>
                  <input
                    list=${listId}
                    placeholder="Search catalog or type item..."
                    .value=${line.name}
                    @input=${(e: Event) => {
                      const val = (e.target as HTMLInputElement).value;
                      const matched = filteredItems.find(
                        (i) => i.name.toLowerCase() === val.trim().toLowerCase(),
                      );
                      if (matched) {
                        this.onPickCatalogItem(idx, matched.id);
                      } else {
                        this.updateLine(idx, { name: val, itemId: null });
                      }
                    }}
                  />
                </label>
                <label class="field">
                  Qty
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    .value=${String(line.qty)}
                    @input=${(e: Event) =>
                      this.updateLine(idx, {
                        qty: Number((e.target as HTMLInputElement).value),
                      })}
                  />
                </label>
                <label class="field">
                  Price
                  <input
                    type="number"
                    min="0"
                    step="any"
                    .value=${String(line.unitPrice)}
                    @input=${(e: Event) =>
                      this.updateLine(idx, {
                        unitPrice: Number((e.target as HTMLInputElement).value),
                      })}
                  />
                </label>
                <label class="field">
                  Tax %
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    .value=${String(line.taxRate)}
                    @input=${(e: Event) =>
                      this.updateLine(idx, {
                        taxRate: Number((e.target as HTMLInputElement).value),
                      })}
                  />
                </label>
                <button
                  type="button"
                  aria-label="Remove item"
                  title="Remove item"
                  @click=${() =>
                    (this.formLines = this.formLines.filter(
                      (_, i) => i !== idx,
                    ))}
                >
                  ×
                </button>
              </div>
            `;
          })}
        </div>

        <div style="margin-top:10px">
          <button
            type="button"
            @click=${() =>
              (this.formLines = [
                ...this.formLines,
                {
                  itemId: null,
                  name: '',
                  unit: 'pcs',
                  qty: 1,
                  unitPrice: 0,
                  taxRate: 0,
                },
              ])}
          >
            + Add Item
          </button>
        </div>

        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--bc-border)">
          <div class="between" style="margin-bottom:8px">
            <strong>Discounts (${money(totals.discountAmount)})</strong>
            <button
              type="button"
              @click=${() =>
                (this.formDiscounts = [
                  ...this.formDiscounts,
                  { label: 'Discount', type: 'flat', value: 0 },
                ])}
            >
              + Add Discount
            </button>
          </div>
          ${this.formDiscounts.map(
            (d, idx) => html`
              <div class="row" style="margin-bottom:8px">
                <input
                  style="flex:2;min-width:140px"
                  placeholder="Discount label (e.g. Festive Offer)"
                  .value=${d.label}
                  @input=${(e: Event) => {
                    const next = [...this.formDiscounts];
                    next[idx] = { ...next[idx]!, label: (e.target as HTMLInputElement).value };
                    this.formDiscounts = next;
                  }}
                />
                <select
                  style="width:110px"
                  .value=${d.type}
                  @change=${(e: Event) => {
                    const next = [...this.formDiscounts];
                    next[idx] = {
                      ...next[idx]!,
                      type: (e.target as HTMLSelectElement).value as DiscountType,
                    };
                    this.formDiscounts = next;
                  }}
                >
                  <option value="flat">Flat (${cur})</option>
                  <option value="percent">Percent (%)</option>
                </select>
                <input
                  style="width:110px"
                  type="number"
                  min="0"
                  step="any"
                  .value=${String(d.value)}
                  @input=${(e: Event) => {
                    const next = [...this.formDiscounts];
                    next[idx] = {
                      ...next[idx]!,
                      value: Number((e.target as HTMLInputElement).value),
                    };
                    this.formDiscounts = next;
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove discount"
                  title="Remove discount"
                  @click=${() =>
                    (this.formDiscounts = this.formDiscounts.filter(
                      (_, i) => i !== idx,
                    ))}
                >
                  ×
                </button>
              </div>
            `,
          )}
        </div>

        <div class="between" style="margin-top:12px">
          <div></div>
          <div>
            <strong>Total: ${money(totals.totalAmount)}</strong>
            <button
              class="primary"
              style="margin-left:10px"
              ?disabled=${this.busy}
              @click=${this.saveDocument}
            >
              ${this.busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderPaginationBar(opts: {
    page: number;
    totalPages: number;
    total: number;
    limit: number;
    onPageChange: (nextPage: number) => void;
  }) {
    const info = getPaginationInfo(
      opts.page,
      opts.limit,
      opts.total,
      opts.totalPages,
    );

    // One page needs no controls; the list heading already shows the count
    if (!info.showControls) return '';

    return html`
      <nav class="pagination-bar" aria-label="Pages">
        <button
          type="button"
          ?disabled=${!info.hasPrev}
          @click=${() => opts.onPageChange(info.page - 1)}
        >
          ‹ Previous
        </button>
        <span class="sr-only" role="status">
          Page ${info.page} of ${info.totalPages}
        </span>
        <button
          type="button"
          ?disabled=${!info.hasNext}
          @click=${() => opts.onPageChange(info.page + 1)}
        >
          Next ›
        </button>
      </nav>
    `;
  }

  /** Shown instead of a blank table. */
  private renderEmpty(what: string, clearFilters?: () => void) {
    return html`<div class="empty">
      ${clearFilters
        ? html`<div>No ${what} match your search.</div>
            <button type="button" @click=${clearFilters}>Clear search</button>`
        : html`<div>No ${what} yet.</div>`}
    </div>`;
  }

  /** Where the customer stands on a quote: accepted, declined, or asked again after a change. */
  private renderCustomerAnswer(q: QuoteWithDetails) {
    const answer = q.customerResponse;
    if (q.revisedAfterResponse && q.status === 'sent') {
      return html`<div class="alert warn">
        <strong>Changed after the customer answered.</strong>
        ${answer?.type === 'accepted'
          ? `${answer.name || 'The customer'} accepted ${this.money(answer.totalAmount)} on ${formatDisplayDate(answer.respondedAt)}. `
          : answer
            ? `Declined on ${formatDisplayDate(answer.respondedAt)}${answer.reason ? `: "${answer.reason}"` : ''}. `
            : ''}
        Send it again so they can accept the new version.
      </div>`;
    }
    if (q.status === 'rejected') {
      return html`<div class="alert error between">
        <span>
          <strong>
            Declined${answer?.name ? ` by ${answer.name}` : ''}${answer
              ? ` on ${formatDisplayDate(answer.respondedAt)}`
              : ''}.
          </strong>
          ${answer?.reason ? `Reason: "${answer.reason}"` : ''}
        </span>
        <button ?disabled=${this.busy} @click=${() => this.reopenDeclinedQuote(q)}>
          Let them answer again
        </button>
      </div>`;
    }
    if (answer?.type === 'accepted' && (q.status === 'accepted' || q.status === 'converted')) {
      return html`<div class="alert ok">
        <strong>
          Accepted${answer.name ? ` by ${answer.name}` : ''} on
          ${formatDisplayDate(answer.respondedAt)}
        </strong>
        for ${this.money(answer.totalAmount)}.
      </div>`;
    }
    if (isQuoteExpired(q)) {
      return html`<div class="alert warn">
        <strong>Expired${q.validUntil ? ` on ${formatDisplayDate(q.validUntil)}` : ''}.</strong>
        The customer can no longer accept it. Edit the quote to set a new date.
      </div>`;
    }
    return '';
  }

  private renderPhonePrompt(
    kind: 'quote' | 'bill',
    doc: QuoteWithDetails | BillWithDetails,
  ) {
    if (!this.askPhone) return '';
    return html`<form
      class="prompt"
      @submit=${(e: Event) => {
        e.preventDefault();
        void this.sendOnWhatsApp(kind, doc, this.phoneDraft);
      }}
    >
      <label class="field">
        WhatsApp number for ${doc.customerSnapshot.name}
        <input
          id="whatsapp-phone"
          type="tel"
          inputmode="tel"
          placeholder="98765 43210"
          required
          .value=${this.phoneDraft}
          @input=${(e: Event) =>
            (this.phoneDraft = (e.target as HTMLInputElement).value)}
        />
      </label>
      <button type="submit" class="whatsapp">Open WhatsApp</button>
      <button type="button" @click=${() => (this.askPhone = false)}>Cancel</button>
    </form>`;
  }

  private renderQuotes() {
    if (this.editorMode === 'quote') return this.renderEditor();
    const { money } = this;

    if (this.selectedQuote) {
      const q = this.selectedQuote;
      const { balanceDue } = q.paymentBreakdown;
      const expired = isQuoteExpired(q);
      const canSend =
        !!this.config?.customerPageUrl &&
        (q.status === 'draft' || q.status === 'sent' || q.status === 'accepted');
      return html`
        <button class="back" @click=${() => (this.selectedQuote = null)}>
          ‹ All quotes
        </button>
        <div class="card">
          <h3>
            ${q.quoteNumber}
            <span class="badge ${expired ? 'expired' : q.status}">
              ${statusLabel(expired ? 'expired' : q.status)}
            </span>
          </h3>
          <div class="muted">
            ${[
              q.customerSnapshot.name,
              q.customerSnapshot.phone,
              formatDisplayDate(q.issuedAt),
              q.validUntil ? `valid until ${formatDisplayDate(q.validUntil)}` : '',
            ]
              .filter(Boolean)
              .join(' • ')}
          </div>

          <div class="actions">
            ${canSend
              ? html`<button
                  class="whatsapp"
                  ?disabled=${this.busy}
                  @click=${() => this.sendOnWhatsApp('quote', q)}
                >
                  Send on WhatsApp
                </button>`
              : ''}
            ${canConvertQuote(q.status) && !expired
              ? html`<button
                  class=${q.status === 'accepted' ? 'primary' : ''}
                  ?disabled=${this.busy}
                  @click=${this.convertSelectedQuote}
                >
                  Convert to Bill
                </button>`
              : ''}
            <button @click=${() => this.shareLink('quote', q)}>Share Link</button>
            <button @click=${() => this.downloadDocPdf('quote', q)}>PDF</button>
            <button @click=${() => this.startEditQuote(q)}>Edit</button>
            <button ?disabled=${this.busy} @click=${this.duplicateSelectedQuote}>
              Clone
            </button>
            ${q.status === 'draft'
              ? html`<button
                  class="danger-soft"
                  ?disabled=${this.busy}
                  @click=${() => this.deleteDraftQuote(q.id, q.quoteNumber)}
                >
                  Delete
                </button>`
              : ''}
          </div>
          ${this.renderPhonePrompt('quote', q)} ${this.renderCustomerAnswer(q)}

          ${q.lowStockWarnings.length > 0
            ? html`<div class="alert warn" style="margin-top:10px">
                Low stock warning:
                ${q.lowStockWarnings
                  .map((w) => `${w.name} (need ${w.requestedQty}, have ${w.availableQty})`)
                  .join(', ')}
              </div>`
            : ''}

          <table class="r-table" style="margin-top:12px">
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Qty</th>
                <th class="num">Price</th>
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              ${q.items.map(
                (l) => html`
                  <tr>
                    <td class="cell-title">${l.name}</td>
                    <td class="num" data-label="Qty">${l.qty} ${l.unit}</td>
                    <td class="num" data-label="Price">${money(l.unitPrice)}</td>
                    <td class="num" data-label="Total">${money(l.lineTotal)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          ${renderTotals(q, 'quote', money)}
        </div>

        ${q.status !== 'converted' && q.status !== 'rejected' && balanceDue > 0
          ? html`
              <div class="card">
                <h3>Record Advance Payment</h3>
                <div class="grid-4">
                  <label class="field">
                    Amount (up to ${money(balanceDue)})
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      placeholder="0"
                      .value=${String(this.payAmount || '')}
                      @input=${(e: Event) =>
                        (this.payAmount = Number(
                          (e.target as HTMLInputElement).value,
                        ))}
                    />
                  </label>
                  <label class="field">
                    Method (optional)
                    <select
                      .value=${this.payMethod}
                      @change=${(e: Event) =>
                        (this.payMethod = (e.target as HTMLSelectElement)
                          .value as PaymentMethod | '')}
                    >
                      <option value="">Not specified</option>
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="card">Card</option>
                    </select>
                  </label>
                  <label class="field">
                    Ref / UTR (optional)
                    <input
                      .value=${this.payRef}
                      @input=${(e: Event) =>
                        (this.payRef = (e.target as HTMLInputElement).value)}
                    />
                  </label>
                  <div style="display:flex;align-items:flex-end">
                    <button
                      class="primary"
                      ?disabled=${this.busy || !(this.payAmount > 0)}
                      @click=${this.recordQuoteTokenPayment}
                    >
                      Add Payment
                    </button>
                  </div>
                </div>
              </div>
            `
          : ''}
      `;
    }

    const clearFilters =
      this.quoteSearch || this.quoteStatus || this.quoteFrom || this.quoteTo
        ? () => {
            this.quoteSearch = '';
            this.quoteStatus = '';
            this.quoteFrom = '';
            this.quoteTo = '';
            this.quotePage = 1;
            void this.reloadQuotes();
          }
        : undefined;

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:10px">
          <h3>Quotes (${this.quoteTotal})</h3>
          <button class="primary" @click=${() => this.startNewDoc('quote')}>
            + New Quote
          </button>
        </div>

        <div class="filters">
          <label class="field">
            Search
            <input
              placeholder="Quote # or customer..."
              .value=${this.quoteSearch}
              @input=${(e: Event) => {
                this.quoteSearch = (e.target as HTMLInputElement).value;
                this.quotePage = 1;
                this.searchSoon(() => this.reloadQuotes());
              }}
            />
          </label>
          <label class="field">
            Status
            <select
              .value=${this.quoteStatus}
              @change=${(e: Event) => {
                this.quoteStatus = (e.target as HTMLSelectElement)
                  .value as QuoteStatus | '';
                this.quotePage = 1;
                void this.reloadQuotes();
              }}
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="sent">Waiting for reply</option>
              <option value="accepted">Accepted</option>
              <option value="converted">Converted</option>
              <option value="rejected">Declined</option>
              <option value="expired">Expired</option>
            </select>
          </label>
          <label class="field">
            From
            <input
              type="date"
              .value=${this.quoteFrom}
              @change=${(e: Event) => {
                this.quoteFrom = (e.target as HTMLInputElement).value;
                this.quotePage = 1;
                void this.reloadQuotes();
              }}
            />
          </label>
          <label class="field">
            To
            <input
              type="date"
              .value=${this.quoteTo}
              @change=${(e: Event) => {
                this.quoteTo = (e.target as HTMLInputElement).value;
                this.quotePage = 1;
                void this.reloadQuotes();
              }}
            />
          </label>
        </div>

        ${this.quotes.length === 0
          ? this.renderEmpty('quotes', clearFilters)
          : html`<table class="r-table clickable">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th class="num">Total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${this.quotes.map(
                  (q) => html`
                    <tr @click=${() => this.openQuote(q.id)}>
                      <td class="cell-title"><strong>${q.quoteNumber}</strong></td>
                      <td data-label="Customer">${q.customerSnapshot.name}</td>
                      <td data-label="Date">${formatDisplayDate(q.issuedAt)}</td>
                      <td data-label="Status"><div><span class="badge ${isQuoteExpired(q) ? 'expired' : q.status}">${statusLabel(isQuoteExpired(q) ? 'expired' : q.status)}</span>${q.customerResponse && (q.status === 'accepted' || q.status === 'rejected')
                      ? html`<div class="muted">
                          ${[q.customerResponse.name, formatDisplayDate(q.customerResponse.respondedAt)]
                            .filter(Boolean)
                            .join(', ')}
                        </div>`
                      : q.revisedAfterResponse && q.status === 'sent'
                        ? html`<div class="muted">changed, needs a new answer</div>`
                        : ''}</div></td>
                      <td class="num" data-label="Total">${money(q.totalAmount)}</td>
                      <td class="num cell-action"><button>Open</button></td>
                    </tr>
                  `,
                )}
              </tbody>
            </table>`}

        ${this.renderPaginationBar({
          page: this.quotePage,
          totalPages: this.quoteTotalPages,
          total: this.quoteTotal,
          limit: this.quoteLimit,
          onPageChange: (nextPage) => {
            this.quotePage = nextPage;
            void this.reloadQuotes();
          },
        })}
      </div>
    `;
  }

  private renderBills() {
    if (this.editorMode === 'bill') return this.renderEditor();
    const { money } = this;

    if (this.selectedBill) {
      const b = this.selectedBill;
      const issued =
        b.status === 'finalized' ||
        b.status === 'partially_paid' ||
        b.status === 'paid';
      return html`
        <button class="back" @click=${() => (this.selectedBill = null)}>
          ‹ All bills
        </button>
        <div class="card">
          <h3>
            ${b.billNumber ?? 'Draft bill'}
            <span class="badge ${b.status}">${statusLabel(b.status)}</span>
          </h3>
          <div class="muted">
            ${[
              b.customerSnapshot.name,
              b.customerSnapshot.phone,
              formatDisplayDate(b.issuedAt),
            ]
              .filter(Boolean)
              .join(' • ')}
          </div>

          <div class="actions">
            ${this.config?.customerPageUrl && issued
              ? html`<button
                  class="whatsapp"
                  ?disabled=${this.busy}
                  @click=${() => this.sendOnWhatsApp('bill', b)}
                >
                  Send on WhatsApp
                </button>`
              : ''}
            ${issued
              ? html`<button @click=${() => this.shareLink('bill', b)}>Share Link</button>`
              : ''}
            <button @click=${() => this.downloadDocPdf('bill', b)}>PDF</button>
            ${b.status === 'draft'
              ? html`<button @click=${() => this.startEditBill(b)}>Edit</button>`
              : ''}
            ${issued
              ? html`<button
                  class="danger-soft"
                  ?disabled=${this.busy}
                  @click=${this.discardSelectedBill}
                >
                  Discard
                </button>`
              : ''}
          </div>
          ${this.renderPhonePrompt('bill', b)}

          <table class="r-table" style="margin-top:12px">
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Qty</th>
                <th class="num">Price</th>
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              ${b.items.map(
                (l) => html`
                  <tr>
                    <td class="cell-title">${l.name}</td>
                    <td class="num" data-label="Qty">${l.qty} ${l.unit}</td>
                    <td class="num" data-label="Price">${money(l.unitPrice)}</td>
                    <td class="num" data-label="Total">${money(l.lineTotal)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          ${renderTotals(b, 'bill', money)}
        </div>

        ${b.status === 'draft' ||
        b.status === 'finalized' ||
        b.status === 'partially_paid'
          ? html`
              <div class="card">
                <h3>
                  ${b.status === 'draft'
                    ? 'Issue this bill'
                    : 'Record Payment'}
                </h3>
                ${b.status === 'draft' &&
                this.config?.requirePaymentBeforeBill &&
                b.paymentBreakdown.totalPaid <= 0
                  ? html`<p class="muted">
                      Enter the amount received. Your settings need a payment before a bill
                      is issued.
                    </p>`
                  : ''}
                <div class="grid-4">
                  <label class="field">
                    ${b.status === 'draft' ? 'Amount paid now' : 'Amount'}
                    (up to ${money(b.paymentBreakdown.balanceDue)})
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      placeholder="0"
                      .value=${String(this.payAmount || '')}
                      @input=${(e: Event) =>
                        (this.payAmount = Number(
                          (e.target as HTMLInputElement).value,
                        ))}
                    />
                  </label>
                  <label class="field">
                    Method (optional)
                    <select
                      .value=${this.payMethod}
                      @change=${(e: Event) =>
                        (this.payMethod = (e.target as HTMLSelectElement)
                          .value as PaymentMethod | '')}
                    >
                      <option value="">Not specified</option>
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="card">Card</option>
                    </select>
                  </label>
                  <label class="field">
                    Ref / UTR (optional)
                    <input
                      .value=${this.payRef}
                      @input=${(e: Event) =>
                        (this.payRef = (e.target as HTMLInputElement).value)}
                    />
                  </label>
                  <div style="display:flex;align-items:flex-end">
                    ${b.status === 'draft'
                      ? html`<button
                          class="success"
                          ?disabled=${this.busy}
                          @click=${this.finalizeSelectedBill}
                        >
                          Issue Bill
                        </button>`
                      : html`<button
                          class="primary"
                          ?disabled=${this.busy || !(this.payAmount > 0)}
                          @click=${this.recordBillPayment}
                        >
                          Add Payment
                        </button>`}
                  </div>
                </div>
              </div>
            `
          : ''}

        ${b.paymentBreakdown.payments.length > 0
          ? html`
              <div class="card">
                <h3>Payments</h3>
                <table class="r-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Method</th>
                      <th>Ref</th>
                      <th class="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${b.paymentBreakdown.payments.map(
                      (p) => html`
                        <tr>
                          <td data-label="Date">${formatDisplayDate(p.paidAt)}</td>
                          <td data-label="Type">${p.isTokenAdvance ? 'Advance' : 'Payment'}</td>
                          <td data-label="Method">${p.paymentMethod?.replace(/_/g, ' ') ?? '-'}</td>
                          <td data-label="Ref">${p.transactionRef || '-'}</td>
                          <td class="num" data-label="Amount">${money(p.amount)}</td>
                        </tr>
                      `,
                    )}
                  </tbody>
                </table>
              </div>
            `
          : ''}
      `;
    }

    const clearFilters =
      this.billSearch || this.billStatus || this.billFrom || this.billTo
        ? () => {
            this.billSearch = '';
            this.billStatus = '';
            this.billFrom = '';
            this.billTo = '';
            this.billPage = 1;
            void this.reloadBills();
          }
        : undefined;

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:10px">
          <h3>Bills (${this.billTotal})</h3>
          <button class="primary" @click=${() => this.startNewDoc('bill')}>
            + New Draft Bill
          </button>
        </div>

        <div class="filters">
          <label class="field">
            Search
            <input
              placeholder="Bill # or customer..."
              .value=${this.billSearch}
              @input=${(e: Event) => {
                this.billSearch = (e.target as HTMLInputElement).value;
                this.billPage = 1;
                this.searchSoon(() => this.reloadBills());
              }}
            />
          </label>
          <label class="field">
            Status
            <select
              .value=${this.billStatus}
              @change=${(e: Event) => {
                this.billStatus = (e.target as HTMLSelectElement)
                  .value as BillStatus | '';
                this.billPage = 1;
                void this.reloadBills();
              }}
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="finalized">Finalized</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="void">Discarded</option>
            </select>
          </label>
          <label class="field">
            From
            <input
              type="date"
              .value=${this.billFrom}
              @change=${(e: Event) => {
                this.billFrom = (e.target as HTMLInputElement).value;
                this.billPage = 1;
                void this.reloadBills();
              }}
            />
          </label>
          <label class="field">
            To
            <input
              type="date"
              .value=${this.billTo}
              @change=${(e: Event) => {
                this.billTo = (e.target as HTMLInputElement).value;
                this.billPage = 1;
                void this.reloadBills();
              }}
            />
          </label>
        </div>

        ${this.bills.length === 0
          ? this.renderEmpty('bills', clearFilters)
          : html`<table class="r-table clickable">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th class="num">Total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${this.bills.map(
                  (b) => html`
                    <tr @click=${() => this.openBill(b.id)}>
                      <td class="cell-title"><strong>${b.billNumber ?? 'DRAFT'}</strong></td>
                      <td data-label="Customer">${b.customerSnapshot.name}</td>
                      <td data-label="Date">${formatDisplayDate(b.issuedAt)}</td>
                      <td data-label="Status"><div><span class="badge ${b.status}">${statusLabel(b.status)}</span></div></td>
                      <td class="num" data-label="Total">${money(b.totalAmount)}</td>
                      <td class="num cell-action"><button>Open</button></td>
                    </tr>
                  `,
                )}
              </tbody>
            </table>`}

        ${this.renderPaginationBar({
          page: this.billPage,
          totalPages: this.billTotalPages,
          total: this.billTotal,
          limit: this.billLimit,
          onPageChange: (nextPage) => {
            this.billPage = nextPage;
            void this.reloadBills();
          },
        })}
      </div>
    `;
  }

  private renderCatalog() {
    const { money } = this;
    const cur = this.config?.currency ?? 'INR';
    return html`
      <div class="card">
        <h3>Categories</h3>
        <form
          class="row"
          style="margin-bottom:10px"
          @submit=${(e: Event) => {
            e.preventDefault();
            void this.addCategory();
          }}
        >
          <input
            style="max-width:260px"
            placeholder="New category name"
            aria-label="New category name"
            required
            .value=${this.newCatName}
            @input=${(e: Event) =>
              (this.newCatName = (e.target as HTMLInputElement).value)}
          />
          <button class="primary" type="submit" ?disabled=${this.busy}>
            Add Category
          </button>
        </form>
        <div class="row">
          ${this.categories.map(
            (c) => html`<span class="badge">${c.name}</span>`,
          )}
        </div>
      </div>

      <div class="card">
        <h3>Add Catalog Item</h3>
        <div class="grid-4" style="margin-bottom:10px">
          <label class="field">
            Name *
            <input
              .value=${this.newItemName}
              @input=${(e: Event) =>
                (this.newItemName = (e.target as HTMLInputElement).value)}
            />
          </label>
          <label class="field">
            Category
            <select
              @change=${(e: Event) =>
                (this.newItemCategoryId = (e.target as HTMLSelectElement).value)}
            >
              ${renderOptions(this.categories, this.newItemCategoryId, 'Uncategorized')}
            </select>
          </label>
          <label class="field">
            Sell Price (${cur})
            <input
              type="number"
              min="0"
              .value=${String(this.newItemPrice)}
              @input=${(e: Event) =>
                (this.newItemPrice = Number((e.target as HTMLInputElement).value))}
            />
          </label>
          <label class="field">
            Tax %
            <input
              type="number"
              min="0"
              max="100"
              .value=${String(this.newItemTax)}
              @input=${(e: Event) =>
                (this.newItemTax = Number((e.target as HTMLInputElement).value))}
            />
          </label>
        </div>
        <div class="row">
          <label class="check">
            <input
              type="checkbox"
              .checked=${this.newItemTrackStock}
              @change=${(e: Event) =>
                (this.newItemTrackStock = (
                  e.target as HTMLInputElement
                ).checked)}
            />
            Track Stock
          </label>
          ${this.newItemTrackStock
            ? html`<input
                style="max-width:130px"
                type="number"
                placeholder="Initial qty"
                .value=${String(this.newItemStockQty)}
                @input=${(e: Event) =>
                  (this.newItemStockQty = Number(
                    (e.target as HTMLInputElement).value,
                  ))}
              />`
            : ''}
          <button
            class="primary"
            ?disabled=${this.busy || !this.newItemName.trim()}
            @click=${this.addItem}
          >
            Add Item
          </button>
        </div>
      </div>

      <div class="card">
        <h3>Items (${this.itemTotal})</h3>
        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Search Items
            <input
              placeholder="Item name or code..."
              .value=${this.itemSearch}
              @input=${(e: Event) => {
                this.itemSearch = (e.target as HTMLInputElement).value;
                this.itemPage = 1;
                this.searchSoon(() => this.reloadItems());
              }}
            />
          </label>
          <label class="field">
            Filter by Category
            <select
              @change=${(e: Event) => {
                this.itemCategoryFilter = (e.target as HTMLSelectElement).value;
                this.itemPage = 1;
                void this.reloadItems();
              }}
            >
              ${renderOptions(this.categories, this.itemCategoryFilter, 'All Categories')}
            </select>
          </label>
        </div>
        <table class="r-table">
          <thead>
            <tr>
              <th>Name</th>
              <th class="num">Sell Price</th>
              <th class="num">Tax %</th>
              <th class="num">Stock</th>
              <th class="num">Adjust</th>
            </tr>
          </thead>
          <tbody>
            ${this.items.map(
              (i) => html`
                <tr>
                  <td class="cell-title">${i.name}</td>
                  <td class="num" data-label="Price">${money(i.sellPrice)}</td>
                  <td class="num" data-label="Tax">${i.taxRate}%</td>
                  <td class="num" data-label="Stock">
                    ${i.trackStock ? `${i.stockQty} ${i.unit}` : 'Not tracked'}
                  </td>
                  <td class="num" data-label="Adjust">
                    ${i.trackStock
                      ? html`<div class="btn-group">
                          <button
                            aria-label="Remove 1 ${i.name} from stock"
                            ?disabled=${this.busy}
                            @click=${() => this.adjustItemStock(i.id, -1)}
                          >
                            −1
                          </button>
                          <button
                            aria-label="Add 1 ${i.name} to stock"
                            ?disabled=${this.busy}
                            @click=${() => this.adjustItemStock(i.id, 1)}
                          >
                            +1
                          </button>
                        </div>`
                      : ''}
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>
        ${this.items.length === 0
          ? this.renderEmpty(
              'items',
              this.itemSearch || this.itemCategoryFilter
                ? () => {
                    this.itemSearch = '';
                    this.itemCategoryFilter = '';
                    this.itemPage = 1;
                    void this.reloadItems();
                  }
                : undefined,
            )
          : ''}
        ${this.renderPaginationBar({
          page: this.itemPage,
          totalPages: this.itemTotalPages,
          total: this.itemTotal,
          limit: this.itemLimit,
          onPageChange: (nextPage) => {
            this.itemPage = nextPage;
            void this.reloadItems();
          },
        })}
      </div>
    `;
  }

  private renderCustomers() {
    const { money } = this;
    return html`
      <div class="card">
        <h3>Add Customer</h3>
        <form
          class="row"
          @submit=${(e: Event) => {
            e.preventDefault();
            void this.addCustomer();
          }}
        >
          <input
            style="max-width:240px"
            placeholder="Customer name"
            aria-label="Customer name"
            required
            .value=${this.newCustName}
            @input=${(e: Event) =>
              (this.newCustName = (e.target as HTMLInputElement).value)}
          />
          <input
            style="max-width:180px"
            type="tel"
            placeholder="WhatsApp number"
            aria-label="WhatsApp number"
            .value=${this.newCustPhone}
            @input=${(e: Event) =>
              (this.newCustPhone = (e.target as HTMLInputElement).value)}
          />
          <button class="primary" type="submit" ?disabled=${this.busy}>
            Add Customer
          </button>
        </form>
      </div>

      ${this.selectedLedger
        ? html`
            <div class="card">
              <div class="between">
                <h3>Ledger: ${this.selectedLedger.customer.name}</h3>
                <button @click=${() => (this.selectedLedger = null)}>Close</button>
              </div>
              <div class="row">
                <div>Billed: <strong>${money(this.selectedLedger.totalBilled)}</strong></div>
                <div>Paid: <strong>${money(this.selectedLedger.totalPaid)}</strong></div>
                <div>
                  Outstanding:
                  <strong>${money(this.selectedLedger.outstandingBalance)}</strong>
                </div>
              </div>
            </div>
          `
        : ''}

      <div class="card">
        <div class="between" style="margin-bottom:10px">
          <h3 style="margin:0">Customers (${this.custTotal})</h3>
          <input
            style="max-width:240px"
            placeholder="Search name, phone, email..."
            aria-label="Search customers"
            .value=${this.custSearch}
            @input=${(e: Event) => {
              this.custSearch = (e.target as HTMLInputElement).value;
              this.custPage = 1;
              this.searchSoon(() => this.reloadCustomers());
            }}
          />
        </div>
        <table class="r-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${this.customers.map(
              (c) => html`
                <tr>
                  <td class="cell-title">${c.name}</td>
                  <td data-label="Phone">${c.phone || '-'}</td>
                  <td class="num" data-label="Actions">
                    <button @click=${() => this.openLedger(c.id)}>
                      Ledger
                    </button>
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>
        ${this.customers.length === 0
          ? this.renderEmpty(
              'customers',
              this.custSearch
                ? () => {
                    this.custSearch = '';
                    this.custPage = 1;
                    void this.reloadCustomers();
                  }
                : undefined,
            )
          : ''}
        ${this.renderPaginationBar({
          page: this.custPage,
          totalPages: this.custTotalPages,
          total: this.custTotal,
          limit: this.custLimit,
          onPageChange: (nextPage) => {
            this.custPage = nextPage;
            void this.reloadCustomers();
          },
        })}
      </div>
    `;
  }

  private renderSettings() {
    const c = this.config;
    if (!c) return html``;
    return html`
      <form
        class="card settings"
        @submit=${this.saveSettings}
        @change=${() => this.refreshLayouts()}
      >
        <h3>Business & Billing Settings</h3>
        <div class="grid-2">
          <label class="field">
            Business Name
            <input name="businessName" .value=${c.businessName} required />
          </label>
          <label class="field">
            Phone
            <input name="businessPhone" .value=${c.businessPhone} />
          </label>
          <label class="field">
            Address
            <input name="businessAddress" .value=${c.businessAddress} />
          </label>
          <label class="field">
            Tax ID (GSTIN / VAT)
            <input name="businessTaxId" .value=${c.businessTaxId} />
          </label>
          <label class="field">
            Currency
            <input name="currency" .value=${c.currency} />
          </label>
          <label class="field">
            Tax Mode
            <select name="taxMode" .value=${c.taxMode}>
              <option value="none">None</option>
              <option value="flat">Flat</option>
              <option value="gst">GST</option>
            </select>
          </label>
          <label class="field">
            Quote Prefix
            <input name="quotePrefix" .value=${c.quotePrefix} />
          </label>
          <label class="field">
            Bill Prefix
            <input name="billPrefix" .value=${c.billPrefix} />
          </label>
          <label class="field">
            UPI ID
            <input name="upiId" .value=${c.upiId} />
          </label>
          <label class="field">
            UPI Payee Name
            <input name="upiPayeeName" .value=${c.upiPayeeName} />
          </label>
        </div>

        <h3 style="margin-top:14px">Bank Details</h3>
        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Bank Name
            <input name="bankName" .value=${c.bankDetails.bankName ?? ''} />
          </label>
          <label class="field">
            Account Holder
            <input
              name="accountHolder"
              .value=${c.bankDetails.accountHolder ?? ''}
            />
          </label>
          <label class="field">
            Account Number
            <input
              name="accountNumber"
              .value=${c.bankDetails.accountNumber ?? ''}
            />
          </label>
          <label class="field">
            IFSC / SWIFT Code
            <input name="ifsc" .value=${c.bankDetails.ifsc ?? ''} />
          </label>
          <label class="field">
            Branch
            <input name="branch" .value=${c.bankDetails.branch ?? ''} />
          </label>
        </div>

        <div class="row" style="margin:12px 0">
          <label class="check">
            <input
              type="checkbox"
              name="requirePaymentBeforeBill"
              .checked=${c.requirePaymentBeforeBill}
            />
            Require Payment Before Finalizing Bill
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="enableStockTracking"
              .checked=${c.enableStockTracking}
            />
            Enable Stock Tracking
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="allowNegativeStock"
              .checked=${c.allowNegativeStock}
            />
            Allow Negative Stock
          </label>
        </div>

        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Quote Terms & Conditions
            <textarea
              name="quoteTermsAndConditions"
              rows="3"
              placeholder="e.g. Quote valid for 15 days. 50% advance to confirm."
              .value=${c.quoteTermsAndConditions || c.termsAndConditions}
            ></textarea>
          </label>
          <label class="field">
            Bill / Invoice Terms & Conditions
            <textarea
              name="billTermsAndConditions"
              rows="3"
              placeholder="e.g. Goods once sold will not be taken back."
              .value=${c.billTermsAndConditions || c.termsAndConditions}
            ></textarea>
          </label>
        </div>

        <hr style="border:none;border-top:1px solid var(--bc-border);margin:16px 0" />
        <h3>Business Icon & Quote / Bill Layouts</h3>

        <div class="row" style="margin-bottom:14px">
          ${this.logoDraft
            ? html`<img
                src=${this.logoDraft}
                alt="Business Logo"
                style="width:52px;height:52px;object-fit:contain;border:1px solid var(--bc-border);border-radius:8px;padding:4px"
              />`
            : html`<div class="muted">No icon uploaded</div>`}
          <label class="field" style="max-width:260px">
            Upload Business Icon (PNG / JPG / WebP)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change=${this.onLogoFileChange}
            />
          </label>
          ${this.logoDraft
            ? html`<button
                type="button"
                @click=${() => {
                  this.logoDraft = '';
                  this.refreshLayouts();
                }}
              >
                Remove Icon
              </button>`
            : ''}
        </div>

        <div class="row" style="margin-bottom:14px">
          <label class="field" style="max-width:260px">
            Owner Name (optional)
            <input
              name="ownerName"
              placeholder="e.g. Rajesh Kumar"
              .value=${c.ownerName}
            />
          </label>
          ${this.signatureDraft
            ? html`<img
                src=${this.signatureDraft}
                alt="Digital Signature"
                style="max-width:140px;max-height:52px;object-fit:contain;border:1px solid var(--bc-border);border-radius:8px;padding:4px;background:#fff"
              />`
            : html`<div class="muted">No signature uploaded</div>`}
          <label class="field" style="max-width:280px">
            Upload Digital Signature (optional)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change=${this.onSignatureFileChange}
            />
          </label>
          ${this.signatureDraft
            ? html`<button
                type="button"
                @click=${() => {
                  this.signatureDraft = '';
                  this.refreshLayouts();
                }}
              >
                Remove Signature
              </button>`
            : ''}
        </div>

        ${this.renderLayoutPicker(c.layoutConfig)}

        <div style="margin:14px 0 12px">
          <label class="field" style="max-width:160px">
            Accent Color
            <input
              type="color"
              name="accentColor"
              .value=${c.layoutConfig.accentColor}
              style="height:36px;padding:2px"
            />
          </label>
        </div>

        <div class="row" style="margin-bottom:14px">
          <label class="check">
            <input
              type="checkbox"
              name="showLogo"
              .checked=${c.layoutConfig.showLogo}
            />
            Show Business Icon
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="showTaxColumn"
              .checked=${c.layoutConfig.showTaxColumn}
            />
            Show Tax Column
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="showUpiQr"
              .checked=${c.layoutConfig.showUpiQr}
            />
            Show UPI QR
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="showBankDetails"
              .checked=${c.layoutConfig.showBankDetails}
            />
            Show Bank Details
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="showPaymentHistory"
              .checked=${c.layoutConfig.showPaymentHistory}
            />
            Show Payment History
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="showSignature"
              .checked=${c.layoutConfig.showSignature}
            />
            Show Signature
          </label>
        </div>

        <div class="row">
          <button class="primary" type="submit" ?disabled=${this.busy}>
            Save Settings
          </button>
        </div>
      </form>
      ${this.renderLayoutPreviewPanel()}
    `;
  }

  render() {
    const tabs: Array<{ key: TabKey; label: string }> = [
      { key: 'dashboard', label: 'Dashboard' },
      { key: 'quotes', label: 'Quotes' },
      { key: 'bills', label: 'Bills' },
      { key: 'catalog', label: 'Catalog' },
      { key: 'customers', label: 'Customers' },
      { key: 'settings', label: 'Settings' },
    ];

    return html`
      <div class="shell">
        <div class="topbar">
          <div class="brand">
            <span>${this.config?.businessName || 'Billcraft'}</span>
          </div>
          <div class="tabs">
            ${tabs.map(
              (t) => html`
                <button
                  class="tab ${this.tab === t.key ? 'active' : ''}"
                  aria-current=${this.tab === t.key ? 'page' : 'false'}
                  @click=${() => this.setTab(t.key)}
                >
                  ${t.label}
                </button>
              `,
            )}
          </div>
        </div>

        ${this.error
          ? html`<div class="alert error between" role="alert">
              <span>${this.error}</span>
              ${this.config
                ? html`<button aria-label="Dismiss" @click=${() => (this.error = '')}>
                    ×
                  </button>`
                : html`<button @click=${() => this.refreshAll()}>Try again</button>`}
            </div>`
          : ''}
        ${!this.config && !this.error
          ? html`<div class="card muted">Loading…</div>`
          : ''}
        <div class="toast" role="status" ?hidden=${!this.notice}>${this.notice}</div>

        ${this.tab === 'dashboard' ? this.renderDashboard() : ''}
        ${this.tab === 'quotes' ? this.renderQuotes() : ''}
        ${this.tab === 'bills' ? this.renderBills() : ''}
        ${this.tab === 'catalog' ? this.renderCatalog() : ''}
        ${this.tab === 'customers' ? this.renderCustomers() : ''}
        ${this.tab === 'settings' ? this.renderSettings() : ''}
      </div>
    `;
  }
}
