# Agent task: get the Mifrat Mac app verified by Apple (Developer ID + notarization)

**Goal:** the Mac app opens with no "Open Anyway" step and installs its own
updates. That needs three things: an Apple Developer Program membership, a
**Developer ID Application** certificate, and Apple's notarization of every
build. The release pipeline already signs and notarizes on its own once five
repository secrets exist. This task gets those secrets in place, ships one
release, and proves Apple accepted it.

**Who does what.** The agent prepares, explains and checks. The **owner**
does every step that signs in to Apple, pays, accepts terms, submits company
details, or handles a password or the private key's passphrase. At each
🛑 stop, tell the owner exactly what to do, wait for "done", then check it.
Never type, read back, store or log a password, passphrase, verification code
or the contents of a key or certificate.

## Facts the agent needs

- Source: `desktop/` in the private repo `JuliusAgency/mifrat`
  (`electron-builder.config.js`, `build/entitlements.mac.plist`, README).
- Builds run in the **public** repo `JuliusAgency/mifrat-desktop`
  (`release.yml`, then `mac-smoke.yml`). **The secrets go on that repo.**
- `electron-builder.config.js` switches to Developer ID signing,
  hardened runtime, entitlements and `notarize: true` when `CSC_LINK` is set;
  it then also turns on Mac auto-updates (`mifratMacSigned`).
- Secret names (exact): `MAC_CERTIFICATE_P12_BASE64`,
  `MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
  `APPLE_TEAM_ID`.
- Bundle id: `com.mifrat.desktop`. Product name: Mifrat.

## Step 1 — Apple Developer Program membership

1. Check first: ask the owner whether the company already has a membership
   (developer.apple.com/account › Membership details). If yes, skip to step 2
   and note the **Team ID** shown there.
2. Decide with the owner: **Organization** (recommended: the app shows the
   company name, "Julius Agency", as developer) or **Individual** (faster, shows
   a person's name).
   - Organization needs: the legal entity name, a **D-U-N-S number** (free;
     look it up or request it at developer.apple.com/enroll/duns-lookup; a new
     one can take up to about 2 weeks), a company website on the company's
     domain, a work email on that domain, and a person with authority to sign
     legal agreements for the company.
3. 🛑 **Owner:** at developer.apple.com/programs/enroll, sign in with the
   Apple Account that will own the membership (two-factor authentication must
   be on), fill in the details, accept the agreement and pay the 99 USD yearly
   fee. Apple may call to verify an organization.
4. Wait for Apple's "Welcome to the Apple Developer Program" email (hours to a
   few days). Then have the owner read out the **Team ID** (10 characters,
   Membership details); it is not secret.

## Step 2 — the Developer ID Application certificate

Only the membership's **Account Holder** can create Developer ID certificates.

**On a Mac (simplest):**
1. 🛑 **Owner:** Xcode › Settings › Accounts › add the Apple Account ›
   Manage Certificates › **+** › **Developer ID Application**.
2. 🛑 **Owner:** Keychain Access › My Certificates › right-click
   "Developer ID Application: <name> (<TEAMID>)" › Export › format
   **Personal Information Exchange (.p12)** › save as `DeveloperID.p12` › set a
   strong export password (this becomes `MAC_CERTIFICATE_PASSWORD`).

**On Windows (no Mac at hand):** the agent may run these on the owner's
machine, in a new empty folder, after the owner agrees:
1. Make a key and a signing request (no passphrase prompt yet; the key never
   leaves this folder except inside the encrypted .p12):
   ```
   openssl req -new -newkey rsa:2048 -nodes -keyout devid.key -out devid.csr -subj "/CN=Mifrat Developer ID/C=IL"
   ```
2. 🛑 **Owner:** developer.apple.com/account/resources/certificates/add ›
   **Developer ID Application** › Profile type **G2 Sub-CA** › upload
   `devid.csr` › download the certificate (`developerID_application.cer`) into
   the same folder.
3. Build the .p12 (the owner types the export password at the prompt):
   ```
   openssl x509 -inform DER -in developerID_application.cer -out devid.pem
   openssl pkcs12 -export -legacy -inkey devid.key -in devid.pem -name "Developer ID Application" -out DeveloperID.p12
   ```
   `-legacy` keeps the file readable by macOS's `security import` on the build
   machine (OpenSSL 1.x has no such flag and needs none).
4. Check it (owner types the password): `openssl pkcs12 -info -in DeveloperID.p12 -nokeys -legacy`
   must show `subject=... Developer ID Application ...`.

## Step 3 — app-specific password for notarization

🛑 **Owner:** account.apple.com › Sign-In and Security › App-Specific
Passwords › **+** › name it "Mifrat notarization" › keep the generated
password for the next step only (it becomes `APPLE_APP_SPECIFIC_PASSWORD`).
`APPLE_ID` is the email of the same Apple Account (a team member's account
with at least the Developer role also works).

## Step 4 — the five secrets on the build repo

Use the GitHub CLI signed in as someone with admin rights on
`JuliusAgency/mifrat-desktop`. Each `gh secret set` without a value **asks
for it**, so the owner types or pastes it and nothing passes through the agent.

🛑 **Owner runs**, in the folder holding `DeveloperID.p12`:

macOS / Linux:
```sh
base64 -i DeveloperID.p12 | gh secret set MAC_CERTIFICATE_P12_BASE64 --repo JuliusAgency/mifrat-desktop
gh secret set MAC_CERTIFICATE_PASSWORD --repo JuliusAgency/mifrat-desktop
gh secret set APPLE_ID --repo JuliusAgency/mifrat-desktop
gh secret set APPLE_APP_SPECIFIC_PASSWORD --repo JuliusAgency/mifrat-desktop
gh secret set APPLE_TEAM_ID --repo JuliusAgency/mifrat-desktop
```

Windows PowerShell (first line only differs):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\DeveloperID.p12")) | gh secret set MAC_CERTIFICATE_P12_BASE64 --repo JuliusAgency/mifrat-desktop
```

