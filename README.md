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

## Where the code lives

The source is `desktop/` in the private Mifrat repository, next to the web app
it wraps, so one pull request can change both. The public repository
JuliusAgency/mifrat-desktop is a copy that holds the installers: its GitHub
Actions build them for free and its Releases host the download links and the
update feed. `scripts/publish.mjs` makes that copy (see Release).

## What it adds to the web app

- **Notifications:** new bell items show as system notifications while the
  window is in the background (a burst becomes one), and clicking one opens
  its page. The Dock / taskbar icon shows the unread count (a dot on Windows).
- **Meeting recording and transcription (1.2.0):** the microphone button in the
  side bar (or Meeting › Record a meeting, Ctrl/Cmd+Shift+M) records your
  microphone plus the computer's sound, i.e. the other side of a Zoom / Meet /
  Teams / WhatsApp call, with no bot joining the call. It is transcribed in
  5-minute pieces while the meeting goes on; at the end Julius drafts the
  brief (summary, decisions, open questions), the tasks and the spec changes.
  You pick the tasks to create, save the meeting to the project, hand the spec
  changes to Julius's chat (edits are still proposed for approval), or start a
  new project from it. The computer stays awake while recording and asks
  before quitting. Windows captures the computer's sound natively; a Mac needs
  Screen Recording permission (System Settings › Privacy & Security), and
  without it records the microphone only. Nothing of the screen is recorded.
- **Run on this computer:** on a task, opens Claude Code in a terminal, in the
  project's code folder on this computer (picked once per project), with the
  task and everything linked to it. It uses the person's own Claude login and
  git access, and the app asks before each run. Needs Claude Code installed.
- **Offline and fast start:** the web app keeps the signed-in account's last
  loaded data on the computer (IndexedDB, desktop app only, deleted on sign
  out), so the app opens with it at once and still shows it offline. With no
  connection and nothing saved, a local page retries by itself.
- **Faster:** compiled JavaScript is kept between launches, the connection to
  mifrat.com opens while the window is built, the updater loads after the
  window shows, and only the languages Mifrat speaks are bundled.

The page reaches the computer only through `preload.js`
(`window.mifratDesktop`), only on mifrat.com, and `main.js` checks the sender
again on every call.

## How it works

`main.js` loads `https://mifrat.com` in a sandboxed window and tags the user
agent with `MifratDesktop/<version>` (the web app reads it in
`src/lib/desktopApp.js`). Links to other sites open in the default browser.

Google refuses sign-in inside embedded browsers, so Google sign-in opens the
default browser through `https://mifrat.com/google-app.html`. After Google,
that tab opens `mifrat://google-auth?…`, which this app registers, and the app
finishes the sign-in in its own window (the same hand-off as the mobile hub
app). Apple's sign-in popup and Stripe checkout stay inside the app.

Passkeys on macOS: Electron can't use iCloud Keychain or Touch ID, so the web
app runs the passkey step in the default browser
(`https://mifrat.com/passkey-app.html`). The browser replies with
`mifrat://passkey?…`, and the app passes that to the page that is waiting.

Updates: Windows downloads new versions and installs them on quit, and so does
a Mac app signed with a Developer ID. The ad-hoc signed Mac app cannot replace
itself, so it tells you about a new version and opens the download.

## Develop

```sh
cd desktop
npm install
npm start          # run against mifrat.com
npm run dist:win   # local Windows installer in dist/ (settings: electron-builder.config.js)
```

## Release

1. Bump `version` in `desktop/package.json` (and `package-lock.json`), commit
   and merge to main in the Mifrat repository.
2. From the Mifrat repository root, with a checkout of
   JuliusAgency/mifrat-desktop next to it:
   `node desktop/scripts/publish.mjs ../mifrat-desktop-shell`
   (add `--dry-run` to see the changes first).

That copies `desktop/`, tags `v<version>` and pushes; the copy's `release`
workflow builds Windows (x64) and Mac (Intel + Apple Silicon) and publishes the
release, then `mac-smoke` tests it on real Macs. The download links always
point at the newest one. A pushed tag is never moved: if a build fails, fix it
and publish the next version.

## Apple signing (removes the macOS warning)

Step-by-step for a person or an agent, with checks: `APPLE-NOTARIZATION.md`.

The release workflow signs the Mac app with a Developer ID and has Apple
notarize it as soon as these repository secrets exist; until then the Mac app
is ad-hoc signed and needs **Open Anyway** once. A signed Mac app also installs
its own updates, like Windows.

1. Join the Apple Developer Program (https://developer.apple.com/programs/,
   99 USD a year; an organization needs a D-U-N-S number).
2. In Xcode › Settings › Accounts › Manage Certificates (or
   developer.apple.com › Certificates), create a **Developer ID Application**
   certificate. In Keychain Access, export it with its private key as a .p12
   file with a password.
3. At https://account.apple.com › Sign-In and Security › App-Specific
   Passwords, create one for "Mifrat notarization".
4. Find the Team ID at https://developer.apple.com/account › Membership.
5. Add the secrets to the build repository JuliusAgency/mifrat-desktop
   (each command asks for the value):

   ```sh
   base64 -i DeveloperID.p12 | gh secret set MAC_CERTIFICATE_P12_BASE64 --repo JuliusAgency/mifrat-desktop
   gh secret set MAC_CERTIFICATE_PASSWORD --repo JuliusAgency/mifrat-desktop
   gh secret set APPLE_ID --repo JuliusAgency/mifrat-desktop
   gh secret set APPLE_APP_SPECIFIC_PASSWORD --repo JuliusAgency/mifrat-desktop
   gh secret set APPLE_TEAM_ID --repo JuliusAgency/mifrat-desktop
   ```

6. Release a new version (bump `version`, tag, push). The `mac-smoke`
   workflow then checks that Gatekeeper accepts the app as notarized.

**Windows:** a code-signing certificate (`WIN_CSC_LINK` and
`WIN_CSC_KEY_PASSWORD`) would remove the SmartScreen warning.
