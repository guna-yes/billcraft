import { LitElement, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  buildUpiUri,
  buildWhatsAppUrl,
  formatCurrency,
  formatDisplayDate,
  roundMoney,
  toWhatsAppNumber,
  type BillWithDetails,
  type QuoteWithDetails,
} from '@guna-yes/billcraft-core';
import {
  BillcraftApiError,
  BillcraftClient,
  type PublicBusinessInfo,
} from '../client/billcraft-client.js';
import { generateUpiQrDataUrl } from '../pdf/upi-qr.js';
import { readableOnWhite, textOn } from '../pdf/colors.js';
import { customerStatusLabel } from './status-label.js';
import { billcraftStyles } from './styles.js';
import { renderTotals } from './totals.js';

type Answer = 'accept' | 'decline';

/** The page a customer opens from a shared link: view, PDF, accept or decline, and pay. */
@customElement('billcraft-public-view')
export class BillcraftPublicView extends LitElement {
  static styles = billcraftStyles;

  @property({ type: String, attribute: 'api-url' }) apiUrl = '';
  @property({ type: String }) kind: 'quote' | 'bill' = 'quote';
  @property({ type: String }) token = '';

  @state() private loading = false;
  @state() private loadError = '';
  @state() private actionError = '';
  @state() private doc: QuoteWithDetails | BillWithDetails | null = null;
  @state() private business: PublicBusinessInfo | null = null;
  @state() private qrDataUrl = '';
  @state() private payAmount = 0;
  @state() private busy: Answer | 'pdf' | '' = '';
  @state() private answering: Answer | null = null;
  @state() private answerName = '';
  @state() private declineReason = '';

  updated(changed: Map<string, unknown>) {
    if (
      (changed.has('apiUrl') || changed.has('kind') || changed.has('token')) &&
      this.apiUrl &&
      this.token
    ) {
      void this.load();
    }
    if (changed.has('answering') && this.answering) {
      this.renderRoot
        .querySelector<HTMLElement>('.modal-card input, .modal-card textarea')
        ?.focus();
    }
  }

  private getClient(): BillcraftClient {
    return new BillcraftClient({ baseUrl: this.apiUrl });
  }

  async load() {
    this.loading = !this.doc;
    this.loadError = '';
    try {
      const client = this.getClient();
      if (this.kind === 'quote') {
        const res = await client.getPublicQuote(this.token);
        this.business = res.business;
        this.showDocument(res.quote);
      } else {
        const res = await client.getPublicBill(this.token);
        this.business = res.business;
        this.showDocument(res.bill);
      }
    } catch (e) {
      this.loadError =
        e instanceof BillcraftApiError && e.status === 404
          ? 'This link does not work. Please ask the business to send it again.'
          : 'Could not load this page. Check your internet connection and try again.';
    } finally {
      this.loading = false;
    }
  }

  private showDocument(doc: QuoteWithDetails | BillWithDetails) {
    this.doc = doc;
    this.payAmount = doc.paymentBreakdown.balanceDue;
    void this.refreshQr();
  }

  /** UPI link for the amount the customer chose, or null when there is nothing to pay. */
  private get upiUri(): string | null {
    const { doc, business: biz } = this;
    if (!doc || !biz?.upiId || biz.layoutConfig?.showUpiQr === false) return null;
    const { balanceDue } = doc.paymentBreakdown;
    if (balanceDue <= 0 || doc.status === 'void') return null;
    // A quote is paid only after the customer has agreed to it
    if (this.kind === 'quote' && doc.status !== 'accepted') return null;
    if (!(this.payAmount > 0) || this.payAmount > balanceDue) return null;
    return buildUpiUri({
      upiId: biz.upiId,
      payeeName: biz.upiPayeeName || biz.businessName,
      amount: this.payAmount,
      note: this.docNumber,
      currency: biz.currency,
    });
  }

  private async refreshQr() {
    const uri = this.upiUri;
    const image = uri ? await generateUpiQrDataUrl(uri) : '';
    if (uri === this.upiUri) this.qrDataUrl = image;
  }

  private get docNumber(): string {
    if (!this.doc) return '';
    return this.kind === 'quote'
      ? (this.doc as QuoteWithDetails).quoteNumber
      : ((this.doc as BillWithDetails).billNumber ?? 'DRAFT');
  }

  private get isExpired(): boolean {
    if (this.kind !== 'quote' || !this.doc) return false;
    const quote = this.doc as QuoteWithDetails;
    if (quote.status === 'expired') return true;
    if (!quote.validUntil) return false;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(quote.validUntil)
      ? `${quote.validUntil}T23:59:59.999Z`
      : quote.validUntil;
    return end < new Date().toISOString();
  }

