"""Disposable hosted macOS historical storage feasibility. Never use a personal profile."""
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import signal
import subprocess
import sys
import time

BASELINE = "619781e1178fb266033c119c04fff99a7f80a05c"
CANDIDATE = "bbe029a5f12e65758732523f73f78c70018d4c48"
HASHES = {
    "x64": ("3efc5dfeecd80a13e7498e9d7868102de7a134a13f86cf53a0d8a8fff1c234eb",
            "3de77db2f59628ae8f59ff37cbbe3a5703c57cf43b76a5c40d566f62b85b65d5"),
    "arm64": ("544a619211a72530004a1313d6936c3cde8273e97de98777dcecd133424287a0",
              "febcd8865f6485cb67d96a881fae0fc03a43b1515bfb48e46a3f7f7d992272f9"),
}
SCRIPTS = Path(__file__).resolve().parent


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def command(*args, timeout=120):
    return subprocess.run(args, timeout=timeout, check=True, capture_output=True, text=True).stdout.strip()


def digest(item):
    require(item.is_file() and not item.is_symlink(), "Invalid regular file")
    result = hashlib.sha256()
    with item.open("rb") as handle:
        for block in iter(lambda: handle.read(1048576), b""):
            result.update(block)
    return result.hexdigest()


def inventory(directory):
    files = {}
    for item in directory.rglob("*"):
        require(not item.is_symlink(), "Profile symlink")
        if not item.is_dir():
            files[str(item.relative_to(directory))] = (item.stat().st_size, digest(item))
    require(bool(files), "Empty inventory")
    return files


def wait(probe):
    end = time.monotonic() + 40
    while time.monotonic() < end:
        if probe():
            return
        time.sleep(.25)
    raise RuntimeError("Timeout")


