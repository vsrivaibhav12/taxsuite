'use client';

import { useState } from 'react';
import type { TaxComputationOutput } from '@taxsuite/domain';
import type { CanvasData } from '../../../../lib/canvas-data';
import { latestRunWithOutput } from '../../../../lib/canvas-data';
import { briefAsText, buildClientBrief } from '../../../../lib/client-brief';

function assessmentYearOf(periodCode: string): string {
  const match = /^FY(\d{4})-(\d{2})$/.exec(periodCode);
  if (!match) return periodCode;
  const start = Number(match[1]) + 1;
  return `AY ${start}-${String(start + 1).slice(2)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A one-page, plain-English summary for the client to approve, built from the latest stored run.
 * It can be copied as a message or opened in a window to print. It restates computed figures only,
 * and says in the text itself when they are a draft.
 */
export function CanvasClientBrief({ data }: { data: CanvasData }) {
  const [status, setStatus] = useState<string | null>(null);
  const run = latestRunWithOutput(data.runs);
  if (!run?.output) {
    return (
      <details className="canvas-rail-card">
        <summary>Client summary</summary>
        <p className="canvas-faint canvas-small">
          Run a calculation first; the summary restates its figures.
        </p>
      </details>
    );
  }
  const brief = buildClientBrief({
    clientName: data.client?.displayName ?? 'the client',
    periodCode: data.taxCase.periodCode,
    assessmentYear: assessmentYearOf(data.taxCase.periodCode),
    output: run.output as unknown as TaxComputationOutput,
    final: run.resultStatus === 'STATUTORY' && run.output.computationMode === 'FINAL',
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(briefAsText(brief));
      setStatus('Copied. Paste it into WhatsApp or an e-mail.');
    } catch {
      setStatus('Copying was blocked by the browser; select the text and copy it.');
    }
  }

  function print() {
    const page = window.open('', '_blank');
    if (!page) {
      setStatus('The print window was blocked by the browser.');
      return;
    }
    page.document.write(
      `<!doctype html><title>${escapeHtml(brief.title)}</title><body style="font:14px system-ui;max-width:640px;margin:2rem auto"><h1 style="font-size:18px">${escapeHtml(brief.title)}</h1><table style="width:100%;border-collapse:collapse">${brief.lines
        .map(
          (line) =>
            `<tr><td style="padding:4px 0;border-bottom:1px solid #ddd">${escapeHtml(line.label)}</td><td style="text-align:right;border-bottom:1px solid #ddd">${escapeHtml(line.value)}</td></tr>`,
        )
        .join(
          '',
        )}</table>${brief.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join('')}<h2 style="font-size:15px">Next steps</h2><ol>${brief.nextSteps
        .map((step) => `<li>${escapeHtml(step)}</li>`)
        .join('')}</ol></body>`,
    );
    page.document.close();
    page.focus();
    page.print();
  }

  return (
    <details className="canvas-rail-card canvas-client-brief">
      <summary>Client summary</summary>
      <h3 className="canvas-small">{brief.title}</h3>
      <dl className="canvas-kv">
        {brief.lines.map((line) => (
          <div key={line.label}>
            <dt>{line.label}</dt>
            <dd className="canvas-num">{line.value}</dd>
          </div>
        ))}
      </dl>
      {brief.notes.map((note) => (
        <p key={note} className="canvas-small">
          {note}
        </p>
      ))}
      <ol className="canvas-small">
        {brief.nextSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <button type="button" className="canvas-drawer-btn" onClick={() => void copy()}>
        Copy as message
      </button>{' '}
      <button type="button" className="canvas-drawer-btn" onClick={print}>
        Print
      </button>
      {status ? (
        <p className="canvas-faint canvas-small" role="status">
          {status}
        </p>
      ) : null}
    </details>
  );
}
