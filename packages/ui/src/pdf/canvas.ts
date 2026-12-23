import type { jsPDF } from 'jspdf';

/** `sans` and `bold` are the reading fonts. `display` and `serif` are for headings. */
export type FontName = 'sans' | 'bold' | 'display' | 'serif';

export interface TextStyle {
  font?: FontName;
  size: number;
  color: string;
  align?: 'left' | 'center' | 'right';
  /** Extra space between letters, in points. */
  tracking?: number;
}

export interface BoxStyle {
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  radius?: number;
}

export const FONT_FAMILIES: Record<FontName, { family: string; weight: string }> = {
  sans: { family: 'Billcraft Sans', weight: '400' },
  bold: { family: 'Billcraft Sans', weight: '700' },
  display: { family: 'Billcraft Display', weight: '600' },
  serif: { family: 'Billcraft Serif', weight: '600' },
};

/**
 * Characters that all four embedded fonts contain, checked by layouts.test.ts.
 * Latin letters missing from any of them are left out.
 */
export const SUPPORTED =
  /^[\u0020-\u007e\u00a0-\u0107\u010a-\u011b\u011e-\u0123\u0128-\u0131\u0136\u0137\u0139-\u0148\u014c-\u015b\u015e-\u0165\u0168-\u017e–—‘’“”•…₹€−]*$/;

/** Browsers draw other scripts (Kannada, Hindi, Arabic, emoji) at this many pixels per point. */
const PICTURE_SCALE = 4;
/** Room above and below the baseline, in font sizes. Kannada and Hindi marks reach far. */
const PICTURE_ABOVE = 1.35;
const PICTURE_BELOW = 0.6;

const escapeXml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const round = (n: number) => Math.round(n * 100) / 100;

/** Removes line breaks and odd spaces, which would print as boxes. */
export function cleanText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\ufeff]/g, '')
    .trim();
}

/**
 * Draws one document into a PDF and, at the same time, into SVG pages.
 * Every layout uses only this class, so the preview is always the real PDF.
 */
export class DocCanvas {
  readonly width: number;
  readonly height: number;
  private pages: string[][] = [[]];
  private page = 0;
  private dryRun = false;
  private measuring?: CanvasRenderingContext2D | null;

  constructor(private readonly pdf: jsPDF) {
    this.width = pdf.internal.pageSize.getWidth();
    this.height = pdf.internal.pageSize.getHeight();
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): void {
    this.pdf.addPage();
    this.pages.push([]);
    this.page = this.pages.length - 1;
  }

  /** Go back to an earlier page, e.g. to print page numbers once the count is known. */
  setPage(index: number): void {
    this.pdf.setPage(index + 1);
    this.page = index;
  }

  /** Runs drawing code without drawing, to learn the size of what goes on a background first. */
  dry<T>(draw: () => T): T {
    this.dryRun = true;
    try {
      return draw();
    } finally {
      this.dryRun = false;
    }
  }

