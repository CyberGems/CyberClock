mod dev_tray_badge;
mod github_star;
mod github_star_cli;
use chrono::{Datelike, TimeZone};
use chrono::{Local, Timelike};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;

use log::{info, warn};

// ─────────────────────────────────────────────────────────────
// Test WebView2 arguments
// ─────────────────────────────────────────────────────────────

/// wry's own default WebView2 arguments.
///
/// `additional_browser_args` replaces them instead of appending, so the test
/// hook has to restore them before adding its own flags.
const WRY_WEBVIEW2_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Extra WebView2 arguments for a test run, from `CYBERCLOCK_TEST_WEBVIEW2_ARGS`.
///
/// WebView2 reads `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` on its own, but a
/// hosted GitHub runner starts the browser without the debugging port even
/// though the variable reaches this process (see `.github/workflows/tray-rows.yml`).
/// Passing the flags through the builder is the same core API, so the debug
/// build accepts them here as an explicit opt-in. Release builds ignore the
/// variable entirely.
#[cfg(debug_assertions)]
fn webview2_browser_args_override() -> Option<String> {
    let value = std::env::var_os("CYBERCLOCK_TEST_WEBVIEW2_ARGS")?;
    let text = value.to_string_lossy();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(format!("{WRY_WEBVIEW2_DEFAULT_ARGS} {trimmed}"))
}

/// Applies the test WebView2 arguments to any webview window builder.
///
/// WebView2 requires every webview of one browser profile to use the same
/// browser arguments: a window created with a different set fails with
/// `ERROR_INVALID_STATE` (0x8007139F). Applying the override to the main
/// window alone would make the mini clock, the tray menu and the floating
/// widgets unopenable, so every creation site routes through this helper.
pub type TestWebviewBuilder<'a, M> = tauri::WebviewWindowBuilder<'a, tauri::Wry, M>;

fn apply_test_webview2_args<M>(builder: TestWebviewBuilder<'_, M>) -> TestWebviewBuilder<'_, M>
where
    M: tauri::Manager<tauri::Wry>,
{
    #[cfg(debug_assertions)]
    if let Some(args) = webview2_browser_args_override() {
        return builder.additional_browser_args(&args);
    }
    builder
}

mod settings;
#[cfg(windows)]
mod speech;
mod time_sync;
mod updater;

use settings::{
    get_settings as load_settings, init_settings_store, persist, storage_dir,
    update as update_settings, MiniMonitorPosition,
};
pub use settings::{
    AlarmSettings, AppSettings, CustomAlarm, RelaxSchedulerSettings, SavedFloatWidget,
    SettingsStore,
};
use updater::{
    cancel_update_download, check_for_updates, dismiss_update_notice, download_update,
    get_app_version, get_update_status, init_updater, install_update, is_msstore, is_portable,
    pending_update_version, reveal_update_notice, set_auto_update, UpdaterState,
};

// ─────────────────────────────────────────────────────────────
// Alarm State
// ─────────────────────────────────────────────────────────────

#[derive(Default)]
pub struct AlarmState {
    pub last_quarter_hour: Mutex<Option<(u32, u32)>>, // (hour, minute)
    pub last_half_hour: Mutex<Option<(u32, u32)>>,    // (hour, minute)
    pub last_full_hour: Mutex<Option<u32>>,           // hour
    pub last_voice_announcement: Mutex<Option<i64>>,  // Unix minute
    pub relax_next_run: Mutex<Option<chrono::DateTime<Local>>>,
    // Runtime-only snooze times keyed by alarm id. Snoozes intentionally
    // reset when the app exits; the alarm definition itself remains intact.
    pub snoozed_alarms: Mutex<HashMap<String, i64>>,
    active_alarm: Mutex<Option<serde_json::Value>>,
    // Live relax playback state, reported by whichever window is engaged
    // (main relax view or the float relax widget) so the tray can show
    // what's playing without touching the audio engine itself.
    pub relax_playing: Mutex<Option<String>>, // track id, or None
    // Window that reported the playing track ("main" or "float-relax-1");
    // the tray toggle routes to it. None when nothing is playing.
    pub relax_playing_source: Mutex<Option<String>>,
    // Whether the reported playback is paused; the tray shows "resume"
    // instead of "pause" while it is.
    pub relax_paused: Mutex<bool>,
}

/// Lock a mutex without panicking on poison: if another thread
/// panicked while holding it, recover the inner value and keep
/// working instead of killing this thread too.
fn lock_or_recover<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ─────────────────────────────────────────────────────────────
// Active-window broadcast
// ─────────────────────────────────────────────────────────────
// WebView2 on Windows does not reliably expose visibility/focus to the
// page (document.hidden / document.hasFocus() / native isFocused() all
// keep reporting a window hidden via .hide() as visible+focused). That
// left the main window's analog-clock rAF loop painting off-screen while
// in mini mode. The backend is the only component that knows for certain
// which window is active, so it broadcasts that here. Frontends gate their
// render loops on this signal. `label` is "main", "mini" or "none".
fn broadcast_active_window(app: &AppHandle, label: &str) {
    let _ = app.emit("cc:active-window", label);
}

/// The window that should receive user-facing one-shot events
/// (alarm chimes, relax triggers): the visible window of the
/// current mode, else the visible window of the other mode.
/// Routing these to the active window instead of broadcasting
/// app-wide fixes the double chime — previously both main and
/// mini listened on `alarm:chime` and each played the sound in
/// its own AudioContext.
fn active_event_target(app: &AppHandle) -> Option<String> {
    let settings = load_settings(app);
    let target = if settings.window_mode == "full" {
        "main"
    } else {
        "mini"
    };
    if let Some(win) = app.get_webview_window(target) {
        if win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false) {
            return Some(target.to_string());
        }
    }
    Some(target.to_string())
}

/// A due alarm stays reachable for this long after its minute starts.
/// The scheduler sleeps in chunks, so requiring the exact second `:00`
/// made every alarm miss its window.
const ALARM_GRACE_SECS: i64 = 90;

fn occurrence_is_pending(scheduled: chrono::DateTime<Local>, now: chrono::DateTime<Local>) -> bool {
    now.signed_duration_since(scheduled).num_seconds() <= ALARM_GRACE_SECS
}

fn emit_to_active(app: &AppHandle, event: &str, payload: serde_json::Value) {
    match active_event_target(app) {
        Some(label) => {
            let _ = app.emit_to(label.as_str(), event, payload);
        }
        None => {
            // Hidden webviews still play audio. An app-wide emit would
            // make main and mini announce the same chime. One window is enough.
            let label =
                if load_settings(app).window_mode == "full" && MAIN_READY.load(Ordering::Acquire) {
                    "main"
                } else {
                    "mini"
                };
            let _ = app.emit_to(label, event, payload);
        }
    }
}

/// The visible window plays the sound. The other window still shows the
/// notice, marked silent, so opening it later does not replay the chime.
fn emit_alarm_chime(app: &AppHandle, payload: serde_json::Value) {
    let settings = load_settings(app);
    let is_custom_alarm = payload.get("type").and_then(|v| v.as_str()) == Some("custom");

    // If an alarm fires, make sure the target window for the current mode is restored/visible
    if is_custom_alarm {
        *lock_or_recover(&app.state::<AlarmState>().active_alarm) = Some(payload.clone());
        if settings.window_mode == "full" {
            if let Some(main) = app.get_webview_window("main") {
                let hidden =
                    !main.is_visible().unwrap_or(false) || main.is_minimized().unwrap_or(false);
                if hidden {
                    place_full_clock(&main, &settings);
                }
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
                refresh_taskbar_tab(&main);
                broadcast_active_window(app, "main");
            }
        } else if let Some(mini) = app.get_webview_window("mini") {
            let _ = mini.unminimize();
            let _ = mini.show();
            let _ = mini.set_focus();
            refresh_taskbar_tab(&mini);
            broadcast_active_window(app, "mini");
        }
    }

    let active = active_event_target(app);
    let audible = active.as_deref().unwrap_or(
        if settings.window_mode == "full" && MAIN_READY.load(Ordering::Acquire) {
            "main"
        } else {
            "mini"
        },
    );
    for label in ["main", "mini"] {
        if app.get_webview_window(label).is_none() {
            continue;
        }
        let mut data = payload.clone();
        if audible != label {
            data["silent"] = serde_json::Value::Bool(true);
        }
        let _ = app.emit_to(label, "alarm:chime", data);
    }
}

fn clear_active_alarm(app: &AppHandle, id: &str) {
    let state = app.state::<AlarmState>();
    let mut alarm = lock_or_recover(&state.active_alarm);
    if alarm
        .as_ref()
        .and_then(|payload| payload["alarmId"].as_str())
        == Some(id)
    {
        *alarm = None;
        drop(alarm);
        request_main_release(app);
    }
}

#[tauri::command]
fn get_active_alarm(app: AppHandle) -> Option<serde_json::Value> {
    lock_or_recover(&app.state::<AlarmState>().active_alarm).clone()
}

// ─────────────────────────────────────────────────────────────
// Window target sizes shared between resize handlers and
// set_window_size so skin changes work correctly across DPI
// differences between monitors.
// ─────────────────────────────────────────────────────────────

static MINI_TARGET_WIDTH: AtomicU32 = AtomicU32::new(260);
static MINI_TARGET_HEIGHT: AtomicU32 = AtomicU32::new(48);
static FLOAT_SPAWN_LOCK: Mutex<()> = Mutex::new(());
const RELAX_WIDGET_LABEL: &str = "float-relax-1";
static APP_EXITING: AtomicBool = AtomicBool::new(false);
static EDGE_LIMITS_ENABLED: AtomicBool = AtomicBool::new(true);
/// Top-level HWNDs of floating analog clocks. Their window is a square so the
/// context menu and drop shadow can paint, but clicks outside the dial should
/// reach whatever sits behind the widget.
static ANALOG_HIT_ROOTS: OnceLock<Mutex<HashSet<isize>>> = OnceLock::new();
/// Analog windows whose context menu is open. While set, the whole square
/// stays clickable so menu items outside the circle still work.
static ANALOG_MENU_CAPTURE: OnceLock<Mutex<HashSet<isize>>> = OnceLock::new();
static ANALOG_HWND_ZOOMS: OnceLock<Mutex<HashMap<isize, f64>>> = OnceLock::new();
/// CSS size of `.float-analog-shell` (border-box). Kept in sync with analog.css.
const ANALOG_DIAL_CSS_PX: f64 = 266.0;
/// Opaque plate behind the dial (`.analog-plate`). 4px larger than the
/// shell on every side.
const ANALOG_PLATE_CSS_PX: f64 = ANALOG_DIAL_CSS_PX + 8.0;
/// The mask is smaller than the plate so it cuts solid color. The plate's
/// antialiased rim stays outside the mask. Pixels inside a region that are
/// still transparent get painted white, which is the bright arc on top.
const ANALOG_REGION_INSET_CSS_PX: f64 = 0.0;
/// Kept at 0. Extra radius would include transparent pixels, and those
/// paint white.
const ANALOG_DIAL_HIT_SLACK_CSS_PX: f64 = 0.0;
/// True while Windows is inside a widget drag loop. The page cursor only
/// lasts until that loop starts and replaces it with the arrow.
#[cfg(windows)]
static WIDGET_DRAG_CURSOR: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static MINI_DRAG_WINDOW: OnceLock<(isize, AppHandle)> = OnceLock::new();
#[cfg(windows)]
static MINI_DRAG_ORIGIN: Mutex<Option<(i32, i32)>> = Mutex::new(None);
static FLOAT_TARGET_SIZES: OnceLock<Mutex<HashMap<String, (u32, u32)>>> = OnceLock::new();
const MAX_FLOAT_WINDOWS: usize = 10;

fn float_target_sizes() -> &'static Mutex<HashMap<String, (u32, u32)>> {
    FLOAT_TARGET_SIZES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn analog_hit_roots() -> &'static Mutex<HashSet<isize>> {
    ANALOG_HIT_ROOTS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn analog_menu_capture() -> &'static Mutex<HashSet<isize>> {
    ANALOG_MENU_CAPTURE.get_or_init(|| Mutex::new(HashSet::new()))
}

fn analog_hwnd_zooms() -> &'static Mutex<HashMap<isize, f64>> {
    ANALOG_HWND_ZOOMS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn remember_analog_hwnd_zoom(hwnd: isize, zoom: f64) {
    lock_or_recover(analog_hwnd_zooms()).insert(hwnd, zoom);
}

fn get_analog_hwnd_zoom(hwnd: isize) -> f64 {
    lock_or_recover(analog_hwnd_zooms())
        .get(&hwnd)
        .copied()
        .unwrap_or(1.0)
}

fn remember_window_target(window: &WebviewWindow, width: u32, height: u32) {
    match window.label() {
        "mini" => {
            MINI_TARGET_WIDTH.store(width, Ordering::Release);
            MINI_TARGET_HEIGHT.store(height, Ordering::Release);
        }
        label if label.starts_with("float-") => {
            lock_or_recover(float_target_sizes()).insert(label.to_string(), (width, height));
        }
        _ => {}
    }
}

fn forget_float_target(label: &str) {
    if label.starts_with("float-") {
        lock_or_recover(float_target_sizes()).remove(label);
    }
}

fn target_size_for(window: &WebviewWindow) -> Option<(u32, u32)> {
    match window.label() {
        "mini" => Some((
            MINI_TARGET_WIDTH.load(Ordering::Acquire),
            MINI_TARGET_HEIGHT.load(Ordering::Acquire),
        )),
        label if label.starts_with("float-") => {
            lock_or_recover(float_target_sizes()).get(label).copied()
        }
        _ => None,
    }
}

/// Re-assert a window's desired logical size after WebView2 reports a
/// resize or DPI change. Comparing physical pixels first avoids a resize
/// feedback loop while still correcting the known cross-monitor shrink.
fn restore_target_size(window: &WebviewWindow) {
    let Some((width, height)) = target_size_for(window) else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let expected_width = (f64::from(width) * scale).round() as u32;
    let expected_height = (f64::from(height) * scale).round() as u32;
    let already_correct = window
        .outer_size()
        .map(|size| {
            size.width.abs_diff(expected_width) <= 1 && size.height.abs_diff(expected_height) <= 1
        })
        .unwrap_or(false);
    if !already_correct {
        let _ = window.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
            f64::from(width),
            f64::from(height),
        )));
    }
}

fn mini_size_on_monitor(monitor: &tauri::Monitor) -> (i32, i32) {
    let scale = monitor.scale_factor();
    (
        (f64::from(MINI_TARGET_WIDTH.load(Ordering::Relaxed)) * scale).round() as i32,
        (f64::from(MINI_TARGET_HEIGHT.load(Ordering::Relaxed)) * scale).round() as i32,
    )
}

fn center_mini_on_monitor(monitor: &tauri::Monitor) -> (i32, i32) {
    let area = monitor.work_area();
    let (width, height) = mini_size_on_monitor(monitor);
    (
        area.position.x + (area.size.width as i32 - width).max(0) / 2,
        area.position.y + (area.size.height as i32 - height).max(0) / 2,
    )
}

fn restore_mini_position(mini: &WebviewWindow, settings: &AppSettings) {
    let Ok(monitors) = mini.available_monitors() else {
        return;
    };
    let fallback = || {
        monitors
            .get(settings.preferred_display_id.unwrap_or(0) as usize)
            .or_else(|| monitors.first())
    };
    let position = if let Some(saved) = &settings.mini_monitor_position {
        if let Some(monitor) = monitors.iter().find(|m| m.name() == Some(&saved.name)) {
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            let x = area
                .position
                .x
                .saturating_add((saved.offset.0 * scale).round() as i32);
            let y = area
                .position
                .y
                .saturating_add((saved.offset.1 * scale).round() as i32);
            if settings.mini_edge_limits {
                let (width, height) = mini_size_on_monitor(monitor);
                Some((
                    x.clamp(
                        area.position.x,
                        area.position.x + (area.size.width as i32 - width).max(0),
                    ),
                    y.clamp(
                        area.position.y,
                        area.position.y + (area.size.height as i32 - height).max(0),
                    ),
                ))
            } else if is_position_in_monitor(x, y, monitor) {
                Some((x, y))
            } else {
                Some(center_mini_on_monitor(monitor))
            }
        } else {
            // The fallback is temporary. Keep the saved location for reconnects.
            fallback().map(center_mini_on_monitor)
        }
    } else {
        settings
            .mini_position
            .filter(|&(x, y)| monitors.iter().any(|m| is_position_in_monitor(x, y, m)))
            .or_else(|| fallback().map(center_mini_on_monitor))
    };

    if let Some((x, y)) = position {
        let mini = mini.clone();
        let _ = mini.clone().run_on_main_thread(move || {
            #[cfg(windows)]
            if let Ok(hwnd) = mini.hwnd() {
                use windows_sys::Win32::UI::WindowsAndMessaging::{
                    SetWindowPos, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER,
                };
                // Moving across DPI boundaries can synchronously apply a
                // suggested Windows position. Reassert the saved origin
                // once the destination monitor's DPI has taken effect.
                for _ in 0..2 {
                    if mini.outer_position().is_ok_and(|p| (p.x, p.y) == (x, y)) {
                        break;
                    }
                    if unsafe {
                        SetWindowPos(
                            hwnd.0 as _,
                            std::ptr::null_mut(),
                            x,
                            y,
                            0,
                            0,
                            SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER,
                        )
                    } == 0
                    {
                        break;
                    }
                }
                clamp_window_to_monitors(&mini);
                return;
            }
            let _ = mini.set_position(tauri::PhysicalPosition::new(x, y));
        });
    }
}

fn remember_mini_position(mini: &WebviewWindow) -> bool {
    let Ok(pos) = mini.outer_position() else {
        return false;
    };
    let monitor_position = find_monitor_for_window(mini).and_then(|(_, monitor)| {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        Some(MiniMonitorPosition {
            name: monitor.name()?.clone(),
            offset: (
                f64::from(pos.x - area.position.x) / scale,
                f64::from(pos.y - area.position.y) / scale,
            ),
        })
    });
    update_settings(mini.app_handle(), |settings| {
        settings.mini_position = Some((pos.x, pos.y));
        settings.mini_monitor_position = monitor_position;
        Ok(())
    })
    .is_ok()
}

// ─────────────────────────────────────────────────────────────
// Always-on-top + window visibility helpers
// ─────────────────────────────────────────────────────────────

fn apply_always_on_top(app: &AppHandle, aot: bool) {
    for (label, window) in app.webview_windows() {
        match label.as_str() {
            "mini" | "menu" | "tray_menu" | "mini_tip" => {
                let _ = window.set_always_on_top(aot);
            }
            "main" => {
                let _ = window.set_always_on_top(false);
            }
            label if label.starts_with("float-") => {
                let _ = window.set_always_on_top(aot);
            }
            _ => {}
        }
    }
}

fn is_click_through_window(label: &str) -> bool {
    label == "mini" || label.starts_with("float-")
}

/// Click-through state of one window: the mini clock follows its own
/// setting while every floating widget looks up its per-label entry
/// (missing = interactive).
fn click_through_for(app: &AppHandle, label: &str) -> bool {
    let settings = load_settings(app);
    if label == "mini" {
        settings.mini_click_through
    } else {
        settings
            .float_click_through
            .get(label)
            .copied()
            .unwrap_or(false)
    }
}

/// Apply each window's own click-through state. Applied when settings
/// change and every time one of those windows is shown, because
/// Windows can drop the flag across hide/show cycles.
fn apply_all_click_through(app: &AppHandle) {
    let settings = load_settings(app);
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.set_ignore_cursor_events(settings.mini_click_through);
    }
    for (label, win) in app.webview_windows() {
        if label.starts_with("float-") {
            let on = settings
                .float_click_through
                .get(&label)
                .copied()
                .unwrap_or(false);
            let _ = win.set_ignore_cursor_events(on);
        }
    }
}

fn reapply_click_through(app: &AppHandle, window: &WebviewWindow) {
    if !is_click_through_window(window.label()) {
        return;
    }
    let on = click_through_for(app, window.label());
    let _ = window.set_ignore_cursor_events(on);
}

/// Persist one window's click-through state (the mini setting or its
/// per-widget entry), apply it live and broadcast the new settings and
/// tray state so the menus re-render. Returns false for unknown labels.
fn set_click_through_state(app: &AppHandle, label: &str, on: bool) -> bool {
    if !is_click_through_window(label) {
        return false;
    }
    if label != "mini" && app.get_webview_window(label).is_none() {
        return false;
    }
    let updated = update_settings(app, |s| {
        if label == "mini" {
            s.mini_click_through = on;
        } else if on {
            s.float_click_through.insert(label.to_string(), true);
        } else {
            s.float_click_through.remove(label);
        }
        Ok(())
    });
    if updated.is_err() {
        return false;
    }
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.set_ignore_cursor_events(on);
    }
    let _ = app.emit("settings:updated", load_settings(app));
    let state = collect_tray_menu_state(app);
    let _ = app.emit("tray-menu-state", &state);
    true
}

/// main or mini currently visible and not minimized.
fn is_any_clock_window_visible(app: &AppHandle) -> bool {
    ["main", "mini"].iter().any(|label| {
        app.get_webview_window(label)
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false)
            && !app
                .get_webview_window(label)
                .and_then(|w| w.is_minimized().ok())
                .unwrap_or(false)
    })
}

fn hide_all_clock_windows(app: &AppHandle) {
    for label in ["main", "mini", "menu"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.hide();
        }
    }
}

fn show_clock_window(app: &AppHandle) {
    let settings = load_settings(app);
    let target_win = if settings.window_mode == "full" {
        "main"
    } else {
        "mini"
    };
    if target_win == "main" && !MAIN_READY.load(Ordering::Acquire) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { open_full_mode(&app, None).await });
        return;
    }
    if let Some(win) = app.get_webview_window(target_win) {
        // Automatic display: showing the full clock from the tray or
        // the hotkey also picks the monitor where the mouse is.
        if target_win == "main" {
            place_full_clock(&win, &settings);
        }
        let _ = win.unminimize();
        let _ = win.show();
        // The taskbar may have never registered our DeleteTab (boot
        // race) or may have restarted and dropped it — re-assert.
        refresh_taskbar_tab(&win);
        let _ = win.set_focus();
        if target_win == "mini" {
            let mut hidden = lock_or_recover(hidden_by_fullscreen_map());
            hidden.remove("mini");
            drop(hidden);
            reapply_click_through(app, &win);
        }
        broadcast_active_window(app, target_win);
    }
}

// ─────────────────────────────────────────────────────────────
// Settings commands
// ─────────────────────────────────────────────────────────────

#[tauri::command]
fn get_settings(app: AppHandle) -> AppSettings {
    load_settings(&app)
}

#[tauri::command]
fn get_active_window(app: AppHandle) -> String {
    let settings = load_settings(&app);
    let target = if settings.window_mode == "full" {
        "main"
    } else {
        "mini"
    };
    if let Some(win) = app.get_webview_window(target) {
        if win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false) {
            return target.to_string();
        }
    }
    target.to_string()
}

/// Say one sentence with the Windows voice. WebView2 is not used:
/// selecting a voice there makes Windows read the sentence twice.
#[tauri::command]
async fn speak_announcement(text: String, voice_name: String, volume: f64) -> bool {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            speech::enqueue(text, voice_name, volume as f32)
        })
        .await
        .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        let _ = (text, voice_name, volume);
        false
    }
}

fn maybe_schedule_tray_pin_after_onboarding(
    app: &AppHandle,
    was_onboarding_done: bool,
    settings: &AppSettings,
) {
    if !was_onboarding_done && settings.onboarding_done && !settings.has_seen_tray_pin_tip {
        let pin_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
            show_tray_pin_tip_window(&pin_handle, true).await;
        });
    }
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: AppSettings) -> Result<AppSettings, String> {
    let previous = load_settings(&app);
    let was_onboarding_done = previous.onboarding_done;
    set_auto_update(settings.auto_update);
    EDGE_LIMITS_ENABLED.store(settings.mini_edge_limits, Ordering::Release);
    persist(&app, &settings)?;

    // Reset next run for relax scheduler
    let state = app.state::<AlarmState>();
    *lock_or_recover(&state.relax_next_run) = None;

    apply_always_on_top(&app, settings.always_on_top);
    apply_all_click_through(&app);
    if !settings.hide_widgets_on_fullscreen {
        restore_fullscreen_hidden_windows(&app);
    }
    let saved = load_settings(&app);
    if saved.language != previous.language {
        refresh_auxiliary_language(&app, &saved.language);
    }
    maybe_schedule_tray_pin_after_onboarding(&app, was_onboarding_done, &saved);
    Ok(saved)
}

/// Preferred replacement for `save_settings`: merges a partial
/// JSON patch into the settings under the exclusive lock, so
/// concurrent writers cannot clobber each other.
#[tauri::command]
fn patch_settings(app: AppHandle, patch: serde_json::Value) -> Result<AppSettings, String> {
    let previous = load_settings(&app);
    let was_onboarding_done = previous.onboarding_done;
    let scheduler_changed = patch.get("relaxScheduler").is_some();
    let relax_preferences_only = patch.as_object().is_some_and(|fields| {
        fields.keys().all(|key| {
            matches!(
                key.as_str(),
                "relaxSchedulerExpanded"
                    | "relaxMixExpanded"
                    | "relaxSavedMixes"
                    | "relaxActiveMixName"
                    | "relaxMixLayers"
                    | "relaxLayerVolumes"
            )
        })
    });
    let merged = settings::patch_settings(&app, patch)?;
    if merged.language != previous.language {
        refresh_auxiliary_language(&app, &merged.language);
    }
    maybe_schedule_tray_pin_after_onboarding(&app, was_onboarding_done, &merged);
    // Editing a mix or its controls must not reset the next scheduled run.
    if relax_preferences_only {
        return Ok(merged);
    }
    set_auto_update(merged.auto_update);
    EDGE_LIMITS_ENABLED.store(merged.mini_edge_limits, Ordering::Release);

    if scheduler_changed {
        let state = app.state::<AlarmState>();
        *lock_or_recover(&state.relax_next_run) = None;
    }

    apply_always_on_top(&app, merged.always_on_top);
    apply_all_click_through(&app);
    if !merged.hide_widgets_on_fullscreen {
        restore_fullscreen_hidden_windows(&app);
    }
    if merged.mini_edge_limits {
        if let Some(mini) = app.get_webview_window("mini") {
            clamp_window_to_monitors(&mini);
        }
        for (label, win) in app.webview_windows() {
            if label.starts_with("float-") {
                clamp_window_to_monitors(&win);
            }
        }
    }
    for (label, win) in app.webview_windows() {
        if label.starts_with("float-") {
            let _ = win.set_skip_taskbar(!merged.show_widgets_in_taskbar);
        }
    }
    Ok(merged)
}

#[tauri::command]
fn snooze_alarm(app: AppHandle, alarm_id: String, minutes: u32) -> Result<(), String> {
    let id = alarm_id.trim().to_string();
    if id.is_empty() {
        return Err("alarm id is required".to_string());
    }
    let duration = minutes.clamp(1, 120);
    let until = (Local::now() + chrono::Duration::minutes(i64::from(duration))).timestamp();
    let mut found = false;
    update_settings(&app, |settings| {
        for (index, alarm) in settings.custom_alarms.iter_mut().enumerate() {
            let current_id = if alarm.id.trim().is_empty() {
                format!("alarm-{}", index + 1)
            } else {
                alarm.id.clone()
            };
            if current_id == id {
                alarm.enabled = true;
                found = true;
                break;
            }
        }
        if found {
            Ok(())
        } else {
            Err("alarm not found".to_string())
        }
    })?;
    let state = app.state::<AlarmState>();
    lock_or_recover(&state.snoozed_alarms).insert(id.clone(), until);
    clear_active_alarm(&app, &id);
    let _ = app.emit("settings:updated", load_settings(&app));
    let _ = app.emit(
        "alarm:snoozed",
        serde_json::json!({
            "alarmId": id,
            "until": until,
            "minutes": duration,
        }),
    );
    Ok(())
}

/// The notice was dismissed. When the alarm is marked delete-after, it
/// leaves the schedule. Snooze does not call this.
#[tauri::command]
fn dismiss_alarm(app: AppHandle, alarm_id: String) -> Result<(), String> {
    let id = alarm_id.trim().to_string();
    if id.is_empty() {
        return Ok(());
    }
    let mut deleted = false;
    update_settings(&app, |settings| {
        let index = settings
            .custom_alarms
            .iter()
            .enumerate()
            .position(|(index, alarm)| {
                let current_id = if alarm.id.trim().is_empty() {
                    format!("alarm-{}", index + 1)
                } else {
                    alarm.id.clone()
                };
                current_id == id
            });
        if let Some(index) = index {
            if settings.custom_alarms[index].delete_after {
                settings.custom_alarms.remove(index);
                deleted = true;
            }
        }
        Ok(())
    })?;
    clear_active_alarm(&app, &id);
    if deleted {
        let _ = app.emit("settings:updated", load_settings(&app));
    }
    let _ = app.emit(
        "alarm:dismissed",
        serde_json::json!({ "alarmId": id, "deleted": deleted }),
    );
    Ok(())
}

#[tauri::command]
fn reset_settings(app: AppHandle) -> AppSettings {
    let default_settings = AppSettings::default();
    set_auto_update(default_settings.auto_update);
    EDGE_LIMITS_ENABLED.store(default_settings.mini_edge_limits, Ordering::Release);
    let _ = persist(&app, &default_settings);

    // Reset next run for relax scheduler
    let state = app.state::<AlarmState>();
    *lock_or_recover(&state.relax_next_run) = None;

    apply_always_on_top(&app, default_settings.always_on_top);
    apply_all_click_through(&app);
    for (label, win) in app.webview_windows() {
        if label.starts_with("float-") {
            let _ = win.set_skip_taskbar(true);
        }
    }

    // Broadcast updated settings to all windows
    let _ = app.emit("settings:updated", &default_settings);
    default_settings
}

// ─────────────────────────────────────────────────────────────
// Backup & Data commands
// ─────────────────────────────────────────────────────────────

/// Name of the settings entry inside a `.zip` backup.
const BACKUP_JSON_ENTRY: &str = "cyberclock-settings.json";
/// Folder inside a `.zip` backup that holds custom alarm sounds.
const BACKUP_SOUNDS_ENTRY: &str = "alarm-sounds/";

/// Every custom sound a settings file still points at.
///
/// The path is stored absolute, but the file always lives in the app data
/// `alarm-sounds` folder (import_alarm_sound copies it there), so the backup
/// records it by file name only. A path outside that folder is skipped: the
/// export must not reach into arbitrary files the user happened to pick.
fn custom_sound_names(settings: &AppSettings) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let mut push = |path: &Option<String>| {
        let Some(path) = path.as_ref() else { return };
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return;
        }
        let Some(name) = Path::new(trimmed).file_name().and_then(|n| n.to_str()) else {
            return;
        };
        if !names.iter().any(|existing| existing == name) {
            names.push(name.to_string());
        }
    };
    for alarm in &settings.custom_alarms {
        push(&alarm.custom_path);
    }
    for alarm in &settings.alarm_templates {
        push(&alarm.custom_path);
    }
    names
}

/// Write the settings plus their custom sounds into a `.zip`.
///
/// A plain JSON export cannot carry the audio: `customPath` points at the app
/// data folder, so the alarms restored from a JSON alone go silent. The ZIP
/// keeps the JSON at its usual shape and adds `alarm-sounds/<file>`, which the
/// import resolves back into the app data folder on the destination machine.
fn write_backup_zip(
    path: &Path,
    json: &str,
    sounds_dir: &Path,
    names: &[String],
) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|e| format!("create {}: {}", path.display(), e))?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    // The settings first, so a reader sees the file it expects at the top.
    zip.start_file(BACKUP_JSON_ENTRY, options)
        .map_err(|e| format!("zip entry: {}", e))?;
    {
        use std::io::Write as _;
        zip.write_all(json.as_bytes())
            .map_err(|e| format!("zip write: {}", e))?;
    }

    let mut packed = 0usize;
    for name in names {
        let source = sounds_dir.join(name);
        let Ok(bytes) = fs::read(&source) else {
            // A missing file only costs that one sound, never the whole backup.
            warn!("Backup: custom sound missing, skipped: {:?}", source);
            continue;
        };
        let entry = format!("{}{}", BACKUP_SOUNDS_ENTRY, name);
        zip.start_file(entry, options)
            .map_err(|e| format!("zip entry: {}", e))?;
        {
            use std::io::Write as _;
            zip.write_all(&bytes)
                .map_err(|e| format!("zip write: {}", e))?;
        }
        packed += 1;
    }

    zip.finish().map_err(|e| format!("zip finish: {}", e))?;
    info!(
        "Backup zip: {} settings, {} sound(s)",
        BACKUP_JSON_ENTRY, packed
    );
    Ok(())
}

/// Hard caps for backup imports: a shared backup must never be able to
/// exhaust memory or disk (zip bomb / oversized JSON / sound entry).
const MAX_BACKUP_FILE_BYTES: u64 = 256 * 1024 * 1024;
const MAX_BACKUP_JSON_BYTES: u64 = 4 * 1024 * 1024;
const MAX_BACKUP_SOUND_BYTES: u64 = 50 * 1024 * 1024;
const MAX_BACKUP_SOUNDS: usize = 64;
const MAX_BACKUP_ENTRIES: usize = 512;

/// Sound file name paired with the temporary file holding its bytes.
type BackupSound = (String, PathBuf);

struct BackupContents {
    json: String,
    sounds: Vec<BackupSound>,
    temp_dir: Option<PathBuf>,
}

impl Drop for BackupContents {
    fn drop(&mut self) {
        if let Some(dir) = self.temp_dir.take() {
            let _ = fs::remove_dir_all(dir);
        }
    }
}

