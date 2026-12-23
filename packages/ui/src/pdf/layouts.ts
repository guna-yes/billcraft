import type { DocumentLayoutTemplate } from '@guna-yes/billcraft-core';
import type { FontName, TextStyle } from './canvas.js';
import { mix } from './colors.js';
import {
  amountBlocks,
  bankBlock,
  drawItems,
  drawPayments,
  drawStack,
  drawTerms,
  drawTermsAndSignature,
  factsRight,
  fitText,
  Flow,
  label,
  party,
  pill,
  placeColumns,
  shorten,
  signatureBlock,
  upiBlock,
  wordsBlock,
  wrapParts,
  type Area,
  type Block,
  type HighlightStyle,
  type Pen,
} from './parts.js';

type Layout = (pen: Pen) => void;

const present = (blocks: Array<Block | null>) => blocks.filter((b): b is Block => b !== null);

/** Logo at a spot, never stretched. Returns the width used, including the gap after it. */
function logoLeft({ c, v }: Pen, x: number, y: number, maxW: number, maxH: number, plate = 0): number {
  const size = c.fitImage(v.business.logo, maxW, maxH);
  if (!size) return 0;
  // On a coloured background, logos need white behind them to stay readable
  if (plate) {
    c.rect(x, y, size.w + plate * 2, size.h + plate * 2, { fill: '#ffffff', radius: 7 });
    x += plate;
    y += plate;
  }
  c.image(v.business.logo, x, y, size.w, size.h);
  return size.w + plate * 2 + 12;
}

/** Business name with address and contact under it. `y` is the top. Returns the bottom. */
function businessBlock(
  { c, v }: Pen,
  x: number,
  y: number,
  w: number,
  style: { font: FontName; size: number; color: string; text: string; align?: TextStyle['align'] },
): number {
  const name = fitText(c, v.business.name, w, style.font, style.size);
  y = c.lines(name.lines, x, y + name.size * 0.9, name.size * 1.18, {
    font: style.font,
    size: name.size,
    color: style.color,
    align: style.align,
  });
  y -= name.size * 1.18 - 14;
  const small = { size: 8.5, color: style.text, align: style.align };
  for (const line of [v.business.address, v.business.contact.join('  •  ')].filter(Boolean)) {
    y = c.lines(wrapParts(c, line, w, small), x, y, 11.5, small);
  }
  return y - 7;
}

/** What most layouts have after the items: amounts, how to pay, payments, terms, signature. */
function closing(
  pen: Pen,
  flow: Flow,
  area: Area,
  highlight: HighlightStyle,
  options: { words?: boolean; hideHowToPay?: boolean; amountsWidth?: number; gap?: number } = {},
): void {
  const gap = options.gap ?? 20;
  const amountsWidth = options.amountsWidth ?? Math.min(236, area.w * 0.5);
  const left: Area = { x: area.x, w: area.w - amountsWidth - 26 };
  const right: Area = { x: area.x + area.w - amountsWidth, w: amountsWidth };
  flow.y += 12;
  placeColumns(
    flow,
    present([
      options.words ? wordsBlock(pen, left) : null,
      options.hideHowToPay ? null : upiBlock(pen, left),
      options.hideHowToPay ? null : bankBlock(pen, left),
    ]),
    amountBlocks(pen, right, highlight),
  );
  if (pen.v.payments.length > 0) {
    flow.y += gap;
    drawPayments(pen, flow, area);
  }
  flow.y += gap;
  drawTermsAndSignature(pen, flow, area);
}

const classic: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 40, w: c.width - 80 };
  const right = area.x + area.w;

  const shift = logoLeft(pen, area.x, 36, 90, 46);
  const leftEnd = businessBlock(pen, area.x + shift, 36, 310 - shift, {
    font: 'bold',
    size: 17,
    color: p.ink,
    text: p.muted,
  });
  c.text(v.title.toUpperCase(), right, 51, { font: 'bold', size: 15, color: p.accentText, align: 'right' });
  let rightEnd = factsRight(pen, right, 68, 190) - 7;
  rightEnd += pill(pen, right, rightEnd + 2, 'right') + 2;

  const y = Math.max(leftEnd, rightEnd, shift ? 84 : 0) + 12;
  c.line(area.x, y, right, y, p.line, 0.8);
  const flow = new Flow(c, party(pen, area.x, y + 19, area.w * 0.7) + 4, 44, c.height - 48);
  drawItems(pen, flow, area, { headFill: p.soft, headColor: p.ink, rowLine: p.line });
  closing(pen, flow, area, { kind: 'large', color: p.ink, fill: p.line });
};