  private get canAnswer(): boolean {
    return (
      this.kind === 'quote' &&
      (this.doc?.status === 'draft' || this.doc?.status === 'sent') &&
      !this.isExpired
    );
  }

  private startAnswer(answer: Answer) {
    this.actionError = '';
    this.answerName ||= this.doc?.customerSnapshot.name ?? '';
    this.answering = answer;
  }

  private async submitAnswer(e: Event) {
    e.preventDefault();
    const answer = this.answering;
    if (!answer || !this.doc || this.busy) return;
    if (answer === 'accept' && !this.answerName.trim()) {
      this.actionError = 'Please enter your name.';
      return;
    }
    this.busy = answer;
    this.actionError = '';
    try {
      const client = this.getClient();
      const name = this.answerName.trim();
      const version = this.doc.updatedAt;
      this.showDocument(
        answer === 'accept'
          ? await client.acceptPublicQuote(this.token, { name, version })
          : await client.declinePublicQuote(this.token, {
              name,
              version,
              reason: this.declineReason.trim(),
            }),
      );
      this.answering = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof BillcraftApiError && err.status === 409) {
        // Edited, expired or already answered since the page was opened: show the latest
        this.answering = null;
        await this.load();
        this.actionError =
          err.code === 'CONFLICT'
            ? 'This quotation was just updated. Please check it again before you answer.'
            : '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        this.actionError = 'Could not send your answer. Please try again.';
      }
    } finally {
      this.busy = '';
    }
  }

  private async downloadPdf() {
    if (!this.doc || !this.business || this.busy) return;
    this.busy = 'pdf';
    this.actionError = '';
    try {
      // Loaded on demand so the page itself opens fast on mobile data
      const { emitPdfOrDownload, generateDocumentPdf } = await import(
        '../pdf/document-pdf.js'
      );
      const blob = await generateDocumentPdf({
        kind: this.kind,
        doc: this.doc,
        business: this.business,
      });
      await emitPdfOrDownload(this, {
        blob,
        filename: `${this.docNumber}.pdf`,
        title: this.docNumber,
        kind: this.kind,
      });
    } catch (err) {
      console.error('Billcraft: PDF failed', err);
      this.actionError = 'Could not create the PDF. Please try again.';
    } finally {
      this.busy = '';
    }
  }

  private renderContact() {
    const phone = this.business?.businessPhone.trim();
    if (!phone) return '';
    const whatsapp = toWhatsAppNumber(phone, this.business?.currency);
    return html`<div class="row" style="margin-top:10px">
      <a class="btn" href="tel:${phone.replace(/[^\d+]/g, '')}">Call ${phone}</a>
      ${whatsapp
        ? html`<a
            class="btn"
            href=${buildWhatsAppUrl(whatsapp, `Hello, about ${this.docNumber}: `)}
            target="_blank"
            rel="noopener"
            >WhatsApp</a
          >`
        : ''}
    </div>`;
  }

  /** One sentence at the top telling the customer where things stand. */
  private renderStatusMessage() {
    if (this.kind !== 'quote' || !this.doc) return '';
    const quote = this.doc as QuoteWithDetails;
    const answer = quote.customerResponse;
    const money = (v: number) => formatCurrency(v, this.business?.currency);

    if (quote.status === 'accepted') {
      return html`<div class="alert ok" role="status">
        <strong>
          ${answer?.type === 'accepted' && !quote.revisedAfterResponse
            ? `Accepted${answer.name ? ` by ${answer.name}` : ''} on ${formatDisplayDate(answer.respondedAt)}.`
            : 'This quotation is accepted.'}
        </strong>
        ${this.business?.businessName} will contact you about the next step.
      </div>`;
    }
    if (quote.status === 'rejected') {
      return html`<div class="alert warn" role="status">
        <strong>
          ${answer?.type === 'declined'
            ? `You declined this quotation on ${formatDisplayDate(answer.respondedAt)}.`
            : 'This quotation was declined.'}
        </strong>
        Changed your mind, or want a different price? Contact
        ${this.business?.businessName}.
        ${this.renderContact()}
      </div>`;
    }
    if (quote.status === 'converted') {
      return html`<div class="alert ok" role="status">
        A bill has been made for this quotation.
      </div>`;
    }
    if (this.isExpired) {
      return html`<div class="alert warn" role="status">
        <strong>
          This quotation
          ${quote.validUntil
            ? `expired on ${formatDisplayDate(quote.validUntil)}`
            : 'has expired'}.
        </strong>
        Contact ${this.business?.businessName} for a new one.
        ${this.renderContact()}
      </div>`;
    }
    if (quote.revisedAfterResponse) {
      return html`<div class="alert warn" role="status">
        <strong>This quotation has changed since you answered.</strong>
        ${answer?.type === 'accepted'
          ? `You accepted ${money(answer.totalAmount)} on ${formatDisplayDate(answer.respondedAt)}. The total is now ${money(quote.totalAmount)}.`
          : ''}
        Please check it and answer again.
      </div>`;
    }
    return '';
  }

  private renderAnswerBar() {
    if (!this.canAnswer) return '';
    return html`<div class="answer-bar">
      <button class="danger-soft" @click=${() => this.startAnswer('decline')}>
        Decline
      </button>
      <button class="success" @click=${() => this.startAnswer('accept')}>
        Accept quotation
      </button>
    </div>`;
  }

  private renderAnswerDialog() {
    const answer = this.answering;
    if (!answer || !this.doc) return '';
    const accepting = answer === 'accept';
    const total = formatCurrency(this.doc.totalAmount, this.business?.currency);
    const close = () => {
      if (!this.busy) this.answering = null;
    };
    return html`<div
      class="modal-backdrop"
      @click=${(e: Event) => e.target === e.currentTarget && close()}
      @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && close()}
    >
      <form
        class="modal-card narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="answer-title"
        @submit=${this.submitAnswer}
      >
        <h3 id="answer-title">
          ${accepting ? `Accept ${this.docNumber} for ${total}?` : `Decline ${this.docNumber}?`}
        </h3>
        ${this.actionError
          ? html`<div class="alert error" role="alert">${this.actionError}</div>`
          : ''}
        ${accepting
          ? html`<label class="field">
              Your name
              <input
                autocomplete="name"
                maxlength="120"
                required
                .value=${this.answerName}
                @input=${(e: Event) =>
                  (this.answerName = (e.target as HTMLInputElement).value)}
              />
            </label>`
          : html`<label class="field">
              Reason (optional)
              <textarea
                rows="3"
                maxlength="500"
                placeholder="For example: price is too high"
                .value=${this.declineReason}
                @input=${(e: Event) =>
                  (this.declineReason = (e.target as HTMLTextAreaElement).value)}
              ></textarea>
            </label>`}
        <div class="dialog-actions">
          <button type="button" ?disabled=${!!this.busy} @click=${close}>Cancel</button>
          <button
            type="submit"
            class=${accepting ? 'success' : 'danger'}
            ?disabled=${!!this.busy}
          >
            ${this.busy ? 'Sending…' : accepting ? 'Accept' : 'Decline'}
          </button>
        </div>
      </form>
    </div>`;
  }

  private renderPay() {
    const { doc, business: biz } = this;
    if (!doc || !biz?.upiId || biz.layoutConfig?.showUpiQr === false) return '';
    const { balanceDue } = doc.paymentBreakdown;
    if (balanceDue <= 0 || doc.status === 'void') return '';
    if (this.kind === 'quote' && doc.status !== 'accepted') return '';
    const uri = this.upiUri;

    return html`<div class="card">
      <h3>Pay with UPI</h3>
      <label class="field" style="max-width:240px">
        Amount (up to ${formatCurrency(balanceDue, biz.currency)})
        <input
          type="number"
          inputmode="decimal"
          min="1"
          max=${balanceDue}
          step="any"
          .value=${String(this.payAmount || '')}
          @input=${(e: Event) => {
            this.payAmount = roundMoney(Number((e.target as HTMLInputElement).value));
            void this.refreshQr();
          }}
        />
      </label>
      ${uri
        ? html`<a class="btn primary touch-only pay-button" href=${uri}>
              Pay ${formatCurrency(this.payAmount, biz.currency)} with a UPI app
            </a>
            ${this.qrDataUrl
              ? html`<div class="qr-box" style="margin-top:12px">
                  <img src=${this.qrDataUrl} alt="UPI QR code" />
                  <div>
                    <div><strong>Or scan with any UPI app</strong></div>
                    <div class="muted">UPI ID: ${biz.upiId}</div>
                  </div>
                </div>`
              : ''}`
        : html`<div class="muted" style="margin-top:8px">
            Enter an amount between 1 and ${formatCurrency(balanceDue, biz.currency)}.
          </div>`}
      <div class="muted" style="margin-top:10px">
        Your payment shows here once ${biz.businessName} confirms it.
      </div>
    </div>`;
  }

  render() {
    if (this.loadError && !this.doc) {
      return html`<div class="shell">
        <div class="alert error" role="alert">${this.loadError}</div>
        <button @click=${() => this.load()}>Try again</button>
      </div>`;
    }
    if (this.loading || !this.doc || !this.business) {
      return html`<div class="shell"><div class="card">Loading…</div></div>`;
    }

    const doc = this.doc;
    const biz = this.business;
    const money = (value: number) => formatCurrency(value, biz.currency);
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
    const validUntil =
      this.kind === 'quote' ? (doc as QuoteWithDetails).validUntil : null;
    const shownStatus =
      this.isExpired && (doc.status === 'draft' || doc.status === 'sent')
        ? 'expired'
        : doc.status;
    const filled = template === 'modern' || template === 'bold' || template === 'sidebar';
    const centered = template === 'compact' || template === 'elegant';
    const onAccent = textOn(layout.accentColor);
    const mutedStyle = filled ? `color:${onAccent};opacity:0.85` : '';

    const headerStyle =
      filled
        ? `background:${layout.accentColor};color:${onAccent};border-color:${layout.accentColor}`
        : `${centered ? 'text-align:center;' : ''}border-top:4px solid ${layout.accentColor}`;

    return html`
      <div
        class="shell customer ${this.canAnswer ? 'has-answer-bar' : ''}"
        style="--bc-primary:${readableOnWhite(layout.accentColor)}"
      >
        ${this.renderStatusMessage()}
        ${this.actionError && !this.answering
          ? html`<div class="alert error" role="alert">${this.actionError}</div>`
          : ''}

        <div class="card" style=${headerStyle}>
          <div
            class=${centered ? '' : 'between'}
            style="align-items:center"
          >
            <div class=${centered ? '' : 'row'} style="gap:12px;flex-wrap:nowrap">
              ${layout.showLogo && biz.logoUrl
                ? html`<img
                    src=${biz.logoUrl}
                    alt=""
                    style="width:48px;height:48px;object-fit:contain;border-radius:8px;background:#fff;padding:3px"
                  />`
                : ''}
              <div>
                <h2 style="margin:0">${biz.businessName}</h2>
                <div class="muted" style=${mutedStyle}>${biz.businessAddress}</div>
                <div class="muted" style=${mutedStyle}>
                  ${[biz.businessPhone, biz.businessTaxId ? `Tax ID: ${biz.businessTaxId}` : '']
                    .filter(Boolean)
                    .join(' | ')}
                </div>
              </div>
            </div>
            <div style=${centered ? 'margin-top:8px' : ''}>
              <div><strong>${this.kind === 'quote' ? 'QUOTATION' : 'INVOICE'} ${this.docNumber}</strong></div>
              <div class="muted" style=${mutedStyle}>
                ${formatDisplayDate(doc.issuedAt)}${validUntil
                  ? ` | Valid until ${formatDisplayDate(validUntil)}`
                  : ''}
              </div>
              <span class="badge ${shownStatus}">
                ${customerStatusLabel(this.kind, shownStatus)}
              </span>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="between" style="margin-bottom:10px">
            <div>
              <div class="kpi-label">For</div>
              <div><strong>${doc.customerSnapshot.name}</strong></div>
              <div class="muted">${doc.customerSnapshot.phone ?? ''}</div>
            </div>
            <button ?disabled=${!!this.busy} @click=${this.downloadPdf}>
              ${this.busy === 'pdf' ? 'Preparing PDF…' : 'Download PDF'}
            </button>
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
                    <td class="cell-title">
                      ${item.name}
                      ${item.description
                        ? html`<div class="muted">${item.description}</div>`
                        : ''}
                    </td>
                    <td class="num" data-label="Qty">${item.qty} ${item.unit}</td>
                    <td class="num" data-label="Price">${money(item.unitPrice)}</td>
                    ${layout.showTaxColumn
                      ? html`<td class="num" data-label="Tax">${item.taxRate}%</td>`
                      : ''}
                    <td class="num" data-label="Total">${money(item.lineTotal)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>

          ${renderTotals(doc, this.kind, money)}
        </div>

        ${this.renderPay()}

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

        ${(this.kind === 'quote'
          ? biz.quoteTermsAndConditions || biz.termsAndConditions
          : biz.billTermsAndConditions || biz.termsAndConditions)
          ? html`
              <div class="card">
                <h3>Terms & Conditions</h3>
                <div class="muted" style="white-space:pre-line">${this.kind === 'quote'
                  ? biz.quoteTermsAndConditions || biz.termsAndConditions
                  : biz.billTermsAndConditions || biz.termsAndConditions}</div>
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
      ${this.renderAnswerBar()} ${this.renderAnswerDialog()}
    `;
  }
}