/// Read the settings JSON out of a backup file, with or without a ZIP.
///
/// Older exports are plain JSON and must keep importing. Sound entries are
/// streamed to a per-import temporary directory with hard size/count limits,
/// so a hostile archive cannot buffer the whole content in memory. The
/// temporary directory is removed when this value is dropped.
fn read_backup_file(path: &Path) -> Result<BackupContents, String> {
    let metadata = fs::metadata(path).map_err(|e| format!("read: {}", e))?;
    if metadata.len() > MAX_BACKUP_FILE_BYTES {
        return Err(format!(
            "backup is too large ({} bytes, limit {})",
            metadata.len(),
            MAX_BACKUP_FILE_BYTES
        ));
    }
    let mut file = fs::File::open(path).map_err(|e| format!("read: {}", e))?;
    use std::io::Read as _;
    let mut magic = [0u8; 4];
    let magic_len = file.read(&mut magic).map_err(|e| format!("read: {}", e))?;
    let is_zip = magic_len == 4 && (magic == *b"PK\x03\x04" || magic == *b"PK\x05\x06");
    // Rewind so the same handle can be parsed from the beginning.
    use std::io::Seek as _;
    file.rewind().map_err(|e| format!("read: {}", e))?;

    if !is_zip {
        let mut bytes = Vec::new();
        file.take(MAX_BACKUP_JSON_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("read: {}", e))?;
        if bytes.len() as u64 > MAX_BACKUP_JSON_BYTES {
            return Err("backup settings are too large".to_string());
        }
        let text = String::from_utf8(bytes).map_err(|e| format!("read: {}", e))?;
        return Ok(BackupContents {
            json: text,
            sounds: Vec::new(),
            temp_dir: None,
        });
    }

    let reader = std::io::BufReader::new(file);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| format!("invalid backup: {}", e))?;
    if archive.len() > MAX_BACKUP_ENTRIES {
        return Err(format!(
            "backup has too many entries ({} entries, limit {})",
            archive.len(),
            MAX_BACKUP_ENTRIES
        ));
    }

    let json = {
        let entry = archive
            .by_name(BACKUP_JSON_ENTRY)
            .map_err(|_| format!("the zip has no {}", BACKUP_JSON_ENTRY))?;
        let mut bytes = Vec::new();
        entry
            .take(MAX_BACKUP_JSON_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("read settings from zip: {}", e))?;
        if bytes.len() as u64 > MAX_BACKUP_JSON_BYTES {
            return Err("backup settings are too large".to_string());
        }
        String::from_utf8(bytes).map_err(|e| format!("read settings from zip: {}", e))?
    };

    let temp_dir = std::env::temp_dir().join(format!(
        "cyberclock-backup-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    fs::create_dir_all(&temp_dir).map_err(|e| format!("create temp dir: {}", e))?;
    let mut contents = BackupContents {
        json,
        sounds: Vec::new(),
        temp_dir: Some(temp_dir.clone()),
    };

    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|e| format!("zip entry {}: {}", index, e))?;
        // `name()` is fallible: an entry with a name that is not valid UTF-8
        // cannot be a sound this app wrote, so it is skipped rather than fatal.
        let Ok(name) = entry.name().map(|n| n.to_string()) else {
            continue;
        };
        if !name.starts_with(BACKUP_SOUNDS_ENTRY) || name.ends_with('/') {
            continue;
        }
        let Some(file_name) = Path::new(&name).file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if file_name.is_empty() || file_name == "." || file_name == ".." {
            continue;
        }
        if contents.sounds.len() >= MAX_BACKUP_SOUNDS {
            return Err(format!(
                "backup has too many sounds (limit {})",
                MAX_BACKUP_SOUNDS
            ));
        }
        if entry.size() > MAX_BACKUP_SOUND_BYTES {
            return Err(format!(
                "backup sound {} is too large ({} bytes, limit {})",
                file_name,
                entry.size(),
                MAX_BACKUP_SOUND_BYTES
            ));
        }
        let temp_sound = temp_dir.join(format!("sound-{}.bin", contents.sounds.len()));
        let mut output =
            fs::File::create(&temp_sound).map_err(|e| format!("create temp sound: {}", e))?;
        let mut limited = entry.take(MAX_BACKUP_SOUND_BYTES + 1);
        let copied = std::io::copy(&mut limited, &mut output)
            .map_err(|e| format!("read {} from zip: {}", name, e))?;
        if copied > MAX_BACKUP_SOUND_BYTES {
            return Err(format!(
                "backup sound {} is too large (limit {} bytes)",
                file_name, MAX_BACKUP_SOUND_BYTES
            ));
        }
        contents.sounds.push((file_name.to_string(), temp_sound));
    }

    Ok(contents)
}

/// Export all current settings and their custom sounds.
///
/// The file is a `.zip` when the user keeps that extension, and a plain JSON
/// otherwise, so an older workflow that expects JSON still works. Sounds are
/// only added to the ZIP: they cannot fit in a JSON.
#[tauri::command]
async fn export_backup(app: AppHandle, window: WebviewWindow) -> Result<bool, String> {
    let settings = load_settings(&app);
    let json = serde_json::to_string_pretty(&settings).map_err(|e| format!("serialize: {}", e))?;

    let (tx, rx) = tokio::sync::oneshot::channel();

    let now = chrono::Local::now();
    let default_name = format!("cyberclock-backup-{}.zip", now.format("%Y%m%d-%H%M%S"));

    window
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("Backup (zip)", &["zip"])
        .add_filter("JSON", &["json"])
        .save_file(move |path| {
            let _ = tx.send(path);
        });

    let picked = rx.await.map_err(|_| "dialog cancelled".to_string())?;
    let Some(file_path) = picked else {
        return Ok(false); // user cancelled
    };
    let path = file_path
        .as_path()
        .ok_or_else(|| "invalid path".to_string())?;

    let is_zip = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("zip"))
        .unwrap_or(false);

    if is_zip {
        let sounds_dir = storage_dir(&app).join("alarm-sounds");
        let names = custom_sound_names(&settings);
        write_backup_zip(path, &json, &sounds_dir, &names)?;
    } else {
        fs::write(path, &json).map_err(|e| format!("write: {}", e))?;
        if !custom_sound_names(&settings).is_empty() {
            warn!("Backup: JSON export cannot carry custom sounds; use .zip");
        }
    }
    info!("Backup exported to {:?}", path);
    Ok(true)
}

/// Import settings from a user-chosen backup file, ZIP or plain JSON.
#[tauri::command]
async fn import_backup(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<AppSettings>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();

    window
        .dialog()
        .file()
        .add_filter("Backup (zip, json)", &["zip", "json"])
        .pick_file(move |path| {
            let _ = tx.send(path);
        });

    let picked = rx.await.map_err(|_| "dialog cancelled".to_string())?;
    let Some(file_path) = picked else {
        return Ok(None); // user cancelled
    };
    let path = file_path
        .as_path()
        .ok_or_else(|| "invalid path".to_string())?
        .to_path_buf();

    let backup = read_backup_file(&path)?;
    let mut imported: AppSettings =
        serde_json::from_str(&backup.json).map_err(|e| format!("invalid backup: {}", e))?;

    // Put the sounds back before the settings land, so an alarm restored now
    // already has its file. A failure here is reported but must not block the
    // settings: losing the audio is better than refusing the whole import.
    if !backup.sounds.is_empty() {
        let dir = storage_dir(&app).join("alarm-sounds");
        if let Err(error) = restore_backup_sounds(&dir, &backup.sounds) {
            warn!("Backup: sounds not restored: {}", error);
        }
        // The stored path is absolute and came from another machine: repoint it
        // at the copy that was just written.
        relink_restored_sounds(&app, &mut imported);
    }

    // Undo point before replacing anything (rotation keeps it bounded).
    if load_settings(&app).auto_backup_enabled {
        let _ = create_auto_backup(&app);
    }
    apply_imported_settings(&app, imported);

    info!("Backup imported from {:?}", path);
    Ok(Some(load_settings(&app)))
}

/// Write the sounds from a backup into the app data folder.
///
/// The stored `customPath` is absolute, so it cannot survive a machine change.
/// The imported settings keep pointing at the old path unless it is rewritten,
/// which is why every alarm is repointed at the copy this function just wrote.
fn restore_backup_sounds(dir: &Path, sounds: &[(String, PathBuf)]) -> Result<usize, String> {
    fs::create_dir_all(dir).map_err(|e| format!("create {}: {}", dir.display(), e))?;
    let mut written = 0usize;
    for (name, source) in sounds {
        // The name comes from the archive, so keep it to a plain file name.
        let safe = Path::new(name)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| !n.is_empty() && *n != "." && *n != "..")
            .ok_or_else(|| format!("unsafe sound name in backup: {}", name))?;
        let target = dir.join(safe);
        fs::copy(source, &target).map_err(|e| format!("write {}: {}", target.display(), e))?;
        written += 1;
    }
    info!(
        "Backup: {} custom sound(s) restored into {:?}",
        written, dir
    );
    Ok(written)
}

/// Point every alarm with a custom sound at the restored copy.
///
/// Runs after the sounds are on disk. An alarm whose file is not in the backup
/// keeps whatever path it had, because guessing would silence a working setup.
fn relink_restored_sounds(app: &AppHandle, imported: &mut AppSettings) {
    let dir = storage_dir(app).join("alarm-sounds");
    let mut relinked = 0usize;
    let mut relink = |path: &mut Option<String>| {
        let Some(current) = path.as_ref() else { return };
        let Some(name) = Path::new(current.trim())
            .file_name()
            .and_then(|n| n.to_str())
        else {
            return;
        };
        let candidate = dir.join(name);
        if candidate.is_file() {
            let absolute = candidate.to_string_lossy().to_string();
            if absolute != *current {
                *path = Some(absolute);
                relinked += 1;
            }
        }
    };
    for alarm in &mut imported.custom_alarms {
        relink(&mut alarm.custom_path);
    }
    for alarm in &mut imported.alarm_templates {
        relink(&mut alarm.custom_path);
    }
    if relinked > 0 {
        info!(
            "Backup: {} alarm(s) repointed at the restored sounds",
            relinked
        );
    }
}

/// Persist, re-apply runtime state and broadcast imported settings. Shared
/// by the manual import and automatic backup restore paths.
fn apply_imported_settings(app: &AppHandle, imported: AppSettings) {
    set_auto_update(imported.auto_update);
    EDGE_LIMITS_ENABLED.store(imported.mini_edge_limits, Ordering::Release);
    let _ = persist(app, &imported);

    // Reset relax scheduler
    let state = app.state::<AlarmState>();
    *lock_or_recover(&state.relax_next_run) = None;

    apply_always_on_top(app, imported.always_on_top);
    apply_all_click_through(app);

    // Broadcast to all windows
    let _ = app.emit("settings:updated", load_settings(app));
}

// ─────────────────────────────────────────────────────────────
// Automatic rotating backups (Backup & Data tab)
// ─────────────────────────────────────────────────────────────

/// Backup files share the manual export's naming so any file list reads
/// uniformly; the timestamp prefix makes lexicographic order chronological.
const AUTO_BACKUP_PREFIX: &str = "cyberclock-backup-";

fn auto_backup_dir(app: &AppHandle) -> PathBuf {
    load_settings(app)
        .auto_backup_dir
        .filter(|d| !d.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| storage_dir(app).join("backups"))
}

/// Write a timestamped snapshot of the current settings, then prune the
/// rotation down to the configured keep count.
///
/// A `.zip` when the install has custom alarm sounds and a plain `.json`
/// otherwise: a snapshot that cannot be restored without extra files is not a
/// backup, and an install that never imported a sound gains nothing from a
/// container. Old `.json` snapshots stay listed and restorable.
fn create_auto_backup(app: &AppHandle) -> Result<String, String> {
    let dir = auto_backup_dir(app);
    fs::create_dir_all(&dir).map_err(|e| format!("create backup dir: {}", e))?;
    let settings = load_settings(app);
    let json = serde_json::to_string_pretty(&settings).map_err(|e| format!("serialize: {}", e))?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();

    let sound_names = custom_sound_names(&settings);
    let sounds_dir = storage_dir(app).join("alarm-sounds");
    // Names come from the settings; drop the ones whose file is gone so the
    // snapshot never claims audio it cannot restore.
    let present: Vec<String> = sound_names
        .into_iter()
        .filter(|name| sounds_dir.join(name).is_file())
        .collect();

    let (name, path) = if present.is_empty() {
        let name = format!("{}{}.json", AUTO_BACKUP_PREFIX, stamp);
        let path = dir.join(&name);
        // Same-minute retriggers overwrite the older snapshot; the state is
        // fresher, so nothing of value is lost.
        fs::write(&path, &json).map_err(|e| format!("write backup: {}", e))?;
        (name, path)
    } else {
        let name = format!("{}{}.zip", AUTO_BACKUP_PREFIX, stamp);
        let path = dir.join(&name);
        write_backup_zip(&path, &json, &sounds_dir, &present)?;
        (name, path)
    };

    prune_auto_backups(app, &dir)?;
    info!("Auto backup written: {:?}", path);
    Ok(name)
}

fn prune_auto_backups(app: &AppHandle, dir: &Path) -> Result<(), String> {
    let keep = load_settings(app).auto_backup_keep.max(1) as usize;
    let mut entries: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| is_auto_backup_path(p))
            .collect(),
        Err(_) => return Ok(()), // nothing to prune yet
    };
    // Timestamped names sort chronologically; the extension is the same for a
    // given minute, so the mixed set still orders by time.
    entries.sort();
    while entries.len() > keep {
        let oldest = entries.remove(0);
        let _ = fs::remove_file(&oldest);
    }
    Ok(())
}

/// True for a file this app wrote as an automatic snapshot.
///
/// Both extensions are accepted: snapshots were `.json` before custom sounds
/// were bundled, and those still need to be listed, pruned and restored.
fn is_auto_backup_path(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if !name.starts_with(AUTO_BACKUP_PREFIX) {
        return false;
    }
    matches!(
        path.extension().and_then(|e| e.to_str()),
        Some("json") | Some("zip")
    )
}

/// Create a rotating snapshot on demand ("Back up now").
#[tauri::command]
async fn auto_backup_now(app: AppHandle) -> Result<String, String> {
    create_auto_backup(&app)
}

/// Newest-first list of automatic backups: [{ name, size }].
#[tauri::command]
fn list_auto_backups(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let dir = auto_backup_dir(&app);
    let mut out: Vec<serde_json::Value> = Vec::new();
    let rd = match fs::read_dir(&dir) {
        Ok(rd) => rd,
        Err(_) => return Ok(out), // no backups yet
    };
    for entry in rd.filter_map(|e| e.ok()) {
        let path = entry.path();
        if !is_auto_backup_path(&path) {
            continue;
        }
        let name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push(serde_json::json!({ "name": name, "size": size }));
    }
    // Newest first for display.
    out.sort_by(|a, b| b["name"].as_str().cmp(&a["name"].as_str()));
    Ok(out)
}

/// Restore an automatic backup by file name. A fresh snapshot of the
/// current state is taken first, so a bad restore can itself be undone.
#[tauri::command]
async fn restore_auto_backup(app: AppHandle, name: String) -> Result<AppSettings, String> {
    // Strict name check: prefix + timestamp + extension, no path parts. The
    // extension may be .json (older snapshots) or .zip (with custom sounds).
    let stem_ok = |ext: &str| {
        name.starts_with(AUTO_BACKUP_PREFIX)
            && name.ends_with(ext)
            && name.len() == AUTO_BACKUP_PREFIX.len() + "YYYYMMDD-HHMMSS".len() + ext.len()
            && !name.contains('/')
            && !name.contains('\\')
            && name[AUTO_BACKUP_PREFIX.len()..name.len() - ext.len()]
                .chars()
                .all(|c| c.is_ascii_digit() || c == '-')
    };
    if !stem_ok(".json") && !stem_ok(".zip") {
        return Err("invalid backup name".into());
    }
    let path = auto_backup_dir(&app).join(&name);

    let backup = read_backup_file(&path)?;
    let mut imported: AppSettings =
        serde_json::from_str(&backup.json).map_err(|e| format!("invalid backup: {}", e))?;

    // Same order as the manual import: files on disk first, then repoint the
    // alarms at them.
    if !backup.sounds.is_empty() {
        let dir = storage_dir(&app).join("alarm-sounds");
        if let Err(error) = restore_backup_sounds(&dir, &backup.sounds) {
            warn!("Auto backup: sounds not restored: {}", error);
        }
        relink_restored_sounds(&app, &mut imported);
    }

    // Undo point before replacing anything.
    if load_settings(&app).auto_backup_enabled {
        let _ = create_auto_backup(&app);
    }
    apply_imported_settings(&app, imported);

    info!("Auto backup restored from {:?}", path);
    Ok(load_settings(&app))
}

/// Pick a custom destination folder for the automatic backups.
#[tauri::command]
async fn pick_auto_backup_dir(window: WebviewWindow) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    window.dialog().file().pick_folder(move |path| {
        let _ = tx.send(path);
    });
    let picked = rx.await.map_err(|_| "dialog cancelled".to_string())?;
    Ok(picked.and_then(|p| p.as_path().map(|p| p.to_string_lossy().to_string())))
}

/// Open the automatic backups folder in the system file manager.
#[tauri::command]
fn open_auto_backup_dir(app: AppHandle) -> Result<bool, String> {
    let dir = auto_backup_dir(&app);
    fs::create_dir_all(&dir).map_err(|e| format!("create backup dir: {}", e))?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        Command::new("explorer")
            .arg(dir.to_string_lossy().to_string())
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| format!("open: {}", e))?;
        Ok(true)
    }
    #[cfg(not(target_os = "windows"))]
    {
        use std::process::Command;
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("open: {}", e))?;
        Ok(true)
    }
}

/// Open the application data folder in the system file manager.
#[tauri::command]
fn open_data_folder(app: AppHandle) -> bool {
    let dir = storage_dir(&app);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        Command::new("explorer")
            .arg(dir.to_string_lossy().to_string())
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .is_ok()
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = dir;
        false
    }
}

// ─────────────────────────────────────────────────────────────
// Window management commands
// ─────────────────────────────────────────────────────────────

#[tauri::command]
fn close_window(window: WebviewWindow) {
    if window.label() == "main" || window.label() == "mini" {
        exit_app(window.app_handle());
    } else {
        let _ = window.close();
    }
}

// ─────────────────────────────────────────────────────────────
// Clean application exit
// ─────────────────────────────────────────────────────────────
// Closing every WebviewWindow BEFORE calling app.exit() lets each
// HWND be destroyed first. Otherwise Chromium's static teardown
// races to UnregisterClass("Chrome_WidgetWin_0") while windows of
// that class still exist, producing:
//   "Failed to unregister class Chrome_WidgetWin_0. Error = 1412"
// (ERROR_CLASS_HAS_WINDOWS) in the terminal on exit.
// The renderer also sees Alt+F4, but Windows can process the native close first.
// Reading the physical key keeps both paths on the same explicit-quit gesture.
#[cfg(target_os = "windows")]
fn alt_is_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
    unsafe { GetAsyncKeyState(i32::from(VK_MENU)) < 0 }
}

#[cfg(not(target_os = "windows"))]
fn alt_is_down() -> bool {
    false
}

fn exit_app(app: &AppHandle) {
    APP_EXITING.store(true, Ordering::SeqCst);
    for window in app.webview_windows().values() {
        let _ = window.close();
    }
    // give the webview runtime a beat to actually destroy the HWNDs
    // before we tear the process down.
    std::thread::sleep(std::time::Duration::from_millis(150));
    app.exit(0);
}

#[tauri::command]
fn minimize_window(window: WebviewWindow) {
    let _ = window.minimize();
}

// ─────────────────────────────────────────────────────────────
// Floating stopwatch / timer windows
// ─────────────────────────────────────────────────────────────
// Each call spawns one fully independent window (own WebView, own
// JS clock). Labels are unique ("float-sw-3") so windows never
// share state; closing a window destroys its clock. Skins, tint,
// language and zoom are read from the global settings on load.
// Timers chime locally in their own window; the backend broadcast
// (alarm:chime) is intentionally not involved.
fn float_window_count(app: &AppHandle) -> usize {
    app.webview_windows()
        .keys()
        .filter(|label| label.starts_with("float-"))
        .count()
}

fn spawn_float_window(app: &AppHandle, kind: &str) -> Option<String> {
    spawn_float_window_with_slot(app, kind, None, None)
}

fn spawn_float_window_with_slot(
    app: &AppHandle,
    kind: &str,
    target_label: Option<&str>,
    target_pos: Option<(i32, i32)>,
) -> Option<String> {
    let _spawn_guard = lock_or_recover(&FLOAT_SPAWN_LOCK);
    let kind = match kind {
        "timer" => "timer",
        "cal" | "calendar" => "cal",
        "analog" => "analog",
        "relax" => "relax",
        "sw" => "sw",
        other => {
            warn!("spawn_float: unknown kind {:?}", other);
            return None;
        }
    };
    if kind == "relax" && app.get_webview_window(RELAX_WIDGET_LABEL).is_some() {
        return None;
    }
    if float_window_count(app) >= MAX_FLOAT_WINDOWS {
        warn!(
            "spawn_float: refusing, {} float windows alive",
            MAX_FLOAT_WINDOWS
        );
        return None;
    }
    let (seq, label) = if kind == "relax" {
        (1, RELAX_WIDGET_LABEL.to_string())
    } else if let Some(lbl) = target_label {
        // Saved labels come from a settings file and can be edited by a
        // restored backup: only one label per supported kind is accepted.
        let prefix = format!("float-{}-", kind);
        let suffix = lbl
            .strip_prefix(&prefix)
            .filter(|rest| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()));
        let Some(suffix) = suffix else {
            warn!(
                "spawn_float: rejecting invalid label {:?} for kind {}",
                lbl, kind
            );
            return None;
        };
        if app.get_webview_window(lbl).is_some() {
            return None;
        }
        let parsed_seq = suffix.parse::<u32>().unwrap_or(1);
        (parsed_seq, lbl.to_string())
    } else {
        // Find the first available slot 1, 2, 3...
        let mut seq = 1;
        while app
            .get_webview_window(&format!("float-{}-{}", kind, seq))
            .is_some()
        {
            seq += 1;
        }
        (seq, format!("float-{}-{}", kind, seq))
    };
    let settings = load_settings(app);
    let raw_zoom = match kind {
        "cal" => settings.float_cal_zoom.unwrap_or(1.0),
        "analog" => settings.float_analog_zoom.unwrap_or(1.0),
        "relax" => settings.float_relax_zoom.unwrap_or(1.0),
        "timer" => settings.float_timer_zoom.unwrap_or(1.0),
        _ => settings.float_sw_zoom.unwrap_or(1.0),
    };
    let zoom = if raw_zoom.is_finite() && raw_zoom > 0.0 {
        raw_zoom
    } else {
        1.0
    };
    // Compact size per float kind
    let (title, wide, tall) = match kind {
        "timer" => ("CyberClock · Timer", 286.0 * zoom, 92.0 * zoom),
        "cal" => ("CyberClock · Calendar", 286.0 * zoom, 268.0 * zoom),
        "analog" => {
            let sz = (320.0 * zoom).max(380.0);
            ("CyberClock · Analog clock", sz, sz)
        }
        "relax" => {
            let height = if settings.float_relax_show_spectrum {
                176.0
            } else {
                144.0
            };
            ("CyberClock · Relax", 300.0 * zoom, height * zoom)
        }
        _ => ("CyberClock · Stopwatch", 286.0 * zoom, 52.0 * zoom),
    };
    let cascade = ((seq - 1) % 8) as f64 * 30.0;
    let url = if kind == "cal" {
        WebviewUrl::App("float/cal.html".into())
    } else if kind == "analog" {
        WebviewUrl::App("float/analog.html".into())
    } else if kind == "relax" {
        WebviewUrl::App("float/relax.html".into())
    } else {
        WebviewUrl::App("float/float.html".into())
    };
    // The window label encodes the kind ("float-timer-3" / "float-sw-3");
    // the frontend reads it via getCurrentWindow().label. A plain
    // path-only WebviewUrl::App is used because the PathBuf variant
    // resolves through Url::join, which can mangle a "?kind=" query
    // into the file path and produce an unloadable webview.
    // Open the window on the monitor where the user invoked it (tray
    // click), near the cursor and clamped inside that monitor's bounds,
    // or restore saved position if available.
    let mut custom_pos = false;
    let mut target_phys_pos: Option<(i32, i32)> = None;
    let (mut pos_x, mut pos_y) = (200.0 + cascade, 200.0 + cascade);
    if let Some((x, y)) = target_pos {
        pos_x = x as f64;
        pos_y = y as f64;
        custom_pos = true;
    } else if kind == "cal" {
        if let Some((x, y)) = settings.float_cal_position {
            pos_x = x as f64;
            pos_y = y as f64;
            custom_pos = true;
        }
    } else if kind == "analog" {
        if let Some((x, y)) = settings.float_analog_position {
            pos_x = x as f64;
            pos_y = y as f64;
            custom_pos = true;
        }
    } else if kind == "relax" {
        if let Some((x, y)) = settings.float_relax_position {
            pos_x = x as f64;
            pos_y = y as f64;
            custom_pos = true;
        }
    }

    if custom_pos {
        let px = pos_x as i32;
        let py = pos_y as i32;
        if let Ok(monitors) = app.available_monitors() {
            let found_mon = monitors.iter().find(|m| is_position_in_monitor(px, py, m));
            if let Some(m) = found_mon {
                target_phys_pos = Some((px, py));
                let sf = m.scale_factor();
                pos_x = px as f64 / sf;
                pos_y = py as f64 / sf;
            } else {
                custom_pos = false;
            }
        }
    }

    if !custom_pos {
        if let Ok(cursor) = app.cursor_position() {
            let mon = app
                .monitor_from_point(cursor.x, cursor.y)
                .ok()
                .flatten()
                .or_else(|| app.primary_monitor().ok().flatten());
            if let Some(mon) = mon {
                let sf = mon.scale_factor();
                let work_area = mon.work_area();
                let mpos = work_area.position;
                let msize = work_area.size;
                let win_w = wide * zoom * sf;
                let win_h = tall * zoom * sf;
                let margin = 12.0;
                let min_x = mpos.x as f64 + margin;
                let min_y = mpos.y as f64 + margin;
                let max_x = (mpos.x as f64 + msize.width as f64 - win_w - margin).max(min_x);
                let max_y = (mpos.y as f64 + msize.height as f64 - win_h - margin).max(min_y);
                let x = cursor.x - win_w / 2.0 + cascade;
                let y = cursor.y - win_h / 2.0 + cascade;
                pos_x = x.clamp(min_x, max_x) / sf;
                pos_y = y.clamp(min_y, max_y) / sf;
            }
        }
    }

    let builder = apply_test_webview2_args(WebviewWindowBuilder::new(app, &label, url))
        .title(title)
        .inner_size(wide, tall)
        .position(pos_x, pos_y)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .minimizable(true)
        .maximizable(false)
        .closable(true)
        .skip_taskbar(!settings.show_widgets_in_taskbar)
        .always_on_top(settings.always_on_top)
        .visible(true)
        .focused(true);
    match builder.build() {
        Ok(win) => {
            if let Some((px, py)) = target_phys_pos {
                let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                    px, py,
                )));
            }
            if kind == "cal" {
                let app_handle = app.clone();
                let _ = update_settings(&app_handle, |s| {
                    s.float_cal_open = true;
                    Ok(())
                });
            } else if kind == "analog" {
                if let Ok(hwnd) = win.hwnd() {
                    remember_analog_hwnd_zoom(hwnd.0 as isize, zoom);
                }
                let app_handle = app.clone();
                let _ = update_settings(&app_handle, |s| {
                    s.float_analog_open = true;
                    Ok(())
                });
            } else if kind == "timer" || kind == "sw" {
                let app_handle = app.clone();
                let l = label.clone();
                let k = kind.to_string();
                let initial_pos = target_phys_pos.or(Some((pos_x as i32, pos_y as i32)));
                let _ = update_settings(&app_handle, |s| {
                    if let Some(entry) = s.open_float_widgets.iter_mut().find(|w| w.label == l) {
                        if entry.position.is_none() {
                            entry.position = initial_pos;
                        }
                    } else {
                        s.open_float_widgets.push(SavedFloatWidget {
                            kind: k,
                            label: l,
                            position: initial_pos,
                        });
                    }
                    Ok(())
                });
            }
            remember_window_target(&win, wide.round() as u32, tall.round() as u32);
            clamp_window_to_monitors(&win);
            #[cfg(windows)]
            attach_window_drag_subclass(&win);
            let float_for_resize = win.clone();
            let float_label = win.label().to_string();
            let app_for_event = app.clone();
            let kind_for_event = kind.to_string();
            win.on_window_event(move |event| match event {
                WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                    restore_target_size(&float_for_resize);
                    #[cfg(windows)]
                    if kind_for_event == "analog" {
                        sync_analog_hit_region(&float_for_resize);
                    }
                }
                WindowEvent::Moved(pos) => {
                    if kind_for_event == "cal" {
                        let _ = update_settings(&app_for_event, |s| {
                            s.float_cal_position = Some((pos.x, pos.y));
                            Ok(())
                        });
                    } else if kind_for_event == "analog" {
                        let _ = update_settings(&app_for_event, |s| {
                            s.float_analog_position = Some((pos.x, pos.y));
                            Ok(())
                        });
                    } else if kind_for_event == "relax" {
                        let _ = update_settings(&app_for_event, |s| {
                            s.float_relax_position = Some((pos.x, pos.y));
                            Ok(())
                        });
                    } else if kind_for_event == "timer" || kind_for_event == "sw" {
                        let _ = update_settings(&app_for_event, |s| {
                            if let Some(entry) = s
                                .open_float_widgets
                                .iter_mut()
                                .find(|w| w.label == float_label)
                            {
                                entry.position = Some((pos.x, pos.y));
                            } else {
                                s.open_float_widgets.push(SavedFloatWidget {
                                    kind: kind_for_event.clone(),
                                    label: float_label.clone(),
                                    position: Some((pos.x, pos.y)),
                                });
                            }
                            Ok(())
                        });
                    }
                }
                WindowEvent::Destroyed => {
                    forget_float_target(&float_label);
                    if !APP_EXITING.load(Ordering::SeqCst) {
                        if kind_for_event == "cal" {
                            let cal_count = app_for_event
                                .webview_windows()
                                .keys()
                                .filter(|l| l.starts_with("float-cal-"))
                                .count();
                            if cal_count == 0 {
                                let _ = update_settings(&app_for_event, |s| {
                                    s.float_cal_open = false;
                                    Ok(())
                                });
                            }
                        } else if kind_for_event == "analog" {
                            let analog_count = app_for_event
                                .webview_windows()
                                .keys()
                                .filter(|l| l.starts_with("float-analog-"))
                                .count();
                            if analog_count == 0 {
                                let _ = update_settings(&app_for_event, |s| {
                                    s.float_analog_open = false;
                                    Ok(())
                                });
                            }
                        } else if kind_for_event == "timer" || kind_for_event == "sw" {
                            let _ = update_settings(&app_for_event, |s| {
                                s.open_float_widgets.retain(|w| w.label != float_label);
                                // Slots are reused: the next timer spawned
                                // into this label must not inherit
                                // click-through.
                                s.float_click_through.remove(&float_label);
                                Ok(())
                            });
                        }
                    }
                }
                _ => {}
            });
            if kind == "relax" {
                set_relax_widget_open(app, true);
            }
            info!("spawn_float: {} opened ({})", label, kind);
            reapply_click_through(app, &win);
            let _ = win.set_focus();
            Some(label)
        }
        Err(e) => {
            warn!("spawn_float: failed to build {}: {}", label, e);
            None
        }
    }
}

fn set_relax_widget_open(app: &AppHandle, open: bool) {
    if !open {
        let state = app.state::<AlarmState>();
        let mut playing = lock_or_recover(&state.relax_playing);
        let mut source = lock_or_recover(&state.relax_playing_source);
        if source.as_deref() == Some(RELAX_WIDGET_LABEL) {
            *playing = None;
            *source = None;
            *lock_or_recover(&state.relax_paused) = false;
        }
    }
    if let Err(error) = update_settings(app, |s| {
        s.float_relax_open = open;
        Ok(())
    }) {
        warn!("Could not save Relax widget state: {}", error);
    }
    let _ = app.emit("relax:widget-open", open);
    let _ = app.emit("tray-menu-state", collect_tray_menu_state(app));
}

// NOTE: These float/menu commands MUST be `async`. Sync commands run
// inline on the main thread inside WebView2's WebMessageReceived
// handler; creating a new webview from there re-enters WebView2 and
// leaves the tray/mini menus unresponsive (observed: menu closes and
// nothing spawns, afterwards no menu item reacts). Async commands run
// on the async runtime and the window creation is dispatched safely
// through the event loop instead.
#[tauri::command]
async fn spawn_float(app: AppHandle, kind: String) -> Option<String> {
    if kind == "relax" {
        let _lifecycle = MAIN_LIFECYCLE.lock().await;
        let label = spawn_float_window(&app, "relax");
        if label.is_some() {
            MAIN_REQUESTED.fetch_add(1, Ordering::AcqRel);
        }
        return label;
    }
    spawn_float_window(&app, kind.as_str())
}

#[tauri::command]
async fn send_relax_control(app: AppHandle, action: serde_json::Value) -> Result<(), String> {
    // Spectrum polling can stop immediately when the renderer is absent.
    if action.as_str() == Some("spectrum") {
        if MAIN_READY.load(Ordering::Acquire) {
            app.emit_to("main", "relax:control", action)
                .map_err(|error| error.to_string())?;
        }
        return Ok(());
    }
    let _lifecycle = MAIN_LIFECYCLE.lock().await;
    MAIN_REQUESTED.fetch_add(1, Ordering::AcqRel);
    load_main_window(&app).await?;
    app.emit_to("main", "relax:control", action)
        .map_err(|error| error.to_string())?;
    request_main_release(&app);
    Ok(())
}

#[tauri::command]
async fn close_relax_widget(app: AppHandle) -> Result<(), String> {
    if let Some(widget) = app.get_webview_window(RELAX_WIDGET_LABEL) {
        widget.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_window_position(window: WebviewWindow) -> (i32, i32) {
    window
        .outer_position()
        .map(|p| (p.x, p.y))
        .unwrap_or((0, 0))
}

#[tauri::command]
fn move_window(window: WebviewWindow, x: i32, y: i32) {
    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
        x, y,
    )));
    clamp_window_to_monitors(&window);
}

