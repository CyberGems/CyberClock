use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::RwLock;
use tauri::{AppHandle, Manager};

use log::{error, info, warn};

// ─────────────────────────────────────────────────────────────
// Settings Structures
// ─────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct AlarmSettings {
    pub enabled: bool,
    pub sound: String,
    pub custom_path: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct CustomAlarm {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub message: String,
    pub enabled: bool,
    pub hour: u32,   // 0-23
    pub minute: u32, // 0-59
    // Bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64
    pub days_mask: u8,
    #[serde(default)]
    pub repeat_mode: String,
    #[serde(default)]
    pub date: Option<String>,
    pub sound: String,
    pub custom_path: Option<String>,
    #[serde(default = "default_snooze_minutes")]
    pub snooze_minutes: u32,
    /// How many times the sound plays. Ignored when `sound_until_dismiss` is set.
    #[serde(default = "default_sound_repeat_count")]
    pub sound_repeat_count: u32,
    /// Keep playing until the alarm notice is dismissed.
    #[serde(default)]
    pub sound_until_dismiss: bool,
    /// Seconds of silence between repeats.
    #[serde(default = "default_sound_pause_secs")]
    pub sound_pause_secs: u32,
    /// Remove the alarm when the notice is dismissed. Snooze keeps it.
    #[serde(default)]
    pub delete_after: bool,
    /// Visual icon chosen for the alarm. Defaults to "bell".
    #[serde(default = "default_alarm_icon")]
    pub icon: String,
    /// Spoken announcement override: "on" or "off" force it,
    /// anything else (null) follows `voice_announcer.read_alarms`.
    #[serde(default)]
    pub voice_read: Option<String>,
}

fn default_alarm_icon() -> String {
    "bell".to_string()
}

impl Default for CustomAlarm {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            message: String::new(),
            enabled: false,
            hour: 9,
            minute: 0,
            days_mask: 0,
            repeat_mode: String::new(),
            date: None,
            sound: "none".to_string(),
            custom_path: None,
            snooze_minutes: default_snooze_minutes(),
            sound_repeat_count: default_sound_repeat_count(),
            sound_until_dismiss: false,
            sound_pause_secs: default_sound_pause_secs(),
            delete_after: false,
            icon: default_alarm_icon(),
            voice_read: None,
        }
    }
}

fn default_timer_sound() -> bool {
    true
}

fn default_true() -> bool {
    true
}

fn default_auto_backup_keep() -> u32 {
    3
}

fn default_auto_cycle_interval() -> u32 {
    15
}

fn default_auto_cycle_mode() -> String {
    "sequential".to_string()
}

fn default_alarm_volume() -> f64 {
    0.75
}

fn default_snooze_minutes() -> u32 {
    10
}

fn default_sound_repeat_count() -> u32 {
    1
}

fn default_sound_pause_secs() -> u32 {
    1
}

/// Fill fields introduced by the standalone alarm experience while keeping
/// old three-slot settings readable and stable. The index fallback is
/// deterministic until the user edits or creates an alarm.
pub fn normalize_custom_alarms(settings: &mut AppSettings) {
    for (index, alarm) in settings.custom_alarms.iter_mut().enumerate() {
        if alarm.id.trim().is_empty() {
            alarm.id = format!("alarm-{}", index + 1);
        }
        if alarm.label.trim().is_empty() {
            alarm.label = format!("Alarm {}", index + 1);
        }
        if alarm.repeat_mode.trim().is_empty() {
            alarm.repeat_mode = if alarm.days_mask == 0 {
                "once".to_string()
            } else {
                "weekly".to_string()
            };
        }
        if alarm.snooze_minutes == 0 {
            alarm.snooze_minutes = default_snooze_minutes();
        }
        if alarm.sound_repeat_count == 0 {
            alarm.sound_repeat_count = default_sound_repeat_count();
        }
        if alarm.icon.trim().is_empty() {
            alarm.icon = default_alarm_icon();
        }
    }
    // The old three-slot editor stored unnamed defaults as "Alarm 1/2/3".
    // The alarm list hides those once they are off, but the scheduler
    // still rings them. Drop only that leftover shape. A renamed slot,
    // or one with a message, date, weekday, or custom sound, stays.
    settings
        .custom_alarms
        .retain(|alarm| !is_unnamed_legacy_slot(alarm));
}

