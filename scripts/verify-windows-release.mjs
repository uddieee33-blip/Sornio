#!/usr/bin/env node
/**
 * One product, one installer, one identity.
 *
 * The repository contains two Windows applications:
 *
 *   apps/desktop   Tauri + Rust + React, offline, bundled assets  <- THE PRODUCT
 *   desktop/windows  C#/WebView2 shell around the hosted web app  <- review only
 *
 * They used to share an executable name (`Sornio`), an installer name
 * (`Sornio-Setup-x64`), and both uploaded Windows artefacts. A shop could
 * therefore be handed an online-only build and never know. Nothing in a compiler
 * or a test suite catches that, so it is asserted here instead:
 *
 *   1. only the offline Tauri app may produce a shop-facing installer;
 *   2. the hosted preview may only run manually and may only emit artefacts
 *      whose names cannot be mistaken for the product;
 *   3. the two binaries can never share a name;
 *   4. the product's identity and version agree across three manifests, because
 *      a version that drifts silently breaks upgrade and data preservation;
 *   5. the product window is a bundled, offline, devtools-closed, local-only
 *      capability window.
 *
 * Static analysis of configuration and workflow files. It proves packaging
 * intent, never that an installer built or installed.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOWS = '.github/workflows';
const PRODUCT = 'apps/desktop';
let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
  console.log(`ok   ${label}`);
};

const read = path => readFileSync(path, 'utf8');
const workflows = readdirSync(WORKFLOWS)
  .filter(name => name.endsWith('.yml'))
  .map(name => ({ name, path: join(WORKFLOWS, name), text: read(join(WORKFLOWS, name)) }));

// --- 0. Structural analyzer for the fail-closed installer lifecycle ---------
// check-installer.ps1 must fail the build when a native child process exits
// non-zero. That invariant is proven structurally, not by matching one
// helper's spelling: any helper function that runs a child process must throw
// inside an `if (<exit code> -ne 0)` block and nowhere else (so the success
// path is never blocked and a failure can never be swallowed), and every
// lifecycle stage literal must be invoked through such a verified guard.
function psScan(text) {
  // Blank comments and string contents, preserving length and newlines, so
  // brace/keyword matching is not confused by prose inside strings.
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') { out += ' '; i += 1; }
    } else if (ch === "'" || ch === '"') {
      const quote = ch;
      out += quote; i += 1;
      while (i < text.length && text[i] !== quote) {
        if (quote === "'" && text[i] === "'" && text[i + 1] === "'") { out += '   '; i += 3; continue; }
        if (quote === '"' && text[i] === '`') { out += '  '; i += 2; continue; }
        out += text[i] === '\n' ? '\n' : ' '; i += 1;
      }
      out += quote; i += 1;
    } else { out += ch; i += 1; }
  }
  return out;
}
function psMatchBrace(scan, open) {
  let depth = 0;
  for (let i = open; i < scan.length; i += 1) {
    if (scan[i] === '{') depth += 1;
    else if (scan[i] === '}') { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}
function psFunctions(text) {
  const scan = psScan(text);
  const fns = [];
  const re = /\bfunction\s+([A-Za-z][\w-]*)\s*(\([^()]*\))?\s*\{/g;
  let m;
  while ((m = re.exec(scan))) {
    const open = m.index + m[0].length - 1;
    const close = psMatchBrace(scan, open);
    if (close < 0) break;
    fns.push({ name: m[1], body: text.slice(open + 1, close), bodyScan: scan.slice(open + 1, close) });
    re.lastIndex = close + 1;
  }
  return fns;
}
function lifecycleGuards(text) {
  const guards = new Set();
  const offenders = [];
  for (const fn of psFunctions(text)) {
    const bodyScan = fn.bodyScan;
    const condRe = /\bif\s*\(/g;
    const blocks = [];
    let hasExitCheck = false;
    let throwInside = false;
    let m;
    while ((m = condRe.exec(bodyScan))) {
      const pOpen = m.index + m[0].length - 1;
      let depth = 0;
      let j = pOpen;
      for (; j < bodyScan.length; j += 1) {
        if (bodyScan[j] === '(') depth += 1;
        else if (bodyScan[j] === ')') { depth -= 1; if (depth === 0) break; }
      }
      if (j >= bodyScan.length) break;
      const cond = bodyScan.slice(pOpen + 1, j);
      let k = j + 1;
      while (k < bodyScan.length && /\s/.test(bodyScan[k])) k += 1;
      if (bodyScan[k] !== '{') { condRe.lastIndex = j + 1; continue; }
      const close = psMatchBrace(bodyScan, k);
      if (close < 0) break;
      blocks.push([k + 1, close]);
      if (/LASTEXITCODE\s*-ne\s*0|ExitCode\s*-ne\s*0/.test(cond)) {
        hasExitCheck = true;
        if (/\bthrow\b/.test(bodyScan.slice(k + 1, close))) throwInside = true;
      }
      condRe.lastIndex = close + 1;
    }
    let masked = bodyScan;
    for (const [a, b] of blocks.sort((x, y) => y[0] - x[0])) {
      masked = masked.slice(0, a) + ' '.repeat(b - a) + masked.slice(b);
    }
    const throwOutside = /\bthrow\b/.test(masked);
    const runsChild = /\bStart-Process\b|\bpython\s|\bpy\s+-/.test(bodyScan);
    if (hasExitCheck && throwInside && !throwOutside) guards.add(fn.name);
    else if (runsChild) offenders.push(fn.name);
  }
  return { guards, offenders };
}
function analyzeLifecycle(text, stage) {
  const { guards, offenders } = lifecycleGuards(text);
  const errors = [];
  if (offenders.length) {
    errors.push(`child-process helpers without a fail-closed throw guard: ${offenders.join(', ')}`);
  }
  const callRe = new RegExp(`([A-Za-z][\\w-]*)\\s+'${stage.replace(/'/g, "''")}'`, 'g');
  const stageCalls = [...text.matchAll(callRe)].map(m => m[1]);
  if (!stageCalls.some(name => guards.has(name))) {
    errors.push(`stage '${stage}' is not invoked through an exit-code guard (calls: ${stageCalls.join(', ') || 'none'})`);
  }
  return { ok: errors.length === 0, errors, guards: [...guards], stageCalls };
}
// Analyzer self-tests on synthetic samples: the two real shapes must pass,
// and the three broken shapes must be rejected.
const LIFECYCLE_SELF_TESTS = {
  legacyCheckExit: `function Check-Exit([string] $stage) {
  if ($LASTEXITCODE -ne 0) { throw "Native acceptance failed: $stage" }
}
Check-Exit 'installed offline fixture'
`,
  modernInvokeNativeCheck: `function Invoke-NativeCheck([string] $stage, [string[]] $args) {
  Write-Output "stage: $stage"
  $out = python apps/desktop/check-native.py @args 2>&1 | Tee-Object -Variable nativeOut
  if ($LASTEXITCODE -ne 0) {
    Write-Output "::error::check-native failed at '$stage'"
    throw "Native acceptance failed: $stage"
  }
}
Invoke-NativeCheck 'installed offline fixture' @()
`,
  guardWithoutThrow: `function Weak([string] $stage) {
  python apps/desktop/check-native.py
  if ($LASTEXITCODE -ne 0) { Write-Output "stage failed: $stage" }
}
Weak 'installed offline fixture'
`,
  unconditionalThrow: `function Always([string] $stage) {
  python apps/desktop/check-native.py
  throw "boom $stage"
}
Always 'installed offline fixture'
`,
  stageNeverInvoked: `function Check-Exit([string] $stage) {
  if ($LASTEXITCODE -ne 0) { throw "Native acceptance failed: $stage" }
}
Check-Exit 'some other stage'
`,
};
for (const [name, sample] of Object.entries(LIFECYCLE_SELF_TESTS)) {
  const expectOk = name === 'legacyCheckExit' || name === 'modernInvokeNativeCheck';
  const result = analyzeLifecycle(sample, 'installed offline fixture');
  check(result.ok === expectOk,
    `lifecycle analyzer self-test '${name}' ${expectOk ? 'accepts' : 'rejects'} as required${result.ok === expectOk ? '' : ` — ${result.errors.join('; ')}`}`);
}

// --- 1. Exactly one workflow may build a shop-facing Windows installer -------
// Tauri's NSIS bundler writes `bundle/nsis/*-setup.exe`. The immutable
// 0.3.0 baseline is also built by the bounded historical diagnostic so it can
// seed a real legacy workspace; that artifact is a disposable test input, not
// a shop-facing product installer. Distinguish the baseline checkout rather
// than treating every NSIS build as a release publisher.
const installers = workflows.filter(w => /bundle\/nsis\/\*-setup\.exe/.test(w.text));
const productInstallers = installers.filter(w =>
  w.name === 'windows-local.yml' ||
  !/baseline-src\/apps\/desktop\/src-tauri\/target\/release\/bundle\/nsis\/\*-setup\.exe/.test(w.text));
assert.deepEqual(
  productInstallers.map(w => w.name),
  ['windows-local.yml'],
  `only windows-local.yml may build the shop-facing product installer, found ${productInstallers.map(w => w.name)}`,
);
const historicalInstaller = installers.find(w => w.name === 'windows-phase23-retail-diagnostic.yml');
if (historicalInstaller) {
  check(/ref: 0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9/.test(historicalInstaller.text),
    'bounded diagnostic builds only the pinned immutable 0.3.0 installer as a disposable seed');
  check(/config\.version -ne '0\.3\.0'/.test(historicalInstaller.text),
    'bounded diagnostic verifies the historical installer version before building it');
  check(/Copy-Item \$setups\[0\]\.FullName artifacts\/baseline\//.test(historicalInstaller.text),
    'historical installer is staged only as a disposable baseline input');
  const uploadBlocks = [...historicalInstaller.text.matchAll(/uses:\s*actions\/upload-artifact[\s\S]*?(?=^\s*-\s|$)/gm)]
    .map(match => match[0]);
  check(uploadBlocks.every(block => !/bundle\/nsis\/\*-setup\.exe/.test(block)),
    'the historical baseline installer is never uploaded as a product installer');
}
const product = workflows.find(w => w.name === 'windows-local.yml');
check(/npm run desktop:build --prefix apps\/desktop/.test(product.text),
  'the product installer is built from apps/desktop (tauri build), not from another app');
check(/cargo test --all-targets --release --locked --manifest-path packages\/local-store\/Cargo\.toml/.test(product.text),
  'the product pipeline runs the native encrypted-store test suite before packaging');
check(/check-installer\.ps1/.test(product.text),
  'the product pipeline runs the installed-application lifecycle acceptance script');
check(/test-invoke-native-check\.ps1/.test(product.text),
  'the product pipeline runs the Invoke-NativeCheck argument-forwarding regression test before installer acceptance');
const lifecycle = read('apps/desktop/check-installer.ps1');
// The stage runner is dot-sourced from lib/ so the argument-forwarding
// regression test exercises the exact production function; analyze both files
// together and require the dot-source so the function cannot silently move.
const lifecycleLib = read('apps/desktop/lib/invoke-native-check.ps1');
check(/\.\s*\(Join-Path \$PSScriptRoot 'lib\/invoke-native-check\.ps1'\)/.test(lifecycle),
  'check-installer.ps1 dot-sources lib/invoke-native-check.ps1 (the analyzer reads the same stage runner)');
const lifecycleAll = `${lifecycle}\n${lifecycleLib}`;
check(/New-NetFirewallRule[\s\S]{0,400}Action Block/.test(lifecycle),
  'installed acceptance blocks outbound network for both the app and WebView2, proving offline operation');
const lifecycleAnalysis = analyzeLifecycle(lifecycleAll, 'installed offline fixture');
check(lifecycleAnalysis.ok,
  `installed acceptance fails the build if the offline fixture does not pass (stage invoked through a fail-closed exit-code guard: ${lifecycleAnalysis.stageCalls.join(', ') || 'none'}${lifecycleAnalysis.errors.length ? ` — ${lifecycleAnalysis.errors.join('; ')}` : ''})`);
check(/actualVersionUpgrade = 'untested'/i.test(lifecycle) || /actualVersionUpgrade.*untested/i.test(lifecycle),
  'installed acceptance refuses to claim a real version upgrade it does not perform');
check(/signatureStatus/.test(lifecycle), 'installed acceptance records the installer signature status as evidence');

// --- 2. The hosted preview can only run manually and cannot look shippable ---
const preview = workflows.find(w => w.name === 'windows-desktop.yml');
assert.ok(preview, 'the hosted preview workflow still exists (it must be identified, not silently deleted)');
const triggers = preview.text.match(/^on:\n([\s\S]*?)\n(?:permissions|env|jobs):/m)?.[1] ?? '';
check(/^\s*workflow_dispatch:/m.test(triggers), 'the hosted preview runs only on manual dispatch');
check(!/^\s*(pull_request|push):/m.test(triggers), 'the hosted preview never runs automatically');
const previewNames = [...preview.text.matchAll(/name:\s*(Sornio[\w-]*)/g)].map(m => m[1]);
check(previewNames.length > 0, 'the hosted preview names its jobs and artefacts explicitly');
check(
  previewNames.every(name => name.startsWith('Sornio-Hosted-Preview')),
  `every hosted-preview artefact says so: ${[...new Set(previewNames)].join(', ')}`,
);
check(/desktop\/windows\/DukaanOS\.Windows\.csproj/.test(preview.text),
  'the hosted preview still builds the C# wrapper, i.e. the two remain distinguishable');

// --- 3. The two executables must never share a name --------------------------
const csproj = read('desktop/windows/DukaanOS.Windows.csproj');
const previewExe = csproj.match(/<AssemblyName>([^<]+)<\/AssemblyName>/)?.[1];
const tauri = JSON.parse(read(`${PRODUCT}/src-tauri/tauri.conf.json`));
check(previewExe === 'SornioHostedPreview', `hosted preview assembly is ${previewExe}`);
check(!/^Sornio$/.test(previewExe ?? ''), 'the hosted preview cannot install itself as "Sornio"');
const iss = read('desktop/windows/setup.iss');
check(/OutputBaseFilename=Sornio-Hosted-Preview-Setup-x64/.test(iss),
  'the hosted preview installer is named Sornio-Hosted-Preview-Setup-x64');
check(!/Sornio\.exe/.test(iss), 'the hosted preview installer references no product-named executable');
check(/NOT THE PRODUCT|ONLINE-ONLY|not the Sornio product/i.test(iss + csproj),
  'both hosted-preview manifests say in-file that they are not the product');

// --- 4. Product identity and version agree across all three manifests --------
const packageJson = JSON.parse(read(`${PRODUCT}/package.json`));
const cargo = read(`${PRODUCT}/src-tauri/Cargo.toml`);
const cargoVersion = cargo.match(/^version = "([^"]+)"/m)?.[1];
const [major, minor] = tauri.version.split('.');
check(tauri.identifier === 'com.sornio.localreview', `product identifier is ${tauri.identifier}`);
check(packageJson.version === tauri.version,
  `package.json version ${packageJson.version} matches tauri.conf.json ${tauri.version}`);
check(cargoVersion === tauri.version,
  `Cargo.toml version ${cargoVersion} matches tauri.conf.json ${tauri.version}`);
const cargoMajorMinor = cargoVersion.split(".").slice(0, 2).join(".");
check(cargoMajorMinor === `${major}.${minor}`,
  `NSIS update identity ${cargoMajorMinor} shares the major.minor of ${tauri.version}`);
check(/^version = "\d+\.\d+\.\d+"/m.test(cargo), `product version is semver (${tauri.version})`);

// --- 5. The product window is bundled, offline, and minimally privileged -----
check(tauri.bundle?.targets?.includes('nsis'), 'the product ships an NSIS installer');
check(tauri.bundle?.windows?.webviewInstallMode?.type === 'offlineInstaller',
  'WebView2 is bundled offline, so a shop needs no internet to install');
check(tauri.bundle?.windows?.nsis?.installMode === 'currentUser',
  'the product installs per-user (no administrator rights on a shop PC)');
const windows = tauri.app?.windows ?? [];
check(windows.length === 1, `the product exposes one window (${windows.length})`);
const [main] = windows;
check(main?.label === 'main', 'the single window is labelled main');
check(!main?.url || !/^https?:/i.test(main.url),
  `the product window loads bundled assets, not a remote origin (${main?.url ?? 'bundled'})`);
check(main?.devtools === false, 'devtools are closed in the shipped window');
const capability = JSON.parse(read('packages/../apps/desktop/src-tauri/capabilities/local-workspace.json'));
check(capability.local === true && capability.windows?.length === 1 && capability.windows[0] === 'main',
  'the native command capability is local-only and scoped to the single product window');

// --- 6. The offline product must not embed a hosted-origin dependency --------
const rendererFiles = readdirSync(`${PRODUCT}/src`).filter(name => /\.tsx?$/.test(name));
for (const file of rendererFiles) {
  const source = read(`${PRODUCT}/src/${file}`);
  assert.ok(!/dukaan-os-six\.vercel\.app/.test(source), `${file} must not reference the hosted app origin`);
  assert.ok(!/https?:\/\//.test(source), `${file} must not contain a remote URL`);
}
check(true, `no offline renderer file references the hosted origin (${rendererFiles.length} files)`);

// --- 7. A shop-facing release must carry the native tests and the docs ------
check(/if-no-files-found: error/.test(product.text), 'a missing installer fails the product pipeline');
check(/Upload actual native screenshots[\s\S]{0,400}if-no-files-found: ignore/.test(product.text),
  'accepted, reviewed native captures are uploaded as evidence without pretending they are guaranteed');

// The 0.3.0 upgrade fixture must remain reproducible after workflow artifacts
// expire. Run 44943752020 used a seven-day artifact, so pinning only its run ID
// eventually makes every genuine upgrade lane fail before executing a test.
check(/PHASE23_BASELINE_SHA: 0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9/.test(product.text)
  && /ref: \$\{\{ env\.PHASE23_BASELINE_SHA \}\}/.test(product.text)
  && /git -C baseline-src rev-parse HEAD/.test(product.text),
  'Phase 23 checks out and re-verifies the immutable source of the verified 0.3.0 baseline');
check(/npm ci --prefix baseline-src\n\s+npm ci --prefix baseline-src\/apps\/desktop/.test(product.text)
  && /npm run desktop:build --prefix baseline-src\/apps\/desktop/.test(product.text),
  'Phase 23 rebuilds the 0.3.0 installer from both baseline lockfiles');
check(!/gh run download 44943752020/.test(product.text),
  'the genuine upgrade fixture never depends on expired seven-day baseline artifacts');

console.log(`\n${checks} Windows release-identity checks passed`);