// Do not shape Mini with SetWindowRgn. WebView2 and the compositor must
// keep the same transparent surface when a menu or a skin changes focus.
#[cfg(windows)]
static MINI_MARGIN_PASS: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
fn cursor_in_mini_margin(window: &WebviewWindow, inset: f64) -> bool {
    let (Ok(pointer), Ok(origin), Ok(size), Ok(scale)) = (
        window.cursor_position(),
        window.inner_position(),
        window.inner_size(),
        window.scale_factor(),
    ) else {
        return false;
    };
    let x = pointer.x - f64::from(origin.x);
    let y = pointer.y - f64::from(origin.y);
    let width = f64::from(size.width);
    let slot = (inset * scale).floor();
    (0.0..width).contains(&x)
        && (0.0..f64::from(size.height)).contains(&y)
        && (x < slot || x >= width - slot)
}

#[tauri::command]
async fn pass_mini_margin(window: WebviewWindow, inset: f64) -> Result<(), String> {
    if window.label() != "mini" || !(0.0..=112.0).contains(&inset) {
        return Ok(());
    }
    #[cfg(windows)]
    {
        // Only poll while the pointer is over a hidden control. WebView2
        // stops sending pointer events as soon as click-through is enabled.
        if !cursor_in_mini_margin(&window, inset) || MINI_MARGIN_PASS.swap(true, Ordering::AcqRel) {
            return Ok(());
        }
        tauri::async_runtime::spawn_blocking(move || {
            let result = window.set_ignore_cursor_events(true);
            if result.is_ok() {
                while window.is_visible().unwrap_or(false) && cursor_in_mini_margin(&window, inset)
                {
                    std::thread::sleep(std::time::Duration::from_millis(16));
                }
            }
            MINI_MARGIN_PASS.store(false, Ordering::Release);
            if lock_or_recover(&MINI_PREVIEW).is_none() {
                reapply_click_through(window.app_handle(), &window);
            }
            result.map_err(|err| err.to_string())
        })
        .await
        .map_err(|err| err.to_string())?
    }
    #[cfg(not(windows))]
    Ok(())
}

// WebView2 can lose mouse capture on activation. Track the physical button
// independently of focus so a drag continues outside the transparent bar.
#[tauri::command]
async fn drag_mini(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "mini" {
        return Err("Expected the Mini window".into());
    }
    #[cfg(not(windows))]
    return window.start_dragging().map_err(|err| err.to_string());

    #[cfg(windows)]
    tauri::async_runtime::spawn_blocking(move || {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

        let origin = window.outer_position().map_err(|err| err.to_string())?;
        let size = window.outer_size().map_err(|err| err.to_string())?;
        let mut start = POINT::default();
        if unsafe { GetCursorPos(&mut start) } == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let areas = get_all_work_areas();
        let mut last = (origin.x, origin.y);
        while unsafe { GetAsyncKeyState(i32::from(VK_LBUTTON)) } < 0 {
            let mut cursor = POINT::default();
            if unsafe { GetCursorPos(&mut cursor) } == 0 {
                break;
            }
            let x = origin.x + cursor.x - start.x;
            let y = origin.y + cursor.y - start.y;
            let mut rect = WinRect {
                left: x,
                top: y,
                right: x + size.width as i32,
                bottom: y + size.height as i32,
            };
            if EDGE_LIMITS_ENABLED.load(Ordering::Acquire) && !areas.is_empty() {
                clamp_rect_coords(&mut rect, &areas, true);
            }
            if (rect.left, rect.top) != last {
                window
                    .set_position(tauri::PhysicalPosition::new(rect.left, rect.top))
                    .map_err(|err| err.to_string())?;
                last = (rect.left, rect.top);
            }
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
        if last != (origin.x, origin.y) {
            remember_mini_position(&window);
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
fn set_window_size(
    window: WebviewWindow,
    width: i32,
    height: i32,
    recenter: Option<bool>,
    zoom: Option<f64>,
) {
    if let Some(z) = zoom {
        #[cfg(windows)]
        if let Ok(hwnd) = window.hwnd() {
            remember_analog_hwnd_zoom(hwnd.0 as isize, z);
        }
    }
    // Reject invalid values.
    // Wide display faces (Orbitron bold, seconds, AM/PM) grow the mini
    // bar past the old 2000px cap once zoom is applied.
    if width <= 0 || height <= 0 || width > 4096 || height > 4096 {
        return;
    }

    // Zoom-style resizes grow the window around its visual center so the
    // clock stays where the user placed it; the final position is clamped
    // to the monitor's work area so it never ends up partially off-screen
    // (e.g. near the bottom edge). Skipped for plain skin swaps, which keep
    // the top-left anchor.
    if recenter.unwrap_or(false) {
        if let (Ok(pos), Ok(old_size)) = (window.outer_position(), window.outer_size()) {
            let new_phys_width =
                (width as f64 * window.scale_factor().unwrap_or(1.0)).round() as i32;
            let new_phys_height =
                (height as f64 * window.scale_factor().unwrap_or(1.0)).round() as i32;

            // Keep the old center fixed under the new size.
            let mut new_x = pos.x + (old_size.width as i32 - new_phys_width) / 2;
            let mut new_y = pos.y + (old_size.height as i32 - new_phys_height) / 2;

            // Clamp fully inside the work area of the monitor that hosts
            // the window's (old) center.
            if let Ok(Some(monitor)) = window.current_monitor() {
                let wa = monitor.work_area();
                let wa_x = wa.position.x;
                let wa_y = wa.position.y;
                let wa_w = wa.size.width as i32;
                let wa_h = wa.size.height as i32;
                if new_x < wa_x {
                    new_x = wa_x;
                }
                if new_y < wa_y {
                    new_y = wa_y;
                }
                if new_x + new_phys_width > wa_x + wa_w {
                    new_x = wa_x + wa_w - new_phys_width;
                }
                if new_y + new_phys_height > wa_y + wa_h {
                    new_y = wa_y + wa_h - new_phys_height;
                }
            }

            let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                new_x, new_y,
            )));
        }
    }

    // Store the target size so the matching window's resize handler can
    // re-apply it when DPI scaling tries to corrupt the window size.
    remember_window_target(&window, width as u32, height as u32);
    // Use Logical size so Tauri calculates the correct physical size
    // for the monitor the window is currently on.
    let _ = window.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
        width as f64,
        height as f64,
    )));
    // The full control span must fit after a skin or font change at an edge.
    if window.label() == "mini" && EDGE_LIMITS_ENABLED.load(Ordering::Acquire) {
        clamp_window_to_monitors(&window);
    }
    #[cfg(windows)]
    if window.label().starts_with("float-analog") {
        sync_analog_hit_region(&window);
    }
}

#[tauri::command]
fn toggle_always_on_top(window: WebviewWindow) -> bool {
    let is_on_top = window.is_always_on_top().unwrap_or(false);
    let _ = window.set_always_on_top(!is_on_top);
    !is_on_top
}

// ─────────────────────────────────────────────────────────────
// Help menu support (tray "Help" section)
// ─────────────────────────────────────────────────────────────

// Where the compiled open-taskbar-settings.exe can be found:
// - Dev: OUT_DIR from build.rs (CC_OPEN_TASKBAR_HELPER env, baked at
//   compile time by cargo:rustc-env).
// - Packaged: the NSIS installer ships it via tauri.conf.json `resources`
//   (resources/open-taskbar-settings.exe under the resource dir).
fn resolve_taskbar_helper(app: &AppHandle) -> Option<std::path::PathBuf> {
    let env_path = option_env!("CC_OPEN_TASKBAR_HELPER");
    if let Some(p) = env_path {
        let path = std::path::PathBuf::from(p);
        if path.exists() {
            return Some(path);
        }
    }
    // Packaged: bundled resource next to the install dir.
    if let Ok(res_dir) = app.path().resource_dir() {
        let res = res_dir.join("open-taskbar-settings.exe");
        if res.exists() {
            return Some(res);
        }
    }
    // Dev/fallback: next to the current executable.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let beside = dir.join("open-taskbar-settings.exe");
            if beside.exists() {
                return Some(beside);
            }
        }
    }
    None
}

/// Open Windows taskbar settings on the tray-icon page. Uses the
/// OpenTaskbarSettings.exe helper (build.rs compiles CyberLauncher's C#
/// source) which additionally navigates to the nested "Select which icons
/// appear on the taskbar" page on Win10 via UI Automation. Falls back to
/// ms-settings:taskbar when the helper is unavailable.
#[tauri::command]
fn open_taskbar_settings(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        if let Some(helper) = resolve_taskbar_helper(&app) {
            use std::os::windows::process::CommandExt;
            use std::process::Command;
            let _ = Command::new(helper)
                .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
                .spawn();
            return;
        }
        warn!("open_taskbar_settings: helper exe missing; falling back to ms-settings:taskbar");
    }

    let _ = open_external_url("ms-settings:taskbar".to_string());
}

static TRAY_PIN_TIP_AUTOMATIC: AtomicBool = AtomicBool::new(true);

fn tray_pin_tip_state_payload(app: &AppHandle) -> serde_json::Value {
    let settings = load_settings(app);
    serde_json::json!({
        "theme": settings.theme,
        "language": settings.language,
        "uiScale": settings.ui_scale,
        "automatic": TRAY_PIN_TIP_AUTOMATIC.load(Ordering::Acquire),
    })
}

/// Re-sends localized state to auxiliary windows that are already visible, so
/// a language change does not wait for the next time they are shown.
fn refresh_auxiliary_language(app: &AppHandle, language: &str) {
    if app
        .get_webview_window("tray_pin_tip")
        .is_some_and(|tip| tip.is_visible().unwrap_or(false))
    {
        let _ = app.emit("tray-pin-tip-state", tray_pin_tip_state_payload(app));
    }

    if MINI_TIP_OPEN.load(Ordering::Acquire) {
        let payload = MINI_TIP_LAST_PAYLOAD.lock().ok().and_then(|mut last| {
            let data = last.as_mut()?;
            if let Some(obj) = data.as_object_mut() {
                obj.insert(
                    "language".to_string(),
                    serde_json::Value::String(language.to_string()),
                );
            }
            Some(data.clone())
        });
        if let Some(payload) = payload {
            let _ = app.emit("tip:payload", payload);
        }
    }
}

fn tray_pin_tip_monitor(app: &AppHandle, tip: &WebviewWindow) -> Option<tauri::Monitor> {
    use tauri::{Position, Size};
    let anchor = app
        .tray_by_id("main")
        .and_then(|tray| tray.rect().ok().flatten())
        .and_then(|rect| match (rect.position, rect.size) {
            (Position::Physical(p), Size::Physical(s)) => {
                Some((p.x + s.width as i32 / 2, p.y + s.height as i32 / 2))
            }
            (Position::Logical(p), Size::Logical(s)) => Some((
                (p.x + s.width / 2.0).round() as i32,
                (p.y + s.height / 2.0).round() as i32,
            )),
            _ => None,
        })
        .or_else(|| {
            app.cursor_position()
                .ok()
                .map(|p| (p.x.round() as i32, p.y.round() as i32))
        });
    anchor
        .and_then(|(x, y)| app.monitor_from_point(x as f64, y as f64).ok().flatten())
        .or_else(|| tip.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
}

fn position_tray_pin_tip(tip: &WebviewWindow, logical_h: f64) {
    let Some(mon) = tray_pin_tip_monitor(tip.app_handle(), tip) else {
        return;
    };
    let scale = mon.scale_factor();
    let area = mon.work_area();
    let logical_w = 468.0;
    let clamped_h = logical_h.clamp(240.0, 528.0);
    let phys_w = (logical_w * scale).round() as i32;
    let phys_h = (clamped_h * scale).round() as i32;
    let margin = (12.0 * scale).round() as i32;
    let max_x = area.position.x + area.size.width as i32 - phys_w - margin;
    let max_y = area.position.y + area.size.height as i32 - phys_h - margin;
    let pos_x = max_x.max(area.position.x);
    let pos_y = max_y.max(area.position.y);

    let _ = tip.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: phys_w as u32,
        height: phys_h as u32,
    }));
    let _ = tip.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
        pos_x, pos_y,
    )));
}

/// The window keeps 44 px of transparent bleed for the card shadow. Windows
/// hit-tests the whole window, so the bleed would block the tray icons below
/// the card. Watch the cursor while the tip is visible: inside the card the
/// tip takes the mouse, outside clicks pass through to the windows below.
#[cfg(target_os = "windows")]
fn start_tray_pin_tip_hover_watch(app: &AppHandle, win: &tauri::WebviewWindow) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows_sys::Win32::Foundation::{HWND, POINT, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetWindowRect, IsWindow, IsWindowVisible,
    };
    static PIN_TIP_HOVER_GEN: AtomicU64 = AtomicU64::new(0);
    let Ok(hwnd) = win.hwnd() else { return };
    let hwnd_raw = hwnd.0 as isize;
    let pad = (44.0 * win.scale_factor().unwrap_or(1.0)).round() as i32;
    let generation = PIN_TIP_HOVER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = win.set_ignore_cursor_events(true);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut interactive = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));
            if PIN_TIP_HOVER_GEN.load(Ordering::SeqCst) != generation {
                break;
            }
            let hwnd = hwnd_raw as HWND;
            let inside = unsafe {
                if IsWindow(hwnd) == 0 {
                    break;
                }
                if IsWindowVisible(hwnd) == 0 {
                    continue;
                }
                let mut rect: RECT = std::mem::zeroed();
                let mut pt: POINT = std::mem::zeroed();
                if GetWindowRect(hwnd, &mut rect) == 0 || GetCursorPos(&mut pt) == 0 {
                    continue;
                }
                pt.x >= rect.left + pad
                    && pt.x <= rect.right - pad
                    && pt.y >= rect.top + pad
                    && pt.y <= rect.bottom - pad
            };
            if inside == interactive {
                continue;
            }
            interactive = inside;
            if let Some(tip) = app.get_webview_window("tray_pin_tip") {
                let _ = tip.set_ignore_cursor_events(!inside);
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_tray_pin_tip_hover_watch(_app: &AppHandle, _win: &tauri::WebviewWindow) {}

async fn show_tray_pin_tip_window(app: &AppHandle, automatic: bool) {
    let current = load_settings(app);
    if automatic && (!current.onboarding_done || current.has_seen_tray_pin_tip) {
        return;
    }
    TRAY_PIN_TIP_AUTOMATIC.store(automatic, Ordering::Release);
    let Some(tip) = load_auxiliary_window(app, "tray_pin_tip").await else {
        return;
    };
    let latest = load_settings(app);
    if automatic && (!latest.onboarding_done || latest.has_seen_tray_pin_tip) {
        hide_auxiliary_window(app, "tray_pin_tip");
        return;
    }
    position_tray_pin_tip(&tip, 360.0);
    start_tray_pin_tip_hover_watch(app, &tip);
    let _ = app.emit("tray-pin-tip-state", tray_pin_tip_state_payload(app));
    reveal_tray_pin_tip(&tip);
}

/// Shows the tip without taking focus away from the app the user is using.
fn reveal_tray_pin_tip(tip: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = tip.hwnd() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        unsafe {
            ShowWindow(hwnd.0 as _, SW_SHOWNOACTIVATE);
        }
        return;
    }
    let _ = tip.show();
}

/// Manual entry from the tray menu: opens the standalone popup without
/// offering to remember the dismissal.
#[tauri::command]
async fn show_tray_pin_tip(app: AppHandle) {
    show_tray_pin_tip_window(&app, false).await;
}

#[tauri::command]
fn get_tray_pin_tip_state(app: AppHandle) -> serde_json::Value {
    tray_pin_tip_state_payload(&app)
}

#[tauri::command]
fn resize_tray_pin_tip(app: AppHandle, height: f64) {
    if let Some(tip) = app.get_webview_window("tray_pin_tip") {
        position_tray_pin_tip(&tip, height);
    }
}

fn close_tray_pin_tip(app: &AppHandle, dont_show: bool) {
    if TRAY_PIN_TIP_AUTOMATIC.load(Ordering::Acquire) && dont_show {
        let _ = settings::update(app, |s| {
            s.has_seen_tray_pin_tip = true;
            Ok(())
        });
    }
    hide_auxiliary_window(app, "tray_pin_tip");
}

#[tauri::command]
fn dismiss_tray_pin_tip(app: AppHandle, dont_show: bool) {
    close_tray_pin_tip(&app, dont_show);
}

#[tauri::command]
fn open_tray_pin_settings(app: AppHandle, dont_show: bool) {
    close_tray_pin_tip(&app, dont_show);
    open_taskbar_settings(app);
}

/// Open the classic Windows "Date and Time" control panel applet
/// (timedate.cpl), the same dialog Windows shows from the taskbar
/// clock's context menu ("Adjust date/time" on Win10 / "Date/time
/// properties" on Win11). The applet name is a fixed string, so the
/// command exposes no injection surface.
#[tauri::command]
fn open_datetime_properties() {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        let _ = Command::new("control.exe")
            .arg("timedate.cpl")
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn();
    }
}

/// Validate an external URL before handing it to the OS handler. Only
/// https and ms-settings are accepted, and the value must parse as a URL
/// with no whitespace or control characters, so a prefix check cannot be
/// bypassed by smuggling a second command through shell metacharacters.
fn is_allowed_external_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    if trimmed.starts_with("https://") {
        return trimmed
            .get("https://".len()..)
            .is_some_and(|rest| !rest.is_empty() && !rest.starts_with('/'));
    }
    if trimmed.starts_with("ms-settings:") {
        return trimmed.get("ms-settings:".len()..).is_some_and(|rest| {
            !rest.is_empty() && !rest.starts_with('/') && !rest.starts_with('\\')
        });
    }
    false
}

/// Open an external URL with the OS default handler (ShellExecuteW). The
/// URL is passed as a single wide-string argument, never through `cmd`,
/// so metacharacters in the value cannot be interpreted as a second
/// command by an intermediate shell.
#[tauri::command]
fn open_external_url(url: String) -> bool {
    let parsed = url.trim();
    if !is_allowed_external_url(parsed) {
        warn!("open_external_url: rejected non-https url {:?}", parsed);
        return false;
    }

    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let wide: Vec<u16> = parsed.encode_utf16().chain(std::iter::once(0)).collect();
        let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                wide.as_ptr(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                SW_SHOWNORMAL,
            )
        };
        (result as isize) > 32
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = parsed;
        false
    }
}

// Build from the configured window definitions, off the Windows UI thread.
// Keep recently dismissed menus warm so moving between widgets doesn't
// repeatedly pay WebView2's startup cost.
static AUXILIARY_WINDOW_BUILD: tauri::async_runtime::Mutex<()> =
    tauri::async_runtime::Mutex::const_new(());
const AUXILIARY_WINDOW_IDLE: std::time::Duration = std::time::Duration::from_secs(15);
static AUXILIARY_WINDOW_GENERATIONS: Mutex<std::collections::BTreeMap<&'static str, u64>> =
    Mutex::new(std::collections::BTreeMap::new());
static ABOUT_UPDATE_CHECK: AtomicBool = AtomicBool::new(false);

// The native scheduler and widget can both ask for the same hidden renderer.
// Serialize requests through startup and destruction to keep one audio engine.
static MAIN_LIFECYCLE: tauri::async_runtime::Mutex<()> = tauri::async_runtime::Mutex::const_new(());
static MAIN_READY: AtomicBool = AtomicBool::new(false);
static MAIN_REQUESTED: AtomicU32 = AtomicU32::new(0);
static MAIN_RELEASE_DELAY: std::time::Duration = std::time::Duration::from_secs(15);

fn configure_main_window(main: &WebviewWindow) {
    let _ = main.set_maximizable(false);
    let win = main.clone();
    main.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } if !APP_EXITING.load(Ordering::SeqCst) => {
            api.prevent_close();
            // Alt+F4 is the suite-wide quit gesture: it leaves even when the X is
            // configured to hide to the tray, switch to Mini or ask.
            if alt_is_down() {
                exit_app(win.app_handle());
            } else {
                let _ = win.emit("main:close-requested", ());
            }
        }
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
            if win.is_minimized().unwrap_or(true) {
                return;
            }
            if let Ok(Some(monitor)) = win.current_monitor() {
                let work_area = monitor.work_area();
                if win.outer_position().ok() != Some(work_area.position)
                    || win.outer_size().ok() != Some(work_area.size)
                {
                    let _ = win.set_position(tauri::Position::Physical(work_area.position));
                    let _ = win.set_size(tauri::Size::Physical(work_area.size));
                }
            }
        }
        _ => {}
    });
}

// The caller holds MAIN_LIFECYCLE until the window has been shown or its
// message has been sent, so the idle timer cannot close it in between.
async fn load_main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if APP_EXITING.load(Ordering::Acquire) {
        return Err("CyberClock is exiting".into());
    }
    let window = if let Some(window) = app.get_webview_window("main") {
        window
    } else {
        MAIN_READY.store(false, Ordering::Release);
        let config = app
            .config()
            .app
            .windows
            .iter()
            .find(|window| window.label == "main")
            .ok_or("Missing Full Mode window configuration")?;
        let window = WebviewWindowBuilder::from_config(app, config)
            .map(apply_test_webview2_args)
            .and_then(|builder| builder.focused(false).build())
            .map_err(|error| error.to_string())?;
        configure_main_window(&window);
        window
    };
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        while !MAIN_READY.load(Ordering::Acquire) {
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
    })
    .await
    .map_err(|_| "Full Mode did not finish loading")?;
    Ok(window)
}

#[tauri::command]
fn main_ready(window: WebviewWindow) {
    if window.label() == "main" {
        MAIN_READY.store(true, Ordering::Release);
    }
}

fn request_main_release(app: &AppHandle) {
    if app.get_webview_window("main").is_none()
        || load_settings(app).window_mode == "full"
        || app.get_webview_window(RELAX_WIDGET_LABEL).is_some()
    {
        return;
    }
    let ticket = MAIN_REQUESTED
        .fetch_add(1, Ordering::AcqRel)
        .wrapping_add(1);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(MAIN_RELEASE_DELAY).await;
        let _lifecycle = MAIN_LIFECYCLE.lock().await;
        if MAIN_REQUESTED.load(Ordering::Acquire) == ticket && can_release_main(&app) {
            let _ = app.emit_to("main", "main:check-idle", ticket);
        }
    });
}

fn can_release_main(app: &AppHandle) -> bool {
    let state = app.state::<AlarmState>();
    MAIN_READY.load(Ordering::Acquire)
        && !APP_EXITING.load(Ordering::Acquire)
        && load_settings(app).window_mode != "full"
        && app.get_webview_window(RELAX_WIDGET_LABEL).is_none()
        && lock_or_recover(&state.relax_playing).is_none()
        && lock_or_recover(&state.active_alarm).is_none()
        && app
            .get_webview_window("main")
            .is_some_and(|window| matches!(window.is_visible(), Ok(false)))
}

#[tauri::command]
async fn release_idle_main(
    app: AppHandle,
    window: WebviewWindow,
    ticket: u32,
) -> Result<(), String> {
    let _lifecycle = MAIN_LIFECYCLE.lock().await;
    if window.label() != "main"
        || MAIN_REQUESTED.load(Ordering::Acquire) != ticket
        || !can_release_main(&app)
    {
        return Ok(());
    }
    window.destroy().map_err(|error| error.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while app.get_webview_window("main").is_some() {
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
    })
    .await
    .map_err(|_| "Full Mode did not close".to_string())
}

fn touch_auxiliary_window(label: &'static str) -> u64 {
    let mut generations = lock_or_recover(&AUXILIARY_WINDOW_GENERATIONS);
    let current = generations.entry(label).or_default();
    *current = current.wrapping_add(1);
    *current
}

async fn load_auxiliary_window(app: &AppHandle, label: &'static str) -> Option<WebviewWindow> {
    let _build = AUXILIARY_WINDOW_BUILD.lock().await;
    touch_auxiliary_window(label);
    if APP_EXITING.load(Ordering::SeqCst) {
        return None;
    }
    if let Some(window) = app.get_webview_window(label) {
        return Some(window);
    }
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == label)?;
    match WebviewWindowBuilder::from_config(app, config)
        .map(apply_test_webview2_args)
        .and_then(|builder| builder.focused(false).build())
    {
        Ok(window) => {
            if label == "tray_menu" {
                let win = window.clone();
                let app = app.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::Focused(false) = event {
                        let win = win.clone();
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                            if win.is_visible().unwrap_or(false)
                                && !win.is_focused().unwrap_or(false)
                            {
                                hide_tray_menu(app);
                            }
                        });
                    }
                });
            }
            Some(window)
        }
        Err(error) => {
            warn!("Could not open {}: {}", label, error);
            None
        }
    }
}

fn hide_auxiliary_window(app: &AppHandle, label: &'static str) {
    let generation = touch_auxiliary_window(label);
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    #[cfg(target_os = "windows")]
    if label == "mini_tip" {
        hide_mini_tip_hwnd();
    }
    let _ = window.hide();
    release_auxiliary_window_later(app, label, generation);
}

fn release_auxiliary_window_later(app: &AppHandle, label: &'static str, generation: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(AUXILIARY_WINDOW_IDLE).await;
        let on_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            let current = lock_or_recover(&AUXILIARY_WINDOW_GENERATIONS)
                .get(label)
                .copied();
            if current != Some(generation) {
                return;
            }
            let Ok(_build) = AUXILIARY_WINDOW_BUILD.try_lock() else {
                release_auxiliary_window_later(&on_main, label, generation);
                return;
            };
            if let Some(window) = on_main.get_webview_window(label) {
                if window.is_visible().is_ok_and(|visible| !visible) {
                    if label == "mini_tip" {
                        MINI_TIP_HWND.store(0, Ordering::Release);
                    }
                    let _ = window.destroy();
                }
            }
        });
    });
}

fn open_window_allowed(name: &str) -> bool {
    matches!(name, "about" | "main" | "mini") || name.starts_with("float-")
}

#[tauri::command]
async fn open_window(app: AppHandle, name: String) -> bool {
    if !open_window_allowed(&name) {
        warn!("open_window: rejected label {:?}", name);
        return false;
    }
    // The About dialog is repositioned onto the invoking monitor on every
    // show; plain show() would leave it at its stale (primary) position.
    if name == "about" {
        return show_about_window(&app).await;
    }
    if name == "main" {
        return open_full_mode(&app, None).await;
    }
    if let Some(window) = app.get_webview_window(&name) {
        let _ = window.show();
        reapply_click_through(&app, &window);
        let _ = window.set_focus();
        refresh_taskbar_tab(&window);
        return true;
    }
    false
}

/// Show the dedicated About window centered on the monitor it was invoked
/// from. Every entry point (main settings, mini menu, tray menu) is a pointer
/// click, so the monitor under the cursor identifies the invoking display;
/// fall back to the monitor holding a visible clock window, then primary.
async fn show_about_window(app: &AppHandle) -> bool {
    let Some(win) = load_auxiliary_window(app, "about").await else {
        return false;
    };
    let reference = app
        .cursor_position()
        .ok()
        .and_then(|pos| app.monitor_from_point(pos.x, pos.y).ok().flatten())
        .or_else(|| {
            // No usable cursor reading: center on the monitor of the first
            // *visible* clock or widget window instead.
            app.webview_windows()
                .into_iter()
                .find(|(lbl, w)| {
                    (lbl == "main" || lbl == "mini" || lbl.starts_with("float-"))
                        && w.is_visible().unwrap_or(false)
                })
                .and_then(|(_, w)| w.current_monitor().ok().flatten())
        })
        .or_else(|| win.primary_monitor().ok().flatten());

    if let Some(m) = reference {
        let target_scale = m.scale_factor();
        // The window's physical size belongs to the monitor it currently sits
        // on. Crossing a DPI boundary makes Windows resize it to keep its
        // logical size (and re-anchor it), so convert that physical size to
        // the logical one and re-scale it to the target monitor before
        // centering, otherwise the dialog lands off-center on mixed-DPI
        // setups.
        let cur_scale = win
            .current_monitor()
            .ok()
            .flatten()
            .map(|mon| mon.scale_factor())
            .unwrap_or(target_scale);
        let (logical_w, logical_h) = match win.outer_size() {
            Ok(s) if s.width > 100 && s.height > 100 => {
                (s.width as f64 / cur_scale, s.height as f64 / cur_scale)
            }
            // Matches `width`/`height` for the About window in tauri.conf.json.
            // Keep both in step: this is the fallback when the window has not
            // been measured yet, and a mismatch makes the first open flash at
            // the old size before centering.
            _ => (570.0, 457.0),
        };
        let size = tauri::PhysicalSize {
            width: (logical_w * target_scale).round() as u32,
            height: (logical_h * target_scale).round() as u32,
        };
        let work = m.work_area();
        let x = work.position.x + (work.size.width as i32 - size.width as i32) / 2;
        let y = work.position.y + (work.size.height as i32 - size.height as i32) / 2;

        // Moving the window may fire a DPI change that re-applies Windows'
        // own rect; fix the size and re-assert the centered position after.
        let center = tauri::PhysicalPosition::new(x, y);
        let _ = win.set_position(tauri::Position::Physical(center));
        let _ = win.set_size(tauri::Size::Physical(size));
        let _ = win.set_position(tauri::Position::Physical(center));
    }
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit("about:opened", ());
    refresh_taskbar_tab(&win);
    true
}

#[tauri::command]
fn take_about_update_check() -> bool {
    ABOUT_UPDATE_CHECK.swap(false, Ordering::AcqRel)
}

fn hide_window_allowed(name: &str) -> bool {
    matches!(name, "about" | "main" | "mini") || name.starts_with("float-")
}

#[tauri::command]
fn hide_window(app: AppHandle, name: String) -> bool {
    if !hide_window_allowed(&name) {
        warn!("hide_window: rejected label {:?}", name);
        return false;
    }
    if let Some(window) = app.get_webview_window(&name) {
        if name == "about" {
            let _ = window.close();
            return true;
        }
        let _ = window.hide();
        if name == "main" || name == "mini" {
            broadcast_active_window(&app, "none");
        }
        return true;
    }
    false
}

// ─────────────────────────────────────────────────────────────
// Taskbar tab registration (Windows)
// ─────────────────────────────────────────────────────────────
// On Windows, tao stamps every top-level window with WS_EX_APPWINDOW
// and implements skipTaskbar as a single ITaskbarList::DeleteTab call
// at window creation, discarding the result. That one-shot message
// cannot land when the taskbar does not exist yet: with Start with
// Windows, CyberClock frequently comes up before Explorer finishes
// creating the taskbar, so the registration is lost and the visible
// mini clock keeps a regular taskbar button forever (Explorer also
// drops all registrations when it restarts).
//
// Re-assert the registration after every show of these windows, and
// poll briefly on other platforms no-ops.

/// Re-assert the taskbar tab state of a window: skip-taskbar labels
/// get DeleteTab again, the main window gets its tab back (AddTab).
fn refresh_taskbar_tab(win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        let _ = win.set_skip_taskbar(win.label() != "main");
    }
    #[cfg(not(target_os = "windows"))]
    let _ = win;
}

/// Self-healing poll: re-assert the tab state of every VISIBLE window
/// a few times a minute. Covers the boot race (taskbar created after
/// us) and Explorer restarts, where all DeleteTab/AddTab registrations
/// are lost. Hidden windows have no tab to fix; their next show()
/// re-asserts through `refresh_taskbar_tab`.
#[cfg(target_os = "windows")]
fn spawn_taskbar_tab_poll(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        for label in ["main", "mini", "menu", "tray_menu", "about", "mini_tip"] {
            if let Some(win) = app.get_webview_window(label) {
                if win.is_visible().unwrap_or(false) {
                    refresh_taskbar_tab(&win);
                }
            }
        }
    });
}

fn is_position_in_monitor(x: i32, y: i32, monitor: &tauri::Monitor) -> bool {
    let pos = monitor.position();
    let size = monitor.size();
    x >= pos.x && x < pos.x + size.width as i32 && y >= pos.y && y < pos.y + size.height as i32
}

fn find_monitor_for_window(window: &WebviewWindow) -> Option<(usize, tauri::Monitor)> {
    let monitors = window.available_monitors().ok()?;

    // First try using Tauri's native current_monitor()
    if let Ok(Some(current_mon)) = window.current_monitor() {
        if let Some(current_name) = current_mon.name() {
            if let Some(idx) = monitors.iter().position(|m| m.name() == Some(current_name)) {
                return Some((idx, current_mon));
            }
        }
    }

    // Fallback: Use window's center position to find the monitor
    if let Ok(pos) = window.outer_position() {
        if let Ok(size) = window.outer_size() {
            let center_x = pos.x + (size.width as i32 / 2);
            let center_y = pos.y + (size.height as i32 / 2);

            for (idx, m) in monitors.iter().enumerate() {
                if is_position_in_monitor(center_x, center_y, m) {
                    return Some((idx, m.clone()));
                }
            }
        }
    }

    None
}

#[derive(Clone, Copy, Debug)]
struct WinRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[allow(dead_code)]
impl WinRect {
    fn width(&self) -> i32 {
        self.right - self.left
    }
    fn height(&self) -> i32 {
        self.bottom - self.top
    }
    fn overlaps_vertical(&self, top: i32, bottom: i32) -> bool {
        self.top < bottom && self.bottom > top
    }
    fn overlaps_horizontal(&self, left: i32, right: i32) -> bool {
        self.left < right && self.right > left
    }
    fn intersection_area(&self, other: &WinRect) -> i64 {
        let ix0 = self.left.max(other.left);
        let ix1 = self.right.min(other.right);
        let iy0 = self.top.max(other.top);
        let iy1 = self.bottom.min(other.bottom);
        if ix1 > ix0 && iy1 > iy0 {
            (ix1 - ix0) as i64 * (iy1 - iy0) as i64
        } else {
            0
        }
    }
    fn distance_squared_to_point(&self, px: i32, py: i32) -> i64 {
        let dx = if px < self.left {
            self.left - px
        } else if px > self.right {
            px - self.right
        } else {
            0
        };
        let dy = if py < self.top {
            self.top - py
        } else if py > self.bottom {
            py - self.bottom
        } else {
            0
        };
        (dx as i64) * (dx as i64) + (dy as i64) * (dy as i64)
    }
    fn contains_point(&self, px: i32, py: i32) -> bool {
        px >= self.left && px < self.right && py >= self.top && py < self.bottom
    }
    fn is_covered_by(&self, wrect: &WinRect) -> bool {
        wrect.left <= self.left + 2
            && wrect.top <= self.top + 2
            && wrect.right >= self.right - 2
            && wrect.bottom >= self.bottom - 2
    }
}

