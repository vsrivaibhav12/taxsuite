'use client';

import { createContext, useContext } from 'react';
import type { TaxFactLike } from '../../../../lib/verify-source';

/** Recorded tax facts, so a source tag can follow a fact to the extraction behind it. */
export const SourceLookupContext = createContext<{ taxFacts: ReadonlyArray<TaxFactLike> }>({
  taxFacts: [],
});

export function useSourceLookup() {
  return useContext(SourceLookupContext);
}
