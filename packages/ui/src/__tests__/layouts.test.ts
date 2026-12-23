import { deflateSync, crc32 } from 'node:zlib';
import {
  DOCUMENT_LAYOUT_TEMPLATES,
  type DocumentLayoutTemplate,
} from '@guna-yes/billcraft-core';
import { jsPDF } from 'jspdf';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_OPTIONS } from '../components/layout-options.js';
import { DocCanvas, SUPPORTED } from '../pdf/canvas.js';
import { contrast, readableOnWhite, textOn } from '../pdf/colors.js';
import { generateDocumentPdf, renderDocumentPages } from '../pdf/document-pdf.js';
import type { DocumentParams } from '../pdf/document-view.js';

/** A plain white PNG of any shape. */
function png(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const pixels = Buffer.alloc((width * 3 + 1) * height, 255);
  for (let y = 0; y < height; y += 1) pixels[y * (width * 3 + 1)] = 0;
  return `data:image/png;base64,${Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')}`;
}

const NOW = '2026-12-22T10:00:00.000Z';
const item = (name: string, qty = 1, unitPrice = 1000, description = '') => ({
  id: name,
  itemId: null,
  sortOrder: 0,
  name,
  description,
  unit: 'pcs',
  qty,
  unitPrice,
  taxRate: 18,
  lineTotal: qty * unitPrice * 1.18,
  customAttributes: {},
});

interface Options {
  kind?: 'quote' | 'bill';
  items?: ReturnType<typeof item>[];
  paid?: number;
  doc?: object;
  business?: object;
  layout?: object;
}

function sample(template: DocumentLayoutTemplate, options: Options = {}): DocumentParams {
  const { kind = 'bill', items = [item('Teak Sofa', 2, 1000, 'Beige linen')], paid = 0 } = options;
  const subtotal = items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const totalAmount = subtotal * 1.18 - 100;
  return {
    kind,
    doc: {
      id: 'd1',
      customerId: null,
      customerSnapshot: { name: 'Ramesh Traders', phone: '9876543210', address: 'Mysuru' },
      discountAmount: 100,
      discounts: [{ id: 'x', label: 'Festive', type: 'flat', value: 100, amount: 100 }],
      subtotal,
      taxAmount: subtotal * 0.18,
      totalAmount,
      shareToken: 't',
      issuedAt: '2026-12-22',
      notes: 'PRIVATE NOTE',
      customFields: {},
      createdAt: NOW,
      updatedAt: NOW,
      items,
      paymentBreakdown: {
        tokenPaid: paid,
        billPaid: 0,
        totalPaid: paid,
        balanceDue: totalAmount - paid,
        overpaidAmount: 0,
        payments: paid
          ? [
              {
                id: 'p',
                amount: paid,
                paymentMethod: 'upi',
                transactionRef: 'UTR42',
                notes: '',
                isTokenAdvance: true,
                paidAt: '2026-12-22',
                createdAt: NOW,
              },
            ]
          : [],
      },
      ...(kind === 'quote'
        ? {
            quoteNumber: 'QT-0001',
            status: 'sent',
            validUntil: '2099-01-05',
            customerResponse: null,
            revisedAfterResponse: false,
            lowStockWarnings: [],
          }
        : { billNumber: 'INV-0001', status: 'finalized', sourceQuoteId: null, finalizedAt: NOW }),
      ...options.doc,
    } as unknown as DocumentParams['doc'],
    business: {
      businessName: 'Asha Furniture',
      businessAddress: '12 MG Road, Mysuru',
      businessPhone: '9845000000',
      businessTaxId: '29ABCDE1234F1Z5',
      logoUrl: png(20, 10),
      ownerName: 'Asha Rao',
      ownerSignatureUrl: png(30, 10),
      currency: 'INR',
      upiId: 'asha@upi',
      upiPayeeName: 'Asha',
      bankDetails: { bankName: 'SBI', accountNumber: '000123', ifsc: 'SBIN0000123' },
      termsAndConditions: 'Goods once sold will not be taken back.',
      layoutConfig: {
        quoteTemplate: template,
        billTemplate: template,
        accentColor: '#1d4ed8',
        showLogo: true,
        showTaxColumn: true,
        showUpiQr: true,
        showBankDetails: true,
        showPaymentHistory: true,
        showSignature: true,
        ...options.layout,
      },
      ...options.business,
    } as unknown as DocumentParams['business'],
  };
}

/** Everything printed, as one string per page. */
const textOf = (pages: string[]) =>
  pages.map((page) => [...page.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' '));
const allText = async (params: DocumentParams) =>
  textOf(await renderDocumentPages(params)).join(' ');

