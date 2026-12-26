//! Hupomnemata menu bar companion — the macOS shell (chunk 91).
//!
//! One tray icon, one frameless popover window. The web view (`menubar/src`)
//! owns everything the user reads; this file owns what only the shell can do:
//! the tray and its title, showing / hiding / placing / sizing the window,
//! opening the dashboard and quitting. The global hotkey (chunk 93) is
//! registered from the web view through `tauri-plugin-global-shortcut`; the
//! shell only places and shows the window for it (`show_popover`). The
//! pomodoro timer (chunk 94) lives in `pomodoro.rs`: it owns the countdown
//! and, with it, every write to the tray. Sound (chunk 95) lives in
//! `sound.rs`: Spotify on this Mac through `osascript`, on its own thread.
//! A stretching video is opened by `stretch.rs`, at an address it builds.
//! Meditation (chunk 96) lives in `meditation.rs`: the reminder clock, the
//! session and its overlay windows. Open at login (chunk 97) lives in
//! `login.rs`: one LaunchAgent plist. Saved sessions (chunk 98) live in
//! `sessions.rs`: the ledger of finished focus and breathing sessions, kept
//! until the web view has written each one. Site blocking (chunk 99) lives
//! in `blocker.rs`, the tab watcher, and its daily allowance (chunk 100) in
//! `allowance.rs`: today's count per block group, kept in `usage.tsv`. The
//! plist, the ledger and the usage file are the three files the shell
//! writes.
//!
//! Commands are named in `menubar/src/native.ts` — keep the two in step.

mod allowance;
mod appleevents;
mod blocker;
mod keychain;
mod login;
mod meditation;
mod pomodoro;
mod sessions;
mod sound;
mod stretch;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Rect, WebviewWindow,
    WindowEvent,
};

const TRAY_ID: &str = "main";
const WINDOW: &str = "main";

/// Popover width in points; the web view's card is the same width.
const WIDTH: f64 = 340.0;
const MIN_HEIGHT: f64 = 60.0;
/// Raised from 560 in chunk 95 (the Sound section, a focus session and six
/// Today rows come to 701 pt), and from 704 in chunk 96: a due meditation
/// reminder on top of that comes to 849 pt. `.mb-pop`'s `max-height` is the
/// same value.
const MAX_HEIGHT: f64 = 852.0;
/// Gap between the menu bar and the popover, in points.
const GAP: f64 = 4.0;
/// Keep the popover this far from a screen edge, in points.
const EDGE: f64 = 8.0;
/// The menu bar's height, in points — only for the no-tray-rect fallback.
const MENU_BAR: f64 = 24.0;

/// A click on the tray icon while the popover is open reaches us as a blur
/// (which hides it) followed by the click. Without this the click would
/// re-open what the blur just closed.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

#[derive(Default)]
struct Popover {
    hidden_by_blur_at: Mutex<Option<Instant>>,
    /// The tray icon's rect from the last click — the hotkey's fallback when
    /// the tray API gives none.
    last_tray_rect: Mutex<Option<Rect>>,
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(WINDOW)
}

pub(crate) fn hide(app: &AppHandle) {
    if let Some(w) = window(app) {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            let _ = app.emit("popover-hidden", ());
        }
    }
}

/// Put the window under the tray icon, centred on it, inside its screen.
fn place_under(w: &WebviewWindow, tray: &Rect) {
    // The tray rect arrives in physical pixels; scale 1.0 is the identity for
    // that case, and `monitor_from_point` then gives the real factor.
    let at: PhysicalPosition<f64> = tray.position.to_physical(1.0);
    let size = tray.size.to_physical::<f64>(1.0);
    let monitor = w.monitor_from_point(at.x, at.y).ok().flatten();
    let scale = monitor
        .as_ref()
        .map(|m| m.scale_factor())
        .or_else(|| w.scale_factor().ok())
        .unwrap_or(1.0);

    let width = WIDTH * scale;
    let mut x = at.x + size.width / 2.0 - width / 2.0;
    if let Some(m) = monitor.as_ref() {
        let left = m.position().x as f64 + EDGE * scale;
        let right = m.position().x as f64 + m.size().width as f64 - EDGE * scale - width;
        x = x.clamp(left, right.max(left));
    }
    let y = at.y + size.height + GAP * scale;
    let _ = w.set_position(PhysicalPosition::new(x.round(), y.round()));
}

fn show(app: &AppHandle, tray: &Rect) {
    if let Some(w) = window(app) {
        place_under(&w, tray);
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit("popover-shown", ());
    }
}

/// Drop the panel under the tray icon without taking focus (chunk 96, D6):
/// `show`'s placement with no `set_focus`. It never becomes the key window,
/// so the blur rule does not hide it and the keyboard stays where it was.
/// Already shown: nothing.
pub(crate) fn show_passive(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    if w.is_visible().unwrap_or(false) {
        return;
    }
    let Some(rect) = tray_rect(app, &w) else { return };
    place_under(&w, &rect);
    let _ = w.show();
    let _ = app.emit("popover-shown", ());
}