def main():
    arch, suite, *collected = sys.argv[1:]
    workflow, event, ref = (os.getenv(key, "") for key in ("GITHUB_WORKFLOW", "GITHUB_EVENT_NAME", "GITHUB_REF"))
    distribution = (workflow == "Build distribution" and event == "workflow_dispatch" and
                    ref == "refs/heads/feat/as4-distribution-security") or (
                    workflow == "Release" and event in ("push", "workflow_dispatch") and
                    bool(re.fullmatch(r"refs/tags/v[0-9]+\.[0-9]+\.[0-9]+", ref)))
    pilot = (workflow == "Historical macOS storage feasibility" and event == "pull_request" and
             os.getenv("GITHUB_HEAD_REF") == "feat/as4-distribution-security")
    require(len(collected) == (2 if distribution else 0) and (distribution or pilot), "Unexpected workflow mode")
    require(suite in ("storage", "mods"), "Invalid historical suite")
    native = {"x64": "x86_64", "arm64": "arm64"}[arch]
    checks = dict(GITHUB_ACTIONS="true", RUNNER_ENVIRONMENT="github-hosted", RUNNER_OS="macOS",
                  RUNNER_ARCH=arch.upper(), GITHUB_REPOSITORY="melloxyz/IdleProject")
    require(sys.platform == "darwin" and platform.machine() == native and
            all(os.getenv(k) == v for k, v in checks.items()), "Disposable hosted native macOS runner required")
    require(command("sysctl", "-in", "sysctl.proc_translated") != "1", "Translated architecture")
    temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    source = command("git", "rev-parse", "HEAD")
    require(re.fullmatch(r"[a-f0-9]{40}", source) and not command("git", "status", "--porcelain"),
            "Expected clean checkout")
    require(command("git", "rev-parse", "refs/tags/v0.4.34^{commit}") == BASELINE, "Unexpected tag")
    commit = source if distribution else CANDIDATE
    if distribution:
        require(source == os.getenv("GITHUB_SHA"), "Collected checkout identity mismatch")
    command("git", "merge-base", "--is-ancestor", BASELINE, commit)
    command("git", "merge-base", "--is-ancestor", commit, source)
    require(json.loads(command("git", "show", commit + ":package.json"))["version"] == "0.4.35",
            "Candidate version")
    old = temp / "ip-mac-old" / f"IdleProject-0.4.34-mac-{arch}.dmg"
    new = temp / "ip-mac-next" / f"IdleProject-0.4.35-mac-{arch}.dmg"
    hashes = HASHES[arch]
    if distribution:
        new = Path(collected[0])
        require(new == Path.cwd() / "release-assets" / f"IdleProject-0.4.35-mac-{arch}.dmg" and
                new.is_file() and not new.is_symlink(), "Unexpected collected DMG")
        hashes = (hashes[0], digest(new))
    require((digest(old), digest(new)) == hashes, "DMG identity mismatch")
    command("node", SCRIPTS / "release-trust.mjs", "verify", old, old.parent / "SHA256SUMS.txt",
            "v0.4.34", BASELINE)
    engine = Path(command("node", "-p", "require('electron')")).resolve(strict=True)
    package = Path(command("node", "-p", "require.resolve('electron/package.json')")).resolve().parent
    version = command("node", "-p", "require('electron/package.json').version")
    require(engine == package / "dist/Electron.app/Contents/MacOS/Electron" and
            native in command("lipo", "-archs", engine).split(), "Reader identity")
    helper = temp / "ip-mac-ax"
    output = temp / (f"ip-mac-{suite}-evidence" if distribution else "ip-mac-report") / "feasibility.json"
    if distribution:
        require(Path(collected[1]).resolve(strict=True) == output.parent, "Unexpected collected report path")
    require(output.parent.is_dir() and not output.exists(), "Unexpected evidence destination")
    root = temp / ("ipu-" + secrets.token_hex(4))
    copy = temp / ("ipd-" + secrets.token_hex(4))
    root.mkdir(mode=0o700)
    fixture = root / "fixture"
    home = root / "home"
    profile = home / "Library/Application Support/IdleProject"
    mounted = []
    files = {}
    steps = []
    app = server = reader = None
    tls = ExitStack()
    installed = None
    cleanup_failed = False
    stage = "initialize"
    env = {k: v for k, v in os.environ.items() if not re.match(
        r"^(IDLEPROJECT_|ELECTRON_|PORTABLE_EXECUTABLE_DIR$|NODE_OPTIONS$|GH_TOKEN$|GITHUB_TOKEN$|ACTIONS_|SYSTEM_ACCESSTOKEN$)", k, re.I)}
    env.update(HOME=str(home), CFFIXED_USER_HOME=str(home), TMPDIR=str(root))

    def start(*args):
        return subprocess.Popen(args, env=env, cwd=root, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)

    def diagnostics():
        events = profile / "diagnostics" / "events.jsonl"
        if not events.is_file() or events.stat().st_size > 1024 * 1024:
            return
        rows = []
        for line in events.read_text(errors="replace").splitlines()[-20:]:
            try:
                data = json.loads(line)
            except ValueError:
                continue
            if isinstance(data, dict) and data.get("diagnosticId") in ("GAME-001", "DATA-004", "CORE-008", "CORE-009", "SEC-001"):
                rows.append((data["diagnosticId"], data.get("code") if type(data.get("code")) is int else None))
        print("MAC_APP_DIAGNOSTICS", rows, flush=True)

    def mark(step):
        steps.append(step)
        print("MAC_HISTORICAL_PASS", step, flush=True)

    def mount(image, side):
        folder = root / side
        folder.mkdir()
        staged = folder / image.name
        shutil.copyfile(image, staged)
        require(digest(staged) == digest(image), "Staging mismatch")
        volume = folder / "volume"
        volume.mkdir()
        command("hdiutil", "attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", volume, staged)
        mounted.append(volume)
        exe = volume / "IdleProject.app/Contents/MacOS/IdleProject"
        require(exe.resolve(strict=True) == exe and command("lipo", "-archs", exe) == native, "DMG payload")
        for file in (staged, exe, exe.parents[1] / "Resources/app.asar"):
            files[file] = digest(file)
        return exe

    def ui(action, name, role="AXButton", *values):
        require(app is not None and app.poll() is None, "Application exited")
        print("MAC_ACTION", action, role, name, flush=True)
        subprocess.run([helper, action, str(app.pid), app.args[0], role, name, *values], timeout=35, check=True)

    def shutdown():
        nonlocal app
        ui("quit", "")
        require(app.wait(timeout=30) == 0, "Shutdown failed")
        app = None

    def menu(letter, item):
        ui("click", "AS4 Fixture " + letter)
        ui("click", item, "AXMenuItem")

    def receipt(step):
        result = fixture / (step + ".json")
        wait(result.is_file)
        data = json.loads(result.read_text())
        require(data.get("phase") == step and all(data.get(key) is True for key in ("ok", "cookie", "storage")),
                "Invalid five-store receipt")
        mark(step)

    def phase(step, letter):
        (fixture / "phase.txt").write_text(step)
        menu(letter, "Start|Iniciar")
        receipt(step)
        menu(letter, "Close panel|Fechar painel")
        ui("absent", "Close panel|Fechar painel", "AXMenuItem")

    def partitions():
        folder = profile / "Partitions"
        return {p.name.removeprefix("idleproject-account-") for p in folder.iterdir() if p.is_dir() and
                re.fullmatch(r"idleproject-account-[a-f0-9-]{36}", p.name)} if folder.is_dir() else set()

    def launch_next():
        nonlocal app
        app = start(candidate, "--force-renderer-accessibility")

    ids = {}

    def storage():
        nonlocal stage, reader
        for letter in "ABC":
            stage = "create-" + letter
            before = partitions()
            ui("click", "Add account|Adicionar conta")
            ui("edit", "Display name|Nome de exibição", "AXTextField", "AS4 Fixture " + letter)
            ui("click", "Create|Criar")
            stage = "seed-" + letter
            phase(stage, letter)
            delta = partitions() - before
            require(len(delta) == 1, "Failed to bind distinct partition")
            ids[letter] = delta.pop()
        require(len(set(ids.values())) == 3, "Partition collision")
        stage = "delete-A"
        menu("A", "Delete account|Excluir conta")
        ui("click", "Confirm|Confirmar")
        try:
            wait(retired)
        except RuntimeError:
            journal = profile / "workspace.retired-accounts.json"
            print("MAC_RETIREMENT journal=" + str(journal.is_file()) +
                  " partition=" + str(ids["A"] in partitions()), flush=True)
            raise
        ui("present", "AS4 Fixture B")
        ui("absent", "AS4 Fixture A")
        mark("delete-A-acknowledged")
        stage = "clear-C"
        menu("C", "Clear session|Limpar sessão")
        ui("click", "Confirm|Confirmar")
        ui("absent", "Confirm|Confirmar")
        for stage, letter in (("empty-C", "C"), ("check-B", "B")):
            phase(stage, letter)
        stage = "baseline-graceful-shutdown"
        shutdown()
        mark("graceful-shutdown")
        mark(stage)
        stage = "candidate-launch"
        launch_next()
        ui("present", "AS4 Fixture B")
        ui("absent", "AS4 Fixture A")
        require(retired(), "Deleted identity reappeared")
        mark("candidate-retired-identity-absent")
        for stage, letter in (("after-empty-C", "C"), ("after-check-B", "B")):
            phase(stage, letter)
        stage = "candidate-graceful-shutdown"
        shutdown()
        mark(stage)
        stage = "partition-copy-exact"
        original = inventory(profile)
        shutil.copytree(profile, copy)
        require(inventory(copy) == original, "Copy mismatch")
        mark(stage)
        for stage, letter in (("audit-empty-A", "A"), ("audit-check-B", "B"), ("audit-empty-C", "C")):
            (fixture / "phase.txt").write_text(stage)
            args = fixture / (stage + "-reader-config.json")
            args.write_text(json.dumps(dict(root=str(copy), origin=origin, partition=ids[letter],
                                            report=str(fixture / (stage + ".json")), electronVersion=version)))
            reader = start(engine, SCRIPTS / "historical-storage-reader.cjs", args)
            require(reader.wait(timeout=35) == 0, "Independent reader failed")
            reader = None
            receipt(stage)
        stage = "original-partitions-unchanged"
        require(inventory(profile) == original, "Original profile changed")
        mark(stage)
        if distribution:
            stage = "candidate-empty-A"
            nonce = secrets.token_hex(16)
            with (profile / ".as4-removal-owner").open("x") as owner:
                owner.write(nonce)
            with (fixture / "removal-check.json").open("x") as marker:
                json.dump(dict(nonce=nonce, version="0.4.35", origin=origin, accountId=ids["A"]), marker)
            verify_env = dict(env, IDLEPROJECT_VERIFY_RESULT="1", IDLEPROJECT_VERIFY_PROFILE=str(profile),
                              IDLEPROJECT_REMOVAL_ROOT=str(root), IDLEPROJECT_REMOVAL_NONCE=nonce)
            reader = subprocess.Popen([candidate, "--verify-isolation", "--verify-historical-removal"],
                                      cwd=root, env=verify_env, start_new_session=True,
                                      stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            require(reader.wait(timeout=45) == 0, "Candidate inspection failed")
            reader = None
            proof = json.loads((fixture / "candidate-empty-A.json").read_text())
            require(proof == dict(phase=stage, nonce=nonce, version="0.4.35", ok=True,
                                  cookie=True, storage=True), "Candidate inspection receipt mismatch")
            mark(stage)

    def retired():
        path = profile / "workspace.retired-accounts.json"
        if not path.is_file():
            return False
        return json.loads(path.read_text()).get("entries", []).count([ids["A"], "cleared"]) == 1

    try:
        fixture.mkdir(mode=0o700)
        home.mkdir(mode=0o700)
        profile.parent.mkdir(parents=True)
        stage = "mount"
        baseline = mount(old, "baseline")
        candidate = mount(new, "candidate")
        stage = "server"
        if suite == "mods":
            from historical_mac_mod import trusted_loopback, ORIGIN, FIXTURE, live_transition
            stage = "tls"
            tls.enter_context(trusted_loopback(fixture, command, require, mark))
            command("node", FIXTURE, "package", fixture)
            server = start("node", FIXTURE, "serve", fixture)
            wait((fixture / "ready.txt").is_file)
            native_tls = subprocess.run(["/usr/bin/curl", "--noproxy", "*", "--max-time", "8",
                                         "--silent", "--output", "/dev/null", ORIGIN],
                                        timeout=12, capture_output=True, env=env)
            print("MAC_NATIVE_TLS_EXIT", native_tls.returncode, flush=True)
            origin = ORIGIN
            mark("https-fixture-ready")
        else:
            server = start("node", SCRIPTS / "historical-storage-fixture.mjs", fixture)
            portfile = fixture / "port.txt"
            wait(portfile.is_file)
            port = int(portfile.read_text())
            require(0 < port < 65536, "Fixture port")
            origin = f"http://127.0.0.1:{port}/"
        stage = "ordinary-launch"
        app = start(baseline, "--force-renderer-accessibility")
        ui("click", "Add by URL|Adicionar por URL")
        require(profile.is_dir() and not partitions(), "Disposable profile missing or not empty")
        mark(stage)
        stage = "create-tab"
        ui("edit", "Tab name|Nome da aba", "AXTextField", "AS4 synthetic tab")
        ui("edit", "Base URL|URL base", "AXTextField", origin)
        ui("click", "Create|Criar")
        if suite == "mods":
            stage = "live-mod-transition"
            installed = live_transition(fixture, profile, ui, menu, partitions, mark, wait, require, launch_next, shutdown)
        else:
            storage()
        stage = "integrity"
        require((digest(old), digest(new)) == hashes and all(digest(f) == h for f, h in files.items()),
                "Artifact changed")
        require(command("git", "rev-parse", "HEAD") == source and not command("git", "status", "--porcelain"),
                "Source changed")
        stage = "complete"
    except Exception as error:
        print("MAC_HISTORICAL_FAILURE", stage, type(error).__name__, flush=True)
        diagnostics()
        if isinstance(error, RuntimeError):
            print(str(error), flush=True)
    finally:
        for child in (app, reader, server):
            if child is None or child.poll() is not None:
                continue
            if child is server:
                (fixture / "stop.txt").touch()
            else:
                cleanup_failed = True
                os.killpg(child.pid, signal.SIGTERM)
            try:
                cleanup_failed |= child.wait(timeout=10) != 0
            except subprocess.TimeoutExpired:
                cleanup_failed = True
                os.killpg(child.pid, signal.SIGKILL)
                child.wait(timeout=10)
        try:
            tls.close()
        except Exception as error:
            cleanup_failed = True
            print("MAC_TLS_CLEANUP_FAILURE", type(error).__name__, flush=True)
        for volume in reversed(mounted):
            try:
                command("hdiutil", "detach", volume)
            except subprocess.SubprocessError:
                cleanup_failed = True
        for folder in (copy, root):
            if folder.exists():
                try:
                    require(not folder.is_symlink() and not any(v.is_mount() for v in mounted), "Unsafe cleanup")
                    shutil.rmtree(folder)
                except (OSError, RuntimeError):
                    cleanup_failed = True
        ok = stage == "complete" and not cleanup_failed
        report = dict(schemaVersion=1, suite=f"historical-macos-{suite}-feasibility", stage=stage,
                      status="pass" if ok else "failed", target="mac-" + arch, platform="darwin", arch=arch,
                      baselineVersion="0.4.34", baselineCommit=BASELINE, baselineSha256=hashes[0],
                      candidateVersion="0.4.35", candidateCommit=commit, candidateSha256=hashes[1],
                      baselineArtifact=old.name, candidateArtifact=new.name, readerElectron=version,
                      probeSourceCommit=source, completed=steps, cleanupFailed=cleanup_failed,
                      notRun=["final-candidate-build", "live-revocation-transition", "full-artifact-gate"])
        if suite == "mods":
            report.update(tlsTrustRemoved="isolated-ca-removed" in steps, installedDigest=installed,
                          notRun=["final-candidate-build", "removed-session-transition", "full-artifact-gate"])
        if distribution and ok:
            proof = {key: report[key] for key in ("schemaVersion", "status", "stage", "target", "platform", "arch",
                     "baselineVersion", "baselineCommit", "baselineSha256", "candidateVersion", "candidateCommit",
                     "candidateSha256", "probeSourceCommit", "completed", "cleanupFailed")}
            proof.update(method="dmg-readonly-mounted", primaryFailureStage=None)
            if suite == "mods":
                proof.update(suite="historical-mod-transition", installedDigest=installed, tlsTrustRemoved=True)
            else:
                proof.update(suite="historical-storage-transition", readerElectron=version)
            with (output.parent / ("revocation.json" if suite == "mods" else "storage.json")).open("x") as handle:
                json.dump(proof, handle, indent=2)
        with output.open("x") as handle:
            json.dump(report, handle, indent=2)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
