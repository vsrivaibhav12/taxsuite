'use client';

import {
  MATRIX_SOURCE_LABELS,
  MATRIX_SOURCE_ORDER,
  VERDICT_LABELS,
  matrixFromSummary,
  rowVerdict,
} from '../lib/reconciliation-matrix';

/**
 * Form 16 / books, Form 26AS, AIS/TIS and the entered schedules side by side, one row per category,
 * with each source's difference from the entered amount. Read-only: it changes no data.
 */
export function ReconciliationMatrixView({ summary }: { summary: unknown }) {
  const matrix = matrixFromSummary(summary);
  if (!matrix) {
    return (
      <p className="small muted" data-testid="recon-matrix-missing">
        This run has no four-way matrix. Run the comparison again to produce one.
      </p>
    );
  }
  return (
    <section
      className="recon-matrix"
      aria-label="Four-way source matrix"
      data-testid="recon-matrix"
    >
      <h4>Four-way comparison</h4>
      <div className="table-scroll">
        <table className="trace-table" aria-label="Amounts by source and category">
          <thead>
            <tr>
              <th scope="col">Category</th>
              {MATRIX_SOURCE_ORDER.map((source) => (
                <th key={source} scope="col" className="numeric">
                  {MATRIX_SOURCE_LABELS[source]}
                </th>
              ))}
              <th scope="col" className="numeric">
                Spread
              </th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.category} data-category={row.category}>
                <td>{row.label}</td>
                {MATRIX_SOURCE_ORDER.map((source) => {
                  const diff = row.differences.find((entry) => entry.source === source);
                  return (
                    <td key={source} className="numeric" data-source={source}>
                      {row.cells[source] ?? '—'}
                      {diff && diff.versusEntered !== null && diff.versusEntered !== '0.00' ? (
                        <div className="small muted" data-testid="matrix-difference">
                          {diff.versusEntered.startsWith('-') ? '' : '+'}
                          {diff.versusEntered} vs entered
                        </div>
                      ) : null}
                    </td>
                  );
                })}
                <td className="numeric">{row.spread ?? '—'}</td>
                <td>{VERDICT_LABELS[rowVerdict(row)]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {matrix.limitations.length > 0 ? (
        <ul className="small muted">
          {matrix.limitations.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
