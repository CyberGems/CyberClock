/**
 * CyberClock — Tauri Frontend Bridge Adapter
 * Exposes safe window.cc commands to every window.
 *
 * In a browser (no Tauri runtime, e.g. local development), falls back
 * to an in-memory settings store so windows can still be worked on
 * outside the app; invoke/listen become no-ops.
 */

(function () {
    const HAS_TAURI =
        typeof window !== "undefined" &&
        window.__TAURI__ &&
        window.__TAURI__.core &&
        window.__TAURI__.event;

    const invoke = HAS_TAURI ? window.__TAURI__.core.invoke : async () => undefined;
    const listen = HAS_TAURI
        ? window.__TAURI__.event.listen
        : async () => () => { /* unlisten no-op in browser */ };
    const emit = HAS_TAURI ? window.__TAURI__.event.emit : async () => undefined;
    const emitTo = HAS_TAURI ? window.__TAURI__.event.emitTo : async () => undefined;

    // Browser fallback store (dev only — never used inside the app).
    let browserSettings = null;

    const invokeOrFallback = async (cmd, args, fallback) => {
        if (!HAS_TAURI) return fallback;
        return invoke(cmd, args);
    };

    // Keep unlisten handles so cc.off(channel, cb) can actually detach.
    const listenerRegistry = new Map(); // channel -> Map<cb, unlisten>

    function rememberListener(channel, cb, unlisten) {
        if (!listenerRegistry.has(channel)) listenerRegistry.set(channel, new Map());
        listenerRegistry.get(channel).set(cb, unlisten);
    }

    async function subscribe(channel, cb) {
        const unlisten = await listen(channel, (event) => cb(event.payload));
        rememberListener(channel, cb, unlisten);
        return unlisten;
    }

    // Window-scoped listen: registers the handler under this window's
    // label, so directed emits (emit_to) reach only this window. A plain
    // listen registers as target Any and receives every window's events.
    async function subscribeToWindow(channel, cb) {
        if (!HAS_TAURI) return async () => { /* unlisten no-op in browser */ };
        const current = window.__TAURI__.window.getCurrentWebviewWindow
            ? window.__TAURI__.window.getCurrentWebviewWindow()
            : window.__TAURI__.window.getCurrentWindow();
        const unlisten = await current.listen(channel, (event) => cb(event.payload));
        rememberListener(channel, cb, unlisten);
        return unlisten;
    }

    window.cc = {
        // ── Environment ───────────────────────────────────────────
        isTauri: () => HAS_TAURI,

        // Label of the window running this page ("mini", "float-timer-2");
        // empty outside Tauri.
        windowLabel: () => {
            try {
                if (HAS_TAURI && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow) {
                    const w = window.__TAURI__.window.getCurrentWindow();
                    return typeof w.label === "string" ? w.label : "";
                }
            } catch (err) { /* not inside Tauri */ }
            return "";
        },

        // Localize THIS window's native title (taskbar / Alt-Tab) from a
        // catalog key: "CyberClock · <suffix>". No-op outside Tauri or
        // when the key does not resolve.
        setWindowTitle: (key) => {
            try {
                if (!HAS_TAURI || !window.ccI18n || !window.__TAURI__?.window?.getCurrentWindow) return;
                const suffix = window.ccI18n.t(key);
                if (!suffix || suffix === key) return;
                const w = window.__TAURI__.window.getCurrentWindow();
                Promise.resolve(w.setTitle(`CyberClock · ${suffix}`)).catch(() => {});
            } catch (err) { /* not inside Tauri */ }
        },

        // Click-through state of THIS window (mini setting or per-widget
        // entry; missing = interactive).
        ownClickThrough: (cfg) => {
            const label = window.cc.windowLabel();
            if (!label) return false;
            if (label === "mini") return (cfg && cfg.miniClickThrough) === true;
            return !!(cfg && cfg.floatClickThrough && cfg.floatClickThrough[label] === true);
        },

        // ── Floating stopwatch / timer windows ────────────────────
        spawnFloat: async (kind) => {
            return await invoke("spawn_float", { kind });
        },
        centerOpenWidgets: async () => {
            await invoke("center_open_widgets");
        },
        // ── Window management ─────────────────────────────────────
        openWindow: async (name) => {
            await invoke("open_window", { name });
        },
        hideWindow: async (name) => {
            await invoke("hide_window", { name });
        },
        closeWindow: async () => {
            await invoke("close_window");
        },
        minimizeWindow: async () => {
            await invoke("minimize_window");
        },
        goFull: async () => {
            await invoke("switch_to_full_mode");
        },
        goMini: async () => {
            await invoke("switch_to_mini_mode");
        },
        toggleAlwaysOnTop: async () => {
            return await invoke("toggle_always_on_top");
        },
        getWindowPosition: async () => {
            return await invoke("get_window_position");
        },
        moveWindow: async (pos) => {
            await invoke("move_window", { x: Math.round(pos.x), y: Math.round(pos.y) });
        },
        setAnalogMenuCapture: async (open) => {
            await invoke("set_analog_menu_capture", { capture: !!open });
        },
        dragMini: () => invoke("drag_mini"),
        passMiniMargin: (inset) => invoke("pass_mini_margin", { inset }),
        setWindowSize: async (size) => {
            const args = {
                width: Math.round(size.width),
                height: Math.round(size.height)
            };
            // recenter: zoom-style resizes grow the window around its
            // visual center instead of the top-left anchor (see
            // set_window_size in lib.rs).
            if (size.recenter) args.recenter = true;
            if (typeof size.zoom === "number") args.zoom = size.zoom;
            await invoke("set_window_size", args);
        },
        openMiniContextMenu: async (point) => {
            // Use client coordinates which are more reliable across DPI scaling.
            // Returns false when the same caller toggled an open menu closed.
            try {
                return await invoke("open_mini_context_menu", {
                    inset: Math.max(0, point.inset || 0),
                    x: Math.round(point.x || 0),
                    y: Math.round(point.y || 0),
                    screenX: Math.round(point.screenX ?? (window.screenX + point.x)),
                    screenY: Math.round(point.screenY ?? (window.screenY + point.y))
                });
            } catch (error) {
                console.error("Widget menu failed to open", error);
                return false;
            }
        },
        onMenuClosed: (cb) => {
            return subscribe("menu:closed", cb);
        },
        closeMiniContextMenu: async () => {
            await invoke("close_mini_context_menu", { restoreFocus: false });
        },
        getMenuCaller: async () => {
            return await invoke("get_menu_caller");
        },
        miniMenuReady: async (width, height) => {
            await invoke("mini_menu_ready", {
                width: Number(width) || 270,
                height: Number(height) || 315
            });
        },
        openMiniTip: async (payload) => {
            return await invoke("open_mini_tip", { payload });
        },
        getMiniTipPayload: async () => {
            return await invoke("get_mini_tip_payload");
        },
        getMiniTipPlacement: async () => {
            return await invoke("get_mini_tip_placement");
        },
        hideMiniTip: async () => {
            await invoke("hide_mini_tip");
        },
        miniTipReady: async (width, height) => {
            await invoke("mini_tip_ready", {
                width: Number(width) || 260,
                height: Number(height) || 160
            });
        },
        setMiniTipHovered: async (hovered) => {
            await invoke("set_mini_tip_hovered", { hovered: Boolean(hovered) });
        },
        scheduleHideMiniTip: async () => {
            await invoke("schedule_hide_mini_tip");
        },
        onTipPlacement: (cb) => {
            return subscribe("tip:placement", cb);
        },
        onTipPayload: (cb) => {
            return subscribe("tip:payload", cb);
        },
        onTipHovered: (cb) => {
            return subscribe("tip:hovered", cb);
        },
        showAboutWindow: async () => {
            await invoke("tray_menu_action", { action: "about" });
        },
        openSettings: async () => {
            await invoke("tray_menu_action", { action: "settings" });
        },
        startDragging: async () => {
            if (!HAS_TAURI) return;
            try {
                invoke("hide_mini_tip").catch(() => {});
                const currentWindow = window.__TAURI__.window.getCurrentWindow();
                await currentWindow.startDragging();
                await invoke("clamp_current_window_to_monitors");
            } catch (err) {
                console.warn('startDragging failed:', err);
            }
        },
        clampToMonitors: async () => {
            if (!HAS_TAURI) return;
            try {
                await invoke("clamp_current_window_to_monitors");
            } catch (err) {
                console.warn('clampToMonitors failed:', err);
            }
        },

        // ── Settings ──────────────────────────────────────────────
        getSettings: async () => {
            return await invokeOrFallback("get_settings", undefined, browserSettings || (browserSettings = {}));
        },
        saveSettings: async (patch) => {
            // Server-side partial merge: closes the cross-window
            // read-modify-write race of the old get→assign→save flow.
            const res = await invokeOrFallback("patch_settings", { patch }, null);
            if (res === null) {
                // Browser fallback: local shallow merge per top-level key.
                browserSettings = Object.assign({}, browserSettings, patch);
                return browserSettings;
            }
            // Notify other windows via Tauri event emit
            await emit("settings:updated", res).catch(() => {});
            return res;
        },
        snoozeAlarm: async (alarmId, minutes) => {
            if (!HAS_TAURI) return true;
            return await invoke("snooze_alarm", {
                alarmId: String(alarmId || ""),
                minutes: Number(minutes) || 10,
            });
        },
        dismissAlarm: async (alarmId) => {
            if (!HAS_TAURI) return true;
            return await invoke("dismiss_alarm", {
                alarmId: String(alarmId || ""),
            });
        },
        resetSettings: async () => {
            const res = await invokeOrFallback("reset_settings", undefined, (browserSettings = {}));
            await emit("settings:updated", res).catch(() => {});
            return res;
        },

        // ── Backup & Data ─────────────────────────────────────────
        exportBackup: async () => {
            // Opens a save dialog and writes the full settings JSON.
            return await invoke("export_backup");
        },
        importBackup: async () => {
            // Opens a file picker and replaces settings with the backup.
            return await invoke("import_backup");
        },
        // Automatic rotating backups
        autoBackupNow: async () => {
            // Writes a timestamped snapshot and prunes the rotation.
            return await invoke("auto_backup_now");
        },
        listAutoBackups: async () => {
            // Newest-first [{ name, size }] in the backup folder.
            return await invokeOrFallback("list_auto_backups", undefined, []);
        },
        restoreAutoBackup: async (name) => {
            // Snapshots the current state, then applies the named backup.
            return await invoke("restore_auto_backup", { name });
        },
        pickAutoBackupDir: async () => {
            // Folder picker for a custom backup destination.
            return await invoke("pick_auto_backup_dir");
        },
        openAutoBackupDir: async () => {
            // Opens the backup folder in the system file manager.
            if (!HAS_TAURI) return false;
            return await invoke("open_auto_backup_dir");
        },
        openDataFolder: async () => {
            // Opens the app's local storage directory in the file manager.
            if (!HAS_TAURI) return false;
            return await invoke("open_data_folder");
        },

        // ── System ────────────────────────────────────────────────
        setStartup: async (on) => {
            await invoke("set_startup", { on });
        },
        openFileDialog: async (extensions) => {
            return await invoke("open_file_dialog", {
                extensions: Array.isArray(extensions) ? extensions : null,
            });
        },
        getScreens: async () => {
            return await invokeOrFallback("get_screens", undefined, []);
        },

        // ── App info & updates ───────────────────────────────────
        getAppVersion: async () => {
            return await invokeOrFallback("get_app_version", undefined, "dev");
        },
        isPortable: async () => {
            return await invokeOrFallback("is_portable", undefined, false);
        },
        isMsStore: async () => {
            // Compile-time flag from the backend: true only in builds
            // packaged for the Microsoft Store.
            return await invokeOrFallback("is_msstore", undefined, false);
        },
        openTaskbarSettings: async () => {
            // Opens Windows taskbar settings on the tray-icon page
            // (Win10: also navigates to the nested icon-list page).
            if (!HAS_TAURI) return;
            await invoke("open_taskbar_settings");
        },
        showTrayPinTip: async () => {
            // Opens the standalone tray pin tip popup (manual pass).
            if (!HAS_TAURI) return;
            await invoke("show_tray_pin_tip");
        },
        openDatetimeProperties: async () => {
            // Opens the classic Windows "Date and Time" dialog
            // (timedate.cpl), like the taskbar clock's context menu.
            if (!HAS_TAURI) return;
            await invoke("open_datetime_properties");
        },
        checkClockAccuracy: async () => {
            // Measures the local clock against a network time server
            // (read-only). Returns the persisted measurement or null
            // when no server was reachable.
            return await invokeOrFallback("check_clock_accuracy", undefined, null);
        },
        getTimeSyncTaskStatus: async () => {
            // Checks if the privileged Windows Scheduled Task is registered.
            return await invokeOrFallback("get_time_sync_task_status", undefined, false);
        },
        setupTimeSyncTask: async () => {
            // Prompts UAC once to register the background time sync scheduled task.
            return await invoke("setup_time_sync_task");
        },
        removeTimeSyncTask: async () => {
            // Prompts UAC once to delete the scheduled task.
            return await invoke("remove_time_sync_task");
        },
        syncSystemClock: async () => {
            // Triggers Windows Time sync and returns the refreshed ClockAccuracy.
            return await invoke("sync_system_clock");
        },
        setHotkey: async (hotkey) => {
            // Registers the global show/hide shortcut. Empty string
            // disables it. Rejects with an error when the combination
            // is invalid or taken by another app.
            return await invoke("set_hotkey", { hotkey });
        },
        onClockAccuracy: (cb) => {
            // Pushed after every automatic or manual check.
            return subscribe("clock:accuracy", cb);
        },
        starRepository: async () => {
            if (HAS_TAURI) return await invoke("star_repository");
            window.open("https://github.com/CyberGems/CyberClock", "_blank", "noopener,noreferrer");
            return "opened";
        },
        openExternalUrl: async (url) => {
            // Opens an https/ms-settings URL with the OS default handler.
            if (!HAS_TAURI) {
                window.open(url, "_blank", "noopener,noreferrer");
                return;
            }
            return await invoke("open_external_url", { url });
        },
        checkForUpdates: async () => {
            return await invoke("check_for_updates");
        },
        downloadUpdate: (version) => invoke("download_update", { version }),
        cancelUpdateDownload: (version) => invoke("cancel_update_download", { version }),
        installUpdate: (version) => invoke("install_update", { version }),
        openUpdateNotice: () => invoke("open_update_notice"),
        dismissUpdateNotice: (version, phase) => invoke("dismiss_update_notice", { version, phase }),
        onUpdateStatus: (cb) => {
            return subscribe("update:status", cb);
        },
        getUpdateStatus: () => invoke("get_update_status"),
        onAboutOpened: (cb) => {
            return subscribe("about:opened", cb);
        },

        selectDisplay: async (id) => {
            return await invoke("select_display", { id });
        },
        resetMiniPosition: async () => {
            await invoke("reset_mini_position");
        },
        // Live mini preview while the settings "Modo Mini" tab is open
        setMiniPreview: async (on) => {
            if (!HAS_TAURI) return;
            await invoke("set_mini_preview", { on });
        },

        // ── Menu popup ────────────────────────────────────────────
        menuAction: async (action) => {
            return await invoke("menu_action", { action });
        },
        closeMenuPopup: async (options) => {
            await invoke("close_mini_context_menu", {
                restoreFocus: !!(options && options.restoreFocus),
            });
        },
        getOpenFloatLabels: async () => {
            return (await invoke("get_open_float_labels")) || [];
        },

        // ── Tray Menu popup (CyberPaste style) ────────────────────
        getTrayMenuState: async () => {
            return await invoke("get_tray_menu_state");
        },
        setWidgetClickThrough: async (label, on) => {
            return await invoke("set_widget_click_through", { label, on });
        },
        setAllClickThrough: async (on) => {
            return await invoke("set_all_click_through", { on });
        },
        hideTrayMenu: async () => {
            await invoke("hide_tray_menu");
        },
        trayMenuReady: async (size) => {
            await invoke("tray_menu_ready", {
                width: size.width,
                height: size.height,
                canvasHeight: typeof size.canvasHeight === "number" ? size.canvasHeight : null,
            });
        },
        trayMenuAction: async (action) => {
            await invoke("tray_menu_action", { action });
        },
        reportRelaxPlaying: async (track, paused) => {
            if (!HAS_TAURI) return;
            await invoke("report_relax_playing", { track, paused: !!paused });
        },

        // ── Events (renderer ← main) ──────────────────────────────
        onInit: (cb) => {
            if (!HAS_TAURI) {
                // Browser fallback: run with whatever the store has.
                return Promise.resolve()
                    .then(() => cb(browserSettings || (browserSettings = {})))
                    .catch((e) => console.error("onInit fallback failed:", e));
            }
            return invoke("get_settings")
                .then((s) => cb(s))
                .catch((e) => console.error("onInit: get_settings failed:", e));
        },
        onSettingsUpdated: (cb) => {
            return subscribe("settings:updated", cb);
        },
        onThemeChanged: (cb) => {
            return subscribe("theme:changed", cb);
        },
        onAlarmChime: (cb) => {
            return subscribeToWindow("alarm:chime", cb);
        },
        getActiveAlarm: () => invoke("get_active_alarm"),
        onAlarmSnoozed: (cb) => {
            return subscribe("alarm:snoozed", cb);
        },
        onAlarmDismissed: (cb) => {
            return subscribe("alarm:dismissed", cb);
        },
        onVoiceAnnounceTime: (cb) => {
            return subscribeToWindow("voice:announce-time", cb);
        },
        // Windows voice. Returns false when the native synthesizer is
        // unavailable so the page can fall back without selecting a
        // WebView2 voice (that path speaks twice).
        speakAnnouncement: async ({ text, voiceName, volume }) => {
            if (!HAS_TAURI) return false;
            try {
                return await invoke("speak_announcement", {
                    text,
                    voiceName: voiceName || "",
                    volume: volume ?? 0.85,
                }) === true;
            } catch (e) {
                console.error("speak_announcement failed:", e);
                return false;
            }
        },
        onRelaxTrigger: (cb) => {
            return subscribeToWindow("relax:trigger", cb);
        },
        sendRelaxControl: (action) => invoke("send_relax_control", { action }),
        onRelaxControl: (cb) => subscribeToWindow("relax:control", cb),
        sendRelaxPlayback: (state) => emitTo("float-relax-1", "relax:playback", state),
        onRelaxPlayback: (cb) => subscribeToWindow("relax:playback", cb),
        sendRelaxMixResult: (result) => emitTo("float-relax-1", "relax:mix-result", result),
        onRelaxMixResult: (cb) => subscribeToWindow("relax:mix-result", cb),
        onRelaxWidgetOpen: (cb) => subscribe("relax:widget-open", cb),
        closeRelaxWidget: () => invoke("close_relax_widget"),
        reportRelaxWidgetReady: () => emit("relax:widget-open", true),
        sendRelaxSpectrum: (bins) => emitTo("float-relax-1", "relax:spectrum", bins),
        onRelaxSpectrum: (cb) => subscribeToWindow("relax:spectrum", cb),
        onMiniContextMenu: (cb) => {
            return subscribe("mini:context-menu", cb);
        },
        onMiniContextMenuClosed: (cb) => {
            return subscribe("mini:context-menu-closed", cb);
        },
        onMenuState: (cb) => {
            return subscribe("menu:state", cb);
        },
        onMiniMenuAction: (cb) => {
            return subscribeToWindow("mini:menu-action", cb);
        },
        mainReady: () => invoke("main_ready"),
        onMainIdleCheck: (cb) => subscribeToWindow("main:check-idle", cb),
        releaseIdleMain: (ticket) => invoke("release_idle_main", { ticket }),
        getActiveWindow: async () => {
            return await invokeOrFallback("get_active_window", {}, null);
        },
        onActiveWindow: (cb) => {
            return subscribe("cc:active-window", cb);
        },
        onMiniLocate: (cb) => {
            return subscribe("mini:locate", cb);
        },
        onTrayMenuState: (cb) => {
            return subscribe("tray-menu-state", cb);
        },
        onTrayMenuShow: (cb) => {
            return subscribe("tray-menu-show", cb);
        },
        onTrayMenuHide: (cb) => {
            return subscribe("tray-menu-hide", cb);
        },
        onCheckUpdatesTrigger: (cb) => {
            return subscribeToWindow("about:trigger-check", cb);
        },
        takeAboutUpdateCheck: () => invoke("take_about_update_check"),
        onCloseRequested: (cb) => {
            return subscribe("main:close-requested", cb);
        },

        // ── Cleanup ───────────────────────────────────────────────
        off: async (channel, cb) => {
            const entries = listenerRegistry.get(channel);
            if (!entries) return;
            if (typeof cb === "function") {
                const unlisten = entries.get(cb);
                if (!unlisten) return;
                entries.delete(cb);
                if (entries.size === 0) listenerRegistry.delete(channel);
                try { await unlisten(); } catch (e) { /* already gone */ }
                return;
            }
            for (const unlisten of entries.values()) {
                try { await unlisten(); } catch (e) { /* already gone */ }
            }
            listenerRegistry.delete(channel);
        }
    };

    // Ensure edge clamping and drag subclass are active for this window
    if (HAS_TAURI) {
        invoke("clamp_current_window_to_monitors").catch(() => {});
    }

    function applyTooltipPref(cfg) {
        const off = !!(cfg && cfg.showTooltips === false);
        document.documentElement.classList.toggle("cc-tooltips-off", off);
    }
    if (HAS_TAURI) {
        invoke("get_settings").then(applyTooltipPref).catch(() => {});
        subscribe("settings:updated", applyTooltipPref);
    }

    // Suppress native browser / WebView2 context menus across all windows
    if (typeof window !== "undefined") {
        window.addEventListener("contextmenu", (e) => {
            e.preventDefault();
        });
    }

    // One hidden menu serves Mini and all floating widgets. Prepare it
    // after first paint and again on approach after the idle timeout.
    if (HAS_TAURI && /^(?:mini$|float-)/.test(window.cc.windowLabel())) {
        let lastPreparation = -Infinity;
        function prepareMenu() {
            const now = performance.now();
            if (now - lastPreparation < 10000) return;
            lastPreparation = now;
            invoke("prepare_widget_menu").catch(error => console.warn("Menu preparation failed", error));
        }
        document.addEventListener("mouseenter", prepareMenu);
        document.addEventListener("focusin", prepareMenu);
        window.addEventListener("load", () => setTimeout(prepareMenu, 300), { once: true });
    }
})();
