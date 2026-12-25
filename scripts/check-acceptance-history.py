#!/usr/bin/env python3
"""Verify pinned historical Git sources required by desktop acceptance tests.

Use --fetch in a deliberately shallow checkout to fetch the two immutable
source commits explicitly. CI uses a complete-history checkout and verifies
without network fetching.
"""
import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/desktop"))
from acceptance_history import (  # noqa: E402
    HISTORICAL_SOURCES,
    HistoricalSourceUnavailable,
    git_text,
    verify_history,
)


def fetch_required_sources() -> None:
    for label, commit, _tree, _files in HISTORICAL_SOURCES:
        try:
            git_text("rev-parse", "--verify", f"{commit}^{{commit}}")
        except HistoricalSourceUnavailable:
            print(f"Fetching pinned historical source for {label}: {commit}")
            result = subprocess.run(
                ["git", "fetch", "--no-tags", "--depth=1", "origin", commit],
                cwd=ROOT, text=True, capture_output=True, check=False,
            )
            if result.returncode:
                detail = result.stderr.strip() or result.stdout.strip()
                raise HistoricalSourceUnavailable(
                    f"Could not fetch {label} {commit}: {detail}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true",
                        help="fetch missing pinned commits explicitly in a shallow checkout")
    args = parser.parse_args()
    try:
        if args.fetch:
            fetch_required_sources()
        for record in verify_history():
            print("VERIFIED " + " | ".join(f"{key}={value}" for key, value in record.items()))
    except HistoricalSourceUnavailable as error:
        print(f"HISTORICAL ACCEPTANCE PREFLIGHT FAILED: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
