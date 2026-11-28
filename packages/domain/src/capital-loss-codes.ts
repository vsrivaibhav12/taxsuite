/**
 * Capital-loss balances reach the engine under two spellings. The web form writes the head as
 * `CAPITAL_GAINS_STCL` or `CAPITAL_GAINS_LTCL` (with a type of `BROUGHT_FORWARD` or
 * `CURRENT_YEAR`); the engine's own fixtures use head `CAPITAL_GAINS` with a type of
 * `SHORT_TERM`/`LONG_TERM` (or `STCL`/`LTCL`). Both mean the same loss, so they are read here in
 * one place rather than in each consumer.
 */
export type CapitalLossTerm = 'SHORT_TERM' | 'LONG_TERM';

const HEAD_TERMS: Record<string, CapitalLossTerm> = {
  CAPITAL_GAINS_STCL: 'SHORT_TERM',
  CAPITAL_GAINS_LTCL: 'LONG_TERM',
};

const TYPE_TERMS: Record<string, CapitalLossTerm> = {
  SHORT_TERM: 'SHORT_TERM',
  STCL: 'SHORT_TERM',
  LONG_TERM: 'LONG_TERM',
  LTCL: 'LONG_TERM',
};

/** True for any head code that records a capital-gains loss (s.74). */
export function isCapitalGainsLossHead(lossHeadCode: string): boolean {
  return lossHeadCode === 'CAPITAL_GAINS' || lossHeadCode in HEAD_TERMS;
}

/**
 * Whether a recorded capital loss is short- or long-term, or undefined when the head and type
 * together do not say. The head decides when it names the term; otherwise the type does.
 */
export function capitalLossTerm(
  lossHeadCode: string,
  lossTypeCode: string,
): CapitalLossTerm | undefined {
  return (
    HEAD_TERMS[lossHeadCode] ??
    (lossHeadCode === 'CAPITAL_GAINS' ? TYPE_TERMS[lossTypeCode] : undefined)
  );
}
