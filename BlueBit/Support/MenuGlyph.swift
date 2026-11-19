import AppKit

/// The menu bar icon: a rounded square that fills from the bottom as today's score rises.
/// Drawn as a template image so macOS tints it for light, dark and highlighted menu bars.
enum MenuGlyph {
    static func image(score: Double?) -> NSImage {
        let fraction = min(1, max(0, (score ?? 0) / 10))
        let image = NSImage(size: NSSize(width: 16, height: 16), flipped: false) { _ in
            NSColor.black.set()
            let outer = NSBezierPath(roundedRect: NSRect(x: 1.75, y: 1.75, width: 12.5, height: 12.5), xRadius: 3.6, yRadius: 3.6)
            outer.lineWidth = 1.5
            outer.stroke()
            let h = 8 * fraction
            if h > 0.2 {
                NSBezierPath(roundedRect: NSRect(x: 4, y: 4, width: 8, height: h), xRadius: min(1.6, h / 2), yRadius: min(1.6, h / 2)).fill()
            }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Blue Bit"
        return image
    }
}
