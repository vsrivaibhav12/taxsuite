export interface ParsedAcknowledgement {
  acknowledgementNumber: string;
  /** ISO date (YYYY-MM-DD) when the page showed a filing date, otherwise null. */
  filedOn: string | null;
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function isoDate(day: string, month: string, year: string): string | null {
  const mm = /^\d+$/.test(month) ? month.padStart(2, '0') : MONTHS[month.slice(0, 3).toLowerCase()];
  const dd = day.padStart(2, '0');
  if (!mm || Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return null;
  return `${year}-${mm}-${dd}`;
}

/**
 * Reads the acknowledgement number and filing date from the text of the portal's confirmation
 * page. The wording is an assumption (UNVERIFIED against the live portal), so the preparer always
 * sees the values and confirms them before anything is recorded.
 */
export function parseAcknowledgement(pageText: string): ParsedAcknowledgement | null {
  const text = pageText.replace(/\s+/g, ' ');
  const number = /acknowledg(?:e)?ment\s*(?:number|no\.?)\s*[:-]?\s*(\d{15})\b/i.exec(text);
  if (!number?.[1]) return null;

  const dateAfterLabel =
    /(?:date\s+of\s+filing|filed\s+on|filing\s+date)\s*[:-]?\s*(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ ,]+(\d{4})/i.exec(
      text,
    );
  const filedOn = dateAfterLabel
    ? isoDate(dateAfterLabel[1] ?? '', dateAfterLabel[2] ?? '', dateAfterLabel[3] ?? '')
    : null;
  return { acknowledgementNumber: number[1], filedOn };
}
