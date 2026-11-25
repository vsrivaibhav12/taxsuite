/**
 * Display formatting for decimal strings (R6). The value is never converted to a
 * JavaScript number: the integer part is grouped through BigInt using the Indian
 * system (12,34,567) and the fraction is kept exactly as received.
 */
const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

export function formatInr(value: string | null | undefined, symbol = false): string {
  if (value === null || value === undefined) return '—';
  const match = DECIMAL.exec(value.trim());
  if (!match) return '—';
  const [, sign = '', integer = '0', fraction] = match;
  const digits = BigInt(integer).toString();
  let grouped: string;
  if (digits.length <= 3) {
    grouped = digits;
  } else {
    const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${head},${digits.slice(-3)}`;
  }
  return `${sign}${symbol ? '₹' : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}
