    let currentDesign = 1;
    let alwaysOnTop = false;
    let activeCaller = { caller: "mini", kind: "mini" };
    let currentCfg = {};
    let menuShownTime = 0;
    let callerIsReady = false;
    let pendingInitialFocus = false;
    let isDraggingMenu = false;
    let lastDragEndTime = 0;

    // Track active tab per widget kind to restore upon reopening
    const savedActiveTab = {
        mini: "actions",
        timer: "actions",
        sw: "actions",
        relax: "actions",
        analog: "actions",
        cal: "actions"
    };

    function resetMenuScroll() {
        const el = document.getElementById("ctx-menu");
        if (el) el.scrollTop = 0;
        const galleryGrid = document.getElementById("gallery-grid");
        if (galleryGrid) galleryGrid.scrollTop = 0;
    }

    function visibleMenuControls() {
        return [...document.querySelectorAll(".ctx-menu .ctx-tab, .ctx-menu .ctx-item, .ctx-menu .switch-row, .ctx-menu .gallery-card")]
            .filter((el) => {
                if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
                if (el.closest("[inert]")) return false;
                if (!el.getClientRects().length) return false;
                return getComputedStyle(el).visibility !== "hidden";
            });
    }

    function focusFirstMenuControl() {
        const controls = visibleMenuControls();
        const target = controls.find((el) => el.matches(".ctx-tab")) || controls[0];
        target?.focus({ preventScroll: true });
    }

    function focusPendingMenuControl() {
        if (!pendingInitialFocus) return;
        pendingInitialFocus = false;
        focusFirstMenuControl();
    }

    // 20 Skins Metadata with signature styling for the visual gallery cards
    const SKINS_META = [
        { id: 1, key: "settings.mini.skin.1", bg: "linear-gradient(165deg, #14171f 0%, #08090c 100%)", border: "rgba(200, 220, 232, 0.35)", color: "#f0f4f8", dateColor: "rgba(200, 220, 235, 0.75)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 2, key: "settings.mini.skin.2", bg: "rgba(0, 240, 255, 0.08)", border: "rgba(0, 240, 255, 0.4)", color: "#00f0ff", dateColor: "rgba(180, 240, 255, 0.7)", font: "'Orbitron', sans-serif", dateFont: "'Share Tech Mono', monospace" },
        { id: 3, key: "settings.mini.skin.3", bg: "rgba(0, 255, 65, 0.07)", border: "rgba(0, 255, 65, 0.35)", color: "#00ff41", dateColor: "rgba(0, 255, 65, 0.65)", font: "'JetBrains Mono', monospace", dateFont: "'JetBrains Mono', monospace" },
        { id: 4, key: "settings.mini.skin.4", bg: "linear-gradient(145deg, #e4ecf4 0%, #c8d8e8 100%)", border: "rgba(120, 168, 214, 0.55)", color: "#1c2e44", dateColor: "rgba(28, 46, 68, 0.75)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 5, key: "settings.mini.skin.5", bg: "rgba(0, 229, 255, 0.06)", border: "rgba(0, 229, 255, 0.45)", color: "#00e5ff", dateColor: "rgba(140, 220, 245, 0.68)", font: "'Orbitron', sans-serif", dateFont: "'Share Tech Mono', monospace" },
        { id: 6, key: "settings.mini.skin.6", bg: "rgba(255, 255, 255, 0.04)", border: "rgba(255, 255, 255, 0.18)", color: "#ffffff", dateColor: "rgba(255, 255, 255, 0.65)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 7, key: "settings.mini.skin.7", bg: "linear-gradient(135deg, rgba(255, 80, 50, 0.15), rgba(150, 40, 200, 0.15))", border: "rgba(255, 100, 50, 0.4)", color: "#fff5ec", dateColor: "rgba(255, 245, 236, 0.7)", font: "'Space Grotesk', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 8, key: "settings.mini.skin.8", bg: "linear-gradient(145deg, #d8ebfa 0%, #b8dcf6 100%)", border: "rgba(110, 176, 224, 0.55)", color: "#1c3a5e", dateColor: "rgba(28, 58, 94, 0.75)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 9, key: "settings.mini.skin.9", bg: "linear-gradient(135deg, rgba(0, 240, 255, 0.1), rgba(255, 0, 120, 0.1))", border: "rgba(255, 41, 117, 0.45)", color: "#ff2975", dateColor: "rgba(255, 41, 117, 0.7)", font: "'Orbitron', sans-serif", dateFont: "'Share Tech Mono', monospace" },
        { id: 10, key: "settings.mini.skin.10", bg: "#0c0d10", border: "rgba(212, 165, 116, 0.35)", color: "#e8d5c0", dateColor: "rgba(232, 213, 192, 0.65)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 11, key: "settings.mini.skin.11", bg: "linear-gradient(135deg, rgba(255, 0, 128, 0.15), rgba(13, 13, 43, 0.8))", border: "rgba(255, 0, 128, 0.45)", color: "#ff0080", dateColor: "rgba(0, 240, 255, 0.75)", font: "'Share Tech Mono', monospace", dateFont: "'Orbitron', sans-serif" },
        { id: 12, key: "settings.mini.skin.12", bg: "rgba(0, 255, 65, 0.08)", border: "rgba(0, 255, 65, 0.4)", color: "#00ff41", dateColor: "rgba(0, 255, 65, 0.65)", font: "'JetBrains Mono', monospace", dateFont: "'JetBrains Mono', monospace" },
        { id: 13, key: "settings.mini.skin.13", bg: "linear-gradient(135deg, #121008, #1a1608)", border: "rgba(255, 157, 0, 0.45)", color: "#ff9d00", dateColor: "rgba(255, 157, 0, 0.7)", font: "'Share Tech Mono', monospace", dateFont: "'Share Tech Mono', monospace" },
        { id: 14, key: "settings.mini.skin.14", bg: "linear-gradient(135deg, #0e1117, #131720)", border: "rgba(0, 240, 255, 0.45)", color: "#00f0ff", dateColor: "rgba(0, 240, 255, 0.75)", font: "'Orbitron', sans-serif", dateFont: "'Orbitron', sans-serif" },
        { id: 15, key: "settings.mini.skin.15", bg: "linear-gradient(135deg, #06121a, #0b1a24)", border: "rgba(38, 255, 217, 0.45)", color: "#26ffd9", dateColor: "rgba(38, 255, 217, 0.7)", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 16, key: "settings.mini.skin.16", bg: "linear-gradient(135deg, #1e2229 0%, #15181e 100%)", border: "rgba(255, 183, 0, 0.45)", color: "#ffb700", dateColor: "rgba(255, 183, 0, 0.75)", font: "'Share Tech Mono', monospace", dateFont: "'Share Tech Mono', monospace" },
        { id: 17, key: "settings.mini.skin.17", bg: "linear-gradient(145deg, #160a2c 0%, #080312 100%)", border: "rgba(168, 85, 247, 0.4)", color: "#c084fc", dateColor: "rgba(192, 132, 252, 0.75)", font: "'Space Grotesk', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 18, key: "settings.mini.skin.18", bg: "linear-gradient(150deg, #051a10 0%, #010805 100%)", border: "rgba(16, 185, 129, 0.45)", color: "#10b981", dateColor: "rgba(16, 185, 129, 0.75)", font: "'JetBrains Mono', monospace", dateFont: "'JetBrains Mono', monospace" },
        { id: 19, key: "settings.mini.skin.19", bg: "linear-gradient(150deg, #1f0a0e 0%, #0a0204 100%)", border: "rgba(244, 63, 94, 0.4)", color: "#fb7185", dateColor: "rgba(251, 113, 133, 0.75)", font: "'Orbitron', sans-serif", dateFont: "'Outfit', sans-serif" },
        { id: 20, key: "settings.mini.skin.20", bg: "linear-gradient(155deg, #021415 0%, #12051d 100%)", border: "rgba(52, 211, 153, 0.45)", color: "#34d399", dateColor: "#d8b4fe", font: "'Outfit', sans-serif", dateFont: "'Outfit', sans-serif" }
    ];

    function buildTimerSkinPills() {
        const container = document.getElementById("timer-skin-pills");
        if (!container) return;
        container.innerHTML = "";
        for (let i = 1; i <= 20; i++) {
            const pill = document.createElement("button");
            pill.className = "timer-skin-pill";
            pill.dataset.skin = String(i);
            pill.textContent = String(i);
            pill.addEventListener("click", (e) => {
                e.stopPropagation();
                selectTimerSkin(i);
            });
            container.appendChild(pill);
        }
    }

    function selectTimerSkin(mode) {
        if (activeCaller && activeCaller.caller) {
            try {
                localStorage.setItem("cc_design_" + activeCaller.caller, String(mode));
            } catch (_) {}
        }
        if (activeCaller && activeCaller.kind === "sw") {
            currentCfg.swDesign = mode;
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ swDesign: mode });
            }
        } else {
            currentCfg.timerDesign = mode;
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ timerDesign: mode });
            }
        }
        syncTimerDesignUI(mode);
        if (window.__TAURI__ && window.__TAURI__.event && activeCaller && activeCaller.caller) {
            window.__TAURI__.event.emit("widget:redesign", { label: activeCaller.caller, design: mode });
        }
    }

    function syncTimerDesignUI(mode) {
        const badge = document.getElementById("ctx-timer-skin-badge");
        if (badge) {
            const meta = SKINS_META.find((s) => s.id === mode);
            const name = meta && window.ccI18n ? window.ccI18n.t(meta.key) : `Skin ${mode}`;
            badge.textContent = name.replace(/^\d+:\s*/, "");
        }
        document.querySelectorAll(".timer-skin-pill").forEach((p) => {
            const pillSkin = parseInt(p.dataset.skin, 10);
            const isOn = pillSkin === mode;
            p.classList.toggle("active", isOn);
            p.setAttribute("aria-pressed", String(isOn));
            const meta = SKINS_META.find((s) => s.id === pillSkin);
            const pillName = meta && window.ccI18n ? window.ccI18n.t(meta.key).replace(/^\d+:\s*/, "") : `Skin ${pillSkin}`;
            p.setAttribute("aria-label", pillName);
        });
    }

    function syncTimerZoomUI() {
        if (!activeCaller) return;
        const isTimer = activeCaller.kind === "timer";
        const z = (isTimer ? currentCfg.floatTimerZoom : currentCfg.floatSwZoom) ?? 1.0;
        const targetPct = Math.round(z * 100);
        document.querySelectorAll(".timer-zoom-chip").forEach((chip) => {
            const chipVal = Math.round(parseFloat(chip.dataset.zoom) * 100);
            const isOn = chipVal === targetPct;
            chip.classList.toggle("active", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
    }

    function relaxSkinId(cfg) {
        const id = parseInt(cfg && cfg.floatRelaxDesign, 10);
        return id >= 1 && id <= 10 ? id : 1;
    }

    function relaxSkinLabel(id) {
        const key = "float.relaxSkin." + id;
        if (window.ccI18n) {
            const name = window.ccI18n.t(key);
            if (name && name !== key) return name;
        }
        return String(id);
    }

    function ensureRelaxSkins() {
        const grid = document.getElementById("relax-skin-pills");
        if (!grid || grid.dataset.ready === "1") return;
        grid.dataset.ready = "1";
        for (let i = 1; i <= 10; i++) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "relax-skin-pill";
            pill.dataset.skin = String(i);
            pill.textContent = String(i);
            pill.addEventListener("click", (e) => {
                e.stopPropagation();
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatRelaxDesign: i });
                }
                currentCfg = Object.assign({}, currentCfg, { floatRelaxDesign: i });
                syncRelaxMenu(currentCfg);
            });
            grid.appendChild(pill);
        }
    }

    function syncRelaxMenu(cfg) {
        cfg = cfg || {};
        ensureRelaxSkins();
        const skin = relaxSkinId(cfg);
        document.querySelectorAll("#relax-skin-pills .relax-skin-pill").forEach((pill) => {
            const pillSkin = parseInt(pill.dataset.skin, 10);
            const isOn = pillSkin === skin;
            pill.classList.toggle("active", isOn);
            pill.setAttribute("aria-pressed", String(isOn));
            pill.setAttribute("aria-label", relaxSkinLabel(pillSkin));
        });
        const badge = document.getElementById("ctx-relax-skin-badge");
        if (badge) badge.textContent = relaxSkinLabel(skin);
        const lock = document.getElementById("toggle-relax-lock");
        if (lock) lock.classList.toggle("on", cfg.relaxPositionLocked === true);
        const aot = document.getElementById("toggle-relax-aot");
        if (aot) aot.classList.toggle("on", !!cfg.alwaysOnTop);
        const spectrum = document.getElementById("ctx-relax-spectrum");
        const showSpectrum = cfg.floatRelaxShowSpectrum !== false;
        spectrum.setAttribute("aria-checked", String(showSpectrum));
        spectrum.querySelector(".toggle").classList.toggle("on", showSpectrum);
        const op = typeof cfg.floatRelaxOpacity === "number" ? cfg.floatRelaxOpacity : 1;
        document.querySelectorAll(".relax-op-chip").forEach((chip) => {
            const isOn = Math.abs(parseFloat(chip.dataset.op) - op) < 0.01;
            chip.classList.toggle("on", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
        const rz = typeof cfg.floatRelaxZoom === "number" ? cfg.floatRelaxZoom : 1.0;
        const targetRelaxPct = Math.round(rz * 100);
        document.querySelectorAll(".relax-zoom-chip").forEach((chip) => {
            const chipVal = Math.round(parseFloat(chip.dataset.zoom) * 100);
            const isOn = chipVal === targetRelaxPct;
            chip.classList.toggle("on", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
    }

    const ANALOG_SKIN_KEYS = [
        "settings.appearance.dialClassic",
        "settings.appearance.dialMinimal",
        "settings.appearance.dialSegments",
        "settings.appearance.dialHud",
        "settings.appearance.dialQuantum",
        "settings.appearance.dialChrono",
        "settings.appearance.dialMatrix",
        "settings.appearance.dialReactor",
        "settings.appearance.dialCircuit",
        "settings.appearance.dialGemCrown",
    ];

    function analogSkinLabel(id) {
        const key = ANALOG_SKIN_KEYS[id - 1];
        if (key && window.ccI18n) {
            const name = window.ccI18n.t(key);
            if (name && name !== key) return name;
        }
        return `Design ${id}`;
    }

    function ensureAnalogSkins() {
        const grid = document.getElementById("analog-skin-pills");
        if (!grid || grid.dataset.ready === "1") return;
        grid.dataset.ready = "1";
        for (let i = 1; i <= 10; i++) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "analog-skin-pill";
            pill.dataset.skin = String(i);
            pill.textContent = String(i);
            pill.addEventListener("click", (e) => {
                e.stopPropagation();
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatAnalogDesign: i });
                }
                currentCfg = Object.assign({}, currentCfg, { floatAnalogDesign: i });
                syncAnalogMenu(currentCfg);
            });
            grid.appendChild(pill);
        }
    }

    function syncAnalogMenu(cfg) {
        cfg = cfg || {};
        ensureAnalogSkins();
        const skin = Math.min(10, Math.max(1, parseInt(cfg.floatAnalogDesign || cfg.clockDesign, 10) || 1));
        document.querySelectorAll("#analog-skin-pills .analog-skin-pill").forEach((pill) => {
            const pillSkin = parseInt(pill.dataset.skin, 10);
            const isOn = pillSkin === skin;
            pill.classList.toggle("active", isOn);
            pill.setAttribute("aria-pressed", String(isOn));
            pill.setAttribute("aria-label", analogSkinLabel(pillSkin));
        });
        const badge = document.getElementById("ctx-analog-skin-badge");
        if (badge) badge.textContent = analogSkinLabel(skin);
        const aot = document.getElementById("toggle-analog-aot");
        if (aot) aot.classList.toggle("on", !!cfg.alwaysOnTop);
        const lock = document.getElementById("toggle-analog-lock");
        if (lock) lock.classList.toggle("on", cfg.analogPositionLocked === true);
        const op = typeof cfg.floatAnalogOpacity === "number" ? cfg.floatAnalogOpacity : 1;
        document.querySelectorAll(".analog-op-chip").forEach((chip) => {
            const isOn = Math.abs(parseFloat(chip.dataset.op) - op) < 0.01;
            chip.classList.toggle("active", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
        const z = typeof cfg.floatAnalogZoom === "number" ? cfg.floatAnalogZoom : 1.0;
        const targetPct = Math.round(z * 100);
        document.querySelectorAll(".analog-zoom-chip").forEach((chip) => {
            const chipVal = Math.round(parseFloat(chip.dataset.zoom) * 100);
            const isOn = chipVal === targetPct;
            chip.classList.toggle("active", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
    }

    const CAL_SKIN_KEYS = [
        "float.calSkin.1",
        "float.calSkin.2",
        "float.calSkin.3",
        "float.calSkin.4",
        "float.calSkin.5",
        "float.calSkin.6",
        "float.calSkin.7",
        "float.calSkin.8",
        "float.calSkin.9",
        "float.calSkin.10"
    ];

    function calSkinLabel(id) {
        const key = CAL_SKIN_KEYS[id - 1];
        if (key && window.ccI18n) {
            const name = window.ccI18n.t(key);
            if (name && name !== key) return name;
        }
        return `Skin ${id}`;
    }

    function ensureCalSkins() {
        const grid = document.getElementById("cal-skin-pills");
        if (!grid || grid.dataset.ready === "1") return;
        grid.dataset.ready = "1";
        for (let i = 1; i <= 10; i++) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "cal-skin-pill";
            pill.dataset.skin = String(i);
            pill.textContent = String(i);
            pill.addEventListener("click", (e) => {
                e.stopPropagation();
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatCalDesign: i, floatCalAutoRotate: false });
                }
                currentCfg = Object.assign({}, currentCfg, { floatCalDesign: i, floatCalAutoRotate: false });
                syncCalMenu(currentCfg);
            });
            grid.appendChild(pill);
        }
    }

    function syncCalMenu(cfg) {
        cfg = cfg || {};
        ensureCalSkins();
        const skin = Math.min(10, Math.max(1, parseInt(cfg.floatCalDesign, 10) || 1));
        document.querySelectorAll("#cal-skin-pills .cal-skin-pill").forEach((pill) => {
            const pillSkin = parseInt(pill.dataset.skin, 10);
            const isOn = pillSkin === skin;
            pill.classList.toggle("active", isOn);
            pill.setAttribute("aria-pressed", String(isOn));
            pill.setAttribute("aria-label", calSkinLabel(pillSkin));
        });
        const badge = document.getElementById("ctx-cal-skin-badge");
        if (badge) badge.textContent = calSkinLabel(skin);
        const autoPill = document.getElementById("btn-cal-skin-auto");
        if (autoPill) autoPill.classList.toggle("active", cfg.floatCalAutoRotate === true);
        const aot = document.getElementById("toggle-cal-aot");
        if (aot) aot.classList.toggle("on", !!cfg.alwaysOnTop);
        const lock = document.getElementById("toggle-cal-lock");
        if (lock) lock.classList.toggle("on", cfg.calPositionLocked === true);
        const weeks = document.getElementById("toggle-cal-weeks");
        if (weeks) weeks.classList.toggle("on", cfg.floatCalShowWeeks === true);
        const op = typeof cfg.floatCalOpacity === "number" ? cfg.floatCalOpacity : 1;
        document.querySelectorAll(".cal-op-chip").forEach((chip) => {
            const isOn = Math.abs(parseFloat(chip.dataset.op) - op) < 0.01;
            chip.classList.toggle("active", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
        const z = typeof cfg.floatCalZoom === "number" ? cfg.floatCalZoom : 1.0;
        const targetPct = Math.round(z * 100);
        document.querySelectorAll(".cal-zoom-chip").forEach((chip) => {
            const chipVal = Math.round(parseFloat(chip.dataset.zoom) * 100);
            const isOn = chipVal === targetPct;
            chip.classList.toggle("active", isOn);
            chip.setAttribute("aria-pressed", String(isOn));
        });
    }

    function widgetBrandKey() {
        if (activeCaller && activeCaller.kind === "relax") return "float.relaxTitle";
        if (activeCaller && activeCaller.kind === "timer") return "menu.timer";
        if (activeCaller && activeCaller.kind === "sw") return "menu.stopwatch";
        if (activeCaller && activeCaller.kind === "analog") return "float.analogTitle";
        if (activeCaller && activeCaller.kind === "cal") return "float.calTitle";
        return "menu.miniMode";
    }

    function updateMenuBrand() {
        const brand = document.getElementById("ctx-brand-widget");
        if (!brand || !window.ccI18n) return;
        brand.textContent = window.ccI18n.t(widgetBrandKey());
    }

    function setupMenuForCaller(info) {
        menuShownTime = Date.now();
        activeCaller = info || { caller: "mini", kind: "mini" };
        if (galleryView && galleryView.style.display !== "none") {
            closeGallery();
        }
        const isTimer = activeCaller.kind === "timer";
        const isSw = activeCaller.kind === "sw";
        const isRelax = activeCaller.kind === "relax";
        const isAnalog = activeCaller.kind === "analog";
        const isCal = activeCaller.kind === "cal";
        const isFloat = isTimer || isSw;
        updateMenuBrand();
        updateAudioUi(currentCfg.audioMuted);
        updateClickThroughUi(ctpValueForCaller(currentCfg));
        updateAotState(currentCfg.alwaysOnTop || false);
        window.cc.getOpenFloatLabels().then(labels => renderRelaxWidgetAction(labels.includes("float-relax-1")))
            .catch(console.error);

        const timerView = document.getElementById("ctx-timer-view");
        const relaxView = document.getElementById("ctx-relax-view");
        const analogView = document.getElementById("ctx-analog-view");
        const calView = document.getElementById("ctx-cal-view");
        const tabs = document.getElementById("ctx-tabs");
        const actionsPanel = document.getElementById("tab-panel-actions");
        const customizePanel = document.getElementById("tab-panel-customize");

        if (isRelax) {
            if (timerView) timerView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (tabs) tabs.style.display = "none";
            if (actionsPanel) actionsPanel.style.display = "none";
            if (customizePanel) customizePanel.style.display = "none";
            if (relaxView) relaxView.style.display = "flex";
            const currentTab = savedActiveTab["relax"] || "actions";
            document.querySelectorAll("#ctx-relax-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === currentTab;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const relaxActions = document.getElementById("relax-panel-actions");
            const relaxCustomize = document.getElementById("relax-panel-customize");
            if (relaxActions) relaxActions.style.display = currentTab === "actions" ? "flex" : "none";
            if (relaxCustomize) relaxCustomize.style.display = currentTab === "customize" ? "flex" : "none";
            syncRelaxMenu(currentCfg);
        } else if (isAnalog) {
            if (timerView) timerView.style.display = "none";
            if (relaxView) relaxView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (tabs) tabs.style.display = "none";
            if (actionsPanel) actionsPanel.style.display = "none";
            if (customizePanel) customizePanel.style.display = "none";
            if (analogView) analogView.style.display = "flex";
            const currentTab = savedActiveTab["analog"] || "actions";
            document.querySelectorAll("#ctx-analog-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === currentTab;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const analogActions = document.getElementById("analog-panel-actions");
            const analogCustomize = document.getElementById("analog-panel-customize");
            if (analogActions) analogActions.style.display = currentTab === "actions" ? "flex" : "none";
            if (analogCustomize) analogCustomize.style.display = currentTab === "customize" ? "flex" : "none";
            syncAnalogMenu(currentCfg);
        } else if (isCal) {
            if (timerView) timerView.style.display = "none";
            if (relaxView) relaxView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (tabs) tabs.style.display = "none";
            if (actionsPanel) actionsPanel.style.display = "none";
            if (customizePanel) customizePanel.style.display = "none";
            if (calView) calView.style.display = "flex";
            const currentTab = savedActiveTab["cal"] || "actions";
            document.querySelectorAll("#ctx-cal-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === currentTab;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const calActions = document.getElementById("cal-panel-actions");
            const calCustomize = document.getElementById("cal-panel-customize");
            if (calActions) calActions.style.display = currentTab === "actions" ? "flex" : "none";
            if (calCustomize) calCustomize.style.display = currentTab === "customize" ? "flex" : "none";
            syncCalMenu(currentCfg);
        } else if (isFloat) {
            if (relaxView) relaxView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (timerView) timerView.style.display = "flex";
            if (tabs) tabs.style.display = "none";
            if (actionsPanel) actionsPanel.style.display = "none";
            if (customizePanel) customizePanel.style.display = "none";
            const currentTab = savedActiveTab[activeCaller.kind] || "actions";
            document.querySelectorAll("#ctx-timer-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === currentTab;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const timerActions = document.getElementById("timer-panel-actions");
            const timerCustomize = document.getElementById("timer-panel-customize");
            if (timerActions) timerActions.style.display = currentTab === "actions" ? "flex" : "none";
            if (timerCustomize) timerCustomize.style.display = currentTab === "customize" ? "flex" : "none";

            // Sound and loop only apply to timers
            const rowSound = document.getElementById("ctx-timer-sound");
            if (rowSound) rowSound.style.display = isTimer ? "flex" : "none";
            const rowLoop = document.getElementById("ctx-timer-loop");
            if (rowLoop) rowLoop.style.display = isTimer ? "flex" : "none";
            const rowPresets = document.getElementById("ctx-timer-presets");
            if (rowPresets) rowPresets.style.display = isTimer ? "flex" : "none";

            // Header icon
            const hdrIco = document.getElementById("ctx-float-header-ico");
            if (hdrIco) {
                hdrIco.setAttribute("data-ico", isTimer ? "timer" : "stopwatch");
                if (window.ccIcons && window.ccIcons.replaceIcons) {
                    window.ccIcons.replaceIcons(hdrIco.parentElement);
                }
            }

            // Name input & placeholder
            const customName = localStorage.getItem("cc_name_" + activeCaller.caller);
            const assignedSlot = localStorage.getItem("cc_slot_" + activeCaller.caller);
            const match = activeCaller.caller.match(/float-(?:timer|sw)-(\d+)/);
            const num = assignedSlot || (match ? match[1] : "1");

            const defaultName = window.ccI18n
                ? window.ccI18n.t(isTimer ? "float.timerNumbered" : "float.stopwatchNumbered", { count: Number(num), n: num })
                : (isTimer ? `Timer ${num}` : `Stopwatch ${num}`);
            const placeholder = window.ccI18n
                ? window.ccI18n.t(isTimer ? "float.timerNamePlaceholder" : "float.swNamePlaceholder")
                : (isTimer ? "Timer name..." : "Stopwatch name...");
            const tooltip = window.ccI18n
                ? window.ccI18n.t(isTimer ? "float.renameTimer" : "float.renameSw")
                : (isTimer ? "Rename timer" : "Rename stopwatch");

            const nameInput = document.getElementById("ctx-timer-name-input");
            if (nameInput) {
                nameInput.value = customName || defaultName;
                nameInput.placeholder = placeholder;
                nameInput.setAttribute("data-tooltip", tooltip);
            }

            // Bottom action buttons (New, Other float, Close others, Close this)
            const actNew = document.getElementById("ctx-action-new");
            if (actNew) {
                actNew.dataset.action = isTimer ? "new_timer" : "new_stopwatch";
                const lbl = document.getElementById("ctx-action-new-lbl");
                if (lbl && window.ccI18n) {
                    lbl.textContent = window.ccI18n.t(isTimer ? "float.newTimer" : "float.newStopwatch");
                }
                const ico = document.getElementById("ctx-action-new-ico");
                if (ico) {
                    ico.setAttribute("data-ico", isTimer ? "timer" : "stopwatch");
                    if (window.ccIcons && window.ccIcons.replaceIcons) {
                        window.ccIcons.replaceIcons(actNew);
                    }
                }
            }

            const actOther = document.getElementById("ctx-action-other-float");
            if (actOther) {
                actOther.dataset.action = isTimer ? "new_stopwatch" : "new_timer";
                const lbl = document.getElementById("ctx-action-other-float-lbl");
                if (lbl && window.ccI18n) {
                    lbl.textContent = window.ccI18n.t(isTimer ? "float.newStopwatch" : "float.newTimer");
                }
                const ico = document.getElementById("ctx-action-other-float-ico");
                if (ico) {
                    ico.setAttribute("data-ico", isTimer ? "stopwatch" : "timer");
                    if (window.ccIcons && window.ccIcons.replaceIcons) {
                        window.ccIcons.replaceIcons(actOther);
                    }
                }
            }

            const actCloseOthers = document.getElementById("ctx-action-close-others");
            if (actCloseOthers) {
                actCloseOthers.dataset.action = isTimer ? "close_other_timers" : "close_other_sw";
                const lbl = document.getElementById("ctx-action-close-others-lbl");
                if (lbl && window.ccI18n) {
                    lbl.textContent = window.ccI18n.t(isTimer ? "float.closeOtherTimers" : "float.closeOtherSw");
                }
            }

            const actCloseCurrent = document.getElementById("ctx-action-close-current");
            if (actCloseCurrent) {
                actCloseCurrent.dataset.action = isTimer ? "close_current_timer" : "close_current_sw";
                const lbl = document.getElementById("ctx-action-close-current-lbl");
                if (lbl && window.ccI18n) {
                    lbl.textContent = window.ccI18n.t(isTimer ? "float.closeThisTimer" : "float.closeThisSw");
                }
            }

            let localDesign = null;
            if (activeCaller && activeCaller.caller) {
                try {
                    localDesign = localStorage.getItem("cc_design_" + activeCaller.caller);
                } catch (_) {}
            }
            let tDesign = localDesign ? parseInt(localDesign, 10) : 0;
            if (!tDesign) {
                tDesign = isTimer
                    ? (currentCfg.timerDesign || currentCfg.miniDesign || 1)
                    : (currentCfg.swDesign || currentCfg.miniDesign || 1);
            }
            syncTimerDesignUI(tDesign);

            if (window.cc && window.cc.getSettings) {
                window.cc.getSettings().then((cfg) => {
                    if (cfg) {
                        currentCfg = Object.assign(currentCfg || {}, cfg);
                        let freshLocal = null;
                        if (activeCaller && activeCaller.caller) {
                            try {
                                freshLocal = localStorage.getItem("cc_design_" + activeCaller.caller);
                            } catch (_) {}
                        }
                        let freshDesign = freshLocal ? parseInt(freshLocal, 10) : 0;
                        if (!freshDesign) {
                            freshDesign = isTimer
                                ? (cfg.timerDesign || cfg.miniDesign || 1)
                                : (cfg.swDesign || cfg.miniDesign || 1);
                        }
                        syncTimerDesignUI(freshDesign);
                        syncTimerZoomUI();

                        const tglTimerLock = document.getElementById("toggle-timer-lock");
                        if (tglTimerLock) {
                            const perWin = localStorage.getItem("cc_locked_" + activeCaller.caller);
                            const isLocked = perWin !== null
                                ? perWin === "true"
                                : (isTimer ? !!cfg.timerPositionLocked : !!cfg.swPositionLocked);
                            tglTimerLock.classList.toggle("on", isLocked);
                        }
                    }
                }).catch(() => {});
            }

            const tglTimerLock = document.getElementById("toggle-timer-lock");
            if (tglTimerLock) {
                const perWin = localStorage.getItem("cc_locked_" + activeCaller.caller);
                const isLocked = perWin !== null
                    ? perWin === "true"
                    : (isTimer ? !!currentCfg.timerPositionLocked : !!currentCfg.swPositionLocked);
                tglTimerLock.classList.toggle("on", isLocked);
            }
        } else {
            if (relaxView) relaxView.style.display = "none";
            if (timerView) timerView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (tabs) tabs.style.display = "flex";
            const currentTab = savedActiveTab["mini"] || "actions";
            document.querySelectorAll("#ctx-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === currentTab;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            if (actionsPanel) actionsPanel.style.display = currentTab === "actions" ? "flex" : "none";
            if (customizePanel) customizePanel.style.display = currentTab === "customize" ? "flex" : "none";
        }
        resetMenuScroll();
        setTimeout(resetMenuScroll, 20);
        callerIsReady = true;
        pendingInitialFocus = true;
        reportMenuHeight();
        setTimeout(reportMenuHeight, 40);
    }

    // Debounced settings save for slider drags: each save broadcasts
    // the full settings object to every window, so coalesce the burst
    // of `input` events into one trailing save.
    const saveDebounce = {};
    function debouncedSave(key, patch, delay = 120) {
        clearTimeout(saveDebounce[key]);
        saveDebounce[key] = setTimeout(() => {
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings(patch);
        }, delay);
    }

    function updateAotState(on) {
        alwaysOnTop = Boolean(on);
        document.querySelectorAll("#toggle-aot, #toggle-timer-aot, #toggle-relax-aot, #toggle-analog-aot, #toggle-cal-aot").forEach((tgl) => {
            tgl.classList.toggle("on", Boolean(on));
        });
    }

    function reportMenuHeight() {
        if (window.__TAURI__ && !callerIsReady) return;
        // The first size report also shows the cold menu. A hidden WebView
        // may throttle animation frames, so measure without waiting for one.
        const el = document.getElementById("ctx-menu");
        if (!el) return;
        if (el.classList.contains("gallery-mode")) {
            const grid = document.getElementById("gallery-grid");
            const view = grid ? (grid.dataset.view || "both") : "both";

            // Target heights for 20 skins in 2 columns (10 rows):
            // 'both': 10 rows with stacked + inline previews (~1120px logical)
            // 'stacked': 10 rows with stacked preview only (~860px logical)
            // 'inline': 10 rows with inline preview only (~760px logical)
            let targetH = 1120;
            if (view === "stacked") targetH = 860;
            else if (view === "inline") targetH = 760;

            if (window.cc && window.cc.miniMenuReady) {
                Promise.resolve(window.cc.miniMenuReady(410, targetH)).then(focusPendingMenuControl).catch(() => {});
            } else {
                focusPendingMenuControl();
            }
            return;
        }
        const h = Math.ceil(el.scrollHeight + 16);
        if (window.cc && window.cc.miniMenuReady) {
            Promise.resolve(window.cc.miniMenuReady(292, h)).then(focusPendingMenuControl).catch(() => {});
        } else {
            focusPendingMenuControl();
        }
    }

    function updateLayoutButtons(layout) {
        const stackedBtn = document.getElementById("btn-layout-stacked");
        const inlineBtn = document.getElementById("btn-layout-inline");
        if (stackedBtn) stackedBtn.classList.toggle("active", layout === "stacked");
        if (inlineBtn) inlineBtn.classList.toggle("active", layout === "inline");
    }

    // 2 rows hides its second line while Collapse Date is on, so the
    // control is locked and the clock stays on 1 row until it's off.
    function syncStackedLock(collapsed) {
        const btn = document.getElementById("btn-layout-stacked");
        if (!btn) return;
        btn.classList.toggle("is-locked", collapsed === true);
        btn.setAttribute("aria-disabled", collapsed ? "true" : "false");
        const key = collapsed ? "settings.mini.layoutStackedLocked" : "settings.mini.layoutStacked";
        btn.setAttribute("data-i18n-attr", "data-tooltip:" + key);
        btn.setAttribute("data-tooltip", window.ccI18n ? window.ccI18n.t(key) : btn.getAttribute("data-tooltip"));
    }

    function selectSkin(mode) {
        currentDesign = mode;
        document.querySelectorAll(".design-btn").forEach((b) => {
            b.classList.toggle("active", parseInt(b.dataset.mode) === mode);
        });
        document.querySelectorAll(".gallery-card").forEach((c) => {
            c.classList.toggle("active", parseInt(c.dataset.mode) === mode);
        });
        syncTimerDesignUI(mode);

        if (activeCaller && activeCaller.caller) {
            try {
                localStorage.setItem("cc_design_" + activeCaller.caller, String(mode));
            } catch (_) {}
        }
        if (window.__TAURI__ && window.__TAURI__.event && activeCaller && activeCaller.caller) {
            window.__TAURI__.event.emit("widget:redesign", { label: activeCaller.caller, design: mode });
        }

        if (window.cc && window.cc.saveSettings) {
            if (activeCaller && activeCaller.kind === "timer") {
                currentCfg.timerDesign = mode;
                window.cc.saveSettings({ timerDesign: mode });
            } else if (activeCaller && activeCaller.kind === "sw") {
                currentCfg.swDesign = mode;
                window.cc.saveSettings({ swDesign: mode });
            } else {
                currentCfg.miniDesign = mode;
                window.cc.saveSettings({ miniDesign: mode });
            }
        }
    }

    function getSampleDate() {
        try {
            const now = new Date();
            const dayName = window.ccDates.weekdayShortUpper(now.getDay());
            const dayNum = String(now.getDate()).padStart(2, "0");
            const monthName = window.ccDates.monthShortUpper(now.getMonth());
            return `${dayName} · ${dayNum} ${monthName}`;
        } catch (_) {
            return "SUN · 18 OCT";
        }
    }

    function buildGalleryGrid(activeDesign) {
        const grid = document.getElementById("gallery-grid");
        if (!grid) return;
        grid.innerHTML = "";
        const sampleDate = getSampleDate();
        const sampleTime = "12:45:00";

        SKINS_META.forEach((skin) => {
            const card = document.createElement("div");
            card.className = `gallery-card${skin.id === activeDesign ? " active" : ""}`;
            card.dataset.mode = String(skin.id);
            const nameText = window.ccI18n ? window.ccI18n.t(skin.key) : `Skin ${skin.id}`;
            card.setAttribute("data-tooltip", nameText);
            card.setAttribute("data-tooltip-dir", "bottom");
            card.tabIndex = 0;
            card.setAttribute("role", "button");
            card.setAttribute("aria-label", nameText);

            card.innerHTML = `
                <div class="gallery-card-top">
                    <span class="gallery-card-name" data-i18n="${skin.key}">${nameText}</span>
                    <span class="gallery-card-badge">#${skin.id < 10 ? "0" + skin.id : skin.id}</span>
                </div>
                <div class="gallery-card-previews">
                    <div class="gallery-preview-box preview-stacked" style="background: ${skin.bg}; border: 1px solid ${skin.border};">
                        <span class="preview-mode-tag">2F</span>
                        <div class="preview-time" style="color: ${skin.color}; font-family: ${skin.font};">${sampleTime}</div>
                        <div class="preview-date" style="color: ${skin.dateColor || skin.color}; font-family: ${skin.dateFont || skin.font};">${sampleDate}</div>
                    </div>
                    <div class="gallery-preview-box preview-inline" style="background: ${skin.bg}; border: 1px solid ${skin.border};">
                        <span class="preview-mode-tag">1F</span>
                        <div class="preview-inline-content">
                            <span class="preview-time" style="color: ${skin.color}; font-family: ${skin.font};">${sampleTime}</span>
                            <span class="preview-date" style="color: ${skin.dateColor || skin.color}; font-family: ${skin.dateFont || skin.font};">${sampleDate}</span>
                        </div>
                    </div>
                </div>
            `;

            card.addEventListener("click", () => {
                selectSkin(skin.id);
            });

            grid.appendChild(card);
        });

        if (window.ccI18n && window.ccI18n.apply) {
            window.ccI18n.apply(grid);
        }
    }

    // Gallery Modal Open & Close logic
    const btnOpenGallery = document.getElementById("btn-open-gallery");
    const btnCloseGallery = document.getElementById("btn-close-gallery");
    const galleryView = document.getElementById("gallery-view");
    const ctxTabs = document.getElementById("ctx-tabs");
    const panelActions = document.getElementById("tab-panel-actions");
    const panelCustomize = document.getElementById("tab-panel-customize");
    const ctxMenu = document.getElementById("ctx-menu");

    function openGallery() {
        if (!galleryView) return;
        const timerView = document.getElementById("ctx-timer-view");
        const relaxView = document.getElementById("ctx-relax-view");
        const analogView = document.getElementById("ctx-analog-view");
        const calView = document.getElementById("ctx-cal-view");
        if (timerView) timerView.style.display = "none";
        if (relaxView) relaxView.style.display = "none";
        if (analogView) analogView.style.display = "none";
        if (calView) calView.style.display = "none";
        if (ctxTabs) ctxTabs.style.display = "none";
        if (panelActions) panelActions.style.display = "none";
        if (panelCustomize) panelCustomize.style.display = "none";
        galleryView.style.display = "flex";
        document.body.classList.add("gallery-open");
        if (ctxMenu) ctxMenu.classList.add("gallery-mode");

        let activeDesign = currentDesign || 1;
        if (activeCaller && activeCaller.kind === "timer") {
            activeDesign = parseInt(currentCfg.timerDesign, 10) || 1;
        } else if (activeCaller && activeCaller.kind === "sw") {
            activeDesign = parseInt(currentCfg.swDesign, 10) || 1;
        } else if (currentCfg && currentCfg.miniDesign) {
            activeDesign = parseInt(currentCfg.miniDesign, 10) || 1;
        }
        buildGalleryGrid(activeDesign);
        reportMenuHeight();
        resetMenuScroll();
    }

    function closeGallery() {
        if (!galleryView) return;
        galleryView.style.display = "none";
        document.body.classList.remove("gallery-open");
        if (ctxMenu) ctxMenu.classList.remove("gallery-mode");

        const isFloat = activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw");
        const isRelax = activeCaller && activeCaller.kind === "relax";
        const isAnalog = activeCaller && activeCaller.kind === "analog";
        const isCal = activeCaller && activeCaller.kind === "cal";
        const timerView = document.getElementById("ctx-timer-view");
        const relaxView = document.getElementById("ctx-relax-view");
        const analogView = document.getElementById("ctx-analog-view");
        const calView = document.getElementById("ctx-cal-view");

        if (isRelax) {
            if (timerView) timerView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (relaxView) relaxView.style.display = "flex";
            if (ctxTabs) ctxTabs.style.display = "none";
            if (panelActions) panelActions.style.display = "none";
            if (panelCustomize) panelCustomize.style.display = "none";
            const onTab = savedActiveTab["relax"] || "actions";
            const relaxActions = document.getElementById("relax-panel-actions");
            const relaxCustomize = document.getElementById("relax-panel-customize");
            if (relaxActions) relaxActions.style.display = onTab === "actions" ? "flex" : "none";
            if (relaxCustomize) relaxCustomize.style.display = onTab === "customize" ? "flex" : "none";
        } else if (isAnalog) {
            if (timerView) timerView.style.display = "none";
            if (relaxView) relaxView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (analogView) analogView.style.display = "flex";
            if (ctxTabs) ctxTabs.style.display = "none";
            if (panelActions) panelActions.style.display = "none";
            if (panelCustomize) panelCustomize.style.display = "none";
            const onTab = savedActiveTab["analog"] || "actions";
            const analogActions = document.getElementById("analog-panel-actions");
            const analogCustomize = document.getElementById("analog-panel-customize");
            if (analogActions) analogActions.style.display = onTab === "actions" ? "flex" : "none";
            if (analogCustomize) analogCustomize.style.display = onTab === "customize" ? "flex" : "none";
        } else if (isCal) {
            if (timerView) timerView.style.display = "none";
            if (relaxView) relaxView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "flex";
            if (ctxTabs) ctxTabs.style.display = "none";
            if (panelActions) panelActions.style.display = "none";
            if (panelCustomize) panelCustomize.style.display = "none";
            const onTab = savedActiveTab["cal"] || "actions";
            const calActions = document.getElementById("cal-panel-actions");
            const calCustomize = document.getElementById("cal-panel-customize");
            if (calActions) calActions.style.display = onTab === "actions" ? "flex" : "none";
            if (calCustomize) calCustomize.style.display = onTab === "customize" ? "flex" : "none";
        } else if (isFloat) {
            if (relaxView) relaxView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (timerView) timerView.style.display = "flex";
            if (ctxTabs) ctxTabs.style.display = "none";
            if (panelActions) panelActions.style.display = "none";
            if (panelCustomize) panelCustomize.style.display = "none";
            const onTab = savedActiveTab[activeCaller.kind] || "actions";
            const timerActions = document.getElementById("timer-panel-actions");
            const timerCustomize = document.getElementById("timer-panel-customize");
            if (timerActions) timerActions.style.display = onTab === "actions" ? "flex" : "none";
            if (timerCustomize) timerCustomize.style.display = onTab === "customize" ? "flex" : "none";
        } else {
            if (relaxView) relaxView.style.display = "none";
            if (timerView) timerView.style.display = "none";
            if (analogView) analogView.style.display = "none";
            if (calView) calView.style.display = "none";
            if (ctxTabs) ctxTabs.style.display = "flex";
            const onTab = savedActiveTab["mini"] || "actions";
            if (panelCustomize) panelCustomize.style.display = onTab === "customize" ? "flex" : "none";
            if (panelActions) panelActions.style.display = onTab === "actions" ? "flex" : "none";
        }

        resetMenuScroll();
        reportMenuHeight();
    }

    if (btnOpenGallery) btnOpenGallery.addEventListener("click", openGallery);
    if (btnCloseGallery) btnCloseGallery.addEventListener("click", closeGallery);

    document.querySelectorAll(".gallery-format-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            const format = btn.dataset.format || "both";
            document.querySelectorAll(".gallery-format-btn").forEach((b) => {
                b.classList.toggle("active", b === btn);
            });
            const grid = document.getElementById("gallery-grid");
            if (grid) {
                grid.dataset.view = format;
            }
            reportMenuHeight();
        });
    });

    function attachTitlebarDrag() {
        const brand = document.getElementById("ctx-brand");
        const header = document.getElementById("gallery-header");
        [brand, header].forEach((el) => {
            if (!el) return;
            el.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return;
                if (e.target.closest("button, input, select, a, .gallery-close-btn, .gallery-format-btn, .gallery-format-switcher")) return;
                isDraggingMenu = true;
                e.preventDefault();
                document.body.classList.add("is-dragging");
                if (window.cc && window.cc.startDragging) {
                    window.cc.startDragging()
                        .then(() => {
                            isDraggingMenu = false;
                            lastDragEndTime = Date.now();
                            document.body.classList.remove("is-dragging");
                        })
                        .catch(() => {
                            isDraggingMenu = false;
                            lastDragEndTime = Date.now();
                            document.body.classList.remove("is-dragging");
                        });
                }
            });
        });

        window.addEventListener("mouseup", () => {
            if (isDraggingMenu) {
                isDraggingMenu = false;
                lastDragEndTime = Date.now();
                document.body.classList.remove("is-dragging");
            }
        });
    }
    attachTitlebarDrag();

    function updateAudioUi(muted) {
        const isMuted = muted === true;
        const icoName = isMuted ? "volume-x" : "volume-high";
        const textKey = "settings.alarms.sound";
        const text = window.ccI18n ? window.ccI18n.t(textKey) : "Sound";

        document.querySelectorAll('[data-action="toggle_audio"]').forEach((el) => {
            el.classList.toggle("muted", isMuted);
            el.setAttribute("aria-pressed", String(!isMuted));
            const ico = el.querySelector(".ico");
            if (ico) {
                ico.innerHTML = "";
                ico.setAttribute("data-ico", icoName);
            }
            const lbl = el.querySelector(".switch-lbl, .label");
            if (lbl) lbl.textContent = text;
            const tgl = el.querySelector(".toggle");
            if (tgl) tgl.classList.toggle("on", !isMuted);
        });

        if (window.ccIcons) {
            window.ccIcons.replaceIcons();
        }
    }

    // Click-through is per window: the menu reflects and toggles the
    // state of the widget that opened it (or the mini clock).
    function ctpValueForCaller(cfg) {
        const label = activeCaller && activeCaller.caller;
        if (label && label.indexOf("float-") === 0) {
            return !!(cfg && cfg.floatClickThrough && cfg.floatClickThrough[label] === true);
        }
        return (cfg && cfg.miniClickThrough) === true;
    }

    function updateClickThroughUi(on) {
        const isCtp = on === true;
        const icoName = "click";
        const textKey = "settings.mini.clickThrough";
        const text = window.ccI18n ? window.ccI18n.t(textKey) : "Click-through";

        document.querySelectorAll('[data-action="toggle_click_through"]').forEach((el) => {
            el.classList.toggle("ctp-active", isCtp);
            el.setAttribute("aria-pressed", String(isCtp));
            const ico = el.querySelector(".ico");
            if (ico) {
                ico.innerHTML = "";
                ico.setAttribute("data-ico", icoName);
            }
            const lbl = el.querySelector(".switch-lbl, .label");
            if (lbl) lbl.textContent = text;
            const tgl = el.querySelector(".toggle");
            if (tgl) tgl.classList.toggle("on", isCtp);
        });

        if (window.ccIcons) {
            window.ccIcons.replaceIcons();
        }
    }

    // Sync menu options with saved configurations
    function renderRelaxWidgetAction(open) {
        const key = open ? "relax.widgetOpen" : "float.newRelax";
        document.querySelectorAll('.ctx-item[data-action="new_relax"]').forEach(item => {
            item.setAttribute("aria-disabled", String(open));
            const label = item.querySelector(".label");
            label.dataset.i18n = key;
            label.textContent = window.ccI18n.t(key);
        });
    }
    window.cc.onRelaxWidgetOpen(renderRelaxWidgetAction).catch(console.error);

    if (window.cc && window.cc.getSettings) {
        window.cc.getSettings().then((cfg) => {
            currentCfg = cfg || {};
            if (cfg) {
                // Accent tint
                if (cfg.theme) window.CCTint.apply(cfg.theme);
                window.CCTint.applyUiScale?.(cfg.uiScale);

                if (window.ccI18n) {
                    window.ccI18n.setLang(cfg.language || "auto");
                    // Translate all data-i18n and data-i18n-attr elements
                    window.ccI18n.apply(document);
                    window.cc.setWindowTitle("windowTitle.menu");

                    const collapseLbl = document.querySelector("#ctx-collapse .switch-lbl");
                    if (collapseLbl) collapseLbl.textContent = window.ccI18n.t("menu.collapseDate");
                    const secondsLbl = document.querySelector("#ctx-seconds .switch-lbl");
                    if (secondsLbl) secondsLbl.textContent = window.ccI18n.t("settings.appearance.showSeconds");
                    const lockLbl = document.querySelector("#ctx-lock .switch-lbl");
                    if (lockLbl) lockLbl.textContent = window.ccI18n.t("settings.mini.lockPos");
                    const aotLbl = document.querySelector("#ctx-aot .switch-lbl");
                    if (aotLbl) aotLbl.textContent = window.ccI18n.t("menu.alwaysOnTop");
                    const animLbl = document.querySelector("#ctx-anim .switch-lbl");
                    if (animLbl) animLbl.textContent = window.ccI18n.t("settings.mini.animations");
                    const edgeLimitsLbl = document.querySelector("#ctx-edge-limits .switch-lbl");
                    if (edgeLimitsLbl) edgeLimitsLbl.textContent = window.ccI18n.t("settings.mini.edgeLimits");
                    document.querySelectorAll('.ctx-item[data-action="full"] .label').forEach((el) => {
                        const key = el.closest("#relax-panel-actions") ? "float.openRelax" : "tray.fullMode";
                        el.textContent = window.ccI18n.t(key);
                    });
                    document.querySelectorAll('.ctx-item[data-action="new_timer"] .label').forEach((el) => {
                        if (el.id === "ctx-action-new-lbl" || el.id === "ctx-action-other-float-lbl") return;
                        el.textContent = window.ccI18n.t("float.newTimer");
                    });
                    document.querySelectorAll('.ctx-item[data-action="new_stopwatch"] .label').forEach((el) => {
                        if (el.id === "ctx-action-new-lbl" || el.id === "ctx-action-other-float-lbl") return;
                        el.textContent = window.ccI18n.t("float.newStopwatch");
                    });
                    document.querySelectorAll('.ctx-item[data-action="new_calendar"] .label').forEach((el) => {
                        el.textContent = window.ccI18n.t("float.newCalendar");
                    });
                    document.querySelectorAll('.ctx-item[data-action="new_analog"] .label').forEach((el) => {
                        el.textContent = window.ccI18n.t("float.newAnalog");
                    });
                    document.querySelectorAll('.ctx-item[data-action="new_alarm"] .label').forEach((el) => {
                        el.textContent = window.ccI18n.t("tray.newAlarm");
                    });
                    document.querySelectorAll('.ctx-item[data-action="settings"] .label').forEach(el => {
                        el.textContent = window.ccI18n.t("menu.settings");
                    });
                    document.querySelectorAll('.ctx-item[data-action="about"] .label').forEach(el => {
                        el.textContent = window.ccI18n.t("tray.about");
                    });
                    updateMenuBrand();
                    const closeLbl = document.querySelector('.ctx-item[data-action="close"] .label');
                    if (closeLbl) closeLbl.textContent = window.ccI18n.t("tray.quit");
                    const tabActions = document.getElementById("tab-btn-actions");
                    if (tabActions) tabActions.textContent = window.ccI18n.t("menu.tabActions");
                    const tabCustomize = document.getElementById("tab-btn-customize");
                    if (tabCustomize) tabCustomize.textContent = window.ccI18n.t("menu.tabCustomize");
                    const taskbarLbl = document.querySelector("#ctx-timer-taskbar .switch-lbl");
                    if (taskbarLbl) taskbarLbl.textContent = window.ccI18n.t("float.showInTaskbar");
                }
                updateAudioUi(cfg.audioMuted);
                updateClickThroughUi(ctpValueForCaller(cfg));
                
                // Active Layout Form Factor
                const activeLayout = cfg.miniCollapseDate ? "inline" : (cfg.miniLayout || "stacked");
                updateLayoutButtons(activeLayout);
                syncStackedLock(cfg.miniCollapseDate === true);

                // Active Design (1 to 15)
                const activeDesign = cfg.miniDesign || 1;
                selectSkin(activeDesign);
                buildGalleryGrid(activeDesign);

                // Typography Studio: time and date are independent.
                // Bold/italic light up only when the user has forced them.
                const fontSelect = document.getElementById("font-family-select");
                if (fontSelect) fontSelect.value = cfg.miniCustomFont || "default";
                const dateSelect = document.getElementById("font-date-select");
                if (dateSelect) dateSelect.value = cfg.miniDateFont || "default";
                const btnBold = document.getElementById("btn-font-bold");
                if (btnBold) btnBold.classList.toggle("active", cfg.miniFontBold === true);
                const btnItalic = document.getElementById("btn-font-italic");
                if (btnItalic) btnItalic.classList.toggle("active", cfg.miniFontItalic === true);
                const btnDateBold = document.getElementById("btn-date-bold");
                if (btnDateBold) btnDateBold.classList.toggle("active", cfg.miniDateFontBold === true);
                const btnDateItalic = document.getElementById("btn-date-italic");
                if (btnDateItalic) btnDateItalic.classList.toggle("active", cfg.miniDateFontItalic === true);

                // Active Opacity (Content)
                const activeOpacity = Math.round((cfg.miniOpacity ?? 1.0) * 100);
                const opSlider = document.getElementById("opacity-slider");
                if (opSlider) opSlider.value = activeOpacity;
                const opVal = document.getElementById("opacity-val");
                if (opVal) opVal.textContent = `${activeOpacity}%`;

                // Active Background Opacity
                const activeBgOpacity = Math.round((cfg.miniBgOpacity ?? 1.0) * 100);
                const bgSlider = document.getElementById("bg-opacity-slider");
                if (bgSlider) bgSlider.value = activeBgOpacity;
                const bgVal = document.getElementById("bg-opacity-val");
                if (bgVal) bgVal.textContent = `${activeBgOpacity}%`;

                window.ccMiniZoom.sync(document.getElementById("mini-zoom-options"), cfg.miniZoom);

                // Position Lock
                const toggleLock = document.getElementById("toggle-lock");
                if (toggleLock) {
                    let isLocked = false;
                    if (activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw")) {
                        const perWin = localStorage.getItem("cc_locked_" + activeCaller.caller);
                        if (perWin !== null) {
                            isLocked = perWin === "true";
                        } else {
                            isLocked = activeCaller.kind === "timer" ? !!cfg.timerPositionLocked : !!cfg.swPositionLocked;
                        }
                    } else {
                        isLocked = !!cfg.miniPositionLocked;
                    }
                    toggleLock.classList.toggle("on", isLocked);
                }

                // Collapse Date
                const toggleCollapse = document.getElementById("toggle-collapse");
                if (toggleCollapse) toggleCollapse.classList.toggle("on", cfg.miniCollapseDate !== true);
                const toggleSeconds = document.getElementById("toggle-seconds");
                if (toggleSeconds) toggleSeconds.classList.toggle("on", (cfg.miniShowSeconds ?? cfg.showSeconds) !== false);
                const toggleDay = document.getElementById("toggle-day-progress");
                if (toggleDay) toggleDay.classList.toggle("on", cfg.miniDayProgress === true);

                // Enable Animations (default ON, stored as miniNoAnimations !== true)
                const toggleAnim = document.getElementById("toggle-anim");
                if (toggleAnim) toggleAnim.classList.toggle("on", cfg.miniNoAnimations !== true);

                // Edge Boundaries
                const toggleEdgeLimits = document.getElementById("toggle-edge-limits");
                if (toggleEdgeLimits) toggleEdgeLimits.classList.toggle("on", cfg.miniEdgeLimits !== false);

                // AOT
                updateAotState(cfg.alwaysOnTop || false);

                // Dedicated Timer Toggles & Design
                const tglTimerSound = document.getElementById("toggle-timer-sound");
                if (tglTimerSound) tglTimerSound.classList.toggle("on", cfg.timerSoundEnabled !== false);
                const tglTimerLoop = document.getElementById("toggle-timer-loop");
                if (tglTimerLoop) tglTimerLoop.classList.toggle("on", cfg.timerAutoRestart === true);
                const tglTimerPresets = document.getElementById("toggle-timer-presets");
                if (tglTimerPresets) tglTimerPresets.classList.toggle("on", cfg.timerShowPresets !== false);
                const tglTimerTaskbar = document.getElementById("toggle-timer-taskbar");
                if (tglTimerTaskbar) tglTimerTaskbar.classList.toggle("on", cfg.showWidgetsInTaskbar === true);
                const tglTimerAot = document.getElementById("toggle-timer-aot");
                if (tglTimerAot) tglTimerAot.classList.toggle("on", Boolean(cfg.alwaysOnTop));
                const tglTimerLock = document.getElementById("toggle-timer-lock");
                if (tglTimerLock) {
                    let isLocked = false;
                    if (activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw")) {
                        const perWin = localStorage.getItem("cc_locked_" + activeCaller.caller);
                        if (perWin !== null) {
                            isLocked = perWin === "true";
                        } else {
                            isLocked = activeCaller.kind === "timer" ? !!cfg.timerPositionLocked : !!cfg.swPositionLocked;
                        }
                    }
                    tglTimerLock.classList.toggle("on", isLocked);
                }
                const isSw = activeCaller && activeCaller.kind === "sw";
                const tDesign = isSw
                    ? (cfg.swDesign || cfg.miniDesign || 1)
                    : (cfg.timerDesign || cfg.miniDesign || 1);
                syncTimerDesignUI(tDesign);
            }
            reportMenuHeight();
        });
    } else {
        reportMenuHeight();
    }

    // Layout Form Factor switcher event listeners
    const btnLayoutStacked = document.getElementById("btn-layout-stacked");
    if (btnLayoutStacked) {
        btnLayoutStacked.addEventListener("click", () => {
            if (btnLayoutStacked.classList.contains("is-locked")) return;
            updateLayoutButtons("stacked");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniLayout: "stacked" });
            }
        });
    }

    const btnLayoutInline = document.getElementById("btn-layout-inline");
    if (btnLayoutInline) {
        btnLayoutInline.addEventListener("click", () => {
            updateLayoutButtons("inline");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniLayout: "inline" });
            }
        });
    }

    // Typography Studio event listeners
    const fontSelectEl = document.getElementById("font-family-select");
    if (fontSelectEl) {
        fontSelectEl.addEventListener("change", (e) => {
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniCustomFont: e.target.value });
            }
        });
    }

    const btnFontBoldEl = document.getElementById("btn-font-bold");
    if (btnFontBoldEl) {
        btnFontBoldEl.addEventListener("click", () => {
            const next = !btnFontBoldEl.classList.contains("active");
            btnFontBoldEl.classList.toggle("active", next);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniFontBold: next });
            }
        });
    }

    const btnFontItalicEl = document.getElementById("btn-font-italic");
    if (btnFontItalicEl) {
        btnFontItalicEl.addEventListener("click", () => {
            const next = !btnFontItalicEl.classList.contains("active");
            btnFontItalicEl.classList.toggle("active", next);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniFontItalic: next });
            }
        });
    }

    const btnFontResetEl = document.getElementById("btn-font-reset");
    const dateSelectEl = document.getElementById("font-date-select");
    const btnDateBoldEl = document.getElementById("btn-date-bold");
    const btnDateItalicEl = document.getElementById("btn-date-italic");
    if (dateSelectEl) {
        dateSelectEl.addEventListener("change", (e) => {
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniDateFont: e.target.value });
            }
        });
    }
    if (btnDateBoldEl) {
        btnDateBoldEl.addEventListener("click", () => {
            const next = !btnDateBoldEl.classList.contains("active");
            btnDateBoldEl.classList.toggle("active", next);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniDateFontBold: next });
            }
        });
    }
    if (btnDateItalicEl) {
        btnDateItalicEl.addEventListener("click", () => {
            const next = !btnDateItalicEl.classList.contains("active");
            btnDateItalicEl.classList.toggle("active", next);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniDateFontItalic: next });
            }
        });
    }
    if (btnFontResetEl) {
        btnFontResetEl.addEventListener("click", () => {
            if (fontSelectEl) fontSelectEl.value = "default";
            if (dateSelectEl) dateSelectEl.value = "default";
            if (btnFontBoldEl) btnFontBoldEl.classList.remove("active");
            if (btnFontItalicEl) btnFontItalicEl.classList.remove("active");
            if (btnDateBoldEl) btnDateBoldEl.classList.remove("active");
            if (btnDateItalicEl) btnDateItalicEl.classList.remove("active");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({
                    miniCustomFont: "default",
                    miniFontBold: null,
                    miniFontItalic: null,
                    miniDateFont: "default",
                    miniDateFontBold: null,
                    miniDateFontItalic: null
                });
            }
        });
    }

    // Design Mode 1..15 quick buttons click handlers
    document.querySelectorAll(".design-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = parseInt(btn.dataset.mode);
            selectSkin(mode);
        });
    });

    // Opacity slider handler (Content)
    const slider = document.getElementById("opacity-slider");
    const sliderVal = document.getElementById("opacity-val");
    if (slider && sliderVal) {
        slider.addEventListener("input", (e) => {
            const val = parseInt(e.target.value);
            sliderVal.textContent = `${val}%`;
            debouncedSave("miniOpacity", { miniOpacity: val / 100 });
        });
    }

    // Background opacity slider handler
    const bgSlider = document.getElementById("bg-opacity-slider");
    const bgSliderVal = document.getElementById("bg-opacity-val");
    if (bgSlider && bgSliderVal) {
        bgSlider.addEventListener("input", (e) => {
            const val = parseInt(e.target.value);
            bgSliderVal.textContent = `${val}%`;
            debouncedSave("miniBgOpacity", { miniBgOpacity: val / 100 });
        });
    }

    window.ccMiniZoom.bind(document.getElementById("mini-zoom-options"), (zoom) => {
        currentCfg.miniZoom = zoom;
        if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ miniZoom: zoom });
    });

    // Lock toggle handler
    const lockRow = document.getElementById("ctx-lock");
    if (lockRow) {
        lockRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-lock");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw")) {
                try {
                    localStorage.setItem("cc_locked_" + activeCaller.caller, String(on));
                } catch (_) {}
                if (window.cc && window.cc.saveSettings) {
                    if (activeCaller.kind === "timer") {
                        currentCfg.timerPositionLocked = on;
                        window.cc.saveSettings({ timerPositionLocked: on });
                    } else {
                        currentCfg.swPositionLocked = on;
                        window.cc.saveSettings({ swPositionLocked: on });
                    }
                }
            } else {
                if (window.cc && window.cc.saveSettings) {
                    currentCfg.miniPositionLocked = on;
                    window.cc.saveSettings({ miniPositionLocked: on });
                }
            }
        });
    }

    // Collapse Date toggle handler
    const dayProgressRow = document.getElementById("ctx-day-progress");
    if (dayProgressRow) {
        dayProgressRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-day-progress");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniDayProgress: on });
            }
        });
    }

    const collapseRow = document.getElementById("ctx-collapse");
    if (collapseRow) {
        collapseRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-collapse");
            if (!tgl) return;
            const show = tgl.classList.toggle("on");
            const collapse = !show;
            const patch = { miniCollapseDate: collapse };
            if (collapse && (currentCfg.miniLayout || "stacked") === "stacked") {
                patch.miniLayout = "inline";
                currentCfg.miniLayout = "inline";
                updateLayoutButtons("inline");
            }
            currentCfg.miniCollapseDate = collapse;
            syncStackedLock(collapse);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings(patch);
            }
        });
    }

    const timerLockRow = document.getElementById("ctx-timer-lock");
    if (timerLockRow) {
        timerLockRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-lock");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw")) {
                try {
                    localStorage.setItem("cc_locked_" + activeCaller.caller, String(on));
                } catch (_) {}
                if (window.cc && window.cc.saveSettings) {
                    if (activeCaller.kind === "timer") {
                        currentCfg.timerPositionLocked = on;
                        window.cc.saveSettings({ timerPositionLocked: on });
                    } else {
                        currentCfg.swPositionLocked = on;
                        window.cc.saveSettings({ swPositionLocked: on });
                    }
                }
            }
            if (window.cc && window.cc.closeMenuPopup) {
                setTimeout(() => window.cc.closeMenuPopup(), 200);
            }
        });
    }

    document.querySelectorAll(".timer-zoom-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const z = parseFloat(chip.dataset.zoom);
            if (!Number.isFinite(z)) return;
            const isTimer = activeCaller && activeCaller.kind === "timer";
            if (isTimer) {
                currentCfg.floatTimerZoom = z;
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatTimerZoom: z });
                }
            } else {
                currentCfg.floatSwZoom = z;
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatSwZoom: z });
                }
            }
            syncTimerZoomUI();
        });
    });

    document.querySelectorAll(".relax-zoom-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const z = parseFloat(chip.dataset.zoom);
            if (!Number.isFinite(z)) return;
            currentCfg.floatRelaxZoom = z;
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatRelaxZoom: z });
            }
            syncRelaxMenu(currentCfg);
        });
    });

    // Show Seconds toggle handler (mini clock; independent of the full
    // window's digital clock preference)
    const secondsRow = document.getElementById("ctx-seconds");
    if (secondsRow) {
        secondsRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-seconds");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniShowSeconds: on });
            }
        });
    }

    // Enable Animations toggle handler (toggle on -> miniNoAnimations: false)
    const animRow = document.getElementById("ctx-anim");
    if (animRow) {
        animRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-anim");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniNoAnimations: !on });
            }
        });
    }

    // Edge Boundaries toggle handler
    const edgeLimitsRow = document.getElementById("ctx-edge-limits");
    if (edgeLimitsRow) {
        edgeLimitsRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-edge-limits");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ miniEdgeLimits: on });
            }
        });
    }

    // Always on Top toggle handler
    const aotRow = document.getElementById("ctx-aot");
    if (aotRow) {
        aotRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-aot");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            updateAotState(on);
            if (window.cc && window.cc.menuAction) {
                window.cc.menuAction("aot");
            }
        });
    }

    // Tab switching (Actions vs Customize)
    document.querySelectorAll("#ctx-tabs .ctx-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", () => {
            const target = tabBtn.dataset.tab;
            savedActiveTab["mini"] = target;
            document.querySelectorAll("#ctx-tabs .ctx-tab").forEach((b) => {
                const isOn = b === tabBtn;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            document.querySelectorAll("#tab-panel-actions, #tab-panel-customize").forEach((p) => {
                const isTarget = p.id === `tab-panel-${target}`;
                p.style.display = isTarget ? "flex" : "none";
                p.classList.toggle("on", isTarget);
            });
            resetMenuScroll();
            reportMenuHeight();
        });
    });

    document.querySelectorAll("#ctx-timer-tabs .ctx-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const target = tabBtn.dataset.tab;
            if (activeCaller && activeCaller.kind) {
                savedActiveTab[activeCaller.kind] = target;
            } else {
                savedActiveTab["timer"] = target;
            }
            document.querySelectorAll("#ctx-timer-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === target;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const actions = document.getElementById("timer-panel-actions");
            const customize = document.getElementById("timer-panel-customize");
            if (actions) actions.style.display = target === "actions" ? "flex" : "none";
            if (customize) customize.style.display = target === "customize" ? "flex" : "none";
            resetMenuScroll();
            reportMenuHeight();
        });
    });

    document.querySelectorAll("#ctx-relax-tabs .ctx-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const target = tabBtn.dataset.tab;
            savedActiveTab["relax"] = target;
            document.querySelectorAll("#ctx-relax-tabs .ctx-tab").forEach((b) => {
                const isOn = b.dataset.tab === target;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const actions = document.getElementById("relax-panel-actions");
            const customize = document.getElementById("relax-panel-customize");
            if (actions) actions.style.display = target === "actions" ? "flex" : "none";
            if (customize) customize.style.display = target === "customize" ? "flex" : "none";
            resetMenuScroll();
            reportMenuHeight();
        });
    });

    // Menu action click handlers (full, timer, settings, etc.)
    document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
            const action = el.dataset.action;
            if (action === "new_relax" && el.getAttribute("aria-disabled") === "true") return;
            if (action === "toggle_audio") {
                const nextMuted = currentCfg.audioMuted !== true;
                currentCfg.audioMuted = nextMuted;
                updateAudioUi(nextMuted);
                if (window.cc && window.cc.menuAction) {
                    window.cc.menuAction("toggle_audio");
                }
                return;
            }
            if (action === "toggle_click_through") {
                const nextCtp = !ctpValueForCaller(currentCfg);
                const callerLabel = activeCaller && activeCaller.caller;
                if (callerLabel && callerLabel.indexOf("float-") === 0) {
                    currentCfg.floatClickThrough = Object.assign(
                        {}, currentCfg.floatClickThrough, { [callerLabel]: nextCtp },
                    );
                } else {
                    currentCfg.miniClickThrough = nextCtp;
                }
                updateClickThroughUi(nextCtp);
                if (window.cc && window.cc.menuAction) {
                    window.cc.menuAction("toggle_click_through");
                }
                return;
            }
            if (action === "close_current_timer" || action === "close_current_sw") {
                if (activeCaller && activeCaller.caller) {
                    localStorage.removeItem("cc_name_" + activeCaller.caller);
                    localStorage.removeItem("cc_slot_" + activeCaller.caller);
                    localStorage.removeItem("cc_timer_last_" + activeCaller.caller);
                    localStorage.removeItem("cc_locked_" + activeCaller.caller);
                }
            } else if (action === "close_other_timers" || action === "close_other_sw") {
                try {
                    const prefix = action === "close_other_timers" ? "float-timer-" : "float-sw-";
                    const keysToRemove = [];
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (k && (k.startsWith("cc_name_" + prefix) || k.startsWith("cc_slot_" + prefix) || k.startsWith("cc_timer_last_" + prefix) || k.startsWith("cc_locked_" + prefix))) {
                            if (!activeCaller || !k.endsWith(activeCaller.caller)) {
                                keysToRemove.push(k);
                            }
                        }
                    }
                    keysToRemove.forEach(k => localStorage.removeItem(k));
                } catch (_) {}
            }
            if (window.cc && window.cc.menuAction) {
                let act = action;
                if (action === "full") {
                    const kind = activeCaller && activeCaller.kind;
                    if (kind === "timer") act = "timer";
                    else if (kind === "sw") act = "stopwatch";
                    else if (kind === "relax") act = "relax";
                    else if (kind === "cal") act = "calendar";
                    else act = "home";
                }
                window.cc.menuAction(act);
            }
        });
    });

    // Close context menu on outside click
    document.addEventListener("click", (e) => {
        if (isDraggingMenu || Date.now() - lastDragEndTime < 500) return;
        if (!e.target.closest(".ctx-menu, input, button, label, span, select, option")) {
            if (window.cc && window.cc.closeMenuPopup) {
                window.cc.closeMenuPopup();
            }
        }
    });

    // Menu rows are divs with click handlers; make them focusable and
    // activatable with Enter/Space so the whole menu works from the keyboard.
    document.querySelectorAll(".ctx-item, .switch-row").forEach((el) => {
        el.tabIndex = 0;
        if (!el.hasAttribute("role")) el.setAttribute("role", "menuitem");
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const row = e.target.closest?.(".ctx-item, .switch-row, .gallery-card");
        if (!row || row.tagName === "BUTTON" || row.tagName === "INPUT" || row.tagName === "SELECT" || row.tagName === "TEXTAREA") return;
        e.preventDefault();
        row.click();
    });

    // Arrow/Home/End navigation between visible menu rows.
    const MENU_ROW_NAV = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" };
    document.addEventListener("keydown", (e) => {
        const nav = MENU_ROW_NAV[e.key];
        if (nav === undefined || e.defaultPrevented) return;
        const row = e.target.closest?.(".ctx-item, .switch-row");
        if (!row) return;
        if (e.target.closest?.("input, select, textarea, [contenteditable]")) return;
        const scope = row.closest("#ctx-menu") || document;
        const rows = [...scope.querySelectorAll(".ctx-item, .switch-row")].filter((el) => {
            if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
            if (el.closest("[inert]")) return false;
            if (!el.getClientRects().length) return false;
            return getComputedStyle(el).visibility !== "hidden";
        });
        const current = rows.indexOf(row);
        if (current < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const next = nav === "first" ? 0
            : nav === "last" ? rows.length - 1
            : (current + nav + rows.length) % rows.length;
        rows[next].focus();
    });

    // Tab bars: arrows move between the tabs and activate on the move.
    const MINI_TAB_NAV = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };
    document.addEventListener("keydown", (e) => {
        const navAction = MINI_TAB_NAV[e.key];
        if (navAction === undefined) return;
        const tabBtn = e.target.closest?.(".ctx-tab");
        if (!tabBtn) return;
        const tabs = [...tabBtn.closest(".ctx-tabs").querySelectorAll(".ctx-tab")];
        const current = tabs.indexOf(tabBtn);
        if (current < 0) return;
        e.preventDefault();
        const next = navAction === "first" ? 0
            : navAction === "last" ? tabs.length - 1
            : (current + navAction + tabs.length) % tabs.length;
        tabs[next].click();
        tabs[next].focus();
    });

    // Close on Escape key (or back to menu if gallery modal is open)
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !e.target.closest?.(":is(select:open)")) {
            if (galleryView && galleryView.style.display !== "none") {
                closeGallery();
                return;
            }
            if (window.cc && window.cc.closeMenuPopup) {
                window.cc.closeMenuPopup({ restoreFocus: true });
            }
        }
    });

    // ── Dedicated Timer Listeners ─────────────────────────────────
    buildTimerSkinPills();

    const timerNameInput = document.getElementById("ctx-timer-name-input");
    if (timerNameInput) {
        const commitTimerName = () => {
            if (!activeCaller || (activeCaller.kind !== "timer" && activeCaller.kind !== "sw")) return;
            const val = timerNameInput.value.trim();
            if (val) {
                localStorage.setItem("cc_name_" + activeCaller.caller, val);
            } else {
                localStorage.removeItem("cc_name_" + activeCaller.caller);
            }
            if (window.__TAURI__ && window.__TAURI__.event) {
                window.__TAURI__.event.emit("widget:rename", { label: activeCaller.caller, name: val });
            }
        };
        timerNameInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                commitTimerName();
                timerNameInput.blur();
            }
        });
        timerNameInput.addEventListener("change", commitTimerName);
    }

    const tglTimerSoundRow = document.getElementById("ctx-timer-sound");
    if (tglTimerSoundRow) {
        tglTimerSoundRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-sound");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ timerSoundEnabled: on });
            }
        });
    }

    const tglTimerLoopRow = document.getElementById("ctx-timer-loop");
    if (tglTimerLoopRow) {
        tglTimerLoopRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-loop");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ timerAutoRestart: on });
            }
        });
    }

    const tglTimerPresetsRow = document.getElementById("ctx-timer-presets");
    if (tglTimerPresetsRow) {
        tglTimerPresetsRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-presets");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ timerShowPresets: on });
            }
        });
    }

    const relaxSpectrumSwitch = document.getElementById("ctx-relax-spectrum");
    relaxSpectrumSwitch.addEventListener("click", async () => {
        relaxSpectrumSwitch.disabled = true;
        try {
            const show = relaxSpectrumSwitch.getAttribute("aria-checked") !== "true";
            const saved = await window.cc.saveSettings({ floatRelaxShowSpectrum: show });
            currentCfg = Object.assign(currentCfg || {}, saved);
            syncRelaxMenu(currentCfg);
        } catch (error) {
            console.error("Could not save Relax spectrum visibility:", error);
        } finally {
            relaxSpectrumSwitch.disabled = false;
        }
    });

    const tglRelaxAotRow = document.getElementById("ctx-relax-aot");
    if (tglRelaxAotRow) {
        tglRelaxAotRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-relax-aot");
            if (tgl) tgl.classList.toggle("on");
            if (window.cc && window.cc.menuAction) window.cc.menuAction("aot");
        });
    }
    const tglRelaxLockRow = document.getElementById("ctx-relax-lock");
    if (tglRelaxLockRow) {
        tglRelaxLockRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-relax-lock");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ relaxPositionLocked: on });
        });
    }
    document.querySelectorAll(".relax-op-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const op = parseFloat(chip.dataset.op);
            if (!Number.isFinite(op)) return;
            document.querySelectorAll(".relax-op-chip").forEach((c) => c.classList.toggle("on", c === chip));
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ floatRelaxOpacity: op });
        });
    });

    const tglTimerAotRow = document.getElementById("ctx-timer-aot");
    if (tglTimerAotRow) {
        tglTimerAotRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-aot");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            updateAotState(on);
            if (window.cc && window.cc.menuAction) {
                window.cc.menuAction("aot");
            }
        });
    }

    const tglTimerTaskbarRow = document.getElementById("ctx-timer-taskbar");
    if (tglTimerTaskbarRow) {
        tglTimerTaskbarRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-timer-taskbar");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ showWidgetsInTaskbar: on });
            }
        });
    }

    const btnTimerGallery = document.getElementById("btn-timer-gallery-link");
    if (btnTimerGallery) {
        btnTimerGallery.addEventListener("click", (e) => {
            e.stopPropagation();
            openGallery();
        });
    }

    // ── Dedicated Analog Listeners ────────────────────────────────
    ensureAnalogSkins();
    document.querySelectorAll("#ctx-analog-tabs .ctx-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", () => {
            const target = tabBtn.dataset.tab;
            savedActiveTab["analog"] = target;
            document.querySelectorAll("#ctx-analog-tabs .ctx-tab").forEach((b) => {
                const isOn = b === tabBtn;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const act = document.getElementById("analog-panel-actions");
            const cust = document.getElementById("analog-panel-customize");
            if (act) act.style.display = target === "actions" ? "flex" : "none";
            if (cust) cust.style.display = target === "customize" ? "flex" : "none";
            resetMenuScroll();
            reportMenuHeight();
        });
    });

    const tglAnalogAotRow = document.getElementById("ctx-analog-aot");
    if (tglAnalogAotRow) {
        tglAnalogAotRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-analog-aot");
            if (tgl) tgl.classList.toggle("on");
            if (window.cc && window.cc.menuAction) window.cc.menuAction("aot");
        });
    }

    const tglAnalogLockRow = document.getElementById("ctx-analog-lock");
    if (tglAnalogLockRow) {
        tglAnalogLockRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-analog-lock");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ analogPositionLocked: on });
        });
    }

    document.querySelectorAll(".analog-op-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const op = parseFloat(chip.dataset.op);
            if (!Number.isFinite(op)) return;
            document.querySelectorAll(".analog-op-chip").forEach((c) => c.classList.toggle("active", c === chip));
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ floatAnalogOpacity: op });
        });
    });

    document.querySelectorAll(".analog-zoom-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const z = parseFloat(chip.dataset.zoom);
            if (!Number.isFinite(z)) return;
            document.querySelectorAll(".analog-zoom-chip").forEach((c) => c.classList.toggle("active", c === chip));
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ floatAnalogZoom: z });
        });
    });

    // ── Dedicated Calendar Listeners ──────────────────────────────
    ensureCalSkins();
    document.querySelectorAll("#ctx-cal-tabs .ctx-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", () => {
            const target = tabBtn.dataset.tab;
            savedActiveTab["cal"] = target;
            document.querySelectorAll("#ctx-cal-tabs .ctx-tab").forEach((b) => {
                const isOn = b === tabBtn;
                b.classList.toggle("on", isOn);
                b.setAttribute("aria-selected", String(isOn));
            });
            const act = document.getElementById("cal-panel-actions");
            const cust = document.getElementById("cal-panel-customize");
            if (act) act.style.display = target === "actions" ? "flex" : "none";
            if (cust) cust.style.display = target === "customize" ? "flex" : "none";
            resetMenuScroll();
            reportMenuHeight();
        });
    });

    const tglCalAotRow = document.getElementById("ctx-cal-aot");
    if (tglCalAotRow) {
        tglCalAotRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-cal-aot");
            if (tgl) tgl.classList.toggle("on");
            if (window.cc && window.cc.menuAction) window.cc.menuAction("aot");
        });
    }

    const tglCalLockRow = document.getElementById("ctx-cal-lock");
    if (tglCalLockRow) {
        tglCalLockRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-cal-lock");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) window.cc.saveSettings({ calPositionLocked: on });
        });
    }

    const tglCalWeeksRow = document.getElementById("ctx-cal-weeks");
    if (tglCalWeeksRow) {
        tglCalWeeksRow.addEventListener("click", () => {
            const tgl = document.getElementById("toggle-cal-weeks");
            if (!tgl) return;
            const on = tgl.classList.toggle("on");
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalShowWeeks: on });
            }
            currentCfg = Object.assign({}, currentCfg, { floatCalShowWeeks: on });
            syncCalMenu(currentCfg);
        });
    }

    const btnCalAuto = document.getElementById("btn-cal-skin-auto");
    if (btnCalAuto) {
        btnCalAuto.addEventListener("click", (e) => {
            e.stopPropagation();
            const on = !btnCalAuto.classList.contains("active");
            btnCalAuto.classList.toggle("active", on);
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalAutoRotate: on });
            }
            currentCfg = Object.assign({}, currentCfg, { floatCalAutoRotate: on });
            syncCalMenu(currentCfg);
        });
    }

    document.querySelectorAll(".cal-op-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const op = parseFloat(chip.dataset.op);
            if (!Number.isFinite(op)) return;
            document.querySelectorAll(".cal-op-chip").forEach((c) => c.classList.toggle("active", c === chip));
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalOpacity: op });
            }
            currentCfg = Object.assign({}, currentCfg, { floatCalOpacity: op });
            syncCalMenu(currentCfg);
        });
    });

    document.querySelectorAll(".cal-zoom-chip").forEach((chip) => {
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            const z = parseFloat(chip.dataset.zoom);
            if (!Number.isFinite(z)) return;
            document.querySelectorAll(".cal-zoom-chip").forEach((c) => c.classList.toggle("active", c === chip));
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalZoom: z });
            }
            currentCfg = Object.assign({}, currentCfg, { floatCalZoom: z });
            syncCalMenu(currentCfg);
        });
    });

    // Listen for caller event and query current caller
    async function loadMenuCaller(info) {
        if (!info) return;
        try {
            const cfg = await window.cc.getSettings();
            if (cfg) currentCfg = Object.assign(currentCfg || {}, cfg);
        } catch (error) {
            console.error(error);
        }
        setupMenuForCaller(info);
    }

    if (window.__TAURI__ && window.__TAURI__.event) {
        window.__TAURI__.event.listen("menu:caller", (e) => {
            loadMenuCaller(e.payload).catch(console.error);
        }).then(() => window.cc.getMenuCaller()).then(loadMenuCaller).catch(console.error);
    }

    if (window.cc && window.cc.onSettingsUpdated) {
        window.cc.onSettingsUpdated((cfg) => {
            if (cfg) {
                currentCfg = Object.assign(currentCfg || {}, cfg);
                if (window.ccI18n) {
                    window.ccI18n.setLang(cfg.language || "auto");
                    window.ccI18n.apply(document);
                }
                const collapseOn = cfg.miniCollapseDate === true;
                updateLayoutButtons(collapseOn ? "inline" : (cfg.miniLayout || "stacked"));
                syncStackedLock(collapseOn);
                const toggleCollapseLive = document.getElementById("toggle-collapse");
                if (toggleCollapseLive) toggleCollapseLive.classList.toggle("on", cfg.miniCollapseDate !== true);
                const toggleDayLive = document.getElementById("toggle-day-progress");
                if (toggleDayLive) toggleDayLive.classList.toggle("on", cfg.miniDayProgress === true);
                if (activeCaller && activeCaller.kind === "relax") {
                    syncRelaxMenu(cfg);
                }
                if (activeCaller && activeCaller.kind === "analog") {
                    syncAnalogMenu(cfg);
                }
                if (activeCaller && activeCaller.kind === "cal") {
                    syncCalMenu(cfg);
                }
                if (activeCaller && (activeCaller.kind === "timer" || activeCaller.kind === "sw")) {
                    const isTimer = activeCaller.kind === "timer";
                    let localD = null;
                    try {
                        localD = localStorage.getItem("cc_design_" + activeCaller.caller);
                    } catch (_) {}
                    const td = localD ? parseInt(localD, 10) : (isTimer ? (cfg.timerDesign || cfg.miniDesign || 1) : (cfg.swDesign || cfg.miniDesign || 1));
                    syncTimerDesignUI(td);
                    syncTimerZoomUI();
                }
                if (typeof cfg.audioMuted === "boolean") {
                    updateAudioUi(cfg.audioMuted);
                }
                // The full settings snapshot arrives on every change; the
                // toggle re-reads whichever field belongs to the caller.
                updateClickThroughUi(ctpValueForCaller(cfg));
            }
        });
    }

    // Close menu popup when it loses focus (click on other windows)
    window.addEventListener("blur", () => {
        // Prevent spurious blur during initial focus transition or while dragging
        if (Date.now() - menuShownTime < 350) return;
        if (isDraggingMenu || Date.now() - lastDragEndTime < 500) return;
        if (galleryView && galleryView.style.display !== "none") {
            closeGallery();
        }
        if (window.cc && window.cc.closeMenuPopup) {
            window.cc.closeMenuPopup();
        }
    });

    // Suppress browser default context menu inside menu popup
    document.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("DOMContentLoaded", reportMenuHeight);
    reportMenuHeight();
