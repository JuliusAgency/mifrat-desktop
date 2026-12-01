// micwatch: tells Mifrat which apps are using the microphone right now, so
// it can offer to transcribe a call the moment Zoom, Meet (in a browser),
// Teams, WhatsApp or FaceTime starts one. It reads Core Audio's list of audio
// processes (macOS 14+), which needs no permission and hears nothing: it
// only sees which processes have an input running.
//
// Output: one JSON line whenever the set changes, e.g.
//   {"apps":["us.zoom.xos"]}
// {"unsupported":true} on macOS before 14. Exits when stdin closes (the app
// that started it quit).
//
// Built by scripts/build-micwatch.sh on the macOS release runner.

import AppKit
import CoreAudio
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

// The parent closes our stdin when it quits: then so do we.
DispatchQueue.global().async {
  while readLine() != nil {}
  exit(0)
}

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(
    mSelector: selector,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
}

@available(macOS 14.0, *)
func processObjects() -> [AudioObjectID] {
  var addr = address(kAudioHardwarePropertyProcessObjectList)
  var size: UInt32 = 0
  let system = AudioObjectID(kAudioObjectSystemObject)
  guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr, size > 0
  else { return [] }
  var ids = [AudioObjectID](
    repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr
  else { return [] }
  return ids
}

@available(macOS 14.0, *)
func isRunningInput(_ id: AudioObjectID) -> Bool {
  var addr = address(kAudioProcessPropertyIsRunningInput)
  var value: UInt32 = 0
  var size = UInt32(MemoryLayout<UInt32>.size)
  return AudioObjectGetPropertyData(id, &addr, 0, nil, &size, &value) == noErr && value != 0
}

@available(macOS 14.0, *)
func bundleID(_ id: AudioObjectID) -> String {
  var addr = address(kAudioProcessPropertyBundleID)
  var value: Unmanaged<CFString>? = nil
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  if AudioObjectGetPropertyData(id, &addr, 0, nil, &size, &value) == noErr,
    let cf = value?.takeRetainedValue()
  {
    let found = cf as String
    if !found.isEmpty { return found }
  }
  // No bundle id (a helper process): the app that owns the process.
  var pidAddr = address(kAudioProcessPropertyPID)
  var pid: pid_t = 0
  var pidSize = UInt32(MemoryLayout<pid_t>.size)
  if AudioObjectGetPropertyData(id, &pidAddr, 0, nil, &pidSize, &pid) == noErr, pid > 0,
    let app = NSRunningApplication(processIdentifier: pid)
  {
    return app.bundleIdentifier ?? app.localizedName ?? ""
  }
  return ""
}

@available(macOS 14.0, *)
func watch() -> Never {
  var last = ""
  while true {
    let apps = Set(
      processObjects().filter(isRunningInput).map(bundleID).filter { !$0.isEmpty })
    let line: String
    if let data = try? JSONSerialization.data(withJSONObject: ["apps": apps.sorted()]),
      let text = String(data: data, encoding: .utf8)
    {
      line = text
    } else {
      line = "{\"apps\":[]}"
    }
    if line != last {
      print(line)
      last = line
    }
    Thread.sleep(forTimeInterval: 2)
  }
}

if #available(macOS 14.0, *) {
  watch()
} else {
  print("{\"unsupported\":true}")
  // Stay alive quietly so the app does not restart us in a loop.
  while true { sleep(3600) }
}
