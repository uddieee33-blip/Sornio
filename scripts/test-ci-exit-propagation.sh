#!/usr/bin/env bash
# CI evidence-integrity regression test for the Ubuntu Cargo test wrapper.
#
# Purpose: prove that the "Test native billing and inventory in debug and
# release" step in .github/workflows/workspace-browser.yml propagates Cargo's
# real exit code, preserves logs, and keeps failure annotations visible — and
# that a bare `|| true` (the historical defect) masks failures.
#
# It extracts the ACTUAL step body from the workflow file (no copy/paste drift)
# and executes it under `bash -eo pipefail`, which is exactly how GitHub Actions
# runs a `shell: bash` step (bash --noprofile --norc -eo pipefail {0}).
#
# Run: bash scripts/test-ci-exit-propagation.sh
# Exit: 0 if every propagation assertion holds, 1 otherwise.

set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WF="$ROOT/.github/workflows/workspace-browser.yml"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PASS=0; FAIL=0
note() { printf '%s\n' "$*"; }
ok()   { PASS=$((PASS+1)); note "  PASS: $*"; }
bad()  { FAIL=$((FAIL+1)); note "  FAIL: $*"; }

# --- Extract the real step body (literal block scalar) from the workflow ----
extract_step() {
  python3 - "$WF" <<'PY'
import sys, re
lines = open(sys.argv[1], encoding="utf-8").read().splitlines()
name = "Test native billing and inventory in debug and release"
start = next(i for i,l in enumerate(lines) if l.strip() == "- name: " + name)
# find the `run: |` belonging to this step
run = next(i for i in range(start, len(lines)) if re.match(r'^\s*run:\s*\|\s*$', lines[i]))
run_indent = len(lines[run]) - len(lines[run].lstrip())
content_indent = run_indent + 2
body = []
for l in lines[run+1:]:
    if l.strip() == "":
        body.append("")
        continue
    indent = len(l) - len(l.lstrip())
    if indent < content_indent:
        break
    body.append(l[content_indent:])
sys.stdout.write("\n".join(body) + "\n")
PY
}
extract_step > "$WORK/step.sh"
note "Extracted step body: $(wc -l < "$WORK/step.sh") lines"

# --- Stub cargo on PATH -----------------------------------------------------
mkdir -p "$WORK/bin"
cat > "$WORK/bin/cargo" <<'STUB'
#!/usr/bin/env bash
# Controlled Cargo stand-in. Emits test-like output and exits with a chosen code.
printf '%s\n' "${CARGO_STUB_OUTPUT:-test result: ok. 0 passed; 0 failed}"
if [ "${CARGO_STUB_DELETE_LOG:-0}" = "1" ] && [ -n "${TEST_LOG_PATH:-}" ]; then
  sleep 0.2            # let tee open the log first
  rm -f "$TEST_LOG_PATH"   # adversarial: log vanishes before diagnostics
fi
exit "${CARGO_STUB_EXIT:-0}"
STUB
chmod +x "$WORK/bin/cargo"
# mktemp stub so the harness knows the log path (the wrapper calls `mktemp`).
cat > "$WORK/bin/mktemp" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$TEST_LOG_PATH"
STUB
chmod +x "$WORK/bin/mktemp"

# --- Run the extracted step under real GH Actions bash semantics ------------
# args: scenario-name cargo-exit cargo-output delete-log
run_case() {
  local name="$1" cexit="$2" cout="$3" delog="${4:-0}"
  local log="$WORK/$name.log"
  : > "$log"
  local out="$WORK/$name.out"
  PATH="$WORK/bin:$PATH" \
  CARGO_STUB_EXIT="$cexit" \
  CARGO_STUB_OUTPUT="$cout" \
  CARGO_STUB_DELETE_LOG="$delog" \
  TEST_LOG_PATH="$log" \
    bash --noprofile --norc -eo pipefail "$WORK/step.sh" > "$out" 2>&1
  local step_exit=$?
  LAST_EXIT=$step_exit
  LAST_OUT="$out"
  LAST_LOG="$log"
}

FAIL_OUTPUT=$'test billing_demo ... FAILED\ntest result: FAILED. 0 passed; 1 failed\nerror: test failed, to rerun pass `--lib`'
OK_OUTPUT=$'test billing_demo ... ok\ntest result: ok. 1 passed; 0 failed'