const modern: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 40, w: c.width - 80 };
  const right = area.x + area.w;
  const faded = mix(p.onAccent, p.accent, 0.18);

  const paint = () => {
    const shift = logoLeft(pen, area.x, 25, 90, 44, 5);
    const leftEnd = businessBlock(pen, area.x + shift, 27, 310 - shift, {
      font: 'display',
      size: 18,
      color: p.onAccent,
      text: faded,
    });
    c.text(v.title, right, 43, { font: 'display', size: 17, color: p.onAccent, align: 'right' });
    let rightEnd = factsRight(pen, right, 60, 190, { label: faded, value: p.onAccent }) - 7;
    rightEnd += pill(pen, right, rightEnd + 2, 'right') + 2;
    return Math.max(leftEnd, rightEnd, shift ? 78 : 0) + 20;
  };
  const height = c.dry(paint);
  c.rect(0, 0, c.width, height, { fill: p.accent });
  paint();

  const flow = new Flow(
    c,
    party(pen, area.x, height + 26, area.w * 0.7, { label: p.accentText }) + 4,
    44,
    c.height - 48,
  );
  drawItems(pen, flow, area, {
    headFill: p.accent,
    headColor: p.onAccent,
    headRadius: 4,
    zebra: p.soft,
  });
  closing(pen, flow, area, { kind: 'bar', fill: p.accent, color: p.onAccent });
};

const compact: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 48, w: c.width - 96 };
  const middle = c.width / 2;
  let y = 28;
  const logo = c.fitImage(v.business.logo, 110, 38);
  if (logo) {
    c.image(v.business.logo, middle - logo.w / 2, y, logo.w, logo.h);
    y += logo.h + 7;
  }
  y = businessBlock(pen, middle, y, area.w, {
    font: 'bold',
    size: 14,
    color: p.ink,
    text: p.muted,
    align: 'center',
  });
  const heading = [`${v.title} ${v.number}`, ...v.facts.map((f) => (f.label === 'Date' ? f.value : `${f.label} ${f.value}`))];
  y += 16;
  c.text(heading.join('   |   '), middle, y, { font: 'bold', size: 9, color: p.accentText, align: 'center' });
  y += 6;
  const status = pill(pen, middle, y, 'center');
  y += status ? status + 8 : 3;
  c.line(area.x, y, area.x + area.w, y, p.line);
  const who = [v.customer.name, ...v.customer.lines]
    .join('  •  ');
  const style = { size: 8.5, color: p.ink };
  y = c.lines(wrapParts(c, `${v.forLabel}: ${who}`, area.w, style), area.x, y + 15, 11.5, style);
  const flow = new Flow(c, y, 40, c.height - 44);
  drawItems(pen, flow, area, {
    size: 8.5,
    padY: 4,
    edge: 0,
    headColor: p.muted,
    headLine: p.line,
    rowLine: p.line,
    condensed: true,
  });
  closing(pen, flow, area, { kind: 'large', color: p.ink, fill: p.line }, { gap: 14 });
};

const elegant: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 54, w: c.width - 108 };
  const right = area.x + area.w;
  const middle = c.width / 2;
  const gold = p.accentText;

  let y = 42;
  const logo = c.fitImage(v.business.logo, 130, 48);
  if (logo) {
    c.image(v.business.logo, middle - logo.w / 2, y, logo.w, logo.h);
    y += logo.h + 10;
  }
  y = businessBlock(pen, middle, y, area.w, {
    font: 'serif',
    size: 26,
    color: p.ink,
    text: p.muted,
    align: 'center',
  });
  y += 18;
  const title = { font: 'serif' as const, size: 13, tracking: 4, color: gold };
  const half = c.measure(v.title.toUpperCase(), title) / 2 + 14;
  c.line(area.x, y, middle - half, y, gold, 0.7);
  c.line(middle + half, y, right, y, gold, 0.7);
  c.text(v.title.toUpperCase(), middle + 2, y + 4.5, { ...title, align: 'center' });

  y += 32;
  const leftEnd = party(pen, area.x, y, area.w * 0.55, { label: gold });
  let rightEnd = factsRight(pen, right, y + 2, 190) - 7;
  rightEnd += pill(pen, right, rightEnd + 2, 'right') + 2;

  const flow = new Flow(c, Math.max(leftEnd - 4, rightEnd) + 14, 54, c.height - 54);
  c.line(area.x, flow.y, right, flow.y, gold, 0.7);
  drawItems(pen, flow, area, {
    padY: 8,
    edge: 2,
    headColor: gold,
    headCaps: true,
    headLine: gold,
    rowLine: p.line,
  });
  closing(pen, flow, area, { kind: 'large', color: gold, fill: gold, font: 'serif' }, { words: true, gap: 24 });
};

