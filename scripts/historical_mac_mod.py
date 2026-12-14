"""Live Mod transition for the guarded native macOS controller."""
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import secrets
import subprocess

ORIGIN = "https://127.0.0.1:44333"
FIXTURE = Path(__file__).resolve().with_name("historical-live-mod-fixture.mjs")


@contextmanager
def trusted_loopback(fixture, command, require, mark):
    openssl = Path(command("brew", "--prefix", "openssl@3")) / "bin/openssl"
    ca = fixture / "ca.pem"
    key = fixture / "ca.key"
    leaf = fixture / "leaf.pem"
    csr = fixture / "leaf.csr"
    ext = fixture / "leaf.ext"
    ext.write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
                   "extendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n")
    command(openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-sha256",
            "-subj", "/CN=IdleProject disposable " + secrets.token_hex(8),
            "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign",
            "-addext", "nameConstraints=critical,permitted;IP:127.0.0.1/255.255.255.255",
            "-keyout", key, "-out", ca)
    command(openssl, "req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=127.0.0.1",
            "-keyout", fixture / "leaf.key", "-out", csr)
    command(openssl, "x509", "-req", "-in", csr, "-CA", ca, "-CAkey", key, "-CAcreateserial",
            "-days", "1", "-sha256", "-extfile", ext, "-out", leaf)
    command(openssl, "verify", "-CAfile", ca, "-verify_ip", "127.0.0.1", "-purpose", "sslserver", leaf)
    key.unlink()
    keychain = fixture / "probe.keychain-db"
    original = [s.strip().strip('"') for s in command("security", "list-keychains", "-d", "user").splitlines()]
    require(bool(original) and str(keychain) not in original and not keychain.exists(), "Unexpected keychain")
    password = secrets.token_hex(32)
    verify = ["security", "verify-cert", "-c", leaf, "-p", "ssl", "-s", "127.0.0.1", "-L"]

    def rejected():
        return subprocess.run(verify, timeout=15, capture_output=True).returncode != 0

    require(rejected(), "Unexpected existing TLS trust")
    print("MAC_TLS baseline-rejected", flush=True)
    installed = False
    try:
        command("security", "create-keychain", "-p", password, keychain)
        command("security", "unlock-keychain", "-p", password, keychain)
        command("security", "list-keychains", "-d", "user", "-s", keychain, *original)
        command("security", "add-certificates", "-k", keychain, ca)
        print("MAC_TLS dedicated-keychain-imported", flush=True)
        # Scope trust to SSL for this IP on the disposable hosted VM only.
        command("sudo", "-n", "security", "add-trusted-cert", "-d", "-r", "trustRoot",
                "-p", "ssl", "-s", "127.0.0.1", "-k", keychain, ca, timeout=20)
        installed = True
        print("MAC_TLS policy-installed", flush=True)
        # Actual Chromium HTTPS receipts establish trust. The standalone probe can
        # block on trustd after adding the SSL policy on hosted macOS.
        mark("isolated-tls-chain-and-keychain")
        yield
    finally:
        try:
            if installed or not rejected():
                command("sudo", "-n", "security", "remove-trusted-cert", "-d", ca, timeout=20)
                print("MAC_TLS policy-removed", flush=True)
        finally:
            command("security", "list-keychains", "-d", "user", "-s", *original)
            if keychain.exists():
                command("security", "delete-keychain", keychain)
                print("MAC_TLS keychain-removed", flush=True)
        restored = [s.strip().strip('"') for s in command("security", "list-keychains", "-d", "user").splitlines()]
        require(restored == original and not keychain.exists() and rejected(), "Incomplete trust cleanup")
        mark("isolated-ca-removed")