note ""
note "== Matrix: actual extracted workflow wrapper (bash -eo pipefail) =="

# 1. Cargo exits 0 -> step 0, no failure annotations, log preserved.
run_case success 0 "$OK_OUTPUT" 0
[ "$LAST_EXIT" -eq 0 ] && ok "cargo 0 => step 0" || bad "cargo 0 => step $LAST_EXIT (want 0)"
if grep -q '::error::' "$LAST_OUT"; then bad "success emitted failure annotations"; else ok "success has no failure annotations"; fi
grep -q 'test result: ok' "$LAST_LOG" && ok "success log preserved" || bad "success log missing"

# 2/3/4/7. Cargo exits 1 and 101 (tee succeeds) -> step retains exact code.
for c in 1 101; do
  run_case "fail$c" "$c" "$FAIL_OUTPUT" 0
  [ "$LAST_EXIT" -eq "$c" ] && ok "cargo $c (tee ok) => step $c" || bad "cargo $c => step $LAST_EXIT (want $c)"
  grep -q '::error::' "$LAST_OUT" && ok "cargo $c emits failure annotations" || bad "cargo $c suppressed annotations"
  grep -q "command exit code: $c" "$LAST_OUT" && ok "cargo $c exit-code annotation present" || bad "cargo $c exit-code annotation missing"
  grep -q 'FAILED' "$LAST_LOG" && ok "cargo $c log preserved" || bad "cargo $c log missing"
done

# 5. Cargo nonzero while diagnostics encounter a MISSING log file -> fail closed.
run_case missinglog 101 "$FAIL_OUTPUT" 1
[ "$LAST_EXIT" -eq 101 ] && ok "missing log => step still 101 (fail closed)" || bad "missing log => step $LAST_EXIT (want 101)"
grep -q 'command exit code: 101' "$LAST_OUT" && ok "missing log still reports exit code" || bad "missing log lost exit-code annotation"

# 8. Cargo nonzero with output that matches NO grep pattern -> set +e keeps it alive.
run_case nomatch 101 "some unrelated output without the magic words" 0
[ "$LAST_EXIT" -eq 101 ] && ok "no grep match => step still 101 (errexit-safe diagnostics)" || bad "no grep match => step $LAST_EXIT (want 101)"

# 6. Log content fidelity for a failing run.
run_case fidelity 101 "$FAIL_OUTPUT" 0
grep -q 'test billing_demo ... FAILED' "$LAST_LOG" && ok "failing log retains exact cargo output" || bad "failing log lost cargo output"

# --- Contrast: the historical `|| true` defect masks failures ---------------
note ""
note "== Contrast: historical '|| true' wrapper (must mask) =="
cat > "$WORK/old.sh" <<'OLD'
esc() { sed -e 's/%/%25/g' -e 's/\r/%0D/g' -e 's/$/%0A/' | tr -d '\n'; }
run_tests() {
  local profile="$1"; shift
  local log; log="$(mktemp)"
  cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml "$@" 2>&1 | tee "$log" || true
  local code=${PIPESTATUS[0]}
  if [ "$code" -ne 0 ]; then
    sed -e 's/\x1b\[[0-9;]*m//g' "$log" > "$log.clean"
    { grep -E '^test .* FAILED$|^test result: FAILED' "$log.clean" | head -60 | esc; } | sed "s/^/::error::[$profile] failing tests: /"
  fi
  return "$code"
}
run_tests debug || exit $?
run_tests release --release || exit $?
OLD
PATH="$WORK/bin:$PATH" CARGO_STUB_EXIT=101 CARGO_STUB_OUTPUT="$FAIL_OUTPUT" TEST_LOG_PATH="$WORK/old.log" \
  bash --noprofile --norc -eo pipefail "$WORK/old.sh" > "$WORK/old.out" 2>&1
old_exit=$?
if [ "$old_exit" -eq 0 ]; then
  ok "historical '|| true' masks cargo 101 as step 0 (defect reproduced)"
else
  bad "historical wrapper unexpectedly exited $old_exit"
fi
if grep -q '::error::' "$WORK/old.out"; then
  bad "historical wrapper emitted annotations (expected suppression)"
else
  ok "historical '|| true' suppresses failure annotations (defect reproduced)"
fi

note ""
note "RESULT: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
