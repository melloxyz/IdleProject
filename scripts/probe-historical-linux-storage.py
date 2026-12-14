"""Native Linux historical storage pilot. Never run against a personal profile."""
import hashlib
import json
import os
import pathlib
import re
import secrets
import shutil
import signal
import subprocess
import sys
import time
import traceback

P = pathlib.Path
REPO = "melloxyz/IdleProject"
WORKFLOW = "Historical Linux storage feasibility"
BASE_TAG = "v0.4.34"
BASE_COMMIT = "619781e1178fb266033c119c04fff99a7f80a05c"
CANDIDATE = "bbe029a5f12e65758732523f73f78c70018d4c48"
CANDIDATE_SHA = "510dea5a506b26e91230eb457d044a6709f70539e079b8307f30bc82aeaba220"

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def command(args, *, env=None, cwd=None, timeout=120):
    return subprocess.run([str(a) for a in args], env=env, cwd=cwd,
                          timeout=timeout, check=True, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.strip()

def digest(file):
    require(file.is_file() and not file.is_symlink(), "Expected regular file")
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def wait(probe, label, seconds=30):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = probe()
        if result is not None and result is not False:
            return result
        time.sleep(.25)
    raise RuntimeError("Timeout: " + label)

def guard():
    e = os.environ
    require(sys.platform == "linux" and os.uname().machine == "x86_64"
            and e.get("GITHUB_ACTIONS") == "true"
            and e.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and e.get("GITHUB_REPOSITORY") == REPO
            and e.get("RUNNER_OS") == "Linux" and e.get("RUNNER_ARCH") == "X64"
            and e.get("GITHUB_WORKFLOW") == WORKFLOW
            and e.get("GITHUB_EVENT_NAME") == "pull_request"
            and e.get("GITHUB_HEAD_REF") == "feat/as4-distribution-security",
            "Disposable hosted Linux historical runner required")

def main():
    guard()
    import pyatspi as ax
    launch_only = len(sys.argv) == 5 and sys.argv[1] == "--launch-only"
    require(len(sys.argv) == 5, "Expected old artifact, old manifest, candidate and report, or --launch-only old manifest report")
    if launch_only:
        old, manifest, report = map(lambda v: P(v).resolve(), sys.argv[2:])
        candidate = None
    else:
        old, manifest, candidate, report = map(lambda v: P(v).resolve(), sys.argv[1:])
    temp = P(os.environ["RUNNER_TEMP"]).resolve()
    report_dir = "ip-linux-launch-evidence" if launch_only else "ip-linux-storage-evidence"
    require(report == temp / report_dir / "feasibility.json"
            and report.parent.is_dir() and not report.exists(), "Unexpected report path")
    source = command(["git", "rev-parse", "HEAD"])
    require(re.fullmatch(r"[a-f0-9]{40}", source) and
            not command(["git", "status", "--porcelain", "--untracked-files=all"]),
            "Expected clean checkout")
    require(command(["git", "rev-parse", "refs/tags/" + BASE_TAG + "^{commit}"]) == BASE_COMMIT,
            "Baseline tag mismatch")
    command(["git", "merge-base", "--is-ancestor", BASE_COMMIT, source])
    require(old.name == "IdleProject-0.4.34-linux-x86_64.AppImage", "Baseline filename mismatch")
    if not launch_only:
        command(["git", "merge-base", "--is-ancestor", CANDIDATE, source])
        command(["git", "merge-base", "--is-ancestor", BASE_COMMIT, CANDIDATE])
        require(json.loads(command(["git", "show", CANDIDATE + ":package.json"]))["version"] == "0.4.35",
                "Candidate version mismatch")
        require(candidate.name == "IdleProject-0.4.35-linux-x86_64.AppImage" and
                digest(candidate) == CANDIDATE_SHA, "Artifact identity mismatch")
    command(["node", "scripts/release-trust.mjs", "verify", old, manifest, BASE_TAG, BASE_COMMIT])
    old_hash = digest(old)
    if not launch_only:
        require(old_hash != CANDIDATE_SHA, "Same artifact")
    root = temp / ("ipu-" + secrets.token_hex(4))
    root.mkdir(mode=0o700)
    copied = temp / ("ipd-" + secrets.token_hex(4))
    fixture = root / "fixture"
    fixture.mkdir(mode=0o700)
    config = root / "config"
    config.mkdir(mode=0o700)
    profile = config / "IdleProject"
    env = {k: v for k, v in os.environ.items()
           if not re.match(r"^(IDLEPROJECT_|ELECTRON_|PORTABLE_EXECUTABLE_DIR$|NODE_OPTIONS$|GH_TOKEN$|GITHUB_TOKEN$|ACTIONS_ID_TOKEN_REQUEST_|ACTIONS_RUNTIME_TOKEN$|SYSTEM_ACCESSTOKEN$)", k, re.I)}
    env.update(XDG_CONFIG_HOME=str(config), GTK_MODULES="gail:atk-bridge",
               NO_AT_BRIDGE="0", ACCESSIBILITY_ENABLED="1", TMPDIR=str(temp))
    # Request diagnostics belong only to the synthetic loopback server.
    env.pop("IP_HISTORICAL_TRACE", None)
    steps = []
    stage = "initialize"
    app = server = reader = None
    reader_version = None
    cleanup_failed = False
    failure = None
    staged = []

    def mark(value):
        steps.append(value)
        print("LINUX_HISTORICAL_PASS " + value, flush=True)

    def process(args, name, cwd=root, environment=None):
        # Logs stay in the disposable root. No marker values or user paths in reports.
        with (root / (name + ".log")).open("wb") as log:
            return subprocess.Popen([str(a) for a in args], env=env if environment is None else environment, cwd=cwd,
                                    stdout=log, stderr=subprocess.STDOUT, start_new_session=True)

    def prepare(artifact, expected, side):
        folder = root / side
        folder.mkdir()
        copy = folder / artifact.name
        shutil.copy2(artifact, copy)
        require(digest(copy) == expected, "Staged image mismatch")
        staged.append((artifact, copy, expected))
        copy.chmod(0o700)
        command([copy, "--appimage-extract"], env=env, cwd=folder, timeout=180)
        payload = folder / "squashfs-root"
        helper = payload / "chrome-sandbox"
        exe = payload / "idleproject"
        require(helper.is_file() and not helper.is_symlink() and exe.is_file()
                and not exe.is_symlink(), "Missing native payload")
        command(["sudo", "-n", "chown", "root:root", helper])
        command(["sudo", "-n", "chmod", "4755", helper])
        st = helper.stat()
        require(st.st_uid == 0 and st.st_gid == 0 and st.st_mode & 0o7777 == 0o4755,
                "Sandbox helper configuration failed")
        return exe

    def application():
        require(app is not None and app.poll() is None, "Application exited")
        desktop = ax.Registry.getDesktop(0)
        matches = []
        for child in desktop:
            try:
                if child.get_process_id() == app.pid:
                    matches.append(child)
            except (RuntimeError, AttributeError):
                continue
        return matches[0] if len(matches) == 1 else None

    class TreeChanged(RuntimeError):
        pass

    def nodes(start):
        stack, count = [start], 0
        while stack:
            element = stack.pop()
            count += 1
            require(count < 20000, "Accessible tree limit")
            if element is None:
                raise TreeChanged("Missing accessible child")
            try:
                child_count = element.childCount
                children = [element.getChildAtIndex(i) for i in range(child_count)]
            except (RuntimeError, AttributeError, TypeError, IndexError) as exc:
                raise TreeChanged("Accessible children changed") from exc
            stack.extend(reversed(children))
            yield element

    def matches_for(names, roles, *, hidden=False):
        def snapshot():
            instance = application()
            if instance is None:
                return None
            matches = []
            try:
                for element in nodes(instance):
                    if element.name not in names or element.getRoleName() not in roles:
                        continue
                    state = element.getState()
                    if not hidden and not (state.contains(ax.STATE_SHOWING) and
                                           state.contains(ax.STATE_ENABLED)):
                        continue
                    matches.append(element)
            except (TreeChanged, RuntimeError, AttributeError, TypeError, IndexError):
                return None
            # Empty list is a successful, complete scan; None means no evidence.
            return matches
        return wait(snapshot, "complete accessible snapshot", 8)

    def find(names, roles, *, hidden=False):
        matches = matches_for(names, roles, hidden=hidden)
        if len(matches) == 2 and "Add account" in names:
            try:
                coords = []
                for i, element in enumerate(matches):
                    rect = element.queryComponent().getExtents(ax.DESKTOP_COORDS)
                    # pyatspi BoundingBox can expose a sequence rather than a named field.
                    x = rect.x if hasattr(rect, "x") else rect[0]
                    if not isinstance(x, int):
                        return None
                    coords.append((x, i))
                coords.sort()
                if coords[0][0] >= 0 and coords[1][0] - coords[0][0] > 100:
                    return matches[coords[0][1]]
            except (RuntimeError, AttributeError, TypeError, IndexError):
                return None
        return matches[0] if len(matches) == 1 else None

    def control(names, roles=("push button", "toggle button", "menu item", "page tab")):
        return wait(lambda: find(names, roles), "accessible control " + names[-1])

    def activate(names, roles=("push button", "toggle button", "menu item", "page tab")):
        element = control(names, roles)
        action = element.queryAction()
        choices = [i for i in range(action.nActions)
                   if action.getName(i).lower() in ("click", "press", "activate", "open", "toggle", "expand")]
        require(len(choices) == 1 and action.doAction(choices[0]), "Accessible activation failed")

    def pointer_activate(names, roles):
        element = control(names, roles)
        rect = element.queryComponent().getExtents(ax.DESKTOP_COORDS)
        if all(hasattr(rect, name) for name in ("x", "y", "width", "height")):
            x, y, width, height = rect.x, rect.y, rect.width, rect.height
        else:
            x, y, width, height = tuple(rect)
        require(all(isinstance(v, int) for v in (x, y, width, height)) and
                x >= 0 and y >= 0 and width > 0 and height > 0, "Invalid accessible bounds")
        px, py = x + width // 2, y + height // 2
        screen = command(["xdotool", "getdisplaygeometry"], env=env).split()
        require(len(screen) == 2 and 0 <= px < int(screen[0]) and 0 <= py < int(screen[1]),
                "Accessible center outside isolated screen")
        window = command(["xdotool", "getactivewindow"], env=env)
        require(command(["xdotool", "getwindowpid", window], env=env) == str(app.pid),
                "Unexpected active window owner")
        # Real X11 pointer click, rather than relying on AT-SPI doAction acknowledgement.
        command(["xdotool", "mousemove", "--sync", str(px), str(py), "click", "1"], env=env)
        print("LINUX_POINTER_ACTIVATED " + names[-1], flush=True)

    def diagnostic_codes():
        values = []
        allowed = {"CORE-010", "CORE-011", "CORE-002", "CORE-003", "CORE-008",
                   "DATA-001", "DATA-005", "GAME-001", "GAME-002", "GAME-005"}
        for name in ("events.previous.jsonl", "events.jsonl"):
            file = profile / "diagnostics" / name
            if not file.is_file() or file.is_symlink() or file.stat().st_size > 1048576:
                continue
            for line in file.read_text(errors="replace").splitlines()[-200:]:
                try:
                    entry = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(entry, dict) or entry.get("diagnosticId") not in allowed:
                    continue
                record = {"id": entry["diagnosticId"]}
                code = entry.get("code")
                if type(code) is int and -65536 <= code <= 65536:
                    record["code"] = code
                values.append(record)
        return values[-30:]

    def edit(names, value):
        element = control(names, ("text", "entry", "password text"))
        require(element.queryComponent().grabFocus(), "Editable focus failed")
        command(["xdotool", "key", "ctrl+a"], env=env)
        command(["xdotool", "type", "--clearmodifiers", "--", value], env=env)
        def exact_value():
            target = find(names, ("text", "entry", "password text"))
            if target is None:
                return False
            text = target.queryText()
            return text.getText(0, text.characterCount) == value
        wait(exact_value, "exact input readback " + names[-1], 10)
        print("LINUX_INPUT_CONFIRMED " + names[-1], flush=True)

    def account_action(letter, names):
        activate(("AS4 Fixture " + letter,))
        activate(names, ("menu item", "push button"))

    def receipt(name):
        file = fixture / (name + ".json")
        try:
            wait(file.is_file, "fixture receipt " + name, 45)
        except RuntimeError:
            log = root / "fixture.log"
            if log.is_file():
                # Only fixed allowlisted records emitted by the synthetic fixture.
                for line in log.read_text(errors="replace")[-65536:].splitlines()[-100:]:
                    if re.fullmatch(r"IP_TRACE (seed-[ABC]|empty-C|check-B|after-empty-C|after-check-B|audit-empty-[AC]|audit-check-B|inactive) (page|script|worker|report|client-initial|client-inspect|client-local|client-db|client-cache|client-worker-register|client-worker-ready|client-final|client-report|client-error)", line):
                        print(line, flush=True)
            print("LINUX_RECEIPT_DIAGNOSTIC " + json.dumps(dict(
                phase=name, serverAlive=server is not None and server.poll() is None,
                appAlive=app is not None and app.poll() is None,
                partitionCount=len(partition_ids()))), flush=True)
            raise
        value = json.loads(file.read_text())
        require(value.get("phase") == name and all(value.get(k) is True for k in ("ok", "cookie", "storage")),
                "Fixture assertion failed " + name)

    def phase(name, letter):
        (fixture / "phase.txt").write_text(name, encoding="ascii")
        account_action(letter, ("Iniciar", "Start"))
        print("LINUX_START_INVOKED " + name, flush=True)
        receipt(name)
        mark(name)
        account_action(letter, ("Fechar painel", "Close panel"))
        wait(lambda: find(("Fechar painel", "Close panel"), ("menu item", "push button")) is None,
             "panel close acknowledged")

    def partition_ids():
        folder = profile / "Partitions"
        return {p.name.removeprefix("idleproject-account-") for p in folder.iterdir()
                if p.is_dir() and re.fullmatch(r"idleproject-account-[a-f0-9-]{36}", p.name)} if folder.is_dir() else set()

    def retired(account):
        try:
            value = json.loads((profile / "workspace.retired-accounts.json").read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return False
        return value.get("entries", []).count([account, "cleared"]) == 1

    def launch(exe, name):
        nonlocal app
        app = process([exe, "--force-renderer-accessibility"], name)
        try:
            wait(application, "owned native accessibility tree", 60)
        except RuntimeError:
            # Only counts/booleans from the owned disposable application, never text or markers.
            desktop = ax.Registry.getDesktop(0)
            registered = 0
            pid_matches = 0
            pid_errors = 0
            for entry in desktop:
                registered += 1
                try:
                    pid_matches += entry.get_process_id() == app.pid
                except Exception:
                    pid_errors += 1
            windows = command(["wmctrl", "-lp"], env=env).splitlines()
            owned_windows = sum(len(row.split()) >= 4 and row.split()[2] == str(app.pid)
                                for row in windows)
            log = (root / (name + ".log")).read_text(errors="replace")[-65536:]
            print("AX_LAUNCH_DIAGNOSTIC " + json.dumps(dict(
                appAlive=app.poll() is None, profileCreated=profile.is_dir(),
                registeredApplications=registered, pidMatches=pid_matches,
                pidErrors=pid_errors, ownedWindows=owned_windows,
                atspiError=bool(re.search(r"at-spi|atspi|a11y|atk-bridge", log, re.I)),
                sandboxError="sandbox" in log.lower(), fatalError="fatal" in log.lower())),
                flush=True)
            raise
        wait(profile.is_dir, "native profile")
        require(P("/proc").joinpath(str(app.pid), "exe").resolve() == exe.resolve(),
                "Native process identity mismatch")

    def shutdown():
        nonlocal app
        # WM_DELETE_WINDOW via the ordinary window manager, not a signal or forced termination.
        rows = command(["wmctrl", "-lp"], env=env).splitlines()
        owned = [line.split()[0] for line in rows if len(line.split()) >= 4
                 and line.split()[2] == str(app.pid)]
        require(len(owned) == 1, "Expected one owned window")
        command(["wmctrl", "-ic", owned[0]], env=env)
        require(app.wait(timeout=30) == 0, "Application shutdown failed")
        app = None

    def inventory(directory):
        values = {}
        for item in directory.rglob("*"):
            require(not item.is_symlink(), "Unexpected profile symlink")
            if item.is_file():
                values[str(item.relative_to(directory))] = (item.stat().st_size, digest(item))
            else:
                require(item.is_dir(), "Unexpected profile item")
        return values

    try:
        stage = "prepare"
        old_exe = prepare(old, old_hash, "old")
        if not launch_only:
            next_exe = prepare(candidate, CANDIDATE_SHA, "next")
            stage = "reader-preflight"
            reader_version = command(["node", "-p", "require('electron/package.json').version"], env=env)
            engine = P(command(["node", "-p", "require('electron')"], env=env).splitlines()[-1]).resolve()
            package = P(command(["node", "-p", "require.resolve('electron/package.json')"], env=env)).resolve().parent
            require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", reader_version) and
                    engine == package / "dist" / "electron" and engine.is_file(), "Reader identity mismatch")
            helper = engine.parent / "chrome-sandbox"
            require(helper.is_file() and not helper.is_symlink(), "Reader sandbox helper missing")
            command(["sudo", "-n", "chown", "root:root", helper])
            command(["sudo", "-n", "chmod", "4755", helper])
        stage = "accessibility-preflight"
        # The isolated D-Bus session has no desktop settings daemon.
        # Enable its accessibility bridge before launching the actual artifact.
        bus = ["gdbus", "call", "--session", "--dest", "org.a11y.Bus",
               "--object-path", "/org/a11y/bus"]
        command(bus + ["--method", "org.freedesktop.DBus.Properties.Set",
                       "org.a11y.Status", "IsEnabled", "<true>"], env=env)
        enabled = command(bus + ["--method", "org.freedesktop.DBus.Properties.Get",
                                 "org.a11y.Status", "IsEnabled"], env=env)
        require("<true>" in enabled, "Accessibility bridge not enabled")
        ax.Registry.getDesktop(0)
        print("AX_BRIDGE_READY", flush=True)
        stage = "old-launch"
        launch(old_exe, "old-app")
        mark("ordinary-launch")
        stage = "fixture-server"
        server = process(["node", P(__file__).resolve().with_name("historical-storage-fixture.mjs"), fixture],
                         "fixture", environment={**env, "IP_HISTORICAL_TRACE": "1"})
        wait((fixture / "port.txt").is_file, "fixture port")
        port = int((fixture / "port.txt").read_text())
        require(0 < port < 65536, "Invalid fixture port")
        origin = "http://127.0.0.1:" + str(port) + "/"
        stage = "create-tab"
        activate(("Adicionar por URL", "Add by URL"))
        edit(("Nome da aba", "Tab name"), "AS4 synthetic tab")
        edit(("URL base", "Base URL"), origin)
        activate(("Criar", "Create"))
        if launch_only:
            stage = "create-single-account"
            activate(("Adicionar conta", "Add account"))
            edit(("Nome de exibição", "Display name"), "AS4 Fixture A")
            activate(("Criar", "Create"))
            control(("AS4 Fixture A",))
            mark("single-account-created")
            before = partition_ids()
            require(not before, "Unexpected pre-existing account partition")
            stage = "single-account-start"
            (fixture / "phase.txt").write_text("seed-A", encoding="ascii")
            activate(("AS4 Fixture A",))
            pointer_activate(("Iniciar", "Start"), ("menu item", "push button"))
            wait(lambda: find(("Iniciar", "Start"), ("menu item", "push button")) is None,
                 "start menu dismissed", 10)
            mark("native-start-menu-dismissed")
            stage = "single-account-partition"
            def new_partition():
                delta = partition_ids() - before
                return next(iter(delta)) if len(delta) == 1 else None
            wait(new_partition, "new native partition", 15)
            mark("native-partition-created")
            stage = "single-account-receipt"
            receipt("seed-A")
            mark("single-account-receipt")
            stage = "single-account-stop"
            activate(("AS4 Fixture A",))
            pointer_activate(("Fechar painel", "Close panel"), ("menu item", "push button"))
            wait(lambda: find(("Fechar painel", "Close panel"), ("menu item", "push button")) is None,
                 "stop menu dismissed", 10)
            stage = "single-account-shutdown"
            shutdown()
            mark("graceful-shutdown")
        else:
            ids = {}
            for letter in "ABC":
                stage = "create-account-" + letter
                before = partition_ids()
                activate(("Adicionar conta", "Add account"))
                edit(("Nome de exibição", "Display name"), "AS4 Fixture " + letter)
                activate(("Criar", "Create"))
                stage = "seed-" + letter
                phase(stage, letter)
                new = partition_ids() - before
                require(len(new) == 1, "Expected distinct partition")
                ids[letter] = new.pop()
            stage = "delete-A"
            account_action("A", ("Excluir conta", "Delete account"))
            activate(("Confirmar", "Confirm"))
            wait(lambda: retired(ids["A"]), "retirement acknowledgement")
            require(not matches_for(("AS4 Fixture A",), ("push button", "toggle button"), hidden=True),
                    "Removed account still visible")
            mark("delete-A-acknowledged")
            stage = "clear-C"
            account_action("C", ("Limpar sessão", "Clear session"))
            activate(("Confirmar", "Confirm"))
            wait(lambda: find(("Confirmar", "Confirm"), ("push button",)) is None, "clear acknowledged")
            phase("empty-C", "C")
            stage = "neighbor"
            phase("check-B", "B")
            stage = "baseline-shutdown"
            shutdown()
            mark("graceful-shutdown")
            mark("baseline-graceful-shutdown")
            stage = "candidate-launch"
            launch(next_exe, "candidate-app")
            control(("AS4 Fixture B",))
            require(retired(ids["A"]) and not matches_for(("AS4 Fixture A",), ("push button", "toggle button"), hidden=True),
                    "Candidate restored retired identity")
            mark("candidate-retired-identity-absent")
            stage = "candidate-clear-C"
            phase("after-empty-C", "C")
            stage = "candidate-neighbor-B"
            phase("after-check-B", "B")
            stage = "candidate-shutdown"
            shutdown()
            mark("candidate-graceful-shutdown")
            stage = "copy-partitions"
            before = inventory(profile)
            require(bool(before), "Empty profile inventory")
            shutil.copytree(profile, copied)
            require(inventory(copied) == before, "Copy mismatch")
            mark("partition-copy-exact")
            for stage, letter in (("audit-empty-A", "A"), ("audit-check-B", "B"), ("audit-empty-C", "C")):
                (fixture / "phase.txt").write_text(stage, encoding="ascii")
                args = fixture / (stage + "-reader-config.json")
                args.write_text(json.dumps(dict(root=str(copied), origin=origin, partition=ids[letter],
                                           report=str(fixture / (stage + ".json")), electronVersion=reader_version)))
                reader = process([engine, P(__file__).resolve().with_name("historical-storage-reader.cjs"), args], stage)
                require(reader.wait(timeout=35) == 0, "Independent reader failed")
                reader = None
                receipt(stage)
                mark(stage)
            require(inventory(profile) == before, "Original profile changed")
            mark("original-partitions-unchanged")
        for artifact, copy, expected in staged:
            require(digest(artifact) == digest(copy) == expected, "Artifact changed")
        require(command(["git", "rev-parse", "HEAD"]) == source and
                not command(["git", "status", "--porcelain", "--untracked-files=all"]),
                "Source changed")
        stage = "complete"
    except Exception as exc:
        failure = stage
        # Keep fixed stage and exception category. Actual fixture values never appear.
        print("PRIMARY_FAILURE_STAGE " + stage + " " + type(exc).__name__, flush=True)
        for frame in traceback.extract_tb(exc.__traceback__):
            if P(frame.filename).name == P(__file__).name:
                print("PROBE_FRAME " + frame.name + ":" + str(frame.lineno), flush=True)
        log = root / "fixture.log"
        if log.is_file():
            for line in log.read_text(errors="replace")[-65536:].splitlines()[-100:]:
                if re.fullmatch(r"IP_TRACE (seed-[ABC]|empty-C|check-B|after-empty-C|after-check-B|audit-empty-[AC]|audit-check-B|inactive) (page|script|worker|report|client-initial|client-inspect|client-local|client-db|client-cache|client-worker-register|client-worker-ready|client-final|client-report|client-error)", line):
                    print(line, flush=True)
        print("LINUX_APP_DIAGNOSTICS " + json.dumps(diagnostic_codes()), flush=True)
        print("LINUX_PARTITION_COUNT " + str(len(partition_ids())), flush=True)
        if isinstance(exc, RuntimeError):
            print(str(exc), flush=True)
    finally:
        for child in (app, reader):
            if child is not None and child.poll() is None:
                cleanup_failed = True
                # Only the process group created by this pilot, on a disposable VM.
                os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                    child.wait(timeout=10)
        if server is not None:
            (fixture / "stop.txt").write_text("stop")
            try:
                cleanup_failed |= server.wait(timeout=10) != 0
            except subprocess.TimeoutExpired:
                cleanup_failed = True
                os.killpg(server.pid, signal.SIGTERM)
                server.wait(timeout=10)
        for owned in (copied, root):
            if owned.exists():
                try:
                    require(owned.parent == temp and re.fullmatch(r"ip[ud]-[a-f0-9]{8}", owned.name)
                            and not owned.is_symlink(), "Unexpected owned directory")
                    shutil.rmtree(owned)
                except Exception:
                    cleanup_failed = True
        if cleanup_failed:
            stage = "cleanup-failed"
        result = dict(schemaVersion=1, suite="historical-linux-account-launch-feasibility" if launch_only else "historical-linux-storage-feasibility",
                      status="pass" if stage == "complete" else "failed", stage=stage,
                      target="linux-appimage", platform="linux", arch="x64",
                      baselineVersion="0.4.34", baselineCommit=BASE_COMMIT, baselineSha256=old_hash,
                      candidateVersion=None if launch_only else "0.4.35", candidateCommit=None if launch_only else CANDIDATE,
                      candidateSha256=None if launch_only else CANDIDATE_SHA,
                      probeSourceCommit=source, completed=steps, readerElectron=reader_version,
                      primaryFailureStage=failure, cleanupFailed=cleanup_failed,
                      notRun=(["candidate-upgrade", "removed-session-transition", "independent-partition-inspection", "live-revocation-transition", "full-artifact-gate"] if launch_only else ["final-candidate-build", "live-revocation-transition", "full-artifact-gate"]))
        with report.open("x") as f:
            json.dump(result, f, indent=2)
        print("LINUX_HISTORICAL_STORAGE_STAGE " + stage, flush=True)
    return 0 if stage == "complete" else 1

if __name__ == "__main__":
    sys.exit(main())
