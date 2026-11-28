import AppKit
let W = 3420, H = 96
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: W, pixelsHigh: H, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(red: 0.11, green: 0.12, blue: 0.14, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: W, height: H).fill()
let labels = [("Source (VS Code)", ""), ("mdplus serve", ""), ("quarto preview", "")]
for (i, (t, sub)) in labels.enumerated() {
  let s = NSMutableAttributedString(string: t, attributes: [.font: NSFont.systemFont(ofSize: 40, weight: .semibold), .foregroundColor: NSColor.white])
  if !sub.isEmpty { s.append(NSAttributedString(string: "   " + sub, attributes: [.font: NSFont.systemFont(ofSize: 32, weight: .regular), .foregroundColor: NSColor(white: 0.7, alpha: 1)])) }
  let size = s.size(), colW = CGFloat(W) / 3
  s.draw(at: NSPoint(x: colW * CGFloat(i) + (colW - size.width) / 2, y: (CGFloat(H) - size.height) / 2))
  if i > 0 { NSColor(white: 0.3, alpha: 1).setFill(); NSRect(x: colW * CGFloat(i) - 1, y: 0, width: 2, height: CGFloat(H)).fill() }
}
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "labels.png"))
