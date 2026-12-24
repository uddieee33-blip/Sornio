# Sornio security release gate

A release checklist, not a certification. See [control coverage](security/posture.md) and [Neon staging](../neon/README.md). The hosted and installed Windows gates are separate; a green local build does not qualify either.

## Required before a production change

- Verify the exact branch, artifact, schema and environment. Require review and passing checks; apply only approved forward migrations. Preserve recovery and upgrade history. No deploy, access grant or migration against customer data without separate authorization.
- On isolated HTTPS staging, verify real account-holder sign-in, recovery, expiry, sign-out and current owner step-up. Verify that the provider session actually ends; browser cookie removal or an unconfirmed provider response is not proof of revocation. Use two tenant memberships and unauthenticated requests for API/role denials. Compare real database roles, ACLs and RLS to the locked migrations. Do not mint or copy test sessions into a provider.
- Qualify publisher credential storage, issuance, expiry, rotation, revocation and late retry on the installed app. Keep credentials, recovery codes and private data out of source, browser storage, logs and artifacts.
- Test installed Windows offline checkout, split/cash/credit/refund commits and retry, stock reconciliation, backup/restore and reconnect. Run with a new profile and an upgraded profile. UPI/card status must never imply external settlement without evidence.
- Keep the cloud generation fence until authentic native projection and owner approval can be verified under the same transaction lock as the current checkpoint. A read-only verification report or test fixture does not qualify cutover.
- Check root, desktop and mobile dependency audits, both Rust lockfiles and native builds, Chromium and Windows acceptance, and the full static/behavioral gates. Review unresolved findings and note which tests are local, synthetic, provider, or hardware evidence.
- Keep a reviewed rollback and incident plan for affected sessions, credentials, writes and backups. Verify release artifacts separately from a draft PR or an unsigned engineering build. Record owner approval and all unverified or blocked checks.

Historical provider audit and migration notes remain in Git and the review reports; they are not active deployment steps.