const bold: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 40, w: c.width - 80 };
  const right = area.x + area.w;

  c.text(v.title, area.x - 2, 72, { font: 'display', size: 38, color: p.ink });
  const number = { font: 'bold' as const, size: 11, color: p.accentText };
  c.text(shorten(c, v.number, 200, number), area.x, 91, number);
  if (v.status) {
    pill(pen, area.x + c.measure(shorten(c, v.number, 200, number), number) + 10, 81, 'left');
  }

  let y = 38;
  const logo = c.fitImage(v.business.logo, 120, 40);
  if (logo) {
    c.image(v.business.logo, right - logo.w, y, logo.w, logo.h);
    y += logo.h + 7;
  }
  y = businessBlock(pen, right, y, 230, {
    font: 'bold',
    size: 13,
    color: p.ink,
    text: p.muted,
    align: 'right',
  });

  // Coloured panel: who, when, how much
  const top = Math.max(y, 95) + 18;
  const pad = 16;
  const faded = mix(p.onAccent, p.accent, 0.22);
  const amountWidth = 158;
  const factsWidth = 84;
  const whoWidth = area.w - pad * 2 - amountWidth - factsWidth - 28;
  const paint = () => {
    let end = party(pen, area.x + pad, top + 22, whoWidth, {
      label: faded,
      name: p.onAccent,
      text: faded,
    });
    let fy = top + 22;
    for (const fact of v.facts) {
      const x = area.x + pad + whoWidth + 18;
      label(pen, fact.label, x, fy, faded);
      c.text(fact.value, x, fy + 14, { font: 'bold', size: 9.5, color: p.onAccent });
      fy += 32;
    }
    end = Math.max(end, fy - 6);
    const x = right - pad - amountWidth + 10;
    label(pen, v.headline.label, x, top + 22, faded);
    const amount = fitText(c, v.headline.value, amountWidth - 10, 'display', 20, 1);
    c.lines(amount.lines, x, top + 44, amount.size * 1.2, {
      font: 'display',
      size: amount.size,
      color: p.onAccent,
    });
    return Math.max(end, top + 54);
  };
  const height = c.dry(paint) - top + 6;
  c.rect(area.x, top, area.w, height, { fill: p.accent, radius: 10 });
  paint();

  const flow = new Flow(c, top + height + 18, 44, c.height - 48);
  drawItems(pen, flow, area, {
    size: 9.5,
    padY: 7.5,
    headFill: p.ink,
    headColor: '#ffffff',
    headRadius: 5,
    rowLine: p.line,
  });
  closing(pen, flow, area, { kind: 'bar', fill: p.ink, color: '#ffffff', font: 'display', radius: 6 });
};

const minimal: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 56, w: c.width - 112 };
  const right = area.x + area.w;

  const shift = logoLeft(pen, area.x, 46, 90, 34);
  const leftEnd = businessBlock(pen, area.x + shift, 46, area.w * 0.62 - shift, {
    font: 'bold',
    size: 11,
    color: p.ink,
    text: p.muted,
  });
  pill(pen, right, 46, 'right');

  let y = Math.max(leftEnd, shift ? 80 : 0) + 52;
  const title = fitText(c, `${v.title} ${v.number}`, area.w, 'display', 23, 2);
  y = c.lines(title.lines, area.x, y, title.size * 1.2, {
    font: 'display',
    size: title.size,
    color: p.ink,
  });
  y -= title.size * 1.2 - 12;
  c.rect(area.x, y, 34, 3, { fill: p.accent, radius: 1.5 });

  y += 32;
  const columns = [...v.facts, v.headline];
  const step = 98;
  const whoWidth = area.w - step * columns.length - 14;
  const end = party(pen, area.x, y, whoWidth);
  columns.forEach((fact, i) => {
    const x = right - step * (columns.length - i) + 10;
    label(pen, fact.label, x, y);
    const value = { font: 'bold' as const, size: 10, color: p.ink };
    c.lines(c.wrap(fact.value, step - 10, value), x, y + 15, 13, value);
  });

  const flow = new Flow(c, Math.max(end, y + 24) + 16, 56, c.height - 56);
  drawItems(pen, flow, area, {
    padY: 9,
    edge: 0,
    headColor: p.muted,
    headCaps: true,
    headLine: p.ink,
    rowLine: '#e8ecf1',
  });
  closing(pen, flow, area, { kind: 'large', color: p.ink, fill: p.ink, font: 'display' }, { gap: 26 });
};

