//! Blue Bit for Windows: the app process. It owns the data file, the tray icon, and the two
//! windows (the taskbar note "panel" and the "main" window), which are web views running the
//! same TypeScript rules as each other (src/). See src/store/sync.ts for how they stay in step.

mod autostart;
mod glyph;
mod position;
mod schema;
mod store;

use chrono::{Datelike, Timelike};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewWindow, WindowEvent};

/// Debug builds log what the windows do (show, hide, focus), to trace focus problems.
macro_rules! dlog {
    ($($arg:tt)*) => { if cfg!(debug_assertions) { eprintln!("[blue-bit] {}", format!($($arg)*)); } };
}

const MAIN: &str = "main";
const PANEL: &str = "panel";
const TRAY_ID: &str = "blue-bit";
/// The note's width and its gap from the taskbar and screen edges, in logical pixels.
const PANEL_WIDTH: f64 = 340.0;
const PANEL_MARGIN: f64 = 12.0;
/// Clicking the tray icon while the note is open first takes focus from the note (which hides
/// it) and then delivers the click. A click this soon after a hide is that same click, and
/// must not reopen the note. https://github.com/tauri-apps/tauri/issues/8869
const REOPEN_GUARD: Duration = Duration::from_millis(400);
/// How long after a double-click the tray icon ignores the button release that ends it.
const DOUBLE_CLICK_TAIL: Duration = Duration::from_millis(600);
/// How often the tray icon re-checks the date, score, taskbar theme and display scale.
const TRAY_TICK: Duration = Duration::from_secs(15);

struct AppState {
    store: Mutex<store::Store>,
    ui: Mutex<Ui>,
}

