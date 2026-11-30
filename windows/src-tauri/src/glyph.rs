//! The tray icon: a rounded square that fills from the bottom as today's score rises.
//! Port of BlueBit/Support/MenuGlyph.swift. macOS tints a template image for its menu bar;
//! Windows doesn't, so the icon is drawn white for a dark taskbar and near-black for a light one.
//!
//! Drawn at the exact pixel size Windows uses for tray icons at the current scale (16 px at
//! 100%, 24 at 150%, 32 at 200%), with 4×4 supersampling for smooth edges.

/// RGBA pixels, row by row from the top, `size`×`size`.
pub fn render(size: u32, score: Option<f64>, color: [u8; 3]) -> Vec<u8> {
    let fraction = (score.unwrap_or(0.0) / 10.0).clamp(0.0, 1.0);
    let scale = size as f64 / 16.0;
    // Geometry in the Mac glyph's 16-point space, with y growing downwards.
    let outer = RoundRect { x0: 1.75, y0: 1.75, x1: 14.25, y1: 14.25, r: 3.6 };
    let stroke_half = 0.75;
    let fill_h = 8.0 * fraction;
    let inner = RoundRect { x0: 4.0, y0: 12.0 - fill_h, x1: 12.0, y1: 12.0, r: (fill_h / 2.0).min(1.6) };
    let draw_fill = fill_h > 0.2;

    const N: u32 = 4;
    let mut out = vec![0u8; (size * size * 4) as usize];
    for py in 0..size {
        for px in 0..size {
            let mut hits = 0u32;
            for sy in 0..N {
                for sx in 0..N {
                    let x = (px as f64 + (sx as f64 + 0.5) / N as f64) / scale;
                    let y = (py as f64 + (sy as f64 + 0.5) / N as f64) / scale;
                    let on_stroke = outer.distance(x, y).abs() <= stroke_half;
                    let in_fill = draw_fill && inner.distance(x, y) <= 0.0;
                    if on_stroke || in_fill {
                        hits += 1;
                    }
                }
            }
            if hits > 0 {
                let i = ((py * size + px) * 4) as usize;
                out[i] = color[0];
                out[i + 1] = color[1];
                out[i + 2] = color[2];
                out[i + 3] = ((hits * 255) / (N * N)) as u8;
            }
        }
    }
    out
}

/// The tray icon's pixel size for a display scale factor (1.0 = 100%).
pub fn size_for_scale(scale: f64) -> u32 {
    ((16.0 * scale).round() as u32).clamp(16, 64)
}

struct RoundRect {
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
    r: f64,
}

impl RoundRect {
    /// Signed distance from the shape's edge: negative inside, positive outside.
    fn distance(&self, x: f64, y: f64) -> f64 {
        let cx = (self.x0 + self.x1) / 2.0;
        let cy = (self.y0 + self.y1) / 2.0;
        let hx = (self.x1 - self.x0) / 2.0 - self.r;
        let hy = (self.y1 - self.y0) / 2.0 - self.r;
        let qx = (x - cx).abs() - hx;
        let qy = (y - cy).abs() - hy;
        let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
        let inside = qx.max(qy).min(0.0);
        outside + inside - self.r
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alpha(px: &[u8], size: u32, x: u32, y: u32) -> u8 {
        px[((y * size + x) * 4 + 3) as usize]
    }

    #[test]
    fn buffer_has_the_size_windows_expects() {
        for size in [16, 20, 24, 32] {
            assert_eq!(render(size, Some(5.0), [255, 255, 255]).len(), (size * size * 4) as usize);
        }
    }

    #[test]
    fn empty_score_draws_only_the_outline() {
        let px = render(32, None, [255, 255, 255]);
        assert_eq!(alpha(&px, 32, 16, 16), 0, "center is empty");
        assert!(alpha(&px, 32, 16, 4) > 200, "outline at the top");
        assert_eq!(alpha(&px, 32, 0, 0), 0, "corner outside the rounded square");
    }

    #[test]
    fn fills_from_the_bottom() {
        let half = render(32, Some(5.0), [0, 0, 0]);
        assert!(alpha(&half, 32, 16, 21) > 200, "lower half filled");
        assert_eq!(alpha(&half, 32, 16, 12), 0, "upper half empty");
        let full = render(32, Some(10.0), [0, 0, 0]);
        assert!(alpha(&full, 32, 16, 10) > 200, "a perfect day fills it");
    }

    #[test]
    fn uses_the_given_color() {
        let px = render(16, Some(10.0), [10, 20, 30]);
        let i = ((8 * 16 + 8) * 4) as usize;
        assert_eq!(&px[i..i + 3], &[10, 20, 30]);
    }

    #[test]
    fn sizes_follow_display_scale() {
        assert_eq!(size_for_scale(1.0), 16);
        assert_eq!(size_for_scale(1.25), 20);
        assert_eq!(size_for_scale(1.5), 24);
        assert_eq!(size_for_scale(2.0), 32);
        assert_eq!(size_for_scale(0.5), 16);
    }
}
