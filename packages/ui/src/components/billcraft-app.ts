import { LitElement, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  calculateDocumentTotals,
  resolveDiscounts,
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
import { emitPdfOrDownload, generateDocumentPdf } from '../pdf/document-pdf.js';
import {
  buildCustomerSnapshot,
  lineFromCatalogItem,
  linesFromDocument,
  linesToInput,
  type EditableLine,
} from './editor-state.js';
import { getPaginationInfo } from './pagination.js';
import { statusLabel } from './status-label.js';
import { renderMonthlyBarChart, renderPieChart } from './dashboard-charts.js';
import { billcraftStyles } from './styles.js';

type TabKey = 'dashboard' | 'quotes' | 'bills' | 'catalog' | 'customers' | 'settings';

@customElement('billcraft-app')
export class BillcraftApp extends LitElement {
  static styles = billcraftStyles;

  @property({ type: String, attribute: 'api-url' }) apiUrl = '';
  @property({ type: String, attribute: 'api-key' }) apiKey = '';
  @property({ attribute: false }) client?: BillcraftClient;

  @state() private tab: TabKey = 'dashboard';
  @state() private loading = false;
  @state() private error = '';
  @state() private notice = '';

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

  // Document editor state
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
  @state() private previewLayoutKind: 'none' | 'quote' | 'bill' = 'none';
  @state() private previewBusiness: PublicBusinessInfo | null = null;
  @state() private previewSampleDoc: QuoteWithDetails | BillWithDetails | null =
    null;
  @state() private dashFrom = '';
  @state() private dashTo = '';
  @state() private dashDrill:
    | 'none'
    | 'quotes'
    | 'bills'
    | 'receivables'
    | 'inventory' = 'none';

  private getClient(): BillcraftClient {
    if (this.client) return this.client;
    return new BillcraftClient({
      baseUrl: this.apiUrl,
      apiKey: this.apiKey || undefined,
    });
  }

  connectedCallback() {
    super.connectedCallback();
    if (this.apiUrl || this.client) {
      void this.refreshAll();
    }
  }

  updated(changed: Map<string, unknown>) {
    if ((changed.has('apiUrl') || changed.has('apiKey') || changed.has('client')) && (this.apiUrl || this.client)) {
      void this.refreshAll();
    }
  }

  async refreshAll() {
    this.loading = true;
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
    } finally {
      this.loading = false;
    }
  }

  private async reloadItems() {
    try {
      const res = await this.getClient().listItems({
        categoryId: this.itemCategoryFilter || undefined,
        search: this.itemSearch || undefined,
        page: this.itemPage,
        limit: this.itemLimit,
      });
      this.items = res.items;
      this.itemTotal = res.total;
      this.itemTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load items';
    }
  }

  private async reloadCustomers() {
    try {
      const res = await this.getClient().listCustomers({
        search: this.custSearch || undefined,
        page: this.custPage,
        limit: this.custLimit,
      });
      this.customers = res.items;
      this.custTotal = res.total;
      this.custTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load customers';
    }
  }

  private async reloadQuotes() {
    try {
      const res = await this.getClient().listQuotes({
        search: this.quoteSearch || undefined,
        status: this.quoteStatus || undefined,
        from: this.quoteFrom ? `${this.quoteFrom}T00:00:00.000Z` : undefined,
        to: this.quoteTo ? `${this.quoteTo}T23:59:59.999Z` : undefined,
        page: this.quotePage,
        limit: this.quoteLimit,
      });
      this.quotes = res.items;
      this.quoteTotal = res.total;
      this.quoteTotalPages = res.totalPages;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load quotes';
    }
  }

  private async reloadBills() {
    try {
      const res = await this.getClient().listBills({
        search: this.billSearch || undefined,
        status: this.billStatus || undefined,
        from: this.billFrom ? `${this.billFrom}T00:00:00.000Z` : undefined,
        to: this.billTo ? `${this.billTo}T23:59:59.999Z` : undefined,
        page: this.billPage,
        limit: this.billLimit,
      });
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
    this.error = '';
    this.notice = '';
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
    this.editingId = null;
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
    this.editingId = q.id;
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
    this.editingId = b.id;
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
    const cust = this.customers.find((c) => c.id === customerId);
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
    const item = this.items.find((i) => i.id === itemId);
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

    try {
      const api = this.getClient();
      if (this.editorMode === 'quote') {
        const saved = this.editingId
          ? await api.updateQuote(this.editingId, payload)
          : await api.createQuote(payload);
        this.selectedQuote = saved;
        this.editorMode = 'none';
        this.notice = `Saved quote ${saved.quoteNumber}`;
      } else if (this.editorMode === 'bill') {
        const saved = this.editingId
          ? await api.updateBill(this.editingId, payload)
          : await api.createBill(payload);
        this.selectedBill = saved;
        this.editorMode = 'none';
        this.notice = 'Saved draft bill';
      }
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to save';
    }
  }

  private async openQuote(id: string) {
    this.error = '';
    this.selectedQuote = await this.getClient().getQuote(id);
    this.payAmount = 0;
    this.payMethod = '';
    this.payRef = '';
    this.payNotes = '';
  }

  private async openBill(id: string) {
    this.error = '';
    this.selectedBill = await this.getClient().getBill(id);
    this.payAmount = this.selectedBill?.paymentBreakdown.balanceDue ?? 0;
    this.payMethod = '';
    this.payRef = '';
    this.payNotes = '';
  }

  private async duplicateSelectedQuote() {
    if (!this.selectedQuote) return;
    try {
      const cloned = await this.getClient().duplicateQuote(this.selectedQuote.id);
      this.selectedQuote = cloned;
      this.notice = `Cloned as ${cloned.quoteNumber}`;
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to clone quote';
    }
  }

  private async deleteDraftQuote(id: string) {
    try {
      await this.getClient().deleteQuote(id);
      if (this.selectedQuote?.id === id) {
        this.selectedQuote = null;
      }
      this.notice = 'Draft quote deleted';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to delete quote';
    }
  }

  private async recordQuoteTokenPayment() {
    if (!this.selectedQuote) return;
    try {
      await this.getClient().recordQuotePayment(this.selectedQuote.id, {
        amount: Number(this.payAmount),
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedQuote = await this.getClient().getQuote(this.selectedQuote.id);
      this.payAmount = 0;
      this.payRef = '';
      this.payNotes = '';
      this.notice = 'Token payment recorded';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to record payment';
    }
  }

  private async convertSelectedQuote() {
    if (!this.selectedQuote) return;
    try {
      const bill = await this.getClient().convertQuoteToBill(this.selectedQuote.id);
      this.selectedQuote = null;
      this.selectedBill = bill;
      this.tab = 'bills';
      this.payAmount = bill.paymentBreakdown.balanceDue;
      this.notice = 'Converted quote to draft bill';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to convert quote';
    }
  }

  private async finalizeSelectedBill() {
    if (!this.selectedBill) return;
    try {
      const finalized = await this.getClient().finalizeBill(this.selectedBill.id, {
        paidAmount: Number(this.payAmount) || 0,
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedBill = finalized;
      this.payAmount = finalized.paymentBreakdown.balanceDue;
      this.notice = `Finalized as ${finalized.billNumber}`;
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to finalize bill';
    }
  }

  private async recordBillPayment() {
    if (!this.selectedBill) return;
    try {
      const updated = await this.getClient().recordBillPayment(this.selectedBill.id, {
        amount: Number(this.payAmount),
        paymentMethod: this.payMethod || null,
        transactionRef: this.payRef || undefined,
        notes: this.payNotes || undefined,
      });
      this.selectedBill = updated;
      this.payAmount = updated.paymentBreakdown.balanceDue;
      this.notice = 'Payment recorded';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to record payment';
    }
  }

  private async discardSelectedBill() {
    const bill = this.selectedBill;
    if (!bill) return;
    const { billPaid, tokenPaid } = bill.paymentBreakdown;
    const cur = this.config?.currency ?? 'INR';
    const message = [
      `Discard bill ${bill.billNumber}? This cannot be undone.`,
      'The bill number stays on record and any stock is returned.',
      bill.sourceQuoteId
        ? `The quote is reopened${tokenPaid > 0 ? ` with its ${cur} ${tokenPaid.toFixed(2)} advance` : ''}.`
        : '',
      billPaid > 0
        ? `${cur} ${billPaid.toFixed(2)} was paid on this bill. Refund it to the customer yourself.`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!window.confirm(message)) return;
    try {
      this.selectedBill = await this.getClient().voidBill(bill.id);
      this.notice = 'Bill discarded';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to void bill';
    }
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

  private emitShareEvent(kind: 'quote' | 'bill', shareToken: string) {
    this.dispatchEvent(
      new CustomEvent('billcraft-share', {
        detail: { kind, shareToken },
        bubbles: true,
        composed: true,
      }),
    );
    this.notice = `Share token: ${shareToken}`;
  }

  private async addCategory() {
    if (!this.newCatName.trim()) return;
    try {
      await this.getClient().createCategory({ name: this.newCatName.trim() });
      this.newCatName = '';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to add category';
    }
  }

  private async addItem() {
    if (!this.newItemName.trim()) return;
    try {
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
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to add item';
    }
  }

  private async adjustItemStock(itemId: string, delta: number) {
    try {
      await this.getClient().adjustStock(itemId, {
        deltaQty: delta,
        reason: delta > 0 ? 'restock' : 'adjustment',
      });
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to adjust stock';
    }
  }

  private async addCustomer() {
    if (!this.newCustName.trim()) return;
    try {
      await this.getClient().createCustomer({
        name: this.newCustName.trim(),
        phone: this.newCustPhone.trim(),
      });
      this.newCustName = '';
      this.newCustPhone = '';
      await this.refreshAll();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to add customer';
    }
  }

  private onLogoFileChange(e: Event) {
    this.resizeImageUpload(e, 200, 200, (dataUrl) => {
      this.logoDraft = dataUrl;
    });
  }

  private onSignatureFileChange(e: Event) {
    this.resizeImageUpload(e, 280, 100, (dataUrl) => {
      this.signatureDraft = dataUrl;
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

  private buildSamplePreview(kind: 'quote' | 'bill') {
    const form = this.renderRoot.querySelector('form') as HTMLFormElement | null;
    const fd = form ? new FormData(form) : null;
    const c = this.config!;

    const business: PublicBusinessInfo = {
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

    const now = new Date().toISOString();
    const base = {
      id: 'sample-1',
      customerId: null,
      customerSnapshot: {
        name: 'Sample Customer (Ramesh Traders)',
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

    this.previewBusiness = business;
    this.previewLayoutKind = kind;
    this.previewSampleDoc =
      kind === 'quote'
        ? ({
            ...base,
            quoteNumber: `${business.businessName ? c.quotePrefix : 'QT-'}0001`,
            status: 'sent',
            validUntil: null,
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

  private renderLayoutPreviewPanel() {
    if (
      this.previewLayoutKind === 'none' ||
      !this.previewBusiness ||
      !this.previewSampleDoc
    ) {
      return html``;
    }

    const biz = this.previewBusiness;
    const doc = this.previewSampleDoc;
    const layout = biz.layoutConfig!;
    const template =
      this.previewLayoutKind === 'quote'
        ? layout.quoteTemplate
        : layout.billTemplate;
    const cur = biz.currency || 'INR';
    const docNum =
      this.previewLayoutKind === 'quote'
        ? (doc as QuoteWithDetails).quoteNumber
        : ((doc as BillWithDetails).billNumber ?? 'DRAFT');

    const headerStyle =
      template === 'modern'
        ? `background:${layout.accentColor};color:#fff;padding:14px;border-radius:8px;margin-bottom:12px`
        : template === 'compact'
          ? 'text-align:center;border-bottom:1px solid var(--bc-border);padding-bottom:10px;margin-bottom:10px'
          : 'border-bottom:2px solid var(--bc-border);padding-bottom:10px;margin-bottom:12px';

    return html`
      <div class="modal-backdrop" @click=${(e: Event) => {
        if (e.target === e.currentTarget) this.previewLayoutKind = 'none';
      }}>
        <div class="modal-card" style="border:2px solid ${layout.accentColor}">
          <div class="between" style="margin-bottom:12px">
            <div class="row">
              <strong>Sample ${this.previewLayoutKind.toUpperCase()} Preview (${template})</strong>
              <button
                type="button"
                class=${this.previewLayoutKind === 'quote' ? 'primary' : ''}
                @click=${() => this.buildSamplePreview('quote')}
              >
                Quote Sample
              </button>
              <button
                type="button"
                class=${this.previewLayoutKind === 'bill' ? 'primary' : ''}
                @click=${() => this.buildSamplePreview('bill')}
              >
                Bill Sample
              </button>
            </div>
            <div class="row">
              <button
                type="button"
                class="primary"
                @click=${async () => {
                  const blob = await generateDocumentPdf({
                    kind: this.previewLayoutKind as 'quote' | 'bill',
                    doc,
                    business: biz,
                  });
                  await emitPdfOrDownload(this, {
                    blob,
                    filename: `sample-${template}.pdf`,
                    title: `sample-${template}`,
                    kind: this.previewLayoutKind as 'quote' | 'bill',
                  });
                }}
              >
                Download Sample PDF
              </button>
              <button
                type="button"
                @click=${() => (this.previewLayoutKind = 'none')}
              >
                Close
              </button>
            </div>
          </div>

        <div style=${headerStyle}>
          <div class=${template === 'compact' ? '' : 'between'} style="align-items:center">
            <div class=${template === 'compact' ? '' : 'row'} style="gap:10px">
              ${layout.showLogo && biz.logoUrl
                ? html`<img
                    src=${biz.logoUrl}
                    alt="Logo"
                    style="width:44px;height:44px;object-fit:contain;border-radius:6px;background:#fff;padding:2px"
                  />`
                : ''}
              <div>
                <div style="font-size:1.05rem;font-weight:700">${biz.businessName || 'My Business'}</div>
                <div style="font-size:0.8rem;opacity:0.85">
                  ${[biz.businessAddress, biz.businessPhone, biz.businessTaxId].filter(Boolean).join(' • ') || 'Address • Phone • Tax ID'}
                </div>
              </div>
            </div>
            <div style=${template === 'compact' ? 'margin-top:6px' : 'text-align:right'}>
              <div style="font-weight:700">${this.previewLayoutKind === 'quote' ? 'QUOTATION' : 'INVOICE'}</div>
              <div style="font-size:0.85rem">${docNum}</div>
            </div>
          </div>
        </div>

        <div style="margin-bottom:10px;font-size:0.875rem">
          <strong>Bill To:</strong> ${doc.customerSnapshot.name} (${doc.customerSnapshot.phone})
        </div>

        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th class="num">Qty</th>
              <th class="num">Price</th>
              ${layout.showTaxColumn ? html`<th class="num">Tax%</th>` : ''}
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${doc.items.map(
              (item) => html`
                <tr>
                  <td>${item.name}</td>
                  <td class="num">${item.qty} ${item.unit}</td>
                  <td class="num">${cur} ${item.unitPrice.toFixed(2)}</td>
                  ${layout.showTaxColumn ? html`<td class="num">${item.taxRate}%</td>` : ''}
                  <td class="num">${cur} ${item.lineTotal.toFixed(2)}</td>
                </tr>
              `,
            )}
          </tbody>
        </table>

        <div style="margin-top:10px;text-align:right;font-size:0.875rem">
          <div>Subtotal: ${cur} ${doc.subtotal.toFixed(2)}</div>
          <div>Discount: - ${cur} ${doc.discountAmount.toFixed(2)}</div>
          <div>Tax: ${cur} ${doc.taxAmount.toFixed(2)}</div>
          <div><strong>Total: ${cur} ${doc.totalAmount.toFixed(2)}</strong></div>
          <div><strong>Balance Due: ${cur} ${doc.paymentBreakdown.balanceDue.toFixed(2)}</strong></div>
        </div>

        ${layout.showPaymentHistory
          ? html`<div class="muted" style="margin-top:8px">
              Payment History: ${doc.paymentBreakdown.payments.map((p) => `${p.isTokenAdvance ? 'Token' : 'Bill'} ${cur} ${p.amount}`).join(' | ')}
            </div>`
          : ''}
        ${layout.showUpiQr
          ? html`<div class="muted" style="margin-top:4px">
              UPI QR: ${biz.upiId ? `Enabled (${biz.upiId})` : 'Set UPI ID above to show QR'}
            </div>`
          : ''}
        ${layout.showBankDetails && biz.bankDetails?.accountNumber
          ? html`<div class="muted" style="margin-top:4px">
              Bank: ${[biz.bankDetails.bankName, biz.bankDetails.accountHolder, `A/C: ${biz.bankDetails.accountNumber}`, biz.bankDetails.ifsc ? `IFSC: ${biz.bankDetails.ifsc}` : '', biz.bankDetails.branch].filter(Boolean).join(' • ')}
            </div>`
          : ''}
        ${(this.previewLayoutKind === 'quote'
          ? biz.quoteTermsAndConditions || biz.termsAndConditions
          : biz.billTermsAndConditions || biz.termsAndConditions)
          ? html`<div class="muted" style="margin-top:8px;white-space:pre-line">
              <strong>Terms & Conditions:</strong><br />
              ${this.previewLayoutKind === 'quote'
                ? biz.quoteTermsAndConditions || biz.termsAndConditions
                : biz.billTermsAndConditions || biz.termsAndConditions}
            </div>`
          : ''}
        ${layout.showSignature && (biz.ownerName || biz.ownerSignatureUrl)
          ? html`<div style="margin-top:16px;text-align:right">
              ${biz.ownerSignatureUrl
                ? html`<img
                    src=${biz.ownerSignatureUrl}
                    alt="Signature"
                    style="max-width:160px;max-height:56px;object-fit:contain;display:block;margin-left:auto"
                  />`
                : ''}
              <div style="font-weight:600;font-size:0.85rem;margin-top:4px">
                ${biz.ownerName}
              </div>
              <div class="muted" style="font-size:0.75rem">
                Authorized Signatory
              </div>
            </div>`
          : ''}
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
  }

  private renderDashboardDrillDown(s: DashboardSummary, cur: string) {
    if (this.dashDrill === 'none') return html``;

    if (this.dashDrill === 'quotes') {
      return html`
        <div class="card">
          <div class="between" style="margin-bottom:8px">
            <h3>Quotes (${this.quotes.length})</h3>
            <button @click=${() => (this.dashDrill = 'none')}>Close</button>
          </div>
          <table>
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
              ${this.quotes.slice(0, 10).map(
                (q) => html`
                  <tr>
                    <td><strong>${q.quoteNumber}</strong></td>
                    <td>${q.customerSnapshot.name}</td>
                    <td><span class="badge ${q.status}">${statusLabel(q.status)}</span></td>
                    <td class="num">${cur} ${q.totalAmount.toFixed(2)}</td>
                    <td class="num">
                      <button
                        @click=${async () => {
                          this.tab = 'quotes';
                          await this.openQuote(q.id);
                        }}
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
      const list =
        this.dashDrill === 'receivables'
          ? this.bills.filter(
              (b) => b.status === 'finalized' || b.status === 'partially_paid',
            )
          : this.bills.filter((b) => b.status !== 'void');
      return html`
        <div class="card">
          <div class="between" style="margin-bottom:8px">
            <h3>
              ${this.dashDrill === 'receivables'
                ? 'Outstanding Bills'
                : 'Bills & Collections'}
              (${list.length})
            </h3>
            <button @click=${() => (this.dashDrill = 'none')}>Close</button>
          </div>
          <table>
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
              ${list.slice(0, 10).map(
                (b) => html`
                  <tr>
                    <td><strong>${b.billNumber ?? 'DRAFT'}</strong></td>
                    <td>${b.customerSnapshot.name}</td>
                    <td><span class="badge ${b.status}">${statusLabel(b.status)}</span></td>
                    <td class="num">${cur} ${b.totalAmount.toFixed(2)}</td>
                    <td class="num">
                      <button
                        @click=${async () => {
                          this.tab = 'bills';
                          await this.openBill(b.id);
                        }}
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
            Inventory & Categories (Valuation: ${cur}
            ${s.inventory.totalStockValuation.toFixed(2)})
          </h3>
          <button @click=${() => (this.dashDrill = 'none')}>Close</button>
        </div>
        <table>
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
                  <td>${c.categoryName}</td>
                  <td class="num">${c.itemCount}</td>
                  <td class="num">${cur} ${c.stockValuation.toFixed(2)}</td>
                  <td class="num">${cur} ${c.salesTotal.toFixed(2)}</td>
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
    const cur = this.config?.currency ?? 'INR';
    if (!s) return html`<div class="card">No summary data</div>`;

    return html`
      <div class="card">
        <div class="between">
          <div class="grid-2" style="flex:1;min-width:220px">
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
          @click=${() => this.toggleDrill('quotes')}
        >
          <div class="kpi-label">Quotes</div>
          <div class="kpi-val">${s.quotes.count}</div>
          <div class="kpi-sub">
            Value: ${cur} ${s.quotes.totalValue.toFixed(2)} | Conv:
            ${s.quotes.conversionRate}%
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'bills' ? 'active' : ''}"
          @click=${() => this.toggleDrill('bills')}
        >
          <div class="kpi-label">Total Billed</div>
          <div class="kpi-val">${cur} ${s.bills.totalBilled.toFixed(2)}</div>
          <div class="kpi-sub">
            ${s.bills.count} finalized | Collected: ${cur}
            ${s.bills.totalCollected.toFixed(2)}
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'receivables' ? 'active' : ''}"
          @click=${() => this.toggleDrill('receivables')}
        >
          <div class="kpi-label">Receivables</div>
          <div class="kpi-val">
            ${cur} ${s.bills.outstandingReceivables.toFixed(2)}
          </div>
          <div class="kpi-sub">
            Token: ${s.bills.tokenCollected.toFixed(0)} | Bill:
            ${s.bills.billCollected.toFixed(0)}
          </div>
        </div>
        <div
          class="card kpi-card ${this.dashDrill === 'inventory' ? 'active' : ''}"
          @click=${() => this.toggleDrill('inventory')}
        >
          <div class="kpi-label">Inventory</div>
          <div class="kpi-val">${s.inventory.totalSkus} SKUs</div>
          <div class="kpi-sub">
            Low stock: ${s.inventory.lowStockItems.length} | Valuation: ${cur}
            ${s.inventory.totalStockValuation.toFixed(0)}
          </div>
        </div>
      </div>

      ${this.renderDashboardDrillDown(s, cur)}

      <div class="grid-2">
        ${renderPieChart(
          'Payment Collection Mix',
          [
            { label: 'Token Paid', value: s.bills.tokenCollected, color: '#2563eb' },
            { label: 'Bill Paid', value: s.bills.billCollected, color: '#16a34a' },
            {
              label: 'Receivables',
              value: s.bills.outstandingReceivables,
              color: '#f59e0b',
            },
          ],
          (v) => `${cur} ${v.toFixed(0)}`,
        )}
        ${renderPieChart(
          'Quote Pipeline',
          [
            { label: 'Draft', value: s.quotes.byStatus.draft ?? 0, color: '#94a3b8' },
            { label: 'Sent', value: s.quotes.byStatus.sent ?? 0, color: '#f59e0b' },
            { label: 'Accepted', value: s.quotes.byStatus.accepted ?? 0, color: '#16a34a' },
            { label: 'Converted', value: s.quotes.byStatus.converted ?? 0, color: '#2563eb' },
            { label: 'Rejected', value: s.quotes.byStatus.rejected ?? 0, color: '#dc2626' },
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
              <h3>Top Customers (Click to view Ledger)</h3>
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
                        @click=${async () => {
                          this.tab = 'customers';
                          this.selectedLedger =
                            await this.getClient().getCustomerLedger(c.customerId);
                        }}
                      >
                        <td data-label="Customer"><strong>${c.name}</strong></td>
                        <td class="num" data-label="Billed">${cur} ${c.totalBilled.toFixed(2)}</td>
                        <td class="num" data-label="Paid">${cur} ${c.totalPaid.toFixed(2)}</td>
                        <td class="num" data-label="Outstanding">
                          ${cur} ${c.outstandingBalance.toFixed(2)}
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
                          <button @click=${() => this.adjustItemStock(i.id, 5)}>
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

        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Existing Customer (optional)
            <select
              .value=${this.formCustomerId}
              @change=${(e: Event) =>
                this.onSelectCustomer((e.target as HTMLSelectElement).value)}
            >
              <option value="">-- Walk-in / Custom --</option>
              ${this.customers.map(
                (c) => html`<option value=${c.id}>${c.name}</option>`,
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
            Customer Phone
            <input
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
        </div>

        ${this.renderSavedCustomerDetails()}

        <div class="editor-lines">
          ${this.formLines.map((line, idx) => {
            const filteredItems = line.categoryId
              ? this.items.filter((i) => i.categoryId === line.categoryId)
              : this.items;
            const listId = `billcraft-catalog-items-${idx}`;
            return html`
              <div class="editor-line-card">
                <label class="field span-full">
                  Category (optional)
                  <select
                    .value=${line.categoryId ?? ''}
                    @change=${(e: Event) =>
                      this.updateLine(idx, {
                        categoryId: (e.target as HTMLSelectElement).value,
                      })}
                  >
                    <option value="">All Categories</option>
                    ${this.categories.map(
                      (c) => html`<option value=${c.id}>${c.name}</option>`,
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
            + Add Line
          </button>
        </div>

        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--bc-border)">
          <div class="between" style="margin-bottom:8px">
            <strong>Discounts (${cur} ${totals.discountAmount.toFixed(2)})</strong>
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
            <strong>Total: ${cur} ${totals.totalAmount.toFixed(2)}</strong>
            <button
              class="primary"
              style="margin-left:10px"
              @click=${this.saveDocument}
            >
              Save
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
    onLimitChange: (nextLimit: number) => void;
    onClearFilters?: () => void;
  }) {
    const info = getPaginationInfo(
      opts.page,
      opts.limit,
      opts.total,
      opts.totalPages,
    );

    return html`
      <nav class="pagination-bar" aria-label="Pagination">
        <span class="pagination-meta">
          ${info.total === 0
            ? '0 results'
            : `Showing ${info.start}–${info.end} of ${info.total}`}
        </span>
        <div class="pagination-actions">
          ${opts.onClearFilters
            ? html`<button
                type="button"
                class="pagination-btn"
                @click=${opts.onClearFilters}
              >
                Clear Filters
              </button>`
            : ''}
          ${info.total > 0
            ? html`<select
                class="pagination-select"
                aria-label="Rows per page"
                .value=${String(opts.limit)}
                @change=${(e: Event) =>
                  opts.onLimitChange(
                    Number((e.target as HTMLSelectElement).value),
                  )}
              >
                <option value="10">10 / page</option>
                <option value="20">20 / page</option>
                <option value="50">50 / page</option>
              </select>`
            : ''}
          ${info.showControls
            ? html`<div class="pagination-controls">
                <button
                  type="button"
                  class="pagination-btn"
                  aria-label="Previous page"
                  ?disabled=${!info.hasPrev}
                  @click=${() => opts.onPageChange(Math.max(1, info.page - 1))}
                >
                  ‹ Prev
                </button>
                <span class="pagination-page">
                  Page ${info.page} of ${info.totalPages}
                </span>
                <button
                  type="button"
                  class="pagination-btn"
                  aria-label="Next page"
                  ?disabled=${!info.hasNext}
                  @click=${() =>
                    opts.onPageChange(Math.min(info.totalPages, info.page + 1))}
                >
                  Next ›
                </button>
              </div>`
            : ''}
        </div>
      </nav>
    `;
  }

  private renderQuotes() {
    if (this.editorMode === 'quote') return this.renderEditor();
    const cur = this.config?.currency ?? 'INR';

    if (this.selectedQuote) {
      const q = this.selectedQuote;
      return html`
        <div class="card">
          <div class="between">
            <div>
              <h3>
                ${q.quoteNumber}
                <span class="badge ${q.status}">${statusLabel(q.status)}</span>
              </h3>
              <div class="muted">
                ${q.customerSnapshot.name} ${q.customerSnapshot.phone ?? ''}
              </div>
            </div>
            <div class="row">
              <button @click=${() => (this.selectedQuote = null)}>Back</button>
              <button @click=${() => this.startEditQuote(q)}>Edit</button>
              <button @click=${this.duplicateSelectedQuote}>Clone</button>
              <button
                @click=${() => this.emitShareEvent('quote', q.shareToken)}
              >
                Share Link
              </button>
              <button
                class="primary"
                @click=${() => this.downloadDocPdf('quote', q)}
              >
                PDF
              </button>
              ${q.status === 'draft'
                ? html`<button
                    class="danger"
                    @click=${() => this.deleteDraftQuote(q.id)}
                  >
                    Delete
                  </button>`
                : ''}
              ${q.status !== 'converted' && q.status !== 'rejected'
                ? html`<button
                    class="success"
                    @click=${this.convertSelectedQuote}
                  >
                    Convert to Bill
                  </button>`
                : ''}
            </div>
          </div>

          ${q.lowStockWarnings.length > 0
            ? html`<div class="alert warn" style="margin-top:10px">
                Low stock warning:
                ${q.lowStockWarnings
                  .map((w) => `${w.name} (need ${w.requestedQty}, have ${w.availableQty})`)
                  .join(', ')}
              </div>`
            : ''}

          <table style="margin-top:12px">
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
                    <td>${l.name}</td>
                    <td class="num">${l.qty} ${l.unit}</td>
                    <td class="num">${cur} ${l.unitPrice.toFixed(2)}</td>
                    <td class="num">${cur} ${l.lineTotal.toFixed(2)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          <div style="margin-top:10px; text-align:right">
            <div>Subtotal: ${cur} ${q.subtotal.toFixed(2)}</div>
            ${q.discounts.length > 0
              ? q.discounts.map(
                  (d) => html`<div>
                    ${d.label}${d.type === 'percent' ? ` (${d.value}%)` : ''}: - ${cur}
                    ${d.amount.toFixed(2)}
                  </div>`,
                )
              : q.discountAmount > 0
                ? html`<div>Discount: - ${cur} ${q.discountAmount.toFixed(2)}</div>`
                : ''}
            <div>Tax: ${cur} ${q.taxAmount.toFixed(2)}</div>
            <div>Total: <strong>${cur} ${q.totalAmount.toFixed(2)}</strong></div>
            <div>Token Paid: ${cur} ${q.paymentBreakdown.tokenPaid.toFixed(2)}</div>
            <div>
              Balance Due: <strong>${cur} ${q.paymentBreakdown.balanceDue.toFixed(2)}</strong>
            </div>
          </div>
        </div>

        ${q.status !== 'converted'
          ? html`
              <div class="card">
                <h3>Record Token / Advance Payment</h3>
                <div class="grid-4">
                  <label class="field">
                    Amount *
                    <input
                      type="number"
                      min="0"
                      .value=${String(this.payAmount)}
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
                      <option value="">-- Optional --</option>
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
                      @click=${this.recordQuoteTokenPayment}
                    >
                      Add Token Payment
                    </button>
                  </div>
                </div>
              </div>
            `
          : ''}
      `;
    }

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:10px">
          <h3>Quotes (${this.quoteTotal})</h3>
          <button class="primary" @click=${() => this.startNewDoc('quote')}>
            + New Quote
          </button>
        </div>

        <div class="grid-4" style="margin-bottom:12px">
          <label class="field">
            Search
            <input
              placeholder="Quote # or customer..."
              .value=${this.quoteSearch}
              @input=${(e: Event) => {
                this.quoteSearch = (e.target as HTMLInputElement).value;
                this.quotePage = 1;
                void this.reloadQuotes();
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
              <option value="sent">Sent</option>
              <option value="accepted">Accepted</option>
              <option value="converted">Converted</option>
              <option value="rejected">Rejected</option>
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
            ${this.quotes.map(
              (q) => html`
                <tr>
                  <td data-label="Number"><strong>${q.quoteNumber}</strong></td>
                  <td data-label="Customer">${q.customerSnapshot.name}</td>
                  <td data-label="Status"><span class="badge ${q.status}">${statusLabel(q.status)}</span></td>
                  <td class="num" data-label="Total">${cur} ${q.totalAmount.toFixed(2)}</td>
                  <td class="num" data-label="Actions">
                    <div class="btn-group">
                      ${q.status === 'draft'
                        ? html`<button
                            class="danger-soft"
                            @click=${() => this.deleteDraftQuote(q.id)}
                          >
                            Delete
                          </button>`
                        : ''}
                      <button @click=${() => this.openQuote(q.id)}>Open</button>
                    </div>
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>

        ${this.renderPaginationBar({
          page: this.quotePage,
          totalPages: this.quoteTotalPages,
          total: this.quoteTotal,
          limit: this.quoteLimit,
          onPageChange: (nextPage) => {
            this.quotePage = nextPage;
            void this.reloadQuotes();
          },
          onLimitChange: (nextLimit) => {
            this.quoteLimit = nextLimit;
            this.quotePage = 1;
            void this.reloadQuotes();
          },
          onClearFilters:
            this.quoteSearch || this.quoteStatus || this.quoteFrom || this.quoteTo
              ? () => {
                  this.quoteSearch = '';
                  this.quoteStatus = '';
                  this.quoteFrom = '';
                  this.quoteTo = '';
                  this.quotePage = 1;
                  void this.reloadQuotes();
                }
              : undefined,
        })}
      </div>
    `;
  }

  private renderBills() {
    if (this.editorMode === 'bill') return this.renderEditor();
    const cur = this.config?.currency ?? 'INR';

    if (this.selectedBill) {
      const b = this.selectedBill;
      return html`
        <div class="card">
          <div class="between">
            <div>
              <h3>
                ${b.billNumber ?? 'DRAFT BILL'}
                <span class="badge ${b.status}">${statusLabel(b.status)}</span>
              </h3>
              <div class="muted">${b.customerSnapshot.name}</div>
            </div>
            <div class="row">
              <button @click=${() => (this.selectedBill = null)}>Back</button>
              ${b.status === 'draft'
                ? html`<button @click=${() => this.startEditBill(b)}>
                    Edit Draft
                  </button>`
                : ''}
              <button @click=${() => this.emitShareEvent('bill', b.shareToken)}>
                Share Link
              </button>
              <button
                class="primary"
                @click=${() => this.downloadDocPdf('bill', b)}
              >
                PDF
              </button>
              ${b.status === 'finalized' ||
              b.status === 'partially_paid' ||
              b.status === 'paid'
                ? html`<button class="danger" @click=${this.discardSelectedBill}>
                    Discard
                  </button>`
                : ''}
            </div>
          </div>

          <table style="margin-top:12px">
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
                    <td>${l.name}</td>
                    <td class="num">${l.qty} ${l.unit}</td>
                    <td class="num">${cur} ${l.unitPrice.toFixed(2)}</td>
                    <td class="num">${cur} ${l.lineTotal.toFixed(2)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          <div style="margin-top:10px; text-align:right">
            <div>Subtotal: ${cur} ${b.subtotal.toFixed(2)}</div>
            ${b.discounts.length > 0
              ? b.discounts.map(
                  (d) => html`<div>
                    ${d.label}${d.type === 'percent' ? ` (${d.value}%)` : ''}: - ${cur}
                    ${d.amount.toFixed(2)}
                  </div>`,
                )
              : b.discountAmount > 0
                ? html`<div>Discount: - ${cur} ${b.discountAmount.toFixed(2)}</div>`
                : ''}
            <div>Tax: ${cur} ${b.taxAmount.toFixed(2)}</div>
            <div>Total: <strong>${cur} ${b.totalAmount.toFixed(2)}</strong></div>
            <div>Token Paid: ${cur} ${b.paymentBreakdown.tokenPaid.toFixed(2)}</div>
            <div>Bill Paid: ${cur} ${b.paymentBreakdown.billPaid.toFixed(2)}</div>
            <div>
              Balance Due: <strong>${cur} ${b.paymentBreakdown.balanceDue.toFixed(2)}</strong>
            </div>
          </div>
        </div>

        ${b.status === 'draft' ||
        b.status === 'finalized' ||
        b.status === 'partially_paid'
          ? html`
              <div class="card">
                <h3>
                  ${b.status === 'draft'
                    ? 'Finalize Bill (Payment-First)'
                    : 'Record Payment'}
                </h3>
                <div class="grid-4">
                  <label class="field">
                    Paid Amount *
                    <input
                      type="number"
                      min="0"
                      .value=${String(this.payAmount)}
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
                      <option value="">-- Optional --</option>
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
                          @click=${this.finalizeSelectedBill}
                        >
                          Finalize & Issue Bill
                        </button>`
                      : html`<button
                          class="primary"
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
                <h3>Payment Breakdown</h3>
                <table>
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
                          <td>${p.paidAt.slice(0, 10)}</td>
                          <td>${p.isTokenAdvance ? 'Token' : 'Bill'}</td>
                          <td>${p.paymentMethod ?? '-'}</td>
                          <td>${p.transactionRef || '-'}</td>
                          <td class="num">${cur} ${p.amount.toFixed(2)}</td>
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

    return html`
      <div class="card">
        <div class="between" style="margin-bottom:10px">
          <h3>Bills (${this.billTotal})</h3>
          <button class="primary" @click=${() => this.startNewDoc('bill')}>
            + New Draft Bill
          </button>
        </div>

        <div class="grid-4" style="margin-bottom:12px">
          <label class="field">
            Search
            <input
              placeholder="Bill # or customer..."
              .value=${this.billSearch}
              @input=${(e: Event) => {
                this.billSearch = (e.target as HTMLInputElement).value;
                this.billPage = 1;
                void this.reloadBills();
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
            ${this.bills.map(
              (b) => html`
                <tr>
                  <td data-label="Number"><strong>${b.billNumber ?? 'DRAFT'}</strong></td>
                  <td data-label="Customer">${b.customerSnapshot.name}</td>
                  <td data-label="Status"><span class="badge ${b.status}">${statusLabel(b.status)}</span></td>
                  <td class="num" data-label="Total">${cur} ${b.totalAmount.toFixed(2)}</td>
                  <td class="num" data-label="Actions">
                    <button @click=${() => this.openBill(b.id)}>Open</button>
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>

        ${this.renderPaginationBar({
          page: this.billPage,
          totalPages: this.billTotalPages,
          total: this.billTotal,
          limit: this.billLimit,
          onPageChange: (nextPage) => {
            this.billPage = nextPage;
            void this.reloadBills();
          },
          onLimitChange: (nextLimit) => {
            this.billLimit = nextLimit;
            this.billPage = 1;
            void this.reloadBills();
          },
          onClearFilters:
            this.billSearch || this.billStatus || this.billFrom || this.billTo
              ? () => {
                  this.billSearch = '';
                  this.billStatus = '';
                  this.billFrom = '';
                  this.billTo = '';
                  this.billPage = 1;
                  void this.reloadBills();
                }
              : undefined,
        })}
      </div>
    `;
  }

  private renderCatalog() {
    const cur = this.config?.currency ?? 'INR';
    return html`
      <div class="card">
        <h3>Categories</h3>
        <div class="row" style="margin-bottom:10px">
          <input
            style="max-width:260px"
            placeholder="New category name"
            .value=${this.newCatName}
            @input=${(e: Event) =>
              (this.newCatName = (e.target as HTMLInputElement).value)}
          />
          <button class="primary" @click=${this.addCategory}>Add Category</button>
        </div>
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
              .value=${this.newItemCategoryId}
              @change=${(e: Event) =>
                (this.newItemCategoryId = (e.target as HTMLSelectElement).value)}
            >
              <option value="">Uncategorized</option>
              ${this.categories.map(
                (c) => html`<option value=${c.id}>${c.name}</option>`,
              )}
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
          <button class="primary" @click=${this.addItem}>Add Item</button>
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
                void this.reloadItems();
              }}
            />
          </label>
          <label class="field">
            Filter by Category
            <select
              .value=${this.itemCategoryFilter}
              @change=${(e: Event) => {
                this.itemCategoryFilter = (e.target as HTMLSelectElement).value;
                this.itemPage = 1;
                void this.reloadItems();
              }}
            >
              <option value="">All Categories</option>
              ${this.categories.map(
                (c) => html`<option value=${c.id}>${c.name}</option>`,
              )}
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
                  <td data-label="Item">${i.name}</td>
                  <td class="num" data-label="Price">${cur} ${i.sellPrice.toFixed(2)}</td>
                  <td class="num" data-label="Tax">${i.taxRate}%</td>
                  <td class="num" data-label="Stock">
                    ${i.trackStock ? `${i.stockQty} ${i.unit}` : 'Optional'}
                  </td>
                  <td class="num" data-label="Adjust">
                    <div class="btn-group">
                      <button @click=${() => this.adjustItemStock(i.id, 1)}>
                        +1
                      </button>
                      <button @click=${() => this.adjustItemStock(i.id, -1)}>
                        -1
                      </button>
                    </div>
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>
        ${this.renderPaginationBar({
          page: this.itemPage,
          totalPages: this.itemTotalPages,
          total: this.itemTotal,
          limit: this.itemLimit,
          onPageChange: (nextPage) => {
            this.itemPage = nextPage;
            void this.reloadItems();
          },
          onLimitChange: (nextLimit) => {
            this.itemLimit = nextLimit;
            this.itemPage = 1;
            void this.reloadItems();
          },
          onClearFilters:
            this.itemSearch || this.itemCategoryFilter
              ? () => {
                  this.itemSearch = '';
                  this.itemCategoryFilter = '';
                  this.itemPage = 1;
                  void this.reloadItems();
                }
              : undefined,
        })}
      </div>
    `;
  }

  private renderCustomers() {
    const cur = this.config?.currency ?? 'INR';
    return html`
      <div class="card">
        <h3>Add Customer</h3>
        <div class="row">
          <input
            style="max-width:240px"
            placeholder="Customer name *"
            .value=${this.newCustName}
            @input=${(e: Event) =>
              (this.newCustName = (e.target as HTMLInputElement).value)}
          />
          <input
            style="max-width:180px"
            placeholder="Phone"
            .value=${this.newCustPhone}
            @input=${(e: Event) =>
              (this.newCustPhone = (e.target as HTMLInputElement).value)}
          />
          <button class="primary" @click=${this.addCustomer}>Add Customer</button>
        </div>
      </div>

      ${this.selectedLedger
        ? html`
            <div class="card">
              <div class="between">
                <h3>Ledger: ${this.selectedLedger.customer.name}</h3>
                <button @click=${() => (this.selectedLedger = null)}>Close</button>
              </div>
              <div class="row">
                <div>Billed: <strong>${cur} ${this.selectedLedger.totalBilled.toFixed(2)}</strong></div>
                <div>Paid: <strong>${cur} ${this.selectedLedger.totalPaid.toFixed(2)}</strong></div>
                <div>
                  Outstanding:
                  <strong>${cur} ${this.selectedLedger.outstandingBalance.toFixed(2)}</strong>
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
            .value=${this.custSearch}
            @input=${(e: Event) => {
              this.custSearch = (e.target as HTMLInputElement).value;
              this.custPage = 1;
              void this.reloadCustomers();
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
                  <td data-label="Name">${c.name}</td>
                  <td data-label="Phone">${c.phone || '-'}</td>
                  <td class="num" data-label="Actions">
                    <button
                      @click=${async () =>
                        (this.selectedLedger =
                          await this.getClient().getCustomerLedger(c.id))}
                    >
                      Ledger
                    </button>
                  </td>
                </tr>
              `,
            )}
          </tbody>
        </table>
        ${this.renderPaginationBar({
          page: this.custPage,
          totalPages: this.custTotalPages,
          total: this.custTotal,
          limit: this.custLimit,
          onPageChange: (nextPage) => {
            this.custPage = nextPage;
            void this.reloadCustomers();
          },
          onLimitChange: (nextLimit) => {
            this.custLimit = nextLimit;
            this.custPage = 1;
            void this.reloadCustomers();
          },
          onClearFilters: this.custSearch
            ? () => {
                this.custSearch = '';
                this.custPage = 1;
                void this.reloadCustomers();
              }
            : undefined,
        })}
      </div>
    `;
  }

  private renderSettings() {
    const c = this.config;
    if (!c) return html``;
    return html`
      <form class="card" @submit=${this.saveSettings}>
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
                @click=${() => (this.logoDraft = '')}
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
                @click=${() => (this.signatureDraft = '')}
              >
                Remove Signature
              </button>`
            : ''}
        </div>

        <div class="grid-2" style="margin-bottom:12px">
          <label class="field">
            Quote Layout Template
            <select name="quoteTemplate" .value=${c.layoutConfig.quoteTemplate}>
              <option value="classic">Classic (Traditional / GST)</option>
              <option value="modern">Modern (Accent Banner & Cards)</option>
              <option value="compact">Compact (Dense / Receipt)</option>
            </select>
          </label>
          <label class="field">
            Bill Layout Template
            <select name="billTemplate" .value=${c.layoutConfig.billTemplate}>
              <option value="classic">Classic (Traditional / GST)</option>
              <option value="modern">Modern (Accent Banner & Cards)</option>
              <option value="compact">Compact (Dense / Receipt)</option>
            </select>
          </label>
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
          <button class="primary" type="submit">Save Settings</button>
          <button
            type="button"
            @click=${() => this.buildSamplePreview('quote')}
          >
            Show Preview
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
                  @click=${() => this.setTab(t.key)}
                >
                  ${t.label}
                </button>
              `,
            )}
          </div>
        </div>

        ${this.error ? html`<div class="alert error">${this.error}</div>` : ''}
        ${this.notice ? html`<div class="alert ok">${this.notice}</div>` : ''}
        ${this.loading ? html`<div class="muted">Refreshing...</div>` : ''}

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
