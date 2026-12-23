import type { DocCanvas, FontName, TextStyle } from './canvas.js';
import { mix, readableOnWhite, textOn } from './colors.js';
import type { AmountRow, DocumentView } from './document-view.js';

export interface Palette {
  ink: string;
  muted: string;
  line: string;
  soft: string;
  accent: string;
  /** The accent, dark enough to read as text on white. */
  accentText: string;
  /** Text on top of the accent colour. */
  onAccent: string;
  /** A light tint of the accent, for backgrounds. */
  tint: string;
}

export interface Pen {
  c: DocCanvas;
  v: DocumentView;
  p: Palette;
}

export interface Area {
  x: number;
  w: number;
}

/** Something of known height, so it can be kept in one piece across pages. */
export interface Block {
  height: number;
  draw(y: number): void;
}

export function createPalette(accent: string): Palette {
  return {
    ink: '#0f172a',
    muted: '#5b6779',
    line: '#d5dbe3',
    soft: '#f4f6f9',
    accent,
    accentText: readableOnWhite(accent),
    onAccent: textOn(accent),
    tint: mix(accent, '#ffffff', 0.9),
  };
}

/** Tracks the writing position and starts new pages. */
export class Flow {
  constructor(
    private readonly c: DocCanvas,
    public y: number,
    readonly top: number,
    readonly bottom: number,
    private readonly onPage: () => void = () => {},
  ) {}

  get pageHeight(): number {
    return this.bottom - this.top;
  }

  newPage(): void {
    this.c.addPage();
    this.onPage();
    this.y = this.top;
  }

  /** Makes room for something of this height. Returns true when a new page was started. */
  ensure(height: number): boolean {
    if (this.y + height <= this.bottom || this.y <= this.top) return false;
    this.newPage();
    return true;
  }
}