fn is_unnamed_legacy_slot(alarm: &CustomAlarm) -> bool {
    let id_ok = matches!(alarm.id.as_str(), "alarm-1" | "alarm-2" | "alarm-3");
    let label_ok = matches!(alarm.label.trim(), "Alarm 1" | "Alarm 2" | "Alarm 3");
    let date_empty = alarm
        .date
        .as_ref()
        .map(|value| value.trim().is_empty())
        .unwrap_or(true);
    let path_empty = alarm
        .custom_path
        .as_ref()
        .map(|value| value.trim().is_empty())
        .unwrap_or(true);
    id_ok
        && label_ok
        && alarm.message.trim().is_empty()
        && alarm.days_mask == 0
        && date_empty
        && path_empty
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedFloatWidget {
    pub kind: String,
    pub label: String,
    pub position: Option<(i32, i32)>,
}

impl Default for SavedFloatWidget {
    fn default() -> Self {
        Self {
            kind: "timer".to_string(),
            label: "float-timer-1".to_string(),
            position: None,
        }
    }
}

impl Default for AlarmSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            sound: "chime-digital".to_string(),
            custom_path: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct RelaxSchedulerSettings {
    pub enabled: bool,
    pub time: String,
    pub repeat: u32,
    pub track: String,
    pub duration: u32,
}

impl Default for RelaxSchedulerSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            time: "22:00".to_string(),
            repeat: 60,
            track: "random-one".to_string(),
            duration: 15,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RelaxSavedMix {
    pub name: String,
    pub layers: Vec<String>,
    pub layer_volumes: HashMap<String, f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceAnnouncerSettings {
    pub enabled: bool,
    pub interval: String,
    pub voice_gender: String,
    pub voice_name: Option<String>,
    pub style: String,
    pub chime_before: bool,
    pub quiet_hours_enabled: bool,
    pub quiet_hours_start: String,
    pub quiet_hours_end: String,
    pub volume: f64,
    // Read custom alarms aloud when they ring. Independent of `enabled`,
    // which only gates the time announcements; reuses voice, style and volume.
    pub read_alarms: bool,
}

impl Default for VoiceAnnouncerSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            interval: "1h".to_string(),
            voice_gender: "auto".to_string(),
            voice_name: None,
            style: "natural".to_string(),
            chime_before: true,
            quiet_hours_enabled: false,
            quiet_hours_start: "22:00".to_string(),
            quiet_hours_end: "08:00".to_string(),
            volume: 0.85,
            read_alarms: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MiniMonitorPosition {
    pub name: String,
    pub offset: (f64, f64),
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub clock_format: String,
    // Brand wordmark drawn on the analog clock face (uppercased, max 16).
    pub clock_brand: String,
    pub show_seconds: bool,
    // Mini bar clock format, split from the full window's clock_format /
    // show_seconds. None = not chosen yet; the frontend falls back to
    // those shared keys until the user picks one.
    #[serde(default)]
    pub mini_clock_format: Option<String>,
    #[serde(default)]
    pub mini_show_seconds: Option<bool>,
    /// Expanded digital clock stage left open when full mode was last used.
    #[serde(default)]
    pub clock_stage_open: bool,
    // Automatic rotating backups (Backup & Data). The snapshot captures
    // the previous session's settings; None dir = <storage>/backups.
    #[serde(default = "default_true")]
    pub auto_backup_enabled: bool,
    #[serde(default = "default_auto_backup_keep")]
    pub auto_backup_keep: u32,
    #[serde(default)]
    pub auto_backup_dir: Option<String>,
    pub always_on_top: bool,
    pub start_with_windows: bool,
    pub start_in_mini_mode: bool,
    pub window_mode: String,
    pub mini_position: Option<(i32, i32)>,
    pub mini_monitor_position: Option<MiniMonitorPosition>,
    pub mini_opacity: f64,
    pub mini_bg_opacity: f64,
    #[serde(default)]
    pub float_cal_opacity: Option<f64>,
    #[serde(default)]
    pub float_cal_open: bool,
    #[serde(default)]
    pub float_cal_position: Option<(i32, i32)>,
    #[serde(default)]
    pub float_cal_design: Option<u32>,
    #[serde(default)]
    pub float_cal_auto_rotate: Option<bool>,
    /// ISO week column on the floating calendar. Off until the user turns it on.
    #[serde(default)]
    pub float_cal_show_weeks: bool,
    #[serde(default)]
    pub float_analog_open: bool,
    #[serde(default)]
    pub float_analog_position: Option<(i32, i32)>,
    #[serde(default)]
    pub float_analog_opacity: Option<f64>,
    #[serde(default)]
    pub float_analog_design: Option<u32>,
    #[serde(default)]
    pub float_relax_open: bool,
    #[serde(default)]
    pub float_relax_position: Option<(i32, i32)>,
    #[serde(default)]
    pub float_relax_opacity: Option<f64>,
    #[serde(default)]
    pub float_relax_design: Option<u32>,
    #[serde(default = "default_true")]
    pub float_relax_show_spectrum: bool,
    #[serde(default)]
    pub float_analog_zoom: Option<f64>,
    #[serde(default)]
    pub float_cal_zoom: Option<f64>,
    #[serde(default)]
    pub float_timer_zoom: Option<f64>,
    #[serde(default)]
    pub float_sw_zoom: Option<f64>,
    #[serde(default)]
    pub float_relax_zoom: Option<f64>,
    #[serde(default)]
    pub float_timer_opacity: Option<f64>,
    #[serde(default)]
    pub float_sw_opacity: Option<f64>,
    #[serde(default = "default_timer_sound")]
    pub timer_sound_enabled: bool,
    #[serde(default)]
    pub timer_auto_restart: bool,
    #[serde(default)]
    pub timer_design: Option<u32>,
    #[serde(default = "default_true")]
    pub timer_show_presets: bool,
    #[serde(default)]
    pub sw_design: Option<u32>,
    #[serde(default)]
    pub skipped_update_version: Option<String>,
    #[serde(default)]
    pub close_to_tray: Option<bool>,
    #[serde(default)]
    pub close_action: Option<String>,
    #[serde(default)]
    pub show_widgets_in_taskbar: bool,
    #[serde(default = "default_true")]
    pub restore_float_widgets: bool,
    #[serde(default)]
    pub open_float_widgets: Vec<SavedFloatWidget>,
    pub mini_design: u32,
    pub mini_position_locked: bool,
    #[serde(default)]
    pub timer_position_locked: bool,
    #[serde(default)]
    pub sw_position_locked: bool,
    #[serde(default)]
    pub analog_position_locked: bool,
    #[serde(default)]
    pub cal_position_locked: bool,
    #[serde(default)]
    pub relax_position_locked: bool,
    pub preferred_display_id: Option<u32>,
    // When true, full mode opens on the monitor that currently holds
    // the mouse pointer (the "active" monitor) instead of the
    // preferred display picked in the Display tab.
    pub display_auto: bool,

    // Global shortcut that toggles clock visibility, e.g. "Alt+Shift+C".
    // Empty string = no hotkey registered.
    pub hotkey_toggle: String,
    pub alarm_half_hour: AlarmSettings,
    pub alarm_full_hour: AlarmSettings,
    pub alarm_quarter_hour: AlarmSettings,
    #[serde(default)]
    pub hourly_chimes_enabled: Option<bool>,
    pub alarm_schedule_enabled: bool,
    pub alarm_schedule_start: String,
    pub alarm_schedule_end: String,
    pub alarm_volume: f64,
    #[serde(default = "default_alarm_volume")]
    pub chime_volume: f64,
    pub relax_volume: f64,
    pub relax_layer_volumes: HashMap<String, f64>,
    pub relax_mix_layers: Vec<String>,
    pub relax_saved_mixes: Vec<RelaxSavedMix>,
    pub relax_active_mix_name: Option<String>,
    pub relax_mix_expanded: bool,
    pub audio_muted: bool,
    pub relax_auto_timer: u32,
    pub last_relax_track: Option<String>,
    pub mini_collapse_date: bool,
    /// Optional 2px day-progress line on the mini clock. Off until the user asks for it.
    #[serde(default)]
    pub mini_day_progress: bool,
    pub mini_zoom: f64,
    #[serde(default)]
    pub mini_layout: Option<String>,
    #[serde(default)]
    pub mini_custom_font: Option<String>,
    #[serde(default)]
    pub mini_font_bold: Option<bool>,
    #[serde(default)]
    pub mini_font_italic: Option<bool>,
    // Date face is independent of the time face. None / "default" keeps
    // the skin's curated date font; bold and italic follow the same rule.
    #[serde(default)]
    pub mini_date_font: Option<String>,
    #[serde(default)]
    pub mini_date_font_bold: Option<bool>,
    #[serde(default)]
    pub mini_date_font_italic: Option<bool>,
    // Mouse events pass through the mini clock (toggle lives outside the
    // mini window — tray menu and Settings — because the window stops
    // responding to clicks while this is on).
    pub mini_click_through: bool,
    // Per-floating-widget click-through, keyed by window label
    // ("float-timer-1"). A missing label means interactive. timer/sw
    // entries are dropped when the widget is destroyed (slots are
    // reused); the single-instance cal/analog/relax widgets remember
    // their state across close/reopen, like their position does.
    #[serde(default)]
    pub float_click_through: HashMap<String, bool>,
    // Zero all mini-mode motion: animations AND transitions.
    pub mini_no_animations: bool,
    #[serde(default = "default_true")]
    pub mini_edge_limits: bool,
    #[serde(default = "default_true")]
    pub hide_widgets_on_fullscreen: bool,
    #[serde(default)]
    pub mini_auto_fade: Option<String>,

    // Interface text scale for the full window (multiplier on the
    // text tier; display digits and layout metrics stay fixed).
    // 0.9 = small, 1.0 = normal, 1.1 = large.
    pub ui_scale: f64,

    // Hide the analog clock in full mode — the calendar dashboard takes
    // the full width (full-mode Home view only).
    pub full_hide_clock: bool,
    #[serde(default)]
    pub full_hide_calendar: bool,
    #[serde(default)]
    pub full_auto_revert_secs: Option<u32>,

    // Analog dial design for the full-mode clock (1..10)
    pub clock_design: u32,
    #[serde(default = "default_true")]
    pub clock_show_brand: bool,
    #[serde(default)]
    pub clock_auto_cycle: bool,
    #[serde(default = "default_auto_cycle_interval")]
    pub clock_auto_cycle_interval: u32,
    #[serde(default = "default_auto_cycle_mode")]
    pub clock_auto_cycle_mode: String,

    #[serde(default)]
    pub mini_auto_cycle: bool,
    #[serde(default = "default_auto_cycle_interval")]
    pub mini_auto_cycle_interval: u32,
    #[serde(default = "default_auto_cycle_mode")]
    pub mini_auto_cycle_mode: String,

    // Custom alarm times (HH:MM) with day-of-week repetition.
    pub custom_alarms: Vec<CustomAlarm>,
    /// Saved alarm setups. They are not scheduled until the user creates
    /// an alarm from one.
    #[serde(default)]
    pub alarm_templates: Vec<CustomAlarm>,

    pub relax_scheduler: RelaxSchedulerSettings,
    pub relax_scheduler_expanded: bool,
    #[serde(default)]
    pub voice_announcer: VoiceAnnouncerSettings,

    // Hover hints. On until the user turns them off.
    #[serde(default = "default_true")]
    pub show_tooltips: bool,
    // Labels drawn on a widget face when hovering its buttons.
    #[serde(default = "default_true")]
    pub show_widget_hints: bool,

    pub language: String,
    // Optional name used by the full-mode welcome greeting.
    pub display_name: String,
    pub auto_update: bool,

    // Calendar day notes: ISO date key "YYYY-MM-DD" -> note text
    pub calendar_notes: HashMap<String, String>,

    // Clock accuracy: periodic NTP drift check (no privileges needed, it
    // only reads time). The last measurement is persisted so the
    // settings row survives restarts.
    pub clock_accuracy_enabled: bool,
    pub clock_auto_sync: bool,
    pub clock_drift_ms: Option<i64>,
    pub clock_checked_at: Option<i64>,
    pub show_suite_recommendations: bool,
    #[serde(default)]
    pub has_seen_tray_pin_tip: bool,
    #[serde(default)]
    pub onboarding_done: bool,
}

impl Default for AppSettings {
    fn default() -> AppSettings {
        AppSettings {
            // Accent tint preset id (see src/shared/tint.js); old
            // skin ids are migrated client-side on load.
            theme: "cyan".to_string(),
            clock_format: "12h".to_string(),
            clock_brand: "CYBERGEMS".to_string(),
            show_seconds: true,
            mini_clock_format: None,
            mini_show_seconds: None,
            clock_stage_open: false,
            auto_backup_enabled: true,
            auto_backup_keep: default_auto_backup_keep(),
            auto_backup_dir: None,
            always_on_top: false,
            start_with_windows: true,
            start_in_mini_mode: true,
            window_mode: "mini".to_string(),
            mini_position: None,
            mini_monitor_position: None,
            mini_opacity: 1.0,
            mini_bg_opacity: 1.0,
            float_cal_opacity: None,
            float_cal_open: false,
            float_cal_position: None,
            float_cal_design: Some(1),
            float_cal_auto_rotate: Some(false),
            float_cal_show_weeks: false,
            float_analog_open: false,
            float_analog_position: None,
            float_analog_opacity: None,
            float_analog_design: None,
            float_relax_open: false,
            float_relax_position: None,
            float_relax_opacity: None,
            float_relax_design: None,
            float_relax_show_spectrum: true,
            float_analog_zoom: None,
            float_cal_zoom: None,
            float_timer_zoom: None,
            float_sw_zoom: None,
            float_relax_zoom: None,
            float_timer_opacity: None,
            float_sw_opacity: None,
            timer_sound_enabled: true,
            timer_auto_restart: false,
            timer_design: None,
            sw_design: None,
            skipped_update_version: None,
            close_to_tray: None,
            close_action: None,
            show_widgets_in_taskbar: false,
            restore_float_widgets: true,
            open_float_widgets: Vec::new(),
            mini_design: 1,
            mini_position_locked: false,
            timer_position_locked: false,
            sw_position_locked: false,
            analog_position_locked: false,
            cal_position_locked: false,
            relax_position_locked: false,
            preferred_display_id: None,
            display_auto: true,
            hotkey_toggle: "Alt+Shift+C".to_string(),
            alarm_half_hour: AlarmSettings::default(),
            alarm_full_hour: AlarmSettings {
                enabled: true,
                sound: "chime-digital".to_string(),
                custom_path: None,
            },
            alarm_quarter_hour: AlarmSettings::default(),
            hourly_chimes_enabled: Some(true),
            alarm_schedule_enabled: false,
            alarm_schedule_start: "08:00".to_string(),
            alarm_schedule_end: "17:00".to_string(),
            alarm_volume: 0.75,
            chime_volume: 0.75,
            relax_volume: 0.8,
            relax_layer_volumes: HashMap::new(),
            relax_mix_layers: Vec::new(),
            relax_saved_mixes: Vec::new(),
            relax_active_mix_name: None,
            relax_mix_expanded: false,
            audio_muted: false,
            relax_auto_timer: 0,
            last_relax_track: None,
            mini_collapse_date: false,
            mini_day_progress: false,
            mini_zoom: 1.0,
            mini_layout: None,
            mini_custom_font: None,
            mini_font_bold: None,
            mini_font_italic: None,
            mini_date_font: None,
            mini_date_font_bold: None,
            mini_date_font_italic: None,
            mini_click_through: false,
            float_click_through: HashMap::new(),
            mini_no_animations: false,
            mini_edge_limits: true,
            hide_widgets_on_fullscreen: true,
            mini_auto_fade: None,
            ui_scale: 1.0,
            full_hide_clock: false,
            full_hide_calendar: false,
            full_auto_revert_secs: None,
            timer_show_presets: true,
            clock_design: 1,
            clock_show_brand: true,
            clock_auto_cycle: false,
            clock_auto_cycle_interval: 15,
            clock_auto_cycle_mode: "sequential".to_string(),
            mini_auto_cycle: false,
            mini_auto_cycle_interval: 15,
            mini_auto_cycle_mode: "sequential".to_string(),
            custom_alarms: Vec::new(),
            alarm_templates: Vec::new(),
            relax_scheduler: RelaxSchedulerSettings::default(),
            relax_scheduler_expanded: false,
            voice_announcer: VoiceAnnouncerSettings::default(),
            show_tooltips: true,
            show_widget_hints: true,
            language: "auto".to_string(),
            display_name: String::new(),
            auto_update: true,
            calendar_notes: HashMap::new(),
            clock_accuracy_enabled: true,
            clock_auto_sync: false,
            clock_drift_ms: None,
            clock_checked_at: None,
            show_suite_recommendations: true,
            has_seen_tray_pin_tip: false,
            onboarding_done: false,
        }
    }
}

// ─────────────────────────────────────────────────────────────
// Settings Store — single source of truth for the whole app.
// All threads (alarm scheduler, monitor watcher, relax scheduler,
// IPC commands) read and write through this shared state, so
// there is exactly one reader/writer path to the JSON file and
// no cross-thread read-modify-write races. Writes are atomic
// (temp file + rename) and keep a `.bak` copy of the last known
// good file so a crash mid-write can never destroy user data.
// ─────────────────────────────────────────────────────────────

pub struct SettingsStore {
    path: PathBuf,
    state: RwLock<AppSettings>,
}

/// Portable packages place a marker beside CyberClock.exe. Keeping the
/// detection marker-based avoids treating a normal installed copy as
/// portable merely because it happens to live outside Program Files.
fn portable_data_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    if !exe_dir.join("portable.flag").is_file() {
        return None;
    }
    Some(exe_dir.join("data"))
}

pub fn is_portable() -> bool {
    portable_data_dir().is_some()
}

/// Profile override for the suite's harnesses, from `CYBERCLOCK_USER_DATA_DIR`.
///
/// A capture or an end-to-end run must never read or write the profile of the
/// copy the user has installed. Portable builds already redirect storage with
/// a marker beside the executable; this variable does the same for a test run
/// without leaving a marker behind, which is what makes a per-run throwaway
/// profile possible. Debug builds only, and absolute paths only: a relative
/// one would silently resolve against the process working directory.
#[cfg(debug_assertions)]
fn test_data_dir() -> Option<PathBuf> {
    let raw = std::env::var_os("CYBERCLOCK_USER_DATA_DIR")?;
    let path = PathBuf::from(raw);
    path.is_absolute().then_some(path)
}

/// Shared local storage root. Installer builds keep the existing per-user
/// AppConfig location; portable builds keep settings and imported sounds in
/// a data folder beside the executable.
pub fn storage_dir(app: &AppHandle) -> PathBuf {
    #[cfg(debug_assertions)]
    if let Some(dir) = test_data_dir() {
        return dir;
    }
    portable_data_dir().unwrap_or_else(|| {
        app.path()
            .app_config_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
    })
}

pub fn init_settings_store(app: &AppHandle) -> SettingsStore {
    let dir = storage_dir(app);
    if let Err(e) = fs::create_dir_all(&dir) {
        error!("Settings: cannot create config dir {:?}: {}", dir, e);
    }
    let path = dir.join("cyberclock-settings.json");

    let (settings, origin) = read_settings_file(&path);
    info!("Settings: loaded from {:?} ({})", path, origin);

    SettingsStore {
        path,
        state: RwLock::new(settings),
    }
}

fn apply_legacy_onboarding_default(settings: &mut AppSettings, raw_json: &str) {
    if settings.onboarding_done {
        return;
    }
    if let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(raw_json)
    {
        if !map.contains_key("onboardingDone") && !map.contains_key("onboarding_done") {
            settings.onboarding_done = true;
        }
    }
}

fn quarantine_corrupt_settings(path: &std::path::Path) {
    if !path.exists() {
        return;
    }
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("cyberclock-settings.json");
    let corrupt = path.with_file_name(format!("{}.corrupt-{}", file_name, stamp));
    match fs::rename(path, &corrupt) {
        Ok(()) => warn!("Settings: preserved corrupt file as {:?}", corrupt),
        Err(error) => warn!("Settings: could not quarantine {:?}: {}", path, error),
    }
}

fn read_settings_file(path: &std::path::Path) -> (AppSettings, &'static str) {
    let mut primary_corrupt = false;
    match fs::read_to_string(path) {
        Ok(content) => {
            if let Ok(mut s) = serde_json::from_str::<AppSettings>(&content) {
                apply_legacy_onboarding_default(&mut s, &content);
                normalize_custom_alarms(&mut s);
                normalize_hourly_audio(&mut s);
                normalize_ranges(&mut s);
                return (s, "ok");
            }
            error!("Settings: file {:?} is corrupt; trying backup", path);
            primary_corrupt = true;
        }
        Err(e) => {
            if e.kind() != std::io::ErrorKind::NotFound {
                error!("Settings: cannot read {:?}: {}", path, e);
                primary_corrupt = true;
            }
        }
    }
    if primary_corrupt {
        quarantine_corrupt_settings(path);
    }

    // Primary file unreadable/corrupt — fall back to the backup
    // copy of the last known good settings.
    let bak = backup_path(path);
    if let Ok(content) = fs::read_to_string(&bak) {
        if let Ok(mut s) = serde_json::from_str::<AppSettings>(&content) {
            apply_legacy_onboarding_default(&mut s, &content);
            normalize_custom_alarms(&mut s);
            normalize_hourly_audio(&mut s);
            normalize_ranges(&mut s);
            warn!("Settings: recovered from backup {:?}", bak);
            return (s, "backup");
        }
    }

    let mut defaults = AppSettings::default();
    normalize_custom_alarms(&mut defaults);
    normalize_hourly_audio(&mut defaults);
    (defaults, "defaults")
}

fn backup_path(path: &std::path::Path) -> PathBuf {
    path.with_extension("json.bak")
}

/// Snapshot of the current settings. Never blocks long: the
/// in-memory state is the source of truth, the file only mirrors it.
pub fn get_settings(app: &AppHandle) -> AppSettings {
    let store = app.state::<SettingsStore>();
    let mut settings = store
        .state
        .read()
        .map(|s| s.clone())
        .unwrap_or_else(|_| AppSettings::default());
    normalize_custom_alarms(&mut settings);
    settings
}

/// Write settings into the shared state and persist atomically:
/// serialize to a temp file, rotate the current good file to
/// `.bak`, then rename the temp file into place.
pub fn persist(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    update(app, |s| {
        *s = settings.clone();
        Ok(())
    })
}

fn normalize_hourly_audio(settings: &mut AppSettings) {
    // Older profiles only stored the interval switches. When both modes are
    // set, voice takes priority, while the chime interval remains saved.
    let interval_enabled = settings.alarm_full_hour.enabled
        || settings.alarm_half_hour.enabled
        || settings.alarm_quarter_hour.enabled;
    let chimes_enabled = settings.hourly_chimes_enabled.unwrap_or(interval_enabled)
        && !settings.voice_announcer.enabled;
    settings.hourly_chimes_enabled = Some(chimes_enabled);

    if settings.alarm_quarter_hour.enabled {
        settings.alarm_full_hour.enabled = false;
        settings.alarm_half_hour.enabled = false;
    } else if settings.alarm_half_hour.enabled {
        settings.alarm_full_hour.enabled = false;
    }
}

fn normalize_ranges(settings: &mut AppSettings) {
    fn clamp_unit(value: &mut f64, fallback: f64) {
        *value = if value.is_finite() {
            value.clamp(0.0, 1.0)
        } else {
            fallback
        };
    }

    fn clamp_opt_unit(value: &mut Option<f64>) {
        if let Some(current) = value.as_mut() {
            if !current.is_finite() {
                *value = None;
            } else {
                *current = current.clamp(0.0, 1.0);
            }
        }
    }

    fn clamp_opt_zoom(value: &mut Option<f64>) {
        if let Some(current) = value.as_mut() {
            if !current.is_finite() || *current <= 0.0 {
                *value = None;
            } else {
                *current = current.clamp(0.5, 3.0);
            }
        }
    }

    fn clamp_opt_design(value: &mut Option<u32>, max: u32) {
        if let Some(current) = value.as_mut() {
            *current = (*current).clamp(1, max);
        }
    }

    fn clamp_alarm(alarm: &mut CustomAlarm) {
        alarm.hour = alarm.hour.min(23);
        alarm.minute = alarm.minute.min(59);
        alarm.snooze_minutes = alarm.snooze_minutes.clamp(1, 1440);
        alarm.sound_repeat_count = alarm.sound_repeat_count.clamp(1, 20);
        alarm.sound_pause_secs = alarm.sound_pause_secs.min(60);
    }

    clamp_unit(&mut settings.mini_opacity, 1.0);
    clamp_unit(&mut settings.mini_bg_opacity, 1.0);
    clamp_opt_unit(&mut settings.float_cal_opacity);
    clamp_opt_unit(&mut settings.float_analog_opacity);
    clamp_opt_unit(&mut settings.float_relax_opacity);
    clamp_opt_unit(&mut settings.float_timer_opacity);
    clamp_opt_unit(&mut settings.float_sw_opacity);
    clamp_opt_zoom(&mut settings.float_cal_zoom);
    clamp_opt_zoom(&mut settings.float_analog_zoom);
    clamp_opt_zoom(&mut settings.float_relax_zoom);
    clamp_opt_zoom(&mut settings.float_timer_zoom);
    clamp_opt_zoom(&mut settings.float_sw_zoom);
    clamp_opt_design(&mut settings.float_cal_design, 10);
    clamp_opt_design(&mut settings.float_analog_design, 10);
    clamp_opt_design(&mut settings.float_relax_design, 10);
    clamp_opt_design(&mut settings.timer_design, 20);
    clamp_opt_design(&mut settings.sw_design, 20);
    clamp_unit(&mut settings.alarm_volume, 0.75);
    clamp_unit(&mut settings.chime_volume, 0.75);
    clamp_unit(&mut settings.relax_volume, 0.8);
    for volume in settings.relax_layer_volumes.values_mut() {
        *volume = if volume.is_finite() {
            volume.clamp(0.0, 1.0)
        } else {
            1.0
        };
    }
    settings.ui_scale = if settings.ui_scale.is_finite() {
        settings.ui_scale.clamp(0.75, 1.5)
    } else {
        1.0
    };
    settings.mini_zoom = if settings.mini_zoom.is_finite() {
        settings.mini_zoom.clamp(0.5, 3.0)
    } else {
        1.0
    };
    settings.clock_design = settings.clock_design.clamp(1, 10);
    settings.mini_design = settings.mini_design.clamp(1, 20);
    settings.auto_backup_keep = settings.auto_backup_keep.clamp(1, 100);
    settings.clock_auto_cycle_interval = settings.clock_auto_cycle_interval.clamp(1, 1440);
    settings.mini_auto_cycle_interval = settings.mini_auto_cycle_interval.clamp(1, 1440);
    settings.full_auto_revert_secs = settings.full_auto_revert_secs.map(|secs| secs.min(3600));
    settings.voice_announcer.volume = if settings.voice_announcer.volume.is_finite() {
        settings.voice_announcer.volume.clamp(0.0, 1.0)
    } else {
        0.85
    };
    settings.relax_scheduler.repeat = settings.relax_scheduler.repeat.min(1440);
    settings.relax_scheduler.duration = settings.relax_scheduler.duration.min(1440);
    for alarm in settings
        .custom_alarms
        .iter_mut()
        .chain(settings.alarm_templates.iter_mut())
    {
        clamp_alarm(alarm);
    }
}

/// Atomically mutate the settings: the mutation runs while holding
/// the exclusive lock, then the result is persisted to disk. This
/// closes the read-modify-write race — concurrent writers queue on
/// the lock instead of clobbering each other's patches.
///
/// Writers also serialize on `PERSIST_LOCK`, but the settings `RwLock`
/// is released before the file I/O: readers and background loops keep
/// running while a slow disk write or rename happens.
static PERSIST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub fn update<F: FnOnce(&mut AppSettings) -> Result<(), String>>(
    app: &AppHandle,
    mutate: F,
) -> Result<(), String> {
    let _persist_guard = PERSIST_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let store = app.state::<SettingsStore>();
    let snapshot = {
        let mut guard = store
            .state
            .write()
            .map_err(|e| format!("settings lock poisoned: {}", e))?;

        mutate(&mut guard)?;
        normalize_custom_alarms(&mut guard);
        normalize_hourly_audio(&mut guard);
        normalize_ranges(&mut guard);
        guard.clone()
    };

    let content = serde_json::to_string_pretty(&snapshot).map_err(|e| {
        error!("Settings: cannot serialize: {}", e);
        format!("settings serialize: {}", e)
    })?;

    let dir = store
        .path
        .parent()
        .ok_or_else(|| "settings path has no parent".to_string())?
        .to_path_buf();
    let file_name = store
        .path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("cyberclock-settings.json")
        .to_string();
    let tmp = dir.join(format!("{}.tmp", file_name));
    let bak = backup_path(&store.path);

    // 1. Write the new content to a temp file.
    if let Err(e) = fs::write(&tmp, &content) {
        error!("Settings: cannot write temp file {:?}: {}", tmp, e);
        return Err(format!("settings write: {}", e));
    }

    // 2. Rotate the current good file to .bak. Windows renames
    //    fail on existing destinations, so drop any stale backup
    //    first; if this step fails we still have a fresh temp file.
    if store.path.exists() {
        let _ = fs::remove_file(&bak);
        if let Err(e) = fs::rename(&store.path, &bak) {
            warn!("Settings: could not rotate backup: {}", e);
        }
    }

    // 3. Promote the temp file to be the settings file.
    if let Err(e) = fs::rename(&tmp, &store.path) {
        error!("Settings: cannot promote temp file: {}", e);
        // Restore the backup as the live file so we never leave
        // the app without a settings file on disk.
        if !store.path.exists() && bak.exists() {
            let _ = fs::rename(&bak, &store.path);
        }
        return Err(format!("settings rename: {}", e));
    }

    Ok(())
}

/// Merge a partial settings JSON (camelCase, as sent by the
/// frontend) into the current settings and persist atomically.
/// The server-side merge under the exclusive lock removes the
/// read-modify-write race the old get→merge→save flow had across
/// windows and threads. Returns the merged settings.
pub fn patch_settings(app: &AppHandle, patch: serde_json::Value) -> Result<AppSettings, String> {
    let mut merged_out: Option<AppSettings> = None;
    update(app, |current| {
        let mut target = serde_json::to_value(&*current).map_err(|e| e.to_string())?;
        merge_json(&mut target, patch.clone());
        let merged: AppSettings =
            serde_json::from_value(target).map_err(|e| format!("invalid settings patch: {}", e))?;
        let mut normalized = merged;
        normalize_custom_alarms(&mut normalized);
        normalize_hourly_audio(&mut normalized);
        normalize_ranges(&mut normalized);
        normalized
            .calendar_notes
            .retain(|_, v| !v.trim().is_empty());
        *current = normalized.clone();
        merged_out = Some(normalized);
        Ok(())
    })?;
    merged_out.ok_or_else(|| "settings patch produced no result".to_string())
}

/// Recursively merge `patch` into `base`: objects merge key by
/// key, every other JSON value replaces wholesale. This mirrors
/// the per-field `Object.assign` semantics the frontend bridge
/// used, so a nested object in a patch only replaces its own
/// subtree — e.g. `{ "alarmHalfHour": { "enabled": true } }`
/// keeps the existing `sound` and `customPath`.
/// Dynamic dictionaries such as `calendarNotes` are replaced wholesale
/// so that deleted entries are properly purged.
fn merge_json(base: &mut serde_json::Value, patch: serde_json::Value) {
    match (base, patch) {
        (serde_json::Value::Object(base_map), serde_json::Value::Object(patch_map)) => {
            for (k, v) in patch_map {
                if k == "calendarNotes" || k == "calendar_notes" {
                    base_map.insert(k, v);
                } else {
                    match base_map.get_mut(&k) {
                        Some(slot) => merge_json(slot, v),
                        None => {
                            base_map.insert(k, v);
                        }
                    }
                }
            }
        }
        (base, patch) => *base = patch,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hourly_chime_normalization_keeps_one_interval_and_allows_none() {
        let mut quarter = AppSettings::default();
        quarter.alarm_full_hour.enabled = true;
        quarter.alarm_half_hour.enabled = true;
        quarter.alarm_quarter_hour.enabled = true;
        normalize_hourly_audio(&mut quarter);
        assert!(quarter.alarm_quarter_hour.enabled);
        assert!(!quarter.alarm_full_hour.enabled);
        assert!(!quarter.alarm_half_hour.enabled);

        let mut half = AppSettings::default();
        half.alarm_full_hour.enabled = true;
        half.alarm_half_hour.enabled = true;
        normalize_hourly_audio(&mut half);
        assert!(!half.alarm_full_hour.enabled);
        assert!(half.alarm_half_hour.enabled);

        let mut none = AppSettings::default();
        none.hourly_chimes_enabled = Some(true);
        none.alarm_full_hour.enabled = false;
        none.alarm_half_hour.enabled = false;
        none.alarm_quarter_hour.enabled = false;
        normalize_hourly_audio(&mut none);
        assert_eq!(none.hourly_chimes_enabled, Some(true));
        assert!(!none.alarm_full_hour.enabled);
        assert!(!none.alarm_half_hour.enabled);
        assert!(!none.alarm_quarter_hour.enabled);
    }

    #[test]
    fn normalize_ranges_clamps_out_of_range_values() {
        let alarm = CustomAlarm {
            hour: 99,
            minute: 99,
            snooze_minutes: 0,
            sound_repeat_count: 99,
            sound_pause_secs: 999,
            ..Default::default()
        };
        let mut settings = AppSettings {
            mini_opacity: 5.0,
            mini_bg_opacity: -2.0,
            float_cal_opacity: Some(2.5),
            float_analog_opacity: Some(f64::NAN),
            float_cal_zoom: Some(99.0),
            float_analog_zoom: Some(0.0),
            float_timer_zoom: Some(0.2),
            float_cal_design: Some(0),
            float_analog_design: Some(42),
            timer_design: Some(99),
            sw_design: Some(0),
            alarm_volume: 9.0,
            chime_volume: f64::NAN,
            relax_volume: -0.1,
            relax_layer_volumes: std::collections::HashMap::from([
                ("loud".to_string(), 2.5),
                ("broken".to_string(), f64::NAN),
            ]),
            ui_scale: 5.0,
            mini_zoom: 0.1,
            clock_design: 99,
            mini_design: 0,
            auto_backup_keep: 1000,
            clock_auto_cycle_interval: 0,
            mini_auto_cycle_interval: 5000,
            full_auto_revert_secs: Some(9999),
            voice_announcer: VoiceAnnouncerSettings {
                volume: 2.5,
                ..Default::default()
            },
            relax_scheduler: RelaxSchedulerSettings {
                repeat: 9999,
                duration: 9999,
                ..Default::default()
            },
            custom_alarms: vec![alarm.clone()],
            alarm_templates: vec![CustomAlarm {
                snooze_minutes: 5000,
                sound_repeat_count: 0,
                ..alarm
            }],
            ..Default::default()
        };

        normalize_ranges(&mut settings);

        assert_eq!(settings.mini_opacity, 1.0);
        assert_eq!(settings.mini_bg_opacity, 0.0);
        assert_eq!(settings.float_cal_opacity, Some(1.0));
        assert_eq!(settings.float_analog_opacity, None);
        assert_eq!(settings.float_cal_zoom, Some(3.0));
        assert_eq!(settings.float_analog_zoom, None);
        assert_eq!(settings.float_timer_zoom, Some(0.5));
        assert_eq!(settings.float_cal_design, Some(1));
        assert_eq!(settings.float_analog_design, Some(10));
        assert_eq!(settings.timer_design, Some(20));
        assert_eq!(settings.sw_design, Some(1));
        assert_eq!(settings.alarm_volume, 1.0);
        assert_eq!(settings.chime_volume, 0.75);
        assert_eq!(settings.relax_volume, 0.0);
        assert_eq!(settings.relax_layer_volumes["loud"], 1.0);
        assert_eq!(settings.relax_layer_volumes["broken"], 1.0);
        assert_eq!(settings.ui_scale, 1.5);
        assert_eq!(settings.mini_zoom, 0.5);
        assert_eq!(settings.clock_design, 10);
        assert_eq!(settings.mini_design, 1);
        assert_eq!(settings.auto_backup_keep, 100);
        assert_eq!(settings.clock_auto_cycle_interval, 1);
        assert_eq!(settings.mini_auto_cycle_interval, 1440);
        assert_eq!(settings.full_auto_revert_secs, Some(3600));
        assert_eq!(settings.voice_announcer.volume, 1.0);
        assert_eq!(settings.relax_scheduler.repeat, 1440);
        assert_eq!(settings.relax_scheduler.duration, 1440);

        let alarm = &settings.custom_alarms[0];
        assert_eq!(alarm.hour, 23);
        assert_eq!(alarm.minute, 59);
        assert_eq!(alarm.snooze_minutes, 1);
        assert_eq!(alarm.sound_repeat_count, 20);
        assert_eq!(alarm.sound_pause_secs, 60);

        let template = &settings.alarm_templates[0];
        assert_eq!(template.hour, 23);
        assert_eq!(template.minute, 59);
        assert_eq!(template.snooze_minutes, 1440);
        assert_eq!(template.sound_repeat_count, 1);
        assert_eq!(template.sound_pause_secs, 60);
    }

    #[test]
    fn normalize_ranges_keeps_valid_values_unchanged() {
        let mut settings = AppSettings {
            mini_opacity: 0.4,
            float_cal_zoom: Some(1.25),
            timer_design: Some(7),
            clock_design: 3,
            auto_backup_keep: 5,
            ui_scale: 0.9,
            custom_alarms: vec![CustomAlarm {
                hour: 7,
                minute: 5,
                snooze_minutes: 10,
                sound_repeat_count: 3,
                sound_pause_secs: 4,
                ..Default::default()
            }],
            ..Default::default()
        };

        normalize_ranges(&mut settings);

        assert_eq!(settings.mini_opacity, 0.4);
        assert_eq!(settings.float_cal_zoom, Some(1.25));
        assert_eq!(settings.timer_design, Some(7));
        assert_eq!(settings.clock_design, 3);
        assert_eq!(settings.auto_backup_keep, 5);
        assert_eq!(settings.ui_scale, 0.9);
        let alarm = &settings.custom_alarms[0];
        assert_eq!(alarm.hour, 7);
        assert_eq!(alarm.minute, 5);
        assert_eq!(alarm.snooze_minutes, 10);
        assert_eq!(alarm.sound_repeat_count, 3);
        assert_eq!(alarm.sound_pause_secs, 4);
    }

    #[test]
    fn merge_updates_nested_objects_only_in_their_subtree() {
        let mut base = serde_json::json!({
            "alarmHalfHour": { "enabled": false, "sound": "chime-digital", "customPath": null },
            "theme": "cyber-blue"
        });
        merge_json(
            &mut base,
            serde_json::json!({ "alarmHalfHour": { "enabled": true } }),
        );
        assert_eq!(base["alarmHalfHour"]["enabled"], true);
        assert_eq!(base["alarmHalfHour"]["sound"], "chime-digital");
        assert_eq!(base["theme"], "cyber-blue");
    }

    #[test]
    fn merge_replaces_scalars_and_arrays() {
        let mut base = serde_json::json!({
            "theme": "a",
            "customAlarms": [{ "enabled": false }],
            "showSeconds": true
        });
        merge_json(
            &mut base,
            serde_json::json!({
                "theme": "b",
                "customAlarms": [{ "enabled": true }],
                "showSeconds": false
            }),
        );
        assert_eq!(base["theme"], "b");
        assert_eq!(base["customAlarms"][0]["enabled"], true);
        assert_eq!(base["showSeconds"], false);
    }

    #[test]
    fn merge_inserts_new_keys() {
        let mut base = serde_json::json!({ "a": 1 });
        merge_json(&mut base, serde_json::json!({ "b": 2 }));
        assert_eq!(base["b"], 2);
        assert_eq!(base["a"], 1);
    }

    #[test]
    fn merge_replaces_calendar_notes_wholesale() {
        let mut base = serde_json::json!({
            "calendarNotes": { "2026-10-17": "Buy milk", "2026-10-18": "Dentist" }
        });
        merge_json(
            &mut base,
            serde_json::json!({ "calendarNotes": { "2026-10-18": "Dentist" } }),
        );
        assert_eq!(base["calendarNotes"].get("2026-10-17"), None);
        assert_eq!(base["calendarNotes"]["2026-10-18"], "Dentist");
    }

    #[test]
    fn onboarding_defaults_false_for_fresh_and_migrates_legacy_files() {
        let dir = std::env::temp_dir().join(format!("cyberclock-onb-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let missing = dir.join("missing.json");
        let (fresh, origin) = read_settings_file(&missing);
        assert_eq!(origin, "defaults");
        assert!(!fresh.onboarding_done);

        let legacy = dir.join("legacy.json");
        std::fs::write(&legacy, r#"{"theme":"cyan","language":"es"}"#).unwrap();
        let (migrated, origin) = read_settings_file(&legacy);
        assert_eq!(origin, "ok");
        assert!(migrated.onboarding_done);

        let pending = dir.join("pending.json");
        std::fs::write(&pending, r#"{"onboardingDone":false}"#).unwrap();
        let (still_pending, _) = read_settings_file(&pending);
        assert!(!still_pending.onboarding_done);

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The harness profile override is debug-only and absolute-only.
    ///
    /// A relative path would resolve against whatever directory the app was
    /// started from, so it is rejected instead of being silently adopted.
    #[cfg(debug_assertions)]
    #[test]
    fn the_test_profile_override_accepts_absolute_paths_only() {
        struct Guard(Option<std::ffi::OsString>);
        impl Guard {
            fn set(value: Option<&str>) -> Self {
                let previous = std::env::var_os("CYBERCLOCK_USER_DATA_DIR");
                match value {
                    Some(text) => std::env::set_var("CYBERCLOCK_USER_DATA_DIR", text),
                    None => std::env::remove_var("CYBERCLOCK_USER_DATA_DIR"),
                }
                Guard(previous)
            }
        }
        impl Drop for Guard {
            fn drop(&mut self) {
                match self.0.take() {
                    Some(value) => std::env::set_var("CYBERCLOCK_USER_DATA_DIR", value),
                    None => std::env::remove_var("CYBERCLOCK_USER_DATA_DIR"),
                }
            }
        }

        let _unset = Guard::set(None);
        assert_eq!(test_data_dir(), None);

        {
            let _blank = Guard::set(Some("   "));
            // A blank value becomes the working directory when converted, and
            // is not absolute, so it is refused.
            assert_eq!(test_data_dir(), None);
        }

        let _relative = Guard::set(Some(r"relative\profile"));
        assert_eq!(test_data_dir(), None);

        let _absolute = Guard::set(Some(r"C:\temp\cyberclock-e2e"));
        assert_eq!(
            test_data_dir(),
            Some(std::path::PathBuf::from(r"C:\temp\cyberclock-e2e"))
        );
    }
}