struct Ui {
    /// The note's content height in logical pixels, as last measured by the note itself.
    panel_height: f64,
    /// The tray icon's last known position (physical pixels).
    tray_rect: Option<position::Rect>,
    panel_hidden_at: Option<Instant>,
    /// After a double-click on the tray icon, the button release that follows is ignored.
    ignore_clicks_until: Option<Instant>,
    /// --seed-demo: the main window fills the demo file on its first load.
    seed_pending: bool,
    /// Show the main window once its page has drawn (every launch except sign-in).
    show_main_when_ready: bool,
    /// What the tray icon currently shows, to skip redrawing an identical icon.
    tray_key: Option<(u32, i64, [u8; 3])>,
    /// --show-panel (screenshots and smoke tests): keep the note open when it loses focus.
    /// Without a click, the system may not let a background app keep focus.
    pin_panel: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadResult {
    json: String,
    revision: u64,
    problem: Option<String>,
    path: String,
    seed_demo: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommitResult {
    ok: bool,
    revision: u64,
    json: Option<String>,
    save_error: Option<String>,
}

#[derive(Serialize, Clone)]
struct DataChanged {
    json: String,
    revision: u64,
}

#[derive(Serialize, Clone)]
struct Navigate {
    section: String,
    day: Option<String>,
}

// MARK: Commands (called by the windows; see src/store/tauriBackend.ts)

#[tauri::command]
fn load(window: WebviewWindow, state: tauri::State<'_, AppState>) -> LoadResult {
    let is_main = window.label() == MAIN;
    let mut store = state.store.lock().unwrap();
    let seed_demo = is_main && std::mem::take(&mut state.ui.lock().unwrap().seed_pending);
    LoadResult {
        json: store.json(),
        revision: store.revision,
        // Shown once, by the main window.
        problem: if is_main { store.load_problem.take() } else { None },
        path: store.path.display().to_string(),
        seed_demo,
    }
}

#[tauri::command]
fn commit(app: AppHandle, window: WebviewWindow, state: tauri::State<'_, AppState>, json: String, base: u64) -> Result<CommitResult, String> {
    let result = state.store.lock().unwrap().commit(&json, base)?;
    Ok(match result {
        store::Commit::Saved { revision, changed, save_error } => {
            if changed {
                let event = DataChanged { json, revision };
                for label in [MAIN, PANEL] {
                    if label != window.label() {
                        let _ = app.emit_to(EventTarget::webview_window(label), "data-changed", event.clone());
                    }
                }
                refresh_tray(&app);
            }
            CommitResult { ok: true, revision, json: None, save_error }
        }
        store::Commit::Conflict { revision, json } => CommitResult { ok: false, revision, json: Some(json), save_error: None },
    })
}

#[tauri::command]
fn panel_resize(app: AppHandle, state: tauri::State<'_, AppState>, height: f64) {
    if !height.is_finite() {
        return;
    }
    let height = height.clamp(120.0, 4000.0);
    {
        let mut ui = state.ui.lock().unwrap();
        if (ui.panel_height - height).abs() < 0.5 {
            return;
        }
        ui.panel_height = height;
    }
    if let Some(panel) = app.get_webview_window(PANEL) {
        place_panel(&app, &panel);
    }
}

#[tauri::command]
fn hide_panel(app: AppHandle) {
    hide_panel_now(&app);
}

#[tauri::command]
fn open_main(app: AppHandle, section: String, day: Option<String>) {
    hide_panel_now(&app);
    show_main(&app, Some(Navigate { section, day }));
}

/// The main window's page has drawn; show it now if this launch should.
#[tauri::command]
fn main_ready(app: AppHandle, state: tauri::State<'_, AppState>) {
    let show = std::mem::take(&mut state.ui.lock().unwrap().show_main_when_ready);
    if show {
        show_main(&app, None);
    }
}

#[tauri::command]
fn reveal_data_file(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = state.store.lock().unwrap().path.clone();
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart() -> Result<bool, String> {
    autostart::is_enabled()
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<bool, String> {
    autostart::set(enabled)
}

// MARK: Windows

fn show_main(app: &AppHandle, nav: Option<Navigate>) {
    if let Some(w) = app.get_webview_window(MAIN) {
        // set_focus does nothing for a hidden or minimized window, so show it first.
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if let Some(nav) = nav {
            let _ = app.emit_to(EventTarget::webview_window(MAIN), "navigate", nav);
        }
    }
}

fn hide_panel_now(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL) else { return };
    if !panel.is_visible().unwrap_or(false) {
        return;
    }
    let _ = panel.hide();
    dlog!("panel hidden");
    app.state::<AppState>().ui.lock().unwrap().panel_hidden_at = Some(Instant::now());
    let _ = app.emit_to(EventTarget::webview_window(PANEL), "panel-hidden", ());
}

fn toggle_panel(app: &AppHandle, icon: Option<position::Rect>) {
    let Some(panel) = app.get_webview_window(PANEL) else { return };
    if panel.is_visible().unwrap_or(false) {
        hide_panel_now(app);
        return;
    }
    {
        let state = app.state::<AppState>();
        let mut ui = state.ui.lock().unwrap();
        if ui.panel_hidden_at.is_some_and(|t| t.elapsed() < REOPEN_GUARD) {
            return;
        }
        if icon.is_some() {
            ui.tray_rect = icon;
        }
    }
    show_panel(app, &panel);
}

fn show_panel(app: &AppHandle, panel: &WebviewWindow) {
    place_panel(app, panel);
    let shown = panel.show();
    let focused = panel.set_focus();
    dlog!("panel shown: show {:?}, focus {:?}", shown.is_ok(), focused.is_ok());
    let _ = app.emit_to(EventTarget::webview_window(PANEL), "panel-shown", ());
}

/// Sizes the note to its content and puts it next to the tray icon (or in the corner where
/// the icon usually is, before its position is known).
fn place_panel(app: &AppHandle, panel: &WebviewWindow) {
    let (icon, height) = {
        let state = app.state::<AppState>();
        let ui = state.ui.lock().unwrap();
        (ui.tray_rect, ui.panel_height)
    };
    let monitor = icon
        .and_then(|r| app.monitor_from_point((r.x + r.w / 2) as f64, (r.y + r.h / 2) as f64).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let wa = monitor.work_area();
    let work = position::Rect { x: wa.position.x, y: wa.position.y, w: wa.size.width as i32, h: wa.size.height as i32 };
    let margin = (PANEL_MARGIN * scale).round() as i32;
    let w = (PANEL_WIDTH * scale).round() as i32;
    let h = ((height * scale).round() as i32).min(work.h - 2 * margin).max(1);
    let (x, y) = match icon {
        Some(r) => position::place(r, w, h, work, margin),
        None => position::place_in_corner(w, h, work, margin),
    };
    // Move first (crossing to a screen with another scale can resize the window), then size,
    // then move again so the bottom edge lands exactly above the taskbar.
    let _ = panel.set_position(PhysicalPosition::new(x, y));
    let _ = panel.set_size(PhysicalSize::new(w as u32, h as u32));
    let _ = panel.set_position(PhysicalPosition::new(x, y));
}

// MARK: Tray icon

fn icon_rect(rect: &tauri::Rect) -> position::Rect {
    // Windows reports the tray icon in physical pixels; the scale factor is then ignored.
    let p = rect.position.to_physical::<i32>(1.0);
    let s = rect.size.to_physical::<u32>(1.0);
    position::Rect { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Blue Bit", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Blue Bit", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let items: [&dyn tauri::menu::IsMenuItem<tauri::Wry>; 3] = [&open, &separator, &quit];
    let menu = Menu::with_items(app, &items)?;
    let first = glyph::render(16, None, taskbar_ink());
    let builder = TrayIconBuilder::with_id(TRAY_ID)
        .icon(Image::new_owned(first, 16, 16))
        .tooltip("Blue Bit")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app, None),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } => {
                    let ignored = {
                        let state = app.state::<AppState>();
                        let ui = state.ui.lock().unwrap();
                        ui.ignore_clicks_until.is_some_and(|t| Instant::now() < t)
                    };
                    if !ignored {
                        toggle_panel(app, Some(icon_rect(&rect)));
                    }
                }
                // Windows sends Up, DoubleClick, Up for a double-click. The first Up opened the
                // note; a double-click means "open the app", the Windows convention.
                TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => {
                    {
                        let state = app.state::<AppState>();
                        state.ui.lock().unwrap().ignore_clicks_until = Some(Instant::now() + DOUBLE_CLICK_TAIL);
                    }
                    hide_panel_now(app);
                    show_main(app, None);
                }
                _ => {}
            }
        });
    #[cfg(target_os = "macos")]
    let builder = builder.icon_as_template(true);
    builder.build(app)?;
    Ok(())
}

