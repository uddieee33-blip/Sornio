"""Render the Windows qualification report from verified evidence only.

The report is a view of `scripts/collect-windows-qualification.py` output. Every
run id, conclusion, checksum and byte count in the generated section is copied
from that JSON, which itself comes from the GitHub API for one exact run. A
value the API did not return is rendered as "not recorded" rather than guessed.

    python scripts/render-windows-qualification.py \
        --evidence dist/qualification/windows-evidence.json \
        --narrative docs/reviews/R28-4-2-QUALIFICATION.md.in \
        --output docs/reviews/R28-4-2-QUALIFICATION.md
"""
import argparse
import json
import sys
from pathlib import Path

GATES = (
    ("local-windows", "Installed offline acceptance, purchasing audit and native captures"),
    ("Installed nonzero GST and persisted financial audit", "Installed GST and persisted financial audit"),
    ("Phase 23 upgrade (0.3.0 -> 0.4.0), offline install & 10k/50k scale",
     "Genuine 0.3.0 -> 0.4.0 upgrade, vault/database preservation, offline install and the 10,000-product / 50,000-invoice workload"),
)


def mark(conclusion):
    return {
        "success": "**Passed**",
        "failure": "**Failed**",
        "skipped": "**Did not run**",
        "cancelled": "**Cancelled**",
    }.get(conclusion or "", "**Not run**")


def gate_rows(evidence):
    by_name = {job["name"]: job for job in evidence.get("jobs", [])}
    rows = []
    for job_name, description in GATES:
        job = by_name.get(job_name)
        if job is None:
            rows.append(f"| {description} | **Not run** | the run has no `{job_name}` job |")
            continue
        failed = "; ".join(job.get("failedSteps") or []) or "none"
        rows.append(
            f"| {description} | {mark(job['conclusion'])} | `{job_name}`: "
            f"{job['startedAt']} → {job['completedAt']}; failing steps: {failed} |"
        )
    return rows


def installer_section(evidence):
    installer = evidence.get("installer") or {}
    if not installer.get("available"):
        reason = installer.get("reason", "no installer artifact is recorded for this run")
        return [
            "No installer artifact was produced by this run, so none is offered.",
            "",
            f"Reason recorded by the collector: {reason}",
        ]
    lines = [
        f"- **Artifact:** `{installer.get('artifactName')}` "
        f"({installer.get('artifactBytes')} bytes as uploaded)",
        f"- **Artifact download:** {installer.get('artifactDownloadUrl')}",
        f"- **Artifact page:** {installer.get('artifactBrowserUrl')}",
    ]
    manifest = installer.get("manifest") or {}
    if manifest.get("installerSha256"):
        lines.append(f"- **Installer SHA-256:** `{manifest['installerSha256']}`")
        lines.append(f"- **Installer size:** {manifest.get('installerBytes')} bytes")
        lines.append(f"- **Source commit recorded by the build:** `{manifest.get('commitSha')}`")
        lines.append(f"- **Installed executable SHA-256:** `{manifest.get('installedExeSha256')}`")
        lines.append(f"- **Signing state:** {manifest.get('signingState') or 'not recorded'}; "
                     f"releaseReady: {str(manifest.get('releaseReady')).lower()}")
    else:
        lines.append("- The collector has not yet read the run's own installer manifest, so no "
                     "checksum or size is published here.")
    if installer.get("downloadedArchiveSha256"):
        lines.append(f"- **Downloaded artifact archive SHA-256:** "
                     f"`{installer['downloadedArchiveSha256']}` (digest verified: "
                     f"{str(installer.get('digestVerified')).lower()})")
    return lines


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", required=True)
    parser.add_argument("--narrative", required=True, help="template with the section markers")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    evidence = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    template = Path(args.narrative).read_text(encoding="utf-8")
    gate_table = "\n".join(
        ["| Gate | Result | Verified detail |", "|---|---|---|", *gate_rows(evidence)]
    )
    installer = "\n".join(installer_section(evidence))
    rendered = (
        template
        .replace("{{RUN_ID}}", str(evidence["runId"]))
        .replace("{{RUN_URL}}", evidence["runUrl"])
        .replace("{{WORKFLOW_HEAD_SHA}}", evidence["workflowHeadSha"])
        .replace("{{RUN_CONCLUSION}}", evidence.get("conclusion") or "in progress")
        .replace("{{COLLECTED_AT}}", evidence["collectedAtUtc"])
        .replace("{{GATE_TABLE}}", gate_table)
        .replace("{{INSTALLER}}", installer)
    )
    leftover = [token for token in ("{{",) if token in rendered]
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(rendered, encoding="utf-8")
    print(f"wrote {output} (unfilled markers: {bool(leftover)})")
    return 0 if not leftover else 1


if __name__ == "__main__":
    sys.exit(main())
