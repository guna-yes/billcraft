type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = parseInt(m?.[1] ?? '2563eb', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: number[]) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Blends `amount` (0 to 1) of the second colour into the first. */
export function mix(from: string, to: string, amount: number): string {
  const a = parse(from);
  const b = parse(to);
  return toHex(a.map((v, i) => v + (b[i]! - v) * amount));
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const INK = '#0f172a';

/** White or dark text, whichever can be read on the given background. */
export function textOn(background: string): string {
  return contrast('#ffffff', background) >= 3 ? '#ffffff' : INK;
}

/** The accent colour, darkened until it can be read as text on white (e.g. yellow). */
export function readableOnWhite(accent: string): string {
  let color = mix(accent, accent, 0);
  for (let i = 0; i < 10 && contrast(color, '#ffffff') < 4.5; i += 1) {
    color = mix(color, INK, 0.15);
  }
  return color;
}