/// Clamp a floating window (mini clock, timer, calendar, analog clock) to the
/// multi-monitor work areas. Across adjacent monitors, windows transition freely.
/// At edges where there is no adjacent monitor, window edges are clamped so they
/// cannot be dragged off-screen or lost in the void.
fn clamp_window_to_monitors(window: &WebviewWindow) -> bool {
    let app = window.app_handle();
    let settings = load_settings(app);
    let edge_limits = settings.mini_edge_limits;

    let (pos, size) = match (window.outer_position(), window.outer_size()) {
        (Ok(p), Ok(s)) => (p, s),
        _ => return false,
    };

    #[cfg(windows)]
    let work_areas = get_all_work_areas();
    #[cfg(not(windows))]
    let work_areas: Vec<WinRect> = match window.available_monitors() {
        Ok(monitors) if !monitors.is_empty() => monitors
            .iter()
            .map(|m| {
                let wa = m.work_area();
                WinRect {
                    left: wa.position.x,
                    top: wa.position.y,
                    right: wa.position.x + wa.size.width as i32,
                    bottom: wa.position.y + wa.size.height as i32,
                }
            })
            .collect(),
        _ => return false,
    };

    if work_areas.is_empty() {
        return false;
    }

    let win_w = size.width as i32;
    let win_h = size.height as i32;
    if win_w <= 0 || win_h <= 0 {
        return false;
    }

    let mut cur = WinRect {
        left: pos.x,
        top: pos.y,
        right: pos.x + win_w,
        bottom: pos.y + win_h,
    };

    if clamp_rect_coords(&mut cur, &work_areas, edge_limits) {
        let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            cur.left, cur.top,
        )));
        return true;
    }

    false
}

fn clamp_rect_coords(cur: &mut WinRect, work_areas: &[WinRect], edge_limits: bool) -> bool {
    let orig = *cur;
    let win_w = cur.right - cur.left;
    let win_h = cur.bottom - cur.top;
    if win_w <= 0 || win_h <= 0 || work_areas.is_empty() {
        return false;
    }

    // Up to 2 iterations for multi-axis stability
    for _ in 0..2 {
        let center_x = cur.left + win_w / 2;
        let center_y = cur.top + win_h / 2;

        // Find primary monitor: contains center, highest overlap, or nearest
        let primary_idx = {
            if let Some(idx) = work_areas.iter().position(|r| {
                center_x >= r.left && center_x < r.right && center_y >= r.top && center_y < r.bottom
            }) {
                idx
            } else {
                let (best_idx, best_overlap) = work_areas
                    .iter()
                    .enumerate()
                    .map(|(i, r)| (i, r.intersection_area(cur)))
                    .max_by_key(|&(_, a)| a)
                    .unwrap_or((0, 0));
                if best_overlap > 0 {
                    best_idx
                } else {
                    work_areas
                        .iter()
                        .enumerate()
                        .min_by_key(|(_, r)| r.distance_squared_to_point(center_x, center_y))
                        .map(|(i, _)| i)
                        .unwrap_or(0)
                }
            }
        };

        let primary = work_areas[primary_idx];

        if !edge_limits {
            // Safety fallback: if 100% disconnected from all screens, snap to nearest
            let total_overlap: i64 = work_areas.iter().map(|r| r.intersection_area(cur)).sum();
            if total_overlap == 0 {
                let target_x = cur
                    .left
                    .clamp(primary.left, (primary.right - win_w).max(primary.left));
                let target_y = cur
                    .top
                    .clamp(primary.top, (primary.bottom - win_h).max(primary.top));
                cur.left = target_x;
                cur.right = target_x + win_w;
                cur.top = target_y;
                cur.bottom = target_y + win_h;
            }
            break;
        }

        // Left boundary: if cur.left < primary.left, check if another monitor is adjacent to the left
        // spanning the window's vertical range [cur.top, cur.bottom].
        if cur.left < primary.left {
            let has_left_monitor = work_areas.iter().enumerate().any(|(i, r)| {
                i != primary_idx
                    && r.right >= primary.left - 16
                    && r.left < primary.left
                    && r.overlaps_vertical(cur.top, cur.bottom)
            });
            if !has_left_monitor {
                let shift = primary.left - cur.left;
                cur.left += shift;
                cur.right += shift;
            }
        }

        // Right boundary: if cur.right > primary.right, check if another monitor is adjacent to the right
        // spanning the window's vertical range [cur.top, cur.bottom].
        if cur.right > primary.right {
            let has_right_monitor = work_areas.iter().enumerate().any(|(i, r)| {
                i != primary_idx
                    && r.left <= primary.right + 16
                    && r.right > primary.right
                    && r.overlaps_vertical(cur.top, cur.bottom)
            });
            if !has_right_monitor {
                let shift = cur.right - primary.right;
                cur.left -= shift;
                cur.right -= shift;
            }
        }

        // Top boundary: if cur.top < primary.top, check if another monitor is adjacent above
        // spanning the window's horizontal range [cur.left, cur.right].
        if cur.top < primary.top {
            let has_top_monitor = work_areas.iter().enumerate().any(|(i, r)| {
                i != primary_idx
                    && r.bottom >= primary.top - 16
                    && r.top < primary.top
                    && r.overlaps_horizontal(cur.left, cur.right)
            });
            if !has_top_monitor {
                let shift = primary.top - cur.top;
                cur.top += shift;
                cur.bottom += shift;
            }
        }

        // Bottom boundary: if cur.bottom > primary.bottom, check if another monitor is adjacent below
        // spanning the window's horizontal range [cur.left, cur.right].
        if cur.bottom > primary.bottom {
            let has_bottom_monitor = work_areas.iter().enumerate().any(|(i, r)| {
                i != primary_idx
                    && r.top <= primary.bottom + 16
                    && r.bottom > primary.bottom
                    && r.overlaps_horizontal(cur.left, cur.right)
            });
            if !has_bottom_monitor {
                let shift = cur.bottom - primary.bottom;
                cur.top -= shift;
                cur.bottom -= shift;
            }
        }
    }

    cur.left != orig.left || cur.top != orig.top
}

#[cfg(windows)]
unsafe extern "system" fn enum_monitors_callback(
    hmonitor: windows_sys::Win32::Graphics::Gdi::HMONITOR,
    _hdc: windows_sys::Win32::Graphics::Gdi::HDC,
    _rect: *mut windows_sys::Win32::Foundation::RECT,
    lparam: windows_sys::Win32::Foundation::LPARAM,
) -> i32 {
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITORINFO};
    let list = &mut *(lparam as *mut Vec<WinRect>);
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if GetMonitorInfoW(hmonitor, &mut info) != 0 {
        list.push(WinRect {
            left: info.rcWork.left,
            top: info.rcWork.top,
            right: info.rcWork.right,
            bottom: info.rcWork.bottom,
        });
    }
    1
}

#[cfg(windows)]
fn get_all_work_areas() -> Vec<WinRect> {
    use windows_sys::Win32::Graphics::Gdi::EnumDisplayMonitors;
    let mut list = Vec::new();
    unsafe {
        EnumDisplayMonitors(
            std::ptr::null_mut(),
            std::ptr::null(),
            Some(enum_monitors_callback),
            &mut list as *mut _ as isize,
        );
    }
    list
}

// ─────────────────────────────────────────────────────────────
// Fullscreen App Monitor Watcher (Auto-hide widgets & mini clock)
// ─────────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
struct MonitorFullscreenInfo {
    rect: WinRect,
    is_fullscreen: bool,
}

static HIDDEN_BY_FULLSCREEN: OnceLock<Mutex<HashMap<String, WinRect>>> = OnceLock::new();

fn hidden_by_fullscreen_map() -> &'static Mutex<HashMap<String, WinRect>> {
    HIDDEN_BY_FULLSCREEN.get_or_init(|| Mutex::new(HashMap::new()))
}

fn restore_fullscreen_hidden_windows(app: &AppHandle) {
    let mut hidden = lock_or_recover(hidden_by_fullscreen_map());
    if hidden.is_empty() {
        return;
    }
    let settings = load_settings(app);
    for (label, _) in hidden.drain() {
        if label == "mini" {
            if settings.window_mode == "mini" {
                if let Some(win) = app.get_webview_window("mini") {
                    let _ = win.show();
                    reapply_click_through(app, &win);
                }
            }
        } else if label.starts_with("float-") {
            if let Some(win) = app.get_webview_window(&label) {
                let _ = win.show();
                reapply_click_through(app, &win);
            }
        }
    }
}

#[cfg(windows)]
fn get_monitors_fullscreen_state() -> Vec<MonitorFullscreenInfo> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetDesktopWindow, GetShellWindow, GetWindowLongW,
        GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, GWL_STYLE,
        WS_CAPTION, WS_EX_TRANSPARENT,
    };

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: HWND,
            dw_attribute: u32,
            pv_attribute: *mut std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    struct MonitorCollector {
        monitors: Vec<MonitorFullscreenInfo>,
    }

    unsafe extern "system" fn enum_monitors_fs_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        lparam: LPARAM,
    ) -> i32 {
        let collector = &mut *(lparam as *mut MonitorCollector);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info) != 0 {
            collector.monitors.push(MonitorFullscreenInfo {
                rect: WinRect {
                    left: info.rcMonitor.left,
                    top: info.rcMonitor.top,
                    right: info.rcMonitor.right,
                    bottom: info.rcMonitor.bottom,
                },
                is_fullscreen: false,
            });
        }
        1
    }

    let mut collector = MonitorCollector {
        monitors: Vec::new(),
    };

    unsafe {
        EnumDisplayMonitors(
            std::ptr::null_mut(),
            std::ptr::null(),
            Some(enum_monitors_fs_proc),
            &mut collector as *mut _ as isize,
        );
    }

    if collector.monitors.is_empty() {
        return Vec::new();
    }

    let my_pid = std::process::id();
    let shell_wnd = unsafe { GetShellWindow() };
    let desktop_wnd = unsafe { GetDesktopWindow() };

    struct WindowEnumData<'a> {
        collector: &'a mut MonitorCollector,
        my_pid: u32,
        shell_wnd: HWND,
        desktop_wnd: HWND,
    }

    unsafe extern "system" fn enum_windows_fs_proc(hwnd: HWND, lparam: LPARAM) -> i32 {
        let data = &mut *(lparam as *mut WindowEnumData);

        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }

        if hwnd == data.shell_wnd || hwnd == data.desktop_wnd {
            return 1;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == data.my_pid {
            return 1;
        }

        let mut cloaked: u32 = 0;
        let hr = DwmGetWindowAttribute(
            hwnd,
            14, // DWMWA_CLOAKED
            &mut cloaked as *mut _ as *mut std::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        );
        if hr == 0 && cloaked != 0 {
            return 1;
        }

        let mut class_buf = [0u16; 256];
        let len = GetClassNameW(hwnd, class_buf.as_mut_ptr(), 256);
        if len > 0 {
            let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
            if class_name == "Progman"
                || class_name == "WorkerW"
                || class_name == "Shell_TrayWnd"
                || class_name == "Shell_SecondaryTrayWnd"
            {
                return 1;
            }
        }

        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        if (ex_style as u32 & WS_EX_TRANSPARENT) != 0 {
            return 1;
        }

        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        if (style & WS_CAPTION) == WS_CAPTION {
            return 1;
        }

        let mut wrect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(hwnd, &mut wrect) == 0 {
            return 1;
        }

        let win_rect = WinRect {
            left: wrect.left,
            top: wrect.top,
            right: wrect.right,
            bottom: wrect.bottom,
        };

        let mut all_done = true;
        for mon in data.collector.monitors.iter_mut() {
            if mon.is_fullscreen {
                continue;
            }
            if mon.rect.is_covered_by(&win_rect) {
                mon.is_fullscreen = true;
            } else {
                all_done = false;
            }
        }

        if all_done {
            return 0;
        }

        1
    }

    let mut data = WindowEnumData {
        collector: &mut collector,
        my_pid,
        shell_wnd,
        desktop_wnd,
    };

    unsafe {
        EnumWindows(Some(enum_windows_fs_proc), &mut data as *mut _ as isize);
    }

    collector.monitors
}

#[cfg(not(windows))]
fn get_monitors_fullscreen_state() -> Vec<MonitorFullscreenInfo> {
    Vec::new()
}

fn check_fullscreen_widgets(app: &AppHandle) {
    let settings = load_settings(app);
    if !settings.hide_widgets_on_fullscreen {
        restore_fullscreen_hidden_windows(app);
        return;
    }

    let monitor_states = get_monitors_fullscreen_state();
    if monitor_states.is_empty() {
        return;
    }

    // 1. Check existing hidden windows: should any be restored because their monitor exited fullscreen?
    let mut to_restore = Vec::new();
    {
        let hidden = lock_or_recover(hidden_by_fullscreen_map());
        for (label, mon_rect) in hidden.iter() {
            if let Some(mon_state) = monitor_states
                .iter()
                .find(|m| m.rect.left == mon_rect.left && m.rect.top == mon_rect.top)
            {
                if !mon_state.is_fullscreen {
                    to_restore.push(label.clone());
                }
            } else {
                to_restore.push(label.clone());
            }
        }
    }

    for label in to_restore {
        let mut hidden = lock_or_recover(hidden_by_fullscreen_map());
        hidden.remove(&label);
        drop(hidden);

        if label == "mini" {
            if settings.window_mode == "mini" {
                if let Some(win) = app.get_webview_window("mini") {
                    let _ = win.show();
                    reapply_click_through(app, &win);
                }
            }
        } else if label.starts_with("float-") {
            if let Some(win) = app.get_webview_window(&label) {
                let _ = win.show();
                reapply_click_through(app, &win);
            }
        }
    }

    // 2. Check candidate windows that should be hidden because their monitor entered fullscreen
    for (label, win) in app.webview_windows() {
        if label != "mini" && !label.starts_with("float-") {
            continue;
        }

        let is_vis = win.is_visible().unwrap_or(false);
        if !is_vis {
            continue;
        }

        let (pos, size) = match (win.outer_position(), win.outer_size()) {
            (Ok(p), Ok(s)) => (p, s),
            _ => continue,
        };
        let center_x = pos.x + (size.width as i32 / 2);
        let center_y = pos.y + (size.height as i32 / 2);

        if let Some(mon) = monitor_states
            .iter()
            .find(|m| m.rect.contains_point(center_x, center_y))
        {
            if mon.is_fullscreen {
                let _ = win.hide();
                let mut hidden = lock_or_recover(hidden_by_fullscreen_map());
                hidden.insert(label.clone(), mon.rect);
                drop(hidden);

                if label == "mini" {
                    close_mini_context_menu(app.clone(), None);
                    hide_mini_tip(app.clone());
                }
            }
        }
    }
}

#[cfg(windows)]
fn analog_hit_root(hwnd: windows_sys::Win32::Foundation::HWND) -> Option<isize> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetAncestor, GetParent, GA_ROOT};
    let roots = lock_or_recover(analog_hit_roots());
    let self_key = hwnd as isize;
    if roots.contains(&self_key) {
        return Some(self_key);
    }
    unsafe {
        let root = GetAncestor(hwnd, GA_ROOT);
        let root_key = root as isize;
        if !root.is_null() && roots.contains(&root_key) {
            return Some(root_key);
        }
        let mut cur = hwnd;
        for _ in 0..8 {
            let parent = GetParent(cur);
            if parent.is_null() {
                break;
            }
            let key = parent as isize;
            if roots.contains(&key) {
                return Some(key);
            }
            cur = parent;
        }
    }
    None
}

/// True when the cursor is on the visible dial. The dial is a fixed CSS
/// circle centered in the window; zoom only grows the transparent margin.
#[cfg(windows)]
fn analog_cursor_on_dial(root: isize) -> bool {
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    // These two live in user32. windows-sys 0.61 does not export them from
    // the features this crate already enables.
    #[link(name = "user32")]
    extern "system" {
        fn ScreenToClient(hwnd: windows_sys::Win32::Foundation::HWND, lppoint: *mut POINT) -> i32;
        fn GetClientRect(hwnd: windows_sys::Win32::Foundation::HWND, lprect: *mut RECT) -> i32;
    }

    let root_hwnd = root as windows_sys::Win32::Foundation::HWND;
    let mut pt = POINT { x: 0, y: 0 };
    unsafe {
        if GetCursorPos(&mut pt) == 0 || ScreenToClient(root_hwnd, &mut pt) == 0 {
            return true;
        }
        let mut rc = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetClientRect(root_hwnd, &mut rc) == 0 {
            return true;
        }
        let w = (rc.right - rc.left) as f64;
        let h = (rc.bottom - rc.top) as f64;
        if w <= 1.0 || h <= 1.0 {
            return true;
        }
        let dpi = GetDpiForWindow(root_hwnd);
        let scale = if dpi == 0 { 1.0 } else { dpi as f64 / 96.0 };
        let zoom = get_analog_hwnd_zoom(root);
        let radius = ((ANALOG_PLATE_CSS_PX * zoom) / 2.0 - ANALOG_REGION_INSET_CSS_PX
            + ANALOG_DIAL_HIT_SLACK_CSS_PX)
            * scale;
        let dx = pt.x as f64 - w / 2.0;
        let dy = pt.y as f64 - h / 2.0;
        dx * dx + dy * dy <= radius * radius
    }
}

#[cfg(windows)]
fn subclass_analog_descendants(root: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::EnumChildWindows;
    unsafe {
        EnumChildWindows(root, Some(subclass_analog_child_cb), 0);
    }
}

#[cfg(windows)]
unsafe extern "system" fn subclass_analog_child_cb(
    hwnd: windows_sys::Win32::Foundation::HWND,
    _lparam: windows_sys::Win32::Foundation::LPARAM,
) -> i32 {
    use windows_sys::Win32::UI::Shell::SetWindowSubclass;
    SetWindowSubclass(hwnd, Some(window_drag_subclass_proc), 0xCC02, 0);
    1
}

#[cfg(windows)]
fn note_analog_hit_window(window: &WebviewWindow) {
    if !window.label().starts_with("float-analog") {
        return;
    }
    if let Ok(hwnd) = window.hwnd() {
        let raw = hwnd.0 as isize;
        lock_or_recover(analog_hit_roots()).insert(raw);
        subclass_analog_descendants(hwnd.0 as _);
        apply_analog_hit_tree(hwnd.0 as _, false);
    }
}

/// Clip the analog window to the dial. Hit-testing the square in
/// WM_NCHITTEST does not reach WebView2's child, so the transparent
/// margin still stole clicks. The window region does: pixels outside
/// the ellipse belong to whatever is behind. The menu clears the
/// region while it is open, because it is drawn in that margin.
#[cfg(windows)]
fn apply_analog_window_region(hwnd: windows_sys::Win32::Foundation::HWND, full: bool) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowRgn(
            hwnd: windows_sys::Win32::Foundation::HWND,
            hrgn: *mut core::ffi::c_void,
            redraw: i32,
        ) -> i32;
        fn GetWindowRect(hwnd: windows_sys::Win32::Foundation::HWND, lprect: *mut RECT) -> i32;
        fn GetClientRect(hwnd: windows_sys::Win32::Foundation::HWND, lprect: *mut RECT) -> i32;
        fn ClientToScreen(
            hwnd: windows_sys::Win32::Foundation::HWND,
            lppoint: *mut windows_sys::Win32::Foundation::POINT,
        ) -> i32;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn CreateRectRgn(x1: i32, y1: i32, x2: i32, y2: i32) -> *mut core::ffi::c_void;
        fn CreateEllipticRgn(x1: i32, y1: i32, x2: i32, y2: i32) -> *mut core::ffi::c_void;
        fn DeleteObject(ho: *mut core::ffi::c_void) -> i32;
    }

    unsafe {
        let mut rc = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(hwnd, &mut rc) == 0 {
            return;
        }
        let w = rc.right - rc.left;
        let h = rc.bottom - rc.top;
        if w <= 1 || h <= 1 {
            return;
        }
        if full {
            let rgn = CreateRectRgn(0, 0, w, h);
            if !rgn.is_null() && SetWindowRgn(hwnd, rgn, 0) == 0 {
                DeleteObject(rgn);
            }
            return;
        }
        let mut client = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let mut origin = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
        if GetClientRect(hwnd, &mut client) == 0 || ClientToScreen(hwnd, &mut origin) == 0 {
            return;
        }
        let cw = client.right - client.left;
        let ch = client.bottom - client.top;
        if cw <= 1 || ch <= 1 {
            return;
        }
        let dpi = GetDpiForWindow(hwnd);
        let scale = if dpi == 0 { 1.0 } else { dpi as f64 / 96.0 };
        let zoom = get_analog_hwnd_zoom(hwnd as isize);
        let mut d = (((ANALOG_PLATE_CSS_PX * zoom) - ANALOG_REGION_INSET_CSS_PX * 2.0
            + ANALOG_DIAL_HIT_SLACK_CSS_PX * 2.0)
            * scale)
            .round() as i32;
        d = d.min(cw).min(ch).max(1);
        // Region coordinates are window-relative. The dial is centered in
        // the client area, which is not always the window rectangle.
        let left = (origin.x - rc.left) + (cw - d) / 2;
        let top = (origin.y - rc.top) + (ch - d) / 2;
        let rgn = CreateEllipticRgn(left, top, left + d, top + d);
        if rgn.is_null() {
            return;
        }
        if SetWindowRgn(hwnd, rgn, 0) == 0 {
            DeleteObject(rgn);
        }
    }
}

/// Only the top-level window is clipped. A region on the WebView2 host
/// paints that host's white background along the top of the dial.
#[cfg(windows)]
fn apply_analog_hit_tree(root: windows_sys::Win32::Foundation::HWND, full: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::EnumChildWindows;
    apply_analog_window_region(root, full);
    unsafe {
        EnumChildWindows(root, Some(analog_region_child_cb), if full { 1 } else { 0 });
    }
}

#[cfg(windows)]
unsafe extern "system" fn analog_region_child_cb(
    hwnd: windows_sys::Win32::Foundation::HWND,
    lparam: windows_sys::Win32::Foundation::LPARAM,
) -> i32 {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetAncestor, GA_ROOT};

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowRect(hwnd: windows_sys::Win32::Foundation::HWND, lprect: *mut RECT) -> i32;
    }

    let root = GetAncestor(hwnd, GA_ROOT);
    if root.is_null() {
        return 1;
    }
    let mut root_rc = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let mut child_rc = root_rc;
    if GetWindowRect(root, &mut root_rc) == 0 || GetWindowRect(hwnd, &mut child_rc) == 0 {
        return 1;
    }
    let rw = root_rc.right - root_rc.left;
    let rh = root_rc.bottom - root_rc.top;
    let cw = child_rc.right - child_rc.left;
    let ch = child_rc.bottom - child_rc.top;
    if (cw - rw).abs() <= 8 && (ch - rh).abs() <= 8 {
        clear_window_region(hwnd);
    }
    let _ = lparam;
    1
}

#[cfg(windows)]
fn clear_window_region(hwnd: windows_sys::Win32::Foundation::HWND) {
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowRgn(
            hwnd: windows_sys::Win32::Foundation::HWND,
            hrgn: *mut core::ffi::c_void,
            redraw: i32,
        ) -> i32;
    }
    unsafe {
        SetWindowRgn(hwnd, std::ptr::null_mut(), 1);
    }
}

#[cfg(windows)]
fn sync_analog_hit_region(window: &WebviewWindow) {
    if !window.label().starts_with("float-analog") {
        return;
    }
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let raw = hwnd.0 as isize;
    let full = lock_or_recover(analog_menu_capture()).contains(&raw);
    apply_analog_hit_tree(hwnd.0 as _, full);
}

/// System move cursor (the four-arrow plus). The page cursor only lasts
/// until `startDragging` enters the system move loop.
#[cfg(windows)]
fn show_widget_drag_cursor() {
    #[link(name = "user32")]
    extern "system" {
        fn LoadCursorW(
            instance: *mut core::ffi::c_void,
            name: *const u16,
        ) -> *mut core::ffi::c_void;
        fn SetCursor(hcursor: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
    }
    // IDC_SIZEALL
    const IDC_SIZEALL: usize = 32646;
    unsafe {
        let cursor = LoadCursorW(std::ptr::null_mut(), IDC_SIZEALL as *const u16);
        if !cursor.is_null() {
            SetCursor(cursor);
        }
    }
}

#[cfg(windows)]
unsafe extern "system" fn window_drag_subclass_proc(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows_sys::Win32::Foundation::WPARAM,
    lparam: windows_sys::Win32::Foundation::LPARAM,
    uid_subclass: usize,
    _ref_data: usize,
) -> windows_sys::Win32::Foundation::LRESULT {
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        WM_CREATE, WM_ENTERSIZEMOVE, WM_ERASEBKGND, WM_EXITSIZEMOVE, WM_MOVING, WM_NCACTIVATE,
        WM_NCDESTROY, WM_NCHITTEST, WM_NCPAINT, WM_PARENTNOTIFY, WM_SETCURSOR,
    };

    // Both shaped windows draw their entire frame in WebView2. Windows
    // otherwise paints the inactive caption along Mini's region edges.
    let mini_root = MINI_DRAG_WINDOW
        .get()
        .is_some_and(|(id, _)| *id == hwnd as isize);
    if mini_root || analog_hit_root(hwnd).is_some() {
        if msg == WM_NCPAINT {
            return 0;
        }
        if msg == WM_NCACTIVATE {
            return 1;
        }
        if msg == WM_ERASEBKGND {
            return 1;
        }
    }

    // The analog window is a square larger than the dial. Clicks in that
    // margin (and in the square's corners outside the circle) pass through
    // to whatever is behind. The menu opens inside the same window, so while
    // it is up the full square stays live.
    if msg == WM_NCHITTEST {
        if let Some(root) = analog_hit_root(hwnd) {
            let menu_open = lock_or_recover(analog_menu_capture()).contains(&root);
            if !menu_open && !analog_cursor_on_dial(root) {
                return windows_sys::Win32::UI::WindowsAndMessaging::HTTRANSPARENT as _;
            }
        }
    }

    // WebView2 creates its input child after the page loads. Subclass it so
    // the same hit test runs on the window that actually receives the cursor.
    if msg == WM_PARENTNOTIFY {
        let event = (wparam & 0xFFFF) as u32;
        if event == WM_CREATE && analog_hit_root(hwnd).is_some() {
            let child = lparam as windows_sys::Win32::Foundation::HWND;
            if !child.is_null() {
                SetWindowSubclass(child, Some(window_drag_subclass_proc), 0xCC02, 0);
            }
        }
    }

    // The system move loop replaces the page's grabbing cursor with the
    // arrow on the first move. Put the closed hand back and keep it
    // there until the drag ends.
    if msg == WM_ENTERSIZEMOVE {
        WIDGET_DRAG_CURSOR.store(true, Ordering::Release);
        if let Some((_, app)) = MINI_DRAG_WINDOW
            .get()
            .filter(|(id, _)| *id == hwnd as isize)
        {
            *lock_or_recover(&MINI_DRAG_ORIGIN) = app
                .get_webview_window("mini")
                .and_then(|mini| mini.outer_position().ok())
                .map(|pos| (pos.x, pos.y));
        }
        show_widget_drag_cursor();
        hide_mini_tip_hwnd();
    }
    if msg == WM_EXITSIZEMOVE {
        WIDGET_DRAG_CURSOR.store(false, Ordering::Release);
        if let Some((_, app)) = MINI_DRAG_WINDOW
            .get()
            .filter(|(id, _)| *id == hwnd as isize)
        {
            let origin = lock_or_recover(&MINI_DRAG_ORIGIN).take();
            if let Some(mini) = app.get_webview_window("mini") {
                if origin
                    .is_some_and(|origin| mini.outer_position().is_ok_and(|p| (p.x, p.y) != origin))
                {
                    remember_mini_position(&mini);
                }
            }
        }
    }
    if msg == WM_SETCURSOR && WIDGET_DRAG_CURSOR.load(Ordering::Acquire) {
        show_widget_drag_cursor();
        return 1;
    }

    if msg == WM_MOVING {
        WIDGET_DRAG_CURSOR.store(true, Ordering::Release);
        show_widget_drag_cursor();
        hide_mini_tip_hwnd();
        if EDGE_LIMITS_ENABLED.load(Ordering::Acquire) {
            let rect = &mut *(lparam as *mut windows_sys::Win32::Foundation::RECT);
            let work_areas = get_all_work_areas();
            if !work_areas.is_empty() {
                let mut cur = WinRect {
                    left: rect.left,
                    top: rect.top,
                    right: rect.right,
                    bottom: rect.bottom,
                };
                if clamp_rect_coords(&mut cur, &work_areas, true) {
                    rect.left = cur.left;
                    rect.top = cur.top;
                    rect.right = cur.right;
                    rect.bottom = cur.bottom;
                }
            }
        }
        DefSubclassProc(hwnd, msg, wparam, lparam);
        return 1;
    }

    if msg == WM_NCDESTROY {
        let key = hwnd as isize;
        lock_or_recover(analog_hit_roots()).remove(&key);
        lock_or_recover(analog_menu_capture()).remove(&key);
        lock_or_recover(analog_hwnd_zooms()).remove(&key);
        RemoveWindowSubclass(hwnd, Some(window_drag_subclass_proc), uid_subclass);
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

#[cfg(windows)]
fn attach_window_drag_subclass(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        use windows_sys::Win32::UI::Shell::SetWindowSubclass;
        if window.label() == "mini" {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
                SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION,
            };
            // A decoration-free Tao HWND can still carry WS_CAPTION. Windows
            // paints the system icon at the left of a clipped caption on blur.
            unsafe {
                let style = GetWindowLongW(hwnd.0, GWL_STYLE) as u32;
                if style & WS_CAPTION != 0 {
                    SetWindowLongW(hwnd.0, GWL_STYLE, (style & !WS_CAPTION) as i32);
                    SetWindowPos(
                        hwnd.0,
                        std::ptr::null_mut(),
                        0,
                        0,
                        0,
                        0,
                        SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
                    );
                }
            }
            let _ = MINI_DRAG_WINDOW.set((hwnd.0 as isize, window.app_handle().clone()));
        }
        note_analog_hit_window(window);
        unsafe {
            SetWindowSubclass(hwnd.0 as _, Some(window_drag_subclass_proc), 0xCC01, 0);
        }
    }
}

/// While the analog context menu is open, clicks anywhere in its window
/// count. Otherwise only the visible dial does. Also subclasses WebView2
/// children, which may not exist yet at window creation.
#[tauri::command]
fn set_analog_menu_capture(window: WebviewWindow, capture: bool) {
    #[cfg(windows)]
    {
        if !window.label().starts_with("float-analog") {
            return;
        }
        if let Ok(hwnd) = window.hwnd() {
            let raw = hwnd.0 as isize;
            lock_or_recover(analog_hit_roots()).insert(raw);
            if capture {
                lock_or_recover(analog_menu_capture()).insert(raw);
            } else {
                lock_or_recover(analog_menu_capture()).remove(&raw);
            }
            subclass_analog_descendants(hwnd.0 as _);
            apply_analog_hit_tree(hwnd.0 as _, capture);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, capture);
    }
}

#[tauri::command]
fn clamp_current_window_to_monitors(window: WebviewWindow) -> bool {
    #[cfg(windows)]
    attach_window_drag_subclass(&window);
    clamp_window_to_monitors(&window)
}

#[cfg(not(windows))]
fn get_all_work_areas() -> Vec<WinRect> {
    Vec::new()
}

