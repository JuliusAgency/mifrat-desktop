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
    "preload.js",
    "localRun.js",
    "localFlowRequest.js",
    "localContext.js",
    "localSessions.js",
    "systemAudio.js",
    "overlay.js",
    "dictation.js",
    "dictation.html",
    "dictationPreload.js",
    "updates.js",
    "callWatch.js",
    "bubble.html",
    "bubblePreload.js",
    "offline.html",
    "build/icon.png"
  ],
  // The Mac system-audio helper must run as a real file, outside app.asar.
  asarUnpack: ["node_modules/audiotee/bin/**"],
  // Only the languages Mifrat speaks: a smaller download and install.
  electronLanguages: ["en", "en-US", "en-GB", "he", "ru", "ar", "hi"],
  // Close the doors an app that only shows a web page never needs: running
  // the binary as plain Node, NODE_OPTIONS, and the Node debugger flags.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    onlyLoadAppFromAsar: true,
  },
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
    artifactName: "Mifrat-Setup.${ext}",
    // Dictation anywhere: the key helper (scripts/build-keys-win.mjs).
    extraResources: [{ from: "build/keys-win.exe", to: "keys-win.exe" }]
  },
  nsis: {
    oneClick: true,
    perMachine: false,
    shortcutName: "Mifrat"
  },
  mac: {
    ...macSigning,
    // Call detection: which apps use the microphone (scripts/build-micwatch.sh
    // builds it on the macOS runner before packing).
    // Dictation anywhere: the key helper (scripts/build-keys-mac.sh).
    extraResources: [
      { from: "build/micwatch", to: "micwatch" },
      { from: "build/keys-mac", to: "keys-mac" },
    ],
    // macOS asks before a page uses the camera or microphone.
    extendInfo: {
      NSCameraUsageDescription: "Mifrat uses the camera for video in calls and recordings.",
      NSMicrophoneUsageDescription: "Mifrat uses the microphone for voice notes, calls and meeting recordings.",
      // Meeting recording captures the computer's sound (the other side of a call).
      NSAudioCaptureUsageDescription: "Mifrat records the computer's sound to transcribe your meetings.",
      NSScreenCaptureUsageDescription: "Mifrat records the computer's sound to transcribe your meetings. Nothing on your screen is recorded.",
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
