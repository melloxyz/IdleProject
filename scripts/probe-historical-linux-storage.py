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
    distribution = (e.get("GITHUB_WORKFLOW") == "Build distribution" and e.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
                    and e.get("GITHUB_REF") == "refs/heads/feat/as4-distribution-security") or (
                    e.get("GITHUB_WORKFLOW") == "Release" and e.get("GITHUB_EVENT_NAME") in ("push", "workflow_dispatch")
                    and bool(re.fullmatch(r"refs/tags/v[0-9]+\.[0-9]+\.[0-9]+", e.get("GITHUB_REF", ""))))
    pilot = (e.get("GITHUB_WORKFLOW") == WORKFLOW and e.get("GITHUB_EVENT_NAME") == "pull_request"
             and e.get("GITHUB_HEAD_REF") == "feat/as4-distribution-security")
    require(sys.platform == "linux" and os.uname().machine == "x86_64"
            and e.get("GITHUB_ACTIONS") == "true"
            and e.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and e.get("GITHUB_REPOSITORY") == REPO
            and e.get("RUNNER_OS") == "Linux" and e.get("RUNNER_ARCH") == "X64"
            and (distribution or pilot),
            "Disposable hosted Linux historical runner required")

    return distribution


def main():
    distribution = guard()
    import pyatspi as ax
    live_mod = len(sys.argv) == 6 and sys.argv[1] == "--live-mod"
    launch_only = len(sys.argv) == 5 and sys.argv[1] == "--launch-only"
    require(live_mod or len(sys.argv) == 5, "Expected old artifact, old manifest, candidate and report, or --launch-only old manifest report")
    if launch_only:
        old, manifest, report = map(lambda v: P(v).resolve(), sys.argv[2:])
        candidate = None
    else:
        old, manifest, candidate, report = map(lambda v: P(v).resolve(), sys.argv[2:] if live_mod else sys.argv[1:])
    temp = P(os.environ["RUNNER_TEMP"]).resolve()
    report_dir = "ip-linux-launch-evidence" if launch_only else "ip-linux-storage-evidence"
    if live_mod:
        report_dir = "ip-linux-mod-evidence"
    require(report == temp / report_dir / "feasibility.json"
            and report.parent.is_dir() and not report.exists(), "Unexpected report path")
    source = command(["git", "rev-parse", "HEAD"])
    require(re.fullmatch(r"[a-f0-9]{40}", source) and
            not command(["git", "status", "--porcelain", "--untracked-files=all"]),
            "Expected clean checkout")
    candidate_commit, candidate_hash = CANDIDATE, CANDIDATE_SHA
    if distribution:
        require(not launch_only and source == os.environ.get("GITHUB_SHA") and
                candidate == (P.cwd() / "release-assets" / "IdleProject-0.4.35-linux-x86_64.AppImage") and
                candidate.is_file() and not candidate.is_symlink(), "Unexpected collected artifact")
        candidate_commit, candidate_hash = source, digest(candidate)
    require(command(["git", "rev-parse", "refs/tags/" + BASE_TAG + "^{commit}"]) == BASE_COMMIT,
            "Baseline tag mismatch")
    command(["git", "merge-base", "--is-ancestor", BASE_COMMIT, source])
    require(old.name == "IdleProject-0.4.34-linux-x86_64.AppImage", "Baseline filename mismatch")
    if not launch_only:
        command(["git", "merge-base", "--is-ancestor", candidate_commit, source])
        command(["git", "merge-base", "--is-ancestor", BASE_COMMIT, candidate_commit])
        require(json.loads(command(["git", "show", candidate_commit + ":package.json"]))["version"] == "0.4.35",
                "Candidate version mismatch")
        require(candidate.name == "IdleProject-0.4.35-linux-x86_64.AppImage" and
                digest(candidate) == candidate_hash, "Artifact identity mismatch")
    command(["node", "scripts/release-trust.mjs", "verify", old, manifest, BASE_TAG, BASE_COMMIT])
    old_hash = digest(old)
    require(old_hash == "800cf5f62f5b7d62c0274493292670f39c0120551e335dd71406171134965bee", "Unexpected baseline digest")
    if not launch_only:
        require(old_hash != candidate_hash, "Same artifact")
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
    installed_digest = None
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

    def click_menu_item(names):
        # The empty stage also exposes a Start button while the menu is opening.
        previous = None

        def stable_bounds():
            nonlocal previous
            item = find(names, ("menu item",))
            bounds = tuple(item.queryComponent().getExtents(ax.DESKTOP_COORDS)) if item is not None else None
            last, previous = previous, bounds
            if bounds and bounds == last:
                x, y, width, height = bounds
                if all(isinstance(v, int) for v in bounds) and x >= 0 and y >= 0 and width > 0 and height > 0:
                    return bounds
            return None

        x, y, width, height = wait(stable_bounds, "stable menu item " + names[-1])
        px, py = x + width // 2, y + height // 2
        screen = command(["xdotool", "getdisplaygeometry"], env=env).split()
        require(len(screen) == 2 and 0 <= px < int(screen[0]) and 0 <= py < int(screen[1]),
                "Accessible center outside isolated screen")
        window = command(["xdotool", "getactivewindow"], env=env)
        require(command(["xdotool", "getwindowpid", window], env=env) == str(app.pid),
                "Unexpected active window owner")
        # Real X11 pointer click, rather than relying on AT-SPI doAction acknowledgement.
        command(["xdotool", "mousemove", str(px), str(py), "click", "1"], env=env)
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
        click_menu_item(names)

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
        wait(lambda: find(("Fechar painel", "Close panel"), ("menu item",)) is None,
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

    def live_transition():
        nonlocal stage, server, installed_digest
        # Enable selection of actual GTK review text in the disposable X11 session.
        (config / "gtk-3.0").mkdir()
        (config / "gtk-3.0/settings.ini").write_text("[Settings]\ngtk-keynav-use-caret=true\n")
        isolated_home = root / "home"
        data_dir = isolated_home / ".local/share"
        data_dir.mkdir(parents=True, mode=0o700)
        env.update(HOME=str(isolated_home), XDG_DATA_HOME=str(data_dir))
        stage = "isolated-tls"
        ca_key = fixture / "ca.key"
        ca = fixture / "ca.pem"
        leaf = fixture / "leaf.pem"
        csr = fixture / "leaf.csr"
        leaf_key = fixture / "leaf.key"
        ext = fixture / "leaf.ext"
        ext.write_text(
            "basicConstraints=critical,CA:FALSE\\nkeyUsage=critical,digitalSignature,keyEncipherment\\nextendedKeyUsage=serverAuth\\nsubjectAltName=IP:127.0.0.1\\n".replace(
                "\\n", "\n"
            )
        )
        command(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-days",
                "1",
                "-sha256",
                "-subj",
                "/CN=IdleProject AS4 disposable local CA",
                "-addext",
                "basicConstraints=critical,CA:TRUE,pathlen:0",
                "-addext",
                "keyUsage=critical,keyCertSign,cRLSign",
                "-keyout",
                ca_key,
                "-out",
                ca,
            ],
            env=env,
        )
        command(
            [
                "openssl",
                "req",
                "-new",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-subj",
                "/CN=127.0.0.1",
                "-keyout",
                leaf_key,
                "-out",
                csr,
            ],
            env=env,
        )
        command(
            [
                "openssl",
                "x509",
                "-req",
                "-in",
                csr,
                "-CA",
                ca,
                "-CAkey",
                ca_key,
                "-CAcreateserial",
                "-days",
                "1",
                "-sha256",
                "-extfile",
                ext,
                "-out",
                leaf,
            ],
            env=env,
        )
        command(
            ["openssl", "verify", "-CAfile", ca, "-verify_ip", "127.0.0.1", "-purpose", "sslserver", leaf], env=env
        )
        ca_key.unlink()
        # Isolated HOME only. Cover the legacy and newer NSS path without touching system trust.
        for db in (isolated_home / ".pki/nssdb", data_dir / "pki/nssdb"):
            db.mkdir(parents=True, mode=0o700)
            command(["certutil", "-N", "--empty-password", "-d", "sql:" + str(db)], env=env)
            command(
                ["certutil", "-A", "-d", "sql:" + str(db), "-n", "AS4 disposable CA", "-t", "C,,", "-i", ca],
                env=env,
            )
            command(["certutil", "-L", "-d", "sql:" + str(db), "-n", "AS4 disposable CA"], env=env)
        mark("isolated-tls-chain-and-nss")
        stage = "https-fixture"
        fixture_script = P("scripts/historical-live-mod-fixture.mjs").resolve()
        command(["node", fixture_script, "package", fixture], env=env)
        server = process(["node", fixture_script, "serve", fixture], "fixture")
        wait((fixture / "ready.txt").is_file, "HTTPS server ready")
        origin = "https://127.0.0.1:44333"
        mark("https-fixture-ready")
        stage = "old-launch"
        launch(old_exe, "old-app")
        mark("ordinary-launch")
        activate(("Adicionar por URL", "Add by URL"))
        edit(("Nome da aba", "Tab name"), "AS4 synthetic tab")
        edit(("URL base", "Base URL"), origin)
        activate(("Criar", "Create"))

        def live_phase(name, letter):
            (fixture / "phase.txt").write_text(name, encoding="ascii")
            account_action(letter, ("Iniciar", "Start"))
            file = fixture / (name + ".json")
            wait(file.is_file, "HTTPS browser receipt " + name, 30)
            result = json.loads(file.read_text())
            require(
                result.get("phase") == name
                and all(result.get(k) is True for k in ("ok", "secure", "isolatedCookie")),
                "HTTPS assertion failed " + name,
            )
            mark(name + "-secure-cookie")

        ids = {}
        for letter in "AB":
            stage = "old-" + letter
            before = partition_ids()
            activate(("Adicionar conta", "Add account"))
            edit(("Nome de exibição", "Display name"), "AS4 Fixture " + letter)
            activate(("Criar", "Create"))
            live_phase(stage, letter)
            delta = partition_ids() - before
            require(len(delta) == 1, "Expected separate native partition")
            ids[letter] = next(iter(delta))
        stage = "settings-extensions"
        activate(("Configurações", "Settings"))
        activate(("Extensões", "Extensions"), ("page tab",))
        activate(("Instalar ou atualizar", "Install or update"))

        def owned_focus():
            window = command(["xdotool", "getactivewindow"], env=env)
            require(
                command(["xdotool", "getwindowpid", window], env=env) == str(app.pid),
                "Unexpected modal window owner",
            )

        def native_window(titles):
            found = []
            for row in command(["wmctrl", "-lp"], env=env).splitlines():
                cols = row.split(maxsplit=4)
                if len(cols) >= 5 and cols[2] == str(app.pid) and cols[4] in titles:
                    found.append(cols[0])
            return found[0] if len(found) == 1 else None

        def exact_active(window):
            current = command(["xdotool", "getactivewindow"], env=env)
            require(
                int(current) == int(window, 16)
                and command(["xdotool", "getwindowpid", current], env=env) == str(app.pid),
                "Native modal focus changed",
            )

        def native_click(window, kind, accept=True, expected=()):
            exact_active(window)

            def geometry():
                info = command(["/usr/bin/xwininfo", "-id", window], env=env)
                keys = ("Absolute upper-left X", "Absolute upper-left Y", "Width", "Height")
                vals = []
                for key in keys:
                    m = re.search(r"^\s*" + re.escape(key) + r":\s*(-?\d+)\s*$", info, re.M)
                    require(m is not None, "Unknown native geometry")
                    vals.append(int(m.group(1)))
                return tuple(vals)

            first = geometry()
            time.sleep(0.25)
            require(first == geometry(), "Native geometry unstable")
            x, y, w, h = first
            print("LINUX_NATIVE_GEOMETRY " + kind + " " + str(first), flush=True)
            require(x >= 0 and y >= 0 and x + w <= 1440 and y + h <= 900, "Unexpected dialog geometry")
            if kind == "picker":
                require(1100 <= w <= 1140 and 790 <= h <= 840, "Unexpected picker layout")
                px, py = x + w - 49, y + h - 25
            else:
                require(560 <= w <= 640 and 190 <= h <= 245, "Unexpected review layout")
                command(
                    [
                        "xdotool",
                        "mousemove",
                        str(x + w // 2),
                        str(y + h // 2),
                        "click",
                        "1",
                        "sleep",
                        "0.2",
                        "key",
                        "ctrl+a",
                    ],
                    env=env,
                )
                time.sleep(0.25)
                value = command(["xclip", "-selection", "primary", "-o"], env=env)
                require(tuple(value.splitlines()) in expected, "Wrong review")
                px, py = x + w * (3 if accept else 1) // 4, y + h - 17
            exact_active(window)
            require(geometry() == first, "Native geometry changed")
            command(["xdotool", "mousemove", str(px), str(py), "click", "1"], env=env)

        stage = "native-file-picker"
        titles = ("Revisar extensão local", "Review local extension")
        picker = wait(lambda: native_window(titles), "owned X11 file picker", 15)
        exact_active(picker)
        package = fixture / "synthetic.idleext"
        package_hash = digest(package)
        command(["xdotool", "key", "ctrl+l"], env=env)
        time.sleep(0.7)
        exact_active(picker)
        command(["xdotool", "type", "--delay", "35", "--clearmodifiers", "--", str(package)], env=env)
        time.sleep(0.7)
        exact_active(picker)
        command(["xdotool", "key", "ctrl+a", "key", "ctrl+c"], env=env)
        time.sleep(0.2)
        require(command(["xclip", "-selection", "clipboard", "-o"], env=env) == str(package), "Wrong picker")
        command(["xdotool", "key", "End"], env=env)
        time.sleep(0.5)
        native_click(picker, "picker")

        wait(lambda: native_window(titles) is None, "file picker closed", 15)
        mark("package-file-selected")
        stage = "native-package-review"

        def visual_review(label, expected, accept=True):
            titles = ("Mods",) if label.startswith("next-") else ("Extensões", "Extensions")
            window = wait(lambda: native_window(titles), "owned X11 review", 20)
            time.sleep(0.7)
            exact_active(window)
            native_click(window, "review", accept, expected)
            wait(lambda: native_window(titles) is None, "native review dismissed", 15)
            print("LINUX_NATIVE_REVIEW_ACTION " + label, flush=True)

        identity = ("example.as4-probe", "1.0.0", "AS4 synthetic panel", "Static diagnostic only")
        visual_review(
            "install-review",
            [
                identity
                + (
                    "Escopo: " + origin,
                    "Permissões solicitadas: panel.render",
                    "A identidade do publicador não foi verificada. Atualizações revogam consentimentos anteriores.",
                ),
                identity
                + (
                    "Scope: " + origin,
                    "Requested permissions: panel.render",
                    "Publisher identity is not verified. Updates revoke prior consent.",
                ),
            ],
        )

        def registry():
            file = profile / "extensions.registry.json"
            if not file.is_file():
                return None
            envelope = json.loads(file.read_text())
            require(
                envelope.get("format") == 1
                and hashlib.sha256(envelope["payload"].encode()).hexdigest() == envelope["sha256"],
                "Registry integrity mismatch",
            )
            entries = [e for e in json.loads(envelope["payload"]) if e["id"] == "example.as4-probe"]
            return entries[0] if len(entries) == 1 else None

        entry = wait(registry, "installed registry entry", 15)
        require(
            entry["digest"] == package_hash and entry["consents"] == [],
            "Unexpected installation identity or consent",
        )
        installed_digest = entry["digest"]
        mark("installed-without-consent")

        def assert_consents(letters):
            entry = registry()
            require(entry is not None and entry["digest"] == package_hash, "Package identity mismatch")
            require(
                sorted(c["accountId"] for c in entry["consents"]) == sorted(ids[l] for l in letters),
                "Consent identities mismatch",
            )
            require(
                all(c["origin"] == origin and c["permissions"] == ["panel.render"] for c in entry["consents"]),
                "Consent scope mismatch",
            )

        def selected_scope():
            combo = control(("Escopo", "Scope"), ("combo box",))
            selected = [
                el.name
                for el in nodes(combo)
                if el.getRoleName() == "menu item" and el.getState().contains(ax.STATE_SELECTED)
            ]
            return selected[0] if len(selected) == 1 else None

        def select_account(letter, enabled):
            labels = (
                "AS4 Fixture " + letter + " · " + ("Enabled" if enabled else "Disabled"),
                "AS4 Fixture " + letter + " · " + ("Ativado" if enabled else "Desativado"),
            )
            if selected_scope() not in labels:
                previous = None
                stable_count = 0

                def stable_combo():
                    nonlocal previous, stable_count
                    combo = find(("Escopo", "Scope"), ("combo box",))
                    bounds = (
                        tuple(combo.queryComponent().getExtents(ax.DESKTOP_COORDS)) if combo is not None else None
                    )
                    if bounds is None or len(bounds) != 4 or not all(isinstance(v, int) for v in bounds):
                        previous = None
                        stable_count = 0
                        return None
                    stable_count = stable_count + 1 if bounds == previous else 1
                    previous = bounds
                    return bounds if stable_count >= 3 and bounds[2] > 0 and bounds[3] > 0 else None

                x, y, w, h = wait(stable_combo, "stable scope selector", 12)
                require(
                    x >= 0 and y >= 0 and w > 0 and h > 0 and x + w <= 1440 and y + h <= 900,
                    "Unexpected combo geometry",
                )
                owned_focus()
                command(["xdotool", "mousemove", str(x + w // 2), str(y + h // 2), "click", "1"], env=env)
                time.sleep(0.4)
                click_menu_item(labels)
            wait(lambda: selected_scope() in labels, "exact selected scope " + letter, 10)
            print("SCOPE_SELECTED " + letter, flush=True)

        def panel_state(positive, label):
            def stable_state():
                app_tree = application()
                if app_tree is None:
                    return None
                names = set()
                shown = set()
                try:
                    for el in nodes(app_tree):
                        if el.name in (
                            "AS4 live panel receipt",
                            "Synthetic capability visible",
                            "Nenhum painel suportado",
                            "No supported panel",
                        ):
                            names.add(el.name)
                            if el.getState().contains(ax.STATE_SHOWING):
                                shown.add(el.name)
                except (RuntimeError, AttributeError, TypeError, IndexError):
                    return None
                present = {"AS4 live panel receipt", "Synthetic capability visible"}
                absent = {"Nenhum painel suportado", "No supported panel"}
                return (
                    (present <= shown and not names & absent)
                    if positive
                    else (not names & present and bool(shown & absent))
                )

            for _ in range(4):
                wait(stable_state, "live panel " + label, 12)
                time.sleep(0.25)

        def grant(letter, accept=True, tag="old"):
            activate(("Ativar painel", "Enable panel"))
            visual_review(
                tag + "-consent-" + letter,
                [("example.as4-probe", "AS4 Fixture " + letter, ids[letter], origin, "panel.render")],
                accept,
            )

        stage = "grant-A"
        select_account("A", False)
        grant("A")
        wait(lambda: registry() if registry() and len(registry()["consents"]) == 1 else None, "A grant", 15)
        assert_consents("A")
        mark("A-consent-persisted")
        stage = "grant-B"
        select_account("B", False)
        grant("B")
        wait(lambda: registry() if registry() and len(registry()["consents"]) == 2 else None, "B grant", 15)
        assert_consents("AB")
        mark("independent-A-B-consents")
        stage = "old-live-positive"
        select_account("B", True)
        panel_state(True, "positive-B")
        mark("old-live-B-positive")
        select_account("A", True)
        panel_state(True, "positive-A")
        mark("old-live-A-positive")
        stage = "revoke-A"
        activate(("Desativar", "Disable"))
        wait(lambda: registry() if registry() and len(registry()["consents"]) == 1 else None, "A revoked", 15)
        assert_consents("B")
        select_account("A", False)
        panel_state(False, "revoked-A")
        mark("old-A-revoked")
        select_account("B", True)
        panel_state(True, "retained-B")
        assert_consents("B")
        mark("old-B-retained")
        activate(("Salvar", "Save"))
        for letter in "AB":
            account_action(letter, ("Fechar painel", "Close panel"))
        assert_consents("B")
        mark("old-live-accounts-closed")
        stage = "baseline-shutdown"
        shutdown()
        assert_consents("B")
        mark("baseline-graceful-shutdown")
        stage = "candidate-launch"
        launch(next_exe, "candidate-app")
        control(("AS4 Fixture B",))
        assert_consents("B")
        mark("candidate-retained-registry")
        for letter in "AB":
            stage = "next-" + letter
            live_phase(stage, letter)
        require(partition_ids() == set(ids.values()), "Candidate partitions changed")
        stage = "candidate-live-state"
        activate(("Mods",), ("push button",))
        activate(("Instalados", "Installed"), ("push button", "toggle button"))
        select_account("A", False)
        panel_state(False, "candidate-A-denied")
        select_account("B", True)
        panel_state(True, "candidate-B-positive")
        mark("candidate-live-A-denied-B-positive")
        stage = "candidate-cancel"
        select_account("A", False)
        grant("A", False, "next-cancel")
        assert_consents("B")
        panel_state(False, "candidate-A-cancelled")
        mark("candidate-cancel-retains-revocation")
        stage = "candidate-reconsent"
        grant("A", True, "next-confirm")
        wait(lambda: registry() if registry() and len(registry()["consents"]) == 2 else None, "A reconsent", 15)
        assert_consents("AB")
        select_account("A", True)
        panel_state(True, "candidate-A-reconsented")
        select_account("B", True)
        panel_state(True, "candidate-B-retained")
        mark("candidate-explicit-reconsent-both-positive")
        stage = "candidate-close"
        activate(("Voltar ao jogo", "Return to game"), ("push button",))
        for letter in "AB":
            account_action(letter, ("Fechar painel", "Close panel"))
        shutdown()
        assert_consents("AB")
        mark("candidate-graceful-shutdown")
        for db in (isolated_home / ".pki/nssdb", data_dir / "pki/nssdb"):
            command(["certutil", "-D", "-d", "sql:" + str(db), "-n", "AS4 disposable CA"], env=env)
            listed = command(["certutil", "-L", "-d", "sql:" + str(db)], env=env)
            require("AS4 disposable CA" not in listed, "Disposable CA still trusted")
        mark("isolated-ca-removed")
        require(len(steps) == 23, "Incomplete live transition")

    try:
        stage = "prepare"
        old_exe = prepare(old, old_hash, "old")
        if not launch_only:
            next_exe = prepare(candidate, candidate_hash, "next")
        if not launch_only and not live_mod:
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
        if live_mod:
            live_transition()
        else:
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
                account_action("A", ("Iniciar", "Start"))
                wait(lambda: find(("Iniciar", "Start"), ("menu item",)) is None,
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
                account_action("A", ("Fechar painel", "Close panel"))
                wait(lambda: find(("Fechar painel", "Close panel"), ("menu item",)) is None,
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
                if distribution:
                    stage = "candidate-empty-A"
                    nonce = secrets.token_hex(16)
                    with (profile / ".as4-removal-owner").open("x") as owner:
                        owner.write(nonce)
                    with (fixture / "removal-check.json").open("x") as marker:
                        json.dump(dict(nonce=nonce, version="0.4.35", origin=origin, accountId=ids["A"]), marker)
                    verify_env = dict(env, IDLEPROJECT_VERIFY_RESULT="1", IDLEPROJECT_VERIFY_PROFILE=str(profile),
                                      IDLEPROJECT_REMOVAL_ROOT=str(root), IDLEPROJECT_REMOVAL_NONCE=nonce)
                    app = process([next_exe, "--verify-isolation", "--verify-historical-removal"], stage, environment=verify_env)
                    require(app.wait(timeout=45) == 0, "Candidate inspection failed")
                    proof = json.loads((fixture / "candidate-empty-A.json").read_text())
                    require(proof == dict(phase=stage, nonce=nonce, version="0.4.35", ok=True,
                                          cookie=True, storage=True), "Candidate inspection receipt mismatch")
                    mark(stage)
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
                      candidateVersion=None if launch_only else "0.4.35", candidateCommit=None if launch_only else candidate_commit,
                      candidateSha256=None if launch_only else candidate_hash,
                      probeSourceCommit=source, completed=steps, readerElectron=reader_version,
                      primaryFailureStage=failure, cleanupFailed=cleanup_failed,
                      notRun=(["candidate-upgrade", "removed-session-transition", "independent-partition-inspection", "live-revocation-transition", "full-artifact-gate"] if launch_only else ["final-candidate-build", "live-revocation-transition", "full-artifact-gate"]))
        if live_mod:
            result.update(suite="historical-linux-live-mod-feasibility",
                          trustRemoved="isolated-ca-removed" in steps,
                          notRun=["final-candidate-build","storage-transition","full-artifact-gate"])
        if distribution and stage == "complete":
            proof = {key: result[key] for key in ("schemaVersion", "status", "stage", "target", "platform", "arch",
                     "baselineVersion", "baselineCommit", "baselineSha256", "candidateVersion", "candidateCommit",
                     "candidateSha256", "probeSourceCommit", "completed", "primaryFailureStage", "cleanupFailed")}
            proof["method"] = "appimage-extracted"
            if live_mod:
                proof.update(suite="historical-mod-transition", installedDigest=installed_digest, tlsTrustRemoved=True)
            else:
                proof.update(suite="historical-storage-transition", readerElectron=reader_version)
            with (report.parent / ("revocation.json" if live_mod else "storage.json")).open("x") as output:
                json.dump(proof, output, indent=2)
        with report.open("x") as f:
            json.dump(result, f, indent=2)
        print(("LINUX_HISTORICAL_MOD_STAGE " if live_mod else "LINUX_HISTORICAL_STORAGE_STAGE ") + stage, flush=True)
    return 0 if stage == "complete" else 1

if __name__ == "__main__":
    sys.exit(main())
