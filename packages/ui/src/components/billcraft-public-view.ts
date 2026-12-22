import { LitElement, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { BillWithDetails, QuoteWithDetails } from '@guna-yes/billcraft-core';
import {
  BillcraftClient,
  type PublicBusinessInfo,
} from '../client/billcraft-client.js';
import {
  emitPdfOrDownload,
  generateDocumentPdf,
  generateUpiQrDataUrl,
} from '../pdf/document-pdf.js';
import { statusLabel } from './status-label.js';
import { billcraftStyles } from './styles.js';

@customElement('billcraft-public-view')
export class BillcraftPublicView extends LitElement {
  static styles = billcraftStyles;

  @property({ type: String, attribute: 'api-url' }) apiUrl = '';
  @property({ type: String }) kind: 'quote' | 'bill' = 'quote';
  @property({ type: String }) token = '';

  @state() private loading = false;
  @state() private error = '';
  @state() private doc: QuoteWithDetails | BillWithDetails | null = null;
  @state() private business: PublicBusinessInfo | null = null;
  @state() private qrDataUrl = '';
  @state() private busy = false;

  updated(changed: Map<string, unknown>) {
    if (
      (changed.has('apiUrl') || changed.has('kind') || changed.has('token')) &&
      this.apiUrl &&
      this.token
    ) {
      void this.load();
    }
  }

  async load() {
    this.loading = true;
    this.error = '';
    this.qrDataUrl = '';
    try {
      const client = new BillcraftClient({ baseUrl: this.apiUrl });
      if (this.kind === 'quote') {
        const res = await client.getPublicQuote(this.token);
        this.doc = res.quote;
        this.business = res.business;
        if (res.upiUri) {
          this.qrDataUrl = await generateUpiQrDataUrl(res.upiUri);
        }
      } else {
        const res = await client.getPublicBill(this.token);
        this.doc = res.bill;
        this.business = res.business;
        if (res.upiUri) {
          this.qrDataUrl = await generateUpiQrDataUrl(res.upiUri);
        }
      }
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to load document';
    } finally {
      this.loading = false;
    }
  }

  private async acceptQuote() {
    if (this.kind !== 'quote' || !this.token) return;
    this.busy = true;
    this.error = '';
    try {
      const client = new BillcraftClient({ baseUrl: this.apiUrl });
      this.doc = await client.acceptPublicQuote(this.token);
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Failed to accept quote';
    } finally {
      this.busy = false;
    }
  }

  private async downloadPdf() {
    if (!this.doc || !this.business) return;
    this.busy = true;
    try {
      const blob = await generateDocumentPdf({
        kind: this.kind,
        doc: this.doc,
        business: this.business,
      });
      const num =
        this.kind === 'quote'
          ? (this.doc as QuoteWithDetails).quoteNumber
          : ((this.doc as BillWithDetails).billNumber ?? 'DRAFT');
      await emitPdfOrDownload(this, {
        blob,
        filename: `${num}.pdf`,
        title: num,
        kind: this.kind,
      });
    } finally {
      this.busy = false;
    }
  }

  render() {
    if (this.loading) {
      return html`<div class="shell"><div class="card">Loading...</div></div>`;
    }
    if (this.error) {
      return html`<div class="shell">
        <div class="alert error">${this.error}</div>
      </div>`;
    }
    if (!this.doc || !this.business) {
      return html`<div class="shell"><div class="card">No document</div></div>`;
    }

    const doc = this.doc;
    const biz = this.business;
    const cur = biz.currency || 'INR';
    const layout = biz.layoutConfig ?? {
      quoteTemplate: 'classic',
      billTemplate: 'classic',
      accentColor: '#2563eb',
      showLogo: true,
      showTaxColumn: true,
      showUpiQr: true,
      showBankDetails: true,
      showPaymentHistory: true,
      showSignature: true,
    };
    const template =
      this.kind === 'quote' ? layout.quoteTemplate : layout.billTemplate;
    const docNum =
      this.kind === 'quote'
        ? (doc as QuoteWithDetails).quoteNumber
        : ((doc as BillWithDetails).billNumber ?? 'DRAFT');
    const canAccept =
      this.kind === 'quote' &&
      (doc.status === 'draft' || doc.status === 'sent');

    const headerStyle =
      template === 'modern'
        ? `background:${layout.accentColor};color:#fff;border-color:${layout.accentColor}`
        : template === 'compact'
          ? 'text-align:center'
          : '';

    return html`
      <div class="shell" style="--bc-primary:${layout.accentColor}">
        <div class="card" style=${headerStyle}>
          <div
            class=${template === 'compact' ? '' : 'between'}
            style="align-items:center"
          >
            <div class=${template === 'compact' ? '' : 'row'} style="gap:12px">
              ${layout.showLogo && biz.logoUrl
                ? html`<img
                    src=${biz.logoUrl}
                    alt="Logo"
                    style="width:48px;height:48px;object-fit:contain;border-radius:8px;background:#fff;padding:3px"
                  />`
                : ''}
              <div>
                <h2 style="margin:0">${biz.businessName}</h2>
                <div
                  class="muted"
                  style=${template === 'modern' ? 'color:rgba(255,255,255,0.85)' : ''}
                >
                  ${biz.businessAddress}
                </div>
                <div
                  class="muted"
                  style=${template === 'modern' ? 'color:rgba(255,255,255,0.85)' : ''}
                >
                  ${biz.businessPhone}
                  ${biz.businessTaxId ? ` | Tax ID: ${biz.businessTaxId}` : ''}
                </div>
              </div>
            </div>
            <div style=${template === 'compact' ? 'margin-top:8px' : 'text-align:right'}>
              <div><strong>${this.kind === 'quote' ? 'QUOTATION' : 'INVOICE'}</strong></div>
              <div>${docNum}</div>
              <div><span class="badge ${doc.status}">${statusLabel(doc.status)}</span></div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="between" style="margin-bottom:10px">
            <div>
              <div class="kpi-label">Customer</div>
              <div><strong>${doc.customerSnapshot.name}</strong></div>
              <div class="muted">${doc.customerSnapshot.phone ?? ''}</div>
            </div>
            <div class="row">
              ${canAccept
                ? html`<button
                    class="success"
                    ?disabled=${this.busy}
                    @click=${this.acceptQuote}
                  >
                    Accept Quote
                  </button>`
                : ''}
              <button
                class="primary"
                ?disabled=${this.busy}
                @click=${this.downloadPdf}
              >
                Download / Share PDF
              </button>
            </div>
          </div>

          <table class="r-table">
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Qty</th>
                <th class="num">Price</th>
                ${layout.showTaxColumn ? html`<th class="num">Tax</th>` : ''}
                <th class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              ${doc.items.map(
                (item) => html`
                  <tr>
                    <td data-label="Item">${item.name}</td>
                    <td class="num" data-label="Qty">${item.qty} ${item.unit}</td>
                    <td class="num" data-label="Price">${cur} ${item.unitPrice.toFixed(2)}</td>
                    ${layout.showTaxColumn
                      ? html`<td class="num" data-label="Tax">${item.taxRate}%</td>`
                      : ''}
                    <td class="num" data-label="Total">${cur} ${item.lineTotal.toFixed(2)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          <div style="margin-top:12px; text-align:right">
            <div>Subtotal: ${cur} ${doc.subtotal.toFixed(2)}</div>
            ${doc.discounts && doc.discounts.length > 0
              ? doc.discounts.map(
                  (d) => html`<div>
                    ${d.label}${d.type === 'percent' ? ` (${d.value}%)` : ''}: - ${cur}
                    ${d.amount.toFixed(2)}
                  </div>`,
                )
              : doc.discountAmount > 0
                ? html`<div>Discount: - ${cur} ${doc.discountAmount.toFixed(2)}</div>`
                : ''}
            <div>Tax: ${cur} ${doc.taxAmount.toFixed(2)}</div>
            <div><strong>Total: ${cur} ${doc.totalAmount.toFixed(2)}</strong></div>
            <div>Paid: ${cur} ${doc.paymentBreakdown.totalPaid.toFixed(2)}</div>
            <div>
              <strong>Balance Due: ${cur} ${doc.paymentBreakdown.balanceDue.toFixed(2)}</strong>
            </div>
          </div>
        </div>

        ${layout.showUpiQr && this.qrDataUrl
          ? html`
              <div class="card">
                <div class="qr-box">
                  <img src=${this.qrDataUrl} alt="UPI QR" />
                  <div>
                    <div><strong>Pay via UPI</strong></div>
                    <div class="muted">UPI ID: ${biz.upiId}</div>
                    <div>
                      Amount: <strong>${cur} ${doc.paymentBreakdown.balanceDue.toFixed(2)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            `
          : ''}

        ${layout.showBankDetails && biz.bankDetails?.accountNumber
          ? html`
              <div class="card">
                <h3>Bank Details</h3>
                <div class="muted">
                  ${[
                    biz.bankDetails.bankName,
                    biz.bankDetails.accountHolder,
                    `A/C: ${biz.bankDetails.accountNumber}`,
                    biz.bankDetails.ifsc ? `IFSC: ${biz.bankDetails.ifsc}` : '',
                    biz.bankDetails.branch,
                  ]
                    .filter(Boolean)
                    .join('  •  ')}
                </div>
              </div>
            `
          : ''}

        ${layout.showPaymentHistory && doc.paymentBreakdown.payments.length > 0
          ? html`
              <div class="card">
                <h3>Payment History</h3>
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
                    ${doc.paymentBreakdown.payments.map(
                      (p) => html`
                        <tr>
                          <td data-label="Date">${p.paidAt.slice(0, 10)}</td>
                          <td data-label="Type">${p.isTokenAdvance ? 'Token' : 'Bill'}</td>
                          <td data-label="Method">${p.paymentMethod ?? '-'}</td>
                          <td data-label="Ref">${p.transactionRef || '-'}</td>
                          <td class="num" data-label="Amount">${cur} ${p.amount.toFixed(2)}</td>
                        </tr>
                      `,
                    )}
                  </tbody>
                </table>
              </div>
            `
          : ''}

        ${(this.kind === 'quote'
          ? biz.quoteTermsAndConditions || biz.termsAndConditions
          : biz.billTermsAndConditions || biz.termsAndConditions)
          ? html`
              <div class="card">
                <h3>Terms & Conditions</h3>
                <div class="muted" style="white-space:pre-line">
                  ${this.kind === 'quote'
                    ? biz.quoteTermsAndConditions || biz.termsAndConditions
                    : biz.billTermsAndConditions || biz.termsAndConditions}
                </div>
              </div>
            `
          : ''}

        ${layout.showSignature && (biz.ownerName || biz.ownerSignatureUrl)
          ? html`
              <div class="card" style="text-align:right">
                ${biz.ownerSignatureUrl
                  ? html`<img
                      src=${biz.ownerSignatureUrl}
                      alt="Authorized Signature"
                      style="max-width:180px;max-height:64px;object-fit:contain;display:block;margin-left:auto"
                    />`
                  : ''}
                ${biz.ownerName
                  ? html`<div style="font-weight:600;margin-top:6px">
                      ${biz.ownerName}
                    </div>`
                  : ''}
                <div class="muted">Authorized Signatory</div>
              </div>
            `
          : ''}
      </div>
    `;
  }
}
