#!/usr/bin/env node
// RUSTSEC-2026-0459 / CVE-2026-119375 lives in the SQLite C amalgamation, not in
// any Rust API. So the thing that must be verified is the version of the Amalgamation
// that actually gets compiled, and that SQLCipher is genuinely the build in use:
//
//   * `libsqlite3-sys` alone does not tell you the version; 0.35.0 vendors
//     SQLite 3.46.1 inside itself, 0.38.x vendors 3.51.3, and only 0.41+ take
//     the amalgamation from `sqlcipher-src`.
//   * A rusqlite version bump that silently lost the SQLCipher feature would
//     still "fix" the advisory by building plain SQLite, which would be far
//     worse for this product: the local database would stop being encrypted.
//
// Runs in two modes:
//   node scripts/verify-native-sqlite.mjs            # static: lockfiles + build graph
//   node scripts/verify-native-sqlite.mjs --built    # also link a real binary and ask it
//
// Exit codes: 0 pass, 1 failure, 2 could not evaluate (missing input, no cargo).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXED_SQLITE = [3, 54, 0]; // first release containing the upstream fix
// The advisory's own patched floor. Necessary but NOT sufficient for this
// product: it describes the `bundled` (plain SQLite) path. Under
// `bundled-sqlcipher` the amalgamation lags a release behind, and the advisory
// itself notes 0.39.0/0.39.1 pull sqlcipher-src 419.0.6 = SQLite 3.53.4, which
// is still affected. Checks below therefore assert the compiled SQLite version,
// not just this floor.
const MIN_LIBSQLITE3_SYS = [0, 39, 0];
const CIPHER_SOURCE = "sqlcipher-src"; // SQLCipher 4.x from 0.41 onwards

const LOCKFILES = ["packages/local-store/Cargo.lock", "apps/desktop/src-tauri/Cargo.lock"];

const checks = [];
let failed = 0;
function check(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!ok) failed += 1;
  const mark = ok ? "ok" : "FAIL";
  console.log(`  ${mark.padEnd(4)} ${name}${detail ? ` -- ${detail}` : ""}`);
}

// Minimal Cargo.lock reader: [[package]] blocks with name = "..." / version = "...".
function readLockfile(rel) {
  const text = readFileSync(resolve(root, rel), "utf8");
  const packages = new Map();
  for (const block of text.split(/^\[\[package\]\]$/m).slice(1)) {
    const name = block.match(/^name = "(.*)"$/m)?.[1];
    if (!name) continue;
    const version = block.match(/^version = "(.*)"$/m)?.[1];
    const deps = [];
    const depBlock = block.match(/^dependencies = \[([\s\S]*?)^\]$/m);
    if (depBlock) {
      for (const line of depBlock[1].split("\n")) {
        const m = line.match(/^\s*"(.*)",?$/);
        if (m) deps.push(m[1]);
      }
    }
    if (!packages.has(name)) packages.set(name, []);
    packages.get(name).push({ version, deps });
  }
  return packages;
}

function cmp(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const x = Number(a[i] ?? 0);
    const y = Number(b[i] ?? 0);
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function versionsOf(packages, name) {
  return (packages.get(name) ?? []).map((p) => p.version);
}

// Which package pinned rusqlite, and with what features?
function rusqliteDeclarations() {
  const out = [];
  for (const rel of ["packages/local-store/Cargo.toml", "apps/desktop/src-tauri/Cargo.toml"]) {
    const text = readFileSync(resolve(root, rel), "utf8");
    // Strip comment lines first: the rationale comments quote old versions.
    const live = text
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    const m = live.match(/^rusqlite\s*=\s*\{([^}]*)\}/m);
    if (!m) continue;
    const version = m[1].match(/version\s*=\s*"([^"]+)"/)?.[1];
    const features = m[1].match(/features\s*=\s*\[([^\]]*)\]/)?.[1] ?? "";
    out.push({
      file: rel,
      version,
      features: features.split(",").map((f) => f.trim().replace(/"/g, "")).filter(Boolean),
    });
  }
  return out;
}

console.log("verify-native-sqlite: static build-graph checks");

if (!LOCKFILES.every((f) => existsSync(resolve(root, f)))) {
  console.error("cannot evaluate: a native lockfile is missing");
  process.exit(2);
}

const locks = new Map(LOCKFILES.map((rel) => [rel, readLockfile(rel)]));

// 1. libsqlite3-sys must be at or above the patched release in every lockfile.
for (const [rel, packages] of locks) {
  const versions = versionsOf(packages, "libsqlite3-sys");
  if (versions.length === 0) {
    check(`${rel}: libsqlite3-sys present`, false, "not in lockfile");
    continue;
  }
  for (const v of versions) {
    check(
      `${rel}: libsqlite3-sys ${v} >= ${MIN_LIBSQLITE3_SYS.join(".")}`,
      cmp(v.split("."), MIN_LIBSQLITE3_SYS) >= 0,
      v,
    );
  }
}

// 2. SQLCipher, not plain SQLite, is the amalgamation source. `sqlcipher-src`
//    is the proxy: its presence means the C build switched to SQLCipher 4.x.
for (const [rel, packages] of locks) {
  check(`${rel}: builds ${CIPHER_SOURCE}`, packages.has(CIPHER_SOURCE),
    versionsOf(packages, CIPHER_SOURCE).join(",") || "absent");
}