  toSvgPages(): string[] {
    const w = round(this.width);
    const h = round(this.height);
    return this.pages.map(
      (shapes) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="font-kerning:none;font-variant-ligatures:none;background:#fff">${shapes.join('')}</svg>`,
    );
  }

  measure(value: string, style: Pick<TextStyle, 'font' | 'size' | 'tracking'>): number {
    if (!value) return 0;
    const spacing = (style.tracking ?? 0) * value.length;
    if (!SUPPORTED.test(value)) {
      const ctx = this.pictureContext(style);
      if (ctx) return ctx.measureText(value).width / PICTURE_SCALE;
    }
    this.useFont(style);
    return this.pdf.getStringUnitWidth(this.printable(value)) * style.size + spacing;
  }

  /** Splits text to fit a width. Keeps the author's line breaks and cuts words that are too long. */
  wrap(
    value: string,
    maxWidth: number,
    style: Pick<TextStyle, 'font' | 'size' | 'tracking'>,
  ): string[] {
    const lines: string[] = [];
    for (const paragraph of value.split(/\r\n|\r|\n/)) {
      let line = '';
      for (const word of cleanText(paragraph).split(' ')) {
        const joined = line ? `${line} ${word}` : word;
        if (this.measure(joined, style) <= maxWidth) {
          line = joined;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const char of word) {
          if (line && this.measure(line + char, style) > maxWidth) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      }
      lines.push(line);
    }
    while (lines.length > 0 && !lines[lines.length - 1]) lines.pop();
    return lines;
  }

  /** Draws one line. `y` is the baseline. */
  text(raw: string, x: number, y: number, style: TextStyle): void {
    const value = cleanText(raw);
    if (!value || this.dryRun) return;
    const width = this.measure(value, style);
    const left =
      style.align === 'right' ? x - width : style.align === 'center' ? x - width / 2 : x;

    const picture = SUPPORTED.test(value) ? null : this.drawPicture(value, width, style);
    if (picture) {
      this.pdf.addImage(picture, 'PNG', left, y - style.size * PICTURE_ABOVE, width, style.size * (PICTURE_ABOVE + PICTURE_BELOW));
    } else {
      this.useFont(style);
      this.pdf.setTextColor(style.color);
      this.pdf.text(this.printable(value), left, y, { charSpace: style.tracking ?? 0 });
    }

    const { family, weight } = FONT_FAMILIES[style.font ?? 'sans'];
    const spacing =
      style.tracking && !picture ? ` letter-spacing="${round(style.tracking)}"` : '';
    this.push(
      `<text x="${round(left)}" y="${round(y)}" font-family="'${family}',sans-serif" font-weight="${weight}" font-size="${style.size}" fill="${style.color}"${spacing}>${escapeXml(value)}</text>`,
    );
  }

  /** Draws lines from `wrap`. Returns the baseline where the next line would go. */
  lines(lines: string[], x: number, y: number, lineHeight: number, style: TextStyle): number {
    for (const line of lines) {
      this.text(line, x, y, style);
      y += lineHeight;
    }
    return y;
  }

  rect(x: number, y: number, w: number, h: number, style: BoxStyle): void {
    if (this.dryRun || w <= 0 || h <= 0 || (!style.fill && !style.stroke)) return;
    const radius = Math.min(style.radius ?? 0, w / 2, h / 2);
    const lineWidth = style.lineWidth ?? 0.6;
    if (style.fill) this.pdf.setFillColor(style.fill);
    if (style.stroke) {
      this.pdf.setDrawColor(style.stroke);
      this.pdf.setLineWidth(lineWidth);
    }
    const mode = style.fill && style.stroke ? 'FD' : style.fill ? 'F' : 'S';
    if (radius > 0) this.pdf.roundedRect(x, y, w, h, radius, radius, mode);
    else this.pdf.rect(x, y, w, h, mode);
    this.push(
      `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}"${radius ? ` rx="${round(radius)}"` : ''} fill="${style.fill ?? 'none'}"${style.stroke ? ` stroke="${style.stroke}" stroke-width="${lineWidth}"` : ''}/>`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, lineWidth = 0.6): void {
    if (this.dryRun) return;
    this.pdf.setDrawColor(color);
    this.pdf.setLineWidth(lineWidth);
    this.pdf.line(x1, y1, x2, y2);
    this.push(
      `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${color}" stroke-width="${lineWidth}"/>`,
    );
  }

  /** The size an image takes inside a box without being stretched, or null when it cannot be read. */
  fitImage(dataUrl: string, maxW: number, maxH: number): { w: number; h: number } | null {
    if (!/^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i.test(dataUrl)) return null;
    try {
      const { width, height } = this.pdf.getImageProperties(dataUrl);
      if (!(width > 0 && height > 0)) return null;
      const scale = Math.min(maxW / width, maxH / height);
      return { w: width * scale, h: height * scale };
    } catch {
      return null;
    }
  }

  image(dataUrl: string, x: number, y: number, w: number, h: number): void {
    if (this.dryRun) return;
    const type = /^data:image\/(\w+)/.exec(dataUrl)?.[1]?.toUpperCase() ?? 'PNG';
    try {
      this.pdf.addImage(dataUrl, type === 'JPG' ? 'JPEG' : type, x, y, w, h);
    } catch {
      return;
    }
    this.push(
      `<image x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" href="${escapeXml(dataUrl)}"/>`,
    );
  }

  private push(shape: string): void {
    this.pages[this.page]!.push(shape);
  }

  private useFont(style: Pick<TextStyle, 'font' | 'size'>): void {
    this.pdf.setFont(style.font ?? 'sans', 'normal');
    this.pdf.setFontSize(style.size);
  }

  /** Outside a browser there is no way to draw other scripts, so mark what is missing. */
  private printable(value: string): string {
    if (SUPPORTED.test(value)) return value;
    return [...value].map((c) => (SUPPORTED.test(c) ? c : '?')).join('');
  }

  private pictureContext(
    style: Pick<TextStyle, 'font' | 'size'>,
  ): CanvasRenderingContext2D | null {
    if (this.measuring === undefined) {
      this.measuring =
        typeof document !== 'undefined' && typeof document.createElement === 'function'
          ? (document.createElement('canvas').getContext?.('2d') ?? null)
          : null;
    }
    if (this.measuring) this.setPictureFont(this.measuring, style);
    return this.measuring;
  }

  private setPictureFont(
    ctx: CanvasRenderingContext2D,
    style: Pick<TextStyle, 'font' | 'size'>,
  ): void {
    const { weight } = FONT_FAMILIES[style.font ?? 'sans'];
    ctx.font = `${weight} ${style.size * PICTURE_SCALE}px sans-serif`;
  }

  /** The device's own fonts shape Indian and Arabic scripts correctly; PDF text cannot. */
  private drawPicture(value: string, width: number, style: TextStyle): string | null {
    if (!this.pictureContext(style)) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * PICTURE_SCALE));
    canvas.height = Math.ceil(style.size * (PICTURE_ABOVE + PICTURE_BELOW) * PICTURE_SCALE);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    this.setPictureFont(ctx, style);
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, 0, style.size * PICTURE_ABOVE * PICTURE_SCALE);
    return canvas.toDataURL('image/png');
  }
}