/** Shortens text with an ellipsis so it never runs into its neighbour. */
export function shorten(
  c: DocCanvas,
  text: string,
  maxWidth: number,
  style: Pick<TextStyle, 'font' | 'size' | 'tracking'>,
): string {
  if (c.measure(text, style) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length > 1 && c.measure(`${chars.join('')}…`, style) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** Uses the largest size at which the text fits in the allowed number of lines. */
export function fitText(
  c: DocCanvas,
  text: string,
  maxWidth: number,
  font: FontName,
  size: number,
  maxLines = 2,
): { lines: string[]; size: number } {
  for (let s = size; ; s -= 1) {
    const lines = c.wrap(text, maxWidth, { font, size: s });
    if (lines.length <= maxLines || s <= 9) return { lines, size: s };
  }
}

/** Small heading above a block, e.g. "BILL TO". `y` is the baseline. */
export function label({ c, p }: Pen, text: string, x: number, y: number, color = p.muted): void {
  c.text(text.toUpperCase(), x, y, { font: 'bold', size: 7, color, tracking: 0.6 });
}

const TONES = {
  good: ['#dcfce7', '#166534'],
  warn: ['#fef3c7', '#92400e'],
  bad: ['#fee2e2', '#991b1b'],
  plain: ['#e2e8f0', '#334155'],
} as const;

/** Status label. `y` is its top. Returns the height used, or 0 when there is no status to show. */
export function pill({ c, v }: Pen, x: number, y: number, align: 'left' | 'center' | 'right'): number {
  if (!v.status) return 0;
  const [fill, color] = TONES[v.status.tone];
  const style = { font: 'bold' as const, size: 7.5, color };
  const w = c.measure(v.status.text, style) + 14;
  const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  c.rect(left, y, w, 14, { fill, radius: 7 });
  c.text(v.status.text, left + 7, y + 9.8, style);
  return 14;
}

/** Wraps "a  •  b" text at the bullets, so none is left hanging at the end of a line. */
export function wrapParts(
  c: DocCanvas,
  text: string,
  maxWidth: number,
  style: Pick<TextStyle, 'font' | 'size'>,
): string[] {
  const lines: string[] = [];
  let line = '';
  for (const part of text.split('  •  ')) {
    const joined = line ? `${line}  •  ${part}` : part;
    if (line && c.measure(joined, style) > maxWidth) {
      lines.push(...c.wrap(line, maxWidth, style));
      line = part;
    } else {
      line = joined;
    }
  }
  return [...lines, ...c.wrap(line, maxWidth, style)];
}

/** Who the document is for. `y` is the baseline of the label. Returns the baseline after the block. */
export function party(
  pen: Pen,
  x: number,
  y: number,
  w: number,
  colors: { label?: string; name?: string; text?: string } = {},
  size = 9,
): number {
  const { c, v, p } = pen;
  label(pen, v.forLabel, x, y, colors.label);
  const name = { font: 'bold' as const, size: size + 1.5, color: colors.name ?? p.ink };
  y = c.lines(c.wrap(v.customer.name, w, name), x, y + 15, 13.5, name);
  const text = { size, color: colors.text ?? p.muted };
  for (const line of v.customer.lines) {
    y = c.lines(wrapParts(c, line, w, text), x, y, 12, text);
  }
  return y;
}

/** Number and dates as label and value pairs, right aligned. Returns the next baseline. */
export function factsRight(
  { c, v, p }: Pen,
  right: number,
  y: number,
  maxWidth: number,
  colors: { label?: string; value?: string } = {},
): number {
  for (const fact of [{ label: 'No.', value: v.number }, ...v.facts]) {
    const value = { font: 'bold' as const, size: 9, color: colors.value ?? p.ink };
    const text = shorten(c, fact.value, maxWidth - 60, value);
    c.text(text, right, y, { ...value, align: 'right' });
    c.text(fact.label, right - c.measure(text, value) - 6, y, {
      size: 9,
      color: colors.label ?? p.muted,
      align: 'right',
    });
    y += 13;
  }
  return y;
}

export interface TableStyle {
  size?: number;
  padX?: number;
  padY?: number;
  /** Space inside the left and right edge of the table. */
  edge?: number;
  headFill?: string;
  headColor: string;
  headCaps?: boolean;
  headLine?: string;
  headRadius?: number;
  zebra?: string;
  rowLine?: string;
  grid?: string;
  serial?: boolean;
  /** Quantity and price under the name instead of in their own columns. */
  condensed?: boolean;
}

interface Column {
  title: string;
  align: 'left' | 'right';
  cells: string[];
  width: number;
}

/** The items. Names and descriptions wrap, and the heading repeats on every page. */
export function drawItems(pen: Pen, flow: Flow, area: Area, s: TableStyle): void {
  const { c, v, p } = pen;
  const padX = s.padX ?? 7;
  const padY = s.padY ?? 6;
  const edge = s.edge ?? padX;

  const build = (size: number): Column[] => {
    const columns: Column[] = [];
    const add = (title: string, cells: string[], align: 'left' | 'right' = 'right') =>
      columns.push({ title: s.headCaps ? title.toUpperCase() : title, align, cells, width: 0 });
    if (s.serial) add('No.', v.items.map((_, i) => String(i + 1)), 'left');
    add('Item', [], 'left');
    if (!s.condensed) {
      add('Qty', v.items.map((i) => i.qty));
      add('Price', v.items.map((i) => i.price));
      if (v.showTax) add('Tax', v.items.map((i) => i.tax));
    }
    add('Total', v.items.map((i) => i.total));

    let used = 0;
    columns.forEach((col, i) => {
      if (col.title.toLowerCase() === 'item') return;
      const widest = Math.max(
        c.measure(col.title, headStyle(size)),
        ...col.cells.map((cell) => c.measure(cell, { font: 'bold', size })),
      );
      col.width = widest + padX * 2 + (i === 0 || i === columns.length - 1 ? edge - padX : 0);
      used += col.width;
    });
    columns.find((col) => col.title.toLowerCase() === 'item')!.width = area.w - used;
    return columns;
  };
  const headStyle = (size: number) => ({
    font: 'bold' as const,
    size: s.headCaps ? size - 1.5 : size - 0.5,
    tracking: s.headCaps ? 0.5 : 0,
  });

  // Very large amounts need room: use smaller text before squeezing the item names
  let size = s.size ?? 9;
  let columns = build(size);
  while (size > 6 && columns.find((col) => col.title.toLowerCase() === 'item')!.width < 120) {
    size -= 0.5;
    columns = build(size);
  }

  const textX = (col: Column, i: number, x: number) => {
    const left = i === 0 ? edge : padX;
    const right = i === columns.length - 1 ? edge : padX;
    return col.align === 'right' ? x + col.width - right : x + left;
  };

  const drawHead = () => {
    const h = size + padY * 2;
    if (s.headFill) {
      c.rect(area.x, flow.y, area.w, h, { fill: s.headFill, radius: s.headRadius });
    }
    let x = area.x;
    columns.forEach((col, i) => {
      if (s.grid) c.rect(x, flow.y, col.width, h, { stroke: s.grid });
      c.text(col.title, textX(col, i, x), flow.y + h / 2 + size * 0.34, {
        ...headStyle(size),
        color: s.headColor,
        align: col.align,
      });
      x += col.width;
    });
    flow.y += h;
    if (s.headLine) c.line(area.x, flow.y, area.x + area.w, flow.y, s.headLine, 1);
  };

  drawHead();
  const nameStyle = { font: 'bold' as const, size, color: p.ink };
  const noteStyle = { size: size - 1, color: p.muted };
  const nameStep = size * 1.35;
  const noteStep = (size - 1) * 1.35;

  v.items.forEach((item, row) => {
    const itemCol = columns.findIndex((col) => col.title.toLowerCase() === 'item');
    const nameWidth = columns[itemCol]!.width - padX - (itemCol === 0 ? edge : padX);
    const names = c.wrap(item.name, nameWidth, nameStyle);
    const quantity = `${item.qty} × ${item.price}${v.showTax && item.tax !== '0%' ? ` + ${item.tax} tax` : ''}`;
    const notes = [
      ...(s.condensed ? c.wrap(quantity, nameWidth, noteStyle) : []),
      ...c.wrap(item.description, nameWidth, noteStyle),
    ];
    const h = padY * 2 + names.length * nameStep + notes.length * noteStep - (nameStep - size);

    if (flow.ensure(h)) drawHead();
    if (s.zebra && row % 2 === 1) c.rect(area.x, flow.y, area.w, h, { fill: s.zebra });

    const first = flow.y + padY + size * 0.86;
    let x = area.x;
    columns.forEach((col, i) => {
      if (s.grid) c.rect(x, flow.y, col.width, h, { stroke: s.grid });
      if (i === itemCol) {
        const after = c.lines(names, textX(col, i, x), first, nameStep, nameStyle);
        c.lines(notes, textX(col, i, x), after, noteStep, noteStyle);
      } else {
        c.text(col.cells[row]!, textX(col, i, x), first, {
          font: i === columns.length - 1 ? 'bold' : 'sans',
          size,
          color: i === columns.length - 1 ? p.ink : p.muted,
          align: col.align,
        });
      }
      x += col.width;
    });
    flow.y += h;
    if (s.rowLine) c.line(area.x, flow.y, area.x + area.w, flow.y, s.rowLine, 0.5);
  });
}

export interface HighlightStyle {
  /** `bar` fills the row, `large` prints it bigger under a line. */
  kind: 'bar' | 'large';
  fill?: string;
  color: string;
  font?: FontName;
  radius?: number;
}

/** Subtotal to balance, one block per row. The last row is the amount that matters. */
export function amountBlocks({ c, v, p }: Pen, area: Area, highlight: HighlightStyle): Block[] {
  const rows = [...v.sums, v.total, ...v.settled];
  const right = area.x + area.w;
  const inset = highlight.kind === 'bar' ? 9 : 0;

  const draw = (row: AmountRow, y: number, style: TextStyle, labelStyle: TextStyle) => {
    c.text(row.value, right - inset, y, { ...style, align: 'right' });
    const room = area.w - inset * 2 - c.measure(row.value, style) - 10;
    c.text(shorten(c, row.label, room, labelStyle), area.x + inset, y, labelStyle);
  };

  return rows.map((row, i) => {
    if (i < rows.length - 1) {
      return {
        height: 16,
        draw: (y) =>
          draw(
            row,
            y + 11,
            { font: row.strong ? 'bold' : 'sans', size: 9, color: p.ink },
            { font: row.strong ? 'bold' : 'sans', size: 9, color: row.strong ? p.ink : p.muted },
          ),
      };
    }
    const large = highlight.kind === 'large';
    const font = highlight.font ?? 'bold';
    let size = large ? 15 : 12;
    while (size > 9 && c.measure(row.value, { font, size }) > area.w - inset * 2 - 62) size -= 0.5;
    return {
      height: large ? 34 : 34,
      draw: (y) => {
        if (large) c.line(area.x, y + 6, right, y + 6, highlight.fill ?? p.line, 1);
        else c.rect(area.x, y + 5, area.w, 27, { fill: highlight.fill, radius: highlight.radius ?? 4 });
        const base = large ? y + 26 : y + 22.5;
        draw(
          row,
          base,
          { font, size, color: highlight.color },
          { font: 'bold', size: 9, color: large ? p.ink : highlight.color },
        );
      },
    };
  });
}

export function upiBlock(pen: Pen, area: Area, colors: { text?: string; muted?: string } = {}): Block | null {
  const { c, v, p } = pen;
  const upi = v.upi;
  if (!upi) return null;
  const size = 76;
  const x = area.x + size + 11;
  const room = area.w - size - 11;
  const id = { size: 8, color: colors.muted ?? p.muted };
  const ids = c.wrap(upi.id, room, id);
  return {
    height: size,
    draw: (y) => {
      c.rect(area.x, y, size, size, { fill: '#ffffff', stroke: p.line, radius: 4 });
      c.image(upi.qr, area.x + 3, y + 3, size - 6, size - 6);
      c.text('Scan to pay with UPI', x, y + 20, { font: 'bold', size: 9, color: colors.text ?? p.ink });
      c.text(upi.amount, x, y + 34, { font: 'bold', size: 9, color: colors.text ?? p.ink });
      c.lines(ids, x, y + 47, 10.5, id);
    },
  };
}

export function bankBlock(pen: Pen, area: Area, colors: { label?: string; text?: string; muted?: string } = {}): Block | null {
  const { c, v, p } = pen;
  if (v.bank.length === 0) return null;
  const value = { size: 8.5, color: colors.text ?? p.ink };
  const rows = v.bank.map((row) => ({ ...row, lines: c.wrap(row.value, area.w - 46, value) }));
  const count = rows.reduce((n, row) => n + row.lines.length, 0);
  return {
    height: 16 + count * 12,
    draw: (y) => {
      label(pen, 'Bank details', area.x, y + 7, colors.label);
      y += 21;
      for (const row of rows) {
        c.text(row.label, area.x, y, { size: 8.5, color: colors.muted ?? p.muted });
        y = c.lines(row.lines, area.x + 46, y, 12, value);
      }
    },
  };
}

export function wordsBlock(pen: Pen, area: Area): Block | null {
  const { c, v, p } = pen;
  if (!v.words) return null;
  const style = { size: 8.5, color: p.ink };
  const lines = c.wrap(v.words, area.w, style);
  return {
    height: 13 + lines.length * 12,
    draw: (y) => {
      label(pen, 'Total in words', area.x, y + 7);
      c.lines(lines, area.x, y + 20, 12, style);
    },
  };
}

export function signatureBlock({ c, v, p }: Pen, area: Area): Block | null {
  const sign = v.signature;
  if (!sign) return null;
  const right = area.x + area.w;
  const image = sign.image ? c.fitImage(sign.image, Math.min(area.w, 120), 40) : null;
  const space = image ? 44 : 30;
  const name = { font: 'bold' as const, size: 9, color: p.ink };
  return {
    height: space + (sign.name ? 27 : 15),
    draw: (y) => {
      if (image) c.image(sign.image, right - image.w, y + 41 - image.h, image.w, image.h);
      y += space;
      c.line(area.x, y, right, y, p.line, 0.8);
      if (sign.name) {
        c.text(shorten(c, sign.name, area.w, name), right, y + 12, { ...name, align: 'right' });
        y += 12;
      }
      c.text('Authorized Signatory', right, y + 11, { size: 7.5, color: p.muted, align: 'right' });
    },
  };
}

const stackHeight = (blocks: Block[], gap: number) =>
  blocks.reduce((h, b) => h + b.height, 0) + Math.max(0, blocks.length - 1) * gap;

export function drawStack(blocks: Block[], y: number, gap: number): number {
  for (const block of blocks) {
    block.draw(y);
    y += block.height + gap;
  }
  return blocks.length > 0 ? y - gap : y;
}

/** Puts two stacks side by side, keeping them together on one page when they can fit on one. */
export function placeColumns(flow: Flow, left: Block[], right: Block[], gap = 14): void {
  const height = Math.max(stackHeight(left, gap), stackHeight(right, 0));
  if (height === 0) return;
  if (height <= flow.pageHeight) {
    flow.ensure(height);
    drawStack(left, flow.y, gap);
    drawStack(right, flow.y, 0);
    flow.y += height;
    return;
  }
  for (const block of [...right, ...left]) {
    flow.ensure(block.height);
    block.draw(flow.y);
    flow.y += block.height;
  }
}

export function drawPayments(pen: Pen, flow: Flow, area: Area): void {
  const { c, v, p } = pen;
  if (v.payments.length === 0) return;
  flow.ensure(34);
  label(pen, 'Payments received', area.x, flow.y + 7);
  flow.y += 13;
  const style = { size: 8.5, color: p.muted };
  for (const payment of v.payments) {
    const room = area.w - 76 - c.measure(payment.amount, { font: 'bold', size: 8.5 }) - 10;
    const lines = c.wrap(payment.detail, room, style);
    const h = lines.length * 11 + 6;
    flow.ensure(h);
    const y = flow.y + 11;
    c.text(payment.date, area.x, y, { size: 8.5, color: p.ink });
    c.lines(lines, area.x + 76, y, 11, style);
    c.text(payment.amount, area.x + area.w, y, { font: 'bold', size: 8.5, color: p.ink, align: 'right' });
    flow.y += h;
    c.line(area.x, flow.y, area.x + area.w, flow.y, p.line, 0.4);
  }
}

/**
 * Terms of any length: they continue on the next page instead of running off this one.
 * `keepAfter` is the height of what follows, so a signature is never alone on a page.
 */
export function drawTerms(pen: Pen, flow: Flow, area: Area, keepAfter = 0): void {
  const { c, v, p } = pen;
  if (!v.terms) return;
  const style = { size: 8, color: p.muted };
  const lines = c.wrap(v.terms, area.w, style);
  flow.ensure(16 + Math.min(lines.length, 3) * 11);
  label(pen, 'Terms & conditions', area.x, flow.y + 7);
  flow.y += 13;
  const lastLines = Math.max(0, lines.length - 3);
  lines.forEach((line, i) => {
    flow.ensure(i === lastLines ? (lines.length - i) * 11 + keepAfter : 11);
    c.text(line, area.x, flow.y + 8, style);
    flow.y += 11;
  });
}

/** Terms with the signature next to them when both are short, otherwise one after the other. */
export function drawTermsAndSignature(pen: Pen, flow: Flow, area: Area): void {
  const { c, v } = pen;
  const signWidth = Math.min(150, area.w * 0.42);
  const sign = signatureBlock(pen, { x: area.x + area.w - signWidth, w: signWidth });
  const beside = { x: area.x, w: area.w - (sign ? signWidth + 28 : 0) };
  const termsHeight = v.terms ? 16 + c.wrap(v.terms, beside.w, { size: 8 }).length * 11 : 0;

  if (sign && termsHeight <= 120) {
    const height = Math.max(termsHeight, sign.height);
    flow.ensure(height);
    const top = flow.y;
    drawTerms(pen, flow, beside);
    sign.draw(top + height - sign.height);
    flow.y = top + height;
    return;
  }
  drawTerms(pen, flow, area, sign ? sign.height + 14 : 0);
  if (sign) {
    flow.y += 14;
    flow.ensure(sign.height);
    sign.draw(flow.y);
    flow.y += sign.height;
  }
}
