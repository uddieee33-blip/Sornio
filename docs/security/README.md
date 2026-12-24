# Sornio security dossier

This directory holds the security documentation for the product. It is
documentation and a register, **not a certification**. Every claim here points
at a file or a command in this repository that can be re-run; where a claim
cannot be proved from the tree it says so.

| Document | What it answers |
| --- | --- |
| [`threat-model.md`](./threat-model.md) | What is being protected, from whom, and where the boundary actually sits |
| [`posture.md`](./posture.md) | The controls that exist today, one per layer, with the source and the gate that pins each one |
| [`findings-register.md`](./findings-register.md) | Open and closed findings from the R29→R30 and R30.2 audits, each with evidence and residual risk |
| [`../reviews/R30.2-DELIVERY.md`](../reviews/R30.2-DELIVERY.md) | R30.2 scope, verification evidence, and the no-deploy qualification boundary |
| [`../security-release-gate.md`](../security-release-gate.md) | The pre-release checklist itself |

## How to re-check this dossier

Nothing here should be taken on trust; each row of `posture.md` names the gate
that fails if the control regresses. The relevant gates in one place:

```bash
npm run verify:security            # web security invariants
npm run verify:recovery            # session and password-proof contracts
npm run verify:neon                # current hosted gateway, ACLs and synthetic SQL contracts
npm run verify:local-schema        # schema replay, append-only guards and money invariants
npm run verify:replication         # native replication, tenant isolation and restore candidate tests
npm run verify                     # all chained local gates
npm run verify:cargo-lock          # manifest/lockfile consistency, not a Cargo audit
python3 scripts/verify-purchasing-protocol.py
npm run verify:windows-release     # installer contracts, not an installed Windows test
```

Separate integration gates use a disposable PostgreSQL cluster
(`verify:replication-postgres`, `scripts/verify-neon-postgres.mjs`), native
SQLCipher fixtures over TLS (`verify:replication-native-https`), and installed
Windows workflows. They are not implied by a green `npm run verify`. The
[staging guide](../../neon/README.md) describes which checks still require a
real provider account, an authorized stage, or physical hardware.

## What this dossier deliberately does not claim

- No external penetration test has been performed.
- No formal certification (SOC 2, ISO 27001, DPDP audit) exists.
- This dossier does not establish current physical-device acceptance (iPad/Safari
  or installed Windows at 125–150% scaling). Browser emulation does not replace it.
- The threat model describes the product as it is built for a single shop on
  its own device, with an optional cloud path; it is not a description of a
  multi-tenant SaaS deployment that does not exist in this tree.
