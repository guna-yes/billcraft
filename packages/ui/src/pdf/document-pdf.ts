import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  buildUpiUri,
  type BillWithDetails,
  type DocumentLayoutConfig,
  type QuoteWithDetails,
} from '@guna-yes/billcraft-core';
import type { PublicBusinessInfo } from '../client/billcraft-client.js';
import { statusLabel } from '../components/status-label.js';

export async function generateUpiQrDataUrl(upiUri: string): Promise<string> {
  return QRCode.toDataURL(upiUri, {
    width: 180,
    margin: 1,
  });
}

function formatMoney(currency: string, value: number): string {
  return `${currency} ${value.toFixed(2)}`;
}

function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return [37, 99, 235];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function tryAddLogo(
  pdf: jsPDF,
  logoUrl: string,
  x: number,
  y: number,
  size: number,
): boolean {
  if (!logoUrl || !logoUrl.startsWith('data:image/')) return false;
  try {
    const format = logoUrl.includes('image/png')
      ? 'PNG'
      : logoUrl.includes('image/webp')
        ? 'WEBP'
        : 'JPEG';
    pdf.addImage(logoUrl, format, x, y, size, size);
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_LAYOUT: DocumentLayoutConfig = {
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

export async function generateDocumentPdf(params: {
  kind: 'quote' | 'bill';
  doc: QuoteWithDetails | BillWithDetails;
  business: PublicBusinessInfo;
}): Promise<Blob> {
  const { kind, doc, business } = params;
  const layout: DocumentLayoutConfig = {
    ...DEFAULT_LAYOUT,
    ...(business.layoutConfig ?? {}),
  };
  const template =
    kind === 'quote' ? layout.quoteTemplate : layout.billTemplate;

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 40;
  const cur = business.currency || 'INR';
  const title = kind === 'quote' ? 'QUOTATION' : 'INVOICE';
  const docNumber =
    kind === 'quote'
      ? (doc as QuoteWithDetails).quoteNumber
      : ((doc as BillWithDetails).billNumber ?? 'DRAFT');
  const [ar, ag, ab] = hexToRgb(layout.accentColor);

  let y = 44;

  // ── Header per Template ─────────────────────────────────────────────
  if (template === 'modern') {
    pdf.setFillColor(ar, ag, ab);
    pdf.rect(0, 0, pageWidth, 92, 'F');

    let textX = margin;
    if (layout.showLogo && tryAddLogo(pdf, business.logoUrl, margin, 18, 52)) {
      textX = margin + 64;
    }

    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text(business.businessName || 'Billcraft', textX, 38);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    const infoLine = [
      business.businessAddress,
      business.businessPhone,
      business.businessTaxId ? `Tax ID: ${business.businessTaxId}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    if (infoLine) pdf.text(infoLine, textX, 55, { maxWidth: 310 });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(`${title} #${docNumber}`, pageWidth - margin, 38, {
      align: 'right',
    });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(
      `Date: ${formatDate(doc.issuedAt)}  |  ${statusLabel(doc.status).toUpperCase()}`,
      pageWidth - margin,
      56,
      { align: 'right' },
    );

    pdf.setTextColor(15, 23, 42);
    y = 116;
  } else if (template === 'compact') {
    if (
      layout.showLogo &&
      tryAddLogo(pdf, business.logoUrl, pageWidth / 2 - 20, 22, 40)
    ) {
      y = 76;
    } else {
      y = 36;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(business.businessName || 'Billcraft', pageWidth / 2, y, {
      align: 'center',
    });
    y += 13;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    const sub = [
      business.businessAddress,
      business.businessPhone,
      business.businessTaxId ? `Tax: ${business.businessTaxId}` : '',
    ]
      .filter(Boolean)
      .join(' • ');
    if (sub) {
      pdf.text(sub, pageWidth / 2, y, { align: 'center' });
      y += 12;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(
      `${title} ${docNumber}   |   ${formatDate(doc.issuedAt)}   |   ${statusLabel(doc.status).toUpperCase()}`,
      pageWidth / 2,
      y,
      { align: 'center' },
    );
    y += 12;
    pdf.setDrawColor(200);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 14;
  } else {
    // Classic
    let textX = margin;
    if (layout.showLogo && tryAddLogo(pdf, business.logoUrl, margin, 30, 48)) {
      textX = margin + 58;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text(business.businessName || 'Billcraft', textX, y);

    pdf.setTextColor(ar, ag, ab);
    pdf.setFontSize(14);
    pdf.text(title, pageWidth - margin, y, { align: 'right' });
    pdf.setTextColor(15, 23, 42);

    y += 15;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    if (business.businessAddress) {
      pdf.text(business.businessAddress, textX, y);
      y += 12;
    }
    const contactParts = [
      business.businessPhone ? `Ph: ${business.businessPhone}` : '',
      business.businessTaxId ? `Tax ID: ${business.businessTaxId}` : '',
    ].filter(Boolean);
    if (contactParts.length > 0) {
      pdf.text(contactParts.join('  |  '), textX, y);
    }

    pdf.text(`No: ${docNumber}`, pageWidth - margin, 59, { align: 'right' });
    pdf.text(`Date: ${formatDate(doc.issuedAt)}`, pageWidth - margin, 71, {
      align: 'right',
    });
    pdf.text(`Status: ${statusLabel(doc.status).toUpperCase()}`, pageWidth - margin, 83, {
      align: 'right',
    });

    y = Math.max(y + 18, 98);
    pdf.setDrawColor(210);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 16;
  }

  // ── Customer Block ──────────────────────────────────────────────────
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text(
    template === 'compact'
      ? `Customer: ${doc.customerSnapshot.name}${doc.customerSnapshot.phone ? ` (${doc.customerSnapshot.phone})` : ''}`
      : 'Bill To:',
    margin,
    y,
  );
  if (template !== 'compact') {
    y += 13;
    pdf.setFont('helvetica', 'normal');
    pdf.text(doc.customerSnapshot.name, margin, y);
    y += 12;
    const custMeta = [
      doc.customerSnapshot.phone,
      doc.customerSnapshot.email,
      doc.customerSnapshot.taxId ? `Tax ID: ${doc.customerSnapshot.taxId}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    if (custMeta) {
      pdf.text(custMeta, margin, y);
      y += 12;
    }
    if (doc.customerSnapshot.address) {
      pdf.text(doc.customerSnapshot.address, margin, y);
      y += 12;
    }
    y += 8;
  } else {
    y += 14;
  }

  // ── Items Table ─────────────────────────────────────────────────────
  if (template === 'compact') {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    for (const item of doc.items) {
      if (y > 740) {
        pdf.addPage();
        y = 40;
      }
      const taxText =
        layout.showTaxColumn && item.taxRate > 0 ? ` + ${item.taxRate}%` : '';
      pdf.text(
        `${item.name} (${item.qty} ${item.unit} × ${item.unitPrice.toFixed(2)}${taxText})`,
        margin,
        y,
      );
      pdf.text(item.lineTotal.toFixed(2), pageWidth - margin, y, {
        align: 'right',
      });
      y += 13;
    }
    y += 6;
    pdf.line(margin, y, pageWidth - margin, y);
    y += 14;
  } else {
    pdf.setFillColor(
      template === 'modern' ? ar : 244,
      template === 'modern' ? ag : 246,
      template === 'modern' ? ab : 248,
    );
    pdf.rect(margin, y, pageWidth - margin * 2, 20, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    if (template === 'modern') pdf.setTextColor(255, 255, 255);
    pdf.text('Item', margin + 6, y + 13);
    pdf.text('Qty', 310, y + 13, { align: 'right' });
    pdf.text('Price', 390, y + 13, { align: 'right' });
    if (layout.showTaxColumn) {
      pdf.text('Tax%', 450, y + 13, { align: 'right' });
    }
    pdf.text('Total', pageWidth - margin - 6, y + 13, { align: 'right' });
    pdf.setTextColor(15, 23, 42);
    y += 26;

    pdf.setFont('helvetica', 'normal');
    doc.items.forEach((item, idx) => {
      if (y > 720) {
        pdf.addPage();
        y = 44;
      }
      if (template === 'modern' && idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, y - 11, pageWidth - margin * 2, 16, 'F');
      }
      pdf.text(item.name.slice(0, 42), margin + 6, y);
      pdf.text(`${item.qty} ${item.unit}`, 310, y, { align: 'right' });
      pdf.text(item.unitPrice.toFixed(2), 390, y, { align: 'right' });
      if (layout.showTaxColumn) {
        pdf.text(`${item.taxRate}%`, 450, y, { align: 'right' });
      }
      pdf.text(item.lineTotal.toFixed(2), pageWidth - margin - 6, y, {
        align: 'right',
      });
      y += 16;
    });

    y += 8;
    pdf.setDrawColor(210);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 16;
  }

  // ── Totals ──────────────────────────────────────────────────────────
  const totalsX = pageWidth - margin - 6;
  const labelX = pageWidth - margin - 130;

  const drawTotalRow = (label: string, val: string, bold = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(template === 'compact' ? 8.5 : 9);
    pdf.text(label, labelX, y);
    pdf.text(val, totalsX, y, { align: 'right' });
    y += template === 'compact' ? 12 : 14;
  };

  drawTotalRow('Subtotal:', formatMoney(cur, doc.subtotal));
  if (doc.discounts && doc.discounts.length > 0) {
    for (const d of doc.discounts) {
      const suffix = d.type === 'percent' ? ` (${d.value}%)` : '';
      drawTotalRow(
        `${d.label}${suffix}:`,
        `- ${formatMoney(cur, d.amount)}`,
      );
    }
  } else if (doc.discountAmount > 0) {
    drawTotalRow('Discount:', `- ${formatMoney(cur, doc.discountAmount)}`);
  }
  drawTotalRow('Tax:', formatMoney(cur, doc.taxAmount));
  drawTotalRow('Total:', formatMoney(cur, doc.totalAmount), true);
  if (doc.paymentBreakdown.tokenPaid > 0) {
    drawTotalRow('Token Paid:', formatMoney(cur, doc.paymentBreakdown.tokenPaid));
  }
  if (doc.paymentBreakdown.billPaid > 0) {
    drawTotalRow('Bill Paid:', formatMoney(cur, doc.paymentBreakdown.billPaid));
  }
  drawTotalRow('Balance Due:', formatMoney(cur, doc.paymentBreakdown.balanceDue), true);

  // ── Payment History ─────────────────────────────────────────────────
  if (layout.showPaymentHistory && doc.paymentBreakdown.payments.length > 0) {
    y += 8;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text('Payment History', margin, y);
    y += 13;
    pdf.setFont('helvetica', 'normal');
    for (const p of doc.paymentBreakdown.payments) {
      const kindLabel = p.isTokenAdvance ? 'Token' : 'Bill';
      const methodLabel = p.paymentMethod ? p.paymentMethod.toUpperCase() : '-';
      const refLabel = p.transactionRef ? ` (${p.transactionRef})` : '';
      pdf.text(
        `${formatDate(p.paidAt)}  |  ${kindLabel}  |  ${methodLabel}${refLabel}`,
        margin,
        y,
      );
      pdf.text(formatMoney(cur, p.amount), totalsX, y, { align: 'right' });
      y += 12;
    }
  }

  // ── UPI QR + Bank Details ───────────────────────────────────────────
  if (
    layout.showUpiQr &&
    business.upiId &&
    doc.status !== 'void' &&
    doc.paymentBreakdown.balanceDue > 0
  ) {
    const upiUri = buildUpiUri({
      upiId: business.upiId,
      payeeName: business.upiPayeeName || business.businessName,
      amount: doc.paymentBreakdown.balanceDue,
      note: docNumber,
      currency: cur,
    });
    const qrDataUrl = await generateUpiQrDataUrl(upiUri);
    const qrSize = template === 'compact' ? 68 : 84;
    const qrY = Math.min(y + 10, 690);
    pdf.addImage(qrDataUrl, 'PNG', margin, qrY, qrSize, qrSize);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text('Scan to Pay via UPI', margin + qrSize + 10, qrY + 16);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`UPI ID: ${business.upiId}`, margin + qrSize + 10, qrY + 30);
    pdf.text(
      `Amount: ${formatMoney(cur, doc.paymentBreakdown.balanceDue)}`,
      margin + qrSize + 10,
      qrY + 44,
    );
    y = qrY + qrSize + 12;
  }

  if (layout.showBankDetails && business.bankDetails?.accountNumber) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.text('Bank Details:', margin, y);
    y += 11;
    pdf.setFont('helvetica', 'normal');
    const bankLine = [
      business.bankDetails.bankName,
      `A/C: ${business.bankDetails.accountNumber}`,
      business.bankDetails.ifsc ? `IFSC: ${business.bankDetails.ifsc}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    pdf.text(bankLine, margin, y);
    y += 12;
  }

  const termsText =
    kind === 'quote'
      ? business.quoteTermsAndConditions || business.termsAndConditions
      : business.billTermsAndConditions || business.termsAndConditions;

  if (termsText) {
    y += 8;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text('Terms & Conditions:', margin, y);
    y += 11;
    pdf.setFont('helvetica', 'normal');
    pdf.text(termsText, margin, y, {
      maxWidth: pageWidth - margin * 2,
    });
    y += 26;
  }

  if (layout.showSignature && (business.ownerName || business.ownerSignatureUrl)) {
    const sigY = Math.min(Math.max(y + 16, 680), 740);
    const sigX = pageWidth - margin - 110;
    if (business.ownerSignatureUrl) {
      try {
        const fmt = business.ownerSignatureUrl.includes('image/png')
          ? 'PNG'
          : business.ownerSignatureUrl.includes('image/webp')
            ? 'WEBP'
            : 'JPEG';
        pdf.addImage(business.ownerSignatureUrl, fmt, sigX + 10, sigY - 38, 90, 34);
      } catch {
        // Ignore invalid signature image
      }
    }
    pdf.setDrawColor(160);
    pdf.line(sigX, sigY, pageWidth - margin, sigY);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    if (business.ownerName) {
      pdf.text(business.ownerName, pageWidth - margin, sigY + 12, {
        align: 'right',
      });
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.text('Authorized Signatory', pageWidth - margin, sigY + (business.ownerName ? 22 : 12), {
      align: 'right',
    });
  }

  return pdf.output('blob');
}

export interface BillcraftPdfEventDetail {
  blob: Blob;
  filename: string;
  title: string;
  kind?: 'quote' | 'bill';
}

export async function emitPdfOrDownload(
  host: EventTarget,
  detail: {
    blob: Blob;
    filename: string;
    title?: string;
    kind?: 'quote' | 'bill';
  },
): Promise<void> {
  const resolvedTitle = detail.title ?? detail.filename;
  const event = new CustomEvent<BillcraftPdfEventDetail>('billcraft-pdf', {
    detail: {
      blob: detail.blob,
      filename: detail.filename,
      title: resolvedTitle,
      ...(detail.kind ? { kind: detail.kind } : {}),
    },
    bubbles: true,
    composed: true,
    cancelable: true,
  });

  if (host.dispatchEvent(event)) {
    await downloadOrSharePdf(detail.blob, detail.filename, resolvedTitle);
  }
}

export async function downloadOrSharePdf(
  blob: Blob,
  filename: string,
  title?: string,
): Promise<void> {
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (
    typeof navigator !== 'undefined' &&
    'canShare' in navigator &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({
      title: title ?? filename,
      files: [file],
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
