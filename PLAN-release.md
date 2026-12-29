# Mail Agent desktop releases

## Delivery

- Every push to `master` builds a rolling **`master-latest` prerelease**. The workflow leaves the previous preview available if any package fails. A build superseded by a newer `master` does not replace the preview.
- Push an annotated `vX.Y.Z` tag pointing to a commit on `master` to prepare a **draft** release. Publish it after checking the changelog and installers. Published versioned releases are immutable by convention; use a new version for corrections.
- Run **Desktop release** manually on a branch with `publish` off to validate the matrix and leave the packages in a verification draft. Delete verification drafts once they are no longer needed. With `publish` on, the workflow accepts only `master` or stable version tags.
- Each run includes notes generated from Conventional Commits and `SHA256SUMS.txt`. Package names include the version, commit ID and platform. GitHub Releases is the download source; workflow artifacts are also uploaded for 14 days when Actions storage quota permits. The separate CI workflow remains the quality signal.

## Installer matrix

| System | Formats | Build runner | Package checks |
| --- | --- | --- | --- |
| Linux x86_64 | `.deb`, `.AppImage` | `ubuntu-22.04` | Debian metadata and executable; AppImage extraction |
| Windows x64 | NSIS `-setup.exe` | `windows-latest` | Installer size and executable header |
| macOS Apple Silicon | `.dmg` | `macos-latest` | Image integrity, mounted app, architecture and signature |
| macOS Intel | `.dmg` | `macos-latest`, cross-compiled | Same checks for x86_64 |

The Linux workflow targets an Ubuntu 22.04 build baseline; `v0.1.0` was built on Ubuntu 24.04. Windows builds use native Strawberry Perl for vendored OpenSSL. Future releases use NSIS; `v0.1.0` also contains the MSI shipped at the time.

## Versioning and first run

Follow the [desktop release procedure](apps/desktop/README.md#cut-a-release) for version bumps and tags. See [installation and checksums](apps/desktop/README.md#install) for first-run instructions. The Linux Docker packaging command builds both formats with one CPU, one Cargo job and a 3 GB memory limit. Set `TAURI_BUNDLES=deb` for a faster development build.

## Signing

macOS builds use an ad-hoc signature by default. Windows installers are unsigned by default. Set these GitHub Actions repository secrets to enable signing on stable tags:

- **Apple Developer ID plus notarization:** `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), and `APPLE_TEAM_ID`.
- **Windows code signing:** `WINDOWS_CERTIFICATE` (base64 `.pfx`) and `WINDOWS_CERTIFICATE_PASSWORD`.

Certificate-backed paths need verification when credentials are added. There is no auto-updater. Release downloads require repository access while the repository is private.