/// Relocate open mini clock and floating widgets to the center of the
/// active display (where the user's cursor currently is).
fn center_open_widgets_on_active_monitor(app: &AppHandle) {
    #[cfg(windows)]
    let active_work_area: Option<WinRect> = {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::Graphics::Gdi::{
            GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut pt = POINT { x: 0, y: 0 };
        unsafe {
            if GetCursorPos(&mut pt) != 0 {
                let mon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
                if !mon.is_null() {
                    let mut info = MONITORINFO {
                        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetMonitorInfoW(mon, &mut info) != 0 {
                        Some(WinRect {
                            left: info.rcWork.left,
                            top: info.rcWork.top,
                            right: info.rcWork.right,
                            bottom: info.rcWork.bottom,
                        })
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            }
        }
    };

    #[cfg(not(windows))]
    let active_work_area: Option<WinRect> = None;

    let target_wa = active_work_area.or_else(|| {
        let work_areas = get_all_work_areas();
        work_areas.first().copied()
    });

    let Some(wa) = target_wa else { return };
    let wa_w = wa.right - wa.left;
    let wa_h = wa.bottom - wa.top;
    if wa_w <= 0 || wa_h <= 0 {
        return;
    }

    let settings = load_settings(app);
    let is_mini = settings.window_mode != "full";

    // Categorize open windows into modular dashboard columns:
    // Column 1 (Bars): Mini clock (if active) + Timers & Stopwatches
    // Column 2 (Calendar): Floating Calendar
    // Column 3 (Analog): Floating Analog Clock
    let mut bars: Vec<(WebviewWindow, i32, i32)> = Vec::new();
    let mut cals: Vec<(WebviewWindow, i32, i32)> = Vec::new();
    let mut analogs: Vec<(WebviewWindow, i32, i32)> = Vec::new();

    if is_mini {
        if let Some(mini) = app.get_webview_window("mini") {
            let size = mini
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(260, 48));
            bars.push((mini, size.width as i32, size.height as i32));
        }
    }

    let mut float_windows = Vec::new();
    for (label, win) in app.webview_windows() {
        if label.starts_with("float-") && win.is_visible().unwrap_or(false) {
            float_windows.push(win);
        }
    }
    float_windows.sort_by(|a, b| a.label().cmp(b.label()));

    for win in float_windows {
        let label = win.label().to_string();
        if label.starts_with("float-cal") {
            let size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(286, 268));
            cals.push((win, size.width as i32, size.height as i32));
        } else if label.starts_with("float-analog") {
            let size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(316, 316));
            analogs.push((win, size.width as i32, size.height as i32));
        } else if label.starts_with("float-relax") {
            let size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(300, 176));
            bars.push((win, size.width as i32, size.height as i32));
        } else if label.starts_with("float-timer") {
            let size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(286, 92));
            bars.push((win, size.width as i32, size.height as i32));
        } else {
            let size = win
                .outer_size()
                .unwrap_or(tauri::PhysicalSize::new(286, 52));
            bars.push((win, size.width as i32, size.height as i32));
        }
    }

    let mut active_cols: Vec<Vec<(WebviewWindow, i32, i32)>> = Vec::new();
    if !bars.is_empty() {
        active_cols.push(bars);
    }
    if !cals.is_empty() {
        active_cols.push(cals);
    }
    if !analogs.is_empty() {
        active_cols.push(analogs);
    }

    if active_cols.is_empty() {
        return;
    }

    let col_gap = 16;
    let row_gap = 10;

    let total_width: i32 = active_cols
        .iter()
        .map(|col| col.iter().map(|(_, w, _)| *w).max().unwrap_or(0))
        .sum::<i32>()
        + (active_cols.len().saturating_sub(1) as i32) * col_gap;

    let max_height: i32 = active_cols
        .iter()
        .map(|col| {
            let heights_sum: i32 = col.iter().map(|(_, _, h)| *h).sum();
            let gaps: i32 = (col.len().saturating_sub(1) as i32) * row_gap;
            heights_sum + gaps
        })
        .max()
        .unwrap_or(0);

    let start_x = wa.left + ((wa_w - total_width).max(0)) / 2;
    let group_top_y = wa.top + ((wa_h - max_height).max(0)) / 2;

    let mut current_col_x = start_x;
    for col in active_cols {
        let col_w = col.iter().map(|(_, w, _)| *w).max().unwrap_or(0);
        let col_h: i32 = col.iter().map(|(_, _, h)| *h).sum::<i32>()
            + (col.len().saturating_sub(1) as i32) * row_gap;
        let col_top_y = group_top_y + (max_height - col_h).max(0) / 2;

        let mut curr_y = col_top_y;
        for (win, w, h) in col {
            let win_x = current_col_x + (col_w - w).max(0) / 2;
            let win_y = curr_y;

            let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                win_x, win_y,
            )));
            let _ = win.unminimize();
            let _ = win.show();
            reapply_click_through(app, &win);
            clamp_window_to_monitors(&win);

            let label = win.label().to_string();
            if label == "mini" {
                refresh_taskbar_tab(&win);
                remember_mini_position(&win);
            } else if label.starts_with("float-cal") {
                let _ = update_settings(app, |s| {
                    s.float_cal_position = Some((win_x, win_y));
                    Ok(())
                });
            } else if label.starts_with("float-analog") {
                let _ = update_settings(app, |s| {
                    s.float_analog_position = Some((win_x, win_y));
                    Ok(())
                });
            } else if label.starts_with("float-relax") {
                let _ = update_settings(app, |s| {
                    s.float_relax_position = Some((win_x, win_y));
                    Ok(())
                });
            }

            curr_y += h + row_gap;
        }

        current_col_x += col_w + col_gap;
    }

    let _ = app.emit("settings:updated", load_settings(app));
}

#[tauri::command]
fn center_open_widgets(app: AppHandle) {
    center_open_widgets_on_active_monitor(&app);
}

/// The monitor that currently holds the mouse pointer: the "active"
/// monitor, CyberLauncher style. Used when automatic display selection
/// is enabled so full mode opens wherever the user is working.
fn monitor_under_cursor(window: &WebviewWindow) -> Option<tauri::Monitor> {
    let pos = window.cursor_position().ok()?;
    window.available_monitors().ok()?.into_iter().find(|m| {
        let mp = m.position();
        let ms = m.size();
        let px = pos.x as i32;
        let py = pos.y as i32;
        px >= mp.x && px < mp.x + ms.width as i32 && py >= mp.y && py < mp.y + ms.height as i32
    })
}

/// Size and position the full clock on its monitor. Automatic mode
/// (CyberLauncher style) picks the monitor that holds the mouse
/// pointer; otherwise the preferred display from the Display tab is
/// used. Full mode fills the monitor's WORK AREA, so taskbars docked
/// on any edge are respected.
fn place_full_clock(main: &WebviewWindow, settings: &AppSettings) {
    let mut monitor = if settings.display_auto {
        monitor_under_cursor(main)
    } else {
        None
    };
    if monitor.is_none() {
        let display_id = settings.preferred_display_id.unwrap_or(0) as usize;
        monitor = main.available_monitors().ok().and_then(|monitors| {
            monitors
                .get(display_id)
                .or_else(|| monitors.first())
                .cloned()
        });
    }
    if let Some(m) = monitor {
        let work_area = m.work_area();
        info!(
            "place_full_clock: monitor {:?} work area {:?}",
            m.name(),
            (work_area.position, work_area.size)
        );
        let _ = main.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            work_area.position.x,
            work_area.position.y,
        )));
        let _ = main.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
            work_area.size.width,
            work_area.size.height,
        )));
    }
}

// ─────────────────────────────────────────────────────────────
// Clock accuracy (NTP drift check + warning notification)
// ─────────────────────────────────────────────────────────────
// A dead CMOS battery (or any timezone mishap) leaves the system clock
// wrong after boot, which silently corrupts every alarm and chime.
// This loop measures the drift against network time servers
// (read-only, no privileges) and sends a system notification when the
// deviation exceeds a minute, so a wrong clock is caught at startup
// instead of through mysterious errors later on.

/// Notify from this much drift on (60 s). Smaller deviations only show
/// in the settings readout.
const CLOCK_DRIFT_NOTIFY_MS: i64 = 60_000;

/// Send the drift notification at most once per process: a machine
/// with a dead battery would otherwise get a toast every 6 hours.
static CLOCK_DRIFT_NOTIFIED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// Persisted status of the last clock accuracy check (serializable
/// over IPC: `Measurement` itself is an internal type).
#[derive(Clone, serde::Serialize)]
pub struct ClockAccuracy {
    pub drift_ms: Option<i64>,
    pub checked_at: Option<i64>,
    pub source: Option<String>,
}

/// Run one measurement, persist the result, broadcast it to the
/// windows and (optionally) notify. Returns the status that the
/// caller (command or loop) can pass on.
fn run_clock_check(app: &AppHandle, notify_allowed: bool) -> ClockAccuracy {
    let status = |drift_ms: Option<i64>, source: Option<&str>| ClockAccuracy {
        drift_ms,
        checked_at: if drift_ms.is_some() {
            Some(Local::now().timestamp())
        } else {
            None
        },
        source: source.map(|s| s.to_string()),
    };

    match time_sync::measure() {
        Ok(m) => {
            let now = Local::now().timestamp();
            let _ = update_settings(app, |s| {
                s.clock_drift_ms = Some(m.drift_ms);
                s.clock_checked_at = Some(now);
                Ok(())
            });
            let _ = app.emit(
                "clock:accuracy",
                serde_json::json!({
                    "driftMs": m.drift_ms,
                    "checkedAt": now,
                    "source": m.source,
                }),
            );
            info!("clock accuracy: drift {} ms ({})", m.drift_ms, m.source);

            if m.drift_ms.abs() <= CLOCK_DRIFT_NOTIFY_MS {
                CLOCK_DRIFT_NOTIFIED.store(false, Ordering::SeqCst);
            } else if notify_allowed && !CLOCK_DRIFT_NOTIFIED.swap(true, Ordering::SeqCst) {
                send_clock_notification(app, m.drift_ms);
            }
            status(Some(m.drift_ms), Some(m.source))
        }
        Err(e) => {
            // Transient failures keep the last good persisted values;
            // this result only tells the requesting UI that the check
            // itself could not run.
            warn!("clock accuracy: no time source reachable: {}", e);
            let _ = app.emit(
                "clock:accuracy",
                serde_json::json!({ "driftMs": null, "checkedAt": null, "source": "unreachable" }),
            );
            status(None, Some("unreachable"))
        }
    }
}

/// Background loop: at boot the network often is not up yet when the
/// Run key fires, so retry for ~10 minutes; afterwards re-check every
/// 6 hours while auto-check is enabled.
fn clock_accuracy_loop(app: AppHandle) {
    for _ in 0..10 {
        if !load_settings(&app).clock_accuracy_enabled {
            break;
        }
        std::thread::sleep(std::time::Duration::from_secs(30));
        let s = load_settings(&app);
        if !s.clock_accuracy_enabled {
            break;
        }
        let check = run_clock_check(&app, true);
        if let Some(drift) = check.drift_ms {
            if s.clock_auto_sync
                && drift.abs() > CLOCK_DRIFT_NOTIFY_MS
                && is_time_sync_task_registered()
            {
                info!(
                    "clock accuracy: auto-syncing system clock due to drift of {} ms",
                    drift
                );
                let _ = sync_system_clock_internal(&app);
            }
            break;
        }
    }
    loop {
        std::thread::sleep(std::time::Duration::from_secs(6 * 3600));
        let s = load_settings(&app);
        if s.clock_accuracy_enabled {
            let check = run_clock_check(&app, true);
            if let Some(drift) = check.drift_ms {
                if s.clock_auto_sync
                    && drift.abs() > CLOCK_DRIFT_NOTIFY_MS
                    && is_time_sync_task_registered()
                {
                    info!("clock accuracy: auto-syncing system clock (periodic) due to drift of {} ms", drift);
                    let _ = sync_system_clock_internal(&app);
                }
            }
        }
    }
}

fn send_clock_notification(app: &AppHandle, drift_ms: i64) {
    use tauri_plugin_notification::NotificationExt;
    let drift = format_drift(drift_ms);
    let body = notifications::clock_drift_body(&display_language(app)).replace("{drift}", &drift);
    if let Err(e) = app
        .notification()
        .builder()
        .title("CyberClock")
        .body(&body)
        .show()
    {
        warn!("clock accuracy: notification failed: {}", e);
    }
}

/// Humanize a drift for the notification: "1.4 s", "5 min", "3 h",
/// "2 d" (units are language-neutral).
fn format_drift(ms: i64) -> String {
    let abs = ms.abs();
    if abs < 60_000 {
        format!("{:.1} s", abs as f64 / 1000.0)
    } else if abs < 3_600_000 {
        format!("{} min", abs / 60_000)
    } else if abs < 86_400_000 {
        format!("{} h", abs / 3_600_000)
    } else {
        format!("{} d", abs / 86_400_000)
    }
}

/// UI language for backend-generated text: the explicit setting wins,
/// "auto" falls back to the system UI language (English as last resort).
///
/// The accepted codes come from the frontend registry at runtime: the value is
/// only used to index the generated notification table, so an unknown code
/// simply falls back to the default row instead of needing a code list here.
fn display_language(app: &AppHandle) -> String {
    let setting = load_settings(app).language;
    if setting != "auto" && !setting.is_empty() {
        return setting;
    }
    system_ui_language()
}

#[cfg(target_os = "windows")]
fn system_ui_language() -> String {
    use windows_sys::Win32::Globalization::GetUserDefaultLocaleName;
    const BUF_LEN: usize = 85; // LOCALE_NAME_MAX_LENGTH
    let mut buf = [0u16; BUF_LEN];
    let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), BUF_LEN as i32) };
    if len > 1 {
        let locale = String::from_utf16_lossy(&buf[..(len - 1) as usize]);
        // The table is keyed by bare ISO 639-1 code, so drop the region.
        let code = locale.split(['-', '_']).next().unwrap_or("").to_lowercase();
        return code;
    }
    "en".to_string()
}

#[cfg(not(target_os = "windows"))]
fn system_ui_language() -> String {
    "en".to_string()
}

/// Manual "Check now": measures off-thread (a server timeout can take
/// seconds) and returns the persisted status.
#[tauri::command]
async fn check_clock_accuracy(app: AppHandle) -> ClockAccuracy {
    tauri::async_runtime::spawn_blocking(move || run_clock_check(&app, true))
        .await
        .unwrap_or_else(|_| ClockAccuracy {
            drift_ms: None,
            checked_at: None,
            source: Some("unreachable".to_string()),
        })
}

const TIME_SYNC_TASK_NAME: &str = "CyberClockTimeSync";

#[cfg(target_os = "windows")]
fn is_time_sync_task_registered() -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    // 1. Check if schtasks /query succeeds (which requires read permission on the task)
    let status = Command::new("schtasks.exe")
        .args(["/query", "/tn", TIME_SYNC_TASK_NAME])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .status();
    if let Ok(s) = status {
        if s.success() {
            return true;
        }
    }
    // 2. Also check if the task file exists in System32\Tasks
    std::path::Path::new(r"C:\Windows\System32\Tasks")
        .join(TIME_SYNC_TASK_NAME)
        .exists()
}

#[cfg(not(target_os = "windows"))]
fn is_time_sync_task_registered() -> bool {
    false
}

fn sync_system_clock_internal(app: &AppHandle) -> Result<ClockAccuracy, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        let has_task = is_time_sync_task_registered();
        let mut ran_ok = false;
        if has_task {
            info!(
                "sync_system_clock: triggering scheduled task {}",
                TIME_SYNC_TASK_NAME
            );
            let status = Command::new("schtasks.exe")
                .args(["/run", "/tn", TIME_SYNC_TASK_NAME])
                .creation_flags(0x0800_0000)
                .status();
            ran_ok = match status {
                Ok(s) => s.success(),
                Err(_) => false,
            };
        }

        if !ran_ok {
            info!("sync_system_clock: task run failed or not registered, invoking elevated cmd");
            let script = "Start-Process cmd.exe -ArgumentList '/c net start w32time & w32tm /resync /force' -Verb RunAs -WindowStyle Hidden -Wait";
            let status = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    script,
                ])
                .creation_flags(0x0800_0000)
                .status()
                .map_err(|e| format!("failed to launch elevated time sync: {}", e))?;
            if !status.success() {
                return Err("Time sync elevation canceled or failed".to_string());
            }
        }

        std::thread::sleep(std::time::Duration::from_millis(2000));
        let accuracy = run_clock_check(app, false);
        Ok(accuracy)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Unsupported operating system".to_string())
    }
}

#[tauri::command]
fn get_time_sync_task_status() -> bool {
    is_time_sync_task_registered()
}

/// PowerShell `-EncodedCommand` expects the command in UTF-16LE, base64.
#[cfg(target_os = "windows")]
fn encode_powershell_command(script: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|unit| unit.to_le_bytes())
        .collect();
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[tauri::command]
async fn setup_time_sync_task() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            use std::process::Command;
            let ps_script = format!(
                r#"$tn = '{0}'
$cmd = 'cmd.exe /c net start w32time & w32tm /resync /force'
schtasks.exe /create /tn $tn /tr $cmd /sc ONCE /st 00:00 /ru 'SYSTEM' /rl HIGHEST /f
try {{
    $svc = New-Object -ComObject 'Schedule.Service'
    $svc.Connect()
    $task = $svc.GetFolder('\').GetTask($tn)
    $sec = $task.GetSecurityDescriptor(0xF)
    if ($sec -and ($sec -notmatch ';;;AU\)')) {{
        $sec = $sec + '(A;;GRGX;;;AU)'
        $task.SetSecurityDescriptor($sec, 0)
    }}
}} catch {{}}
"#,
                TIME_SYNC_TASK_NAME
            );
            // Passed inline through -EncodedCommand: no predictable temp file
            // is ever written to disk before the elevated launch.
            let encoded = encode_powershell_command(&ps_script);
            let launcher = format!(
                "Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand {}' -Verb RunAs -WindowStyle Hidden -Wait",
                encoded
            );
            let _ = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    &launcher,
                ])
                .creation_flags(0x0800_0000)
                .status();

            std::thread::sleep(std::time::Duration::from_millis(500));
            Ok(is_time_sync_task_registered())
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err("Unsupported operating system".to_string())
        }
    })
    .await
    .unwrap_or_else(|_| Err("task setup thread crashed".to_string()))
}

#[tauri::command]
async fn remove_time_sync_task() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            use std::process::Command;
            let script = format!(
                "Start-Process schtasks.exe -ArgumentList '/delete /tn \"{}\" /f' -Verb RunAs -WindowStyle Hidden -Wait",
                TIME_SYNC_TASK_NAME
            );
            let _ = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    &script,
                ])
                .creation_flags(0x0800_0000)
                .output();

            Ok(!is_time_sync_task_registered())
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err("Unsupported operating system".to_string())
        }
    })
    .await
    .unwrap_or_else(|_| Err("task removal thread crashed".to_string()))
}

#[tauri::command]
async fn sync_system_clock(app: AppHandle) -> Result<ClockAccuracy, String> {
    tauri::async_runtime::spawn_blocking(move || sync_system_clock_internal(&app))
        .await
        .unwrap_or_else(|_| Err("sync thread crashed".to_string()))
}

// ─────────────────────────────────────────────────────────────
// Background loops (relax scheduler, monitor watcher)
// ─────────────────────────────────────────────────────────────

fn compute_next_relax_run(time_str: &str) -> chrono::DateTime<Local> {
    let parts: Vec<&str> = time_str.split(':').collect();
    if parts.len() != 2 {
        return Local::now();
    }
    let h: u32 = parts[0].parse().unwrap_or(22);
    let m: u32 = parts[1].parse().unwrap_or(0);

    let now = Local::now();
    let today_candidate = now
        .date_naive()
        .and_hms_opt(h, m, 0)
        .unwrap_or_else(|| now.naive_local());

    let today_dt = Local
        .from_local_datetime(&today_candidate)
        .single()
        .unwrap_or(now);

    if today_dt > now {
        today_dt
    } else {
        today_dt + chrono::Duration::days(1)
    }
}

fn relax_scheduler_loop(app: AppHandle) {
    loop {
        std::thread::sleep(std::time::Duration::from_secs(5));

        let settings = load_settings(&app);
        if !settings.relax_scheduler.enabled {
            continue;
        }

        let next_run = {
            let state = app.state::<AlarmState>();
            let mut next_run = lock_or_recover(&state.relax_next_run);
            *next_run.get_or_insert_with(|| compute_next_relax_run(&settings.relax_scheduler.time))
        };
        let now = Local::now();
        if now >= next_run {
            let result = tauri::async_runtime::block_on(trigger_scheduled_relax(
                &app,
                &settings.relax_scheduler,
            ));
            if let Err(error) = result {
                warn!("Could not start scheduled Relax; will retry: {error}");
                continue;
            }

            let repeat = settings.relax_scheduler.repeat;
            let state = app.state::<AlarmState>();
            let mut pending = lock_or_recover(&state.relax_next_run);
            if *pending != Some(next_run) {
                continue;
            }
            let current = load_settings(&app);
            if current.audio_muted {
                *pending = Some(now + chrono::Duration::minutes(1));
            } else if repeat > 0 {
                *pending = Some(now + chrono::Duration::minutes(repeat as i64));
            } else {
                if let Err(error) = update_settings(&app, |s| {
                    s.relax_scheduler.enabled = false;
                    Ok(())
                }) {
                    warn!("Could not disable one-shot Relax schedule: {error}");
                }
                let updated = load_settings(&app);
                let _ = app.emit("settings:updated", &updated);
                *pending = Some(now + chrono::Duration::days(365));
            }
        }
    }
}

async fn trigger_scheduled_relax(
    app: &AppHandle,
    schedule: &settings::RelaxSchedulerSettings,
) -> Result<(), String> {
    if load_settings(app).audio_muted {
        return Ok(());
    }
    let _lifecycle = MAIN_LIFECYCLE.lock().await;
    MAIN_REQUESTED.fetch_add(1, Ordering::AcqRel);
    load_main_window(app).await?;
    let current = load_settings(app);
    if current.relax_scheduler == *schedule && !current.audio_muted {
        app.emit_to(
            "main",
            "relax:trigger",
            serde_json::json!({
                "track": schedule.track,
                "duration": schedule.duration,
            }),
        )
        .map_err(|error| error.to_string())?;
    }
    request_main_release(app);
    Ok(())
}

fn watch_monitors(app: AppHandle) {
    let mut last_monitors_signature = String::new();
    loop {
        std::thread::sleep(std::time::Duration::from_secs(3));

        // Find any window to query monitors
        let window = app.webview_windows().values().next().cloned();
        if let Some(win) = window {
            if let Ok(monitors) = win.available_monitors() {
                // Create a signature of the current monitors to detect changes
                let mut sig = String::new();
                for m in &monitors {
                    let pos = m.position();
                    let size = m.size();
                    sig.push_str(&format!(
                        "name:{:?};x:{};y:{};w:{};h:{};scale:{:?}|",
                        m.name(),
                        pos.x,
                        pos.y,
                        size.width,
                        size.height,
                        m.scale_factor()
                    ));
                }

                if last_monitors_signature != sig {
                    if !last_monitors_signature.is_empty() {
                        // Display change detected!
                        handle_display_change(app.clone());
                    }
                    last_monitors_signature = sig;
                }
            }
        }
    }
}

fn handle_display_change(app: AppHandle) {
    // Find any window to get monitors
    let monitors = if let Some(win) = app.webview_windows().values().next() {
        win.available_monitors().unwrap_or_default()
    } else {
        Vec::new()
    };

    if monitors.is_empty() {
        return;
    }

    let mut settings_changed = false;
    let mut settings = load_settings(&app);

    let preferred_id = settings.preferred_display_id.unwrap_or(0) as usize;
    if preferred_id >= monitors.len() {
        // Preferred monitor is disconnected! Fallback to primary
        let primary_idx = if let Some(win) = app.webview_windows().values().next() {
            if let Ok(Some(pm)) = win.primary_monitor() {
                monitors
                    .iter()
                    .position(|m| m.name() == pm.name())
                    .unwrap_or(0)
            } else {
                0
            }
        } else {
            0
        };
        settings.preferred_display_id = Some(primary_idx as u32);
        settings_changed = true;
    }

    // Reposition the active windows
    if settings.window_mode == "full" {
        if let Some(main) = app.get_webview_window("main") {
            if main.is_visible().unwrap_or(false) {
                let display_id = settings.preferred_display_id.unwrap_or(0) as usize;
                if let Some(monitor) = monitors.get(display_id).or_else(|| monitors.first()) {
                    let work_area = monitor.work_area();
                    let size = work_area.size;
                    let position = work_area.position;
                    let _ = main.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(position.x, position.y),
                    ));
                    let _ = main.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                        size.width,
                        size.height,
                    )));
                }
            }
        }
    } else if let Some(mini) = app.get_webview_window("mini") {
        restore_mini_position(&mini, &settings);
    }

    if settings_changed {
        let fallback_display = settings.preferred_display_id;
        let _ = update_settings(&app, |s| {
            if s.preferred_display_id
                .is_some_and(|id| id as usize >= monitors.len())
            {
                s.preferred_display_id = fallback_display;
            }
            Ok(())
        });
    }

    // Broadcast the update so frontends refresh their screen lists
    let _ = app.emit("settings:updated", load_settings(&app));
}

// ─────────────────────────────────────────────────────────────
// Global hotkey (show / hide the clock)
// ─────────────────────────────────────────────────────────────
// Optional system-wide shortcut (default Alt+Shift+C) that toggles the
// visibility of the clock in its current mode. An empty setting means
// no hotkey is registered.

/// Normalize casual user input ("alt+shift+c") into the plugin's
/// canonical form ("Alt+Shift+KeyC"). Empty input is valid: the user
/// disabled the hotkey. Returns None for unparseable combinations.
fn normalize_hotkey(input: &str) -> Option<String> {
    let input = input.trim();
    if input.is_empty() {
        return Some(String::new());
    }

    let (mut ctrl, mut alt, mut shift, mut win) = (false, false, false, false);
    let mut key: Option<String> = None;
    for part in input.split('+').map(str::trim).filter(|p| !p.is_empty()) {
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" => alt = true,
            "shift" => shift = true,
            "super" | "win" | "windows" | "meta" | "cmd" => win = true,
            _ => {
                if key.is_some() {
                    return None; // more than one non-modifier key
                }
                let lower = part.to_ascii_lowercase();
                let token = if lower.len() == 1 {
                    let c = lower.chars().next()?;
                    if c.is_ascii_digit() {
                        format!("Digit{}", c.to_ascii_uppercase())
                    } else if c.is_ascii_alphabetic() {
                        format!("Key{}", c.to_ascii_uppercase())
                    } else {
                        return None;
                    }
                } else {
                    // Named keys pass through uppercased: F1..F24,
                    // Space, Up, Down, Home, Media*, etc.
                    part.to_ascii_uppercase()
                };
                key = Some(token);
            }
        }
    }

    // A bare Shift (or no modifier at all) would hijack normal typing.
    if key.is_none() || !(ctrl || alt || win) {
        return None;
    }

    let mut out = String::new();
    if ctrl {
        out.push_str("Control+");
    }
    if alt {
        out.push_str("Alt+");
    }
    if shift {
        out.push_str("Shift+");
    }
    if win {
        out.push_str("Super+");
    }
    out.push_str(&key?);
    Some(out)
}

/// Reveal the clock in its current mode and flash Mini in its saved location.
fn reveal_clock(app: &AppHandle) {
    let settings = load_settings(app);
    if settings.window_mode == "full" {
        if !MAIN_READY.load(Ordering::Acquire) {
            show_clock_window(app);
            return;
        }
        if let Some(main) = app.get_webview_window("main") {
            let hidden =
                !main.is_visible().unwrap_or(false) || main.is_minimized().unwrap_or(false);
            if hidden {
                place_full_clock(&main, &settings);
            }
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
            refresh_taskbar_tab(&main);
            broadcast_active_window(app, "main");
        }
        return;
    }

    let Some(mini) = app.get_webview_window("mini") else {
        return;
    };
    let _ = mini.unminimize();
    let _ = mini.show();
    refresh_taskbar_tab(&mini);
    reapply_click_through(app, &mini);
    let _ = mini.set_focus();
    let _ = mini.emit("mini:locate", ());
    broadcast_active_window(app, "mini");
}

/// Global hotkey behavior: hide the clock if it is on screen,
/// otherwise bring it back in its current mode. The tray icon does
/// not use this. A left click only reveals the clock.
fn toggle_clock_visibility(app: &AppHandle) {
    if is_any_clock_window_visible(app) {
        hide_all_clock_windows(app);
        broadcast_active_window(app, "none");
    } else {
        show_clock_window(app);
    }
}

fn register_app_hotkey(app: &AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let settings = load_settings(app);
    info!("hotkey: setup value {:?}", settings.hotkey_toggle);
    let Some(shortcut) = normalize_hotkey(&settings.hotkey_toggle) else {
        warn!("hotkey: unparseable value {:?}", settings.hotkey_toggle);
        return;
    };
    if shortcut.is_empty() {
        info!("hotkey: disabled");
        return;
    }
    let result = app
        .global_shortcut()
        .on_shortcut(shortcut.as_str(), |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                toggle_clock_visibility(app);
            }
        });
    if let Err(e) = result {
        warn!("hotkey: could not register {:?}: {}", shortcut, e);
    } else {
        info!("hotkey: registered {}", shortcut);
    }
}

/// Replace the global hotkey. Empty input unregisters it. On failure
/// (invalid combination or taken by another app) the previous hotkey
/// stays registered and an error is returned.
static HOTKEY_LOCK: Mutex<()> = Mutex::new(());

#[tauri::command]
fn set_hotkey(app: AppHandle, hotkey: String) -> Result<String, String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let _hotkey_guard = lock_or_recover(&HOTKEY_LOCK);
    let Some(normalized) = normalize_hotkey(&hotkey) else {
        return Err("invalid-hotkey".to_string());
    };

    let old = load_settings(&app).hotkey_toggle;
    if let Some(old_sc) = normalize_hotkey(&old) {
        if !old_sc.is_empty() {
            let _ = app.global_shortcut().unregister(old_sc.as_str());
        }
    }

    if !normalized.is_empty() {
        let result =
            app.global_shortcut()
                .on_shortcut(normalized.as_str(), |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_clock_visibility(app);
                    }
                });
        if let Err(e) = result {
            // Keep behavior consistent with the persisted settings:
            // bring the old hotkey back before reporting the failure.
            if let Some(old_sc) = normalize_hotkey(&old) {
                if !old_sc.is_empty() {
                    let _ = app.global_shortcut().on_shortcut(
                        old_sc.as_str(),
                        |app, _shortcut, event| {
                            if event.state == ShortcutState::Pressed {
                                toggle_clock_visibility(app);
                            }
                        },
                    );
                }
            }
            warn!("hotkey: could not register {:?}: {}", normalized, e);
            return Err("register-failed".to_string());
        }
    }

    let _ = update_settings(&app, |s| {
        s.hotkey_toggle = normalized.clone();
        Ok(())
    });
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(format_tray_tooltip(
            (!normalized.is_empty()).then_some(normalized.as_str()),
        )));
    }
    let _ = app.emit("settings:updated", &load_settings(&app));
    info!("hotkey: set to {:?}", normalized);
    Ok(normalized)
}

// ─────────────────────────────────────────────────────────────
// Mode switching commands
// ─────────────────────────────────────────────────────────────

async fn open_full_mode(app: &AppHandle, action: Option<&str>) -> bool {
    let _lifecycle = MAIN_LIFECYCLE.lock().await;
    let main = match load_main_window(app).await {
        Ok(main) => main,
        Err(error) => {
            warn!("Could not open Full Mode: {error}");
            request_main_release(app);
            return false;
        }
    };
    MAIN_REQUESTED.fetch_add(1, Ordering::AcqRel);
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.hide();
    }

    if let Err(error) = update_settings(app, |s| {
        s.window_mode = "full".to_string();
        Ok(())
    }) {
        warn!("Could not save Full mode: {error}");
    }
    let settings = load_settings(app);
    place_full_clock(&main, &settings);
    let _ = main.unminimize();
    let _ = main.show();
    let _ = main.set_focus();
    refresh_taskbar_tab(&main);

    let _ = app.emit("settings:updated", &settings);
    broadcast_active_window(app, "main");
    if let Some(action) = action {
        let _ = app.emit_to("main", "mini:menu-action", action);
    }
    true
}

#[tauri::command]
async fn switch_to_full_mode(app: AppHandle) -> bool {
    open_full_mode(&app, None).await
}

#[tauri::command]
async fn switch_to_mini_mode(app: AppHandle) {
    let _lifecycle = MAIN_LIFECYCLE.lock().await;
    lock_or_recover(&MINI_PREVIEW).take();
    let settings = load_settings(&app);
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }

    if let Some(mini) = app.get_webview_window("mini") {
        restore_mini_position(&mini, &settings);
        let _ = mini.show();
        let _ = mini.set_focus();
        reapply_click_through(&app, &mini);
        refresh_taskbar_tab(&mini);
    }

    if let Err(error) = update_settings(&app, |s| {
        s.window_mode = "mini".to_string();
        Ok(())
    }) {
        warn!("Could not save Mini mode: {error}");
    }
    let _ = app.emit("settings:updated", load_settings(&app));
    broadcast_active_window(&app, "mini");
    request_main_release(&app);
}

// ─────────────────────────────────────────────────────────────
// Mini preview (live peek from the settings modal)
// ─────────────────────────────────────────────────────────────

/// Peek state captured when the preview starts, so the mini window
/// can be put back exactly where it was when it ends.
struct MiniPreviewState {
    moved: bool,
    orig_pos: Option<(i32, i32)>,
}

static MINI_PREVIEW: std::sync::Mutex<Option<MiniPreviewState>> = std::sync::Mutex::new(None);

/// Bottom-right corner of the settings window's monitor — where the
/// mini docks when its own position would not be visible from there
/// (off-screen or another display).
fn mini_dock_pos(app: &AppHandle, mini: &WebviewWindow) -> Option<(i32, i32)> {
    let main = app.get_webview_window("main")?;
    let (_, monitor) = find_monitor_for_window(&main)?;
    let wa = monitor.work_area();
    let size = mini.outer_size().ok()?;
    let margin = 24;
    Some((
        wa.position.x + wa.size.width as i32 - size.width as i32 - margin,
        wa.position.y + wa.size.height as i32 - size.height as i32 - margin,
    ))
}

/// Show/hide the real mini window as a live preview while the "Modo
/// Mini" tab is open in the settings modal (full mode only). The mini
/// re-applies every settings change on its own — this only makes it
/// visible, pass-through so it can never steal clicks, and restores
/// its position, visibility and click-through when the peek ends.
#[tauri::command]
fn set_mini_preview(app: AppHandle, on: bool) {
    let settings = load_settings(&app);
    let Some(mini) = app.get_webview_window("mini") else {
        return;
    };

    if on {
        // In mini mode the clock is already on screen.
        if settings.window_mode != "full" || mini.is_visible().unwrap_or(true) {
            return;
        }
        restore_mini_position(&mini, &settings);
        let orig_pos = mini.outer_position().ok().map(|p| (p.x, p.y));
        let mut moved = false;
        if let Some((x, y)) = orig_pos {
            let on_settings_monitor = app
                .get_webview_window("main")
                .and_then(|main| find_monitor_for_window(&main))
                .map(|(_, m)| is_position_in_monitor(x, y, &m))
                .unwrap_or(true);
            if !on_settings_monitor {
                if let Some((dx, dy)) = mini_dock_pos(&app, &mini) {
                    let _ = mini.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(dx, dy),
                    ));
                    moved = true;
                }
            }
        }
        *MINI_PREVIEW.lock().unwrap() = Some(MiniPreviewState { moved, orig_pos });
        let _ = mini.show();
        refresh_taskbar_tab(&mini);
        // The preview must never intercept the user's clicks or drags.
        // Windows can drop the flag on show — set it after, not before.
        let _ = mini.set_ignore_cursor_events(true);
        // show() can briefly activate the mini on Windows; hand focus
        // straight back to the settings window.
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.set_focus();
        }
    } else {
        let state = MINI_PREVIEW.lock().unwrap().take();
        // Switching to mini mode mid-peek makes the clock legitimately
        // visible — only hide when the app is still in full mode.
        if settings.window_mode == "full" {
            let _ = mini.hide();
        }
        if let Some(st) = state {
            if st.moved {
                if let Some((x, y)) = st.orig_pos {
                    let _ = mini.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(x, y),
                    ));
                }
            }
        }
        let _ = mini.set_ignore_cursor_events(settings.mini_click_through);
    }
}

