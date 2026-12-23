const SMALL = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen',
  'Eighteen', 'Nineteen',
];
const TENS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety',
];

function numberInWords(n: number): string {
  if (n < 20) return SMALL[n]!;
  if (n < 100) return [TENS[Math.floor(n / 10)], SMALL[n % 10]].filter(Boolean).join(' ');
  for (const [size, name] of [
    [10_000_000, 'Crore'],
    [100_000, 'Lakh'],
    [1_000, 'Thousand'],
    [100, 'Hundred'],
  ] as const) {
    if (n >= size) {
      return [numberInWords(Math.floor(n / size)), name, numberInWords(n % size)]
        .filter(Boolean)
        .join(' ');
    }
  }
  return '';
}

/**
 * A rupee amount as written on Indian invoices, e.g.
 * `Rupees One Lakh Eighteen Thousand and Fifty Paise Only`.
 * Returns an empty string for other currencies, so the line can be left out.
 */
export function amountInWords(amount: number, currency = 'INR'): string {
  if (currency.trim().toUpperCase() !== 'INR') return '';
  if (!Number.isFinite(amount) || amount < 0) return '';
  const paise = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(paise)) return '';
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  const words = [
    rupees > 0 || rest === 0 ? `Rupees ${numberInWords(rupees) || 'Zero'}` : '',
    rest > 0 ? `${numberInWords(rest)} Paise` : '',
  ].filter(Boolean);
  return `${words.join(' and ')} Only`;
}
