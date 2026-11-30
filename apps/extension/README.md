# TaxSuite portal assistant (Chrome extension)

Read `docs/DIRECTION_2026-11-30_BROWSER_EXTENSION.md` first. The extension works in the preparer's
own signed-in Chrome. It never presses a portal button, and it never handles portal credentials.

## What it does

1. **Send portal files to TaxSuite.** Files the portal generates (prefill JSON, AIS, TIS, 26AS) are
   noticed when the page saves them, or you choose a file you already downloaded. The file goes to
   `POST /api/v1/tax-cases/{caseId}/portal-captures`, where the server checks the format, the
   taxpayer and the assessment year before it is stored as a proposal.
2. **Attach the approved return JSON.** Only an approved, exportable package is offered. The
   extension downloads it, checks that its SHA-256 equals the approved payload hash, and puts the file
   in the portal's upload field. You use the portal's own buttons from there.
3. **Record the filing.** On the acknowledgement page it reads the number and date, shows them, and
   records a manual filing only after you confirm.

## Build and load

```powershell
pnpm --filter @taxsuite/extension build
```

Open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick
`apps/extension/dist`. Click the toolbar button to open the side panel, enter your TaxSuite address
(https in production), and approve the permission Chrome asks for.

## Checks

```powershell
pnpm --filter @taxsuite/extension test
pnpm --filter @taxsuite/extension typecheck
```

`src/no-portal-actions.test.ts` fails if extension code could click, submit, press Enter, dispatch
mouse or keyboard events, or mention credentials.

## Not verified

The portal hooks and acknowledgement wording have not been run against the live portal. The session
cookie and CSRF header behaviour from an extension origin has not been checked in an installed
extension. See the Verification Register.
