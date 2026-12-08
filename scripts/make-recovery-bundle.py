"""Build a verified source recovery bundle for one exact candidate commit.

A recovery bundle is the fallback if the branch or the remote disappears, so the
one thing it may never do is describe a commit it does not contain. This script
therefore builds from an explicit commit, verifies the bundle with `git bundle
verify`, clones the bundle into a scratch directory and requires the clone's tip
to equal that commit, and hashes the exact bytes it wrote. Every identity in the
README it generates comes from one of those checks, never from an argument.

    python scripts/make-recovery-bundle.py \
        --commit "$(git rev-parse HEAD)" \
        --branch arena/6b011155-sornio \
        --release R28.4.2 \
        --output artifacts/r28-4-2-recovery
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True, help="exact candidate commit")
    parser.add_argument("--branch", required=True)
    parser.add_argument("--release", required=True, help="e.g. R28.4.2")
    parser.add_argument("--output", required=True)
    parser.add_argument("--pr", default="228")
    parser.add_argument("--repository", default="uddieee33-blip/Sornio")
    args = parser.parse_args()

    # A shallow clone produces a bundle that `git bundle verify` calls complete
    # and that still cannot be cloned: the history it needs was never fetched.
    # That is exactly the failure this script exists to prevent, so it refuses
    # to build one rather than publishing a package that only looks verified.
    if git("rev-parse", "--is-shallow-repository") == "true":
        raise SystemExit(
            "This checkout is shallow, so no bundle built here can contain complete "
            "history. Run `git fetch --unshallow origin` first.")

    # The commit must exist here, or nothing below can be verified.
    commit = git("rev-parse", "--verify", f"{args.commit}^{{commit}}")
    if commit != args.commit:
        raise SystemExit(f"{args.commit} is not a full commit in this repository (resolved {commit})")
    subject = git("log", "-1", "--format=%s", commit)

    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    stem = f"Sornio-{args.release}"
    bundle = output / f"{stem}.bundle"
    archive = output / f"{stem}-recovery.zip"
    readme = output / "README.txt"

    # Local branch tips only. Including the remote-tracking refs as well makes
    # the bundle carry two names that collapse to the same ref on clone
    # ("multiple updates for ref 'refs/remotes/origin/...' not allowed"), which
    # is a package nobody can import. `git bundle verify` also needs a
    # repository context, so it runs here rather than in the scratch clone.
    refs = [f"refs/heads/{args.branch}"] + [f"refs/heads/{name}" for name in ("main",)
                                           if name != args.branch]
    git("bundle", "create", str(bundle), *refs)
    verify = git("bundle", "verify", str(bundle))
    if "complete history" not in verify and "complete bundle" not in verify:
        raise SystemExit(f"git bundle verify did not report a complete bundle:\n{verify}")

    with tempfile.TemporaryDirectory() as scratch:
        clone = Path(scratch) / "recovery"
        git("clone", "--quiet", str(bundle), str(clone))
        tip = git("rev-parse", f"origin/{args.branch}", cwd=clone)
        present = subprocess.run(["git", "cat-file", "-e", f"{commit}^{{commit}}"],
                                 cwd=clone, capture_output=True).returncode == 0
        if tip != commit or not present:
            raise SystemExit(
                f"The bundle does not reproduce the candidate: branch tip is {tip}, "
                f"candidate present: {present}"
            )

    bundle_bytes = bundle.stat().st_size
    bundle_sha = sha256(bundle)
    readme_text = f"""Sornio {args.release} source recovery bundle

Candidate source commit: {commit}
Candidate subject: {subject}
Branch: {args.branch}
Repository: https://github.com/{args.repository}
Draft PR (not merged, not releasable): https://github.com/{args.repository}/pull/{args.pr}
Built at: {datetime.now(timezone.utc).isoformat()}

This bundle preserves the candidate's complete Git history as it stands. Verify it with:
  git bundle verify {bundle.name}
Import it into an empty repository with:
  git clone {bundle.name} sornio-recovery

Verification performed when this bundle was built:
  * git bundle verify reported A complete bundle
  * a scratch clone's {args.branch} tip equals {commit}
  * the candidate commit is reachable inside the clone
{bundle.name}: SHA-256 {bundle_sha}, {bundle_bytes} bytes.

This is a source recovery package, not a Windows installer, and it qualifies
nothing by itself. Test results and installer records belong to the workflow run
named in docs/reviews/{args.release.replace('.', '-').upper()}-QUALIFICATION.md;
evidence for any other commit is not evidence for this one.

Release posture: this candidate is NOT commercially released. The installer is
unsigned (no Authenticode certificate is configured), signing therefore reports
BLOCKED with releaseReady:false, and founder approval has not been given. No
merge or commercial-release authorization is implied by this package.
"""
    readme.write_text(readme_text, encoding="utf-8")
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as package:
        package.write(bundle, bundle.name)
        package.write(readme, readme.name)

    record = {
        "release": args.release,
        "commit": commit,
        "branch": args.branch,
        "bundle": {"name": bundle.name, "bytes": bundle_bytes, "sha256": bundle_sha},
        "zip": {"name": archive.name, "bytes": archive.stat().st_size, "sha256": sha256(archive)},
        "bundleVerify": ("complete history" in verify or "complete bundle" in verify),
    }
    (output / "recovery.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(record, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