/// Hide a panel nobody clicked into. A focused one is left to the blur rule.
pub(crate) fn hide_unfocused(app: &AppHandle) {
    if let Some(w) = window(app) {
        if !w.is_focused().unwrap_or(false) {
            hide(app);
        }
    }
}

fn toggle(app: &AppHandle, tray: &Rect) {
    let Some(w) = window(app) else { return };
    if w.is_visible().unwrap_or(false) {
        hide(app);
        return;
    }
    let just_closed = app
        .state::<Popover>()
        .hidden_by_blur_at
        .lock()
        .ok()
        .and_then(|mut at| at.take())
        .is_some_and(|at| at.elapsed() < REOPEN_GUARD);
    if !just_closed {
        show(app, tray);
    }
}

/// Where the popover goes when no click says: the tray icon's rect, else the
/// last rect a click gave, else the top-right corner of the main display.
fn tray_rect(app: &AppHandle, w: &WebviewWindow) -> Option<Rect> {
    if let Some(rect) = app
        .tray_by_id(TRAY_ID)
        .and_then(|t| t.rect().ok().flatten())
    {
        return Some(rect);
    }
    if let Some(rect) = app
        .state::<Popover>()
        .last_tray_rect
        .lock()
        .ok()
        .and_then(|r| *r)
    {
        return Some(rect);
    }
    let m = w.primary_monitor().ok().flatten()?;
    let scale = m.scale_factor();
    let right = m.position().x as f64 + m.size().width as f64 - EDGE * scale;
    Some(Rect {
        position: PhysicalPosition::new(right, m.position().y as f64).into(),
        size: PhysicalSize::new(0.0, MENU_BAR * scale).into(),
    })
}

/// Show the popover under the tray icon without a click (the hotkey, D6).
/// Already shown: it only takes focus.
#[tauri::command]
fn show_popover(app: AppHandle) -> Result<(), String> {
    let w = window(&app).ok_or("no window")?;
    if w.is_visible().unwrap_or(false) {
        return w.set_focus().map_err(|e| e.to_string());
    }
    let rect = tray_rect(&app, &w).ok_or("no tray rect")?;
    show(&app, &rect);
    Ok(())
}

/// The idle tray title: the open Today count. Anything but a short number is
/// dropped — the web view is the only caller, but the bar is not its to fill.
/// Since chunk 94 this only stores it: the pomodoro loop writes the tray, and
/// shows the count when no phase is on.
#[tauri::command]
fn set_tray_title(app: AppHandle, title: String) {
    app.state::<pomodoro::Pomodoro>().set_idle_title(&title);
}

