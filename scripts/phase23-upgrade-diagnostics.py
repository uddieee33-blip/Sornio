#!/usr/bin/env python3
"""Sanitized, always-uploadable failure evidence for the Windows Phase 23 upgrade gate."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


_SECRET = re.compile(
    r"""(?i)([\"']?\b(?:password|passwd|token|secret|credential)[\"']?\s*[:=]\s*)([\"']?)([^\"'\s,;}]+)\2"""
)
_PROFILE = re.compile(r"(?i)(?:[A-Z]:\\Users\\)[^\\\s]+", re.I)
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def sanitize(value: Any, limit: int = 8000) -> str:
    text = str(value or "")
    text = _SECRET.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED]{m.group(2)}", text)
    text = _PROFILE.sub(r"[RUNNER-USER]", text)
    text = _CONTROL.sub(" ", text)
    return text[:limit]


def _command_escape(value: str) -> str:
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def write_failure_evidence(payload: dict[str, Any], output_dir: Path, summary_path: Path | None = None) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    stage = sanitize(payload.get("stage", "upgrade-preflight"), 300)
    exception_type = sanitize(payload.get("exceptionType", "UnknownError"), 300)
    message = sanitize(payload.get("message", "No exception message was captured."), 4000)
    stack = sanitize(payload.get("stackTrace", ""), 8000)
    console_lines = payload.get("console", [])
    if not isinstance(console_lines, list):
        console_lines = [console_lines]
    console = "\n".join(sanitize(line, 4000) for line in console_lines)
    console_path = output_dir / "upgrade-console.log"
    console_path.write_text(console + ("\n" if console else ""), encoding="utf-8", newline="\n")

    screenshot_candidates = payload.get("screenshots", [])
    screenshots = [sanitize(name, 500) for name in screenshot_candidates if str(name).lower().endswith((".png", ".jpg", ".jpeg"))]
    installer_candidates = payload.get("installers", [])
    installers = []
    if isinstance(installer_candidates, list):
        for item in installer_candidates:
            if not isinstance(item, dict):
                continue
            installers.append({
                "role": sanitize(item.get("role", "unknown"), 100),
                "fileName": sanitize(item.get("fileName", ""), 500),
                "bytes": item.get("bytes") if isinstance(item.get("bytes"), int) else None,
                "productVersion": sanitize(item.get("productVersion", ""), 100),
                "sha256": sanitize(item.get("sha256", ""), 64),
                "present": item.get("present") if isinstance(item.get("present"), bool) else None,
                "identityCaptureError": sanitize(item.get("identityCaptureError", ""), 200),
            })
    evidence = {
        "schemaVersion": 1,
        "recordedAtUtc": datetime.now(timezone.utc).isoformat(),
        "sourceSha": sanitize(payload.get("sourceSha", os.environ.get("GITHUB_SHA", "unknown")), 100),
        "runId": sanitize(payload.get("runId", os.environ.get("GITHUB_RUN_ID", "unknown")), 100),
        "stage": stage,
        "exceptionType": exception_type,
        "message": message,
        "stackTrace": stack,
        "consoleFile": console_path.name,
        "installers": installers,
        "screenshots": screenshots,
        "result": "FAIL",
    }
    (output_dir / "upgrade-failure-checkpoint.json").write_text(
        json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    annotation = f"::error title=Phase 23 upgrade failure::{_command_escape(f'{stage}: {exception_type}: {message}') }"
    summary_message = message.replace("\r", " ").replace("\n", " ")
    installer_summary = "\n".join(
        f"- **Installer {item['role']}:** `{item['fileName']}` · {item['bytes']} bytes · "
        f"ProductVersion `{item['productVersion']}` · SHA-256 `{item['sha256']}`"
        for item in installers if item.get("fileName")
    )
    summary = (
        "## Phase 23 upgrade failure diagnostics\n\n"
        f"- **Stage:** `{stage}`\n- **Exception:** `{exception_type}`\n"
        f"- **Message:** {summary_message}\n- **Checkpoint:** `upgrade-failure-checkpoint.json`\n"
        f"- **Console:** `upgrade-console.log` (sanitized UTF-8)\n"
        + (f"\n### Installer identities\n\n{installer_summary}\n" if installer_summary else "")
    )
    if summary_path:
        summary_path.parent.mkdir(parents=True, exist_ok=True)
        with summary_path.open("a", encoding="utf-8", newline="\n") as stream:
            stream.write(summary)
    print(annotation)
    print(summary, end="")
    return evidence


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--summary", type=Path)
    args = parser.parse_args()
    try:
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict):
            raise ValueError("diagnostic input must be a JSON object")
        write_failure_evidence(payload, args.output_dir, args.summary)
    except Exception as exc:  # diagnostics must never turn a failed test green
        print(f"::error title=Phase 23 diagnostic recorder failed::{_command_escape(type(exc).__name__ + ': ' + str(exc))}")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
