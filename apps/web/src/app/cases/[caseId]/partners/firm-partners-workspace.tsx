'use client';

import type { components } from '@taxsuite/api-client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import { problemText } from '../../../../lib/workbench';

type FirmPartner = components['schemas']['FirmPartner'];
type FirmPartnerLink = components['schemas']['FirmPartnerLink'];
type FirmProposal = components['schemas']['FirmProposal'];
type FirmDistribution = components['schemas']['FirmDistribution'];

const API = '/api/v1';

interface PartnerRow {
  key: string;
  partnerClientId: string;
  partnerName: string;
  profitSharePercent: string;
  isWorkingPartner: boolean | null;
  deedAuthorisesRemuneration: boolean | null;
  deedAuthorisesInterest: boolean | null;
  remunerationPaid: string;
  interestPaid: string;
  interestRatePercent: string;
  spouseKey: string;
}

const KIND_LABEL: Record<FirmProposal['kind'], string> = {
  REMUNERATION_AND_INTEREST: 'Remuneration and interest allowed (s.28(v), s.40(b))',
  EXEMPT_SHARE: 'Exempt share of firm income (s.10(2A))',
};

const tri = (value: boolean | null): string => (value === null ? '' : value ? 'Y' : 'N');
const fromTri = (value: string): boolean | null =>
  value === 'Y' ? true : value === 'N' ? false : null;

function toRows(partners: FirmPartner[], links: FirmPartnerLink[]): PartnerRow[] {
  return partners.map((p) => ({
    key: p.id,
    partnerClientId: p.partnerClientId ?? '',
    partnerName: p.partnerName,
    profitSharePercent: p.profitSharePercent,
    isWorkingPartner: p.isWorkingPartner,
    deedAuthorisesRemuneration: p.deedAuthorisesRemuneration,
    deedAuthorisesInterest: p.deedAuthorisesInterest,
    remunerationPaid: p.remunerationPaid,
    interestPaid: p.interestPaid,
    interestRatePercent: p.interestRatePercent,
    spouseKey:
      links.find((l) => l.partnerId === p.id && l.relation === 'SPOUSE')?.linkedPartnerId ?? '',
  }));
}