const sidebar: Layout = (pen) => {
  const { c, v, p } = pen;
  const width = 168;
  const side: Area = { x: 22, w: width - 44 };
  const area = { x: width + 26, w: c.width - width - 58 };
  const faded = mix(p.onAccent, p.accent, 0.2);
  const onSide = { label: faded, name: p.onAccent, text: p.onAccent, muted: faded };
  // Later pages repeat the panel as a light tint, which saves ink
  const paintSide = (fill = p.tint) => c.rect(0, 0, width, c.height, { fill });

  paintSide(p.accent);
  let y = 40;
  const logo = c.fitImage(v.business.logo, side.w - 12, 56);
  if (logo) {
    c.rect(side.x, y, logo.w + 12, logo.h + 12, { fill: '#ffffff', radius: 6 });
    c.image(v.business.logo, side.x + 6, y + 6, logo.w, logo.h);
    y += logo.h + 28;
  }
  const name = fitText(c, v.business.name, side.w, 'display', 16, 4);
  y = c.lines(name.lines, side.x, y + name.size * 0.9, name.size * 1.25, {
    font: 'display',
    size: name.size,
    color: p.onAccent,
  });
  const small = { size: 8.5, color: faded };
  y += 2;
  for (const line of [v.business.address, ...v.business.contact].filter(Boolean)) {
    y = c.lines(c.wrap(line, side.w, small), side.x, y, 11.5, small) + 3;
  }
  y = party(pen, side.x, y + 20, side.w, onSide, 8.5) + 12;

  // Payment details sit at the foot of the panel when there is room for them
  const upi = v.upi;
  const upiId = upi ? c.wrap(upi.id, side.w, small) : [];
  const pay = present([
    upi
      ? {
          height: 122 + upiId.length * 11,
          draw: (top: number) => {
            label(pen, 'Scan to pay with UPI', side.x, top + 7, faded);
            c.rect(side.x, top + 15, 92, 92, { fill: '#ffffff', radius: 6 });
            c.image(upi.qr, side.x + 5, top + 20, 82, 82);
            c.lines(upiId, side.x, top + 121, 11, small);
          },
        }
      : null,
    bankBlock(pen, side, onSide),
  ]);
  const payHeight = pay.reduce((h, b) => h + b.height + 16, -16);
  const payFits = y + payHeight <= c.height - 40;
  if (payFits && pay.length > 0) drawStack(pay, c.height - 40 - payHeight, 16);

  const right = area.x + area.w;
  c.text(v.title, area.x, 62, { font: 'display', size: 25, color: p.ink });
  pill(pen, right, 46, 'right');
  let fy = 82;
  for (const fact of [{ label: 'No.', value: v.number }, ...v.facts]) {
    c.text(fact.label, area.x, fy, { size: 9, color: p.muted });
    const value = { font: 'bold' as const, size: 9, color: p.ink };
    c.text(shorten(c, fact.value, area.w - 62, value), area.x + 62, fy, value);
    fy += 13;
  }

  const flow = new Flow(c, fy + 10, 44, c.height - 48, () => paintSide());
  drawItems(pen, flow, area, {
    size: 8.5,
    padX: 5,
    padY: 7,
    edge: 0,
    headColor: p.accentText,
    headLine: p.accent,
    rowLine: p.line,
  });
  closing(
    pen,
    flow,
    area,
    { kind: 'bar', fill: p.tint, color: p.accentText },
    { hideHowToPay: payFits, amountsWidth: payFits ? 214 : 176 },
  );
};