// 3. Every rusqlite declaration keeps the SQLCipher feature. Dropping it would
//    "clear" the advisory by building an unencrypted database.
//    Only local-store declares rusqlite; the desktop crate reaches it through a
//    path dependency, so there must be exactly one declaring manifest and the
//    desktop must not gain a second, differently-featured copy.
const declarations = rusqliteDeclarations();
check("rusqlite declared exactly once, in local-store",
  declarations.length === 1 && declarations[0].file === "packages/local-store/Cargo.toml",
  declarations.map((d) => `${d.file}@${d.version}`).join(","));
const desktopManifest = readFileSync(resolve(root, "apps/desktop/src-tauri/Cargo.toml"), "utf8");
check("desktop crate still depends on local-store by path",
  /sornio-local-store\s*=\s*\{\s*path\s*=/.test(desktopManifest), "path dependency intact");
for (const d of declarations) {
  check(`${d.file}: rusqlite keeps bundled-sqlcipher-vendored-openssl`,
    d.features.includes("bundled-sqlcipher-vendored-openssl"), `rusqlite ${d.version}`);
}

// 4. The bug itself: the declared SQLite version must be at or above the fixed line.
//    Mapped from the build graph, because the manifest feature name does not say it.
for (const [rel, packages] of locks) {
  const cipher = versionsOf(packages, CIPHER_SOURCE);
  const libsys = versionsOf(packages, "libsqlite3-sys");
  let built = null;
  if (cipher.length > 0 && cipher.every((v) => v.startsWith("420."))) built = [3, 54, 1];
  else if (cipher.length > 0 && cipher.every((v) => v.startsWith("419."))) built = [3, 53, 4];
  else if (libsys.some((v) => v.startsWith("0.38"))) built = [3, 51, 3];
  else if (libsys.some((v) => v.startsWith("0.35"))) built = [3, 46, 1];
  check(
    `${rel}: compiled SQLite ${built ? built.join(".") : "unknown"} >= ${FIXED_SQLITE.join(".")}`,
    built !== null && cmp(built, FIXED_SQLITE) >= 0,
    built ? `sqlcipher-src ${cipher.join(",") || "none"}` : "unrecognised build graph",
  );
}

// 5. Both lockfiles agree. Two different SQLites in one workspace is itself a bug:
//    the desktop binary and its path dependency would disagree on the file format.
const builtSets = [...locks.values()].map((p) => `${versionsOf(p, "libsqlite3-sys")}|${versionsOf(p, "sqlcipher-src")}`);
check("lockfiles agree on the native build", new Set(builtSets).size === 1, builtSets.join(" vs "));

// 6. Advisory gate, if cargo-audit happens to be installed. Not required here --
//    CI runs it as its own step -- but never silently skipped when present.
if (process.env.VERIFY_NATIVE_SQLITE_AUDIT !== "0") {
  let audit = null;
  try {
    audit = execFileSync("cargo", ["audit", "--version"], { encoding: "utf8" }).trim();
  } catch {
    audit = null;
  }
  if (audit === null) {
    console.log("  skip cargo-audit absent (CI runs it as a separate step)");
  } else {
    for (const rel of LOCKFILES) {
      let out = "";
      let code = 0;
      try {
        out = execFileSync("cargo", ["audit", "--file", rel], { encoding: "utf8", stdio: "pipe" });
      } catch (error) {
        out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
        code = error.status ?? 1;
      }
      const hit = /RUSTSEC-2026-0459/.test(out);
      check(`${rel}: cargo-audit clean of RUSTSEC-2026-0459`, code === 0 && !hit,
        hit ? "advisory still reported" : `exit ${code}`);
    }
  }
}

// Optional dynamic mode: link a real binary, so the version above is confirmed by
// the compiled artefact rather than by the lockfile's story about it.
if (process.argv.includes("--built")) {
  console.log("verify-native-sqlite: dynamic checks against a linked binary");
  const probe = resolve(root, "packages/local-store/tests/sqlite_version_probe.rs");
  try {
    const cargo = execFileSync("cargo", ["--version"], { encoding: "utf8" }).trim();
    console.log(`  cargo: ${cargo}`);
  } catch {
    console.error("cannot evaluate: cargo not on PATH, --built requires a Rust toolchain");
    process.exit(2);
  }
  // The authoritative dynamic assertion lives in Rust, because only the Rust
  // build links the same amalgamation the product ships. Delegating keeps a
  // single source of truth for the expected version.
  try {
    const out = execFileSync(
      "cargo",
      ["test", "--manifest-path", "packages/local-store/Cargo.toml", "--test",
        "native_sqlite_version", "--", "--nocapture"],
      { cwd: root, encoding: "utf8", stdio: "pipe" },
    );
    const line = out.match(/sqlcipher compiler=(\S+) sqlite_version=(\S+) cipher_version=(\S+)/);
    check("linked binary reports the expected SQLCipher build",
      Boolean(line) && cmp((line?.[2] ?? "0.0.0").split("."), [...FIXED_SQLITE]) >= 0,
      line ? line[0] : "probe produced no version line");
  } catch (error) {
    const out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    const line = out.match(/sqlcipher compiler=(\S+) sqlite_version=(\S+) cipher_version=(\S+)/);
    check("linked binary reports the expected SQLCipher build", false,
      line ? `got ${line[0]}` : "cargo test failed");
  }
  if (!existsSync(probe)) {
    check("dynamic probe present", false, probe);
  }
}

const total = checks.length;
if (failed > 0) {
  console.error(`\nverify-native-sqlite: ${failed} of ${total} checks FAILED`);
  process.exit(1);
}
console.log(`\nverify-native-sqlite: ${total} checks passed`);
