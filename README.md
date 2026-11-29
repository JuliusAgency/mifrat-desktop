# Mifrat for Windows and Mac

The desktop app for [Mifrat](https://mifrat.com): a window onto the web app,
with its own taskbar/Dock icon and automatic updates.

## Download

- **Windows:** [Mifrat-Setup.exe](https://github.com/JuliusAgency/mifrat-desktop/releases/latest/download/Mifrat-Setup.exe)
- **Mac, Apple Silicon (M1 or later):** [Mifrat-mac-arm64.dmg](https://github.com/JuliusAgency/mifrat-desktop/releases/latest/download/Mifrat-mac-arm64.dmg)
- **Mac, Intel:** [Mifrat-mac-x64.dmg](https://github.com/JuliusAgency/mifrat-desktop/releases/latest/download/Mifrat-mac-x64.dmg)

All versions: <https://github.com/JuliusAgency/mifrat-desktop/releases/latest>.
The same links are in Mifrat › Settings › Desktop app.

The builds are not code-signed yet, so the first launch shows a warning:

- **Windows:** on "Windows protected your PC", click **More info → Run anyway**.
- **Mac:** if macOS refuses to open it, go to **System Settings → Privacy & Security → Open Anyway**.

## How it works

`main.js` loads `https://mifrat.com` in a sandboxed window and tags the user
agent with `MifratDesktop/<version>` (the web app reads it in
`src/lib/desktopApp.js`). Links to other sites open in the default browser.

Google refuses sign-in inside embedded browsers, so Google sign-in opens the
default browser through `https://mifrat.com/google-app.html`. After Google,
that tab opens `mifrat://google-auth?…`, which this app registers, and the app
finishes the sign-in in its own window (the same hand-off as the mobile hub
app). Apple's sign-in popup and Stripe checkout stay inside the app.

Updates: Windows downloads new versions and installs them on quit. The
unsigned Mac app cannot replace itself, so it tells you about a new version
and opens the download.

## Develop

```sh
npm install
npm start          # run against mifrat.com
npm run dist:win   # local Windows installer in dist/
```

## Release

1. Bump `version` in `package.json` and commit.
2. Tag and push: `git tag v1.0.1 && git push origin main v1.0.1`.

The `release` workflow builds Windows (x64) and Mac (Intel + Apple Silicon) on
GitHub's runners and publishes the release. The download links always point at
the newest one.

## Signing (later)

- **Mac:** an Apple Developer ID certificate and notarization. Add the secrets
  `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and
  `APPLE_TEAM_ID`, replace `"identity": "-"` (ad-hoc signing) with the certificate, remove
  `"hardenedRuntime": false` and `CSC_IDENTITY_AUTO_DISCOVERY`,
  and set `"notarize": true`. With signing, Mac auto-update can install like
  Windows does.
- **Windows:** a code-signing certificate (`WIN_CSC_LINK` and
  `WIN_CSC_KEY_PASSWORD`) removes the SmartScreen warning.