def live_transition(fixture, profile, ui, menu, partitions, mark, wait, require, launch_next, shutdown):
    ids = {}
    package = fixture / "synthetic.idleext"
    digest = hashlib.sha256(package.read_bytes()).hexdigest()
    registry = profile / "extensions.registry.json"

    def live(side, letter):
        phase = side + "-" + letter
        (fixture / "phase.txt").write_text(phase)
        menu(letter, "Start|Iniciar")
        receipt = fixture / (phase + ".json")
        try:
            wait(receipt.is_file)
        except RuntimeError:
            print("MAC_HTTPS_RECEIPT_TIMEOUT", phase, "partitions", len(partitions()), flush=True)
            raise
        result = json.loads(receipt.read_text())
        require(result.get("phase") == phase and all(result.get(k) is True for k in ("ok", "secure", "isolatedCookie")),
                "Isolated HTTPS receipt failed")
        mark(phase + "-secure-cookie")

    def consents(letters):
        if not registry.is_file():
            return False
        envelope = json.loads(registry.read_text())
        require(envelope["format"] == 1 and
                hashlib.sha256(envelope["payload"].encode()).hexdigest() == envelope["sha256"], "Registry integrity")
        matches = [e for e in json.loads(envelope["payload"]) if e["id"] == "example.as4-probe"]
        if not matches:
            return False
        require(len(matches) == 1 and matches[0]["digest"] == digest, "Package identity")
        scopes = matches[0]["consents"]
        require(all(c["origin"] == ORIGIN and c["permissions"] == ["panel.render"] for c in scopes), "Scope")
        return sorted(c["accountId"] for c in scopes) == sorted(ids[l] for l in letters)

    def settings():
        ui("click", "Settings|Configurações")
        ui("click", "Extensions|Extensões", "AXRadioButton|AXTab|AXButton")

    def scope(letter, enabled):
        labels = ("Enabled", "Ativado") if enabled else ("Disabled", "Desativado")
        targets = "|".join("AS4 Fixture " + letter + " · " + label for label in labels)
        ui("scope", "Scope|Escopo", "AXPopUpButton|AXComboBox", targets, letter)

    def panel(letter, enabled):
        scope(letter, enabled)
        ui("positive" if enabled else "negative", "AS4 live panel receipt", "AXStaticText|AXHeading")

    def grant(letter, approve=True):
        scope(letter, False)
        ui("click", "Enable panel|Ativar painel")
        ui("grant" if approve else "cancel", "AS4 Fixture " + letter, "AXSheet", ids[letter])

    def close_accounts():
        ui("click", "Save|Salvar")
        for letter in "AB":
            menu(letter, "Close panel|Fechar painel")
            ui("absent", "Close panel|Fechar painel", "AXMenuItem")

    for letter in "AB":
        before = partitions()
        ui("click", "Add account|Adicionar conta")
        ui("edit", "Display name|Nome de exibição", "AXTextField", "AS4 Fixture " + letter)
        ui("click", "Create|Criar")
        live("old", letter)
        delta = partitions() - before
        require(len(delta) == 1, "Distinct HTTPS partition")
        ids[letter] = delta.pop()
    require(len(set(ids.values())) == 2, "Partition collision")
    settings()
    ui("click", "Install or update|Instalar ou atualizar")
    ui("picker", "synthetic.idleext", "AXSheet", str(package))
    mark("package-file-selected")
    ui("install", "AS4 synthetic panel", "AXSheet")
    wait(lambda: consents(""))
    mark("installed-without-consent")
    grant("A")
    wait(lambda: consents("A"))
    mark("A-consent-persisted")
    grant("B")
    wait(lambda: consents("AB"))
    mark("independent-A-B-consents")
    for letter in "BA":
        panel(letter, True)
        mark("old-live-" + letter + "-positive")
    ui("click", "Disable|Desativar")
    wait(lambda: consents("B"))
    panel("A", False)
    mark("old-A-revoked")
    panel("B", True)
    require(consents("B"), "B lost consent")
    mark("old-B-retained")
    close_accounts()
    require(consents("B"), "Unexpected consent on account close")
    mark("old-live-accounts-closed")
    shutdown()
    require(consents("B"), "Unexpected consent on baseline shutdown")
    mark("baseline-graceful-shutdown")
    launch_next()
    ui("present", "AS4 Fixture B")
    require(consents("B"), "Unexpected candidate consent")
    mark("candidate-retained-registry")
    for letter in "AB":
        live("next", letter)
        require(partitions() == set(ids.values()), "Changed candidate partitions")
    settings()
    panel("A", False)
    panel("B", True)
    mark("candidate-live-A-denied-B-positive")
    grant("A", False)
    panel("A", False)
    require(consents("B"), "Cancelled consent persisted")
    mark("candidate-cancel-retains-revocation")
    grant("A")
    wait(lambda: consents("AB"))
    panel("A", True)
    panel("B", True)
    mark("candidate-explicit-reconsent-both-positive")
    close_accounts()
    shutdown()
    require(consents("AB"), "Unexpected consent on candidate shutdown")
    mark("candidate-graceful-shutdown")
    return digest
