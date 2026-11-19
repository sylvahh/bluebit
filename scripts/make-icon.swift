// Renders Blue Bit's app icon (a blue rounded square holding the filling "bit") at 1024 px.
// Usage: swift scripts/make-icon.swift <output.png>
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon-1024.png"
let size = 1024.0
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size), bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

// macOS icon grid: 824 px body centered in 1024, with a soft drop shadow.
let body = NSRect(x: 100, y: 100, width: 824, height: 824)
let shape = NSBezierPath(roundedRect: body, xRadius: 185, yRadius: 185)
let shadow = NSShadow()
shadow.shadowColor = NSColor.black.withAlphaComponent(0.28)
shadow.shadowBlurRadius = 24
shadow.shadowOffset = NSSize(width: 0, height: -10)
NSGraphicsContext.saveGraphicsState()
shadow.set()
NSColor(srgbRed: 0.18, green: 0.38, blue: 0.9, alpha: 1).setFill()
shape.fill()
NSGraphicsContext.restoreGraphicsState()

// Gentle top-to-bottom light on the blue body (oklch 0.62 → 0.48, hue 259).
let gradient = NSGradient(starting: NSColor(srgbRed: 0.29, green: 0.5, blue: 0.98, alpha: 1),
                          ending: NSColor(srgbRed: 0.13, green: 0.3, blue: 0.82, alpha: 1))!
gradient.draw(in: shape, angle: -90)

// The bit: an outlined square that is two-thirds full.
NSColor.white.set()
let outline = NSBezierPath(roundedRect: NSRect(x: 297, y: 297, width: 430, height: 430), xRadius: 112, yRadius: 112)
outline.lineWidth = 48
outline.stroke()
NSBezierPath(roundedRect: NSRect(x: 382, y: 382, width: 260, height: 180), xRadius: 46, yRadius: 46).fill()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("wrote \(out)")