**Agent checks** (names only, never values):
```sh
gh secret list --repo JuliusAgency/mifrat-desktop
```
All five names must be listed. Then the owner moves `DeveloperID.p12`,
`devid.key` and the export password into the company password manager and
deletes the working folder. Losing them means making a new certificate, not
an outage; leaking them lets someone sign apps as the company, so if that
happens, revoke the certificate at developer.apple.com right away.

## Step 5 — release a signed build

1. In `JuliusAgency/mifrat`, bump `desktop/package.json` `version` (and the
   two `version` fields at the top of `desktop/package-lock.json`) to the next
   patch, e.g. `1.1.0` → `1.1.1`; PR, merge to main.
2. From the mifrat repo root on main, with a checkout of
   `JuliusAgency/mifrat-desktop` beside it:
   ```
   node desktop/scripts/publish.mjs ../mifrat-desktop-shell
   ```
   (🛑 pushing a release tag needs the owner's go-ahead.)
3. Watch `release` in https://github.com/JuliusAgency/mifrat-desktop/actions.
   The Mac job now takes longer: electron-builder uploads each app to Apple's
   notary service and waits (usually 2–15 minutes, sometimes more).

## Step 6 — prove Apple accepted it

`mac-smoke` runs after the release and now **requires** the Developer ID
checks. In its log (job "smoke", both arm64 and x64), confirm:
- `codesign -dv` shows `Authority=Developer ID Application: … (<TEAMID>)`
- `spctl --assess` prints `accepted` and `source=Notarized Developer ID`
- `xcrun stapler validate` prints `The validate action worked!`
- the bridge and mifrat:// link steps pass.

Then on a real Mac: download the new dmg from Settings › Desktop app (or
`releases/latest/download/Mifrat-mac-arm64.dmg`), open it, drag to
Applications, launch — there must be **no** "Open Anyway" step, and macOS's
first-launch dialog names the developer.

Report back with the release link, the smoke run link and those four lines.

## If it fails

- **"no identity found" / "not a file":** `MAC_CERTIFICATE_P12_BASE64` is
  empty or not base64 of the .p12; re-run step 4's first command.
- **`security: SecKeychainItemImport: MAC verification failed`:** wrong
  `MAC_CERTIFICATE_PASSWORD`, or a .p12 made without `-legacy`.
- **Notarization "Invalid" / HTTP 401:** wrong `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD` or `APPLE_TEAM_ID`, or the Program License
  Agreement changed and the owner must accept it again at
  developer.apple.com/account.
- **Notarization log lists "hardened runtime" or entitlement errors:**
  compare with `desktop/build/entitlements.mac.plist`; fix in mifrat, publish
  the next version. Never move or re-push a published tag.
- The certificate expires after 5 years; apps notarized before that keep
  opening. Renew before it expires and replace the two certificate secrets.

## Optional — Windows

A Windows code-signing certificate (an EV or OV certificate from a
certificate authority, or Azure Trusted Signing) removes the SmartScreen
"Windows protected your PC" warning. That is a separate task: it needs
`WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` (or Azure signing settings) in
`release.yml` and `electron-builder.config.js`.
