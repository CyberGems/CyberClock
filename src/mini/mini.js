    let cfg = {};
    let calNotes = {};
    let availableUpdateVersion = null; // declared early — used by hideTipNow guard
    let miniUpdateStatus = null;
    let activeAlarmNotice = null;

    // Weekday and month labels are derived from Intl for the active language.
    function getDays() {
        return [0, 1, 2, 3, 4, 5, 6].map((day) => window.ccDates.weekdayShortUpper(day));
    }

    function getMonths() {
        return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((month) => window.ccDates.monthShortUpper(month));
    }

    function isoNow() {
        const n = new Date();
        return `${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}`;
    }
    function countUpcoming() {
        const todayKey = isoNow();
        let c = 0;
        for (const k in calNotes) {
            if ((calNotes[k]||"").trim() && k >= todayKey) c++;
        }
        return c;
    }

    function pad(n) { return String(n).padStart(2, "0"); }

    function updateClock() {
        const now = new Date();
        window.syncClockLed(statusDot, now);
        let h = now.getHours(), m = now.getMinutes(), s = now.getSeconds();
        const noSeconds = false;

        let hh, mm, ss, ampm = "";
        if ((cfg.miniClockFormat ?? cfg.clockFormat) === "12h") {
            ampm = h >= 12 ? "PM" : "AM";
            h = h % 12 || 12;
        }
        hh = pad(h); mm = pad(m); ss = pad(s);
        const withSeconds = !noSeconds && (cfg.miniShowSeconds ?? cfg.showSeconds) !== false;
        const timeStr = ampm
            ? `${hh}:${mm}${withSeconds ? ":" + ss : ""} ${ampm}`
            : `${hh}:${mm}${withSeconds ? ":" + ss : ""}`;

        setDigits(document.getElementById("mini-time"), timeStr);

        const d = now;
        const days = getDays();
        const months = getMonths();
        const dateStr = `${days[d.getDay()]} · ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()}`;
        const dateEl = document.getElementById("mini-date");
        if (dateEl && dateEl.textContent !== dateStr) {
            dateEl.textContent = dateStr;
        }

        paintDayProgress(now);
    }

    // Fixed-width digit cells (same pattern as the main window's digital
    // clock — Orbitron and other display fonts have no tabular figures,
    // so "1" is much narrower than "0" and the layout wobbles each tick).
    // Each digit gets its own equal-width box (1ch = the advance width of
    // "0" in the active font), centered; the colons sit in their
    // own cells. Skips DOM work entirely when the string is unchanged, and
    // mutates text in-place across second ticks to avoid tearing down DOM nodes.
    function setDigits(el, val) {
        if (!el || el.dataset.digitsValue === val) return;
        el.dataset.digitsValue = val;

        const children = el.childNodes;
        if (children.length === val.length) {
            let canReuse = true;
            for (let i = 0; i < val.length; i++) {
                const ch = val[i];
                const node = children[i];
                if (ch === ":" && node.className !== "t-colon") { canReuse = false; break; }
                if (/\d/.test(ch) && node.className !== "digit") { canReuse = false; break; }
            }
            if (canReuse) {
                for (let i = 0; i < val.length; i++) {
                    const ch = val[i];
                    const node = children[i];
                    if (node.textContent !== ch) {
                        node.textContent = ch;
                    }
                }
                return;
            }
        }

        el.replaceChildren();
        for (const ch of val) {
            if (ch === ":") {
                const c = document.createElement("span");
                c.className = "t-colon";
                c.textContent = ":";
                el.appendChild(c);
            } else if (/\d/.test(ch)) {
                const d = document.createElement("span");
                d.className = "digit";
                d.textContent = ch;
                el.appendChild(d);
            } else {
                el.appendChild(document.createTextNode(ch));
            }
        }
    }

    function dayPercent(now) {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const pct = Math.round(((now.getTime() - start) / 86400000) * 100);
        return Math.min(100, Math.max(0, pct));
    }

    function paintDayProgress(now) {
        const bar = document.getElementById("day-progress");
        if (!bar) return;
        if (cfg.miniDayProgress !== true) {
            if (!bar.hidden) bar.hidden = true;
            return;
        }
        const pct = dayPercent(now);
        if (bar.hidden) bar.hidden = false;
        if (bar.dataset.lastPct !== String(pct)) {
            bar.dataset.lastPct = String(pct);
            bar.style.setProperty("--day-pct", String(pct));
            bar.setAttribute("aria-valuenow", String(pct));
            const label = window.ccI18n
                ? window.ccI18n.t("mini.dayProgress.tip", { pct })
                : pct + "%";
            bar.setAttribute("aria-label", label);
            if (typeof isElementHovered === "function" && isElementHovered(bar)) {
                const tickerTextEl = document.getElementById("ticker-text");
                const shell = document.getElementById("shell");
                if (tickerTextEl && shell && shell.classList.contains("has-action-ticker")) {
                    tickerTextEl.textContent = label;
                }
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    // WINDOW SIZING — The bar is as wide as its text. Zoom
    // scales that box; the window follows content × zoom.
    // Height stays on the layout (inline / stacked), so a
    // face change grows the width and leaves the silhouette.
    // ═══════════════════════════════════════════════════════

    function getEffectiveLayout() {
        if (cfg.miniLayout === "stacked" || cfg.miniLayout === "inline") {
            return cfg.miniLayout;
        }
        const d = parseInt(cfg.miniDesign, 10) || 1;
        return (d <= 6 || d === 16) ? "stacked" : "inline";
    }

    // Discrete zoom stops for the mini clock (slider index → factor).
    const ZOOM_STEPS = [0.5, 1, 2, 4];

    function zoomFactor() {
        const z = cfg.miniZoom ?? 1;
        return Number.isFinite(z) && z > 0 ? z : 1;
    }

    // "default" / empty keeps the skin's curated face. An explicit bold
    // or italic forces that style; leaving them unset keeps the skin's.
    function applyFace(shell, slot, family, bold, italic) {
        const fontVar = slot === "date" ? "--mini-date-font" : "--mini-time-font";
        const weightVar = slot === "date" ? "--mini-date-weight" : "--mini-time-weight";
        const styleVar = slot === "date" ? "--mini-date-style" : "--mini-time-style";
        if (family && family !== "default") {
            shell.style.setProperty(fontVar, `"${family}", sans-serif`);
        } else {
            shell.style.removeProperty(fontVar);
        }
        if (bold === true) shell.style.setProperty(weightVar, "700");
        else if (bold === false) shell.style.setProperty(weightVar, "400");
        else shell.style.removeProperty(weightVar);
        if (italic === true) shell.style.setProperty(styleVar, "italic");
        else if (italic === false) shell.style.setProperty(styleVar, "normal");
        else shell.style.removeProperty(styleVar);
    }

    let isHovered = false;
    let isTipVisible = false;
    let lastAppliedWidth = 0;
    let lastAppliedHeight = 0;

    function measureBaseSize() {
        const shell = document.getElementById("shell");
        if (!shell) return { w: 280, h: 36 };
        const zoom = zoomFactor();
        const rect = shell.getBoundingClientRect();
        // rect is post-transform. scrollWidth is the unscaled content,
        // including a date the window is still too narrow to show.
        const borderX = shell.offsetWidth - shell.clientWidth;
        const borderY = shell.offsetHeight - shell.clientHeight;
        const w = Math.ceil(Math.max(shell.scrollWidth + borderX, rect.width / zoom));
        const h = Math.ceil(Math.max(shell.scrollHeight + borderY, rect.height / zoom));
        if (w < 40 || h < 20) return { w: 280, h: 36 };
        return { w, h };
    }

    function getCurrentTargetSize() {
        const zoom = zoomFactor();
        const base = measureBaseSize();
        return {
            width: Math.round(base.w * zoom),
            height: Math.round(base.h * zoom)
        };
    }

    function syncWindowSize(force = false, recenter = false) {
        const target = getCurrentTargetSize();
        const widthDelta = Math.abs(target.width - lastAppliedWidth);
        const heightDelta = Math.abs(target.height - lastAppliedHeight);
        if (force || recenter || widthDelta > 1 || heightDelta > 1) {
            lastAppliedWidth = target.width;
            lastAppliedHeight = target.height;
            target.recenter = recenter;
            if (window.cc && window.cc.setWindowSize) window.cc.setWindowSize(target);
        }
    }

    // Content width changes (face, seconds, AM/PM, collapsed date) without
    // a settings round-trip. Measuring after the frame avoids a 0px box.
    const shellForMeasure = document.getElementById("shell");
    if (shellForMeasure && typeof ResizeObserver !== "undefined") {
        let measureQueued = false;
        const observer = new ResizeObserver(() => {
            if (measureQueued) return;
            measureQueued = true;
            requestAnimationFrame(() => {
                measureQueued = false;
                syncWindowSize();
            });
        });
        observer.observe(shellForMeasure);
    }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => syncWindowSize());
    }

    let lastDesign = null;
    let lastLayout = null;
    let lastCollapse = null;
    let lastZoom = null;
    function applySettings(s) {
        const designChanged = s.miniDesign !== lastDesign;
        const layoutChanged = s.miniLayout !== lastLayout;
        const collapseChanged = s.miniCollapseDate !== lastCollapse;
        const zoomChanged = lastZoom !== null && s.miniZoom !== lastZoom && s.miniZoom !== undefined;
        lastDesign = s.miniDesign;
        lastLayout = s.miniLayout;
        lastCollapse = s.miniCollapseDate;
        lastZoom = s.miniZoom;

        const updatePrefsChanged = cfg.autoUpdate !== s.autoUpdate || cfg.windowMode !== s.windowMode
            || cfg.skippedUpdateVersion !== s.skippedUpdateVersion;
        cfg = s;
        if (updatePrefsChanged) syncMiniUpdate();
        if (s.showWidgetHints === false && typeof hideActionTicker === "function") hideActionTicker();
        calNotes = s.calendarNotes || {};
        window.CCTint.apply(s.theme);
        window.CCTint.applyUiScale?.(s.uiScale);

        window.ccI18n.setLang(s.language || "auto");
        window.ccI18n.apply(document);
        window.cc.setWindowTitle("windowTitle.mini");

        const shell = document.getElementById("shell");
        if (shell) {
            const activeDesign = Math.min(20, Math.max(1, parseInt(s.miniDesign, 10) || 1));
            let activeLayout = s.miniLayout || ((activeDesign <= 6 || activeDesign === 16) ? "stacked" : "inline");
            // Collapse Date hides the second row, so 2 rows is not a real choice.
            if (s.miniCollapseDate === true && activeLayout === "stacked") {
                activeLayout = "inline";
                if (window.cc && window.cc.saveSettings && s.miniLayout !== "inline") {
                    window.cc.saveSettings({ miniLayout: "inline" });
                }
            }
            shell.dataset.design = String(activeDesign);
            shell.dataset.layout = activeLayout;
            shell.classList.toggle("collapse-date", s.miniCollapseDate === true);
            shell.style.setProperty("--bg-op", s.miniBgOpacity ?? 1.0);
            shell.style.setProperty("--fg-op", s.miniOpacity ?? 1.0);
            shell.style.setProperty("--mini-zoom", String(zoomFactor()));

            applyFace(shell, "time", s.miniCustomFont, s.miniFontBold, s.miniFontItalic);
            applyFace(shell, "date", s.miniDateFont, s.miniDateFontBold, s.miniDateFontItalic);
        }

        // Reduced-effects toggle: remove motion and the backdrop blur via CSS.
        document.body.classList.toggle("no-animations", s.miniNoAnimations === true);

        // Click-through: the backend sets the OS-level ignore-cursor flag;
        // the body class gives a subtle visual cue (slight dim) that the
        // clock no longer responds to the mouse.
        document.body.classList.toggle("click-through", s.miniClickThrough === true);

        // Master audio mute (tray toggle): gate chimes and ambient gain.
        if (window.audioEngine) window.audioEngine.setMuted(s.audioMuted === true);

        updateClock();
        updateDriftIndicator();
        resetAutoFadeTimer();

        // Resize window to match the skin height/width when design, layout or collapse setting changes
        if (designChanged || layoutChanged || collapseChanged || zoomChanged || lastAppliedWidth === 0) {
            // Zoom changes re-anchor the window to its visual center (see
            // set_window_size); design/collapse swaps keep the top-left anchor.
            syncWindowSize(true, zoomChanged);
        }
        setupMiniAutoCycle();
        syncMiniClock();
    }

    // ═══════════════════════════════════════════════════════
    // HOVER TOOLTIP — today's note + upcoming count (Separate Native Window)
    // ═══════════════════════════════════════════════════════
    const timeBlock = document.querySelector(".time-block");
    const shellEl = document.getElementById("shell");
    let tipTimer = null;
    let tipHideTimer = null;
    let isTimeBlockHovered = false;
    let isTipHovered = false;

    function updateDriftIndicator() {
        const shell = document.getElementById("shell");
        if (!shell) return;
        const drift = cfg ? cfg.clockDriftMs : null;
        const hasDrift = drift != null && Math.abs(drift) > 60000;
        shell.classList.toggle("has-drift", hasDrift);
    }

    if (window.cc && window.cc.onClockAccuracy) {
        window.cc.onClockAccuracy((payload) => {
            if (!payload || !cfg) return;
            if (payload.driftMs !== undefined) {
                cfg.clockDriftMs = payload.driftMs;
                cfg.clockCheckedAt = payload.checkedAt;
                updateDriftIndicator();
                if (isTipVisible) openTip();
            }
        });
    }

    function buildTipPayload() {
        const now = new Date();
        const locale = window.ccI18n ? window.ccI18n.intlLocale() : undefined;
        let dateStr = now.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        dateStr = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);

        const todayKey = isoNow();
        const note = (calNotes[todayKey] || "").trim();
        const upcoming = countUpcoming();
        const drift = cfg ? cfg.clockDriftMs : null;

        let alarmData = null;
        if (activeAlarmNotice) {
            alarmData = {
                alarmId: activeAlarmNotice.alarmId,
                label: activeAlarmNotice.label,
                message: activeAlarmNotice.message,
                snoozeMinutes: activeAlarmNotice.snoozeMinutes || 10,
                icon: activeAlarmNotice.icon || "bell",
            };
        }

        let updateVer = null;
        if (availableUpdateVersion) {
            updateVer = availableUpdateVersion;
        }

        const isBottomHalf = (window.screenY || 0) > ((window.screen && window.screen.availHeight) || 1080) / 2;
        const initialPlacement = isBottomHalf ? "above" : "below";

        return {
            dateStr,
            note,
            upcoming,
            driftMs: drift,
            alarm: alarmData,
            updateVersion: updateVer,
            design: cfg ? (cfg.miniDesign || cfg.dialDesign || "1") : "1",
            theme: cfg ? cfg.theme : "cyan",
            language: cfg ? cfg.language : "auto",
            uiScale: cfg ? cfg.uiScale : 1,
            placement: initialPlacement
        };
    }

    async function openTip({ alarm = false } = {}) {
        if (!alarm && (isDragging || isPointerDown || popupMenuOpen ||
            document.body.classList.contains("click-through"))) return;
        const payload = buildTipPayload();
        isTipVisible = true;
        if (window.cc && window.cc.openMiniTip) {
            try {
                if (!await window.cc.openMiniTip(payload)) isTipVisible = false;
            } catch (err) {
                isTipVisible = false;
                console.error("Failed to open mini tip:", err);
            }
        }
    }

    function hideTipNow() {
        // Keep the tip visible while an alarm or an update notice is pending.
        if (activeAlarmNotice) return;
        if (availableUpdateVersion) return;
        clearTimeout(tipTimer);
        clearTimeout(tipHideTimer);
        tipTimer = null;
        tipHideTimer = null;
        isTipVisible = false;
        if (window.cc && window.cc.hideMiniTip) {
            window.cc.hideMiniTip().catch(() => {});
        }
    }

    function clearMiniAlarmNotice() {
        activeAlarmNotice = null;
        if (window.audioEngine && window.audioEngine.stopAlarmAlert) {
            window.audioEngine.stopAlarmAlert();
        }
        if (availableUpdateVersion) {
            openTip();
            return;
        }
        hideTipNow();
    }

    async function dismissMiniAlarm() {
        const id = activeAlarmNotice?.alarmId;
        clearMiniAlarmNotice();
        if (!id || !window.cc?.dismissAlarm) return;
        try {
            await window.cc.dismissAlarm(id);
        } catch (err) {
            console.error(err);
        }
    }

    async function showMiniAlarm(payload) {
        activeAlarmNotice = payload || {};
        openTip({ alarm: true });
    }

    const controlsEl = document.querySelector(".controls");

    function isElementHovered(el) {
        if (!el || !(el instanceof Element)) return false;
        try {
            return el.matches(":hover");
        } catch (_) {
            return false;
        }
    }

    function isClockAreaElement(el) {
        if (!el || !(el instanceof Element)) return false;
        if (el.closest(".controls")) return false;
        return !!(el.closest(".time-block") || el.closest("#day-progress") || el.closest(".mini-shell"));
    }

    function scheduleTipHide(delay = 350) {
        clearTimeout(tipHideTimer);
        tipHideTimer = setTimeout(() => {
            tipHideTimer = null;
            if (!isTipVisible) return;
            if (isTimeBlockHovered || isTipHovered) return;
            hideTipNow();
            collapseDate();
        }, delay);
    }

    if (window.cc && window.cc.onTipHovered) {
        window.cc.onTipHovered((hovered) => {
            isTipHovered = !!hovered;
            if (isTipHovered) {
                clearTimeout(tipHideTimer);
                tipHideTimer = null;
            } else if (!isTimeBlockHovered) {
                scheduleTipHide(350);
            }
        });
    }

    function expandDate() {
        if (isHovered) return;
        isHovered = true;
        shellEl.classList.add("is-expanded");
        if (cfg && cfg.miniCollapseDate) {
            syncWindowSize();
        }
    }

    function collapseDate() {
        if (!isHovered) return;
        isHovered = false;
        shellEl.classList.remove("is-expanded");
        if (cfg && cfg.miniCollapseDate) {
            syncWindowSize();
        }
    }

    let isDragging = false;
    let isPointerDown = false;
    let lastDragEndTime = 0;

    window.addEventListener("mousedown", (e) => {
        if (e.button === 0) {
            isPointerDown = true;
            clearTimeout(tipTimer);
            tipTimer = null;
        }
    });

    window.addEventListener("mouseup", () => {
        isPointerDown = false;
        if (isDragging) {
            isDragging = false;
            lastDragEndTime = Date.now();
        }
    });

    function onClockAreaEnter(e) {
        if (isDragging || isPointerDown || popupMenuOpen || Date.now() - lastDragEndTime < 1000) return;
        // Click-through mode: the OS never delivers mouse events, so skip
        // the tooltip pipeline (no timers, no resize churn) entirely.
        if (document.body.classList.contains("click-through")) return;
        if (e && e.target && e.target.closest && e.target.closest(".controls")) return;
        isTimeBlockHovered = true;
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        expandDate();

        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => {
            if (isDragging || isPointerDown || popupMenuOpen || Date.now() - lastDragEndTime < 1000) return;
            openTip();
            const dp = document.getElementById("day-progress");
            if (dp && isElementHovered(dp)) {
                showDayProgressTicker();
            }
        }, 750);
    }

    function onClockAreaLeave(e) {
        if (e && e.relatedTarget && isClockAreaElement(e.relatedTarget)) {
            return;
        }
        isTimeBlockHovered = false;
        clearTimeout(tipTimer);
        tipTimer = null;
        if (!isTipVisible) {
            collapseDate();
        } else {
            scheduleTipHide(250);
        }
    }

    timeBlock.addEventListener("mouseenter", (e) => {
        hideActionTicker();
        onClockAreaEnter(e);
    });
    timeBlock.addEventListener("mouseleave", onClockAreaLeave);

    const dayProgressEl = document.getElementById("day-progress");
    if (dayProgressEl) {
        dayProgressEl.addEventListener("mouseenter", (e) => {
            onClockAreaEnter(e);
            showDayProgressTicker();
        });
        dayProgressEl.addEventListener("mouseleave", (e) => {
            if (isElementHovered(dayProgressEl)) return;
            hideActionTicker();
            onClockAreaLeave(e);
        });
    }

    // Status dot also triggers date expand
    const statusDot = document.querySelector(".status-dot");
    if (statusDot) {
        statusDot.addEventListener("mouseenter", () => {
            if (!isDragging) expandDate();
        });
    }

    // Controls (buttons): DO NOT expand date. If already expanded, collapse it so buttons stay rock solid!
    if (controlsEl) {
        controlsEl.addEventListener("mouseenter", () => {
            isTimeBlockHovered = false;
            isTipHovered = false;
            hideTipNow();
            collapseDate();
        });
        controlsEl.addEventListener("mouseleave", () => {
            hideActionTicker();
        });
    }

    function onPointerExitedWindow(e) {
        if (e && e.relatedTarget && document.contains(e.relatedTarget)) {
            return;
        }
        isTimeBlockHovered = false;
        clearTimeout(tipTimer);
        tipTimer = null;
        miniHovered = false;
        syncMiniMotion();
        if (!isTipVisible) {
            collapseDate();
        } else {
            scheduleTipHide(350);
        }
    }

    document.body.addEventListener("mouseleave", onPointerExitedWindow);
    document.addEventListener("mouseleave", onPointerExitedWindow);
    window.addEventListener("mouseout", (e) => {
        if (!e.relatedTarget && !e.toElement) {
            onPointerExitedWindow(e);
        }
    });
    window.addEventListener("blur", () => {
        miniHovered = false;
        syncMiniMotion();
        if (!isTimeBlockHovered && !isTipHovered) {
            clearTimeout(tipTimer);
            tipTimer = null;
            hideTipNow();
            hideActionTicker();
            collapseDate();
        }
    });

    // Resize the native window only at the outer endpoints. The centered
    // shell reveals its edges locally, without rounding every frame to pixels.
    let reveal;
    let opening = false;
    function revealControls(open) {
        if (reveal && reveal.playState === "running") {
            if (opening !== open) reveal.reverse();
            opening = open;
            return;
        }
        if (shellEl.classList.contains("controls-open") === open) return;
        if (open) {
            shellEl.classList.add("controls-open");
            syncWindowSize(true, true);
        }
        opening = open;
        const radius = getComputedStyle(shellEl).borderRadius;
        const instant = document.body.classList.contains("no-animations") ||
            matchMedia("(prefers-reduced-motion: reduce)").matches;
        reveal = shellEl.animate([
            { clipPath: `inset(0 28px round ${radius})` },
            { clipPath: `inset(0 0 round ${radius})` }
        ], { duration: instant ? 1 : 200, easing: "ease-in-out", direction: open ? "normal" : "reverse" });
        reveal.onfinish = () => {
            if (!opening) {
                shellEl.classList.remove("controls-open");
                syncWindowSize(true, true);
            }
        };
    }

    shellEl.addEventListener("focusin", () => revealControls(true));
    shellEl.addEventListener("focusout", () => requestAnimationFrame(() => {
        if (!shellEl.matches(":hover, :has(.ctl-btn:focus-visible)")) revealControls(false);
    }));
    shellEl.addEventListener("mouseenter", () => {
        revealControls(true);
        miniHovered = true;
        syncMiniMotion();
    });

    shellEl.addEventListener("mouseleave", (e) => {
        miniHovered = false;
        syncMiniMotion();
        if (!shellEl.matches(":has(.ctl-btn:focus-visible)")) revealControls(false);
        onClockAreaLeave(e);
    });

    document.addEventListener("click", (e) => {
        if (!isTipVisible) return;
        if (e.target && e.target.closest(".mini-shell")) return;
        hideTipNow();
        collapseDate();
    });

    // ═══════════════════════════════════════════════════════
    // INITIALIZATION
    // ═══════════════════════════════════════════════════════
    // Decorative CSS animations run while the mini clock is active and
    // pause whenever the backend reports another active window (or none).
    // Clock updates follow the displayed precision and stop while inactive.
    let miniHovered = false;
    let miniAutoCycleTimer = null;
    let miniClockTimer = null;

    function stopMiniClockUpdates() {
        if (miniClockTimer) {
            clearTimeout(miniClockTimer);
            miniClockTimer = null;
        }
    }

    function scheduleMiniClockUpdate() {
        stopMiniClockUpdates();
        if (document.hidden || activeBackendLabel !== "mini") return;

        // Match the update rate to the precision the user chose. Aligning
        // to wall-clock boundaries also avoids timer drift over long runs.
        const showSeconds = (cfg.miniShowSeconds ?? cfg.showSeconds) !== false;
        const cadence = showSeconds ? 1000 : 60000;
        const delay = cadence - (Date.now() % cadence) + 12;
        miniClockTimer = setTimeout(() => {
            miniClockTimer = null;
            updateClock();
            scheduleMiniClockUpdate();
        }, delay);
    }

    function syncMiniClock(updateNow = false) {
        stopMiniClockUpdates();
        if (document.hidden || activeBackendLabel !== "mini") return;
        if (updateNow) updateClock();
        scheduleMiniClockUpdate();
    }

    function setupMiniAutoCycle() {
        if (miniAutoCycleTimer) {
            clearInterval(miniAutoCycleTimer);
            miniAutoCycleTimer = null;
        }
        if (!cfg || !cfg.miniAutoCycle) return;
        if (document.hidden || activeBackendLabel !== "mini") return;
        const mins = Math.max(1, parseInt(cfg.miniAutoCycleInterval, 10) || 15);
        const ms = mins * 60 * 1000;
        miniAutoCycleTimer = setInterval(() => {
            if (document.hidden || activeBackendLabel !== "mini") return;
            const cur = Math.min(20, Math.max(1, parseInt(cfg.miniDesign, 10) || 1));
            let next;
            if (cfg.miniAutoCycleMode === "random") {
                const others = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].filter((n) => n !== cur);
                next = others[Math.floor(Math.random() * others.length)];
            } else {
                next = (cur % 20) + 1;
            }
            cfg.miniDesign = next;
            window.cc.saveSettings({ miniDesign: next });
        }, ms);
    }

    function syncMiniMotion() {
        const shouldPause =
            document.hidden || activeBackendLabel !== "mini";
        document.body.classList.toggle("mini-paused", shouldPause);
        if (!shouldPause) {
            setupMiniAutoCycle();
        } else if (miniAutoCycleTimer) {
            clearInterval(miniAutoCycleTimer);
            miniAutoCycleTimer = null;
        }
    }
    // The Rust backend is the only reliable source of truth for which
    // window is on screen (WebView2 keeps reporting hidden windows as
    // focused — see the main window's cc:active-window notes).
    let activeBackendLabel = null;
    if (window.cc.onMiniLocate) {
        window.cc.onMiniLocate(() => {
            const shell = document.getElementById("shell");
            if (!shell) return;
            shell.classList.remove("locate-flash");
            void shell.offsetWidth;
            shell.classList.add("locate-flash");
            setTimeout(() => shell.classList.remove("locate-flash"), 1200);
        });
    }

    window.cc.onActiveWindow((label) => {
        activeBackendLabel = label;
        syncMiniMotion();
        syncMiniClock(true);
    });

    function syncMiniWindowActivity() {
        syncMiniMotion();
        syncMiniClock(true);
    }
    document.addEventListener("visibilitychange", syncMiniWindowActivity);
    window.addEventListener("focus", syncMiniWindowActivity);
    window.addEventListener("blur", syncMiniWindowActivity);

    window.cc.onInit(async (s) => {
        applySettings(s);
        if (window.cc && window.cc.getActiveWindow) {
            try {
                const activeWin = await window.cc.getActiveWindow();
                if (activeWin && activeWin !== "none") {
                    activeBackendLabel = activeWin;
                }
            } catch (e) {
                console.error("getActiveWindow failed in mini:", e);
            }
        }
        syncMiniMotion();
        syncMiniClock(true);
    });

    window.cc.onSettingsUpdated((s) => applySettings(s));

    window.cc.onAlarmChime((p) => {
        if (p.silent) return;
        if (p.type === "custom") {
            showMiniAlarm(p);
            if (window.audioEngine && window.audioEngine.playAlarmAlert) {
                window.audioEngine.playAlarmAlert(p);
            }
            // Mirrors the main window: per-alarm choice first, then the
            // read-aloud toggle in the voice settings section.
            const mode = p.voiceRead || "default";
            const wantVoice = mode === "on"
                ? true
                : mode === "off"
                    ? false
                    : !!(cfg.voiceAnnouncer && cfg.voiceAnnouncer.readAlarms);
            if (wantVoice && window.VoiceAnnouncer) window.VoiceAnnouncer.announceAlarm(cfg, p);
            return;
        }
        const vol = p.volume != null ? p.volume : (cfg.chimeVolume ?? cfg.alarmVolume ?? 0.75);
        if (window.audioEngine.muted || p.audioMuted) return;
        if (p.customPath) window.audioEngine.playFile(p.customPath, { loop: false, volume: vol });
        else window.audioEngine.chime(p.sound || "chime-digital", vol);
    });

    if (window.cc.onAlarmDismissed) {
        window.cc.onAlarmDismissed((p) => {
            if (p?.alarmId && activeAlarmNotice?.alarmId === p.alarmId) clearMiniAlarmNotice();
        });
    }
    if (window.cc.onAlarmSnoozed) {
        window.cc.onAlarmSnoozed((p) => {
            if (p?.alarmId && activeAlarmNotice?.alarmId === p.alarmId) clearMiniAlarmNotice();
        });
    }

    if (window.cc && window.cc.onVoiceAnnounceTime) {
        window.cc.onVoiceAnnounceTime((p) => {
            if (window.VoiceAnnouncer) {
                window.VoiceAnnouncer.announce(cfg, p.hour, p.minute, { occurrence: p.occurrence });
            }
        });
    }

    // ═══════════════════════════════════════════════════════
    // ACTION TICKER (Inline Button Tooltips)
    // ═══════════════════════════════════════════════════════
    const tickerText = document.getElementById("ticker-text");

    function showActionTicker(actionKey) {
        if (cfg.showWidgetHints === false) return;
        if (!shellEl || !tickerText) return;
        tickerText.textContent = window.ccI18n ? window.ccI18n.t(actionKey) : actionKey;
        shellEl.classList.add("has-action-ticker");
    }

    function hideActionTicker() {
        if (!shellEl) return;
        shellEl.classList.remove("has-action-ticker");
    }


    function showDayProgressTicker() {
        if (cfg.showWidgetHints === false || cfg.miniDayProgress !== true) return;
        if (!shellEl || !tickerText) return;
        const pct = dayPercent(new Date());
        tickerText.textContent = window.ccI18n
            ? window.ccI18n.t("mini.dayProgress.tip", { pct })
            : pct + "%";
        shellEl.classList.add("has-action-ticker");
    }



    // ═══════════════════════════════════════════════════════
    // BUTTON HANDLERS
    // ═══════════════════════════════════════════════════════
    const btnFull = document.getElementById("btn-full");

    if (btnFull) {
        btnFull.addEventListener("click", () => window.cc.goFull());
        btnFull.addEventListener("mouseenter", () => {
            showActionTicker("mini.action.full");
        });
        btnFull.addEventListener("mouseleave", hideActionTicker);
    }

    // More button: same three-dot control the floating widgets carry. It opens
    // the shared mini context menu (the one right click already uses), anchored
    // under the button, and toggles closed on a second click.
    const btnMore = document.getElementById("btn-more");

    if (btnMore) {
        btnMore.addEventListener("pointerdown", () => armMenuToggle());
        btnMore.addEventListener("click", (e) => {
            e.stopPropagation();
            btnMore.blur();
            const rect = btnMore.getBoundingClientRect();
            openContextMenuAt(
                Math.round(rect.left + rect.width / 2),
                Math.round(rect.bottom + 4)
            );
        });
        btnMore.addEventListener("mouseenter", () => {
            showActionTicker("mini.action.menu");
        });
        btnMore.addEventListener("mouseleave", hideActionTicker);
    }

    // ═══════════════════════════════════════════════════════
    // CONTEXT MENU
    // ═══════════════════════════════════════════════════════
    const shell = document.getElementById("shell");
    let popupMenuOpen = false;
    let blockMenuOpen = false;
    let ignoreNextMenuClosed = false;
    let menuPointerAt = 0;
    let menuClosedAt = 0;

    if (window.cc && window.cc.onMenuClosed) {
        window.cc.onMenuClosed(() => {
            popupMenuOpen = false;
            menuClosedAt = Date.now();
            if (ignoreNextMenuClosed) {
                ignoreNextMenuClosed = false;
                return;
            }
            if (Date.now() - menuPointerAt < 400) blockMenuOpen = true;
        });
    }

    function armMenuToggle() {
        menuPointerAt = Date.now();
        if (popupMenuOpen || Date.now() - menuClosedAt < 80) blockMenuOpen = true;
    }

    async function openOrToggleMenu(point) {
        if (!window.cc) return;
        clearTimeout(tipTimer);
        tipTimer = null;
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        isTipVisible = false;
        if (window.cc.hideMiniTip) {
            window.cc.hideMiniTip().catch(() => {});
        }
        if (blockMenuOpen) {
            blockMenuOpen = false;
            popupMenuOpen = false;
            ignoreNextMenuClosed = true;
            setTimeout(() => { ignoreNextMenuClosed = false; }, 450);
            if (window.cc.closeMenuPopup) window.cc.closeMenuPopup().catch(() => {});
            return;
        }
        if (!window.cc.openMiniContextMenu) return;
        const opened = await window.cc.openMiniContextMenu(point);
        popupMenuOpen = opened !== false;
        blockMenuOpen = false;
        if (popupMenuOpen && window.cc.hideMiniTip) {
            window.cc.hideMiniTip().catch(() => {});
        }
        if (!popupMenuOpen) menuClosedAt = Date.now();
    }

    function openContextMenuAt(clientX, clientY, screenX, screenY) {
        clearTimeout(tipTimer);
        tipTimer = null;
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        isTipVisible = false;
        if (window.cc && window.cc.hideMiniTip) {
            window.cc.hideMiniTip().catch(() => {});
        }
        const fallbackX = typeof screenX === "number" ? screenX : (window.screenX || 0) + clientX;
        const fallbackY = typeof screenY === "number" ? screenY : (window.screenY || 0) + clientY;
        const point = (winPos) => ({
            x: clientX,
            y: clientY,
            screenX: (winPos ? winPos[0] : 0) + clientX,
            screenY: (winPos ? winPos[1] : 0) + clientY,
        });
        if (window.cc && window.cc.getWindowPosition) {
            window.cc.getWindowPosition().then((winPos) => openOrToggleMenu(point(winPos))).catch(() => {
                openOrToggleMenu({ x: clientX, y: clientY, screenX: fallbackX, screenY: fallbackY });
            });
        } else {
            openOrToggleMenu({ x: clientX, y: clientY, screenX: fallbackX, screenY: fallbackY });
        }
    }

    shell.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        armMenuToggle();
        openContextMenuAt(e.clientX, e.clientY, e.screenX, e.screenY);
    });

    // Shift+F10 / Menu key opens the same context menu for the focused element.
    document.addEventListener("keydown", (e) => {
        if (!window.ccContextMenuKey || !window.ccContextMenuKey.isContextMenuKey(e)) return;
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        blockMenuOpen = false;
        const point = window.ccContextMenuKey.anchorPoint(document.activeElement);
        openContextMenuAt(point.x, point.y);
    });

    // ═══════════════════════════════════════════════════════
    // DRAG — native Tauri only
    // ═══════════════════════════════════════════════════════
    shell.addEventListener("mousedown", (e) => {
        if (e.button === 2) {
            armMenuToggle();
            return;
        }
        window.cc.closeMenuPopup().catch(() => {});
        if (e.target.closest(".controls")) return;
        if (e.button !== 0) return;

        // Immediately cancel and dismiss the hover popup if visible/pending.
        isPointerDown = true;
        isDragging = true;
        clearTimeout(tipTimer);
        tipTimer = null;
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        isTimeBlockHovered = false;
        isTipVisible = false;
        if (window.cc && window.cc.hideMiniTip) {
            window.cc.hideMiniTip().catch(() => {});
        }
        hideActionTicker();
        collapseDate();
        syncWindowSize();

        if (cfg.miniPositionLocked === true) {
            isDragging = false;
            return;
        }
        e.preventDefault();
        document.body.classList.add("is-dragging");
        window.cc.startDragging()
            .then(() => {
                isDragging = false;
                isPointerDown = false;
                lastDragEndTime = Date.now();
                document.body.classList.remove("is-dragging");
            })
            .catch(() => {
                isDragging = false;
                isPointerDown = false;
                lastDragEndTime = Date.now();
                document.body.classList.remove("is-dragging");
            });
    });

    // ═══════════════════════════════════════════════════════
    // INACTIVITY AUTO-FADE
    // ═══════════════════════════════════════════════════════
    let autoFadeTimer = null;
    let isMouseOverMini = false;

    function resetAutoFadeTimer() {
        clearTimeout(autoFadeTimer);
        const sh = document.getElementById("shell");
        if (sh) sh.classList.remove("mini-auto-faded");

        const setting = cfg.miniAutoFade;
        if (!setting || setting === "off") return;

        const parts = setting.split("_");
        const targetOp = Math.max(0.1, Math.min(1.0, (parseInt(parts[0], 10) || 30) / 100));
        const delayMs = Math.max(1000, (parseInt(parts[1], 10) || 5) * 1000);

        if (sh) {
            sh.style.setProperty("--auto-fade-op", String(targetOp));
        }

        if (!isMouseOverMini) {
            autoFadeTimer = setTimeout(() => {
                if (!isMouseOverMini) {
                    const el = document.getElementById("shell");
                    if (el) el.classList.add("mini-auto-faded");
                }
            }, delayMs);
        }
    }

    document.addEventListener("mouseenter", () => {
        isMouseOverMini = true;
        clearTimeout(autoFadeTimer);
        const sh = document.getElementById("shell");
        if (sh) sh.classList.remove("mini-auto-faded");
    });

    document.addEventListener("mousemove", () => {
        if (!isMouseOverMini) {
            isMouseOverMini = true;
        }
        clearTimeout(autoFadeTimer);
        const sh = document.getElementById("shell");
        if (sh) sh.classList.remove("mini-auto-faded");
    });

    document.addEventListener("mouseleave", () => {
        isMouseOverMini = false;
        resetAutoFadeTimer();
    });

    // ═══════════════════════════════════════════════════════
    // UPDATE NOTIFICATIONS
    // ═══════════════════════════════════════════════════════

    function syncMiniUpdate() {
        const status = miniUpdateStatus;
        const version = status && !status.dismissed && cfg.windowMode === "mini"
            && (status.state === "downloaded" || (status.state === "available" && cfg.autoUpdate === true))
            && !window.ccUpdates.isSkipped(status.version, cfg.skippedUpdateVersion)
            ? status.version : null;
        if (version === availableUpdateVersion) return;
        availableUpdateVersion = version;
        if (version || activeAlarmNotice) void openTip({ alarm: Boolean(activeAlarmNotice) });
        else hideTipNow();
    }

    if (window.cc && window.cc.onUpdateStatus) {
        let receivedStatus = false;
        window.cc.onUpdateStatus((payload) => {
            receivedStatus = true;
            miniUpdateStatus = payload;
            syncMiniUpdate();
        }).then(async () => {
            const status = await window.cc.getUpdateStatus();
            if (receivedStatus) return;
            miniUpdateStatus = status;
            syncMiniUpdate();
        }).catch(console.error);
    }

    // Safety clamp: ensure mini window starts safely within monitor work area
    if (window.cc && window.cc.clampToMonitors) {
        window.cc.clampToMonitors().catch(() => {});
    }
