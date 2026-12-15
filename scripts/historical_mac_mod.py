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
    # Send the complete test chain so Chromium can identify the installed anchor.
    leaf.write_bytes(leaf.read_bytes() + ca.read_bytes())
    # Chromium's trust evaluation uses the runner's native system keychain. Scope the
    # disposable CA to SSL. The CA name constraint and leaf SAN restrict it to loopback.
    keychain = "/Library/Keychains/System.keychain"
    fingerprint = command(openssl, "x509", "-in", ca, "-noout", "-fingerprint", "-sha256")
    fingerprint = fingerprint.split("=", 1)[-1].replace(":", "").strip()
    require(len(fingerprint) == 64 and all(c in "0123456789ABCDEF" for c in fingerprint), "CA fingerprint")

    def listed():
        return fingerprint in command("security", "find-certificate", "-a", "-Z", keychain)

    require(not listed(), "Unexpected existing test CA")
    try:
        command("sudo", "-n", "security", "add-trusted-cert", "-d", "-r", "trustRoot", "-p", "ssl",
                "-k", keychain, ca, timeout=20)
        require(listed(), "Test CA missing from native keychain")
        mark("isolated-tls-chain-and-keychain")
        yield
    finally:
        if listed():
            try:
                command("sudo", "-n", "security", "remove-trusted-cert", "-d", ca, timeout=20)
            finally:
                command("sudo", "-n", "security", "delete-certificate", "-Z", fingerprint, keychain, timeout=20)
        require(not listed(), "Test CA remains in native keychain")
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
            signals = [name for name in ("tls-ok", "tls-error", "http") if (fixture / (phase + "-" + name)).is_file()]
            error_code = fixture / "tls-error-code.txt"
            code = error_code.read_text() if error_code.is_file() else None
            print("MAC_HTTPS_RECEIPT_TIMEOUT", phase, "partitions", len(partitions()), "signals", signals,
                  "error", code, flush=True)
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

    def settings(candidate=False):
        if candidate:
            ui("click", "Mods", "AXButton")
            ui("click", "Installed|Instalados", "AXButton|AXCheckBox")
        else:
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

    def close_accounts(candidate=False):
        ui("click", "Return to game|Voltar ao jogo" if candidate else "Save|Salvar")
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
    settings(candidate=True)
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
    close_accounts(candidate=True)
    shutdown()
    require(consents("AB"), "Unexpected consent on candidate shutdown")
    mark("candidate-graceful-shutdown")
    return digest
