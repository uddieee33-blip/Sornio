"""Pinned historical Git sources required by desktop acceptance contracts.

The hashes and trees identify immutable reviewed source snapshots. Keep the
preflight's list centralized here so the unittest and workflow cannot silently
drift to different history assumptions.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASELINE_COMMIT = "0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9"
BASELINE_TREE = "16be5e8a8ccaacb8d67ea524c2f03250d0f5a528"
LEGACY_REPAIR_COMMIT = "56821ab0711f2cf18040a388c5b4deca21ea5741"
LEGACY_REPAIR_TREE = "796e22255844ff7e7eec899791d9e647ff0b1b13"

BASELINE_FILES = (
    "apps/desktop/src/CustomerPanel.tsx",
    "apps/desktop/src/SupplierPanel.tsx",
    "apps/desktop/src/RetailPanel.tsx",
    "apps/desktop/src/retail-types.ts",
    "apps/desktop/src/AccessGate.tsx",
)
HISTORICAL_SOURCES = (
    ("immutable 0.3.0 baseline", BASELINE_COMMIT, BASELINE_TREE, BASELINE_FILES),
    ("R27 legacy retail acceptance", LEGACY_REPAIR_COMMIT, LEGACY_REPAIR_TREE,
     ("apps/desktop/check-native.py",)),
)


class HistoricalSourceUnavailable(RuntimeError):
    """An acceptance contract's pinned Git source cannot be read."""


def git_text(*args: str, root: Path = ROOT) -> str:
    try:
        result = subprocess.run(
            ["git", *args], cwd=root, text=True, encoding="utf-8", errors="strict",
            capture_output=True, check=False,
        )
    except (OSError, UnicodeError) as error:
        raise HistoricalSourceUnavailable(
            f"git {' '.join(args)} could not be read as UTF-8: {error}") from error
    if result.returncode:
        detail = result.stderr.strip() or result.stdout.strip() or f"exit {result.returncode}"
        raise HistoricalSourceUnavailable(f"git {' '.join(args)} failed: {detail}")
    return result.stdout


def source_at(commit: str, path: str, *, root: Path = ROOT) -> str:
    """Return a pinned source file; fail with its exact missing ref/path."""
    return git_text("show", f"{commit}:{path}", root=root)


def verify_history(*, root: Path = ROOT) -> list[dict[str, str]]:
    """Fail closed unless every pinned historical commit, tree, and file exists."""
    verified: list[dict[str, str]] = []
    for label, commit, expected_tree, files in HISTORICAL_SOURCES:
        resolved = git_text("rev-parse", "--verify", f"{commit}^{{commit}}", root=root).strip()
        if resolved != commit:
            raise HistoricalSourceUnavailable(
                f"{label} resolved to {resolved}, expected immutable commit {commit}")
        tree = git_text("show", "-s", "--format=%T", commit, root=root).strip()
        if tree != expected_tree:
            raise HistoricalSourceUnavailable(
                f"{label} tree mismatch at {commit}: {tree}, expected {expected_tree}")
        for path in files:
            source_at(commit, path, root=root)
        verified.append({"label": label, "commit": commit, "tree": tree,
                         "files": ",".join(files)})
    return verified
