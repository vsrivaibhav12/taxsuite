import { formatDecimal, parseMoney } from '../money';
import { CalculationTraceBuilder } from '../trace';
import { IssueCollector } from '../computation/blockers';
import type { RuleParameterReader } from '../computation/parameters';
import { computeCess } from '../computation/cess';
import { computeRebate } from '../computation/rebate';
import { computeSlabTax, readSlabs } from '../computation/slabs';
import { computeSurcharge } from '../computation/surcharge';
import { StageGraph } from './graph';

/**
 * The normal-rate tax chain as a stage graph, for incomes with no special-rate gains:
 *
 *   totalIncome -> slabTax -> rebate -> taxAfterRebate -> surcharge -> cess -> liabilityBeforeRounding
 *
 * Every stage calls the same function computeTaxCase calls, so the graph can only differ from
 * the engine in wiring, which the differential test checks. Money values are decimal strings.
 * Cases with special-rate income (ss.111A, 112, 112A, VDA) are out of scope for this chain and
 * must go through the engine: the mixed-surcharge stage is not yet a graph stage.
 */
export function buildNormalTaxChain(args: {
  reader: RuleParameterReader;
  regime: string;
  totalIncome: string;
  ageCategory?: 'GENERAL' | 'SENIOR' | 'SUPER_SENIOR';
}): StageGraph<string> {
  const { reader, regime, ageCategory } = args;
  const issues = new IssueCollector();
  const trace = new CalculationTraceBuilder();
  const bands = readSlabs(reader, regime, issues, ageCategory ?? 'GENERAL');
  const money = (value: string) => parseMoney(value);

  return new StageGraph<string>([
    { id: 'totalIncome', deps: [], compute: () => args.totalIncome },
    {
      id: 'slabTax',
      deps: ['totalIncome'],
      compute: (i) =>
        formatDecimal(
          computeSlabTax({
            totalIncome: money(i['totalIncome'] as string),
            regime,
            bands,
            reader,
            trace,
            ageCategory,
          }),
        ),
    },
    {
      id: 'rebate',
      deps: ['slabTax', 'totalIncome'],
      compute: (i) =>
        formatDecimal(
          computeRebate({
            taxBeforeRebate: money(i['slabTax'] as string),
            totalIncome: money(i['totalIncome'] as string),
            regime,
            reader,
            trace,
            issues,
          }),
        ),
    },
    {
      id: 'taxAfterRebate',
      deps: ['slabTax', 'rebate'],
      compute: (i) =>
        formatDecimal(money(i['slabTax'] as string).minus(money(i['rebate'] as string))),
    },
    {
      id: 'surcharge',
      deps: ['taxAfterRebate', 'totalIncome'],
      compute: (i) =>
        formatDecimal(
          computeSurcharge({
            taxAfterRebate: money(i['taxAfterRebate'] as string),
            totalIncome: money(i['totalIncome'] as string),
            regime,
            slabs: bands,
            reader,
            trace,
            issues,
          }),
        ),
    },
    {
      id: 'cess',
      deps: ['taxAfterRebate', 'surcharge'],
      compute: (i) =>
        formatDecimal(
          computeCess({
            taxPlusSurcharge: money(i['taxAfterRebate'] as string).plus(
              money(i['surcharge'] as string),
            ),
            reader,
            trace,
            issues,
          }),
        ),
    },
    {
      id: 'liabilityBeforeRounding',
      deps: ['taxAfterRebate', 'surcharge', 'cess'],
      compute: (i) =>
        formatDecimal(
          money(i['taxAfterRebate'] as string)
            .plus(money(i['surcharge'] as string))
            .plus(money(i['cess'] as string)),
        ),
    },
  ]);
}