/// The glyph color: white on a dark taskbar, near-black on a light one.
fn taskbar_ink() -> [u8; 3] {
    #[cfg(windows)]
    {
        let light = windows_registry::CURRENT_USER
            .open(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
            .and_then(|k| k.get_u32("SystemUsesLightTheme"))
            .map(|v| v != 0)
            .unwrap_or(false); // Windows 11's default taskbar is dark
        if light { [28, 28, 28] } else { [255, 255, 255] }
    }
    #[cfg(not(windows))]
    {
        [0, 0, 0] // macOS development: a template image the menu bar tints itself
    }
}

/// Redraws the tray icon if today's score, the taskbar theme or the display scale changed.
fn refresh_tray(app: &AppHandle) {
    let state = app.state::<AppState>();
    let score = {
        let store = state.store.lock().unwrap();
        let data = store.data();
        let now = chrono::Local::now();
        let today = schema::logical_today(now.year(), now.month(), now.day(), now.hour(), data.day_end_hour);
        data.score(&today)
    };
    let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0);
    let size = glyph::size_for_scale(scale);
    let ink = taskbar_ink();
    let key = (size, score.map(|s| (s * 10.0).round() as i64).unwrap_or(-1), ink);
    {
        let mut ui = state.ui.lock().unwrap();
        if ui.tray_key == Some(key) {
            return;
        }
        ui.tray_key = Some(key);
    }
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let tooltip = match score {
        Some(s) if s == 10.0 => "Blue Bit · today 10 of 10".to_string(),
        Some(s) => format!("Blue Bit · today {s:.1} of 10"),
        None => "Blue Bit · nothing planned today".to_string(),
    };
    let _ = tray.set_icon(Some(Image::new_owned(glyph::render(size, score, ink), size, size)));
    let _ = tray.set_tooltip(Some(tooltip));
    #[cfg(target_os = "macos")]
    let _ = tray.set_icon_as_template(true);
}

// MARK: Startup

/// The main window opens at 1160×780 like the Mac app, but many Windows laptops have less room
/// (1920×1080 at 150% scaling leaves about 1280×670). Shrink it to fit the screen it opens on.
fn fit_main_window(app: &AppHandle) {
    let Some(main) = app.get_webview_window(MAIN) else { return };
    let Some(monitor) = main.current_monitor().ok().flatten().or_else(|| app.primary_monitor().ok().flatten()) else { return };
    let scale = monitor.scale_factor();
    let wa = monitor.work_area();
    let room_w = wa.size.width as f64 / scale * 0.94;
    let room_h = wa.size.height as f64 / scale * 0.94;
    if room_w >= 1160.0 && room_h >= 780.0 {
        return;
    }
    let w = 1160f64.min(room_w).max(900.0);
    let h = 780f64.min(room_h).max(560.0);
    let _ = main.set_size(tauri::LogicalSize::new(w, h));
    let _ = main.center();
}