describe.each(DOCUMENT_LAYOUT_TEMPLATES)('%s layout', (template) => {
  afterEach(() => vi.restoreAllMocks());

  /** Fails when any text, image or box leaves the page. */
  function watchEdges() {
    const outside: string[] = [];
    const text = DocCanvas.prototype.text;
    vi.spyOn(DocCanvas.prototype, 'text').mockImplementation(function (
      this: DocCanvas,
      value,
      x,
      y,
      style,
    ) {
      const w = this.measure(value, style);
      const left = style.align === 'right' ? x - w : style.align === 'center' ? x - w / 2 : x;
      if (left < 14 || left + w > this.width - 14 || y < 10 || y > this.height - 6) {
        outside.push(`${value} at ${Math.round(left)}..${Math.round(left + w)}, ${Math.round(y)}`);
      }
      text.call(this, value, x, y, style);
    });
    const image = DocCanvas.prototype.image;
    vi.spyOn(DocCanvas.prototype, 'image').mockImplementation(function (
      this: DocCanvas,
      url,
      x,
      y,
      w,
      h,
    ) {
      if (x < 0 || y < 0 || x + w > this.width || y + h > this.height) outside.push(`image at ${x},${y}`);
      image.call(this, url, x, y, w, h);
    });
    return outside;
  }

  it('prints everything that matters on a quote and on a bill', async () => {
    const outside = watchEdges();
    const quote = await allText(sample(template, { kind: 'quote' }));
    for (const part of [
      /quotation/i, 'QT-0001', '22 Dec 2026', '5 Jan 2099', 'Asha Furniture', '29ABCDE1234F1Z5',
      'Ramesh Traders', 'Teak Sofa', 'Beige linen', '2 pcs', '₹1,000.00', '₹2,360.00', '18%',
      'Festive', '- ₹100.00', '₹2,260.00', 'asha@upi', '000123', 'Goods once sold', 'Asha Rao',
    ]) {
      expect(quote).toMatch(part);
    }
    // Notes are kept off everything the customer sees
    expect(quote).not.toContain('PRIVATE NOTE');

    const bill = await allText(sample(template, { paid: 260 }));
    for (const part of [/invoice/i, 'INV-0001', '₹260.00', 'UTR42', 'Balance due', '₹2,000.00']) {
      expect(bill).toMatch(part);
    }
    expect(outside).toEqual([]);
  });

  it('keeps long content on the page, in order, with nothing missing', async () => {
    const outside = watchEdges();
    const items = Array.from({ length: 60 }, (_, i) =>
      item(`Row${i + 1} ${i % 9 === 0 ? 'soft-close modular wardrobe panel '.repeat(5) : ''}`, i + 1, 98765.43),
    );
    const pages = textOf(
      await renderDocumentPages(
        sample(template, {
          items,
          paid: 500,
          business: {
            businessName: 'Asha Furniture, Interiors and Modular Kitchen Solutions Private Limited',
            businessAddress: 'Shop 12, Second Floor, Sayyaji Rao Road, Devaraja Mohalla, Mysuru 570001 '.repeat(2),
            upiId: `${'averylongname'.repeat(4)}@okhdfcbank`,
            termsAndConditions: Array.from({ length: 90 }, (_, i) => `Term${i + 1} applies.`).join('\n'),
          },
          doc: { customerSnapshot: { name: 'W'.repeat(200), phone: '9876543210', email: `${'x'.repeat(90)}@example.com` } },
        }),
      ),
    );
    expect(outside).toEqual([]);
    expect(pages.length).toBeGreaterThan(2);
    const whole = pages.join(' ');
    const at = Array.from({ length: 60 }, (_, i) => whole.indexOf(`Row${i + 1} `));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (let i = 1; i <= 90; i += 1) expect(whole).toContain(`Term${i} applies.`);
    pages.forEach((page, i) => expect(page).toContain(`Page ${i + 1} of ${pages.length}`));
    // A signature alone on the last page could belong to anything
    expect(pages[pages.length - 1]).toContain('Term90');
  });

  it('works with almost nothing filled in, and with amounts in thousands of crores', async () => {
    const outside = watchEdges();
    const bare = await allText(
      sample(template, {
        business: {
          businessName: '', businessAddress: '', businessPhone: '', businessTaxId: '', logoUrl: '',
          ownerName: '', ownerSignatureUrl: '', upiId: '', bankDetails: {}, termsAndConditions: '',
          layoutConfig: { quoteTemplate: template, billTemplate: template, accentColor: '#ffffff' },
        },
        doc: { customerSnapshot: { name: 'Walk-in' }, billNumber: null, status: 'draft' },
      }),
    );
    expect(bare).toContain('DRAFT');
    expect(bare).not.toMatch(/undefined|null|NaN/);

    const huge = await allText(sample(template, { items: [item('Township', 999, 98765432.1)] }));
    expect(huge).toContain('₹1,16,42,66,66,568.12');
    expect(outside).toEqual([]);
  });

  it('leaves out each section that is switched off', async () => {
    const off = await allText(
      sample(template, {
        paid: 260,
        layout: {
          showLogo: false, showTaxColumn: false, showUpiQr: false, showBankDetails: false,
          showPaymentHistory: false, showSignature: false,
        },
      }),
    );
    for (const part of ['18%', 'asha@upi', '000123', 'UTR42', 'Asha Rao']) {
      expect(off).not.toContain(part);
    }
    const [page] = await renderDocumentPages(
      sample(template, { layout: { showLogo: false, showUpiQr: false, showSignature: false } }),
    );
    expect(page).not.toContain('<image');
  });

  it('never asks for payment on a cancelled or fully paid bill', async () => {
    const cancelled = await allText(sample(template, { doc: { status: 'void' } }));
    expect(cancelled).toContain('Cancelled');
    expect(cancelled).not.toContain('asha@upi');
    const paid = await allText(sample(template, { paid: 2260, doc: { status: 'paid' } }));
    expect(paid).toContain('₹0.00');
    expect(paid).not.toContain('asha@upi');
  });
});

