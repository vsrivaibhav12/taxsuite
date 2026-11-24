# Supported runtime matrix

Declared support: Node.js `>=22.12.0`, pnpm `>=12.21.0 <13` (enforced by `engines`, `engineStrict`, `.npmrc`, `scripts/check-node.mjs` and the CI matrix `22.12.0` and `24`). Node 26 compatibility is preserved.

| Node | pnpm | Full `pnpm verify` | Result | Date |
| --- | --- | --- | --- | --- |
| 26.13.0 | 12.21.0 | Yes (restricted-role database, every gate, browser tests) | 834 unit and integration tests passed, 1 skipped; 96 browser tests passed, 1 headed-only check skipped | 2026-11-24 |
| 22.12.0 | 12.21.0 | Yes; `pnpm check:node` passed (node 22.12.0, pnpm 12.21.0) | 776 unit and integration tests passed, 1 skipped; 58 browser tests passed, 0 failures | 2026-11-23 |
| 24.11.1 | 12.21.0 | Yes; `pnpm check:node` passed | 776 unit and integration tests passed, 1 skipped; 58 browser tests passed, 0 failures | 2026-11-23 |
| 20.20.1, 25.6.1 | | Not supported or not run | A Node 20 run is not acceptance; Node 20 is rejected by the runtime check | n/a |

Node 22.12.0 and 24.11.1 were installed on 2026-11-23 with nvm-windows (owner-approved) beside 26.13.0 and each run used its own `PATH`. The project runtime requirement is unchanged. The per-package counts were identical on all three runtimes. The CI matrix has never run on a hosted runner.

Separate Node 22.12.0 investigation, 2026-11-24: the headed-only PDF capture scenario passed in 807 ms with the existing timeout unchanged (`docs/STAGE0B_CONTROL_PLANE.md`). This scenario-specific result is kept separate from the full-runtime rows above.
