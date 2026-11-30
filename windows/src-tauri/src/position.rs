//! Where the taskbar note opens: next to its tray icon, on whichever edge the taskbar sits,
//! kept inside the screen's work area (the part not covered by the taskbar). All values are
//! physical pixels, which is what Windows reports for the tray icon and monitors.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    fn right(&self) -> i32 {
        self.x + self.w
    }
    fn bottom(&self) -> i32 {
        self.y + self.h
    }
    fn center_x(&self) -> i32 {
        self.x + self.w / 2
    }
    fn center_y(&self) -> i32 {
        self.y + self.h / 2
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Edge {
    Bottom,
    Top,
    Left,
    Right,
}

/// Which screen edge the taskbar is on, judged by where the tray icon sits relative to the
/// work area. With an auto-hiding taskbar the icon may sit inside the work area; then the
/// nearest edge wins.
pub fn taskbar_edge(icon: Rect, work: Rect) -> Edge {
    let (cx, cy) = (icon.center_x(), icon.center_y());
    if cy >= work.bottom() {
        return Edge::Bottom;
    }
    if cy < work.y {
        return Edge::Top;
    }
    if cx < work.x {
        return Edge::Left;
    }
    if cx >= work.right() {
        return Edge::Right;
    }
    let distances = [
        (work.bottom() - cy, Edge::Bottom),
        (cy - work.y, Edge::Top),
        (cx - work.x, Edge::Left),
        (work.right() - cx, Edge::Right),
    ];
    distances.iter().min_by_key(|(d, _)| *d).map(|(_, e)| *e).unwrap_or(Edge::Bottom)
}

/// The top-left corner for a window of `w`×`h` opened from `icon`, `margin` away from the
/// taskbar and the screen edges.
pub fn place(icon: Rect, w: i32, h: i32, work: Rect, margin: i32) -> (i32, i32) {
    let clamp = |v: i32, lo: i32, hi: i32| if hi < lo { lo } else { v.clamp(lo, hi) };
    let min_x = work.x + margin;
    let max_x = work.right() - w - margin;
    let min_y = work.y + margin;
    let max_y = work.bottom() - h - margin;
    match taskbar_edge(icon, work) {
        Edge::Bottom => (clamp(icon.center_x() - w / 2, min_x, max_x), clamp(max_y, min_y, max_y)),
        Edge::Top => (clamp(icon.center_x() - w / 2, min_x, max_x), min_y),
        Edge::Left => (min_x, clamp(icon.center_y() - h / 2, min_y, max_y)),
        Edge::Right => (clamp(max_x, min_x, max_x), clamp(icon.center_y() - h / 2, min_y, max_y)),
    }
}

/// Without a tray icon position (it can't be read yet), open in the work area's corner where
/// the Windows notification area usually is.
pub fn place_in_corner(w: i32, h: i32, work: Rect, margin: i32) -> (i32, i32) {
    ((work.right() - w - margin).max(work.x), (work.bottom() - h - margin).max(work.y))
}

#[cfg(test)]
mod tests {
    use super::*;

    // A 1920×1080 screen at 100% with a 48 px taskbar at the bottom.
    const WORK_BOTTOM: Rect = Rect { x: 0, y: 0, w: 1920, h: 1032 };
    const ICON_BOTTOM: Rect = Rect { x: 1700, y: 1040, w: 32, h: 32 };

    #[test]
    fn bottom_taskbar_opens_above_the_icon() {
        let (x, y) = place(ICON_BOTTOM, 340, 500, WORK_BOTTOM, 12);
        assert_eq!(x, 1716 - 170);
        assert_eq!(y, 1032 - 500 - 12);
    }

    #[test]
    fn stays_inside_the_right_edge() {
        let icon = Rect { x: 1880, y: 1040, w: 32, h: 32 };
        let (x, _) = place(icon, 340, 500, WORK_BOTTOM, 12);
        assert_eq!(x, 1920 - 340 - 12);
    }

    #[test]
    fn top_taskbar_opens_below() {
        let work = Rect { x: 0, y: 48, w: 1920, h: 1032 };
        let icon = Rect { x: 1700, y: 8, w: 32, h: 32 };
        assert_eq!(taskbar_edge(icon, work), Edge::Top);
        let (_, y) = place(icon, 340, 500, work, 12);
        assert_eq!(y, 60);
    }

    #[test]
    fn side_taskbars() {
        let left_work = Rect { x: 62, y: 0, w: 1858, h: 1080 };
        let left_icon = Rect { x: 15, y: 900, w: 32, h: 32 };
        assert_eq!(taskbar_edge(left_icon, left_work), Edge::Left);
        // Centered on the icon would run off the bottom, so it is held 12 px above the edge.
        assert_eq!(place(left_icon, 340, 500, left_work, 12), (74, 1080 - 500 - 12));
        let high_icon = Rect { x: 15, y: 300, w: 32, h: 32 };
        assert_eq!(place(high_icon, 340, 500, left_work, 12), (74, 316 - 250));

        let right_work = Rect { x: 0, y: 0, w: 1858, h: 1080 };
        let right_icon = Rect { x: 1873, y: 1000, w: 32, h: 32 };
        assert_eq!(taskbar_edge(right_icon, right_work), Edge::Right);
        // Clamped so the bottom stays 12 px above the screen edge.
        assert_eq!(place(right_icon, 340, 500, right_work, 12), (1858 - 340 - 12, 1080 - 500 - 12));
    }

    #[test]
    fn second_monitor_with_negative_coordinates() {
        let work = Rect { x: -2560, y: 0, w: 2560, h: 1392 };
        let icon = Rect { x: -300, y: 1400, w: 40, h: 40 };
        let (x, y) = place(icon, 510, 700, work, 18);
        assert_eq!(x, -280 - 255);
        assert_eq!(y, 1392 - 700 - 18);
    }

    #[test]
    fn taller_than_the_screen_pins_to_the_top() {
        let (_, y) = place(ICON_BOTTOM, 340, 2000, WORK_BOTTOM, 12);
        assert_eq!(y, 12);
    }

    #[test]
    fn auto_hidden_taskbar_uses_the_nearest_edge() {
        let work = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        let icon = Rect { x: 1700, y: 1060, w: 16, h: 16 };
        assert_eq!(taskbar_edge(icon, work), Edge::Bottom);
    }

    #[test]
    fn corner_fallback() {
        assert_eq!(place_in_corner(340, 500, WORK_BOTTOM, 12), (1568, 520));
    }
}
