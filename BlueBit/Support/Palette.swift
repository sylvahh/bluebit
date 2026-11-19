import AppKit
import BlueBitCore
import SwiftUI

/// A color in OKLCH. Values are copied from the design prototype's tokens
/// (design/prototype.html), which stays the single source for the palette.
struct OK {
    let l: Double, c: Double, h: Double, a: Double

    init(_ l: Double, _ c: Double, _ h: Double, _ a: Double = 1) {
        self.l = l; self.c = c; self.h = h; self.a = a
    }

    /// OKLCH → OKLab → linear sRGB → gamma-encoded sRGB, clamped to the sRGB gamut.
    var nsColor: NSColor {
        let hr = h * .pi / 180
        let A = c * cos(hr), B = c * sin(hr)
        let l_ = l + 0.3963377774 * A + 0.2158037573 * B
        let m_ = l - 0.1055613458 * A - 0.0638541728 * B
        let s_ = l - 0.0894841775 * A - 1.2914855480 * B
        let L = l_ * l_ * l_, M = m_ * m_ * m_, S = s_ * s_ * s_
        let r = 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S
        let g = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S
        let b = -0.0041960863 * L - 0.7034186147 * M + 1.7076147010 * S
        func encode(_ x: Double) -> Double {
            let v = x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1 / 2.4) - 0.055
            return min(1, max(0, v))
        }
        return NSColor(srgbRed: encode(r), green: encode(g), blue: encode(b), alpha: a)
    }
}

extension Color {
    /// A color that follows the system appearance.
    static func ok(_ light: OK, _ dark: OK) -> Color {
        let l = light.nsColor, d = dark.nsColor
        return Color(nsColor: NSColor(name: nil) { appearance in
            appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? d : l
        })
    }

    static func ok(_ both: OK) -> Color { Color(nsColor: both.nsColor) }
}

/// Blue Bit's palette. Restrained: tinted neutrals plus one blue, used for done, selected and score.
enum P {
    static let window = Color.ok(OK(1, 0, 0), OK(0.205, 0.006, 258))
    static let ink = Color.ok(OK(0.22, 0.012, 258), OK(0.95, 0.004, 258))
    static let ink2 = Color.ok(OK(0.47, 0.012, 258), OK(0.74, 0.01, 258))
    static let line = Color.ok(OK(0.915, 0.005, 258), OK(0.3, 0.008, 258))
    static let hover = Color.ok(OK(0.45, 0.03, 258, 0.07), OK(0.9, 0.02, 258, 0.07))
    static let blue = Color.ok(OK(0.54, 0.2, 259), OK(0.68, 0.16, 256))
    static let onBlue = Color.ok(OK(1, 0, 0), OK(0.16, 0.03, 260))
    static let tipBg = Color.ok(OK(0.24, 0.012, 258), OK(0.93, 0.005, 258))
    static let tipInk = Color.ok(OK(0.98, 0.003, 258), OK(0.2, 0.01, 258))

    /// The muted week column: one color that never changes with the score.
    static let wk = Color.ok(OK(0.94, 0.004, 258), OK(0.245, 0.005, 258))
    static let wkInk = Color.ok(OK(0.47, 0.012, 258), OK(0.72, 0.01, 258))

    /// The day sheet: the app's own surface, ruled.
    static let paper = Color.ok(OK(0.995, 0.002, 258), OK(0.235, 0.007, 258))
    static let paperRule = Color.ok(OK(0.87, 0.007, 258), OK(0.36, 0.008, 258))
    static let paperInk = Color.ok(OK(0.22, 0.012, 258), OK(0.95, 0.004, 258))
    static let paperInk2 = Color.ok(OK(0.47, 0.012, 258), OK(0.74, 0.01, 258))
    static let paperHover = Color.ok(OK(0.45, 0.03, 258, 0.06), OK(0.9, 0.02, 258, 0.07))

    /// Heatmap: 0 = no tasks, 1…5 = rising score (5 = a perfect 10).
    static let heat: [Color] = [
        .ok(OK(0.955, 0.004, 258), OK(0.255, 0.007, 258)),
        .ok(OK(0.925, 0.035, 256), OK(0.31, 0.045, 258)),
        .ok(OK(0.86, 0.07, 256), OK(0.39, 0.085, 258)),
        .ok(OK(0.76, 0.11, 257), OK(0.49, 0.12, 258)),
        .ok(OK(0.6, 0.17, 259), OK(0.62, 0.15, 256)),
        .ok(OK(0.45, 0.18, 261), OK(0.76, 0.13, 252)),
    ]

    /// Readable text on a heatmap step.
    static func heatInk(_ bin: Int) -> Color {
        switch bin {
        case 0: return ink2
        case 1...3: return ink
        default: return onBlue
        }
    }

    /// Month grades: A–C on the blue scale, D yellow, F red.
    static func grade(_ g: Grade) -> (fill: Color, ink: Color) {
        switch g {
        case .A: return (heat[5], onBlue)
        case .B: return (heat[4], onBlue)
        case .C: return (heat[3], ink)
        case .D: return (.ok(OK(0.84, 0.15, 92)), .ok(OK(0.22, 0.03, 92)))
        case .F: return (.ok(OK(0.57, 0.2, 27)), .ok(OK(1, 0, 0)))
        }
    }
}

