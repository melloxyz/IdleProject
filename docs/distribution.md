# Download and update guide

Use the [official GitHub Releases](https://github.com/melloxyz/IdleProject/releases) to get IdleProject. The [download section](../README.md#download-and-supported-platforms) lists the published packages and their filename suffixes. Preview builds carry a **Pre-release** label.

## Verify a download

Each current release publishes a `SHA256SUMS.txt` inventory with GitHub build provenance. The verifier checks the manifest's attestation against the expected repository, release workflow, exact tag, and source and signer commit. It then compares the selected package's SHA-256 hash with the inventory.

1. Download the package and `SHA256SUMS.txt` from the same release. Keep their original filenames.
2. Get the full 40-character commit SHA for the release tag from a trusted copy of the repository.
3. From a trusted checkout of IdleProject, use Node.js 24 and an up-to-date, authenticated GitHub CLI. Replace the placeholders with your file paths, the exact release tag and the commit SHA, then run the verifier.

```sh
node scripts/release-trust.mjs verify "<downloaded-artifact>" "<path-to-SHA256SUMS.txt>" "<vVERSION>" "<40-character-commit-sha>"
```

Run the package only after verification succeeds. The verifier reads the package without executing it. A checksum checks file integrity. GitHub provenance identifies the workflow and source used to build the package. The binaries are unsigned, and provenance does not provide Windows Authenticode or macOS Developer ID signing. Keep your operating system's security protections enabled.

## Update manually

Packaged builds check official GitHub Releases at launch and every six hours. **Settings → Updates** shows the installed version, release notes and the package for your platform. Use **Check for updates** to check again and **Open official release** to get the package. Native automatic download and installation are disabled. Development and ordinary verification profiles skip the release feed.

The regular channel receives newer regular releases. Preview builds can also find newer previews or move to a newer regular release. Update v0.1.0 manually to get working update discovery. Users on the historical v0.1.1 prerelease can move through v0.1.2-beta.1 or update manually to the latest regular release.

Before updating, exit IdleProject, including the tray process, and make a private offline backup of your profile. Verify the replacement package before installing or opening it.

For installed Windows x64, **Download Setup** opens the specific official installer in your browser when verified release metadata is available; **Open official release** remains an alternative. Download and verify the Setup, exit the running app, then run the new installer over the existing installation using the same location and install scope. Do not uninstall the old version or delete the profile first. Setup is still run manually; the app never launches an unsigned installer. Windows may identify an unsigned installer as an unknown publisher. Keep OS protections enabled. After opening a newer installed version, its bundled release notes can appear offline; acknowledging the notice records only the version in the profile. A fresh install does not show an upgrade notice. Existing profiles without an acknowledgement marker see the current release notes once without assuming which older version they used.

- **Windows Setup** uses the operating system's application profile.
- **Windows Portable** uses `IdleProject-data/` next to the Portable executable. Keep both in a writable folder. Launch at startup is unavailable in Portable.
- **macOS** updates use the matching DMG for Intel or Apple silicon.
- **Linux** updates use the AppImage. Executable permissions and runtime requirements, including FUSE where required, vary by distribution.

### Windows Portable update and rollback

1. Close all IdleProject windows and background processes. Back up the complete `IdleProject-data/` directory and keep the previous executable.
2. To verify and copy the new executable next to the previous one, use the same prerequisites and inputs as for [download verification](#verify-a-download) and provide the previous executable's path.

   ```sh
   node scripts/release-trust.mjs stage-portable "<downloaded-portable.exe>" "<path-to-SHA256SUMS.txt>" "<vVERSION>" "<40-character-commit-sha>" "<previous-portable.exe>"
   ```

   Staging rejects overwrites, downgrades and unintended moves from a regular release to a preview. It leaves the app closed. Open the new executable only after staging succeeds. An interrupted copy can leave an incomplete executable.

3. If the update fails, close the app and keep the updated profile separately. Restore the pre-update backup for use with the previous executable. An older version may be unable to read the updated profile.

Keep `IdleProject-data/` private. It may contain session credentials. Workspace encryption and Chromium credentials can be tied to a Windows user or device. When moving machines, use workspace export and import to move your workspace metadata and sign in to your accounts again. If IdleProject can't decrypt a Portable workspace, it stops startup to preserve the existing data.

## Release maintenance

The `version` field in [`package.json`](../package.json) is the source for the app version and the exact `vVERSION` tag. IdleProject uses semantic versioning. The 0.x series is under development. Unsuffixed versions use the regular release channel. Explicit `alpha`, `beta` and `rc` suffixes identify previews.

Changes to distributed application source, bundled assets, packaging configuration, or production dependencies require a higher version and matching changelog notes. Documentation-only changes do not require a bump. Once a distributable version is approved, add notes under **Unreleased** in [`CHANGELOG.md`](../CHANGELOG.md) and run these commands on a branch based on `main`.

```sh
corepack pnpm@10.34.0 release:prepare "<approved-version>"
corepack pnpm@10.34.0 release:check
```

Version preparation updates `package.json` and `CHANGELOG.md`. Review those changes in the release PR. [Activate release](../.github/workflows/activate-release.yml) requires successful CI, CodeQL and dependency checks on the exact main commit before it tags that commit and dispatches [Release](../.github/workflows/release.yml). Release checks the tag, main ancestry and security gates before packaging. It verifies the asset inventory, attests `SHA256SUMS.txt` and publishes once the draft contains the matching uploaded assets. SBOMs describe package dependencies resolved at build time. For a failed publication, rerun the failed job for the existing release and preserve the original tag and published assets.

[Build distribution](../.github/workflows/build.yml) can build packages without publishing. Its optional `upgrade_probe` runs Windows Setup and Portable upgrade and rollback checks with synthetic versions and a disposable profile. These checks cover workspace persistence and session isolation during the fixture upgrade. Production native installation remains gated pending publisher trust and validation.

The [changelog](../CHANGELOG.md) records version history. The release workflow and [verification script](../scripts/release-trust.mjs) define the current publication and verification rules.
