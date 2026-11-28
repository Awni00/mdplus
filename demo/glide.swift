// glide x y [ms]: moves the pointer smoothly (eased) from where it is to (x, y), in screen points.
import CoreGraphics
import Foundation
let a = CommandLine.arguments
let tx = Double(a[1])!, ty = Double(a[2])!, ms = a.count > 3 ? Double(a[3])! : 700
let p = CGEvent(source: nil)!.location
let steps = max(10, Int(ms / 12))
for i in 1...steps {
  let t = Double(i) / Double(steps), e = t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2
  let q = CGPoint(x: p.x + (tx - p.x) * e, y: p.y + (ty - p.y) * e)
  CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: q, mouseButton: .left)!.post(tap: .cghidEventTap)
  usleep(useconds_t(ms * 1000 / Double(steps)))
}
if a.count > 4 && a[4] == "click" {
  let q = CGPoint(x: tx, y: ty)
  CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: q, mouseButton: .left)!.post(tap: .cghidEventTap)
  usleep(70000)
  CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: q, mouseButton: .left)!.post(tap: .cghidEventTap)
}
