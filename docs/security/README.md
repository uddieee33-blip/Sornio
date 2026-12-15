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
npm run verify:security          # 68 invariants over the web security layer
npm run verify:audit-integrity   # append-only audit, actor binding, atomic plan history and invite-audit upgrade paths
npm run verify:recovery          # session guards plus step-up HMAC binding, TTL and tamper checks
npm run verify                   # the full chain in package.json (39 gates today)
npm run verify:local-schema      # schema replay, append-only guards, money invariants
npm run verify:replication       # RLS, JWT claims and tenant isolation against PGlite
python3 scripts/verify-local-schema.py   # same as verify:local-schema, directly
python3 scripts/verify-purchasing-protocol.py
node scripts/verify-windows-release.mjs
node scripts/verify-desktop-i18n.mjs
```

Two of these do not run in every environment and fail closed rather than
passing silently:

- `verify:replication-native-https` needs `DATABASE_URL` and exits 2 without it.
- `verify:ios-bundle` and `verify:uitest-target` need `apps/mobile/node_modules`
  and fail when it is absent.

## What this dossier deliberately does not claim

- No external penetration test has been performed.
- No formal certification (SOC 2, ISO 27001, DPDP audit) exists.
- No physical-device acceptance (iPad/Safari, installed Windows at 125–150%
  scaling) has been recorded; those remain listed as open gates in the R30
  delivery record (`docs/reviews/R30-DELIVERY.md`).
- The threat model describes the product as it is built for a single shop on
  its own device, with an optional cloud path; it is not a description of a
  multi-tenant SaaS deployment that does not exist in this tree.
