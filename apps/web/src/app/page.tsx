export default function HomePage() {
  return (
    <main className="shell">
      <p className="eyebrow">SVMD &amp; Associates</p>
      <h1>SVMD TaxSuite</h1>
      <p className="lede">
        Internal Indian income-tax preparation and filing workspace. This build contains the
        engineering scaffold only: no tax computation or filing behaviour is enabled.
      </p>

      <section>
        <h2>Current scope</h2>
        <ul>
          <li>
            AY 2026-27 (FY 2025-26) under the Income-tax Act, 1961 is the first target period.
          </li>
          <li>ITR-1 and ITR-2 adapters are not implemented; no schema release is approved yet.</li>
          <li>JSON export and manual portal filing only. The ERI gateway is disabled.</li>
        </ul>
      </section>

      <section>
        <h2>Services</h2>
        <p>
          API health: <code>http://127.0.0.1:3001/api/v1/health</code>
        </p>
        <p>
          Start the local stack with <code>docker compose -f infra/docker-compose.yml up -d</code>{' '}
          after copying <code>infra/.env.example</code> to <code>infra/.env</code>.
        </p>
      </section>
    </main>
  );
}
