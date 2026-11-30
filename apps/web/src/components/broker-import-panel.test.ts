import { describe, expect, it } from 'vitest';
import type { components } from '@taxsuite/api-client';
import { parseBrokerStatement } from '../lib/broker-import';
import { existingKeys, tradeKey } from './broker-import-panel';

type CapitalTransaction = components['schemas']['CapitalTransaction'];

describe('broker import duplicate detection', () => {
  it('matches a stored row whose amounts carry four decimals', () => {
    const csv =
      'Symbol,ISIN,Entry Date,Exit Date,Quantity,Buy Value,Sell Value\nINFY,INE009A01021,2024-05-10,2025-09-01,10,15000,17250.50\n';
    const [trade] = parseBrokerStatement(csv, 2025).trades;
    const stored = {
      assetIdentifier: 'INE009A01021',
      acquisitionDate: '2024-05-10',
      transferDate: '2025-09-01',
      quantity: '10.00000000',
      grossConsideration: '17250.5000',
      acquisitionCost: '15000.0000',
    } as unknown as CapitalTransaction;
    expect(existingKeys([stored]).has(tradeKey(trade!))).toBe(true);
    expect(
      existingKeys([{ ...stored, grossConsideration: '17250.6000' } as CapitalTransaction]).has(
        tradeKey(trade!),
      ),
    ).toBe(false);
  });
});
