// Dictation keys for macOS (desktop/dictation.js): tells the app when the
// dictation key (Fn / 🌐 by default) is pressed and let go, anywhere on the
// Mac, and types ⌘V into the app the person is writing in.
//
// Built by scripts/build-keys-mac.sh on the macOS runner into build/keys-mac.
//
// Lines out (stdout): "ready", "down", "up", "other" (another key while the
// dictation key is held), "esc", "pasted", "error listen" (macOS does not
// let it hear the key yet), "error paste" (no Accessibility permission),
// "need paste" (said at start: no Accessibility yet), "fn busy" (macOS does
// something of its own when 🌐 / Fn is pressed: switches the language, opens
// emoji or its own dictation; System Settings › Keyboard › "Press 🌐 key to").
//
// One permission is enough, as with Wispr Flow: Accessibility lets it both
// hear the key and type the text. Input Monitoring alone also hears the key.
// Lines in (stdin): "combo <fn|right-option|right-command>", "paste",
// "esc on" / "esc off", "quit".
//
// It only looks at the modifier keys of the chosen combination and Esc; it
// never records, keeps or sends what is typed.
import ApplicationServices
import Cocoa
import IOKit.hid

setvbuf(stdout, nil, _IOLBF, 0)

func say(_ line: String) {
  print(line)
  fflush(stdout)
}

var combo = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "fn"
var active = false
var escOn = false
var eventTap: CFMachPort?

// kVK_Function = 63, kVK_RightOption = 61, kVK_RightCommand = 54, Esc = 53.
func held(_ flags: CGEventFlags, _ keyCode: Int64) -> Bool? {
  switch combo {
  case "right-option":
    guard keyCode == 61 else { return nil }
    return flags.contains(.maskAlternate)
  case "right-command":
    guard keyCode == 54 else { return nil }
    return flags.contains(.maskCommand)
  default:
    guard keyCode == 63 else { return nil }
    return flags.contains(.maskSecondaryFn)
  }
}

let callback: CGEventTapCallBack = { _, type, event, _ in
  if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
    if let tap = eventTap { CGEvent.tapEnable(tap: tap, enable: true) }
    return Unmanaged.passUnretained(event)
  }
  let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
  if type == .flagsChanged {
    if let isHeld = held(event.flags, keyCode) {
      if isHeld && !active {
        active = true
        say("down")
      } else if !isHeld && active {
        active = false
        say("up")
      }
    }
  } else if type == .keyDown {
    if keyCode == 53 {
      if escOn { say("esc") }
    } else if active {
      // The arrow keys report Fn as held: only a real shortcut counts.
      let arrows: Set<Int64> = [123, 124, 125, 126, 115, 116, 119, 121]
      if !(combo == "fn" && arrows.contains(keyCode)) { say("other") }
    }
  }
  return Unmanaged.passUnretained(event)
}

func paste() {
  guard AXIsProcessTrusted() else {
    // Asks once: System Settings › Privacy & Security › Accessibility.
    let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(options)
    say("error paste")
    return
  }
  let source = CGEventSource(stateID: .combinedSessionState)
  let vDown = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: true)
  let vUp = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: false)
  vDown?.flags = .maskCommand
  vUp?.flags = .maskCommand
  vDown?.post(tap: .cghidEventTap)
  vUp?.post(tap: .cghidEventTap)
  say("pasted")
}

func startTap() -> Bool {
  let mask = (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
  guard
    let tap = CGEvent.tapCreate(
      tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
      eventsOfInterest: CGEventMask(mask), callback: callback, userInfo: nil)
  else { return false }
  eventTap = tap
  let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
  CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
  CGEvent.tapEnable(tap: tap, enable: true)
  return true
}

/// Whether macOS lets the tap hear keys: Accessibility (which typing the text
/// needs anyway) or Input Monitoring. A tap can be created without either and
/// then hears nothing, so the permissions are checked on their own.
func mayListen() -> Bool {
  if AXIsProcessTrusted() { return true }
  if #available(macOS 10.15, *) {
    return IOHIDCheckAccess(kIOHIDRequestTypeListenEvent) == kIOHIDAccessTypeGranted
  }
  return true
}

/// macOS's own use of the 🌐 / Fn key: 0 is "Do Nothing"; 1 changes the input
/// source, 2 shows emoji, 3 starts Apple's dictation. Any of those would
/// happen on every dictation, so the app tells the person how to turn it off.
func fnBusy() -> Bool {
  guard combo == "fn" else { return false }
  // Not set at all (keyboards without 🌐 often have none): not warned about,
  // rather than a red dot that may be wrong.
  guard let usage = UserDefaults(suiteName: "com.apple.HIToolbox")?.object(forKey: "AppleFnUsageType") as? Int
  else { return false }
  return usage != 0
}

func sayReady() {
  say("ready")
  if fnBusy() { say("fn busy") }
}

func dropTap() {
  if let tap = eventTap {
    CGEvent.tapEnable(tap: tap, enable: false)
    CFMachPortInvalidate(tap)
  }
  eventTap = nil
}

if mayListen() && startTap() {
  sayReady()
} else {
  dropTap()
  // Asks once, for Accessibility: the one permission that both hears the key
  // and types the text (System Settings › Privacy & Security › Accessibility).
  let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
  _ = AXIsProcessTrustedWithOptions(options)
  say("error listen")
  // Tries again every 3 s, so granting the permission is enough.
  Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { timer in
    if mayListen() && startTap() {
      timer.invalidate()
      sayReady()
    } else {
      dropTap()
    }
  }
}
// Typing the text needs Accessibility: say so now (without asking), so the
// app can show it before the first dictation.
if !AXIsProcessTrusted() { say("need paste") }

DispatchQueue.global().async {
  while let line = readLine() {
    let text = line.trimmingCharacters(in: .whitespaces)
    if text == "quit" { break }
    DispatchQueue.main.async {
      if text == "paste" {
        paste()
      } else if text == "esc on" {
        escOn = true
      } else if text == "esc off" {
        escOn = false
      } else if text.hasPrefix("combo ") {
        let next = String(text.dropFirst(6))
        if ["fn", "right-option", "right-command"].contains(next) {
          combo = next
          active = false
          if fnBusy() { say("fn busy") }
        }
      }
    }
  }
  // The app is gone (stdin closed): so is this helper.
  exit(0)
}

RunLoop.main.run()
