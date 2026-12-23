import { jsPDF } from 'jspdf';
import { DocCanvas, FONT_FAMILIES, type FontName } from './canvas.js';
import { buildDocumentView, type DocumentParams } from './document-view.js';
import { drawDocument } from './layouts.js';
import { createPalette } from './parts.js';
import { generateUpiQrDataUrl } from './upi-qr.js';

export { generateUpiQrDataUrl };

type Fonts = Record<FontName, string>;
let fonts: Promise<Fonts> | undefined;

/** Fonts are large, so they load with the first document instead of with the app. */
function loadFonts(): Promise<Fonts> {
  fonts ??= Promise.all([
    import('./fonts/sans.js'),
    import('./fonts/bold.js'),
    import('./fonts/display.js'),
    import('./fonts/serif.js'),
  ]).then(([sans, bold, display, serif]) => ({
    sans: sans.default,
    bold: bold.default,
    display: display.default,
    serif: serif.default,
  }));
  // A failed download must not block every later try
  fonts.catch(() => (fonts = undefined));
  return fonts;
}

async function render(params: DocumentParams): Promise<{ pdf: jsPDF; canvas: DocCanvas }> {
  const [files, view] = await Promise.all([loadFonts(), buildDocumentView(params)]);
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  for (const [name, data] of Object.entries(files)) {
    pdf.addFileToVFS(`${name}.ttf`, data);
    pdf.addFont(`${name}.ttf`, name, 'normal');
  }
  pdf.setProperties({ title: `${view.title} ${view.number}`, author: view.business.name });
  const canvas = new DocCanvas(pdf);
  drawDocument({ c: canvas, v: view, p: createPalette(view.accent) });
  return { pdf, canvas };
}

export async function generateDocumentPdf(params: DocumentParams): Promise<Blob> {
  return (await render(params)).pdf.output('blob');
}

let previewFonts: Promise<void> | undefined;

/**
 * The pages of the PDF as SVG, for showing on screen. They come from the same drawing
 * code as the file, so what is shown is what is printed.
 */
export async function renderDocumentPages(params: DocumentParams): Promise<string[]> {
  if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
    previewFonts ??= loadFonts().then(async (files) => {
      await Promise.all(
        Object.entries(files).map(async ([name, data]) => {
          const { family, weight } = FONT_FAMILIES[name as FontName];
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
          const face = await new FontFace(family, bytes, { weight }).load();
          // TypeScript's DOM types leave out `add`
          (document.fonts as unknown as Set<FontFace>).add(face);
        }),
      );
    });
    // The preview still works with the device's own fonts
    await previewFonts.catch(() => (previewFonts = undefined));
  }
  return (await render(params)).canvas.toSvgPages();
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
  // Phones save and send files through the share sheet; computers just download
  const isTouchDevice =
    typeof matchMedia !== 'function' || matchMedia('(pointer: coarse)').matches;
  if (
    isTouchDevice &&
    typeof navigator !== 'undefined' &&
    'canShare' in navigator &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: title ?? filename,
        files: [file],
      });
      return;
    } catch (err) {
      // Closing the share sheet is a choice, anything else falls back to a download
      if (err instanceof Error && err.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
