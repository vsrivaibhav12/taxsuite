# Supported runtime matrix

Declared support: Node.js `>=22.12.0`, pnpm `>=12.21.0 <13` (enforced by `engines`, `engineStrict`, `.npmrc`, `scripts/check-node.mjs` and the CI matrix `22.12.0` and `24`). Node 26 compatibility is preserved.

| Node | pnpm | Full `pnpm verify` | Result | Date |
| --- | --- | --- | --- | --- |
| 26.13.0 | 12.21.0 | Yes (restricted-role database, every gate, browser tests) | 776 unit and integration tests passed, 1 skipped; 58 browser tests passed, 1 headed-only check skipped | 2026-11-23 |
| 22.12.0 | 12.21.0 | **Not run: not installed** | n/a | n/a |
| 24.x | 12.21.0 | **Not run: not installed** | n/a | n/a |
| 20.20.1, 25.6.1 | | Not supported or not run | A Node 20 run is not acceptance; Node 20 is rejected by the runtime check | n/a |

Node 22.12.0 and 24 are not installed on this machine (installed: 20.20.1, 25.6.1, 26.13.0). Installing them is a download that needs the owner's approval, so it was not done. To close the matrix: install each with nvm and run `pnpm verify` under it, then add the result here. The CI matrix has never run on a hosted runner.