export function FirmPartnersWorkspace({ caseId }: { caseId: string }) {
  const [clientId, setClientId] = useState<string | null>(null);
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [proposals, setProposals] = useState<FirmProposal[]>([]);
  const [distribution, setDistribution] = useState<FirmDistribution | null>(null);
  const [figures, setFigures] = useState({
    netProfitPerBooks: '',
    bookDepreciation: '0',
    taxDepreciation: '0',
    otherAdditions: '0',
    otherDeductions: '0',
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nature, setNature] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const loadProposals = useCallback(async () => {
    const response = await apiFetch(`${API}/tax-cases/${caseId}/firm-proposals`);
    if (response.ok) setProposals((await response.json()) as FirmProposal[]);
  }, [caseId]);

  useEffect(() => {
    void (async () => {
      const response = await apiFetch(`${API}/tax-cases/${caseId}`);
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const taxCase = (await response.json()) as { clientId: string };
      setClientId(taxCase.clientId);
      const partners = await apiFetch(`${API}/clients/${taxCase.clientId}/firm-partners`);
      if (partners.ok) {
        const set = (await partners.json()) as components['schemas']['FirmPartnerSet'];
        setRows(toRows(set.partners, set.links));
      } else {
        setError(await problemText(partners));
      }
      await loadProposals();
    })();
  }, [caseId, loadProposals]);

  const update = (index: number, patch: Partial<PartnerRow>): void =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function savePartners(): Promise<void> {
    if (!clientId) return;
    setBusy(true);
    setError(null);
    const response = await apiFetch(`${API}/clients/${clientId}/firm-partners`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        partners: rows.map((r) => ({
          key: r.key,
          partnerClientId: r.partnerClientId || null,
          partnerName: r.partnerName,
          profitSharePercent: r.profitSharePercent,
          isWorkingPartner: r.isWorkingPartner,
          deedAuthorisesRemuneration: r.deedAuthorisesRemuneration,
          deedAuthorisesInterest: r.deedAuthorisesInterest,
          remunerationPaid: r.remunerationPaid,
          interestPaid: r.interestPaid,
          interestRatePercent: r.interestRatePercent,
        })),
        links: rows
          .filter((r) => r.spouseKey)
          .map((r) => ({ partnerKey: r.key, relation: 'SPOUSE', linkedPartnerKey: r.spouseKey })),
      }),
    });
    setBusy(false);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    const set = (await response.json()) as components['schemas']['FirmPartnerSet'];
    setRows(toRows(set.partners, set.links));
    setMessage('Partners saved.');
  }

  async function distribute(): Promise<void> {
    setBusy(true);
    setError(null);
    const response = await apiFetch(`${API}/tax-cases/${caseId}/firm-distribution`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(figures),
    });
    setBusy(false);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    const result = (await response.json()) as FirmDistribution;
    setDistribution(result);
    setMessage(
      result.status === 'BLOCKED'
        ? 'Blocked: confirm the facts listed below, then compute again.'
        : `Proposed ${result.proposals.length} item(s). Nothing is written to a partner case until it is accepted.`,
    );
    await loadProposals();
  }

  async function decide(proposal: FirmProposal, decision: 'ACCEPT' | 'REJECT'): Promise<void> {
    setBusy(true);
    setError(null);
    const response = await apiFetch(`${API}/firm-proposals/${proposal.id}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'if-match': `"${proposal.version}"` },
      body: JSON.stringify({
        decision,
        ...(nature[proposal.id] ? { natureOfBusiness: nature[proposal.id] } : {}),
      }),
    });
    setBusy(false);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    setMessage(
      decision === 'ACCEPT' ? 'Accepted: the item is now in the partner case.' : 'Rejected.',
    );
    await loadProposals();
  }

  const field = (label: string, key: keyof typeof figures) => (
    <label key={key} style={{ display: 'grid', gap: 4 }}>
      {label}
      <input
        inputMode="decimal"
        value={figures[key]}
        onChange={(event) => setFigures({ ...figures, [key]: event.target.value })}
      />
    </label>
  );

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 24, display: 'grid', gap: 24 }}>
      <h1>Firm partners and distribution</h1>
      <p>
        Assumptions A-120 to A-130 (owner-unverified). Proposals are pending until a preparer
        accepts them in the partner&apos;s case; nothing here files or changes a partner return by
        itself.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}

      <section aria-labelledby="partners-h">
        <h2 id="partners-h">Partners</h2>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Partner client id</th>
              <th>Share %</th>
              <th>Working</th>
              <th>Deed: remuneration</th>
              <th>Deed: interest</th>
              <th>Remuneration paid</th>
              <th>Interest paid</th>
              <th>Rate %</th>
              <th>Spouse partner</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.key}>
                <td>
                  <input
                    aria-label="Partner name"
                    value={row.partnerName}
                    onChange={(e) => update(i, { partnerName: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label="Partner client id"
                    value={row.partnerClientId}
                    onChange={(e) => update(i, { partnerClientId: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label="Profit share percent"
                    value={row.profitSharePercent}
                    onChange={(e) => update(i, { profitSharePercent: e.target.value })}
                  />
                </td>
                {(
                  [
                    'isWorkingPartner',
                    'deedAuthorisesRemuneration',
                    'deedAuthorisesInterest',
                  ] as const
                ).map((k) => (
                  <td key={k}>
                    <select
                      aria-label={k}
                      value={tri(row[k])}
                      onChange={(e) => update(i, { [k]: fromTri(e.target.value) })}
                    >
                      <option value="">Not confirmed</option>
                      <option value="Y">Yes</option>
                      <option value="N">No</option>
                    </select>
                  </td>
                ))}
                <td>
                  <input
                    aria-label="Remuneration paid"
                    value={row.remunerationPaid}
                    onChange={(e) => update(i, { remunerationPaid: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label="Interest paid"
                    value={row.interestPaid}
                    onChange={(e) => update(i, { interestPaid: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label="Interest rate percent"
                    value={row.interestRatePercent}
                    onChange={(e) => update(i, { interestRatePercent: e.target.value })}
                  />
                </td>
                <td>
                  <select
                    aria-label="Spouse partner"
                    value={row.spouseKey}
                    onChange={(e) => update(i, { spouseKey: e.target.value })}
                  >
                    <option value="">None</option>
                    {rows
                      .filter((r) => r.key !== row.key)
                      .map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.partnerName || r.key}
                        </option>
                      ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <button
            type="button"
            onClick={() =>
              setRows([
                ...rows,
                {
                  key: `new-${rows.length + 1}-${Date.now()}`,
                  partnerClientId: '',
                  partnerName: '',
                  profitSharePercent: '0',
                  isWorkingPartner: null,
                  deedAuthorisesRemuneration: null,
                  deedAuthorisesInterest: null,
                  remunerationPaid: '0.00',
                  interestPaid: '0.00',
                  interestRatePercent: '12',
                  spouseKey: '',
                },
              ])
            }
          >
            Add partner
          </button>{' '}
          <button type="button" disabled={busy || !clientId} onClick={() => void savePartners()}>
            Save partners
          </button>
        </p>
      </section>

      <section aria-labelledby="figures-h">
        <h2 id="figures-h">Compute the s.40(b) result and propose</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
          }}
        >
          {field('Net profit per books (after partner pay)', 'netProfitPerBooks')}
          {field('Book depreciation', 'bookDepreciation')}
          {field('Depreciation allowed (s.32)', 'taxDepreciation')}
          {field('Other additions', 'otherAdditions')}
          {field('Other deductions', 'otherDeductions')}
        </div>
        <p>
          <button
            type="button"
            disabled={busy || figures.netProfitPerBooks === ''}
            onClick={() => void distribute()}
          >
            Compute and propose
          </button>
        </p>
        {distribution ? (
          <div>
            <p>
              Book profit {distribution.computation.bookProfit}; remuneration limit{' '}
              {distribution.computation.remunerationLimit}; disallowed under s.40(b){' '}
              {distribution.computation.s40bDisallowed}; business income{' '}
              {distribution.computation.businessIncome}; firm tax{' '}
              {distribution.computation.tax.totalTax}.
            </p>
            {distribution.issues.length > 0 ? (
              <ul>
                {distribution.issues.map((issue, i) => (
                  <li key={`${issue.code}-${i}`}>
                    {issue.severity}: {issue.message}
                  </li>
                ))}
              </ul>
            ) : null}
            {distribution.unlinkedPartners.length > 0 ? (
              <p>
                No client record linked for: {distribution.unlinkedPartners.join(', ')}. Nothing is
                proposed for them.
              </p>
            ) : null}
            {distribution.clubbing.length > 0 ? (
              <div role="note">
                <strong>Section 64 candidates (flag only, nothing is clubbed):</strong>
                <ul>
                  {distribution.clubbing.map((c, i) => (
                    <li key={i}>
                      {c.section}: {c.note} Amount at stake {c.amountAtStake}.
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="proposals-h">
        <h2 id="proposals-h">Proposals from this firm case</h2>
        {proposals.length === 0 ? <p>No proposals yet.</p> : null}
        <table>
          <thead>
            <tr>
              <th>Partner</th>
              <th>PAN</th>
              <th>Item</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            {proposals.map((p) => (
              <tr key={p.id}>
                <td>{p.partnerName}</td>
                <td>{p.partnerPanLast4 ? `XXXXXX${p.partnerPanLast4}` : 'not recorded'}</td>
                <td>
                  {KIND_LABEL[p.kind]}
                  {p.clubbing.length > 0 ? (
                    <div role="note">s.64 flag: {p.clubbing[0]?.section}</div>
                  ) : null}
                </td>
                <td>{p.amount}</td>
                <td>{p.status}</td>
                <td>
                  {p.status === 'PENDING' ? (
                    <>
                      {p.kind === 'REMUNERATION_AND_INTEREST' ? (
                        <input
                          aria-label="Nature of business code"
                          placeholder="5-digit business code"
                          value={nature[p.id] ?? ''}
                          onChange={(e) => setNature({ ...nature, [p.id]: e.target.value })}
                        />
                      ) : null}{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void decide(p, 'ACCEPT')}
                      >
                        Accept into partner case
                      </button>{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void decide(p, 'REJECT')}
                      >
                        Reject
                      </button>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
