/**
 * Broker realised-profit statements (CSV) to capital-transaction proposals. Nothing here reads a
 * network or the case: it turns the text of a file into trades, says which rows it left out and why,
 * and builds the payload each trade would be recorded with. Amounts are exact paise (BigInt); no
 * floating point touches a value.
 *
 * Column names are matched by meaning, not by one broker's exact header, because each broker words
 * its trade-wise report differently. A report that has no usable columns is refused with the list of
 * what is missing rather than guessed at. The named "Zerodha Tax P&L" profile and the aliases are
 * written from the columns those reports are documented to carry and have not been checked against a
 * live export of every broker; an owner check with a real file is needed before relying on a broker
 * other than the one tested. Only a trade-wise equity report is read: F&O, commodity and currency
 * rows are counted and left out, because they are business income, not capital gains.
 */

export type BrokerField =
  | 'symbol'
  | 'isin'
  | 'buyDate'
  | 'sellDate'
  | 'quantity'
  | 'buyValue'
  | 'sellValue'
  | 'buyPrice'
  | 'sellPrice'
  | 'fmv'
  | 'stt'
  | 'segment';

const ALIASES: Readonly<Record<BrokerField, readonly string[]>> = Object.freeze({
  symbol: [
    'symbol',
    'scripname',
    'scrip',
    'scripsymbol',
    'securityname',
    'security',
    'stockname',
    'stock',
    'instrument',
    'companyname',
    'assetname',
    'name',
    'scriptname',
    'fundname',
    'schemename',
  ],
  isin: ['isin', 'isincode'],
  buyDate: [
    'entrydate',
    'buydate',
    'purchasedate',
    'dateofpurchase',
    'acquisitiondate',
    'buytradedate',
    'boughtdate',
    'purchasedon',
    'datepurchased',
    'buydt',
  ],
  sellDate: [
    'exitdate',
    'selldate',
    'saledate',
    'dateofsale',
    'transferdate',
    'selltradedate',
    'solddate',
    'datesold',
    'selldt',
    'redemptiondate',
  ],
  quantity: [
    'quantity',
    'qty',
    'quantitysold',
    'soldquantity',
    'units',
    'unitssold',
    'sellquantity',
  ],
  buyValue: [
    'buyvalue',
    'purchasevalue',
    'costofacquisition',
    'buyamount',
    'purchaseamount',
    'totalcost',
    'buycost',
    'costvalue',
    'acquisitioncost',
    'purchasecost',
    'costofpurchase',
  ],
  sellValue: [
    'sellvalue',
    'salevalue',
    'salesvalue',
    'sellamount',
    'saleamount',
    'saleproceeds',
    'proceeds',
    'sellproceeds',
    'salesconsideration',
    'saleconsideration',
    'redemptionvalue',
    'redemptionamount',
  ],
  buyPrice: [
    'buyprice',
    'purchaseprice',
    'buyrate',
    'avgbuyprice',
    'averagebuyprice',
    'purchaserate',
  ],
  sellPrice: ['sellprice', 'saleprice', 'sellrate', 'avgsellprice', 'averagesellprice', 'salerate'],
  fmv: [
    'fairmarketvalue',
    'fmv',
    'fmv31jan2018',
    'fmvason31jan2018',
    'fmvon31012018',
    'fmvason31012018',
    'grandfatheredvalue',
    'fmvason31stjanuary2018',
  ],
  stt: ['stt', 'securitiestransactiontax', 'sttamount'],
  segment: ['segment', 'exchangesegment', 'producttype', 'assetclass', 'instrumenttype'],
});

const norm = (header: string): string => header.toLowerCase().replace(/[^a-z0-9]/g, '');

export interface ParsedTrade {
  symbol: string;
  isin: string | null;
  buyDate: string;
  sellDate: string;
  /** Decimal text, as the broker states it. */
  quantity: string;
  /** Two-decimal rupee amounts. */
  buyValue: string;
  sellValue: string;
  fmv31Jan2018: string | null;
  stt: string | null;
  /** Acquired before 1 Feb 2018 with no fair market value given: the s.112A cost needs it. */
  needsFmv: boolean;
  /** 1-based line of the file, for the source reference. */
  line: number;
}

export interface SkippedRow {
  line: number;
  reason: string;
}

