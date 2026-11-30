# Direction note, 30 November 2026: browser extension for portal assistance

**Decision (owner, in chat, 2026-11-30).** A Chrome extension for firm workstations and
"automated filling" assistance may be built. The single-canvas read model is also approved.

## What the extension does

It runs in the preparer's own Chrome, in the preparer's own signed-in portal session. TaxSuite never
sees or stores portal credentials.

1. **Capture.** The preparer downloads a file from the portal as usual (prefill JSON, AIS, TIS, 26AS).
   The extension offers to send it to TaxSuite. The server re-validates it (format, right taxpayer,
   right assessment year) through the existing portal-fetch checks. The data stays a proposal until a
   preparer confirms it (R12).
2. **Attach.** For an **approved** return package only, the extension can place the exact approved
   JSON into the portal's upload field. It first checks that the bytes match the approved payload
   hash (R13).
3. **Record.** After the preparer has filed, the extension can read the acknowledgement number and
   date from the page, show them, and record them as a manual filing record only after the preparer
   confirms.

## What it does not do (R11, R14 stay in force)

- It never clicks, submits, validates, e-verifies or presses Enter on the portal. The preparer does
  every portal action, including Submit and e-Verify. A unit test fails the build if the extension
  source contains code that clicks, submits or dispatches input events on the portal.
- It does not guess, store or enter passwords, OTPs or Aadhaar credentials, and it does not try
  password patterns on documents.
- It does not use the ERI gateway. ERI integration stays disabled.
- It does not contact the portal on its own. Every network call to TaxSuite follows a click by the
  preparer.

## Known limits

- Portal page structure, the blob-download hook and the acknowledgement text patterns are
  **not verified against the live portal**. They are `UNVERIFIED` in the Verification Register. A
  "choose a file I already downloaded" path works without them.
- Captures work for assessment-year cases under the Income-tax Act, 1961 only. The portal-fetch
  service refuses other frameworks, and the identity checks for new-Act artifacts are not known.
- The extension needs `SESSION_COOKIE_SECURE` and an https TaxSuite origin in production.

## Tool scope

`.qoder/rules/tool-scope.md` still forbids the AI assistant from driving the live portal with a
browser or request tool. The extension is a product feature that users run; building it does not
change that rule, and the assistant tests it only against synthetic files and a mock page.
