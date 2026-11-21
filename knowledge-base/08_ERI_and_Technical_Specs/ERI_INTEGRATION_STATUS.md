# ERI / direct filing integration status

## Public documentation status snapshot — 15 Nov 2026

The official ERI API page publishes API Specification v1.1 and supporting documents, with latest release date stated as 17 November 2021. The published API workflow describes login/session setup, adding clients (with taxpayer consent), prefill, validation, submission, e-verification and acknowledgement retrieval.

## This does not establish current production access

The published documents are old and should not be treated as a current production contract for AY 2026-27 or Tax Year 2026-27. Before integration, obtain written confirmation of:

- Current Type 2 ERI eligibility for SVMD & Associates.
- Latest sandbox and production API specs and base URLs.
- Authentication, certificates, signing and IP allow-list requirements.
- Current prefill field scope and client-consent flow.
- Exact support for ITR forms and new Act Tax Year workflows.
- Submission response, retry/idempotency, error mapping and acknowledgement semantics.
- Security review, approval and service-level limits.

## Product boundary

Until the above are confirmed and tested, retain manual JSON export, local schema/validation and user-driven filing on the official portal. ERI adapter must remain disabled by feature flag. Do not use browser automation, scraping, reverse engineered private endpoints or credential sharing to bypass the official integration route.
