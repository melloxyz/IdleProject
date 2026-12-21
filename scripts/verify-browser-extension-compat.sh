#!/usr/bin/env bash
set -euo pipefail

# Only the dedicated hosted matrix calls this script. Do not run on an owner PC.
: "${GITHUB_ACTIONS:?}" "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${RUNNER_OS:?}" "${TARGET:?}" "${ARCH:?}"
test "$GITHUB_ACTIONS" = true
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
case "$TARGET/$ARCH/$RUNNER_OS" in
  linux/x64/Linux) expected=x86_64; expected_node=x64 ;;
  mac/x64/macOS) expected=x86_64; expected_node=x64 ;;
  mac/arm64/macOS) expected=arm64; expected_node=arm64 ;;
  *) echo 'Unsupported native matrix target' >&2; exit 1 ;;
esac
test "$(uname -m)" = "$expected"
test "$(node -p 'process.arch')" = "$expected_node"
test "$(node -v)" = "v$(cat .node-version)"
test "$(pnpm --version)" = 10.34.0
if [[ "$TARGET" == mac ]]; then
  translated="$(sysctl -in sysctl.proc_translated 2>/dev/null || true)"
  test "$translated" != 1
fi
canonical="$(cd "$RUNNER_TEMP" && pwd -P)"
export TMPDIR="$(mktemp -d "$canonical/be1-XXXXXX")"
test "$(cd "$TMPDIR" && pwd -P)" = "$TMPDIR"
evidence="$RUNNER_TEMP/be1-compat-evidence"
mkdir "$evidence"
artifactdir="$(mktemp -d "$canonical/be1-package-XXXXXX")"
run_gate(){
  local name="$1" status
  shift
  test ! -e "$evidence/$name.log"
  if "$@" >"$evidence/$name.log" 2>&1; then status=0; else status=$?; fi
  printf '%s\n' "$status" >"$evidence/$name.exit"
  cat "$evidence/$name.log"
  printf '%s exit=%s\n' "$name" "$status"
  return "$status"
}
run_gate checkout git rev-parse HEAD
run_gate host uname -srm
run_gate node node -v
run_gate pnpm pnpm --version
if [[ "$TARGET" == mac ]]; then run_gate os sw_vers; else run_gate os cat /etc/os-release; fi
run_gate filesystem node --input-type=module -e '
import {mkdtempSync,writeFileSync,existsSync,realpathSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const base=tmpdir();
if(realpathSync(base)!==base)throw Error("Noncanonical runner temporary root");
const dir=mkdtempSync(join(base,"case-"));
try{writeFileSync(join(dir,"probe"),"synthetic",{flag:"wx"});
 console.log(JSON.stringify({canonical:true,rootLength:base.length,caseSensitive:!existsSync(join(dir,"PROBE"))}));
}finally{rmSync(dir,{recursive:true,force:true})}
'
run_gate install pnpm install --frozen-lockfile
run_gate electron node -e 'const v=require("electron/package.json").version;if(v!=="45.6.0")throw Error("Unexpected Electron "+v);console.log(v)'
run_gate private pnpm check:private
run_gate release pnpm release:check
run_gate focused pnpm exec vitest run src/shared/browserExtensions
run_gate regression pnpm test
run_gate lint pnpm lint
run_gate typecheck-node pnpm typecheck:node
run_gate typecheck-web pnpm typecheck:web
run_gate build pnpm build

run_gate electron-path-regression node --test scripts/resolve-browser-extension-electron.test.mjs
run_gate electron-init node -e 'if(process.env.ELECTRON_OVERRIDE_DIST_PATH)throw Error("ELECTRON_OVERRIDE_DIST_PATH is not allowed");require("electron")'
run_gate electron-path node scripts/resolve-browser-extension-electron.mjs "$evidence/electron-path.txt"
IFS= read -r electron < "$evidence/electron-path.txt"
if [[ "$TARGET" == linux ]]; then
  run_gate electron-architecture bash -euo pipefail -c 'file "$1" | tee /dev/stderr | grep -F "x86-64"' _ "$electron"
  run_gate dev-sandbox bash -euo pipefail -c '
    helper="$(dirname "$1")/chrome-sandbox"
    test -f "$helper"
    test ! -L "$helper"
    sudo chown root:root "$helper"
    sudo chmod 4755 "$helper"
    test "$(stat -c "%u:%g:%a" "$helper")" = 0:0:4755
  ' _ "$electron"
  display=(xvfb-run -a)
else
  run_gate electron-architecture bash -euo pipefail -c 'actual="$(lipo -archs "$1")"; echo "$actual"; test "$actual" = "$2"' _ "$electron" "$expected"
  # Keep a nonempty command prefix for older macOS Bash with nounset.
  display=(env)
fi
run_gate native "${display[@]}" node scripts/verify-browser-extensions.mjs
run_gate native-update "${display[@]}" node scripts/verify-browser-extension-updates.mjs
run_gate primary "${display[@]}" node scripts/verify-browser-extension-primary.mjs
run_gate faults "${display[@]}" node scripts/verify-browser-extension-faults.mjs

export CSC_IDENTITY_AUTO_DISCOVERY=false
run_gate package pnpm exec electron-builder "--$TARGET" "--$ARCH" --dir --publish never "--config.directories.output=$artifactdir"
case "$TARGET/$ARCH" in
  linux/x64)
    executable="$artifactdir/linux-unpacked/idleproject"
    archive="$artifactdir/linux-unpacked/resources/app.asar"
    run_gate package-sandbox bash -euo pipefail -c '
      helper="$(dirname "$1")/chrome-sandbox"
      test -f "$helper"
    test ! -L "$helper"
      sudo chown root:root "$helper"
      sudo chmod 4755 "$helper"
      test "$(stat -c "%u:%g:%a" "$helper")" = 0:0:4755
    ' _ "$executable"
    run_gate package-architecture bash -euo pipefail -c 'file "$1" | tee /dev/stderr | grep -F "x86-64"' _ "$executable"
    ;;
  mac/x64|mac/arm64)
    if [[ "$ARCH" == x64 ]]; then app="$artifactdir/mac/IdleProject.app"; else app="$artifactdir/mac-arm64/IdleProject.app"; fi
    executable="$app/Contents/MacOS/IdleProject"
    archive="$app/Contents/Resources/app.asar"
    run_gate package-architecture bash -euo pipefail -c 'actual="$(lipo -archs "$1")"; echo "$actual"; test "$actual" = "$2"' _ "$executable" "$expected"
    ;;
esac
test -x "$executable"
test -f "$archive"
run_gate package-audit node scripts/verify-browser-extension-package.mjs "$archive" "$executable" "$evidence/package.json"
run_gate packaged-isolation "${display[@]}" node scripts/verify-isolation.mjs "$executable"
run_gate clean-source git diff --exit-code
# Only evidence is uploaded by the workflow. The runner owns all temp trees.
