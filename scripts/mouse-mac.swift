// Real mouse events for scripts/bubble-check.mjs (a Mac runner):
//   mouse "move 100 200;sleep 300;down;glide 100 50 20;up"
import CoreGraphics
import Foundation

var pos = CGPoint(x: 0, y: 0)
var held = false
func post(_ type: CGEventType) {
  guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: pos, mouseButton: .left) else { return }
  event.post(tap: .cghidEventTap)
}
let steps = CommandLine.arguments.dropFirst().joined(separator: " ").split(separator: ";")
for step in steps {
  let p = step.split(separator: " ").map(String.init)
  guard let name = p.first else { continue }
  switch name {
  case "move":
    pos = CGPoint(x: Double(p[1])!, y: Double(p[2])!)
    CGWarpMouseCursorPosition(pos)
    post(held ? .leftMouseDragged : .mouseMoved)
  case "glide":
    let from = pos
    let to = CGPoint(x: Double(p[1])!, y: Double(p[2])!)
    let n = Int(p[3])!
    for i in 1...n {
      let t = Double(i) / Double(n)
      pos = CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t)
      post(held ? .leftMouseDragged : .mouseMoved)
      usleep(15_000)
    }
  case "down":
    post(.leftMouseDown)
    held = true
  case "up":
    post(.leftMouseUp)
    held = false
  case "sleep":
    usleep(UInt32(p[1])! * 1000)
  default:
    break
  }
}