export interface BrokerParseResult {
  profile: 'ZERODHA_TAX_PNL' | 'GENERIC';
  trades: ParsedTrade[];
  skipped: SkippedRow[];
  /** Why the file could not be read at all, when it could not. */
  problem: string | null;
  derivativeRows: number;
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] as string;
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && body[index + 1] === '\n') index += 1;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

const MONTHS: Readonly<Record<string, string>> = Object.freeze({
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
});

function validIso(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** ISO, day-first numeric (India), or day-month-name dates; anything else is refused, never guessed. */
export function parseBrokerDate(raw: string): string | null {
  const text = raw.trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return validIso(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) return validIso(Number(match[3]), Number(match[2]), Number(match[1]));
  match = /^(\d{1,2})[-/ .]([A-Za-z]{3,4})[-/ .,]*(\d{2}|\d{4})$/.exec(text);
  if (match) {
    const month = MONTHS[(match[2] as string).toLowerCase()];
    if (!month) return null;
    const year = match[3]!.length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    return validIso(year, Number(month), Number(match[1]));
  }
  return null;
}

/** Exact paise from a broker amount: commas, rupee signs and bracketed negatives are accepted. */
export function parsePaise(raw: string): bigint | null {
  let text = raw.trim().replace(/[₹,\s]|Rs\.?/gi, '');
  if (text === '') return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(2, '0');
  // Beyond two decimals the value is rounded half up, as the portal does.
  let paise = BigInt(match[1] as string) * 100n + BigInt(fraction.slice(0, 2));
  if (fraction.length > 2 && Number(fraction[2]) >= 5) paise += 1n;
  return negative ? -paise : paise;
}

const text2 = (paise: bigint): string => {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  return `${negative ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
};

function quantityText(raw: string): string | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,8})?$/.test(cleaned)) return null;
  return cleaned.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function mulQuantity(quantity: string, pricePaise: bigint): bigint {
  const [whole = '0', fraction = ''] = quantity.split('.');
  const scale = 10n ** BigInt(fraction.length);
  const units = BigInt(whole + fraction);
  const product = units * pricePaise;
  // Half-up division by the quantity's decimal scale.
  return (product * 2n + scale) / (scale * 2n);
}

const DERIVATIVE =
  /(fut|opt)\b|\d(ce|pe)\b|\b(fut|opt|ce|pe)\b|futures?|options?|commodity|currency|fno|f&o|mcx|cds/i;

/**
 * Reads a trade-wise realised-profit CSV. `yearStart` is the calendar year the financial year
 * begins in (2025 for FY 2025-26); only trades sold inside it are returned.
 */
export function parseBrokerStatement(textInput: string, yearStart: number): BrokerParseResult {
  const rows = parseCsvRows(textInput);
  const empty = (problem: string): BrokerParseResult => ({
    profile: 'GENERIC',
    trades: [],
    skipped: [],
    problem,
    derivativeRows: 0,
  });

  // The header is the first row that names a date column and a quantity; brokers put a title and
  // client details above it.
  let headerIndex = -1;
  let columns: Partial<Record<BrokerField, number>> = {};
  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const found: Partial<Record<BrokerField, number>> = {};
    (rows[index] ?? []).forEach((header, position) => {
      const key = norm(header);
      for (const field of Object.keys(ALIASES) as BrokerField[]) {
        if (found[field] === undefined && ALIASES[field].includes(key)) found[field] = position;
      }
    });
    if (
      found.buyDate !== undefined &&
      found.sellDate !== undefined &&
      found.quantity !== undefined
    ) {
      headerIndex = index;
      columns = found;
      break;
    }
  }
  if (headerIndex < 0) {
    return empty(
      'No header row with a buy date, a sell date and a quantity was found. Export the trade-wise realised profit and loss report as CSV.',
    );
  }
  const missing: string[] = [];
  if (columns.symbol === undefined) missing.push('symbol or scrip name');
  if (columns.buyValue === undefined && columns.buyPrice === undefined)
    missing.push('buy value or buy price');
  if (columns.sellValue === undefined && columns.sellPrice === undefined)
    missing.push('sell value or sell price');
  if (missing.length > 0) return empty(`The report has no column for: ${missing.join(', ')}.`);

  const headers = (rows[headerIndex] ?? []).map(norm);
  const zerodha =
    headers.includes('entrydate') &&
    headers.includes('exitdate') &&
    headers.includes('periodofholding');

  const trades: ParsedTrade[] = [];
  const skipped: SkippedRow[] = [];
  let derivativeRows = 0;
  const fyStart = `${yearStart}-04-01`;
  const fyEnd = `${yearStart + 1}-03-31`;

  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    const line = index + 1;
    if (row.every((cell) => cell.trim() === '')) continue;
    const cell = (field: BrokerField): string => {
      const position = columns[field];
      return position === undefined ? '' : (row[position] ?? '').trim();
    };
    const symbol = cell('symbol');
    if (/^total/i.test(symbol) || (cell('buyDate') === '' && cell('sellDate') === '')) continue;
    if (DERIVATIVE.test(`${symbol} ${cell('segment')}`)) {
      derivativeRows += 1;
      continue;
    }
    const buyDate = parseBrokerDate(cell('buyDate'));
    const sellDate = parseBrokerDate(cell('sellDate'));
    const quantity = quantityText(cell('quantity'));
    if (!buyDate || !sellDate) {
      skipped.push({ line, reason: 'A date could not be read; use day-month-year or YYYY-MM-DD.' });
      continue;
    }
    if (!quantity || /^0+(\.0+)?$/.test(quantity)) {
      skipped.push({ line, reason: 'The quantity is missing or not a positive number.' });
      continue;
    }
    if (sellDate < buyDate) {
      skipped.push({ line, reason: 'The sell date is before the buy date.' });
      continue;
    }
    if (sellDate < fyStart || sellDate > fyEnd) {
      skipped.push({
        line,
        reason: `Sold on ${sellDate}, outside FY ${yearStart}-${String(yearStart + 1).slice(2)}.`,
      });
      continue;
    }
    const price = (field: 'buyPrice' | 'sellPrice'): bigint | null => {
      const paise = parsePaise(cell(field));
      return paise === null ? null : mulQuantity(quantity, paise);
    };
    const buy = columns.buyValue !== undefined ? parsePaise(cell('buyValue')) : price('buyPrice');
    const sell =
      columns.sellValue !== undefined ? parsePaise(cell('sellValue')) : price('sellPrice');
    if (buy === null || sell === null || buy < 0n || sell < 0n) {
      skipped.push({ line, reason: 'The buy or sell amount is missing or not a valid amount.' });
      continue;
    }
    const fmvPaise = cell('fmv') === '' ? null : parsePaise(cell('fmv'));
    const sttPaise = cell('stt') === '' ? null : parsePaise(cell('stt'));
    trades.push({
      symbol: symbol.slice(0, 120),
      isin: /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(cell('isin').toUpperCase())
        ? cell('isin').toUpperCase()
        : null,
      buyDate,
      sellDate,
      quantity,
      buyValue: text2(buy),
      sellValue: text2(sell),
      fmv31Jan2018: fmvPaise !== null && fmvPaise > 0n ? text2(fmvPaise) : null,
      stt: sttPaise !== null && sttPaise > 0n ? text2(sttPaise) : null,
      needsFmv: buyDate < '2018-02-01' && !(fmvPaise !== null && fmvPaise > 0n),
      line,
    });
  }
  return {
    profile: zerodha ? 'ZERODHA_TAX_PNL' : 'GENERIC',
    trades,
    skipped,
    problem: trades.length === 0 && skipped.length === 0 ? 'The report has no trade rows.' : null,
    derivativeRows,
  };
}

/** The payload one trade is recorded with. Broker equity trades are exchange trades, so STT is paid. */
export function brokerTradePayload(
  trade: ParsedTrade,
  options: { sourceDocumentId: string | null; fmvOverride?: string; fileName?: string },
) {
  const fmv = options.fmvOverride ?? trade.fmv31Jan2018;
  return {
    assetClass: 'LISTED_EQUITY',
    assetIdentifier: trade.isin ?? trade.symbol,
    transactionType: 'TRANSFER' as const,
    acquisitionDate: trade.buyDate,
    transferDate: trade.sellDate,
    quantity: trade.quantity,
    grossConsideration: trade.sellValue,
    transferExpenses: '0.00',
    acquisitionCost: trade.buyValue,
    improvementCost: '0.00',
    sttAmount: trade.stt ?? '0.00',
    sourceDocumentId: options.sourceDocumentId,
    sourceReference: `Broker statement ${options.fileName ?? ''} line ${trade.line}`
      .replace('  ', ' ')
      .slice(0, 300),
    details: {
      assetDescription: trade.symbol,
      sttPaid: true,
      source: 'BROKER_IMPORT',
      ...(fmv ? { fmv31Jan2018: fmv } : {}),
    },
  };
}