// ─────────────────────────────────────────────────────────────
// Clock context menu
// ─────────────────────────────────────────────────────────────

#[allow(clippy::type_complexity)]
static MINI_MENU_ANCHOR: std::sync::Mutex<Option<(i32, i32, i32, i32, i32, i32)>> =
    std::sync::Mutex::new(None);
static CURRENT_MENU_CALLER: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
static MINI_MENU_OPEN: AtomicBool = AtomicBool::new(false);
static MINI_MENU_LAST_HEIGHT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(430);

fn position_mini_context_menu(menu: &WebviewWindow, logical_w: f64, logical_h: f64) {
    let anchor = MINI_MENU_ANCHOR.lock().ok().and_then(|g| *g);
    let (clock_x, clock_y, clock_w, _clock_h, screen_x, screen_y) = match anchor {
        Some(a) => a,
        None => return,
    };

    if let Ok(monitors) = menu.available_monitors() {
        let found_monitor = monitors
            .iter()
            .find(|m| is_position_in_monitor(screen_x, screen_y, m))
            .or_else(|| monitors.first());

        if let Some(found_monitor) = found_monitor {
            let scale = found_monitor.scale_factor();
            let menu_width = (logical_w * scale).round() as i32;
            // The centered 256 px panel has 18 px of transparent shadow on
            // each side. Measure the gap to the painted panel, not its HWND.
            let shadow = ((logical_w - 256.0) / 2.0).clamp(0.0, 18.0);
            let gap = ((6.0 - shadow) * scale).round() as i32;
            let margin_x = (8.0 * scale).round() as i32;
            let margin_y = (8.0 * scale).round() as i32;

            let work_area = found_monitor.work_area();
            let monitor_pos = work_area.position;
            let monitor_size = work_area.size;

            let mon_left = monitor_pos.x;
            let mon_top = monitor_pos.y;
            let mon_right = monitor_pos.x + monitor_size.width as i32;
            let mon_bottom = monitor_pos.y + monitor_size.height as i32;

            let max_avail_h = ((mon_bottom - mon_top) - (2 * margin_y)).max(200);

            let desired_h = if logical_h > 0.0 {
                (logical_h * scale).round() as i32
            } else {
                let last = MINI_MENU_LAST_HEIGHT.load(std::sync::atomic::Ordering::Relaxed) as f64;
                (last * scale).round() as i32
            };

            let final_menu_h = desired_h.clamp(150, max_avail_h);

            // Preferred horizontal placement: to the right of the widget if space permits, otherwise to the left
            let room_right = clock_x + clock_w + gap + menu_width <= mon_right - margin_x;
            let room_left = clock_x - gap - menu_width >= mon_left + margin_x;

            let anchor_pos_x = if room_right {
                clock_x + clock_w + gap
            } else if room_left {
                clock_x - menu_width - gap
            } else {
                let space_right = mon_right - (clock_x + clock_w);
                let space_left = clock_x - mon_left;
                if space_right >= space_left {
                    clock_x + clock_w + gap
                } else {
                    clock_x - menu_width - gap
                }
            };

            let anchor_pos_y = clock_y;

            // If menu is already visible (e.g. user toggled gallery view switcher or tabs),
            // preserve its existing screen position so it doesn't snap back to the clock.
            let is_already_visible = menu.is_visible().unwrap_or(false);
            let (mut pos_x, mut pos_y) = if is_already_visible {
                if let Ok(curr) = menu.outer_position() {
                    (curr.x, curr.y)
                } else {
                    (anchor_pos_x, anchor_pos_y)
                }
            } else {
                (anchor_pos_x, anchor_pos_y)
            };

            if pos_x + menu_width > mon_right - margin_x {
                pos_x = mon_right - menu_width - gap;
            }
            if pos_x < mon_left + margin_x {
                pos_x = mon_left + margin_x;
            }

            if pos_y + final_menu_h > mon_bottom - margin_y {
                pos_y = mon_bottom - margin_y - final_menu_h;
            }
            if pos_y < mon_top + margin_y {
                pos_y = mon_top + margin_y;
            }

            let _ = menu.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                width: menu_width as u32,
                height: final_menu_h as u32,
            }));
            let _ = menu.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                pos_x, pos_y,
            )));
        }
    }
}

// Share the hidden renderer across widgets and keep the normal idle release
// policy even when a pointer passes over a widget without opening its menu.
#[tauri::command]
async fn prepare_widget_menu(app: AppHandle, window: WebviewWindow) {
    if !is_click_through_window(window.label())
        || !window.is_visible().unwrap_or(false)
        || app.get_webview_window("menu").is_some()
    {
        return;
    }
    if load_auxiliary_window(&app, "menu").await.is_some() {
        let generation = touch_auxiliary_window("menu");
        release_auxiliary_window_later(&app, "menu", generation);
    }
}

#[tauri::command]
async fn open_mini_context_menu(
    app: AppHandle,
    window: WebviewWindow,
    inset: Option<f64>,
    x: i32,
    y: i32,
    screen_x: i32,
    screen_y: i32,
) -> bool {
    let Some(menu) = load_auxiliary_window(&app, "menu").await else {
        return false;
    };
    // Resolve the monitor from the caller in physical coordinates, in the
    // same request as opening. Browser screen coordinates can mix DPI units.
    let (clock_x, clock_y, clock_w, clock_h, screen_x, screen_y) =
        match (window.outer_position(), window.outer_size()) {
            (Ok(p), Ok(s)) => {
                let scale = window.scale_factor().unwrap_or(1.0);
                let padding = (inset.unwrap_or_default() * scale)
                    .round()
                    .clamp(0.0, f64::from(s.width.min(s.height)) / 2.0)
                    as i32;
                (
                    p.x + padding,
                    p.y + padding,
                    s.width as i32 - 2 * padding,
                    s.height as i32 - 2 * padding,
                    p.x + (f64::from(x) * scale).round() as i32,
                    p.y + (f64::from(y) * scale).round() as i32,
                )
            }
            _ => (screen_x, screen_y, 0, 0, screen_x, screen_y),
        };

    if let Ok(mut g) = MINI_MENU_ANCHOR.lock() {
        *g = Some((clock_x, clock_y, clock_w, clock_h, screen_x, screen_y));
    }

    let caller_label = window.label().to_string();
    let previous = lock_or_recover(&CURRENT_MENU_CALLER).clone();
    if MINI_MENU_OPEN.swap(true, Ordering::AcqRel) {
        if previous.as_deref() == Some(caller_label.as_str()) {
            close_mini_context_menu(app, None);
            return false;
        }
        if let Some(label) = previous {
            let _ = app.emit_to(label, "menu:closed", ());
        }
    }
    *lock_or_recover(&CURRENT_MENU_CALLER) = Some(caller_label.clone());

    // mini_menu_ready positions and sizes the window once the caller's
    // content has been measured, including the last selected tab.
    hide_mini_tip(app.clone());
    let _ = menu.emit("menu:caller", menu_caller_info(caller_label));
    true
}

#[tauri::command]
fn get_menu_caller() -> Option<serde_json::Value> {
    if !MINI_MENU_OPEN.load(Ordering::Acquire) {
        return None;
    }
    let caller = lock_or_recover(&CURRENT_MENU_CALLER).clone()?;
    Some(menu_caller_info(caller))
}

fn menu_caller_info(caller: String) -> serde_json::Value {
    let kind = if caller.starts_with("float-timer-") {
        "timer"
    } else if caller.starts_with("float-sw-") {
        "sw"
    } else if caller.starts_with("float-relax-") {
        "relax"
    } else if caller.starts_with("float-analog-") {
        "analog"
    } else if caller.starts_with("float-cal-") {
        "cal"
    } else {
        "mini"
    };
    serde_json::json!({
        "caller": caller,
        "kind": kind
    })
}

#[tauri::command]
async fn open_update_notice(app: AppHandle) -> bool {
    if pending_update_version(&app).is_none() {
        return false;
    }
    let visible_main = app
        .get_webview_window("main")
        .filter(|win| win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false));
    if let Some(main) = visible_main {
        let _ = main.set_focus();
    } else if !open_full_mode(&app, None).await {
        return false;
    }
    hide_mini_tip(app.clone());
    reveal_update_notice(&app)
}

#[tauri::command]
fn get_open_float_labels(app: AppHandle) -> Vec<String> {
    app.webview_windows()
        .keys()
        .filter(|k| k.starts_with("float-"))
        .cloned()
        .collect()
}

#[tauri::command]
fn mini_menu_ready(app: AppHandle, width: f64, height: f64) {
    if height > 0.0 && width <= 320.0 {
        MINI_MENU_LAST_HEIGHT.store(height.round() as u32, std::sync::atomic::Ordering::Relaxed);
    }
    if let Some(menu) = app.get_webview_window("menu") {
        position_mini_context_menu(&menu, width, height);
        if MINI_MENU_OPEN.load(Ordering::Acquire) && !menu.is_visible().unwrap_or(false) {
            let _ = menu.show();
            let _ = menu.set_focus();
            refresh_taskbar_tab(&menu);
        }
    }
}

#[tauri::command]
fn close_mini_context_menu(app: AppHandle, restore_focus: Option<bool>) {
    let caller = CURRENT_MENU_CALLER.lock().ok().and_then(|c| c.clone());
    if MINI_MENU_OPEN.swap(false, Ordering::AcqRel) {
        hide_auxiliary_window(&app, "menu");
        let _ = app.emit("menu:closed", ());
        if restore_focus.unwrap_or(false) {
            if let Some(label) = caller {
                if let Some(window) = app.get_webview_window(&label) {
                    let _ = window.set_focus();
                }
            }
        }
    }
}

// ─────────────────────────────────────────────────────────────
// Mini Tip Window (floating popover window)
// ─────────────────────────────────────────────────────────────

static MINI_TIP_HOVERED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static MINI_TIP_OPEN: AtomicBool = AtomicBool::new(false);
static MINI_TIP_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
static MINI_TIP_ANCHOR: std::sync::Mutex<Option<(i32, i32, i32, i32)>> =
    std::sync::Mutex::new(None);
static MINI_TIP_LAST_SIZE: std::sync::Mutex<(f64, f64)> = std::sync::Mutex::new((280.0, 110.0));
static MINI_TIP_LAST_PAYLOAD: std::sync::Mutex<Option<serde_json::Value>> =
    std::sync::Mutex::new(None);
static MINI_TIP_LAST_PLACEMENT: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

#[cfg(target_os = "windows")]
fn hide_mini_tip_hwnd() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};

    let hwnd = MINI_TIP_HWND.load(Ordering::Acquire);
    if hwnd != 0 {
        unsafe { ShowWindow(hwnd as windows_sys::Win32::Foundation::HWND, SW_HIDE) };
    }
}

fn position_mini_tip(
    tip: &WebviewWindow,
    clock_x: i32,
    clock_y: i32,
    clock_w: i32,
    clock_h: i32,
    logical_w: f64,
    logical_h: f64,
) -> String {
    let monitor = tip
        .app_handle()
        .get_webview_window("mini")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| {
            let clock_center_x = clock_x + clock_w / 2;
            let clock_center_y = clock_y + clock_h / 2;
            tip.available_monitors().ok().and_then(|monitors| {
                monitors
                    .into_iter()
                    .find(|m| is_position_in_monitor(clock_center_x, clock_center_y, m))
            })
        })
        .or_else(|| tip.current_monitor().ok().flatten());

    let scale = monitor
        .as_ref()
        .map(|m| m.scale_factor())
        .unwrap_or_else(|| tip.scale_factor().unwrap_or(1.0));
    let tip_width = (logical_w * scale).round() as i32;
    let tip_height = (logical_h * scale).round() as i32;
    let offset = (5.0 * scale).round() as i32;

    let mut placement_str = "below".to_string();

    if let Some(ref found_monitor) = monitor {
        let work_area = found_monitor.work_area();
        let mon_left = work_area.position.x;
        let mon_top = work_area.position.y;
        let mon_right = mon_left + work_area.size.width as i32;
        let mon_bottom = mon_top + work_area.size.height as i32;

        let room_below = clock_y + clock_h - offset + tip_height <= mon_bottom;
        let room_above = clock_y - tip_height + offset >= mon_top;

        let clock_center_y = clock_y + clock_h / 2;
        let mon_mid_y = mon_top + (mon_bottom - mon_top) / 2;
        let place_above = if clock_center_y > mon_mid_y {
            room_above || !room_below
        } else {
            !room_below && room_above
        };

        let pos_y = if place_above {
            clock_y - tip_height + offset
        } else {
            clock_y + clock_h - offset
        };

        let mut pos_x = clock_x + (clock_w - tip_width) / 2;
        if pos_x + tip_width > mon_right {
            pos_x = mon_right - tip_width;
        }
        if pos_x < mon_left {
            pos_x = mon_left;
        }

        let _ = tip.set_size(tauri::Size::Physical(tauri::PhysicalSize {
            width: tip_width as u32,
            height: tip_height as u32,
        }));
        let _ = tip.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            pos_x, pos_y,
        )));
        placement_str = (if place_above { "above" } else { "below" }).to_string();
        if let Ok(mut pl) = MINI_TIP_LAST_PLACEMENT.lock() {
            *pl = placement_str.clone();
        }
        let _ = tip.emit(
            "tip:placement",
            serde_json::json!({
                "placement": &placement_str
            }),
        );
        let _ = tip.app_handle().emit(
            "tip:placement",
            serde_json::json!({
                "placement": placement_str
            }),
        );
    }
    placement_str
}

#[tauri::command]
fn get_mini_tip_placement() -> String {
    MINI_TIP_LAST_PLACEMENT
        .lock()
        .ok()
        .map(|s| s.clone())
        .unwrap_or_else(|| "below".to_string())
}

#[tauri::command]
async fn open_mini_tip(
    app: AppHandle,
    window: WebviewWindow,
    payload: Option<serde_json::Value>,
) -> bool {
    MINI_TIP_OPEN.store(true, Ordering::Release);
    let Some(tip) = load_auxiliary_window(&app, "mini_tip").await else {
        MINI_TIP_OPEN.store(false, Ordering::Release);
        return false;
    };
    if !MINI_TIP_OPEN.load(Ordering::Acquire) {
        hide_auxiliary_window(&app, "mini_tip");
        return false;
    }
    let (clock_x, clock_y, clock_w, clock_h) = match (window.outer_position(), window.outer_size())
    {
        (Ok(p), Ok(s)) => (p.x, p.y, s.width as i32, s.height as i32),
        _ => {
            hide_mini_tip(app);
            return false;
        }
    };

    if let Ok(mut g) = MINI_TIP_ANCHOR.lock() {
        *g = Some((clock_x, clock_y, clock_w, clock_h));
    }

    let (w, h) = MINI_TIP_LAST_SIZE
        .lock()
        .map(|s| *s)
        .unwrap_or((280.0, 110.0));
    let placement = position_mini_tip(&tip, clock_x, clock_y, clock_w, clock_h, w, h);

    if let Some(mut data) = payload {
        if let Some(obj) = data.as_object_mut() {
            obj.insert(
                "placement".to_string(),
                serde_json::Value::String(placement),
            );
        }
        if let Ok(mut p) = MINI_TIP_LAST_PAYLOAD.lock() {
            *p = Some(data.clone());
        }
        let _ = app.emit("tip:payload", data);
    }

    true
}

#[tauri::command]
fn get_mini_tip_payload() -> Option<serde_json::Value> {
    MINI_TIP_LAST_PAYLOAD.lock().ok().and_then(|p| p.clone())
}

#[tauri::command]
fn mini_tip_ready(app: AppHandle, width: f64, height: f64) {
    if let Ok(mut s) = MINI_TIP_LAST_SIZE.lock() {
        *s = (width, height);
    }
    if let Some(tip) = app.get_webview_window("mini_tip") {
        if !MINI_TIP_OPEN.load(Ordering::Acquire) {
            return;
        }
        if let Ok(anchor) = MINI_TIP_ANCHOR.lock() {
            if let Some((cx, cy, cw, ch)) = *anchor {
                position_mini_tip(&tip, cx, cy, cw, ch, width, height);
                if !tip.is_visible().unwrap_or(false) {
                    show_mini_tip_without_focus(&tip);
                }
            }
        }
    }
}

fn show_mini_tip_without_focus(tip: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = tip.hwnd() {
        MINI_TIP_HWND.store(hwnd.0 as isize, Ordering::Release);
        unsafe {
            windows_sys::Win32::UI::WindowsAndMessaging::ShowWindow(
                hwnd.0 as windows_sys::Win32::Foundation::HWND,
                windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNOACTIVATE,
            );
        }
        refresh_taskbar_tab(tip);
        return;
    }
    let _ = tip.show();
    refresh_taskbar_tab(tip);
}

#[tauri::command]
fn hide_mini_tip(app: AppHandle) {
    MINI_TIP_OPEN.store(false, Ordering::Release);
    MINI_TIP_HOVERED.store(false, std::sync::atomic::Ordering::SeqCst);
    *lock_or_recover(&MINI_TIP_LAST_PAYLOAD) = None;
    hide_auxiliary_window(&app, "mini_tip");
}

#[tauri::command]
fn set_mini_tip_hovered(app: AppHandle, hovered: bool) {
    MINI_TIP_HOVERED.store(hovered, std::sync::atomic::Ordering::SeqCst);
    let _ = app.emit("tip:hovered", hovered);
}

#[tauri::command]
fn schedule_hide_mini_tip(app: AppHandle) {
    let generation = lock_or_recover(&AUXILIARY_WINDOW_GENERATIONS)
        .get("mini_tip")
        .copied();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        let current = lock_or_recover(&AUXILIARY_WINDOW_GENERATIONS)
            .get("mini_tip")
            .copied();
        if current == generation
            && !MINI_TIP_HOVERED.load(Ordering::Acquire)
            && lock_or_recover(&MINI_TIP_LAST_PAYLOAD)
                .as_ref()
                .is_none_or(|data| data.get("alarm").is_none_or(|alarm| alarm.is_null()))
        {
            hide_mini_tip(app);
        }
    });
}

// Must be async: see the note above spawn_float. This command spawns
// float windows for both the tray menu and the mini context menu.
#[tauri::command]
async fn menu_action(app: AppHandle, action: String) -> bool {
    // Hide menu first (except for "aot", "toggle_audio", and "toggle_click_through" which keep the menu open)
    if action != "aot" && action != "toggle_audio" && action != "toggle_click_through" {
        close_mini_context_menu(app.clone(), None);
    }

    match action.as_str() {
        "toggle_audio" => {
            let cur = load_settings(&app).audio_muted;
            let _ = update_settings(&app, |s| {
                s.audio_muted = !cur;
                Ok(())
            });
            let _ = app.emit("settings:updated", load_settings(&app));
            true
        }
        "toggle_click_through" => {
            // Per-window: the caller (mini clock or the float widget that
            // opened the menu) toggles only itself.
            let caller = CURRENT_MENU_CALLER
                .lock()
                .ok()
                .and_then(|c| c.clone())
                .unwrap_or_else(|| "mini".to_string());
            let next = !click_through_for(&app, &caller);
            set_click_through_state(&app, &caller, next)
        }
        "full" => open_full_mode(&app, None).await,
        "new_timer" => spawn_float_window(&app, "timer").is_some(),
        "new_stopwatch" => spawn_float_window(&app, "sw").is_some(),
        "new_calendar" => spawn_float_window(&app, "cal").is_some(),
        "new_analog" => spawn_float_window(&app, "analog").is_some(),
        "new_relax" => spawn_float(app, "relax".into()).await.is_some(),
        "new_alarm" => open_full_mode(&app, Some("new-alarm")).await,
        "close_other_timers" => {
            let caller = CURRENT_MENU_CALLER
                .lock()
                .ok()
                .and_then(|c| c.clone())
                .unwrap_or_default();
            for (label, win) in app.webview_windows() {
                if label.starts_with("float-timer-") && label != caller {
                    let _ = win.close();
                }
            }
            true
        }
        "close_other_sw" => {
            let caller = CURRENT_MENU_CALLER
                .lock()
                .ok()
                .and_then(|c| c.clone())
                .unwrap_or_default();
            for (label, win) in app.webview_windows() {
                if label.starts_with("float-sw-") && label != caller {
                    let _ = win.close();
                }
            }
            true
        }
        "close_current_timer"
        | "close_current_sw"
        | "close_current_relax"
        | "close_current_analog"
        | "close_current_cal" => {
            let caller = CURRENT_MENU_CALLER
                .lock()
                .ok()
                .and_then(|c| c.clone())
                .unwrap_or_default();
            if let Some(win) = app.get_webview_window(&caller) {
                let _ = win.close();
            }
            true
        }
        "close" => {
            exit_app(&app);
            true
        }
        "center_widgets" | "center-widgets" => {
            center_open_widgets_on_active_monitor(&app);
            true
        }
        "aot" => {
            let aot = {
                let mut settings = load_settings(&app);
                settings.always_on_top = !settings.always_on_top;
                let aot = settings.always_on_top;
                let _ = persist(&app, &settings);
                aot
            };
            apply_always_on_top(&app, aot);

            // Broadcast update
            let _ = app.emit("settings:updated", load_settings(&app));
            true
        }
        "home" | "timer" | "stopwatch" | "relax" | "settings" | "calendar" => {
            open_full_mode(&app, Some(&action)).await
        }
        "about" => show_about_window(&app).await,
        _ => {
            if let Some(note_id) = action.strip_prefix("open-note:") {
                // Forward only well-formed ISO date note ids to the
                // main window — arbitrary strings are never relayed.
                if is_valid_note_id(note_id) {
                    open_full_mode(&app, Some(&action)).await
                } else {
                    warn!("menu_action: rejected malformed open-note id {:?}", note_id);
                    false
                }
            } else {
                false
            }
        }
    }
}

/// Calendar note ids are ISO dates ("YYYY-MM-DD"); anything else is
/// not a valid target.
fn is_valid_note_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    bytes.len() == 10
        && bytes.iter().enumerate().all(|(i, &b)| match i {
            4 | 7 => b == b'-',
            _ => b.is_ascii_digit(),
        })
}

// ─────────────────────────────────────────────────────────────
// Display / screens commands
// ─────────────────────────────────────────────────────────────

#[derive(serde::Serialize, serde::Deserialize)]
pub struct MonitorInfo {
    id: u32,
    label: String,
    primary: bool,
    current: bool,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
}

#[tauri::command]
fn get_screens(window: WebviewWindow, app: AppHandle) -> Vec<MonitorInfo> {
    let settings = load_settings(&app);
    let mut screens = Vec::new();

    if let Ok(monitors) = window.available_monitors() {
        let primary_monitor = window.primary_monitor().ok();

        for (i, m) in monitors.iter().enumerate() {
            let id = i as u32;
            let is_primary = primary_monitor.as_ref().is_some_and(|pm| {
                match (pm.as_ref().and_then(|p| p.name()), m.name()) {
                    (Some(pn), Some(mn)) => pn == mn,
                    (None, None) => true,
                    _ => false,
                }
            });
            let size = m.size();
            let pos = m.position();
            screens.push(MonitorInfo {
                id,
                label: m.name().unwrap_or(&format!("Display {}", i)).to_string(),
                primary: is_primary,
                current: settings.preferred_display_id.is_some_and(|pid| pid == id),
                width: size.width,
                height: size.height,
                x: pos.x,
                y: pos.y,
            });
        }
    }
    screens
}

#[tauri::command]
fn select_display(app: AppHandle, window: WebviewWindow, id: u32) -> bool {
    let Ok(monitors) = window.available_monitors() else {
        return false;
    };
    let Some(monitor) = monitors.get(id as usize) else {
        warn!("select_display: rejected stale display id {}", id);
        return false;
    };

    if let Err(error) = update_settings(&app, |settings| {
        settings.preferred_display_id = Some(id);
        Ok(())
    }) {
        warn!(
            "select_display: could not persist display {}: {}",
            id, error
        );
        return false;
    }
    let settings = load_settings(&app);

    // Move main window to selected display
    if let Some(main) = app.get_webview_window("main") {
        // Full mode fills the WORK AREA of the chosen display:
        // taskbars are respected on every edge.
        let work_area = monitor.work_area();
        let size = work_area.size;
        let position = work_area.position;
        let _ = main.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            position.x, position.y,
        )));
        let _ = main.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
            size.width,
            size.height,
        )));
    }

    // Broadcast update
    let _ = app.emit("settings:updated", &settings);
    true
}

#[tauri::command]
fn reset_mini_position(app: AppHandle) {
    if let Err(error) = update_settings(&app, |settings| {
        settings.mini_position = None;
        settings.mini_monitor_position = None;
        Ok(())
    }) {
        warn!("Could not reset Mini position: {error}");
    }
    let settings = load_settings(&app);
    if let Some(mini) = app.get_webview_window("mini") {
        restore_mini_position(&mini, &settings);
    }
    let _ = app.emit("settings:updated", &settings);
}

// ─────────────────────────────────────────────────────────────
// Custom alarm sound picking: copy into app data dir
// ─────────────────────────────────────────────────────────────
// The picked file is copied to `<app_data_dir>/alarm-sounds/` and
// the stored `customPath` points at the copy. Two reasons:
//  1. The webview's asset protocol scope can then be limited to
//     that folder instead of the whole filesystem.
//  2. The sound keeps working after the user deletes or moves
//     the original file.
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "wav", "ogg", "m4a", "flac", "aac"];
const MAX_ALARM_SOUND_BYTES: u64 = 50 * 1024 * 1024;

fn alarm_sounds_dir(app: &AppHandle) -> Option<std::path::PathBuf> {
    let dir = storage_dir(app).join("alarm-sounds");
    fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn import_alarm_sound(app: &AppHandle, src: &Path) -> Result<String, String> {
    let dir = alarm_sounds_dir(app).ok_or_else(|| "cannot create alarm-sounds dir".to_string())?;
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("unsupported audio format: {}", ext));
    }
    let metadata = fs::metadata(src).map_err(|e| format!("cannot read sound file: {}", e))?;
    if !metadata.is_file() {
        return Err("sound path is not a file".to_string());
    }
    if metadata.len() > MAX_ALARM_SOUND_BYTES {
        return Err(format!(
            "sound file is too large ({} bytes, limit {})",
            metadata.len(),
            MAX_ALARM_SOUND_BYTES
        ));
    }

    // Deterministic name per source file: re-importing the same
    // file overwrites its copy instead of accumulating garbage.
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("custom")
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let dest = dir.join(format!("{}.{}", stem, ext));
    fs::copy(src, &dest).map_err(|e| format!("copy failed: {}", e))?;
    info!("Alarm sound imported: {:?}", dest);
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
async fn open_file_dialog(
    app: AppHandle,
    window: WebviewWindow,
    extensions: Option<Vec<String>>,
) -> Option<String> {
    let requested = extensions.unwrap_or_default();
    let mut filters: Vec<String> = requested
        .iter()
        .map(|ext| ext.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|ext| AUDIO_EXTENSIONS.contains(&ext.as_str()))
        .collect();
    if filters.is_empty() {
        filters = AUDIO_EXTENSIONS
            .iter()
            .map(|ext| (*ext).to_string())
            .collect();
    }
    let filter_refs: Vec<&str> = filters.iter().map(String::as_str).collect();
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .dialog()
        .file()
        .add_filter("Audio", &filter_refs)
        .pick_file(move |file_path| {
            let _ = tx.send(file_path);
        });

    let picked = rx.await.ok().flatten()?;
    let path = picked.as_path()?.to_path_buf();

    match import_alarm_sound(&app, &path) {
        Ok(stored) => Some(stored),
        Err(e) => {
            warn!("open_file_dialog: {}", e);
            None
        }
    }
}

#[tauri::command]
fn set_startup(app: AppHandle, on: bool) {
    let _ = update_settings(&app, |s| {
        s.start_with_windows = on;
        Ok(())
    });

    // Windows: register/unregister in HKCU\...\Run via reg.exe.
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let result = if on {
            let exe_path = std::env::current_exe()
                .ok()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            let reg_value = format!("\"{}\" --startup", exe_path);
            Command::new("reg")
                .args([
                    "add",
                    "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
                    "/v",
                    "CyberClock",
                    "/d",
                    &reg_value,
                    "/f",
                ])
                .output()
        } else {
            Command::new("reg")
                .args([
                    "delete",
                    "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
                    "/v",
                    "CyberClock",
                    "/f",
                ])
                .output()
        };
        match result {
            Ok(out) if !out.status.success() => {
                warn!(
                    "set_startup({}): reg.exe failed: {}",
                    on,
                    String::from_utf8_lossy(&out.stderr)
                );
            }
            Err(e) => warn!("set_startup({}): reg.exe failed: {}", on, e),
            _ => {}
        }
    }
}

// ─────────────────────────────────────────────────────────────
// Alarm System
// ─────────────────────────────────────────────────────────────

fn parse_time(time_str: &str) -> (u32, u32) {
    let parts: Vec<&str> = time_str.split(':').collect();
    if parts.len() == 2 {
        let h = parts[0].parse().unwrap_or(0);
        let m = parts[1].parse().unwrap_or(0);
        (h, m)
    } else {
        (0, 0)
    }
}

fn is_time_in_chime_schedule(now: chrono::DateTime<Local>, settings: &AppSettings) -> bool {
    if !settings.alarm_schedule_enabled {
        return true;
    }
    let (sh, sm) = parse_time(&settings.alarm_schedule_start);
    let (eh, em) = parse_time(&settings.alarm_schedule_end);
    let now_minutes = now.hour() * 60 + now.minute();
    let start_minutes = sh * 60 + sm;
    let end_minutes = eh * 60 + em;
    if start_minutes <= end_minutes {
        now_minutes >= start_minutes && now_minutes <= end_minutes
    } else {
        // Crosses midnight
        now_minutes >= start_minutes || now_minutes <= end_minutes
    }
}

fn check_alarms(app: &AppHandle) {
    let settings = load_settings(app);
    let now = Local::now();
    let minute = now.minute();
    let hour = now.hour();

    // Master audio mute: no chimes at all while muted (the frontend also
    // guards its audio engine, but the scheduler is the single source of
    // truth — it never even emits the event).
    if settings.audio_muted {
        return;
    }

    let chimes_active = settings.hourly_chimes_enabled == Some(true)
        && !settings.voice_announcer.enabled
        && is_time_in_chime_schedule(now, &settings);

    let alarm_state = app.state::<AlarmState>();

    // Check quarter-hour chimes (at :00, :15, :30, and :45).
    if chimes_active && settings.alarm_quarter_hour.enabled && minute.is_multiple_of(15) {
        let mut last = lock_or_recover(&alarm_state.last_quarter_hour);
        if last.is_none_or(|(h, m)| h != hour || m != minute) {
            *last = Some((hour, minute));
            drop(last);

            let alarm_data = serde_json::json!({
                "type": "quarter-hour",
                "sound": settings.alarm_quarter_hour.sound,
                "customPath": settings.alarm_quarter_hour.custom_path,
                "volume": settings.chime_volume
            });

            emit_to_active(app, "alarm:chime", alarm_data);
        }
    }

    // Check half-hour chimes (at :00 and :30).
    if chimes_active && settings.alarm_half_hour.enabled && (minute == 0 || minute == 30) {
        let mut last = lock_or_recover(&alarm_state.last_half_hour);
        if last.is_none_or(|(h, m)| h != hour || m != minute) {
            *last = Some((hour, minute));
            drop(last);

            let alarm_data = serde_json::json!({
                "type": "half-hour",
                "sound": settings.alarm_half_hour.sound,
                "customPath": settings.alarm_half_hour.custom_path,
                "volume": settings.chime_volume
            });

            emit_to_active(app, "alarm:chime", alarm_data);
        }
    }

    if chimes_active && settings.alarm_full_hour.enabled && minute == 0 {
        let mut last = lock_or_recover(&alarm_state.last_full_hour);
        if last.is_none_or(|h| h != hour) {
            *last = Some(hour);
            drop(last);

            let alarm_data = serde_json::json!({
                "type": "full-hour",
                "sound": settings.alarm_full_hour.sound,
                "customPath": settings.alarm_full_hour.custom_path,
                "volume": settings.chime_volume
            });

            emit_to_active(app, "alarm:chime", alarm_data);
        }
    }

    // Check voice time announcer
    if settings.voice_announcer.enabled {
        let is_interval_hit = match settings.voice_announcer.interval.as_str() {
            "15m" => minute.is_multiple_of(15),
            "30m" => minute == 0 || minute == 30,
            _ => minute == 0,
        };

        if is_interval_hit {
            let in_quiet = if settings.voice_announcer.quiet_hours_enabled {
                let (sh, sm) = parse_time(&settings.voice_announcer.quiet_hours_start);
                let (eh, em) = parse_time(&settings.voice_announcer.quiet_hours_end);
                let now_minutes = hour * 60 + minute;
                let start_minutes = sh * 60 + sm;
                let end_minutes = eh * 60 + em;
                if start_minutes <= end_minutes {
                    now_minutes >= start_minutes && now_minutes <= end_minutes
                } else {
                    now_minutes >= start_minutes || now_minutes <= end_minutes
                }
            } else {
                false
            };

            if !in_quiet {
                let occurrence = now.timestamp().div_euclid(60);
                let mut last = lock_or_recover(&alarm_state.last_voice_announcement);
                if *last != Some(occurrence) {
                    *last = Some(occurrence);
                    drop(last);

                    let announce_data = serde_json::json!({
                        "hour": hour,
                        "minute": minute,
                        "occurrence": occurrence
                    });

                    emit_to_active(app, "voice:announce-time", announce_data);
                }
            }
        }
    }
}

fn custom_alarm_days_mask_for_chrono_weekday(wd: chrono::Weekday) -> u8 {
    match wd {
        chrono::Weekday::Mon => 1,
        chrono::Weekday::Tue => 2,
        chrono::Weekday::Wed => 4,
        chrono::Weekday::Thu => 8,
        chrono::Weekday::Fri => 16,
        chrono::Weekday::Sat => 32,
        chrono::Weekday::Sun => 64,
    }
}

fn alarm_repeat_mask(alarm: &CustomAlarm) -> u8 {
    match alarm.repeat_mode.as_str() {
        "daily" => 127,
        "weekdays" => 31,
        "weekends" => 96,
        "once" => 0,
        _ => alarm.days_mask,
    }
}

