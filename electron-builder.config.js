// electron-builder settings. The Mac build is signed and notarized with an
// Apple Developer ID when the release workflow has the Apple secrets
// (CSC_LINK is set); otherwise it is ad-hoc signed, which Apple Silicon needs
// to run at all, and macOS asks for "Open Anyway" on first launch.
const signed = !!process.env.CSC_LINK;

const macSigning = signed
  ? {
      hardenedRuntime: true,
      gatekeeperAssess: false,
      entitlements: "build/entitlements.mac.plist",
      entitlementsInherit: "build/entitlements.mac.plist",
      // Uses APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID.
      notarize: true,
    }
  : { identity: "-", hardenedRuntime: false };

/** @type {import("electron-builder").Configuration} */
module.exports = {
  // main.js reads this: a signed Mac app can install its own updates.
  extraMetadata: { mifratMacSigned: signed },
  appId: "com.mifrat.desktop",
  productName: "Mifrat",
  copyright: "Julius Agency",
  files: [
    "main.js",
    "offline.html",
    "build/icon.png"
  ],
  directories: {
    output: "dist",
    buildResources: "build"
  },
  protocols: [
    {
      name: "Mifrat",
      schemes: [
        "mifrat"
      ]
    }
  ],
  publish: [
    {
      provider: "github",
      owner: "JuliusAgency",
      repo: "mifrat-desktop",
      releaseType: "draft"
    }
  ],
  win: {
    target: [
      {
        target: "nsis",
        arch: [
          "x64"
        ]
      }
    ],
    artifactName: "Mifrat-Setup.${ext}"
  },
  nsis: {
    oneClick: true,
    perMachine: false,
    shortcutName: "Mifrat"
  },
  mac: {
    ...macSigning,
    // macOS asks before a page uses the camera or microphone.
    extendInfo: {
      NSCameraUsageDescription: "Mifrat uses the camera for video in calls and recordings.",
      NSMicrophoneUsageDescription: "Mifrat uses the microphone for voice notes, calls and recordings.",
    },
    target: [
      "dmg",
      "zip"
    ],
    category: "public.app-category.productivity",
    artifactName: "Mifrat-mac-${arch}.${ext}"
  },
  dmg: {
    artifactName: "Mifrat-mac-${arch}.${ext}"
  }
};