describe('document drawing', () => {
  it('makes a real PDF with a title', async () => {
    const blob = await generateDocumentPdf(sample('bold'));
    expect(blob.type).toBe('application/pdf');
    expect(await blob.slice(0, 5).text()).toBe('%PDF-');
    expect(blob.size).toBeLessThan(150_000);
  });

  it('falls back to classic for settings saved before, or by a newer version', async () => {
    const old = sample('classic');
    delete old.business.layoutConfig;
    expect(await allText(old)).toContain('INV-0001');
    expect(await renderDocumentPages(sample('hologram' as DocumentLayoutTemplate))).toEqual(
      await renderDocumentPages(sample('classic')),
    );
  });

  it('marks an expired quote, and says nothing about one that is simply open', async () => {
    const open = await allText(sample('classic', { kind: 'quote' }));
    expect(open).not.toMatch(/Open|Sent|Draft/);
    const expired = await allText(
      sample('classic', { kind: 'quote', doc: { validUntil: '2020-01-01' } }),
    );
    expect(expired).toContain('Expired');
  });

  it('treats typed text as text, never as markup', async () => {
    const [page] = await renderDocumentPages(
      sample('classic', {
        items: [item('<img src=x onerror=alert(1)> "A" & \'B\'')],
        business: { businessName: '</text><script>alert(1)</script>' },
      }),
    );
    expect(page).not.toContain('<script');
    expect(page).not.toContain('<img');
    expect(page).toContain('&lt;img src=x');
  });

  it.each([
    'https://example.com/logo.png',
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64," onload="alert(1)',
    'data:image/png;base64,AAAA',
  ])('ignores a logo it cannot embed safely: %s', async (logoUrl) => {
    const [page] = await renderDocumentPages(
      sample('modern', { business: { logoUrl }, layout: { showUpiQr: false, showSignature: false } }),
    );
    expect(page).not.toContain('<image');
    expect(page).toContain('Asha Furniture');
  });

  it('never stretches a logo', () => {
    const canvas = new DocCanvas(new jsPDF({ unit: 'pt', format: 'a4' }));
    expect(canvas.fitImage(png(200, 50), 90, 50)).toEqual({ w: 90, h: 22.5 });
    expect(canvas.fitImage(png(50, 200), 90, 50)).toEqual({ w: 12.5, h: 50 });
  });

  it('survives other scripts, emoji and odd spacing where they cannot be drawn', async () => {
    const params = sample('elegant', {
      items: [item('ಕುರ್ಚಿ 😀\n\t chair')],
      doc: { customerSnapshot: { name: 'रमेश' } },
    });
    expect(await allText(params)).toContain('ಕುರ್ಚಿ 😀 chair');
    expect((await generateDocumentPdf(params)).size).toBeGreaterThan(1000);
  });

  it('has a glyph in every font for every character it claims to support', async () => {
    const characters: number[] = [];
    for (let c = 0x21; c <= 0xffff; c += 1) {
      if (c !== 0xa0 && SUPPORTED.test(String.fromCharCode(c))) characters.push(c);
    }
    expect(characters.length).toBeGreaterThan(280);
    const files = {
      sans: await import('../pdf/fonts/sans.js'),
      bold: await import('../pdf/fonts/bold.js'),
      display: await import('../pdf/fonts/display.js'),
      serif: await import('../pdf/fonts/serif.js'),
    };
    const pdf = new jsPDF();
    for (const [name, file] of Object.entries(files)) {
      pdf.addFileToVFS(`${name}.ttf`, file.default);
      pdf.addFont(`${name}.ttf`, name, 'normal');
      pdf.setFont(name, 'normal');
      const { metadata } = pdf.getFont() as unknown as {
        metadata: { characterToGlyph(code: number): number };
      };
      const missing = characters.filter((c) => !metadata.characterToGlyph(c));
      expect(missing.map((c) => String.fromCodePoint(c)).join(''), name).toBe('');
    }
  });

  it('keeps text readable on any accent colour', () => {
    for (const accent of ['#ffffff', '#000000', '#facc15', '#2563eb', '#a3e635', '#f472b6', '#808080']) {
      expect(contrast(textOn(accent), accent)).toBeGreaterThanOrEqual(3);
      expect(contrast(readableOnWhite(accent), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives every layout its own name', () => {
    const names = DOCUMENT_LAYOUT_TEMPLATES.map((t) => LAYOUT_OPTIONS[t].name);
    expect(new Set(names).size).toBe(DOCUMENT_LAYOUT_TEMPLATES.length);
  });
});