fn compute_next_custom_alarm_datetime(
    now: chrono::DateTime<Local>,
    alarm: &CustomAlarm,
    snoozed_until: Option<i64>,
) -> Option<chrono::DateTime<Local>> {
    if let Some(timestamp) = snoozed_until {
        if timestamp > now.timestamp() {
            return Local.timestamp_opt(timestamp, 0).single();
        }
    }

    if alarm.repeat_mode == "once" || (alarm.repeat_mode.is_empty() && alarm.days_mask == 0) {
        let date = alarm
            .date
            .as_deref()
            .and_then(|value| chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d").ok())
            .unwrap_or_else(|| now.date_naive());
        let candidate = date
            .and_hms_opt(alarm.hour, alarm.minute, 0)
            .and_then(|naive| Local.from_local_datetime(&naive).single())?;
        return occurrence_is_pending(candidate, now).then_some(candidate);
    }

    let mask = alarm_repeat_mask(alarm);
    if mask == 0 {
        return None;
    }

    // Search today plus the following eight days. This covers every
    // weekly pattern and lets DST gaps/ambiguities be skipped safely.
    for offset in 0..=8 {
        let date = now.date_naive() + chrono::Duration::days(offset);
        let Some(candidate_naive) = date.and_hms_opt(alarm.hour, alarm.minute, 0) else {
            continue;
        };
        let Some(candidate) = Local.from_local_datetime(&candidate_naive).single() else {
            continue;
        };
        if !occurrence_is_pending(candidate, now) {
            continue;
        }
        let weekday_mask = custom_alarm_days_mask_for_chrono_weekday(candidate.weekday());
        if mask & weekday_mask != 0 {
            return Some(candidate);
        }
    }

    None
}

fn custom_alarm_matches_now(now: chrono::DateTime<Local>, alarm: &CustomAlarm) -> bool {
    if now.hour() != alarm.hour || now.minute() != alarm.minute {
        return false;
    }
    if alarm.repeat_mode == "once" || (alarm.repeat_mode.is_empty() && alarm.days_mask == 0) {
        return alarm
            .date
            .as_deref()
            .map(|date| date == now.date_naive().to_string())
            .unwrap_or(true);
    }
    let mask = alarm_repeat_mask(alarm);
    mask & custom_alarm_days_mask_for_chrono_weekday(now.weekday()) != 0
}

/// Native notification text for the active language.
///
/// The table is generated by `build.rs` from `src/shared/locales/*.json`, so
/// the six translations stay in the catalogs instead of being written again
/// in Rust. A missing language falls back to the default catalog.
mod notifications {
    include!(concat!(env!("OUT_DIR"), "/notification_strings.rs"));

    fn row(
        code: &str,
    ) -> Option<&'static (&'static str, &'static str, &'static str, &'static str)> {
        NOTIFICATION_STRINGS
            .iter()
            .find(|(candidate, _, _, _)| *candidate == code)
    }

    pub fn alarm_title(code: &str) -> &'static str {
        row(code).map(|(_, word, _, _)| *word).unwrap_or("Alarm")
    }

    pub fn alarm_fallback_body(code: &str) -> &'static str {
        row(code)
            .map(|(_, _, alarm, _)| *alarm)
            .unwrap_or("CyberClock alarm")
    }

    pub fn clock_drift_body(code: &str) -> &'static str {
        row(code)
            .map(|(_, _, _, drift)| *drift)
            .unwrap_or("The system time seems wrong: off by {drift}. Sync your Windows clock.")
    }
}

fn send_alarm_notification(app: &AppHandle, alarm: &CustomAlarm) {
    use tauri_plugin_notification::NotificationExt;

    let code = display_language(app);
    let title = if alarm.label.trim().is_empty() {
        notifications::alarm_title(&code).to_string()
    } else {
        alarm.label.clone()
    };
    let body = if alarm.message.trim().is_empty() {
        notifications::alarm_fallback_body(&code).to_string()
    } else {
        alarm.message.clone()
    };
    if let Err(error) = app.notification().builder().title(title).body(body).show() {
        warn!("alarm notification failed: {}", error);
    }
}

fn custom_alarms_scheduler(app: AppHandle) {
    // IDs make the scheduler independent of the old three-slot limit and
    // keep snoozes stable when the user inserts or deletes an alarm.
    let mut last_fired_by_id: HashMap<String, i64> = HashMap::new();

    loop {
        let settings = load_settings(&app);
        let now = Local::now();
        let state = app.state::<AlarmState>();
        let snoozed = lock_or_recover(&state.snoozed_alarms).clone();

        let mut nexts: Vec<(chrono::DateTime<Local>, usize, String)> = Vec::new();
        for (idx, alarm) in settings.custom_alarms.iter().enumerate() {
            if !alarm.enabled {
                continue;
            }
            let id = if alarm.id.trim().is_empty() {
                format!("alarm-{}", idx + 1)
            } else {
                alarm.id.clone()
            };
            if let Some(next_dt) =
                compute_next_custom_alarm_datetime(now, alarm, snoozed.get(&id).copied())
            {
                nexts.push((next_dt, idx, id));
            }
        }

        if nexts.is_empty() {
            std::thread::sleep(std::time::Duration::from_secs(15));
            continue;
        }

        nexts.sort_by_key(|(dt, _, _)| dt.timestamp());
        let (earliest, earliest_idx, earliest_id) = nexts[0].clone();
        let delay_secs = earliest.signed_duration_since(now).num_seconds();
        // Stay asleep until the minute is about to start. Waking a few
        // seconds early used to fail the exact-minute check, then sleep
        // past the alarm entirely.
        if delay_secs > 1 {
            let chunk = std::cmp::min(delay_secs.saturating_sub(1), 30).max(1);
            std::thread::sleep(std::time::Duration::from_secs(chunk as u64));
            continue;
        }

        let now2 = Local::now();
        let current_settings = load_settings(&app);
        if let Some(alarm) = current_settings.custom_alarms.get(earliest_idx) {
            if alarm.enabled {
                let occurrence = earliest.timestamp();
                let already = last_fired_by_id
                    .get(&earliest_id)
                    .copied()
                    .map(|timestamp| timestamp == occurrence)
                    .unwrap_or(false);

                if already {
                    std::thread::sleep(std::time::Duration::from_secs(15));
                    continue;
                }

                let snooze_timestamp = lock_or_recover(&state.snoozed_alarms)
                    .get(&earliest_id)
                    .copied();
                let is_snooze = snooze_timestamp
                    .map(|timestamp| now2.timestamp() + 1 >= timestamp)
                    .unwrap_or(false);
                let should_fire =
                    is_snooze || custom_alarm_matches_now(now2, alarm) || delay_secs <= 1;

                if should_fire {
                    last_fired_by_id.insert(earliest_id.clone(), occurrence);
                    if is_snooze {
                        lock_or_recover(&state.snoozed_alarms).remove(&earliest_id);
                    }

                    let alarm_data = serde_json::json!({
                        "type": "custom",
                        "alarmId": earliest_id,
                        "label": alarm.label,
                        "message": alarm.message,
                        "repeatMode": alarm.repeat_mode,
                        "icon": alarm.icon,
                        "snoozeMinutes": alarm.snooze_minutes,
                        "sound": alarm.sound,
                        "customPath": alarm.custom_path,
                        "soundRepeatCount": alarm.sound_repeat_count,
                        "soundUntilDismiss": alarm.sound_until_dismiss,
                        "soundPauseSecs": alarm.sound_pause_secs,
                        "deleteAfter": alarm.delete_after,
                        "voiceRead": alarm.voice_read,
                        "volume": current_settings.alarm_volume,
                        "audioMuted": current_settings.audio_muted
                    });

                    emit_alarm_chime(&app, alarm_data);
                    send_alarm_notification(&app, alarm);

                    // A one-time alarm becomes inactive after firing.
                    // Snooze re-enables it through the command above.
                    if alarm.repeat_mode == "once" {
                        let fired_id = earliest_id.clone();
                        let fired_index = earliest_idx;
                        let _ = update_settings(&app, |settings| {
                            if let Some((_, item)) =
                                settings.custom_alarms.iter_mut().enumerate().find(
                                    |(index, item)| {
                                        item.id == fired_id
                                            || (item.id.trim().is_empty() && *index == fired_index)
                                    },
                                )
                            {
                                item.enabled = false;
                            }
                            Ok(())
                        });
                        let _ = app.emit("settings:updated", load_settings(&app));
                    }
                }
            }
        }

        // Recalculate frequently so a newly-created alarm or a time change
        // becomes live without restarting CyberClock.
        std::thread::sleep(std::time::Duration::from_secs(10));
    }
}

// ─────────────────────────────────────────────────────────────
// Custom HTML Tray Menu (CyberPaste style)
// ─────────────────────────────────────────────────────────────

/// One floating widget's click-through entry for the tray submenu.
/// `kind`/`seq` come from the window label ("float-timer-2").
#[derive(Clone, serde::Serialize)]
pub struct CtpWindowState {
    pub label: String,
    pub kind: String,
    pub seq: u32,
    pub on: bool,
}

#[derive(Clone, serde::Serialize)]
pub struct TrayMenuState {
    pub version: String,
    pub dev: bool,
    pub is_visible: bool,
    pub window_state: String,
    pub window_mode: String,
    pub language: String,
    pub update_available: bool,
    /// Version label of the pending release, so the tray's notice control can name it in its
    /// tooltip. Null when no release is pending or the user skipped it.
    pub update_version: Option<String>,
    pub theme: String,
    pub mini_zoom: f64,
    pub ui_scale: f64,
    pub auto_update: bool,
    pub audio_muted: bool,
    pub mini_click_through: bool,
    /// Currently open floating widgets with their own click-through
    /// state; the tray submenu renders one toggle per widget and keeps
    /// disabled rows for the kinds with no open instance.
    pub click_through_windows: Vec<CtpWindowState>,
    pub relax_playing: Option<String>,
    pub relax_widget_open: bool,
    /// True when the reported relax playback is paused; the tray then
    /// offers "resume" instead of "pause".
    pub relax_paused: bool,
    /// Friendly form of the configured show/hide hotkey
    /// ("Alt+Shift+C"); empty when the shortcut is disabled.
    pub hotkey: String,
    pub show_suite_recommendations: bool,
    pub flyout_side: String,
    pub vertical_align: String,
}

static TRAY_MENU_ANCHOR: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static TRAY_MENU_PENDING_SHOW: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

const TRAY_MENU_SHADOW_PAD: f64 = 20.0;
const TRAY_MENU_FLYOUT_EXTRA_W: f64 = 364.0; // 360px flyout slot + 4px gap

/// Query the target monitor's work area and effective DPI scale at `(anchor_x, anchor_y)`.
/// Always resolves against the monitor under the anchor rather than `win.scale_factor()`,
/// because the hidden tray window may still live on another monitor with a different DPI.
#[cfg(windows)]
fn monitor_work_area_and_scale(anchor_x: i32, anchor_y: i32) -> Option<(i32, i32, i32, i32, f64)> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

    let monitor = unsafe {
        MonitorFromPoint(
            POINT {
                x: anchor_x,
                y: anchor_y,
            },
            MONITOR_DEFAULTTONEAREST,
        )
    };
    if monitor.is_null() {
        return None;
    }
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let ok = unsafe { GetMonitorInfoW(monitor, &mut info) };
    if ok == 0 {
        return None;
    }
    let mut dpi_x: u32 = 0;
    let mut dpi_y: u32 = 0;
    let hr = unsafe { GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) };
    let scale = if hr == 0 && dpi_x > 0 {
        dpi_x as f64 / 96.0
    } else {
        1.0
    };
    Some((
        info.rcWork.left,
        info.rcWork.top,
        info.rcWork.right,
        info.rcWork.bottom,
        scale,
    ))
}

fn tray_menu_geometry(
    win: &tauri::WebviewWindow,
    anchor_x: i32,
    anchor_y: i32,
    logical_w: f64,
    logical_h: f64,
    canvas_logical_h: f64,
) -> (i32, i32, u32, u32, &'static str, &'static str, f64) {
    let monitor = win
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .find(|m| is_position_in_monitor(anchor_x, anchor_y, m))
        .or_else(|| win.primary_monitor().ok().flatten())
        .or_else(|| win.current_monitor().ok().flatten());

    #[cfg(windows)]
    let win_mon_info = monitor_work_area_and_scale(anchor_x, anchor_y);
    #[cfg(not(windows))]
    let win_mon_info: Option<(i32, i32, i32, i32, f64)> = None;

    let (min_x, min_y, max_x, max_y, scale) =
        if let Some((wa_x0, wa_y0, wa_x1, wa_y1, dpi_scale)) = win_mon_info {
            let resolved_scale = if dpi_scale > 0.0 {
                dpi_scale
            } else {
                monitor
                    .as_ref()
                    .map(|m| m.scale_factor())
                    .unwrap_or_else(|| win.scale_factor().unwrap_or(1.0))
            };
            (wa_x0, wa_y0, wa_x1, wa_y1, resolved_scale)
        } else if let Some(m) = monitor {
            let pos = m.position();
            let size = m.size();
            (
                pos.x,
                pos.y,
                pos.x + size.width as i32,
                pos.y + size.height as i32,
                m.scale_factor(),
            )
        } else {
            (0, 0, 1920, 1080, win.scale_factor().unwrap_or(1.0))
        };

    let width_px = (logical_w * scale).round() as i32;
    let height_px = (logical_h * scale).round() as i32;

    let gap = (4.0 * scale).round() as i32;
    let shadow_pad_px = (TRAY_MENU_SHADOW_PAD * scale).round() as i32;
    let extra_w_px = (TRAY_MENU_FLYOUT_EXTRA_W * scale).round() as i32;

    let max_card_h = (max_y - min_y - 2 * gap).max(200);
    let card_w = (width_px - 2 * shadow_pad_px).max(1);
    let card_h = (height_px - 2 * shadow_pad_px).min(max_card_h).max(1);
    let main_w_px = card_w + 2 * shadow_pad_px;
    let main_h_px = card_h + 2 * shadow_pad_px;

    let anchor_in_left_strip = anchor_x < min_x;
    let anchor_in_right_strip = anchor_x >= max_x;
    let (mut card_x, mut card_y);
    let is_taskbar_at_top = anchor_y < (min_y + max_y) / 2;
    if anchor_in_left_strip {
        card_x = anchor_x + gap;
        card_y = anchor_y - card_h / 2;
    } else if anchor_in_right_strip {
        card_x = anchor_x - card_w - gap;
        card_y = anchor_y - card_h / 2;
    } else {
        card_x = anchor_x - card_w / 2;
        if is_taskbar_at_top {
            card_y = anchor_y + gap;
        } else {
            card_y = (anchor_y - card_h - gap).max(min_y);
        }
    }

    card_x = card_x.clamp(min_x, (max_x - card_w).max(min_x));
    card_y = card_y.clamp(min_y, (max_y - card_h).max(min_y));

    let main_win_x = card_x - shadow_pad_px;
    let main_win_y = card_y - shadow_pad_px;

    let space_left = card_x - min_x;
    let space_right = max_x - (card_x + card_w);
    let flyout_side = if space_left >= extra_w_px && space_right < extra_w_px {
        "left"
    } else if space_right >= extra_w_px && space_left < extra_w_px {
        "right"
    } else if anchor_x >= (min_x + max_x) / 2 {
        "left"
    } else {
        "right"
    };

    let vertical_align = if is_taskbar_at_top { "top" } else { "bottom" };

    let canvas_card_h = (((canvas_logical_h.max(logical_h) - 2.0 * TRAY_MENU_SHADOW_PAD) * scale)
        .round() as i32)
        .clamp(card_h, max_card_h);
    let final_h_px = canvas_card_h + 2 * shadow_pad_px;
    let final_w_px = main_w_px + extra_w_px;

    let canvas_x = if flyout_side == "left" {
        main_win_x - extra_w_px
    } else {
        main_win_x
    };
    let min_canvas_y = min_y - shadow_pad_px;
    let max_canvas_y = (max_y + shadow_pad_px - final_h_px).max(min_canvas_y);
    let canvas_y = if vertical_align == "top" {
        main_win_y.clamp(min_canvas_y, max_canvas_y)
    } else {
        (main_win_y + main_h_px - final_h_px).clamp(min_canvas_y, max_canvas_y)
    };

    (
        canvas_x,
        canvas_y,
        final_w_px as u32,
        final_h_px as u32,
        flyout_side,
        vertical_align,
        scale,
    )
}

fn current_tray_flyout_orientation(app: &AppHandle) -> (&'static str, &'static str) {
    let Some(win) = app.get_webview_window("tray_menu") else {
        return ("left", "bottom");
    };
    let Some((anchor_x, anchor_y)) = TRAY_MENU_ANCHOR.lock().ok().and_then(|g| *g) else {
        return ("left", "bottom");
    };
    let (_, _, _, _, flyout_side, vertical_align, _) =
        tray_menu_geometry(&win, anchor_x, anchor_y, 290.0, 420.0, 460.0);
    (flyout_side, vertical_align)
}

/// Strip the keyboard-event prefixes ("KeyC" -> "C", "Digit5" -> "5")
/// from the canonical hotkey so the tray hint reads like the user typed
/// it in Settings ("Alt+Shift+C", not "Alt+Shift+KeyC").
fn friendly_hotkey(canonical: &str) -> String {
    canonical
        .split('+')
        .map(|part| {
            part.strip_prefix("Key")
                .or_else(|| part.strip_prefix("Digit"))
                .unwrap_or(part)
        })
        .collect::<Vec<_>>()
        .join("+")
}

pub fn collect_tray_menu_state(app: &AppHandle) -> TrayMenuState {
    let settings = load_settings(app);
    let target_label = if settings.window_mode == "full" {
        "main"
    } else {
        "mini"
    };
    let window_state = if let Some(target_win) = app.get_webview_window(target_label) {
        if target_win.is_minimized().unwrap_or(false) {
            "minimized".to_string()
        } else if target_win.is_visible().unwrap_or(false) {
            "visible".to_string()
        } else {
            "hidden".to_string()
        }
    } else {
        "hidden".to_string()
    };
    let is_visible = window_state == "visible";
    let relax_playing = app
        .state::<AlarmState>()
        .relax_playing
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let relax_paused = *lock_or_recover(&app.state::<AlarmState>().relax_paused);

    let pending_ver = pending_update_version(app);
    let is_skipped = match (&settings.skipped_update_version, &pending_ver) {
        (Some(skipped), Some(pending)) => skipped == pending,
        _ => false,
    };
    let update_available = pending_ver.is_some() && !is_skipped;
    // The tray names the pending version in the notice tooltip, so it travels with the state.
    let update_version = if update_available { pending_ver } else { None };

    // Submenu rows, ordered like the spawn menu (timer, sw, cal,
    // analog, relax), instances by slot number.
    const KIND_RANK: [(&str, u8); 5] = [
        ("timer", 0),
        ("sw", 1),
        ("cal", 2),
        ("analog", 3),
        ("relax", 4),
    ];
    let mut click_through_windows: Vec<CtpWindowState> = app
        .webview_windows()
        .into_keys()
        .filter(|label| label.starts_with("float-"))
        .map(|label| {
            let rest = &label["float-".len()..];
            let (kind, seq) = match rest.rsplit_once('-') {
                Some((k, s)) => (k.to_string(), s.parse::<u32>().unwrap_or(1)),
                None => (rest.to_string(), 1),
            };
            CtpWindowState {
                on: settings
                    .float_click_through
                    .get(&label)
                    .copied()
                    .unwrap_or(false),
                label,
                kind,
                seq,
            }
        })
        .collect();
    click_through_windows.sort_by(|a, b| {
        let ra = KIND_RANK
            .iter()
            .find(|(k, _)| *k == a.kind)
            .map(|(_, r)| *r)
            .unwrap_or(u8::MAX);
        let rb = KIND_RANK
            .iter()
            .find(|(k, _)| *k == b.kind)
            .map(|(_, r)| *r)
            .unwrap_or(u8::MAX);
        ra.cmp(&rb)
            .then(a.seq.cmp(&b.seq))
            .then(a.label.cmp(&b.label))
    });

    let (flyout_side, vertical_align) = current_tray_flyout_orientation(app);

    TrayMenuState {
        version: app.package_info().version.to_string(),
        dev: cfg!(debug_assertions),
        is_visible,
        window_state,
        window_mode: settings.window_mode.clone(),
        language: settings.language.clone(),
        update_available,
        update_version,
        theme: settings.theme.clone(),
        mini_zoom: settings.mini_zoom,
        ui_scale: settings.ui_scale,
        auto_update: settings.auto_update,
        audio_muted: settings.audio_muted,
        mini_click_through: settings.mini_click_through,
        click_through_windows,
        relax_playing,
        relax_widget_open: app.get_webview_window(RELAX_WIDGET_LABEL).is_some(),
        relax_paused,
        hotkey: friendly_hotkey(&settings.hotkey_toggle),
        show_suite_recommendations: settings.show_suite_recommendations,
        flyout_side: flyout_side.to_string(),
        vertical_align: vertical_align.to_string(),
    }
}

#[tauri::command]
fn get_tray_menu_state(app: AppHandle) -> TrayMenuState {
    collect_tray_menu_state(&app)
}

/// Set click-through for one window ("mini" or a "float-*" label).
/// Used by the tray submenu's per-widget toggles.
#[tauri::command]
fn set_widget_click_through(app: AppHandle, label: String, on: bool) -> bool {
    set_click_through_state(&app, &label, on)
}

/// Set click-through for the mini clock and every open floating widget
/// at once (the tray submenu's "all" actions). One write, one broadcast.
#[tauri::command]
fn set_all_click_through(app: AppHandle, on: bool) -> bool {
    let labels: Vec<String> = app
        .webview_windows()
        .into_keys()
        .filter(|label| label.starts_with("float-"))
        .collect();
    let updated = update_settings(&app, |s| {
        s.mini_click_through = on;
        for label in &labels {
            if on {
                s.float_click_through.insert(label.clone(), true);
            } else {
                s.float_click_through.remove(label);
            }
        }
        Ok(())
    });
    if updated.is_err() {
        return false;
    }
    apply_all_click_through(&app);
    let _ = app.emit("settings:updated", load_settings(&app));
    let state = collect_tray_menu_state(&app);
    let _ = app.emit("tray-menu-state", &state);
    true
}

#[tauri::command]
fn report_relax_playing(
    app: AppHandle,
    window: WebviewWindow,
    track: Option<String>,
    paused: bool,
) {
    let state = app.state::<AlarmState>();
    let caller = window.label().to_string();
    let mut playing = lock_or_recover(&state.relax_playing);
    let mut source = lock_or_recover(&state.relax_playing_source);
    let mut is_paused = lock_or_recover(&state.relax_paused);
    match track {
        // A window engaging playback becomes the reported source; the
        // newest reporter wins.
        Some(t) => {
            *playing = Some(t);
            *source = Some(caller);
            *is_paused = paused;
        }
        // A window clearing its playback only resets the shared state if
        // it is the reported source, so one window stopping cannot clobber
        // the other's playback report.
        None => {
            if source.as_deref() == Some(caller.as_str()) {
                *playing = None;
                *source = None;
                *is_paused = false;
            }
        }
    }
    let stopped = playing.is_none();
    drop(is_paused);
    drop(source);
    drop(playing);
    if stopped {
        request_main_release(&app);
    }
}

#[tauri::command]
fn hide_tray_menu(app: AppHandle) {
    let pending = TRAY_MENU_PENDING_SHOW.swap(false, Ordering::AcqRel);
    if pending
        || app
            .get_webview_window("tray_menu")
            .is_some_and(|win| win.is_visible().unwrap_or(false))
    {
        hide_auxiliary_window(&app, "tray_menu");
        let _ = app.emit("tray-menu-hide", ());
    }
}

/// Bring the currently configured clock window to the foreground before the
/// custom tray menu takes focus. This restores discoverability when the clock
/// is visible but has fallen behind another window, without changing the
/// user's Always on Top preference or showing a deliberately hidden clock.
fn focus_clock_for_tray_menu(app: &AppHandle) {
    let settings = load_settings(app);
    let target_label = if settings.window_mode == "full" {
        "main"
    } else {
        "mini"
    };
    let Some(clock) = app.get_webview_window(target_label) else {
        return;
    };
    if !clock.is_visible().unwrap_or(false) || clock.is_minimized().unwrap_or(false) {
        return;
    }

    let _ = clock.show();
    reapply_click_through(app, &clock);
    let _ = clock.set_focus();
}

/// Position and size in ONE atomic Windows operation. Resizing and moving
/// in two separate calls lets a frame land in between (window already
/// resized but not yet moved), which read as a flicker every time the
/// tray menu changed size.
#[cfg(windows)]
fn set_window_rect_atomic(win: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) -> bool {
    let Ok(hwnd) = win.hwnd() else {
        return false;
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
    unsafe {
        SetWindowPos(
            hwnd.0 as windows_sys::Win32::Foundation::HWND,
            windows_sys::Win32::UI::WindowsAndMessaging::HWND_TOP,
            x,
            y,
            w as i32,
            h as i32,
            SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }
    true
}

#[cfg(windows)]
fn disable_window_transitions(win: &tauri::WebviewWindow) {
    let Ok(hwnd) = win.hwnd() else {
        return;
    };
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: windows_sys::Win32::Foundation::HWND,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }
    const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
    let disabled: i32 = 1;
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd.0 as windows_sys::Win32::Foundation::HWND,
            DWMWA_TRANSITIONS_FORCEDISABLED,
            &disabled as *const i32 as *const std::ffi::c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

fn apply_tray_window_rect(win: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) {
    #[cfg(windows)]
    if set_window_rect_atomic(win, x, y, w, h) {
        // Crossing onto a monitor with a different DPI makes Windows dispatch WM_DPICHANGED
        // during SetWindowPos, and tao's handler rescales via the OS suggested rect. Re-apply
        // once the HWND sits on the destination monitor so the final physical rect holds.
        let pos_mismatch = win
            .outer_position()
            .map(|p| p.x != x || p.y != y)
            .unwrap_or(true);
        let size_mismatch = win
            .outer_size()
            .map(|s| s.width != w || s.height != h)
            .unwrap_or(true);
        if pos_mismatch || size_mismatch {
            let _ = set_window_rect_atomic(win, x, y, w, h);
        }
        return;
    }
    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: w,
        height: h,
    }));
    let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
}

#[tauri::command]
fn tray_menu_ready(app: AppHandle, width: f64, height: f64, canvas_height: Option<f64>) {
    let Some(win) = app.get_webview_window("tray_menu") else {
        return;
    };

    let (anchor_x, anchor_y) = TRAY_MENU_ANCHOR
        .lock()
        .ok()
        .and_then(|g| *g)
        .unwrap_or((100, 100));
    let (x, y, w, h, _, _, _) = tray_menu_geometry(
        &win,
        anchor_x,
        anchor_y,
        width,
        height,
        canvas_height.unwrap_or(height),
    );
    apply_tray_window_rect(&win, x, y, w, h);

    if TRAY_MENU_PENDING_SHOW.swap(false, std::sync::atomic::Ordering::SeqCst) {
        let _ = win.show();
        let _ = win.set_focus();
        refresh_taskbar_tab(&win);
    }
}

// Must be async: see the note above spawn_float. This is the entry
// point for the tray menu ("New Timer" / "New Stopwatch" etc.).
#[tauri::command]
async fn tray_menu_action(app: AppHandle, action: String) {
    hide_tray_menu(app.clone());

    match action.as_str() {
        "toggle_visibility" => {
            toggle_clock_visibility(&app);
        }
        "reveal" => {
            if is_any_clock_window_visible(&app) {
                focus_clock_for_tray_menu(&app);
            } else {
                show_clock_window(&app);
            }
        }
        "show" => {
            show_clock_window(&app);
        }
        "hide" => {
            hide_all_clock_windows(&app);
            broadcast_active_window(&app, "none");
        }
        "full" => {
            open_full_mode(&app, None).await;
        }
        "mini" => {
            switch_to_mini_mode(app).await;
        }
        "new_timer_tray" => {
            spawn_float_window(&app, "timer");
        }
        "new_stopwatch_tray" => {
            spawn_float_window(&app, "sw");
        }
        "new_timer" => {
            spawn_float_window(&app, "timer");
        }
        "new_stopwatch" => {
            spawn_float_window(&app, "sw");
        }
        "new_calendar" | "new_calendar_tray" => {
            spawn_float_window(&app, "cal");
        }
        "new_analog" | "new_analog_tray" => {
            spawn_float_window(&app, "analog");
        }
        "new_relax" | "new_relax_tray" => {
            spawn_float(app, "relax".into()).await;
        }
        "new_alarm" => {
            open_full_mode(&app, Some("new-alarm")).await;
        }
        "home" | "timer" | "stopwatch" | "relax" | "settings" | "keyboard-shortcuts" => {
            open_full_mode(&app, Some(&action)).await;
        }
        // Quick relax toggle from the tray: play/pause whichever window
        // reported playback (main relax view or the float widget) without
        // leaving the current view. Falls back to main when nothing is
        // reported, matching the pre-widget behavior.
        "relax_toggle" => {
            if let Err(error) = send_relax_control(app, serde_json::json!("toggle")).await {
                warn!("Could not toggle Relax: {error}");
            }
        }
        "about" => {
            show_about_window(&app).await;
        }
        "open-update" => {
            open_update_notice(app).await;
        }
        "center_widgets" | "center-widgets" => {
            center_open_widgets_on_active_monitor(&app);
        }
        "check-updates" | "check_updates" => {
            ABOUT_UPDATE_CHECK.store(true, Ordering::Release);
            if show_about_window(&app).await {
                let _ = app.emit_to("about", "about:trigger-check", ());
            } else {
                ABOUT_UPDATE_CHECK.store(false, Ordering::Release);
            }
        }
        "quit" => {
            exit_app(&app);
        }
        _ => {}
    }
}

async fn show_tray_menu_at(app: AppHandle, anchor_x: i32, anchor_y: i32) {
    // Also treat a second click during the first WebView load as a dismissal.
    if TRAY_MENU_PENDING_SHOW.swap(true, Ordering::AcqRel)
        || app
            .get_webview_window("tray_menu")
            .is_some_and(|win| win.is_visible().unwrap_or(false))
    {
        hide_tray_menu(app);
        return;
    }
    if let Ok(mut slot) = TRAY_MENU_ANCHOR.lock() {
        *slot = Some((anchor_x, anchor_y));
    }

    focus_clock_for_tray_menu(&app);

    let Some(win) = load_auxiliary_window(&app, "tray_menu").await else {
        TRAY_MENU_PENDING_SHOW.store(false, Ordering::Release);
        return;
    };
    #[cfg(windows)]
    disable_window_transitions(&win);
    // Move the hidden window onto the destination monitor before measuring in JS so WebView2
    // adopts the target monitor's DPI before `reportSize()` runs and never flashes a stale scale.
    let (stage_x, stage_y, stage_w, stage_h, _, _, target_scale) =
        tray_menu_geometry(&win, anchor_x, anchor_y, 290.0, 460.0, 460.0);
    if win
        .scale_factor()
        .map(|s| (s - target_scale).abs() > 0.01)
        .unwrap_or(true)
        || !win
            .outer_position()
            .map(|p| (p.x - stage_x).abs() <= 2 && (p.y - stage_y).abs() <= 2)
            .unwrap_or(false)
    {
        apply_tray_window_rect(&win, stage_x, stage_y, stage_w, stage_h);
    }
    if TRAY_MENU_PENDING_SHOW.load(Ordering::Acquire) {
        let _ = win.emit("tray-menu-show", ());
    } else if !win.is_visible().unwrap_or(false) {
        hide_auxiliary_window(&app, "tray_menu");
    }
}

/// Open the tray menu without a native right click.
///
/// The popup only exists after the tray icon is right-clicked, which no
/// automated check can produce, so `npm run tray:check` could only load
/// `menu.html` as a plain page. This exposes the same entry point the icon's
/// event handler calls, and exists only in a debug build: a release binary has
/// no such command, so nothing new is reachable at runtime for a user.
#[cfg(debug_assertions)]
#[tauri::command]
async fn debug_show_tray_menu(app: AppHandle, anchor_x: i32, anchor_y: i32) {
    show_tray_menu_at(app, anchor_x, anchor_y).await;
}

fn clamp_tray_tooltip(text: String) -> String {
    if text.chars().count() > 63 {
        format!("{}…", text.chars().take(62).collect::<String>())
    } else {
        text
    }
}

fn format_tray_tooltip(shortcut: Option<&str>) -> String {
    let clean = shortcut.unwrap_or("").trim();
    let text = if clean.is_empty() {
        "CyberClock".to_string()
    } else {
        format!("CyberClock · {clean}")
    };
    clamp_tray_tooltip(text)
}

fn setup_tray(app: &AppHandle) -> Result<(), tauri::Error> {
    let default_icon = app
        .default_window_icon()
        .cloned()
        .ok_or(tauri::Error::InvalidIcon(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "default window icon missing",
        )))?;
    #[cfg(debug_assertions)]
    let default_icon = dev_tray_badge::apply(default_icon);
    let settings = load_settings(app);
    let tooltip = format_tray_tooltip(
        (!settings.hotkey_toggle.is_empty()).then_some(settings.hotkey_toggle.as_str()),
    );
    let _tray = TrayIconBuilder::with_id("main")
        .icon(default_icon)
        .tooltip(tooltip)
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
            match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } => {
                    let app = tray.app_handle();
                    hide_tray_menu(app.clone());
                    reveal_clock(app);
                }
                TrayIconEvent::Click {
                    button: MouseButton::Right,
                    button_state: MouseButtonState::Up,
                    position,
                    rect,
                    ..
                } => {
                    let app = tray.app_handle().clone();
                    // Anchor at the icon's CENTER: vertical taskbars put the
                    // icon mid-bar, and menus (native ones too) open beside/
                    // above that center — anchoring at the rect's top edge
                    // made the menu float visibly higher than other tray
                    // menus and far away on a left-edge taskbar.
                    let (x, y) = {
                        use tauri::{Position, Size};
                        match (rect.position, rect.size) {
                            (Position::Physical(p), Size::Physical(s)) => {
                                (p.x + (s.width as i32) / 2, p.y + (s.height as i32) / 2)
                            }
                            _ => (position.x.round() as i32, position.y.round() as i32),
                        }
                    };
                    tauri::async_runtime::spawn(show_tray_menu_at(app, x, y));
                }
                _ => {}
            }
        })
        .build(app)?;

    Ok(())
}

