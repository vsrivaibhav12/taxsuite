/**
 * Where a figure on the sheet came from, in one short tag and the detail behind it. It reads only
 * what the record already holds (its linked document, its source reference and its working note);
 * it asserts nothing the record does not say, and a record with no source says so as `MAN`.
 */
export type ProvenanceTag = 'F16' | '26AS' | 'AIS' | 'PRE' | 'TALLY' | 'BRK' | 'DOC' | 'MAN';

export interface Provenance {
  tag: ProvenanceTag;
  label: string;
  documentName: string | null;
  reference: string | null;
  /** The `=expression` behind the amount, when the preparer typed one. */
  formula: string | null;
}

const LABELS: Readonly<Record<ProvenanceTag, string>> = Object.freeze({
  F16: 'Form 16',
  '26AS': 'Form 26AS',
  AIS: 'Annual Information Statement',
  PRE: 'Taxpayer prefill',
  TALLY: 'Tally books',
  BRK: 'Broker statement',
  DOC: 'Linked document',
  MAN: 'Entered by hand',
});

const MANUAL = 'Manual entry';

function tagFromText(text: string): ProvenanceTag | null {
  if (/26\s?as/i.test(text)) return '26AS';
  if (/form[\s_-]?16/i.test(text)) return 'F16';
  if (/\bais\b|annual information/i.test(text)) return 'AIS';
  if (/prefill/i.test(text)) return 'PRE';
  if (/tally|trial balance/i.test(text)) return 'TALLY';
  if (/broker/i.test(text)) return 'BRK';
  return null;
}

export function provenanceOf(
  item: {
    sourceDocumentId?: string | null;
    sourceReference?: string | null;
    details?: Record<string, unknown> | null;
  },
  documents: ReadonlyArray<{ id: string; filename?: string | null }>,
): Provenance {
  const document = item.sourceDocumentId
    ? documents.find((entry) => entry.id === item.sourceDocumentId)
    : undefined;
  const reference =
    typeof item.sourceReference === 'string' && item.sourceReference !== MANUAL
      ? item.sourceReference
      : null;
  const formula =
    typeof item.details?.['amountExpression'] === 'string'
      ? (item.details['amountExpression'] as string)
      : null;

  let tag: ProvenanceTag;
  if (item.details?.['source'] === 'BROKER_IMPORT') tag = 'BRK';
  else {
    tag =
      tagFromText(`${reference ?? ''} ${document?.filename ?? ''}`) ??
      (item.sourceDocumentId ? 'DOC' : reference ? 'DOC' : 'MAN');
  }
  return {
    tag,
    label: LABELS[tag],
    documentName: document?.filename ?? null,
    reference,
    formula,
  };
}