const traditional: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 34, w: c.width - 68 };
  const right = area.x + area.w;
  const middle = area.x + area.w / 2;
  const border = '#475569';
  const box = (x: number, y: number, w: number, h: number, fill?: string) =>
    c.rect(x, y, w, h, { stroke: border, fill, lineWidth: 0.7 });

  // Title strip
  let y = 34;
  box(area.x, y, area.w, 22, p.tint);
  c.text(v.title.toUpperCase(), middle, y + 15, { font: 'bold', size: 11, color: p.accentText, tracking: 1.5, align: 'center' });
  y += 22;

  // Business
  const top = y;
  const logo = c.fitImage(v.business.logo, 90, 50);
  if (logo) c.image(v.business.logo, area.x + 12, top + 10, logo.w, logo.h);
  const side = logo ? logo.w + 24 : 12;
  const businessEnd = businessBlock(pen, middle, top + 11, area.w - side * 2, {
    font: 'bold',
    size: 17,
    color: p.ink,
    text: p.muted,
    align: 'center',
  });
  const businessHeight = Math.max(businessEnd - top + 11, logo ? logo.h + 20 : 0);
  box(area.x, top, area.w, businessHeight);
  y = top + businessHeight;

  // Customer on the left, number and dates on the right
  const split = area.x + area.w * 0.6;
  const partyEnd = party(pen, area.x + 10, y + 15, area.w * 0.6 - 20);
  let fy = y + 16;
  for (const fact of [{ label: 'No.', value: v.number }, ...v.facts, ...(v.status ? [{ label: 'Status', value: v.status.text }] : [])]) {
    c.text(fact.label, split + 10, fy, { size: 9, color: p.muted });
    const value = { font: 'bold' as const, size: 9, color: p.ink };
    c.text(shorten(c, fact.value, right - split - 82, value), split + 72, fy, value);
    fy += 14;
  }
  const height = Math.max(partyEnd, fy) - y - 2;
  box(area.x, y, split - area.x, height);
  box(split, y, right - split, height);

  const flow = new Flow(c, y + height, 40, c.height - 44);
  drawItems(pen, flow, area, {
    headFill: p.tint,
    headColor: p.ink,
    grid: border,
    serial: true,
    padY: 5.5,
  });

  // Amounts continue the grid
  const rows = [...v.sums, v.total, ...v.settled];
  const valueWidth = Math.max(100, ...rows.map((r) => c.measure(r.value, { font: 'bold', size: 10 }) + 18));
  rows.forEach((row, i) => {
    const last = i === rows.length - 1;
    const h = last ? 23 : 18;
    flow.ensure(h);
    box(area.x, flow.y, area.w - valueWidth, h, last ? p.tint : undefined);
    box(right - valueWidth, flow.y, valueWidth, h, last ? p.tint : undefined);
    const style = { font: row.strong ? ('bold' as const) : ('sans' as const), size: last ? 10 : 9, color: p.ink };
    const base = flow.y + h / 2 + 3.3;
    c.text(shorten(c, row.label, area.w - valueWidth - 18, style), right - valueWidth - 8, base, { ...style, align: 'right' });
    c.text(row.value, right - 8, base, { ...style, align: 'right' });
    flow.y += h;
  });

  const words = wordsBlock(pen, { x: area.x + 10, w: area.w - 20 });
  if (words) {
    flow.ensure(words.height + 12);
    box(area.x, flow.y, area.w, words.height + 12);
    words.draw(flow.y + 7);
    flow.y += words.height + 12;
  }

  // How to pay on the left, signature on the right
  const left: Area = { x: area.x + 10, w: split - area.x - 20 };
  const pay = present([bankBlock(pen, left), upiBlock(pen, left)]);
  const sign = signatureBlock(pen, { x: split + 14, w: right - split - 24 });
  if (pay.length > 0 || sign) {
    const payHeight = pay.reduce((h, b) => h + b.height + 10, 10);
    const h = Math.max(payHeight, (sign?.height ?? 0) + 30);
    flow.ensure(h);
    box(area.x, flow.y, split - area.x, h);
    box(split, flow.y, right - split, h);
    drawStack(pay, flow.y + 9, 10);
    if (sign) {
      const forStyle = { size: 8.5, color: p.ink };
      c.text(shorten(c, `For ${v.business.name}`, right - split - 24, forStyle), right - 10, flow.y + 16, { ...forStyle, align: 'right' });
      sign.draw(flow.y + h - sign.height - 6);
    }
    flow.y += h;
  }

  if (v.payments.length > 0) {
    flow.y += 14;
    drawPayments(pen, flow, area);
  }
  flow.y += 14;
  drawTerms(pen, flow, area);
};

