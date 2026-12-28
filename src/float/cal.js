/* ═══════════════════════════════════════════════════════════
   CyberClock — Floating Calendar Window Logic
   CyberGems © 2026
═══════════════════════════════════════════════════════════ */
(function () {
    "use strict";

    let cfg = {};
    let calNotes = {};
    let isAot = false;
    let showWeeks = false;

    const now = new Date();
    let viewYear = now.getFullYear();
    let viewMonth = now.getMonth();
    let pickerYear = viewYear;

    const shell = document.getElementById("cal-shell");
    const titleEl = document.getElementById("cal-title");
    const weekdaysEl = document.getElementById("cal-weekdays");
    const gridEl = document.getElementById("cal-grid");

    const popoverEl = document.getElementById("cal-picker-popover");
    const pickerYearVal = document.getElementById("picker-year-val");
    const pickerGrid = document.getElementById("picker-months-grid");
    const btnPickerPrevYear = document.getElementById("btn-picker-prev-year");
    const btnPickerNextYear = document.getElementById("btn-picker-next-year");
    const btnMenu = document.getElementById("btn-cal-menu");

    let currentSkinId = 1;
    let isAutoRotate = false;

    function isoKey(y, m, d) {
        return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }

    function isoWeek(date) {
        const t = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
        const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
        return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
    }

    function rowHasToday(monday) {
        const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate());
        const end = new Date(start);
        end.setDate(start.getDate() + 7);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        return today >= start && today < end;
    }

    function currentOpacity() {
        return cfg.floatCalOpacity ?? cfg.miniOpacity ?? 1.0;
    }

    function applyOpacity(op) {
        if (shell) shell.style.setProperty("--cal-opacity", op);
    }

    // Preserve title and drag room around the two larger window actions.
    const BASE_CAL_W = 286 + 2 * (28 - 22);
    const BASE_CAL_H = 268;

    function currentZoom() {
        const z = cfg.floatCalZoom;
        if (typeof z === "number" && Number.isFinite(z) && z > 0) return z;
        return 1.0;
    }

    let appliedSize = "";

    function applyZoom(zoom, persist = false) {
        if (!Number.isFinite(zoom) || zoom <= 0) return;
        const w = Math.round(BASE_CAL_W * zoom);
        const h = Math.round(BASE_CAL_H * zoom);

        if (shell) {
            shell.style.zoom = String(zoom);
        }

        const size = `${w}x${h}`;
        if (size !== appliedSize && window.cc && window.cc.setWindowSize) {
            appliedSize = size;
            window.cc.setWindowSize({ width: w, height: h, recenter: true });
        }

        if (persist && window.cc && window.cc.saveSettings) {
            window.cc.saveSettings({ floatCalZoom: zoom });
        }
    }

    function getDailySkinId(date = new Date()) {
        const start = new Date(date.getFullYear(), 0, 0);
        const diff = date - start;
        const oneDay = 1000 * 60 * 60 * 24;
        const dayOfYear = Math.floor(diff / oneDay);
        return ((dayOfYear - 1) % 10) + 1; // 1 to 10
    }

    function selectCalSkin(id, save = true) {
        const numId = parseInt(id, 10);
        if (!numId || numId < 1 || numId > 10) return;
        currentSkinId = numId;
        if (shell) {
            shell.dataset.skin = String(numId);
        }
        if (save) {
            if (isAutoRotate) {
                isAutoRotate = false;
                try {
                    localStorage.setItem("cc_float_cal_auto_rotate", "0");
                } catch (_) {}
                if (window.cc && window.cc.saveSettings) {
                    window.cc.saveSettings({ floatCalAutoRotate: false });
                }
            }
            try {
                localStorage.setItem("cc_float_cal_design", String(numId));
            } catch (_) {}
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalDesign: numId });
            }
        }
    }

    function setAutoRotate(enabled, save = true) {
        isAutoRotate = !!enabled;
        if (isAutoRotate) {
            const dailyId = getDailySkinId();
            selectCalSkin(dailyId, false);
        } else {
            selectCalSkin(currentSkinId, false);
        }
        if (save) {
            try {
                localStorage.setItem("cc_float_cal_auto_rotate", isAutoRotate ? "1" : "0");
            } catch (_) {}
            if (window.cc && window.cc.saveSettings) {
                window.cc.saveSettings({ floatCalAutoRotate: isAutoRotate });
            }
        }
    }

    function applySettings(s) {
        if (!s) return;
        cfg = s;
        document.body.classList.toggle("click-through", window.cc.ownClickThrough(cfg));
        calNotes = cfg.calendarNotes || {};

        if (cfg.theme && window.CCTint) {
            window.CCTint.apply(cfg.theme);
            window.CCTint.applyUiScale?.(cfg.uiScale);
        }
        if (window.ccI18n) {
            window.ccI18n.setLang(cfg.language || "auto");
            window.ccI18n.apply(document);
            window.cc.setWindowTitle("float.calTitle");
        }

        if (typeof cfg.floatCalAutoRotate === "boolean") {
            isAutoRotate = cfg.floatCalAutoRotate;
        } else {
            try {
                isAutoRotate = localStorage.getItem("cc_float_cal_auto_rotate") === "1";
            } catch (_) {}
        }

        if (isAutoRotate) {
            selectCalSkin(getDailySkinId(), false);
        } else if (cfg.floatCalDesign) {
            selectCalSkin(cfg.floatCalDesign, false);
        } else {
            try {
                const saved = parseInt(localStorage.getItem("cc_float_cal_design"), 10);
                if (saved >= 1 && saved <= 10) {
                    selectCalSkin(saved, false);
                }
            } catch (_) {}
        }

        applyOpacity(currentOpacity());
        applyZoom(currentZoom(), false);
        showWeeks = cfg.floatCalShowWeeks === true;
        renderCalendar();

        if (window.ccIcons && window.ccIcons.replaceIcons) {
            window.ccIcons.replaceIcons(document);
        } else if (window.ccIcons && window.ccIcons.inject) {
            window.ccIcons.inject(document);
        }
    }

    function renderCalendar() {
        const months = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => window.ccDates.monthLongLower(m));
        // The calendar grid is Monday-first while weekdayShortLowerDot takes Date.getDay() (0 = Sunday).
        const days = [1, 2, 3, 4, 5, 6, 0].map((d) => window.ccDates.weekdayShortLowerDot(d));

        // Title
        if (titleEl) {
            titleEl.textContent = `${months[viewMonth]} ${viewYear}`;
        }

        // Weekdays Header
        if (weekdaysEl) {
            const labels = days
                .map((d, i) => `<span class="${i >= 5 ? "cal-we" : ""}">${d}</span>`)
                .join("");
            if (showWeeks) {
                const col = window.ccI18n ? window.ccI18n.t("float.weekCol") : "W";
                const tip = window.ccI18n ? window.ccI18n.t("calendar.stat.week") : "Week";
                weekdaysEl.innerHTML = `<span class="cal-week-hd" data-tooltip="${tip}" data-tooltip-dir="bottom" data-tooltip-align="left">${col}</span>${labels}`;
            } else {
                weekdaysEl.innerHTML = labels;
            }
        }

        // Calendar Days Grid
        if (!gridEl) return;
        const activeCell = document.activeElement?.closest?.(".cal-day-cell");
        const hadGridFocus = Boolean(activeCell && gridEl.contains(activeCell));
        const focusedKey = hadGridFocus ? activeCell.dataset.date || "" : "";
        gridEl.innerHTML = "";

        const today = new Date();
        const isCurrentMonth = today.getFullYear() === viewYear && today.getMonth() === viewMonth;
        const todayDate = today.getDate();

        // Total days in current month
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        // Day of week for 1st day (0 = Sun, 1 = Mon ... 6 = Sat)
        const firstDayRaw = new Date(viewYear, viewMonth, 1).getDay();
        // Shift to Mon = 0 ... Sun = 6
        const startOffset = (firstDayRaw + 6) % 7;

        // Helper to construct a day cell with crisp text, permanent LED dot and peek tooltip
        function createDayCell(d, key, isOther, isWeekend, isToday, rowIdx, colIdx) {
            const cell = document.createElement("div");
            let cls = "cal-day-cell";
            if (isOther) cls += " cal-other";
            if (isWeekend) cls += " cal-weekend";
            if (isToday) cls += " cal-today";

            const numSpan = document.createElement("span");
            numSpan.className = "cal-day-num";
            numSpan.textContent = String(d);
            cell.appendChild(numSpan);

            const note = calNotes[key];
            if (note && note.trim()) {
                cls += " has-note";
                const dot = document.createElement("span");
                dot.className = "cal-note-dot";
                cell.appendChild(dot);

                cell.setAttribute("data-tooltip", note.trim());
                cell.setAttribute("aria-label", note.trim());
                cell.setAttribute("data-tooltip-dir", rowIdx === 0 ? "bottom" : "top");
                if (colIdx <= 1) {
                    cell.setAttribute("data-tooltip-align", "left");
                } else if (colIdx >= 5) {
                    cell.setAttribute("data-tooltip-align", "right");
                }
            }

            cell.className = cls;
            cell.dataset.date = key;
            cell.tabIndex = -1;
            cell.addEventListener("click", () => {
                document.querySelectorAll(".cal-day-cell.cal-selected").forEach(c => c.classList.remove("cal-selected"));
                cell.classList.add("cal-selected");
            });

            return cell;
        }

        // Previous month overflow days
        const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
        const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
        const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
        for (let i = startOffset - 1; i >= 0; i--) {
            const dayNum = prevMonthDays - i;
            const key = isoKey(prevYear, prevMonth, dayNum);
            const colIdx = (startOffset - 1 - i) % 7;
            const rowIdx = 0;
            const isWeekend = colIdx >= 5;
            gridEl.appendChild(createDayCell(dayNum, key, true, isWeekend, false, rowIdx, colIdx));
        }

        // Current month days
        for (let d = 1; d <= daysInMonth; d++) {
            const dayIndex = startOffset + d - 1;
            const colIdx = dayIndex % 7;
            const rowIdx = Math.floor(dayIndex / 7);
            const isWeekend = colIdx >= 5;
            const isToday = isCurrentMonth && d === todayDate;
            const key = isoKey(viewYear, viewMonth, d);
            gridEl.appendChild(createDayCell(d, key, false, isWeekend, isToday, rowIdx, colIdx));
        }

        // Next month trailing overflow days (pad to 35 or 42 cells for visual balance)
        const totalCellsSoFar = startOffset + daysInMonth;
        const totalRows = totalCellsSoFar > 35 ? 42 : 35;
        const trailingDays = totalRows - totalCellsSoFar;
        const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
        const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
        for (let next = 1; next <= trailingDays; next++) {
            const dayIndex = startOffset + daysInMonth + next - 1;
            const colIdx = dayIndex % 7;
            const rowIdx = Math.floor(dayIndex / 7);
            const isWeekend = colIdx >= 5;
            const key = isoKey(nextYear, nextMonth, next);
            gridEl.appendChild(createDayCell(next, key, true, isWeekend, false, rowIdx, colIdx));
        }

        // Roving tabindex: the grid is a single tab stop (today when it is
        // in view, otherwise the first cell); arrows move within it.
        const dayCells = gridEl.querySelectorAll(".cal-day-cell");
        const tabbableCell = gridEl.querySelector(".cal-day-cell.cal-today") || dayCells[0];
        if (tabbableCell) tabbableCell.tabIndex = 0;
        if (hadGridFocus) {
            const sameDay = focusedKey
                ? gridEl.querySelector(`.cal-day-cell[data-date="${CSS.escape(focusedKey)}"]`)
                : null;
            const focusCell = sameDay || tabbableCell || dayCells[0];
            if (focusCell) {
                focusCell.tabIndex = 0;
                focusCell.focus({ preventScroll: true });
            }
        }

        if (shell) shell.classList.toggle("show-weeks", showWeeks);
        if (!showWeeks) return;

        const rows = totalRows / 7;
        for (let r = rows - 1; r >= 0; r--) {
            const monday = new Date(viewYear, viewMonth, 1 + r * 7 - startOffset);
            const week = isoWeek(monday);
            const cell = document.createElement("div");
            cell.className = "cal-week-num" + (rowHasToday(monday) ? " is-current" : "");
            cell.textContent = String(week);
            const tip = window.ccI18n
                ? window.ccI18n.t("float.weekNumber", { count: week, n: week })
                : `Week ${week}`;
            cell.setAttribute("data-tooltip", tip);
            cell.setAttribute("data-tooltip-dir", r === 0 ? "bottom" : "top");
            cell.setAttribute("data-tooltip-align", "left");
            gridEl.insertBefore(cell, gridEl.children[r * 7] || null);
        }
    }

    // ── Quick Month & Year Picker ────────────────────────────────
    function openPicker() {
        pickerYear = viewYear;
        updatePickerYear();
        renderPickerMonths();
        if (window.ccI18n && popoverEl) window.ccI18n.apply(popoverEl);
        popoverEl.hidden = false;
        closeContextMenu();
    }

    function closePicker() {
        if (popoverEl) popoverEl.hidden = true;
    }

    function togglePicker() {
        if (popoverEl.hidden) openPicker();
        else closePicker();
    }

    function updatePickerYear() {
        if (pickerYearVal) pickerYearVal.textContent = String(pickerYear);
        renderPickerMonths();
    }

    function renderPickerMonths() {
        if (!pickerGrid) return;
        pickerGrid.innerHTML = "";
        const shortMonths = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => window.ccDates.monthShortLower(m));

        shortMonths.forEach((name, idx) => {
            const btn = document.createElement("button");
            btn.className = "picker-month-btn";
            if (pickerYear === viewYear && idx === viewMonth) {
                btn.classList.add("active");
            }
            btn.textContent = name;
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                viewYear = pickerYear;
                viewMonth = idx;
                closePicker();
                renderCalendar();
            });
            pickerGrid.appendChild(btn);
        });
    }

    let suppressTitleClick = false;
    if (titleEl) {
        titleEl.addEventListener("mousedown", (e) => {
            if (e.button !== 0 || cfg.calPositionLocked === true) return;
            const startX = e.screenX;
            const startY = e.screenY;
            suppressTitleClick = false;
            const onMove = (ev) => {
                if (suppressTitleClick) return;
                if (Math.abs(ev.screenX - startX) < 4 && Math.abs(ev.screenY - startY) < 4) return;
                suppressTitleClick = true;
                document.removeEventListener("mousemove", onMove);
                closePicker();
                document.body.classList.add("is-dragging");
                if (window.cc && window.cc.startDragging) {
                    window.cc.startDragging()
                        .then(() => document.body.classList.remove("is-dragging"))
                        .catch(() => document.body.classList.remove("is-dragging"));
                } else {
                    document.body.classList.remove("is-dragging");
                }
            };
            const onUp = () => {
                document.removeEventListener("mousemove", onMove);
                document.removeEventListener("mouseup", onUp);
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
        });
        titleEl.addEventListener("click", (e) => {
            e.stopPropagation();
            if (suppressTitleClick) {
                suppressTitleClick = false;
                return;
            }
            togglePicker();
        });
    }

    if (btnPickerPrevYear) {
        btnPickerPrevYear.addEventListener("click", (e) => {
            e.stopPropagation();
            pickerYear--;
            updatePickerYear();
        });
    }

    if (btnPickerNextYear) {
        btnPickerNextYear.addEventListener("click", (e) => {
            e.stopPropagation();
            pickerYear++;
            updatePickerYear();
        });
    }

    // ── Context Menu (Central Floating Popup) ────────────────────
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

    function menuPointFromClient(clientX, clientY, winPos) {
        const origin = winPos || [0, 0];
        return {
            x: clientX,
            y: clientY,
            screenX: origin[0] + clientX,
            screenY: origin[1] + clientY,
        };
    }

    async function openOrToggleMenu(point) {
        if (!window.cc) return;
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
        if (!popupMenuOpen) menuClosedAt = Date.now();
    }

    function openMenuAt(clientX, clientY) {
        closePicker();
        if (window.cc && window.cc.getWindowPosition) {
            window.cc.getWindowPosition().then((winPos) => {
                openOrToggleMenu(menuPointFromClient(clientX, clientY, winPos));
            }).catch(() => {
                openOrToggleMenu(menuPointFromClient(clientX, clientY));
            });
        } else {
            openOrToggleMenu(menuPointFromClient(clientX, clientY));
        }
    }

    if (btnMenu) {
        btnMenu.addEventListener("pointerdown", () => armMenuToggle());
        btnMenu.addEventListener("click", (e) => {
            e.stopPropagation();
            btnMenu.blur();
            const rect = btnMenu.getBoundingClientRect();
            const clientX = Math.round(rect.left + rect.width / 2);
            const clientY = Math.round(rect.bottom + 4);
            openMenuAt(clientX, clientY);
        });
    }

    document.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        armMenuToggle();
        openMenuAt(e.clientX, e.clientY);
    });

    // Shift+F10 / Menu key opens the same widget context menu.
    document.addEventListener("keydown", (e) => {
        if (!window.ccContextMenuKey || !window.ccContextMenuKey.isContextMenuKey(e)) return;
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        blockMenuOpen = false;
        const point = window.ccContextMenuKey.anchorPoint(document.activeElement);
        openMenuAt(point.x, point.y);
    });

    // Close picker immediately on pointerdown outside
    document.addEventListener("pointerdown", (e) => {
        if (popoverEl && !popoverEl.hidden && !popoverEl.contains(e.target) && !e.target.closest("#cal-title")) {
            closePicker();
        }
    }, { capture: true });

    function closeWindow() {
        try {
            if (window.cc && window.cc.closeWindow) {
                window.cc.closeWindow();
            } else if (window.__TAURI__ && window.__TAURI__.window) {
                window.__TAURI__.window.getCurrentWindow().close();
            } else {
                window.close();
            }
        } catch (e) {
            window.close();
        }
    }

    // ── Navigation Buttons ───────────────────────────────────────
    const btnPrev = document.getElementById("btn-cal-prev");
    if (btnPrev) {
        btnPrev.addEventListener("click", () => {
            viewMonth--;
            if (viewMonth < 0) {
                viewMonth = 11;
                viewYear--;
            }
            renderCalendar();
        });
    }

    const btnNext = document.getElementById("btn-cal-next");
    if (btnNext) {
        btnNext.addEventListener("click", () => {
            viewMonth++;
            if (viewMonth > 11) {
                viewMonth = 0;
                viewYear++;
            }
            renderCalendar();
        });
    }

    const btnToday = document.getElementById("btn-cal-today");
    if (btnToday) {
        btnToday.addEventListener("click", () => {
            const t = new Date();
            viewYear = t.getFullYear();
            viewMonth = t.getMonth();
            renderCalendar();
        });
    }

    const btnClose = document.getElementById("btn-cal-close");
    if (btnClose) {
        btnClose.addEventListener("click", closeWindow);
    }

    // Grid navigation: arrows walk the cells (one lookup table, scoped to
    // the grid so the window-level month arrows below still own the keys
    // everywhere else), Enter/Space activates the focused day.
    const CAL_GRID_NAV = { ArrowRight: 1, ArrowDown: 7, ArrowLeft: -1, ArrowUp: -7 };
    gridEl?.addEventListener("keydown", (e) => {
        const cell = e.target.closest?.(".cal-day-cell");
        if (!cell) return;
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            cell.click();
            return;
        }
        const step = CAL_GRID_NAV[e.key];
        if (step === undefined) return;
        const cells = [...gridEl.querySelectorAll(".cal-day-cell")];
        const current = cells.indexOf(cell);
        if (current < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const next = Math.min(cells.length - 1, Math.max(0, current + step));
        cells.forEach((c) => { c.tabIndex = -1; });
        cells[next].tabIndex = 0;
        cells[next].focus();
    });

    // ── Keyboard Navigation ──────────────────────────────────────
    window.addEventListener("keydown", (e) => {
        if (e.target === titleEl && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            togglePicker();
        } else if (e.key === "Escape") {
            if (popupMenuOpen && window.cc && window.cc.closeMenuPopup) {
                window.cc.closeMenuPopup().catch(() => {});
                return;
            }
            if (popoverEl && !popoverEl.hidden) {
                closePicker();
                return;
            }
            closeWindow();
        } else if (popupMenuOpen || (popoverEl && !popoverEl.hidden)) {
            return;
        } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            viewMonth--;
            if (viewMonth < 0) {
                viewMonth = 11;
                viewYear--;
            }
            renderCalendar();
        } else if (e.key === "ArrowRight") {
            e.preventDefault();
            viewMonth++;
            if (viewMonth > 11) {
                viewMonth = 0;
                viewYear++;
            }
            renderCalendar();
        } else if (e.key === "ArrowUp" || e.key === "PageUp") {
            e.preventDefault();
            viewYear--;
            renderCalendar();
        } else if (e.key === "ArrowDown" || e.key === "PageDown") {
            e.preventDefault();
            viewYear++;
            renderCalendar();
        } else if (e.key === "Home") {
            e.preventDefault();
            const t = new Date();
            viewYear = t.getFullYear();
            viewMonth = t.getMonth();
            renderCalendar();
        }
    });

    // ── Mouse Wheel Navigation ───────────────────────────────────
    if (shell) {
        shell.addEventListener("wheel", (e) => {
            if (popoverEl && !popoverEl.hidden) return;
            if (e.deltaY < 0) {
                viewMonth--;
                if (viewMonth < 0) {
                    viewMonth = 11;
                    viewYear--;
                }
                renderCalendar();
            } else if (e.deltaY > 0) {
                viewMonth++;
                if (viewMonth > 11) {
                    viewMonth = 0;
                    viewYear++;
                }
                renderCalendar();
            }
        }, { passive: true });
    }

    // ── Window Dragging from Any Dead Space ──────────────────────
    if (shell) {
        shell.addEventListener("mousedown", (e) => {
            if (e.target.closest("#cal-picker-popover, .cal-picker-popover")) return;

            if (popupMenuOpen && window.cc && window.cc.closeMenuPopup) {
                window.cc.closeMenuPopup().catch(() => {});
            }
            if (popoverEl && !popoverEl.hidden) {
                if (e.target.closest("#cal-title")) return;
                closePicker();
                return;
            }
            if (e.target.closest("button, .cal-btn, .picker-btn, .picker-month-btn, .cal-picker-popover, #cal-title")) return;
            if (e.button !== 0) return;
            if (cfg.calPositionLocked === true) return;

            e.preventDefault();
            document.body.classList.add("is-dragging");
            if (window.cc && window.cc.startDragging) {
                window.cc.startDragging()
                    .then(() => document.body.classList.remove("is-dragging"))
                    .catch(() => document.body.classList.remove("is-dragging"));
            }
        });
        window.addEventListener("mouseup", () => {
            document.body.classList.remove("is-dragging");
        });
    }

    // ── Load Initial Settings ────────────────────────────────────
    if (window.cc && window.cc.onSettingsUpdated) {
        window.cc.onSettingsUpdated((s) => applySettings(s));
    }
    if (window.cc && window.cc.onInit) {
        window.cc.onInit((s) => applySettings(s));
    }

    try {
        isAutoRotate = localStorage.getItem("cc_float_cal_auto_rotate") === "1";
    } catch (_) {}

    try {
        const saved = parseInt(localStorage.getItem("cc_float_cal_design"), 10);
        if (saved >= 1 && saved <= 10) {
            currentSkinId = saved;
        }
    } catch (_) {}

    if (isAutoRotate) {
        selectCalSkin(getDailySkinId(), false);
    } else {
        selectCalSkin(currentSkinId, false);
    }

    renderCalendar();
})();
