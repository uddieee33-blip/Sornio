Sornio R28.4.1 source recovery bundle

Candidate source commit: 970d383e6c68036c534ab8b192183f7c0120cdcc
Branch: arena/5e7bcffe-sornio
Stacked draft PR: https://github.com/uddieee33-blip/Sornio/pull/228
R28.4 source PR #226 base/head: 18c41cd4538fdbb02f1061a0e6be938715525b2f
Recovered R28.4 source implementation: 02665a892383d21fec9168d2321b2f5105b9f32d
Recovered R28.4 qualification/evidence: a151bf3d6258f5248a8fb99952ceb208b99481c8

This bundle preserves the candidate's Git history and the PR #226 source ref. Verify it with:
  git bundle verify Sornio-R28.4.1.bundle
Import it into an empty repository with:
  git clone Sornio-R28.4.1.bundle sornio-recovery

This is a source recovery package, not a Windows installer. Qualification for 970d383 is in progress; see docs/reviews/R28-4-1-QUALIFICATION.md and current runs linked in PR #228. Earlier test results and installer records for other source SHAs are not current-candidate qualification. Current status is not commercial release readiness. No merge or commercial-release authorization is implied.

Verified complete-history bundle SHA-256: ed0024d7e48d182d16b752c33eb92614689b30957d60eb23ebc0657fdee5d5e1 (35,401,469 bytes).
Verified ZIP SHA-256: afd9c8c88dc9e1bb3202c1e64b4394e5f5d133bd8a6e3ef25fc1ccf62662ccca (35,324,454 bytes). The ZIP contains this bundle and this README.

The previously reported short SHAs e2b7951 and 955b231 were not present in the local object database, local refs, GitHub commit API, or reported remote branch. The exact R28.4 file changes, report and rendered mock screenshot evidence were present in the persisted worktree. Their delta against PR #226 matched the reported R28.4 material. To avoid claiming unavailable object identities, the recovered contents were republished as commits 02665a8 and a151bf3 directly descended from PR #226 head 18c41cd.
