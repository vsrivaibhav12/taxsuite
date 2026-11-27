# History rewrite, 27 November 2026

Earlier versions of the 65 PNGs in `docs/evidence/p4/` made up about 700 MB of a 735 MB repository
(every `pnpm verify` used to retake them). Before the first push they were removed from history and
the current set was restored once, in the last commit. The `.git` directory went from 735 MB to 45 MB.

- **Tree content is unchanged.** The final tree hash (`a49806c`) equals the pre-rewrite tree.
- **Hashes changed.** Every commit from `2432a41` onward has a new hash; 87 of 112 commits changed.
  Commits before that, including both tags (`taxsuite-p4-baseline` at `e0674fb`,
  `taxsuite-wave1.5-baseline` at `bcd3323`), kept their hashes.
- **Frozen documents are untouched.** Documents such as `docs/PROJECT_STATUS.md` cite pre-rewrite
  hashes on purpose; resolve them with the table below instead of editing the frozen text.
- **Backup.** The full pre-rewrite history is in `D:\Codes\taxsuite-pre-history-rewrite.bundle`
  (outside the repository). Clone it with `git clone <bundle>` to inspect an old hash.
- **Going forward.** Screenshots only overwrite the tracked set with `EVIDENCE_REFRESH=1`.

## Hashes cited in documents

| Cited in docs | Meaning | Hash after rewrite |
| --- | --- | --- |
| `c587e2f` | Salary candidate-specification baseline | `5d24026` |
| `6947ec0` | Stage 0A correction | `8edaa4d` |
| `1635363` | Stage 0A verified baseline | `205d131` |
| `bcd3323` | taxsuite-wave1.5-baseline (unchanged) | `bcd3323` |
| `e0674fb` | taxsuite-p4-baseline (unchanged) | `e0674fb` |

## Every changed hash (old to new)

| Old | New |
| --- | --- |
| `2432a41` | `306a9e5` |
| `863e9da` | `05df0fa` |
| `3267cfa` | `9ca1a57` |
| `0cf34c3` | `309f422` |
| `8003941` | `8111df4` |
| `086fbe9` | `e3594a9` |
| `cf98701` | `29fe6c2` |
| `757b91f` | `3df336e` |
| `a25de35` | `e218703` |
| `1a42054` | `8f55b53` |
| `c4d3da6` | `a049d6a` |
| `51f8bd8` | `6bcaff3` |
| `19470d0` | `9c7f291` |
| `edebf1d` | `75f2671` |
| `f0df858` | `2a93897` |
| `7b0daf1` | `19757db` |
| `f654d7c` | `317885f` |
| `4385ab0` | `9f68512` |
| `adbbf72` | `dab1b09` |
| `a885409` | `b449281` |
| `c0b2671` | `aecbe92` |
| `7848f69` | `c6348b7` |
| `919fc45` | `8a9f57e` |
| `f18b9e7` | `9da617d` |
| `d1a476a` | `5895ba4` |
| `9c8fcb6` | `c246d35` |
| `6e1df2e` | `611e4ee` |
| `5ce3468` | `f88957c` |
| `d9da4c8` | `53ed4e9` |
| `dbf1f5a` | `1bf7176` |
| `0e63f1c` | `6b44e83` |
| `40aad94` | `57f6be1` |
| `b3ab7d7` | `804563d` |
| `b7181a8` | `2f204bf` |
| `3ab314c` | `91df324` |
| `d2a02b1` | `24ea27a` |
| `756edf7` | `162ecd0` |
| `d2c9eee` | `67598c8` |
| `61f4bde` | `264da0a` |
| `192d3dc` | `8dc1305` |
| `abff6fd` | `ebf3ab5` |
| `e213edc` | `78e6c4d` |
| `65f21e6` | `b095864` |
| `6a240d8` | `33a10b9` |
| `4a14ac9` | `986a267` |
| `72e489f` | `bc63051` |
| `c57c9c5` | `d66b2bf` |
| `c587e2f` | `5d24026` |
| `8814a6d` | `c89c545` |
| `dbf53e8` | `cf62c76` |
| `0d0c76d` | `4f99df9` |
| `a37e969` | `4250ab3` |
| `1635363` | `205d131` |
| `6947ec0` | `8edaa4d` |
| `08230a2` | `dfdbc8d` |
| `18d827f` | `1f26037` |
| `aa17f4c` | `c0dbefd` |
| `ffa64a0` | `156cfdf` |
| `1269da9` | `e39067a` |
| `07d20f4` | `1666d31` |
| `856ea33` | `44701ef` |
| `4b15329` | `f164ac2` |
| `b8ec306` | `2c6e2f9` |
| `81f90b7` | `a30e08b` |
| `268f961` | `3422f58` |
| `da84100` | `d43a644` |
| `f400e98` | `22d688f` |
| `192bb3a` | `6b97364` |
| `5bf4787` | `83ed7ba` |
| `4df3ff1` | `67bc2f7` |
| `fd51831` | `80a15b2` |
| `244b57d` | `c8bbb74` |
| `e08ea94` | `54fb8b4` |
| `40bcb16` | `92ccefb` |
| `aa0e180` | `6f1876a` |
| `734049a` | `9d64077` |
| `e502ed6` | `62e1d5e` |
| `e2424cf` | `e1a8cbc` |
| `c3d6b93` | `4b76c56` |
| `337224f` | `d32c5ee` |
| `f9d4f1a` | `db6aa11` |
| `86a98e9` | `bd2eee0` |
| `50367d6` | `e0d95e1` |
| `fb21178` | `094c254` |
| `c8deacc` | `cdd4ebc` |
| `3fa46de` | `e25578b` |
| `a9e0116` | `d24265b` |