const letterhead: Layout = (pen) => {
  const { c, v, p } = pen;
  const area = { x: 44, w: c.width - 88 };
  const right = area.x + area.w;
  const contact = [v.business.address, ...v.business.contact].filter(Boolean).join('  •  ');

  const paintPaper = () => {
    c.rect(0, 0, c.width, 9, { fill: p.accent });
    c.rect(0, 9, c.width, 3, { fill: mix(p.accent, '#ffffff', 0.55) });
    const foot = contact ? 34 : 9;
    c.rect(0, c.height - foot, c.width, foot, { fill: p.accent });
    let size = 8.5;
    while (size > 6.5 && c.measure(contact, { size }) > area.w) size -= 0.25;
    const style = { size, color: p.onAccent };
    const lines = wrapParts(c, contact, area.w, style).slice(0, 2);
    c.lines(lines, c.width / 2, c.height - (lines.length > 1 ? 20 : 14), 9.5, { ...style, align: 'center' });
  };

  paintPaper();
  const shift = logoLeft(pen, area.x, 36, 100, 50);
  const name = fitText(c, v.business.name, 290 - shift, 'display', 20);
  const nameY = shift ? 36 + 25 + name.size * 0.35 - ((name.lines.length - 1) * name.size * 1.2) / 2 : 56;
  c.lines(name.lines, area.x + shift, nameY, name.size * 1.2, { font: 'display', size: name.size, color: p.ink });
  c.text(v.title.toUpperCase(), right, 58, { font: 'display', size: 17, color: p.accentText, tracking: 1, align: 'right' });
  const number = { size: 10, color: p.muted };
  c.text(shorten(c, v.number, 180, number), right, 74, { ...number, align: 'right' });

  // Two cards
  const top = Math.max(nameY + (name.lines.length - 1) * name.size * 1.2, shift ? 86 : 0, 78) + 18;
  const factsWidth = 170;
  const whoWidth = area.w - factsWidth - 12;
  const paint = () => {
    const end = party(pen, area.x + 14, top + 19, whoWidth - 28, { label: p.accentText });
    let fy = top + 20;
    for (const fact of v.facts) {
      const x = area.x + whoWidth + 12;
      c.text(fact.label, x + 14, fy, { size: 9, color: p.muted });
      c.text(fact.value, right - 14, fy, { font: 'bold', size: 9, color: p.ink, align: 'right' });
      fy += 15;
    }
    if (v.status) {
      c.text('Status', area.x + whoWidth + 26, fy + 1, { size: 9, color: p.muted });
      pill(pen, right - 14, fy - 9, 'right');
      fy += 17;
    }
    return Math.max(end, fy) - top;
  };
  const height = c.dry(paint);
  c.rect(area.x, top, whoWidth, height, { fill: p.tint, radius: 6 });
  c.rect(area.x + whoWidth + 12, top, factsWidth, height, { fill: p.tint, radius: 6 });
  paint();

  const flow = new Flow(c, top + height + 18, 40, c.height - 62, paintPaper);
  drawItems(pen, flow, area, {
    padY: 7,
    headFill: p.accent,
    headColor: p.onAccent,
    headRadius: 5,
    rowLine: p.line,
  });
  closing(pen, flow, area, { kind: 'bar', fill: p.accent, color: p.onAccent, radius: 6 }, { words: true });
};

const LAYOUTS: Record<DocumentLayoutTemplate, Layout> = {
  classic,
  modern,
  compact,
  elegant,
  bold,
  minimal,
  sidebar,
  traditional,
  letterhead,
};

export function drawDocument(pen: Pen): void {
  const { c, v, p } = pen;
  // A layout saved by a newer version still prints
  (LAYOUTS[v.template] ?? classic)(pen);

  const pages = c.pageCount;
  if (pages < 2) return;
  const y = c.height - (v.template === 'letterhead' ? 44 : 24);
  for (let i = 0; i < pages; i += 1) {
    c.setPage(i);
    c.text(`${v.number}  •  Page ${i + 1} of ${pages}`, c.width - 34, y, {
      size: 7.5,
      color: p.muted,
      align: 'right',
    });
  }
}
