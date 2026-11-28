import { describe, expect, it } from 'vitest';
import { syntheticTrialBalance } from './books-fixture';
import {
  classifyPrimaryGroup,
  deriveStatements,
  parseTrialBalanceCsv,
  parseTrialBalanceJson,
} from './books-trial-balance';
import { HttpTallySource } from './tally-connector';
import { UnconfiguredTallySource, resolveTallyConnectorUrl, tallySourceFromEnv } from './books';

describe('trial balance statements (accounting tie-outs, A-041)', () => {
  it('ties out the hand-worked synthetic books', () => {
    const s = deriveStatements(syntheticTrialBalance().ledgers);
    expect(s.trialBalance).toEqual({
      totalDebit: '1670000.00',
      totalCredit: '1670000.00',
      difference: '0.00',
    });
    expect(s.profitAndLoss).toEqual({
      income: '1020000.00',
      expense: '920000.00',
      netProfit: '100000.00',
    });
    expect(s.balanceSheet).toEqual({
      assets: '750000.00',
      liabilities: '650000.00',
      difference: '0.00',
    });
    expect(s.unclassifiedGroups).toEqual([]);
  });

  it('reports a trial balance that does not balance and groups it cannot classify', () => {
    const tb = syntheticTrialBalance();
    tb.ledgers[4] = { ...tb.ledgers[4]!, closing: { amount: '91000.00', side: 'DR' } };
    tb.ledgers.push({
      ...tb.ledgers[0]!,
      ledgerName: 'Mystery',
      primaryGroup: 'Not A Tally Group',
    });
    const s = deriveStatements(tb.ledgers);
    expect(s.trialBalance.difference).not.toBe('0.00');
    expect(s.unclassifiedGroups).toEqual(['Not A Tally Group']);
  });

  it('classifies Tally primary groups and leaves unknown ones unclassified', () => {
    expect(classifyPrimaryGroup('Sales Accounts')).toBe('INCOME');
    expect(classifyPrimaryGroup('  indirect expenses ')).toBe('EXPENSE');
    expect(classifyPrimaryGroup('Fixed Assets')).toBe('ASSET');
    expect(classifyPrimaryGroup('Whatever')).toBeUndefined();
  });
});

describe('trial balance parsers', () => {
  it('round-trips the normalised JSON form', () => {
    const tb = syntheticTrialBalance();
    expect(parseTrialBalanceJson(JSON.stringify(tb))).toEqual(tb);
  });

  it('refuses a balance without an explicit Dr/Cr side', () => {
    const tb = JSON.parse(JSON.stringify(syntheticTrialBalance()));
    delete tb.ledgers[0].closing.side;
    expect(() => parseTrialBalanceJson(JSON.stringify(tb))).toThrow(/DR or CR/);
  });

  it('refuses duplicate ledgers, bad dates and a wrong schema version', () => {
    const tb = syntheticTrialBalance();
    tb.ledgers.push({ ...tb.ledgers[0]! });
    expect(() => parseTrialBalanceJson(JSON.stringify(tb))).toThrow(/appears twice/);
    expect(() =>
      parseTrialBalanceJson(
        JSON.stringify({ ...syntheticTrialBalance(), periodStart: '2025-02-30' }),
      ),
    ).toThrow(/calendar date/);
    expect(() =>
      parseTrialBalanceJson(JSON.stringify({ ...syntheticTrialBalance(), schemaVersion: 'x' })),
    ).toThrow(/schemaVersion/);
  });

  it('parses the CSV fallback including quoted names', () => {
    const csv = [
      'Company,Synthetic Traders (test)',
      'Period Start,2025-04-01',
      'Period End,2026-03-31',
      'Ledger,Group,Primary Group,Opening,Opening Dr/Cr,Debit,Credit,Closing,Closing Dr/Cr',
      '"Cash, petty",Cash-in-hand,Current Assets,0,DR,100.50,0,100.50,DR',
      'Sales,Sales Accounts,Sales Accounts,0,CR,0,100.50,100.50,CR',
    ].join('\n');
    const tb = parseTrialBalanceCsv(csv);
    expect(tb.ledgers[0]?.ledgerName).toBe('Cash, petty');
    expect(deriveStatements(tb.ledgers).trialBalance.difference).toBe('0.00');
    expect(() => parseTrialBalanceCsv(csv.replace(',DR,100.50,0', ',,100.50,0'))).toThrow(
      /DR or CR/,
    );
  });
});

describe('Tally connector slot', () => {
  it('accepts only loopback addresses without credentials', () => {
    expect(resolveTallyConnectorUrl('http://127.0.0.1:9000/').url).toBe('http://127.0.0.1:9000');
    expect(resolveTallyConnectorUrl('http://localhost:9000').url).toBe('http://localhost:9000');
    expect(resolveTallyConnectorUrl('http://[::1]:9000').url).toBeDefined();
    for (const bad of [
      'http://10.0.0.5:9000',
      'https://tally.example.com',
      'http://169.254.169.254',
      'ftp://127.0.0.1',
      'http://user:pw@127.0.0.1',
      'nonsense',
      '',
      undefined,
    ]) {
      expect(resolveTallyConnectorUrl(bad).url).toBeUndefined();
    }
  });

  it('reports itself honestly when unconfigured and wires the live client for a loopback address', async () => {
    expect(tallySourceFromEnv(undefined)).toBeInstanceOf(UnconfiguredTallySource);
    expect((await tallySourceFromEnv(undefined).handshake()).status).toBe('NOT_CONFIGURED');
    await expect(
      tallySourceFromEnv(undefined).fetchTrialBalance({ start: '2025-04-01', end: '2026-03-31' }),
    ).rejects.toThrow(/not available/);
    expect(tallySourceFromEnv('http://127.0.0.1:4318')).toBeInstanceOf(HttpTallySource);
    expect(tallySourceFromEnv('http://10.0.0.5:4318')).toBeInstanceOf(UnconfiguredTallySource);
  });
});
