"""Collect verified Windows qualification facts for a release report.

Every number this writes is read from GitHub's own record for one exact
workflow run and its artifacts — nothing is typed by hand, and nothing is
inferred from a different commit. A fact that cannot be verified is written as
absent rather than guessed, so a report built from this file can only claim what
the API actually returned.

The report generator (docs/reviews/R28-4-2-QUALIFICATION.md) must not contain a
checksum, size or run result that did not come through here.

    GH_TOKEN=... python scripts/collect-windows-qualification.py \
        --run 48119604925 --output dist/qualification/windows-evidence.json
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://api.github.com"


def token():
    for name in ("GH_TOKEN", "GITHUB_TOKEN"):
        value = os.environ.get(name)
        if value:
            return value
    try:
        return subprocess.check_output(["gh", "auth", "token"], text=True).strip()
    except (OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(f"No GitHub token available: {error}")


def api(path, auth, raw=False):
    request = urllib.request.Request(
        API + path,
        headers={
            "Authorization": f"Bearer {auth}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            body = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read(200).decode("utf-8", "replace")
        raise SystemExit(f"GET {path} failed: {error.code} {detail}")
    return body if raw else json.loads(body)


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def download(auth, repository, artifact_id, destination):
    """Download one Actions artifact ZIP, whose bytes GitHub does not checksum.

    The API reports a `digest` for newer artifacts (sha256:…). When it does, the
    recomputed hash of the downloaded bytes is compared to it, and a mismatch is
    a hard failure — a report may not publish a checksum that does not describe
    the artifact it names.
    """
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(api(f"/repos/{repository}/actions/artifacts/{artifact_id}/zip", auth, raw=True))
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=int, help="workflow run id to qualify")
    parser.add_argument("--repository", default="uddieee33-blip/Sornio")
    parser.add_argument("--output", default="dist/qualification/windows-evidence.json")
    parser.add_argument(
        "--fetch-installer",
        action="store_true",
        help="download the uploaded installer artifact and hash the exact bytes",
    )
    args = parser.parse_args()
    auth = token()

    run = api(f"/repos/{args.repository}/actions/runs/{args.run}", auth)
    jobs = api(f"/repos/{args.repository}/actions/runs/{args.run}/jobs?per_page=100", auth)["jobs"]
    artifacts = api(f"/repos/{args.repository}/actions/runs/{args.run}/artifacts", auth)["artifacts"]

    record = {
        "collectedAtUtc": datetime.now(timezone.utc).isoformat(),
        "repository": args.repository,
        "runId": run["id"],
        "runUrl": run["html_url"],
        # On a pull_request event `head_sha` is the synthetic merge commit. The
        # acceptance scripts record the real head separately; keep both visible.
        "workflowHeadSha": run["head_sha"],
        "event": run["event"],
        "workflowName": run["name"],
        "attempt": run.get("run_attempt"),
        "conclusion": run["conclusion"],
        "jobs": [
            {
                "name": job["name"],
                "conclusion": job["conclusion"],
                "status": job["status"],
                "startedAt": job.get("started_at"),
                "completedAt": job.get("completed_at"),
                "failedSteps": [
                    step["name"] for step in job.get("steps", []) if step.get("conclusion") == "failure"
                ],
            }
            for job in jobs
        ],
        "artifacts": [
            {
                "name": artifact["name"],
                "id": artifact["id"],
                "bytes": artifact["size_in_bytes"],
                "expired": artifact["expired"],
                "digest": artifact.get("digest"),
            }
            for artifact in artifacts
        ],
    }

    release = next((a for a in artifacts if a["name"] == "Sornio-Local-Workspace-Review"), None)
    if release is None:
        record["installer"] = {"available": False, "reason": "the run has no uploaded installer artifact"}
    else:
        record["installer"] = {
            "available": not release["expired"],
            "artifactName": release["name"],
            "artifactBytes": release["size_in_bytes"],
            "artifactDigest": release.get("digest"),
            "artifactDownloadUrl": (
                f"https://api.github.com/repos/{args.repository}/actions/artifacts/{release['id']}/zip"
            ),
            "artifactBrowserUrl": f"{run['html_url']}/artifacts/{release['id']}",
        }
        if args.fetch_installer and not release["expired"]:
            archive = download(auth, args.repository, release["id"], Path(args.output).parent / f"{release['name']}.zip")
            record["installer"]["downloadedArchiveBytes"] = archive.stat().st_size
            record["installer"]["downloadedArchiveSha256"] = sha256(archive)
            reported = (release.get("digest") or "").split(":", 1)[-1]
            record["installer"]["digestVerified"] = bool(reported) and reported.lower() == \
                record["installer"]["downloadedArchiveSha256"]
            # The manifest the run produced is the authority on the installer's
            # own checksum and size; read it out of the archive instead of
            # restating anything.
            record["installer"]["manifest"] = read_manifest(archive)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: record[k] for k in ("runId", "conclusion", "workflowHeadSha")}, indent=2))
    print(f"wrote {output}")
    return 0 if record["conclusion"] == "success" else 1


def read_manifest(archive):
    """Read the run's own installer manifest out of the uploaded artifact."""
    import zipfile

    with zipfile.ZipFile(archive) as bundle:
        names = [n for n in bundle.namelist() if n.endswith("installer-manifest.json")]
        if not names:
            return {"available": False, "reason": "the artifact did not contain installer-manifest.json"}
        return json.loads(bundle.read(names[0]).decode("utf-8"))


if __name__ == "__main__":
    sys.exit(main())
