/**
 * Display formatting for instants. A fixed locale and the firm's time zone keep the
 * server render and the browser render identical (no hydration mismatch) and give
 * every reviewer the same text regardless of their machine settings.
 */
const DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_TIME.format(date);
}

const COUNT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Whole-number counts such as byte sizes. Never use for money (R6): see formatInr. */
export function formatCount(value: number): string {
  return COUNT.format(value);
}
