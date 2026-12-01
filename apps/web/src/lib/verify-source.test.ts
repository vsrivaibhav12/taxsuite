import { describe, expect, it } from 'vitest';
import {
  clampPage,
  describeLocation,
  locationOfFact,
  readRememberedPage,
  recordedPage,
  rememberPage,
  resolveSourceLocation,
  snippetOf,
  stepZoom,
  type PageStore,
} from './verify-source';

const DOC = '11111111-1111-4111-8111-111111111111';
const fact = {
  id: 'fact-1',
  factCode: 'SALARY_TAXABLE',
  sourcePage: 3,
  sourceLocator: { labelLine: '  Total   taxable salary  1500000.00 ' },
};

describe('snippetOf', () => {
  it('prefers an explicit snippet, then the label line, and tidies whitespace', () => {
    expect(snippetOf({ snippet: 'A', labelLine: 'B' })).toBe('A');
    expect(snippetOf(fact.sourceLocator)).toBe('Total taxable salary 1500000.00');
  });
  it('returns null when nothing readable was recorded', () => {
    expect(snippetOf({ x: 4, y: 9 })).toBeNull();
    expect(snippetOf({ labelLine: '   ' })).toBeNull();
    expect(snippetOf(null)).toBeNull();
  });
  it('caps a very long line', () => {
    expect(snippetOf({ text: 'x'.repeat(500) })?.length).toBe(301);
  });
});

describe('recordedPage', () => {
  it('accepts only positive integers', () => {
    expect(recordedPage(1)).toBe(1);
    expect(recordedPage(0)).toBeNull();
    expect(recordedPage(2.5)).toBeNull();
    expect(recordedPage('3')).toBeNull();
    expect(recordedPage(null)).toBeNull();
  });
});

describe('locationOfFact', () => {
  it('uses the recorded page and snippet', () => {
    expect(locationOfFact(fact, DOC)).toMatchObject({
      documentId: DOC,
      page: 3,
      pageKnown: true,
      snippet: 'Total taxable salary 1500000.00',
      factCode: 'SALARY_TAXABLE',
    });
  });
  it('says the page is unknown when none is recorded', () => {
    const location = locationOfFact({ ...fact, sourcePage: null }, DOC);
    expect(location).toMatchObject({ page: 1, pageKnown: false });
    expect(describeLocation(location)).toMatch(/not recorded/);
  });
});

describe('resolveSourceLocation', () => {
  const context = { extractedFacts: [fact] };
  it('follows an extracted fact named on the record', () => {
    const found = resolveSourceLocation(
      { sourceDocumentId: DOC, details: { extractedFactId: 'fact-1' } },
      context,
    );
    expect(found).toMatchObject({ page: 3, pageKnown: true, documentId: DOC });
  });
  it('follows a tax fact with the same document and reference', () => {
    const found = resolveSourceLocation(
      { sourceDocumentId: DOC, sourceReference: 'Form 16 Part B' },
      {
        ...context,
        taxFacts: [
          { extractedFactId: 'fact-1', sourceDocumentId: DOC, sourceReference: 'Form 16 Part B' },
        ],
      },
    );
    expect(found?.page).toBe(3);
    expect(found?.basis).toMatch(/tax fact/);
  });
  it('does not link on a different reference', () => {
    const found = resolveSourceLocation(
      { sourceDocumentId: DOC, sourceReference: 'other' },
      {
        ...context,
        taxFacts: [{ extractedFactId: 'fact-1', sourceDocumentId: DOC, sourceReference: 'x' }],
      },
    );
    expect(found).toMatchObject({ page: 1, pageKnown: false, snippet: null });
  });
  it('falls back to page 1, unknown, when the named fact cannot be read', () => {
    const found = resolveSourceLocation(
      { sourceDocumentId: DOC, extractedFactId: 'missing' },
      context,
    );
    expect(found).toMatchObject({ page: 1, pageKnown: false });
    expect(found?.basis).toMatch(/could not be read/);
  });
  it('reports a fact with no recorded page as unknown, not as page 1 known', () => {
    const found = resolveSourceLocation(
      { sourceDocumentId: DOC, extractedFactId: 'fact-2' },
      { extractedFacts: [{ id: 'fact-2', factCode: 'X', sourcePage: null }] },
    );
    expect(found).toMatchObject({ page: 1, pageKnown: false, factCode: 'X' });
  });
  it('uses the document of the fact when the record names none', () => {
    const found = resolveSourceLocation(
      { extractedFactId: 'fact-1' },
      { extractedFacts: [{ ...fact, sourceDocumentId: DOC }] },
    );
    expect(found?.documentId).toBe(DOC);
  });
  it('returns null for a figure with no document', () => {
    expect(resolveSourceLocation({ sourceReference: 'Form 16' }, context)).toBeNull();
  });
});

describe('page memory', () => {
  function memory(): PageStore {
    const data = new Map<string, string>();
    return {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
    };
  }
  it('remembers a page per document', () => {
    const store = memory();
    rememberPage(store, DOC, 4);
    rememberPage(store, 'other', 2);
    expect(readRememberedPage(store, DOC)).toBe(4);
    expect(readRememberedPage(store, 'other')).toBe(2);
    expect(readRememberedPage(store, 'none')).toBeNull();
  });
  it('survives unavailable or corrupt storage', () => {
    const broken: PageStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readRememberedPage(broken, DOC)).toBeNull();
    expect(() => rememberPage(broken, DOC, 2)).not.toThrow();
    expect(readRememberedPage(null, DOC)).toBeNull();
    const store = memory();
    store.setItem(`taxsuite:verify-page:${DOC}`, 'abc');
    expect(readRememberedPage(store, DOC)).toBeNull();
  });
});

describe('clampPage and stepZoom', () => {
  it('clamps into the known page count', () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(9, 5)).toBe(5);
    expect(clampPage(9, null)).toBe(9);
    expect(clampPage(Number.NaN, 5)).toBe(1);
  });
  it('steps through the zoom table and stops at the ends', () => {
    expect(stepZoom(100, 1)).toBe(125);
    expect(stepZoom(100, -1)).toBe(75);
    expect(stepZoom(200, 1)).toBe(200);
    expect(stepZoom(50, -1)).toBe(50);
  });
});
