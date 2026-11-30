// Renders Blue Bit's Windows app icon at 1024 px: the Mac icon's blue rounded square and
// filling "bit", drawn larger because Windows icons don't use the macOS padding grid.
// Usage: swift scripts/make-icon.swift src-tauri/app-icon.png && npx tauri icon src-tauri/app-icon.png
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "app-icon.png"
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

// Body: 960 px with a little room so small sizes keep their rounded corners.
let body = NSRect(x: 32, y: 32, width: 960, height: 960)
let shape = NSBezierPath(roundedRect: body, xRadius: 210, yRadius: 210)
NSColor(srgbRed: 0.18, green: 0.38, blue: 0.9, alpha: 1).setFill()
shape.fill()
let gradient = NSGradient(starting: NSColor(srgbRed: 0.29, green: 0.5, blue: 0.98, alpha: 1),
                          ending: NSColor(srgbRed: 0.13, green: 0.3, blue: 0.82, alpha: 1))!
gradient.draw(in: shape, angle: -90)

// The bit, scaled from the Mac icon (824 → 960 body): an outlined square two-thirds full.
let k = 960.0 / 824.0
func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> NSRect {
    NSRect(x: 512 + (x - 512) * k, y: 512 + (y - 512) * k, width: w * k, height: h * k)
}
NSColor.white.set()
let outline = NSBezierPath(roundedRect: r(297, 297, 430, 430), xRadius: 112 * k, yRadius: 112 * k)
outline.lineWidth = 56
outline.stroke()
NSBezierPath(roundedRect: r(382, 382, 260, 180), xRadius: 46 * k, yRadius: 46 * k).fill()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("wrote \(out)")
