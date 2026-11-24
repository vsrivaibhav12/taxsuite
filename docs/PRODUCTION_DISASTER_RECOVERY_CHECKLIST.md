# Production disaster-recovery prerequisite checklist

Status: **Prerequisite checklist — OPS-001 remains open.**
Prepared: 2026-11-23

This checklist separates production recoverability from development convenience. Passing the development verification pipeline does **not** satisfy OPS-001.

## Evidence workflow

Stage 0B adds recovery-control records in the application so each required control has an owner-visible status, evidence reference, tester and timestamp. That workflow tracks OPS-001; it does not replace the actual backup, restore, key-recovery or off-machine repository work.

## Hard gate

No genuine taxpayer document, real client identifier or production filing credential may be introduced until every required item below is implemented, tested, evidenced and signed off.

| Area | Requirement | Evidence required | Current state |
| --- | --- | --- | --- |
| Off-machine repository recovery | Owner-approved private Git remote or equivalent immutable off-machine repository copy. No push without separate owner approval. | Remote/copies inventory, access-control review, restore/clone test from off-machine media. | Not implemented; repository remains local-only. |
| Database backup | Automated, encrypted PostgreSQL backups with retention, rotation and monitored failure alerts. | Backup configuration, sample backup manifest, successful restore into an isolated database. | Not implemented. |
| Database restore drill | Restore a recent backup to a clean environment and verify schema migrations, row counts, RLS behaviour and audit append-only rules. | Dated restore-drill report with operator, commit, backup id, timings and verification results. | Not implemented. |
| Object/document recovery | Encrypted backup or replication for source documents, extraction artefacts, schema bundles and generated files. | Object-storage restore test, checksum comparison and missing-object report. | Not implemented. |
| Encryption keys | Documented key inventory, access control, rotation, escrow/export where approved and recovery procedure. Inventory must cover `FIELD_ENCRYPTION_KEY`, every id in `FIELD_ENCRYPTION_KEYS_RETIRED` and `FIELD_FINGERPRINT_KEY`. Ciphertext lives in `clients` (PAN, email, mobile), `taxpayer_identities` and `return_packages.payload_ciphertext`. Frozen packages are immutable, so their key can never be dropped; the fingerprint key can never change without re-fingerprinting every PAN. | Key-recovery drill evidence, a restore that decrypts one record of each kind, and separated-role access review. | Mechanism exists (key ids, retired-key list, 503 on unavailable keys); custody, escrow, rotation procedure and drill not implemented. |
| Application secrets | Secure storage and rotation for database URLs, OIDC client secrets, storage credentials and scanner configuration; no secrets in Git. | Secret-rotation record and configuration audit. | Development placeholders only; production process not implemented. |
| Audit and evidence preservation | Backup/restore process preserves append-only audit events, calculation runs, snapshots, packages and approvals. | Post-restore audit-query evidence and hash comparisons. | Not implemented. |
| Source archives | Immutable legal-source archives and hashes included in recovery scope. | Restore test including source archive hashes and manifest integrity. | Not implemented as a DR test. |
| Runbook | Written incident runbook covering backup failure, restore decision, key loss, storage loss and corruption discovery. | Approved runbook and tabletop exercise record. | Not implemented. |
| Monitoring | Alerts for backup age/failure, restore-test failure, storage errors and application/job health. | Alert configuration and test alert evidence. | Not implemented. |
| Recovery objectives | Agreed RTO/RPO for database, documents, keys and source archives. | Owner-approved recovery objectives. | Not agreed. |
| Access review | Named reviewers confirm production access, backup access and key access follow least privilege. | Signed access review. | Not implemented. |

## Minimum restore-drill scenario

1. Select the most recent eligible database backup and object-storage backup.
2. Restore into an isolated environment; never overwrite the development source of truth.
3. Run migration checks and verify the expected migration set.
4. Verify representative firm isolation through RLS as restricted roles.
5. Verify source documents by SHA-256 and audit events by immutable-row checks.
6. Verify legal-source archive hashes match the manifest.
7. Record actual recovery time and data-loss window against the approved RTO/RPO.
8. Capture failures, corrective actions and a repeat-drill date.

## Sign-off

OPS-001 is complete only when the owner and operator record: date, environment, backup ids, restore ids, operator, evidence links, failures found, corrective actions and next drill date.