/// Size the window to the card's height, clamped.
#[tauri::command]
fn set_popover_height(app: AppHandle, height: f64) -> Result<(), String> {
    let w = window(&app).ok_or("no window")?;
    if !height.is_finite() {
        return Err("bad height".into());
    }
    w.set_size(LogicalSize::new(WIDTH, height.clamp(MIN_HEIGHT, MAX_HEIGHT)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hide_popover(app: AppHandle) {
    hide(&app);
}

#[tauri::command]
fn popover_is_shown(app: AppHandle) -> bool {
    window(&app)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

/// The server the web view is signed in to, as Open Hupomnemata may open it:
/// `https://…`, or `http://` on this Mac only (P6, D6).
fn server_url_ok(url: &str) -> bool {
    if url.len() > 2048 || !url.chars().all(|c| c.is_ascii_graphic()) {
        return false;
    }
    if let Some(rest) = url.strip_prefix("https://") {
        return !rest.is_empty() && !rest.starts_with('/');
    }
    for local in ["http://127.0.0.1", "http://localhost"] {
        if let Some(rest) = url.strip_prefix(local) {
            return rest.is_empty() || rest.starts_with(':') || rest.starts_with('/');
        }
    }
    false
}

/// Open the signed-in server in the default browser. The web view names
/// the URL; only an https URL or this Mac's own server is opened.
#[tauri::command]
fn open_dashboard(app: AppHandle, url: String) -> Result<(), String> {
    if !server_url_ok(&url) {
        return Err("bad server url".into());
    }
    hide(&app);
    std::process::Command::new("/usr/bin/open")
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

pub fn run() {
    // Sound (chunk 95): the one thread that runs `osascript`. Managed before
    // anything can change the timer, so no pomodoro edge is lost.
    let sound = sound::Sound::start().expect("error while starting the sound worker");

    tauri::Builder::default()
        // The OpenTodo API (Hupomnemata P6, D10): requests leave from Rust,
        // because the server's CORS list takes only http and https origins
        // and the popover's is tauri://localhost. Which URLs it may reach is
        // the popover's capability (`capabilities/default.json`).
        .plugin(tauri_plugin_http::init())
        .manage(Popover::default())
        .manage(pomodoro::Pomodoro::default())
        .manage(sound)
        .manage(meditation::Meditation::default())
        .manage(sessions::Sessions::default())
        .manage(blocker::Blocker::default())
        .invoke_handler(tauri::generate_handler![
            set_tray_title,
            set_popover_height,
            hide_popover,
            show_popover,
            popover_is_shown,
            open_dashboard,
            quit_app,
            pomodoro::pomodoro_state,
            pomodoro::pomodoro_configure,
            pomodoro::pomodoro_start,
            pomodoro::pomodoro_pause,
            pomodoro::pomodoro_resume,
            pomodoro::pomodoro_extend,
            pomodoro::pomodoro_skip,
            pomodoro::pomodoro_stop,
            sound::spotify_state,
            sound::spotify_play_pause,
            sound::spotify_pause,
            sound::spotify_next,
            sound::spotify_previous,
            sound::spotify_play_preset,
            sound::sound_configure,
            sound::open_automation_settings,
            stretch::stretch_open,
            meditation::meditation_state,
            meditation::meditation_configure,
            meditation::meditation_start,
            meditation::meditation_snooze,
            meditation::meditation_skip,
            meditation::meditation_end,
            login::login_item_state,
            login::login_item_set,
            sessions::sessions_pending,
            sessions::sessions_ack,
            sessions::sessions_clear,
            blocker::blocker_configure,
            blocker::blocker_state,
            blocker::blocker_check,
            blocker::blocker_dismiss_warning,
            keychain::keychain_get,
            keychain::keychain_set,
            keychain::keychain_clear
        ])
        .on_window_event(|w, event| {
            // Hidden on blur (D7).
            if let WindowEvent::Focused(false) = event {
                if w.label() == WINDOW && w.is_visible().unwrap_or(false) {
                    let app = w.app_handle();
                    if let Ok(mut at) = app.state::<Popover>().hidden_by_blur_at.lock() {
                        *at = Some(Instant::now());
                    }
                    hide(app);
                }
            }
        })
        .setup(|app| {
            // No Dock icon, no app switcher entry (D7). Info.plist's
            // LSUIElement covers launch; this covers `tauri dev`.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // The scratchpad hotkey (chunk 93). Bindings are registered from
            // the web view (`menubar/src/hotkeys.ts`), never chosen here.
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_global_shortcut::Builder::new().build())?;

            TrayIconBuilder::with_id(TRAY_ID)
                .icon(tauri::include_image!("icons/tray.png"))
                .icon_as_template(true)
                .tooltip("Hupomnemata")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        rect,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Ok(mut last) = app.state::<Popover>().last_tray_rect.lock() {
                            *last = Some(rect);
                        }
                        toggle(app, &rect);
                    }
                })
                .build(app)?;

            // Saved sessions (chunk 98): read the ledger a previous run left,
            // before either loop can end a session.
            if let Ok(dir) = app.path().app_data_dir() {
                app.state::<sessions::Sessions>().load(dir);
            }

            // The pomodoro timer (chunk 94): one thread, the only writer of
            // the tray's title and icon from here on.
            pomodoro::spawn_loop(app.handle().clone(), TRAY_ID)?;
            // Meditation (chunk 96): the reminder clock and the session.
            meditation::spawn_loop(app.handle().clone())?;
            // The daily allowance (chunk 100): read today's count a previous
            // run left, before the watcher can count or block.
            if let Ok(dir) = app.path().app_data_dir() {
                app.state::<blocker::Blocker>().load(dir);
            }
            // Site blocking (chunk 99): the tab watcher. Idle until a block
            // is active or an allowance is open.
            blocker::spawn_loop(app.handle().clone())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Hupomnemata menu bar app");
}

#[cfg(test)]
mod tests {
    use super::server_url_ok;

    #[test]
    fn server_urls() {
        assert!(server_url_ok("https://hupomnemata.fly.dev"));
        assert!(server_url_ok("https://hupomnemata.fly.dev/"));
        assert!(server_url_ok("http://127.0.0.1:8090"));
        assert!(server_url_ok("http://localhost:8080/"));
        assert!(server_url_ok("http://localhost"));
        assert!(!server_url_ok("http://hupomnemata.fly.dev"));
        assert!(!server_url_ok("http://localhost.evil.com"));
        assert!(!server_url_ok("http://127.0.0.1.evil.com"));
        assert!(!server_url_ok("file:///etc/passwd"));
        assert!(!server_url_ok("https://"));
        assert!(!server_url_ok("https://a b"));
        assert!(!server_url_ok("-a https://x"));
    }
}
