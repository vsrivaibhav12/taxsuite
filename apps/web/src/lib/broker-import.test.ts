import { describe, expect, it } from 'vitest';
import {
  brokerTradePayload,
  parseBrokerDate,
  parseBrokerStatement,
  parseCsvRows,
  parsePaise,
} from './broker-import';

const ZERODHA = [
  'Client ID,AB1234',
  'Tax P&L Statement for Equity from 2025-04-01 to 2026-03-31',
  '',
  'Symbol,ISIN,Entry Date,Exit Date,Quantity,Buy Value,Sell Value,Profit,Period of Holding,Fair Market Value,Taxable Profit',
  'INFY,INE009A01021,2024-05-10,2025-09-01,10,"15,000.00","17,250.50",2250.50,479,0,2250.50',
  'RELIANCE,INE002A01018,2017-06-01,2025-10-15,5,5000,9000,4000,3000,6500,2500',
  'TCS,INE467B01029,2025-06-01,2025-12-01,2,7000,6500,-500,183,0,-500',
  'OLDSALE,INE000000011,2023-01-01,2025-03-31,1,100,200,100,800,0,100',
  'NIFTY25JUNFUT,,2025-06-01,2025-06-20,50,100,200,100,19,0,100',
  'Total,,,,,,,,,,',
].join('\n');

describe('broker statement parsing', () => {
  it('reads a Zerodha-style tax P&L under a title block', () => {
    const result = parseBrokerStatement(ZERODHA, 2025);
    expect(result.problem).toBeNull();
    expect(result.profile).toBe('ZERODHA_TAX_PNL');
    expect(result.trades.map((trade) => trade.symbol)).toEqual(['INFY', 'RELIANCE', 'TCS']);
    const infy = result.trades[0]!;
    expect(infy).toMatchObject({
      isin: 'INE009A01021',
      buyDate: '2024-05-10',
      sellDate: '2025-09-01',
      quantity: '10',
      buyValue: '15000.00',
      sellValue: '17250.50',
      needsFmv: false,
    });
  });

  it('leaves out a sale in another year and a derivative, and says why', () => {
    const result = parseBrokerStatement(ZERODHA, 2025);
    expect(result.skipped).toEqual([
      { line: 8, reason: 'Sold on 2025-03-31, outside FY 2025-26.' },
    ]);
    expect(result.derivativeRows).toBe(1);
  });

  it('carries a stated fair market value and flags a pre-2018 purchase without one', () => {
    const result = parseBrokerStatement(ZERODHA, 2025);
    const reliance = result.trades[1]!;
    expect(reliance.fmv31Jan2018).toBe('6500.00');
    expect(reliance.needsFmv).toBe(false);
    const noFmv = parseBrokerStatement(
      'Symbol,Buy Date,Sell Date,Qty,Buy Value,Sell Value\nHDFC,2016-01-01,2025-08-01,3,3000,9000\n',
      2025,
    );
    expect(noFmv.trades[0]!.needsFmv).toBe(true);
  });

  it('reads another broker by meaning: prices times quantity, day-first dates, bracketed losses', () => {
    const csv = [
      'Scrip Name,Purchase Date,Sale Date,Quantity Sold,Buy Price,Sell Price',
      'WIPRO,10/05/2025,20/11/2025,7,452.35,470.10',
    ].join('\n');
    const result = parseBrokerStatement(csv, 2025);
    expect(result.profile).toBe('GENERIC');
    expect(result.trades[0]).toMatchObject({
      buyDate: '2025-05-10',
      sellDate: '2025-11-20',
      buyValue: '3166.45',
      sellValue: '3290.70',
    });
  });

  it('refuses a report without the columns it needs instead of guessing', () => {
    expect(parseBrokerStatement('Symbol,Qty\nA,1\n', 2025).problem).toMatch(/header row/);
    expect(
      parseBrokerStatement('Symbol,Buy Date,Sell Date,Qty\nA,2025-05-01,2025-06-01,1\n', 2025)
        .problem,
    ).toMatch(/buy value or buy price/);
  });

  it('skips a row it cannot read, with the line number', () => {
    const csv =
      'Symbol,Buy Date,Sell Date,Qty,Buy Value,Sell Value\nA,notadate,2025-06-01,1,10,20\n';
    expect(parseBrokerStatement(csv, 2025).skipped[0]).toMatchObject({ line: 2 });
  });
});

describe('broker value parsing', () => {
  it('parses dates strictly', () => {
    expect(parseBrokerDate('2025-02-30')).toBeNull();
    expect(parseBrokerDate('31-Mar-2026')).toBe('2026-03-31');
    expect(parseBrokerDate('5 Jan 25')).toBe('2025-01-05');
    expect(parseBrokerDate('2025-04-01 09:15:00')).toBe('2025-04-01');
  });

  it('parses money exactly', () => {
    expect(parsePaise('₹1,234.5')).toBe(123450n);
    expect(parsePaise('(100.00)')).toBe(-10000n);
    expect(parsePaise('1.005')).toBe(101n);
    expect(parsePaise('abc')).toBeNull();
  });

  it('keeps quoted commas and a byte-order mark out of the cells', () => {
    expect(parseCsvRows('\uFEFFa,"b,c"\n1,2')).toEqual([
      ['a', 'b,c'],
      ['1', '2'],
    ]);
  });
});

describe('broker trade payload', () => {
  it('builds a listed-equity transfer with STT paid and the grandfathering value', () => {
    const [infy, reliance] = parseBrokerStatement(ZERODHA, 2025).trades;
    const payload = brokerTradePayload(reliance!, { sourceDocumentId: null, fileName: 'pnl.csv' });
    expect(payload).toMatchObject({
      assetClass: 'LISTED_EQUITY',
      transactionType: 'TRANSFER',
      acquisitionCost: '5000.00',
      grossConsideration: '9000.00',
      details: { sttPaid: true, fmv31Jan2018: '6500.00', assetDescription: 'RELIANCE' },
    });
    expect(payload.sourceReference).toBe('Broker statement pnl.csv line 6');
    expect(brokerTradePayload(infy!, { sourceDocumentId: null }).details).not.toHaveProperty(
      'fmv31Jan2018',
    );
  });
});