/// %APPDATA%\Blue Bit on Windows. Development builds on a Mac use their own folder, so they
/// can never touch the Mac app's real data in ~/Library/Application Support/Blue Bit.
fn data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    let base = app.path().data_dir()?;
    Ok(base.join(if cfg!(windows) { "Blue Bit" } else { "Blue Bit Windows Dev" }))
}

pub fn run() {
    tauri::Builder::default()
        // Must come first: a second launch hands over to the running copy and quits.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show_main(app, None)))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let has = |flag: &str| args.iter().any(|a| a == flag);
            let at_sign_in = has(autostart::ARG);
            let seed_demo = has("--seed-demo");

            let dir = data_dir(app.handle())?;
            let path = dir.join(if seed_demo { "data-demo.json" } else { "data.json" });
            if seed_demo {
                let _ = std::fs::remove_file(&path); // the demo is rebuilt on every launch
            }
            let stamp = chrono::Utc::now().format("%Y-%m-%dT%H-%M-%SZ").to_string();
            let store = store::Store::open(path, &stamp);
            // A problem with the saved file is explained in the main window, so it opens even
            // at sign-in (when it would otherwise stay in the taskbar corner).
            let has_problem = store.load_problem.is_some();
            if !store.path.exists() {
                if let Err(e) = store.save() {
                    eprintln!("Blue Bit: couldn't create {}: {e}", store.path.display());
                }
            }
            app.manage(AppState {
                store: Mutex::new(store),
                ui: Mutex::new(Ui {
                    panel_height: 420.0,
                    tray_rect: None,
                    panel_hidden_at: None,
                    ignore_clicks_until: None,
                    seed_pending: seed_demo,
                    // --show-panel is for screenshots: the main window would take focus and
                    // the note hides when it loses focus.
                    show_main_when_ready: (!at_sign_in || has_problem) && !has("--show-panel"),
                    tray_key: None,
                    pin_panel: has("--show-panel"),
                }),
            });

            build_tray(app.handle())?;
            fit_main_window(app.handle());

            // The periodic redraw runs on the main thread, like the redraw after each save
            // (commands run there), so an older score can never be drawn over a newer one.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                let h = handle.clone();
                let _ = handle.run_on_main_thread(move || refresh_tray(&h));
                std::thread::sleep(TRAY_TICK);
            });

            // If the main window's page never reports in, show the window anyway.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                // (The flag is cleared by main_ready, or false from the start at sign-in.)
                std::thread::sleep(Duration::from_secs(5));
                let late = std::mem::take(&mut handle.state::<AppState>().ui.lock().unwrap().show_main_when_ready);
                if late {
                    let h = handle.clone();
                    let _ = handle.run_on_main_thread(move || show_main(&h, None));
                }
            });

            // For screenshots and smoke tests: open the note shortly after launch.
            if has("--show-panel") {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(2500));
                    let h = handle.clone();
                    let _ = handle.run_on_main_thread(move || {
                        let rect = h.tray_by_id(TRAY_ID).and_then(|t| t.rect().ok().flatten()).map(|r| icon_rect(&r));
                        h.state::<AppState>().ui.lock().unwrap().tray_rect = rect;
                        if let Some(panel) = h.get_webview_window(PANEL) {
                            show_panel(&h, &panel);
                        }
                    });
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            // Closing the main window hides it; Blue Bit keeps running in the taskbar corner.
            (MAIN, WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }
            (PANEL, WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                hide_panel_now(window.app_handle());
            }
            // Clicking anywhere outside the note puts it away, like the Mac menu bar note.
            (PANEL, WindowEvent::Focused(focused)) => {
                dlog!("panel focused: {focused}");
                let pinned = window.app_handle().state::<AppState>().ui.lock().unwrap().pin_panel;
                if !focused && !pinned {
                    hide_panel_now(window.app_handle());
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            load,
            commit,
            panel_resize,
            hide_panel,
            open_main,
            main_ready,
            reveal_data_file,
            get_autostart,
            set_autostart
        ])
        .build(tauri::generate_context!())
        .expect("Blue Bit couldn't start")
        .run(|_app, event| {
            // Windows are hidden, never destroyed, so this only fires on Quit (code is set),
            // which must go through. Keep the app alive in any other case.
            if let RunEvent::ExitRequested { code, api, .. } = &event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