// ─────────────────────────────────────────────────────────────
// Window Initialization
// ─────────────────────────────────────────────────────────────

fn show_initial_window(app: &AppHandle) {
    let mut settings = load_settings(app);

    // Reconcile the saved Start-with-Windows preference with the actual
    // HKCU Run entry: the registry is what really decides whether the app
    // boots with Windows, and the NSIS installer's checkbox (or msconfig,
    // antivirus cleanups…) can change it behind the settings file's back.
    // The Settings UI must reflect reality.
    #[cfg(target_os = "windows")]
    {
        let registered = {
            use std::process::Command;
            Command::new("reg")
                .args([
                    "query",
                    "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
                    "/v",
                    "CyberClock",
                ])
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
        };
        if registered != settings.start_with_windows {
            let actual = registered;
            let _ = update_settings(app, |s| {
                s.start_with_windows = actual;
                Ok(())
            });
            settings.start_with_windows = actual;
        }
    }

    // Hide all windows first
    for window in app.webview_windows().values() {
        let _ = window.hide();
    }

    let is_startup = std::env::args().any(|arg| arg == "--startup");
    let is_mini = if !settings.onboarding_done {
        false
    } else if is_startup && settings.start_in_mini_mode {
        true
    } else {
        settings.window_mode != "full"
    };

    // Show appropriate window based on mode
    if !is_mini {
        show_clock_window(app);
    } else if let Some(mini) = app.get_webview_window("mini") {
        if settings.window_mode != "mini" {
            if let Err(error) = update_settings(app, |s| {
                s.window_mode = "mini".into();
                Ok(())
            }) {
                warn!("Could not save startup in Mini Mode: {error}");
            }
        }
        restore_mini_position(&mini, &settings);
        #[cfg(windows)]
        attach_window_drag_subclass(&mini);
        let _ = mini.show();
        // Re-assert the taskbar DeleteTab: at a Run-key boot start the
        // taskbar may not exist yet, and the one-shot registration tao
        // performs at creation is silently lost (the mini then keeps a
        // permanent taskbar button).
        refresh_taskbar_tab(&mini);
        reapply_click_through(app, &mini);
    }

    if is_mini {
        broadcast_active_window(app, "mini");
    }

    // Restore floating windows if they were open before closing
    if settings.restore_float_widgets {
        if settings.float_cal_open {
            spawn_float_window(app, "cal");
        }
        if settings.float_analog_open {
            spawn_float_window(app, "analog");
        }
        if settings.float_relax_open {
            spawn_float_window(app, "relax");
        }
        let saved_widgets = settings.open_float_widgets.clone();
        for widget in saved_widgets {
            spawn_float_window_with_slot(app, &widget.kind, Some(&widget.label), widget.position);
        }
    }
}

// ─────────────────────────────────────────────────────────────
// Application Entry Point
// ─────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Focus existing window when second instance is launched
            let settings = load_settings(app);
            if settings.window_mode == "full" {
                show_clock_window(app);
            } else if let Some(mini) = app.get_webview_window("mini") {
                let _ = mini.unminimize();
                let _ = mini.show();
                reapply_click_through(app, &mini);
                refresh_taskbar_tab(&mini);
                let _ = mini.set_focus();
            }
            if settings.window_mode != "full" {
                broadcast_active_window(app, "mini");
            }
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("cyberclock".into()),
                    }),
                ])
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AlarmState::default())
        .manage(UpdaterState::default())
        .setup(|app| {
            // Debug builds only. The tray check needs WebView2's DevTools port,
            // and whether the variable reached this process at all is the one
            // fact its CI job cannot see from the outside. Logged first, before
            // this setup creates a window, so the line explains the browser
            // rather than trailing it. A hosted runner starts the browser
            // without the port even though this variable is present, so
            // CYBERCLOCK_TEST_WEBVIEW2_ARGS passes the same flags through the
            // builder instead (see webview2_browser_args_override).
            #[cfg(debug_assertions)]
            match std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
                Ok(value) if value.contains("remote-debugging-port") => {
                    info!("debug: WebView2 browser arguments {:?}", value)
                }
                Ok(value) => warn!(
                    "debug: WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS is set without a debugging port: {:?}",
                    value
                ),
                Err(_) => warn!("debug: WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS is not set"),
            }
            #[cfg(debug_assertions)]
            if let Some(value) = webview2_browser_args_override() {
                info!("debug: WebView2 test browser arguments {:?}", value);
            }
            // Setup tray icon
            if let Err(error) = setup_tray(app.handle()) {
                warn!("tray: setup failed, continuing without tray icon: {}", error);
            }

            // The mini window is non-resizable (tauri.conf.json). However,
            // moving between monitors with different DPI can still cause
            // Webview2 to apply incorrect scaling (progressive ~20% shrink).
            // Re-apply the mini target only when the physical size is wrong.
            if let Some(mini) = app.get_webview_window("mini") {
                #[cfg(windows)]
                attach_window_drag_subclass(&mini);
                let mini_for_resize = mini.clone();
                let app_for_resize = app.handle().clone();
                mini.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. }
                        if !APP_EXITING.load(Ordering::SeqCst) =>
                    {
                        api.prevent_close();
                        exit_app(&app_for_resize);
                    }
                    WindowEvent::Moved(_) => {
                        hide_mini_tip(app_for_resize.clone());
                    }
                    WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                        restore_target_size(&mini_for_resize);
                        // While the settings peek is docked, follow
                        // resizes (zoom changes) so the mini never
                        // spills past the work area edge.
                        let peek_moved = MINI_PREVIEW
                            .lock()
                            .ok()
                            .and_then(|guard| guard.as_ref().map(|st| st.moved))
                            .unwrap_or(false);
                        if peek_moved {
                            if let Some((x, y)) = mini_dock_pos(&app_for_resize, &mini_for_resize) {
                                let _ = mini_for_resize.set_position(tauri::Position::Physical(
                                    tauri::PhysicalPosition::new(x, y),
                                ));
                            }
                        }
                    }
                    _ => {}
                });
            }

            // Load settings and show initial window
            let settings = load_settings(app.handle());
            EDGE_LIMITS_ENABLED.store(settings.mini_edge_limits, Ordering::Release);
            init_updater(app.handle(), settings.auto_update);
            show_initial_window(app.handle());

            if settings.onboarding_done && !settings.has_seen_tray_pin_tip {
                let pin_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    show_tray_pin_tip_window(&pin_handle, true).await;
                });
            }

            // Keep taskbar tabs honest: re-assert DeleteTab/AddTab on the
            // visible windows so a boot start that beat the taskbar (or an
            // Explorer restart, which drops every registration) cannot
            // leave a phantom taskbar button on the mini clock.
            #[cfg(target_os = "windows")]
            spawn_taskbar_tab_poll(app.handle().clone());

            // Check at the start of every minute, with the remaining 15-second
            // boundaries as catch-up opportunities. Re-align after each wake.
            let app_handle = app.handle().clone();
            std::thread::spawn(move || loop {
                let now = Local::now();
                let elapsed_ms = (now.second() % 15) * 1000 + now.timestamp_subsec_millis();
                std::thread::sleep(std::time::Duration::from_millis(u64::from(
                    15_000 - elapsed_ms,
                )));
                check_alarms(&app_handle);
            });

            // Scheduler for custom alarms
            let app_for_custom = app.handle().clone();
            std::thread::spawn(move || {
                custom_alarms_scheduler(app_for_custom);
            });

            // Watch monitors for layout and DPI changes (robust multi-monitor support)
            let app_for_monitors = app.handle().clone();
            std::thread::spawn(move || {
                watch_monitors(app_for_monitors);
            });

            // Relax scheduler loop (robust backend time check)
            let app_for_relax = app.handle().clone();
            std::thread::spawn(move || {
                relax_scheduler_loop(app_for_relax);
            });

            // Clock accuracy loop (NTP drift check + wrong-time warning)
            let app_for_clock = app.handle().clone();
            std::thread::spawn(move || {
                clock_accuracy_loop(app_for_clock);
            });

            // Fullscreen monitor watcher (hide mini clock and widgets on fullscreen displays)
            let app_for_fs = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_millis(750));
                check_fullscreen_widgets(&app_for_fs);
            });

            // Global hotkey (show/hide the clock)
            register_app_hotkey(app.handle());

            info!(
                "CyberClock v{} started (mode: {})",
                app.package_info().version,
                settings.window_mode
            );

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            github_star::star_repository,
            get_settings,
            get_active_window,
            speak_announcement,
            save_settings,
            patch_settings,
            snooze_alarm,
            dismiss_alarm,
            reset_settings,
            close_window,
            minimize_window,
            get_window_position,
            move_window,
            set_window_size,
            pass_mini_margin,
            drag_mini,
            toggle_always_on_top,
            open_window,
            take_about_update_check,
            main_ready,
            release_idle_main,
            get_active_alarm,
            hide_window,
            spawn_float,
            send_relax_control,
            close_relax_widget,
            switch_to_full_mode,
            switch_to_mini_mode,
            set_mini_preview,
            prepare_widget_menu,
            open_mini_context_menu,
            close_mini_context_menu,
            mini_menu_ready,
            open_mini_tip,
            get_mini_tip_payload,
            get_mini_tip_placement,
            mini_tip_ready,
            hide_mini_tip,
            set_mini_tip_hovered,
            schedule_hide_mini_tip,
            menu_action,
            get_menu_caller,
            get_open_float_labels,
            get_tray_menu_state,
            set_widget_click_through,
            set_all_click_through,
            report_relax_playing,
            hide_tray_menu,
            tray_menu_ready,
            tray_menu_action,
            // Debug builds only; see the command's own comment.
            #[cfg(debug_assertions)]
            debug_show_tray_menu,
            get_screens,
            select_display,
            reset_mini_position,
            open_file_dialog,
            set_startup,
            get_app_version,
            is_portable,
            is_msstore,
            check_for_updates,
            get_update_status,
            open_update_notice,
            dismiss_update_notice,
            download_update,
            cancel_update_download,
            install_update,
            open_taskbar_settings,
            show_tray_pin_tip,
            get_tray_pin_tip_state,
            resize_tray_pin_tip,
            dismiss_tray_pin_tip,
            open_tray_pin_settings,
            open_datetime_properties,
            check_clock_accuracy,
            get_time_sync_task_status,
            setup_time_sync_task,
            remove_time_sync_task,
            sync_system_clock,
            set_hotkey,
            open_external_url,
            clamp_current_window_to_monitors,
            set_analog_menu_capture,
            center_open_widgets,
            export_backup,
            import_backup,
            auto_backup_now,
            list_auto_backups,
            restore_auto_backup,
            pick_auto_backup_dir,
            open_auto_backup_dir,
            open_data_folder
        ]);

    // Build the app without starting the event loop, so the settings
    // store can be managed BEFORE the config windows are created (the
    // frontend's onInit invokes get_settings as soon as a window loads
    // — managing state inside setup() would be too late and panic).
    //
    // Tauri creates the windows declared in tauri.conf.json itself, outside
    // `apply_test_webview2_args`. Stamp the test arguments into that config so
    // those windows and the ones the app builds by hand end up with the same
    // browser arguments; WebView2 rejects a profile whose windows differ.
    let mut context = tauri::generate_context!();
    #[cfg(debug_assertions)]
    if let Some(args) = webview2_browser_args_override() {
        for window in context.config_mut().app.windows.iter_mut() {
            window.additional_browser_args = Some(args.clone());
        }
    }
    let app = builder
        .build(context)
        .expect("error while building tauri application");
    app.manage(init_settings_store(app.handle()));
    // Rotating safety net: snapshot the previous session's settings once
    // per launch (pruned to the configured keep count). Off the main
    // thread; the webviews load afterwards and cannot miss it.
    {
        let app_handle = app.handle().clone();
        std::thread::spawn(move || {
            if load_settings(&app_handle).auto_backup_enabled {
                if let Err(e) = create_auto_backup(&app_handle) {
                    warn!("Auto backup on launch failed: {}", e);
                }
            }
        });
    }
    app.run(|app, event| {
        if let tauri::RunEvent::WindowEvent {
            label,
            event: WindowEvent::Destroyed,
            ..
        } = event
        {
            if label == RELAX_WIDGET_LABEL && !APP_EXITING.load(Ordering::SeqCst) {
                set_relax_widget_open(app, app.get_webview_window(RELAX_WIDGET_LABEL).is_some());
                request_main_release(app);
            } else if label == "main" {
                MAIN_READY.store(false, Ordering::Release);
            } else if label == "mini_tip" {
                MINI_TIP_HWND.store(0, Ordering::Release);
            }
        }
    });
}

#[cfg(test)]
mod alarm_schedule_tests {
    use super::occurrence_is_pending;
    use chrono::{Local, TimeZone};

    #[test]
    fn a_due_alarm_stays_pending_through_the_grace_window() {
        let now = Local
            .with_ymd_and_hms(2026, 9, 29, 12, 11, 20)
            .single()
            .unwrap();
        let scheduled = Local
            .with_ymd_and_hms(2026, 9, 29, 12, 11, 0)
            .single()
            .unwrap();
        let upcoming = Local
            .with_ymd_and_hms(2026, 9, 29, 12, 12, 0)
            .single()
            .unwrap();
        let missed = Local
            .with_ymd_and_hms(2026, 9, 29, 12, 8, 0)
            .single()
            .unwrap();
        assert!(occurrence_is_pending(scheduled, now));
        assert!(occurrence_is_pending(upcoming, now));
        assert!(!occurrence_is_pending(missed, now));
    }
}

#[cfg(test)]
mod tray_tooltip_tests {
    use super::*;

    #[test]
    fn tray_tooltip_uses_the_suite_format() {
        assert_eq!(
            format_tray_tooltip(Some("Alt+Shift+C")),
            "CyberClock · Alt+Shift+C"
        );
    }

    #[test]
    fn tray_tooltip_without_shortcut_is_the_app_name() {
        assert_eq!(format_tray_tooltip(None), "CyberClock");
        assert_eq!(format_tray_tooltip(Some("")), "CyberClock");
        assert_eq!(format_tray_tooltip(Some("   ")), "CyberClock");
    }

    #[test]
    fn tray_tooltip_is_capped_at_63_chars_with_an_ellipsis() {
        let tooltip = format_tray_tooltip(Some(&"X".repeat(80)));
        assert_eq!(tooltip.chars().count(), 63);
        assert!(tooltip.ends_with('…'));
        assert!(tooltip.starts_with("CyberClock · "));
    }
}

#[cfg(test)]
mod backup_file_tests {
    use super::*;

    /// A settings file whose one alarm uses a custom sound.
    fn settings_with_sound(path: &str) -> AppSettings {
        let mut settings = AppSettings::default();
        let mut alarm = CustomAlarm::default();
        alarm.id = "alarm-1".to_string();
        alarm.label = "Wake up".to_string();
        alarm.custom_path = Some(path.to_string());
        settings.custom_alarms.push(alarm);
        settings
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("cyberclock-test-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_zip_backup_carries_the_sound_and_reads_it_back() {
        let dir = temp_dir("zip-roundtrip");
        let sounds = dir.join("alarm-sounds");
        fs::create_dir_all(&sounds).unwrap();
        let sound_file = sounds.join("beep.mp3");
        fs::write(&sound_file, b"fake-mp3-bytes").unwrap();

        let settings = settings_with_sound(&sound_file.to_string_lossy());
        let json = serde_json::to_string_pretty(&settings).unwrap();
        let names = custom_sound_names(&settings);
        assert_eq!(names, vec!["beep.mp3".to_string()]);

        let archive = dir.join("backup.zip");
        write_backup_zip(&archive, &json, &sounds, &names).unwrap();

        let backup = read_backup_file(&archive).unwrap();
        assert_eq!(backup.json, json);
        assert_eq!(backup.sounds.len(), 1);
        assert_eq!(backup.sounds[0].0, "beep.mp3");
        assert_eq!(fs::read(&backup.sounds[0].1).unwrap(), b"fake-mp3-bytes");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_plain_json_backup_still_imports() {
        // Exports made before this change are plain JSON files.
        let dir = temp_dir("json-legacy");
        let file = dir.join("backup.json");
        let settings = settings_with_sound("/nowhere/gone.mp3");
        let json = serde_json::to_string_pretty(&settings).unwrap();
        fs::write(&file, &json).unwrap();

        let backup = read_backup_file(&file).unwrap();
        assert_eq!(backup.json, json);
        assert!(backup.sounds.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_sound_outside_the_app_folder_is_not_packed() {
        // The path is recorded by file name, but only names the settings still
        // reference are packed; a blank or missing one adds nothing.
        let mut settings = AppSettings::default();
        let mut alarm = CustomAlarm::default();
        alarm.id = "alarm-1".to_string();
        alarm.label = "Silent".to_string();
        alarm.custom_path = Some("   ".to_string());
        settings.custom_alarms.push(alarm);

        assert!(custom_sound_names(&settings).is_empty());
    }

    #[test]
    fn restoring_sounds_writes_them_and_relinks_the_alarm() {
        let dir = temp_dir("relink");
        let sounds = dir.join("alarm-sounds");
        let source = dir.join("beep-source.mp3");
        fs::write(&source, b"bytes").unwrap();
        let payload = vec![("beep.mp3".to_string(), source)];

        let written = restore_backup_sounds(&sounds, &payload).unwrap();
        assert_eq!(written, 1);
        assert_eq!(fs::read(sounds.join("beep.mp3")).unwrap(), b"bytes");

        // The imported path pointed at another machine; the restored copy wins.
        let mut settings = settings_with_sound("C:/old-machine/alarm-sounds/beep.mp3");
        let expected = sounds.join("beep.mp3").to_string_lossy().to_string();
        let mut relinked = 0usize;
        for alarm in &mut settings.custom_alarms {
            let candidate = sounds.join(
                Path::new(alarm.custom_path.as_ref().unwrap())
                    .file_name()
                    .unwrap(),
            );
            if candidate.is_file() {
                alarm.custom_path = Some(candidate.to_string_lossy().to_string());
                relinked += 1;
            }
        }
        assert_eq!(relinked, 1);
        assert_eq!(
            settings.custom_alarms[0].custom_path.as_deref(),
            Some(expected.as_str())
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn snapshot_names_are_recognised_in_both_formats() {
        assert!(is_auto_backup_path(Path::new(
            "cyberclock-backup-20261205-010203.json"
        )));
        assert!(is_auto_backup_path(Path::new(
            "cyberclock-backup-20261205-010203.zip"
        )));
        // Anything else in the folder is not ours to list or delete.
        assert!(!is_auto_backup_path(Path::new(
            "cyberclock-backup-20261205-010203.txt"
        )));
        assert!(!is_auto_backup_path(Path::new("notes.json")));
        assert!(!is_auto_backup_path(Path::new(
            "cyberclock-backup-20261205-010203"
        )));
    }

    #[test]
    fn a_sound_name_cannot_escape_the_target_folder() {
        // The name comes from the archive, so a path must be reduced to its
        // file name instead of being joined as-is.
        let dir = temp_dir("traversal");
        let sounds = dir.join("alarm-sounds");
        let source = dir.join("payload.mp3");
        fs::write(&source, b"x").unwrap();
        let payload = vec![("../escaped.mp3".to_string(), source)];
        restore_backup_sounds(&sounds, &payload).unwrap();

        assert!(sounds.join("escaped.mp3").is_file());
        assert!(!dir.join("escaped.mp3").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn plain_json_backup_over_the_settings_limit_is_rejected() {
        let dir = temp_dir("json-limit");
        let file = dir.join("huge.json");
        fs::write(&file, vec![b' '; (MAX_BACKUP_JSON_BYTES + 1) as usize]).unwrap();

        let error = read_backup_file(&file)
            .err()
            .expect("oversized JSON backup should be rejected");
        assert!(error.contains("too large"), "unexpected error: {error}");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_backup_over_the_entry_limit_is_rejected() {
        let dir = temp_dir("zip-entry-limit");
        let archive = dir.join("many-entries.zip");
        let mut zip = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        {
            use std::io::Write as _;
            zip.start_file(BACKUP_JSON_ENTRY, options).unwrap();
            zip.write_all(b"{}").unwrap();
        }
        for index in 0..MAX_BACKUP_ENTRIES {
            zip.start_file(format!("extra-{}.txt", index), options)
                .unwrap();
        }
        zip.finish().unwrap();

        let error = read_backup_file(&archive)
            .err()
            .expect("archive with too many entries should be rejected");
        assert!(
            error.contains("too many entries"),
            "unexpected error: {error}"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_backup_over_the_json_limit_is_rejected() {
        let dir = temp_dir("zip-json-limit");
        let archive = dir.join("huge-json.zip");
        let payload = " ".repeat((MAX_BACKUP_JSON_BYTES + 1) as usize);
        write_backup_zip(&archive, &payload, &dir, &[]).unwrap();

        let error = read_backup_file(&archive)
            .err()
            .expect("zip with an oversized settings entry should be rejected");
        assert!(
            error.contains("backup settings are too large"),
            "unexpected error: {error}"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_backup_over_the_sound_count_limit_is_rejected() {
        let dir = temp_dir("zip-sound-count");
        let archive = dir.join("too-many-sounds.zip");
        let mut zip = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        {
            use std::io::Write as _;
            zip.start_file(BACKUP_JSON_ENTRY, options).unwrap();
            zip.write_all(b"{}").unwrap();
            for index in 0..=MAX_BACKUP_SOUNDS {
                zip.start_file(
                    format!("{}sound-{}.mp3", BACKUP_SOUNDS_ENTRY, index),
                    options,
                )
                .unwrap();
                zip.write_all(b"x").unwrap();
            }
        }
        zip.finish().unwrap();

        let error = read_backup_file(&archive)
            .err()
            .expect("archive with too many sounds should be rejected");
        assert!(
            error.contains("too many sounds"),
            "unexpected error: {error}"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_backup_over_the_sound_size_limit_is_rejected() {
        let dir = temp_dir("zip-sound-size");
        let archive = dir.join("huge-sound.zip");
        let mut zip = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .compression_level(Some(1));
        {
            use std::io::Write as _;
            zip.start_file(BACKUP_JSON_ENTRY, options).unwrap();
            zip.write_all(b"{}").unwrap();
            zip.start_file(format!("{}huge.wav", BACKUP_SOUNDS_ENTRY), options)
                .unwrap();
            zip.write_all(&vec![0u8; (MAX_BACKUP_SOUND_BYTES + 1) as usize])
                .unwrap();
        }
        zip.finish().unwrap();

        let error = read_backup_file(&archive)
            .err()
            .expect("archive with an oversized sound should be rejected");
        assert!(error.contains("too large"), "unexpected error: {error}");

        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod backup_zip_external_tests {
    use super::*;

    /// Writes a real archive to a fixed path so an external tool can inspect it.
    ///
    /// The in-process tests prove the app can read back what it wrote; this one
    /// exists to prove the file is a standard zip and not something only this
    /// code understands. It is ignored by default because it leaves a file
    /// behind for the caller to inspect.
    #[test]
    #[ignore = "leaves a file for external inspection"]
    fn write_sample_archive_for_external_check() {
        let dir = std::env::temp_dir().join("cyberclock-zip-sample");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("alarm-sounds")).unwrap();
        fs::write(dir.join("alarm-sounds").join("beep.mp3"), b"MP3-PAYLOAD").unwrap();

        let mut settings = AppSettings::default();
        let mut alarm = CustomAlarm::default();
        alarm.id = "alarm-1".to_string();
        alarm.label = "Sample".to_string();
        alarm.custom_path = Some(
            dir.join("alarm-sounds")
                .join("beep.mp3")
                .to_string_lossy()
                .to_string(),
        );
        settings.custom_alarms.push(alarm);

        let json = serde_json::to_string_pretty(&settings).unwrap();
        let names = custom_sound_names(&settings);
        let archive = dir.join("sample.zip");
        write_backup_zip(&archive, &json, &dir.join("alarm-sounds"), &names).unwrap();
        println!("SAMPLE_ARCHIVE={}", archive.display());
    }
}

#[cfg(test)]
mod external_url_tests {
    use super::is_allowed_external_url;

    #[test]
    fn accepts_https_and_ms_settings_urls() {
        assert!(is_allowed_external_url(
            "https://github.com/CyberGems/CyberClock/releases"
        ));
        assert!(is_allowed_external_url("https://cybergems.org"));
        assert!(is_allowed_external_url("ms-settings:speech"));
        assert!(is_allowed_external_url(
            "  https://github.com/CyberGems/CyberClock  "
        ));
    }

    #[test]
    fn rejects_other_schemes_and_bare_prefixes() {
        assert!(!is_allowed_external_url("http://example.com"));
        assert!(!is_allowed_external_url("file:///etc/passwd"));
        assert!(!is_allowed_external_url("ms-settings:"));
        assert!(!is_allowed_external_url("https://"));
        assert!(!is_allowed_external_url(""));
    }

    #[test]
    fn rejects_whitespace_and_control_characters() {
        assert!(!is_allowed_external_url("https://example.com & calc"));
        assert!(!is_allowed_external_url("https://example.com\ncalc"));
        assert!(!is_allowed_external_url("https://example.com\tfoo"));
    }
}

#[cfg(test)]
mod webview2_args_tests {
    #[cfg(debug_assertions)]
    use super::{webview2_browser_args_override, WRY_WEBVIEW2_DEFAULT_ARGS};

    /// Sets and restores the test variable so tests never leak into each other.
    #[cfg(debug_assertions)]
    struct ArgsGuard {
        previous: Option<std::ffi::OsString>,
    }

    #[cfg(debug_assertions)]
    impl ArgsGuard {
        fn set(value: Option<&str>) -> Self {
            let previous = std::env::var_os("CYBERCLOCK_TEST_WEBVIEW2_ARGS");
            match value {
                Some(text) => std::env::set_var("CYBERCLOCK_TEST_WEBVIEW2_ARGS", text),
                None => std::env::remove_var("CYBERCLOCK_TEST_WEBVIEW2_ARGS"),
            }
            Self { previous }
        }
    }

    #[cfg(debug_assertions)]
    impl Drop for ArgsGuard {
        fn drop(&mut self) {
            match self.previous.take() {
                Some(value) => std::env::set_var("CYBERCLOCK_TEST_WEBVIEW2_ARGS", value),
                None => std::env::remove_var("CYBERCLOCK_TEST_WEBVIEW2_ARGS"),
            }
        }
    }

    #[cfg(debug_assertions)]
    #[test]
    fn the_test_arguments_are_inert_until_the_variable_is_set() {
        let _guard = ArgsGuard::set(None);
        assert_eq!(webview2_browser_args_override(), None);

        {
            let _blank = ArgsGuard::set(Some("  \t "));
            assert_eq!(webview2_browser_args_override(), None);
        }

        let _args = ArgsGuard::set(Some("--remote-debugging-port=9337"));
        let value = webview2_browser_args_override().expect("an explicit value is forwarded");
        // The wry defaults are restored, then the test flag is appended.
        assert!(value.starts_with(WRY_WEBVIEW2_DEFAULT_ARGS));
        assert!(value.ends_with("--remote-debugging-port=9337"));
    }

    /// The constant above must match the wry source that compiled, otherwise the
    /// desktop E2E would silently disable features the shipped build keeps.
    ///
    /// Reading the dependency source is the guard: a wry upgrade that changes
    /// its default arguments fails here until the constant is updated.
    #[cfg(debug_assertions)]
    #[test]
    fn the_webview2_default_arguments_match_the_wry_source() {
        /// `name = "wry"` followed by its version in Cargo.lock.
        fn locked_wry_version(lockfile: &str) -> Option<String> {
            let mut in_wry = false;
            for line in lockfile.lines() {
                let line = line.trim();
                if line.starts_with("name = ") {
                    in_wry = line == r#"name = "wry""#;
                } else if in_wry && line.starts_with("version = ") {
                    return Some(
                        line.trim_start_matches("version = ")
                            .trim_matches('"')
                            .to_string(),
                    );
                }
            }
            None
        }

        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let lockfile = std::fs::read_to_string(manifest_dir.join("Cargo.lock"))
            .expect("Cargo.lock sits next to the crate manifest");
        let version = locked_wry_version(&lockfile).expect("wry is a locked dependency");

        // The registry checkout of exactly that version, wherever CARGO_HOME is.
        let cargo_home = std::env::var_os("CARGO_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| {
                std::env::var_os("USERPROFILE")
                    .or_else(|| std::env::var_os("HOME"))
                    .map(|home| std::path::PathBuf::from(home).join(".cargo"))
            })
            .expect("a cargo home is resolvable");
        let registry = cargo_home.join("registry").join("src");
        let mut source = None;
        for index in std::fs::read_dir(&registry).into_iter().flatten().flatten() {
            let candidate = index
                .path()
                .join(format!("wry-{version}"))
                .join("src")
                .join("webview2")
                .join("mod.rs");
            if candidate.is_file() {
                source = Some(candidate);
                break;
            }
        }
        let Some(source) = source else {
            // A vendored or offline build has no registry checkout to compare
            // against; skipping is honest, asserting on a guess is not.
            eprintln!(
                "skipping: wry-{version} source not found under {}",
                registry.display()
            );
            return;
        };

        let text = std::fs::read_to_string(&source).expect("the wry source is readable");
        let expected = format!("let default_args = \"{WRY_WEBVIEW2_DEFAULT_ARGS}\";");
        assert!(
            text.contains(&expected),
            "wry-{version} no longer uses {WRY_WEBVIEW2_DEFAULT_ARGS} as its default WebView2 arguments; update WRY_WEBVIEW2_DEFAULT_ARGS"
        );
    }

    /// WebView2 refuses a second window with different browser arguments
    /// (`ERROR_INVALID_STATE`, 0x8007139F), so every creation site must route
    /// through `apply_test_webview2_args`. Missing one is what made the aux
    /// windows unopenable under the test hook in the sister app.
    #[test]
    fn every_webview_creation_site_applies_the_test_arguments() {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut sites = 0;
        for entry in std::fs::read_dir(&src).expect("the source tree is readable") {
            let path = entry.expect("a source entry").path();
            if path.extension().and_then(|value| value.to_str()) != Some("rs") {
                continue;
            }
            let text = std::fs::read_to_string(&path).expect("a source file is readable");
            // This test names the constructors itself; scanning its own body
            // would flag it. Only production code is checked.
            let production = text.split("#[cfg(test)]").next().unwrap_or(&text);
            for (index, line) in production.lines().enumerate() {
                if !line.contains("WebviewWindowBuilder::new(")
                    && !line.contains("WebviewWindowBuilder::from_config(")
                {
                    continue;
                }
                sites += 1;
                // The helper either wraps the call or is applied to the builder
                // a few lines later, so the window covers the creation
                // expression plus the next few lines.
                let window: Vec<&str> = production
                    .lines()
                    .skip(index.saturating_sub(1))
                    .take(8)
                    .collect();
                assert!(
                    window
                        .iter()
                        .any(|line| line.contains("apply_test_webview2_args")),
                    "{}:{} creates a webview without apply_test_webview2_args, so the test hook would open it with different browser arguments",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    index + 1
                );
            }
        }
        assert!(
            sites >= 3,
            "expected every webview creation site to be scanned, found {sites}"
        );
    }

    /// The mirror of the guard above: no window may set browser arguments by
    /// itself.
    ///
    /// `apply_test_webview2_args` is the single place that decides them. A
    /// direct `additional_browser_args` call would reopen the same
    /// `ERROR_INVALID_STATE` failure from the other side, and it also replaces
    /// the wry defaults, so the window would run a different feature set.
    #[test]
    fn no_webview_sets_browser_arguments_outside_the_helper() {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");

        /// Line range of `fn <name>`, from its `fn` keyword to its closing brace.
        fn function_range<'a>(lines: &[&'a str], name: &str) -> Option<(usize, usize)> {
            let start = lines
                .iter()
                .position(|line| line.contains(&format!("fn {name}")))?;
            let mut depth = 0isize;
            let mut opened = false;
            for (offset, line) in lines.iter().enumerate().skip(start) {
                for ch in line.chars() {
                    match ch {
                        '{' => {
                            depth += 1;
                            opened = true;
                        }
                        '}' => depth -= 1,
                        _ => {}
                    }
                }
                if opened && depth == 0 {
                    return Some((start, offset));
                }
            }
            None
        }

        // The helper is defined in this file; its range is resolved once, so a
        // rename or a move fails loudly instead of silently allowing nothing.
        let own_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("src")
            .join("lib.rs");
        let own = std::fs::read_to_string(&own_path).expect("lib.rs is readable");
        let own_production = own.split("#[cfg(test)]").next().unwrap_or(&own);
        let own_lines: Vec<&str> = own_production.lines().collect();
        let helper = function_range(&own_lines, "apply_test_webview2_args")
            .expect("apply_test_webview2_args must exist; update this guard if it was renamed");

        let mut offenders = Vec::new();
        for entry in std::fs::read_dir(&src).expect("the source tree is readable") {
            let path = entry.expect("a source entry").path();
            if path.extension().and_then(|value| value.to_str()) != Some("rs") {
                continue;
            }
            let text = std::fs::read_to_string(&path).expect("a source file is readable");
            let production = text.split("#[cfg(test)]").next().unwrap_or(&text);
            let is_own_file = path == own_path;
            for (index, line) in production.lines().enumerate() {
                // Doc comments describe the API; they do not call it.
                let trimmed = line.trim_start();
                if trimmed.starts_with("///") || trimmed.starts_with("//") {
                    continue;
                }
                if !line.contains(".additional_browser_args(") {
                    continue;
                }
                if is_own_file && index >= helper.0 && index <= helper.1 {
                    continue;
                }
                offenders.push(format!(
                    "{}:{}",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    index + 1
                ));
            }
        }
        assert!(
            offenders.is_empty(),
            "these lines set browser arguments outside apply_test_webview2_args: {}",
            offenders.join(", ")
        );
    }
}
