    "use strict";
    // ══════════════════════════════════════════════════════════════
    // STATE
    // ══════════════════════════════════════════════════════════════
    let cfg = {};
    let curView = "home";
    let transitioning = false;
    const VIEW_ORDER = ["home", "alarms", "timer", "stopwatch", "relax"];
    const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const MONTHS_L = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    const MONTHS_S = [
        "JAN",
        "FEB",
        "MAR",
        "APR",
        "MAY",
        "JUN",
        "JUL",
        "AUG",
        "SEP",
        "OCT",
        "NOV",
        "DEC",
    ];
    // TIPS is now structured inside i18n.js
    // Weekday and month labels come from shared/dates.js, which derives them
    // from Intl for the active language.
    function getDays() {
        return [0, 1, 2, 3, 4, 5, 6].map((day) => window.ccDates.weekdayShortUpper(day));
    }

    function getMonths() {
        return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((month) => window.ccDates.monthShortUpper(month));
    }

    function getCalDays() {
        return [0, 1, 2, 3, 4, 5, 6].map((day) => window.ccDates.weekdayNarrowCal(day));
    }

    function getCalMonthsLong() {
        return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((month) => window.ccDates.monthLong(month));
    }

    function pad(n, w = 2) {
        return String(n).padStart(w, "0");
    }

    // Render a time string into an element, wrapping each digit in a
    // fixed-width .digit cell so narrow glyphs (1) don't shift the
    // layout. Separators (: . space, AM/PM) are left untouched.
    // Skips the DOM rebuild when the value hasn't changed — the
    // timer/stopwatch loops call this many times per second and
    // most digits stay identical between ticks.
    function setDigits(el, val) {
        if (el.dataset.digitsValue === val) return;
        el.dataset.digitsValue = val;
        el.innerHTML = val.replace(
            /\d/g,
            (d) => `<span class="digit">${d}</span>`,
        );
    }

    // ══════════════════════════════════════════════════════════════
    // UPDATE NOTIFICATION
    // ══════════════════════════════════════════════════════════════
    const updateElement = (name) => document.getElementById("update-notice" + (name ? "-" + name : ""));
    const updateText = (key) => window.ccI18n.t("updates." + key);
    let updateStatus = null;
    let updateDetails = null;
    let updateActionError = "";
    let renderedNotes = null;
    let renderedNotesLanguage = "";
    let hidingUpdateTimer = null;

    function renderUpdateNotice() {
        const notice = updateElement();
        const status = updateStatus;
        const skipped = status && window.ccUpdates.isSkipped(status.version, cfg.skippedUpdateVersion);
        if (!status || status.dismissed ||
            (status.state === "available" && !status.manual && (cfg.autoUpdate !== true || skipped))) {
            notice.classList.remove("open");
            notice.inert = true;
            clearTimeout(hidingUpdateTimer);
            hidingUpdateTimer = setTimeout(() => { notice.hidden = true; }, 250);
            return;
        }

        const { state, version, cancelling, isPortable } = status;
        const available = state === "available";
        const downloading = state === "downloading";
        const installing = state === "installing";
        const lang = window.ccI18n.getEffectiveLang();
        const notes = updateDetails?.notes || status.releaseNotes || "";

        updateElement("title").textContent = updateText({
            available: "availableTitle",
            downloading: cancelling ? "cancelling" : "downloadingTitle",
            downloaded: "readyTitle",
            installing: "installing",
        }[state]);
        // The title group shows installed → latest. The installed badge is
        // hidden only when the current version truly cannot be obtained.
        const installed = appVersion || "";
        const installedEl = updateElement("installed");
        installedEl.hidden = !installed;
        installedEl.textContent = installed ? "v" + installed : "";
        if (installed) {
            installedEl.setAttribute("aria-label", updateText("installedVersion", { version: installed }));
        } else {
            installedEl.removeAttribute("aria-label");
        }
        updateElement("version-arrow").hidden = !installed;
        const latestEl = updateElement("version");
        latestEl.textContent = "v" + version;
        latestEl.setAttribute("aria-label", updateText("availableVersion", { version }));

        const list = updateElement("changelog-list");
        if (renderedNotes !== notes || renderedNotesLanguage !== lang) {
            renderedNotes = notes;
            renderedNotesLanguage = lang;
            list.replaceChildren(...window.ccUpdates.parseChangelogHighlights(notes).map((bullet) => {
                const item = document.createElement("li");
                item.textContent = bullet;
                return item;
            }));
        }
        const empty = updateElement("empty");
        empty.hidden = list.children.length > 0;
        empty.textContent = updateText(updateDetails?.loading ? "notesLoading" : "notesUnavailable");

        updateElement("progress").hidden = !downloading;
        if (downloading) {
            const { transferred = 0, total } = status;
            const bar = updateElement("progress-fill");
            const format = new Intl.NumberFormat(lang, {
                style: "unit", unit: "megabyte", maximumFractionDigits: 1,
            });
            const size = (bytes) => format.format(bytes / 1_000_000);
            if (total > 0) {
                bar.value = Math.min(100, transferred / total * 100);
                updateElement("progress-size").textContent = size(transferred) + " / " + size(total);
            } else {
                bar.removeAttribute("value");
                updateElement("progress-size").textContent = size(transferred);
            }
        }

        const error = updateActionError || (status.failed ? (available ? "downloadError" : "installError") : "");
        const feedback = updateElement("feedback");
        feedback.hidden = !error;
        feedback.textContent = error ? updateText(error) : "";
        const hint = updateElement("summary");
        hint.hidden = !isPortable;
        updateElement("release").hidden = !available;
        updateElement("skip").hidden = !available;
        const later = updateElement("later");
        const close = updateElement("close");
        const cancel = updateElement("cancel");
        const action = updateElement("action");
        const laterLabel = updateText(downloading ? "background" : "later");
        later.textContent = laterLabel;
        later.disabled = installing;
        close.setAttribute("aria-label", laterLabel);
        close.disabled = installing;
        cancel.hidden = !downloading;
        cancel.disabled = cancelling;
        action.hidden = downloading;
        action.disabled = installing;
        action.textContent = updateText(available ? (isPortable ? "downloadPortable" : "download") : "install");

        clearTimeout(hidingUpdateTimer);
        notice.hidden = false;
        notice.inert = false;
        requestAnimationFrame(() => {
            if (!notice.hidden && !notice.inert) notice.classList.add("open");
        });
    }

    function handleUpdateStatus(status) {
        const previous = updateStatus;
        updateStatus = status;
        if (status?.state !== previous?.state || status?.version !== previous?.version) updateActionError = "";

        if (status?.version !== previous?.version) {
            const notes = status?.releaseNotes || "";
            const loading = Boolean(status && !/<details\b|<!--\s*lang:es\s*-->/i.test(notes));
            const details = { notes, loading };
            updateDetails = details;
            if (loading) {
                window.ccUpdates.fetchReleaseNotes(status.version, notes).then((body) => {
                    if (updateDetails !== details) return;
                    updateDetails = { notes: body, loading: false };
                    renderUpdateNotice();
                });
            }
        }

        renderUpdateNotice();
        const notice = updateElement();
        if (status?.manual && (!previous?.manual || previous.dismissed) && !notice.inert) notice.focus();
    }

    async function runUpdateAction(action, errorKey) {
        if (!updateStatus) return;
        const { version, state } = updateStatus;
        updateActionError = "";
        renderUpdateNotice();
        try {
            await action();
        } catch (error) {
            console.error("Update action failed:", error);
            if (updateStatus?.version === version && updateStatus.state === state) {
                updateActionError = errorKey;
                renderUpdateNotice();
            }
        }
    }

    function dismissUpdateNotice() {
        const status = updateStatus;
        if (!status || status.state === "installing") return;
        return window.cc.dismissUpdateNotice(status.version, status.state);
    }

    async function clearSkippedUpdate(version) {
        window.ccUpdates.clearLegacySkip(version);
        if (window.ccUpdates.sameVersion(version, cfg.skippedUpdateVersion)) {
            await window.cc.saveSettings({ skippedUpdateVersion: null });
        }
    }

    async function openUpdateLink(url) {
        if (!await window.cc.openExternalUrl(url)) throw new Error("Could not open the update link");
    }

    function handleUpdateNoticeAction() {
        if (!updateStatus) return;
        const { version, state, isPortable } = updateStatus;
        if (state === "downloaded") {
            void runUpdateAction(() => window.cc.installUpdate(version), "installError");
        } else if (state === "available" && isPortable) {
            void runUpdateAction(() => openUpdateLink(window.ccUpdates.portableUrl(version)), "linkError");
        } else if (state === "available") {
            void runUpdateAction(async () => {
                await clearSkippedUpdate(version);
                await window.cc.downloadUpdate(version);
            }, "downloadError");
        }
    }

    function skipCurrentUpdate() {
        if (updateStatus?.state !== "available") return;
        const version = updateStatus.version;
        void runUpdateAction(async () => {
            await window.cc.saveSettings({ skippedUpdateVersion: version });
            await window.cc.dismissUpdateNotice(version, "available");
        }, "skipError");
    }

    function openCurrentRelease() {
        if (!updateStatus) return;
        void runUpdateAction(() => openUpdateLink(window.ccUpdates.releaseUrl(updateStatus.version)), "linkError");
    }

    // ══════════════════════════════════════════════════════════════
    // NAVIGATION with cinematic transitions
    // ══════════════════════════════════════════════════════════════
    function navigate(to) {
        if (to === curView || transitioning) return;
        transitioning = true;

        const from = curView;
        const fromEl = document.getElementById("view-" + from);
        const toEl = document.getElementById("view-" + to);
        const dir =
            VIEW_ORDER.indexOf(to) > VIEW_ORDER.indexOf(from) ? 1 : -1;

        curView = to;
        document.querySelectorAll(".nav-item").forEach((el) => {
            const isCurrent = el.dataset.view === to;
            el.classList.toggle("active", isCurrent);
            if (isCurrent) el.setAttribute("aria-current", "page");
            else el.removeAttribute("aria-current");
        });
        // The outgoing view keeps animating out but leaves the tab order at
        // once; the incoming one becomes inert-free when the transition
        // commits below, so focus can never land in a fading view.
        fromEl.inert = true;

        // Position incoming view off-screen
        toEl.style.transform = `translateX(${dir * 55}px) scale(0.96)`;
        toEl.style.opacity = "0";
        toEl.style.transition = "none";
        toEl.style.pointerEvents = "none";
        // Ensure it paints at off-screen position before animating
        toEl.getBoundingClientRect();

        const DUR = 400;
        toEl.style.transition = `opacity ${DUR}ms ease, transform ${DUR}ms cubic-bezier(0.4,0,0.2,1)`;
        toEl.style.transform = "none";
        toEl.style.opacity = "1";

        fromEl.style.transition = `opacity ${DUR * 0.88}ms ease, transform ${DUR * 0.88}ms ease`;
        fromEl.style.transform = `translateX(${-dir * 38}px) scale(0.97)`;
        fromEl.style.opacity = "0";
        fromEl.style.pointerEvents = "none";

        setTimeout(() => {
            // Commit CSS class state
            fromEl.classList.remove("active");
            fromEl.inert = true;
            toEl.classList.add("active");
            toEl.inert = false;
            // Clear inline styles so CSS takes over cleanly
            [fromEl, toEl].forEach((el) => {
                el.style.transform = "";
                el.style.opacity = "";
                el.style.transition = "";
                el.style.pointerEvents = "";
            });
            transitioning = false;
            onEnter(to);
            onLeave(from);
        }, DUR + 20);

        // Immediate pre-transition effects
        if (from === "home") stopClockAnim();
        if (from === "relax") stopViz();
    }

    function onEnter(v) {
        if (v === "home") {
            setTimeout(syncHomeClock, 60);
        }
        if (v === "relax") startViz();
    }
    function onLeave(v) {
        if (v === "relax") stopViz();
    }

    // Sidebar nav
    document
        .querySelectorAll(".nav-item[data-view]")
        .forEach((el) =>
            el.addEventListener("click", () =>
                navigate(el.dataset.view),
            ),
        );

    // ══════════════════════════════════════════════════════════════
    // ALARMS VIEW
    // ══════════════════════════════════════════════════════════════
    let alarmEditorId = null;
    let alarmEditorDraft = null;
    let alarmNoticeAlarm = null;
    let alarmNoticeTimer = null;
    const ALARM_DAY_BITS = [1, 2, 4, 8, 16, 32, 64]; // Mon → Sun

    function alarmText(key, fallback, vars = {}) {
        let text = window.ccI18n ? window.ccI18n.t(key) : fallback;
        if (!text || text === key) text = fallback;
        Object.entries(vars).forEach(([name, value]) => {
            text = text.replace(`{${name}}`, String(value ?? ""));
        });
        return text;
    }

    function alarmEscape(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function alarmTodayIso(date = new Date()) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function alarmIdFor(alarm, index) {
        return alarm.id || `alarm-${index + 1}`;
    }

    function alarmLeadText(at, now = new Date()) {
        const ms = Math.max(0, at.getTime() - now.getTime());
        if (ms < 45000) return alarmText("alarms.overview.inUnderMinute", "in less than a minute");
        const mins = Math.round(ms / 60000);
        if (mins < 60) {
            return window.ccI18n.t("alarms.overview.inMinutes", { count: mins, n: mins });
        }
        const hours = Math.floor(mins / 60);
        const rem = mins % 60;
        if (hours < 24) {
            if (rem === 0) {
                return window.ccI18n.t("alarms.overview.inHours", { count: hours, n: hours });
            }
            // Two counters in one sentence: the hour here is always "1" in this
            // branch, and the minute half needs its own plural form, which is
            // why the "and N minutes" tail is a family of its own.
            const tail = window.ccI18n.t("alarms.overview.andMinutes", { count: rem, n: rem });
            return `${window.ccI18n.t("alarms.overview.inHours", { count: hours, n: hours })} ${tail}`;
        }
        const days = Math.max(1, Math.round(ms / 86400000));
        return window.ccI18n.t("alarms.overview.inDays", { count: days, n: days });
    }

    function nextUpcomingAlarm(now = new Date()) {
        return visibleAlarms()
            .filter(({ alarm }) => alarm.enabled)
            .map(({ alarm }) => ({ alarm, at: alarmNextOccurrence(alarm, now) }))
            .filter(({ at }) => at)
            .sort((a, b) => a.at - b.at)[0] || null;
    }

    function nextAlarmLeadLine(next, now = new Date()) {
        if (!next) return alarmText("alarms.overview.none", "No upcoming alarms");
        return `${alarmDisplayLabel(next.alarm)} · ${alarmLeadText(next.at, now)}`;
    }

    function refreshAlarmOverviewLead() {
        const nextLabel = document.getElementById("alarms-next-label");
        const view = document.getElementById("view-alarms");
        if (!nextLabel || !view || !view.classList.contains("active")) return;
        const line = nextAlarmLeadLine(nextUpcomingAlarm());
        if (nextLabel.textContent !== line) nextLabel.textContent = line;
    }

    function refreshAlarmStageClock() {
        const notice = document.getElementById("alarm-notice");
        const clock = document.getElementById("alarm-notice-clock");
        if (!notice || notice.hidden || !notice.classList.contains("is-takeover") || !clock) return;
        const now = new Date();
        const text = now.toLocaleTimeString(
            window.ccI18n.intlLocale(),
            { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: cfg.clockFormat === "12h" },
        );
        if (clock.textContent !== text) clock.textContent = text;
    }

    function alarmTimeString(hour, minute) {
        const date = new Date(2000, 0, 1, Number(hour) || 0, Number(minute) || 0);
        return date.toLocaleTimeString(
            window.ccI18n.intlLocale(),
            { hour: "numeric", minute: "2-digit", hour12: cfg.clockFormat === "12h" },
        );
    }

    function alarmDateTime(alarm, date) {
        return new Date(
            date.getFullYear(),
            date.getMonth(),
            date.getDate(),
            Number(alarm.hour) || 0,
            Number(alarm.minute) || 0,
            0,
            0,
        );
    }

    function alarmMaskForMode(mode, currentMask = 0) {
        if (mode === "daily") return 127;
        if (mode === "weekdays") return 31;
        if (mode === "weekends") return 96;
        if (mode === "once") return 0;
        return currentMask || 0;
    }

    const snoozedAlarmUntil = new Map();

    function alarmNextOccurrence(alarm, now = new Date()) {
        if (!alarm || !alarm.enabled) return null;
        const until = alarm.id && snoozedAlarmUntil.get(alarm.id);
        if (until && until * 1000 > now.getTime()) return new Date(until * 1000);
        const mode = alarm.repeatMode || (alarm.daysMask ? "weekly" : "once");
        if (mode === "once") {
            const date = alarm.date ? new Date(`${alarm.date}T00:00:00`) : new Date(now);
            const candidate = alarmDateTime(alarm, date);
            return candidate >= now ? candidate : null;
        }

        const mask = alarmMaskForMode(mode, alarm.daysMask);
        if (!mask) return null;
        for (let offset = 0; offset <= 8; offset++) {
            const candidateDate = new Date(now);
            candidateDate.setHours(0, 0, 0, 0);
            candidateDate.setDate(candidateDate.getDate() + offset);
            // JavaScript starts Sunday at zero; the app's bitmask starts Monday at one.
            const mondayIndex = (candidateDate.getDay() + 6) % 7;
            if ((mask & ALARM_DAY_BITS[mondayIndex]) === 0) continue;
            const candidate = alarmDateTime(alarm, candidateDate);
            if (candidate >= now) return candidate;
        }
        return null;
    }

    function alarmFriendlyDate(date) {
        return window.ccDates.monthDayCapitalized(date);
    }

    function alarmRepeatLabel(alarm) {
        const mode = alarm.repeatMode || (alarm.daysMask ? "weekly" : "once");
        if (mode === "once") {
            if (!alarm.date) return alarmText("alarms.repeat.once", "Once");
            const date = new Date(`${alarm.date}T00:00:00`);
            return `${alarmText("alarms.repeat.once", "Once")} · ${alarmFriendlyDate(date)}`;
        }
        if (mode === "daily") return alarmText("alarms.repeat.daily", "Every day");
        if (mode === "weekdays") return alarmText("alarms.repeat.weekdays", "Weekdays");
        if (mode === "weekends") return alarmText("alarms.repeat.weekends", "Weekends");

        const shortDays = [0, 1, 2, 3, 4, 5, 6].map((day) => window.ccDates.weekdayNarrow(day));
        const mask = Number(alarm.daysMask) || 0;
        const selected = shortDays.filter((_, index) => mask & ALARM_DAY_BITS[index]);
        return selected.length
            ? selected.join(" · ")
            : alarmText("alarms.card.noDays", "Choose at least one day");
    }

    function alarmHasMeaningfulContent(alarm, index) {
        return !!(
            alarm.enabled ||
            alarm.message ||
            alarm.customPath ||
            alarm.daysMask ||
            alarm.date ||
            (alarm.label && alarm.label !== `Alarm ${index + 1}`)
        );
    }

    function visibleAlarms() {
        return (Array.isArray(cfg.customAlarms) ? cfg.customAlarms : [])
            .map((alarm, index) => ({ alarm, index }))
            .filter(({ alarm, index }) => alarmHasMeaningfulContent(alarm, index));
    }

    function renderAlarmsView() {
        const empty = document.getElementById("alarms-empty");
        const list = document.getElementById("alarms-list");
        if (!empty || !list) return;

        const entries = visibleAlarms();
        const active = entries.filter(({ alarm }) => alarm.enabled);
        const next = active
            .map(({ alarm }) => ({ alarm, at: alarmNextOccurrence(alarm) }))
            .filter(({ at }) => at)
            .sort((a, b) => a.at - b.at)[0];

        const chimesHint = document.getElementById("alarms-chimes-hint");
        if (chimesHint && window.ccI18n) {
            chimesHint.textContent = window.ccI18n.t("alarms.overview.chimesHint", {
                chimes: window.ccI18n.t("settings.time.sectionChimes"),
                voice: window.ccI18n.t("voice.title"),
            });
        }

        const activeCount = document.getElementById("alarms-active-count");
        const nextTime = document.getElementById("alarms-next-time");
        const nextLabel = document.getElementById("alarms-next-label");
        if (activeCount) activeCount.textContent = String(active.length);
        if (nextTime) nextTime.textContent = next ? alarmTimeString(next.at.getHours(), next.at.getMinutes()) : "--:--";
        if (nextLabel) nextLabel.textContent = nextAlarmLeadLine(next);
        renderAlarmTemplates();

        empty.hidden = entries.length > 0;
        list.hidden = entries.length === 0;
        if (!entries.length) {
            list.replaceChildren();
            return;
        }

        list.innerHTML = entries.map(({ alarm, index }) => {
            const id = alarmIdFor(alarm, index);
            const enabled = !!alarm.enabled;
            const status = enabled
                ? alarmText("alarms.card.on", "ON")
                : alarmText("alarms.card.off", "OFF");
            const label = alarmDisplayLabel(alarm);
            const message = alarm.message || alarmText("alarms.card.noMessage", "No message");
            const icon = alarm.icon || "bell";
            return `
                <article class="alarm-card${enabled ? "" : " is-off"}" data-alarm-id="${alarmEscape(id)}">
                    <div class="alarm-card-top">
                        <div class="alarm-card-badge" aria-hidden="true">
                            <span data-ico="${alarmEscape(icon)}"></span>
                        </div>
                        <div class="alarm-card-copy">
                            <div class="alarm-card-time">${alarmEscape(alarmTimeString(alarm.hour, alarm.minute))}</div>
                            <div class="alarm-card-label">${alarmEscape(label)}</div>
                            <div class="alarm-card-repeat">${alarmEscape(alarmRepeatLabel(alarm))}</div>
                            <div class="alarm-card-message">${alarmEscape(message)}</div>
                        </div>
                        <div class="alarm-card-actions">
                            <button class="alarm-icon-btn" type="button" data-action="edit" data-tooltip="${alarmEscape(alarmText("alarms.card.edit", "Edit alarm"))}" data-tooltip-dir="bottom" data-tooltip-align="right" aria-label="${alarmEscape(alarmText("alarms.card.edit", "Edit alarm"))}">
                                <span data-ico="gear"></span>
                            </button>
                            <button class="alarm-icon-btn danger" type="button" data-action="delete" data-tooltip="${alarmEscape(alarmText("alarms.card.delete", "Delete alarm"))}" data-tooltip-dir="bottom" data-tooltip-align="right" aria-label="${alarmEscape(alarmText("alarms.card.delete", "Delete alarm"))}">
                                <span data-ico="trash"></span>
                            </button>
                        </div>
                    </div>
                    <div class="alarm-card-bottom">
                        <span class="alarm-card-status${enabled ? " on" : ""}">${alarmEscape(status)}</span>
                        <button class="alarm-toggle${enabled ? " on" : ""}" type="button" data-action="toggle" aria-pressed="${enabled}" aria-label="${alarmEscape(status)}"></button>
                    </div>
                </article>
            `;
        }).join("");
        if (window.ccIcons) window.ccIcons.replaceIcons(list);
    }

    function alarmDisplayLabel(alarm) {
        if (window.ccI18n && window.ccI18n.displayAlarmLabel) {
            return window.ccI18n.displayAlarmLabel(alarm && alarm.label);
        }
        const stored = (alarm.label || "").trim();
        const base = alarmText("alarms.notice.title", "Alarm");
        if (!stored) return base;
        const legacy = stored.match(/^(?:Alarm|Alarma)\s+(\d+)$/i);
        return legacy ? `${base} ${legacy[1]}` : stored;
    }

    // Unnamed leftovers of the old three-slot editor. The list hides them,
    // so the user cannot delete them, but they still ring.
    function isUnnamedLegacyAlarm(alarm) {
        if (!alarm) return false;
        const id = String(alarm.id || "");
        if (!/^alarm-[123]$/.test(id)) return false;
        const label = String(alarm.label || "").trim();
        if (!/^Alarm [123]$/.test(label)) return false;
        if (String(alarm.message || "").trim()) return false;
        if (alarm.daysMask) return false;
        if (alarm.date) return false;
        if (alarm.customPath) return false;
        return true;
    }

    function nextAlarmLabel(exceptId = null) {
        const used = new Set();
        (Array.isArray(cfg.customAlarms) ? cfg.customAlarms : []).forEach((alarm, index) => {
            if (exceptId && alarmIdFor(alarm, index) === exceptId) return;
            const name = alarmDisplayLabel(alarm).trim().toLowerCase();
            if (name && name !== alarmText("alarms.notice.title", "Alarm").toLowerCase()) used.add(name);
        });
        const base = alarmText("alarms.notice.title", "Alarm");
        for (let n = 1; n < 1000; n++) {
            const candidate = `${base} ${n}`;
            if (!used.has(candidate.toLowerCase())) return candidate;
        }
        return `${base} ${used.size + 1}`;
    }

    function newAlarmDraft(preset = null) {
        const now = new Date();
        now.setMinutes(now.getMinutes() + 5);
        now.setSeconds(0, 0);
        return {
            id: `alarm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            label: "",
            message: "",
            enabled: true,
            icon: "bell",
            hour: now.getHours(),
            minute: now.getMinutes(),
            daysMask: 0,
            repeatMode: "once",
            date: alarmTodayIso(now),
            sound: rememberedAlarmSound(),
            customPath: null,
            snoozeMinutes: 10,
            soundRepeatCount: 1,
            soundUntilDismiss: false,
            soundPauseSecs: 1,
            voiceRead: "default",
            deleteAfter: false,
            ...(preset || {}),
        };
    }

    function alarmPreset(preset) {
        const labels = {
            wake: alarmText("alarms.preset.wake", "Weekday wake-up"),
            focus: alarmText("alarms.preset.focus", "Focus time"),
            pause: alarmText("alarms.preset.pause", "Take a pause"),
        };
        const messages = {
            wake: alarmText("alarms.preset.wake", "Weekday wake-up"),
            focus: alarmText("alarms.preset.focus", "Focus time"),
            pause: alarmText("alarms.preset.pause", "Take a pause"),
        };
        const icons = {
            wake: "sun",
            focus: "laptop",
            pause: "coffee",
        };
        const times = { wake: [7, 0], focus: [9, 0], pause: [15, 0] };
        const [hour, minute] = times[preset] || times.focus;
        return newAlarmDraft({
            label: labels[preset] || labels.focus,
            message: messages[preset] || messages.focus,
            icon: icons[preset] || "bell",
            hour,
            minute,
            repeatMode: preset === "pause" ? "weekdays" : "weekdays",
            daysMask: 31,
        });
    }

    const ALARM_SOUND_PREF = "cc.alarm.lastSound";

    function rememberedAlarmSound() {
        let stored = "";
        try { stored = localStorage.getItem(ALARM_SOUND_PREF) || ""; } catch (_) { stored = ""; }
        const select = document.getElementById("alarm-edit-sound");
        if (!stored || !select) return "none";
        return [...select.options].some((option) => option.value === stored) ? stored : "none";
    }

    function rememberAlarmSound(value) {
        if (!value) return;
        try { localStorage.setItem(ALARM_SOUND_PREF, value); } catch (_) {}
    }

    function alarmCustomPath() {
        const fromCard = document.getElementById("alarm-file-card")?.dataset.path || "";
        return fromCard || alarmEditorDraft?.customPath || "";
    }

    function alarmCanTestSound() {
        const sound = document.getElementById("alarm-edit-sound")?.value || "none";
        return sound !== "none" || !!alarmCustomPath();
    }

    function syncAlarmTestButton() {
        const test = document.getElementById("alarm-edit-test");
        if (test) test.disabled = !alarmCanTestSound();
    }

    function syncAlarmSoundTrigger() {
        const select = document.getElementById("alarm-edit-sound");
        const label = document.getElementById("alarm-sound-trigger-label");
        if (!select || !label) return;
        const option = [...select.options].find((item) => item.value === select.value) || select.options[0];
        label.textContent = option ? option.textContent.trim() : "";
        syncAlarmTestButton();
    }

    let alarmChoiceTrigger = null;

    function closeAlarmSoundMenu() {
        const menu = document.getElementById("alarm-sound-menu");
        if (alarmChoiceTrigger) alarmChoiceTrigger.setAttribute("aria-expanded", "false");
        alarmChoiceTrigger = null;
        if (menu) {
            menu.hidden = true;
            menu.classList.remove("is-compact");
        }
    }

    function placeAlarmSoundMenu(trigger) {
        const menu = document.getElementById("alarm-sound-menu");
        if (!trigger || !menu || menu.hidden) return;
        const rect = trigger.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom;
        const openUp = below < 220 && rect.top > below;
        menu.style.left = `${Math.round(rect.left)}px`;
        menu.style.width = `${Math.round(rect.width)}px`;
        if (openUp) {
            menu.style.top = "auto";
            menu.style.bottom = `${Math.round(window.innerHeight - rect.top + 4)}px`;
        } else {
            menu.style.bottom = "auto";
            menu.style.top = `${Math.round(rect.bottom + 4)}px`;
        }
    }

    function syncAlarmChoice(select) {
        const trigger = select?.previousElementSibling;
        const label = trigger?.querySelector(".alarm-choice-label");
        if (!label) return;
        const option = [...select.options].find((item) => item.value === select.value) || select.options[0];
        label.textContent = option ? option.textContent.trim() : "";
    }

    function openAlarmChoiceMenu(select, trigger, onPick) {
        const menu = document.getElementById("alarm-sound-menu");
        if (!select || !menu || !trigger || trigger.disabled) return;
        if (alarmChoiceTrigger === trigger && !menu.hidden) {
            closeAlarmSoundMenu();
            return;
        }
        closeAlarmSoundMenu();
        menu.replaceChildren();
        menu.classList.toggle("is-compact", trigger.classList.contains("is-compact"));
        [...select.options].forEach((option) => {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "alarm-sound-option";
            item.setAttribute("role", "option");
            item.textContent = option.textContent.trim();
            const current = option.value === select.value;
            item.setAttribute("aria-selected", current ? "true" : "false");
            if (current) item.classList.add("is-current");
            item.addEventListener("click", () => {
                select.value = option.value;
                select.dispatchEvent(new Event("change", { bubbles: true }));
                syncAlarmChoice(select);
                if (onPick) onPick(option.value);
                closeAlarmSoundMenu();
            });
            menu.appendChild(item);
        });
        document.body.appendChild(menu);
        menu.hidden = false;
        alarmChoiceTrigger = trigger;
        trigger.setAttribute("aria-expanded", "true");
        placeAlarmSoundMenu(trigger);
        menu.querySelector(".is-current")?.scrollIntoView({ block: "nearest" });
    }

    function mountAlarmChoice(select, compact) {
        if (!select || select.dataset.choiceMounted) return;
        select.dataset.choiceMounted = "1";
        select.classList.add("alarm-sound-native");
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.className = `alarm-choice-trigger${compact ? " is-compact" : ""}`;
        trigger.setAttribute("aria-haspopup", "listbox");
        trigger.setAttribute("aria-expanded", "false");
        const named = select.getAttribute("aria-label");
        if (named) trigger.setAttribute("aria-label", named);
        trigger.innerHTML = '<span class="alarm-choice-label"></span><span class="alarm-sound-caret" aria-hidden="true"></span>';
        select.before(trigger);
        select.addEventListener("change", () => syncAlarmChoice(select));
        trigger.addEventListener("click", () => {
            if (select.id === "alarm-edit-sound-count") {
                const countRadio = document.getElementById("alarm-edit-repeat-count");
                if (countRadio && !countRadio.checked) {
                    countRadio.checked = true;
                    countRadio.dispatchEvent(new Event("change", { bubbles: true }));
                    syncAlarmSoundRepeat();
                }
            }
            openAlarmChoiceMenu(select, trigger);
        });
        syncAlarmChoice(select);
    }

    function mountAlarmChoices() {
        ["alarm-edit-hour", "alarm-edit-minute", "alarm-edit-period", "alarm-edit-sound-count", "alarm-edit-sound-pause", "alarm-edit-voice"].forEach((id) => {
            mountAlarmChoice(document.getElementById(id), true);
        });
        ["alarm-edit-repeat"].forEach((id) => {
            mountAlarmChoice(document.getElementById(id), false);
        });
    }

    function setAlarmEditorFileLabel(path) {
        const card = document.getElementById("alarm-file-card");
        const label = document.getElementById("alarm-edit-file-label");
        const hints = document.querySelectorAll("#alarm-file-card .alarm-file-hint");
        const clear = document.getElementById("alarm-edit-file-clear");
        const name = path ? String(path).split(/[/\\]/).pop() : "";
        if (card) {
            card.classList.toggle("has-file", !!path);
            if (path) card.dataset.path = path;
            else delete card.dataset.path;
        }
        const soundTrigger = document.getElementById("alarm-sound-trigger");
        const soundPicker = document.querySelector(".alarm-sound-picker");
        if (soundPicker) soundPicker.classList.toggle("is-locked", !!path);
        if (soundTrigger) {
            soundTrigger.disabled = !!path;
            if (path) soundTrigger.setAttribute("aria-expanded", "false");
        }
        if (path) closeAlarmSoundMenu();
        if (label) {
            if (path) {
                label.removeAttribute("data-i18n");
                label.textContent = name;
            } else {
                label.setAttribute("data-i18n", "alarms.editor.customSound");
                label.textContent = alarmText("alarms.editor.customSound", "Use your own sound");
            }
        }
        hints.forEach((hint) => {
            hint.hidden = path ? !hint.classList.contains("is-active") : hint.classList.contains("is-active");
        });
        if (clear) clear.hidden = !path;
        syncAlarmTestButton();
    }

    function ensureAlarmTimeControls() {
        const hour = document.getElementById("alarm-edit-hour");
        const minute = document.getElementById("alarm-edit-minute");
        if (!hour || !minute || hour.options.length || minute.options.length) return;
        for (let value = 1; value <= 12; value += 1) {
            const option = document.createElement("option");
            option.value = String(value).padStart(2, "0");
            option.textContent = option.value;
            hour.appendChild(option);
        }
        for (let value = 0; value <= 59; value += 1) {
            const option = document.createElement("option");
            option.value = String(value).padStart(2, "0");
            option.textContent = option.value;
            minute.appendChild(option);
        }
    }

    // ─── Alarm Date Picker ────────────────────────────────────────────────────
    const adp = {
        viewYear: new Date().getFullYear(),
        viewMonth: new Date().getMonth(), // 0-indexed
        selectedIso: "",   // "YYYY-MM-DD"
        open: false,
    };

    function adpIsoNow() {
        const n = new Date();
        return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}-${String(n.getDate()).padStart(2,"0")}`;
    }

    function adpFormatLabel(iso) {
        if (!iso) return "—";
        const [y, m, d] = iso.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        // Long form: there is room for it in the date trigger and it reads
        // friendlier than the compact short-weekday version.
        const str = dt.toLocaleDateString(window.ccI18n.intlLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        return str.charAt(0).toUpperCase() + str.slice(1);
    }

    function adpGetMonths() {
        return getCalMonthsLong();
    }

    function adpGetWeekdays() {
        // Mon-first order; weekends are index 5 (Sat) and 6 (Sun)
        return [0, 1, 2, 3, 4, 5, 6].map((day) => window.ccDates.weekdayNarrowCal(day));
    }

    function adpRender() {
        const grid = document.getElementById("adp-grid");
        const wds  = document.getElementById("adp-weekdays");
        const monthLbl = document.getElementById("adp-month-label");
        if (!grid || !wds || !monthLbl) return;

        const months = adpGetMonths();
        const weekdays = adpGetWeekdays();
        monthLbl.textContent = `${months[adp.viewMonth]} ${adp.viewYear}`;

        // Weekday headers
        wds.replaceChildren();
        weekdays.forEach((d, i) => {
            const span = document.createElement("span");
            span.textContent = d;
            if (i === 5 || i === 6) span.className = "adp-we";
            wds.appendChild(span);
        });

        // Build grid: Mon-first
        grid.replaceChildren();
        const firstDay = new Date(adp.viewYear, adp.viewMonth, 1);
        // getDay(): 0=Sun…6=Sat. Mon-first offset:
        let offset = (firstDay.getDay() + 6) % 7; // Mon=0
        const daysInMonth = new Date(adp.viewYear, adp.viewMonth + 1, 0).getDate();
        const daysInPrev  = new Date(adp.viewYear, adp.viewMonth, 0).getDate();

        const todayIso = adpIsoNow();
        const [todayY, todayM, todayD] = todayIso.split("-").map(Number);

        // Prev-month trailing cells
        for (let i = offset - 1; i >= 0; i--) {
            const cell = document.createElement("div");
            cell.className = "adp-cell adp-other";
            cell.textContent = String(daysInPrev - i);
            grid.appendChild(cell);
        }
        // Current month cells
        for (let d = 1; d <= daysInMonth; d++) {
            const cell = document.createElement("button");
            cell.type = "button";
            const iso = `${adp.viewYear}-${String(adp.viewMonth+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
            const dow = (new Date(adp.viewYear, adp.viewMonth, d).getDay() + 6) % 7; // 0=Mon
            const classes = ["adp-cell"];
            if (dow === 5 || dow === 6) classes.push("adp-weekend");
            if (iso === todayIso) classes.push("adp-today");
            if (iso === adp.selectedIso) classes.push("adp-selected");
            // Past days: any date before today
            if (adp.viewYear < todayY ||
               (adp.viewYear === todayY && adp.viewMonth + 1 < todayM) ||
               (adp.viewYear === todayY && adp.viewMonth + 1 === todayM && d < todayD)) {
                classes.push("adp-past");
            }
            cell.className = classes.join(" ");
            cell.textContent = String(d);
            cell.addEventListener("click", (e) => {
                e.stopPropagation();
                adpSelectDate(iso);
            });
            grid.appendChild(cell);
        }
        // Next-month fill cells to complete the grid row
        const total = offset + daysInMonth;
        const remaining = (7 - (total % 7)) % 7;
        for (let d = 1; d <= remaining; d++) {
            const cell = document.createElement("div");
            cell.className = "adp-cell adp-other";
            cell.textContent = String(d);
            grid.appendChild(cell);
        }
        if (adp.open) adpPlace();
    }

    function adpSelectDate(iso) {
        adp.selectedIso = iso;
        // Write to the hidden input (used by collectAlarmDraft)
        const hidden = document.getElementById("alarm-edit-date");
        if (hidden) hidden.value = iso;
        // Update trigger label
        const lbl = document.getElementById("alarm-datepicker-label");
        if (lbl) lbl.textContent = adpFormatLabel(iso);
        adpClose();
    }

    function adpOpen() {
        const popover = document.getElementById("alarm-datepicker-popover");
        const trigger = document.getElementById("alarm-datepicker-trigger");
        if (!popover || !trigger) return;
        adp.open = true;
        trigger.setAttribute("aria-expanded", "true");
        adpRender();
    }

    function adpClose() {
        const popover = document.getElementById("alarm-datepicker-popover");
        const trigger = document.getElementById("alarm-datepicker-trigger");
        const wrap = document.getElementById("alarm-datepicker-wrap");
        if (!popover || !trigger) return;
        adp.open = false;
        popover.hidden = true;
        popover.classList.remove("is-floating");
        popover.style.top = "";
        popover.style.left = "";
        popover.style.visibility = "";
        trigger.setAttribute("aria-expanded", "false");
        if (wrap && popover.parentElement !== wrap) wrap.appendChild(popover);
    }

    // The editor body clips overflow, so the open calendar is parked on the
    // overlay and positioned against the trigger. It flips upward when the
    // space below the trigger is shorter than the calendar.
    function adpPlace() {
        const popover = document.getElementById("alarm-datepicker-popover");
        const trigger = document.getElementById("alarm-datepicker-trigger");
        const overlay = document.getElementById("alarm-editor-overlay");
        if (!popover || !trigger || !overlay || !adp.open) return;

        if (popover.parentElement !== overlay) overlay.appendChild(popover);
        popover.classList.add("is-floating");
        if (popover.hidden) {
            popover.style.visibility = "hidden";
            popover.hidden = false;
        }

        const popW = popover.offsetWidth;
        const popH = popover.offsetHeight;
        const rect = trigger.getBoundingClientRect();
        const bounds = overlay.getBoundingClientRect();

        const probe = document.createElement("div");
        probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;";
        overlay.appendChild(probe);
        const origin = probe.getBoundingClientRect();
        probe.remove();

        const margin = 8;
        const gap = 6;
        const spaceBelow = bounds.bottom - rect.bottom - gap;
        const spaceAbove = rect.top - bounds.top - gap;
        const openUp = popH > spaceBelow && spaceAbove > spaceBelow;

        let viewTop = openUp ? rect.top - gap - popH : rect.bottom + gap;
        let viewLeft = rect.left;
        const minLeft = bounds.left + margin;
        const maxLeft = Math.max(minLeft, bounds.right - margin - popW);
        const minTop = bounds.top + margin;
        const maxTop = Math.max(minTop, bounds.bottom - margin - popH);
        viewLeft = Math.min(Math.max(viewLeft, minLeft), maxLeft);
        viewTop = Math.min(Math.max(viewTop, minTop), maxTop);

        popover.style.top = `${Math.round(viewTop - origin.top)}px`;
        popover.style.left = `${Math.round(viewLeft - origin.left)}px`;
        popover.style.visibility = "";
    }

    function adpSetDate(iso) {
        // Called by openAlarmEditor to pre-seed the picker
        adp.selectedIso = iso || adpIsoNow();
        const [y, m] = adp.selectedIso.split("-").map(Number);
        adp.viewYear  = y;
        adp.viewMonth = m - 1;
        const hidden = document.getElementById("alarm-edit-date");
        if (hidden) hidden.value = adp.selectedIso;
        const lbl = document.getElementById("alarm-datepicker-label");
        if (lbl) lbl.textContent = adpFormatLabel(adp.selectedIso);
        if (adp.open) adpRender();
    }

    // Wire up date picker controls
    document.getElementById("alarm-datepicker-trigger")?.addEventListener("click", (e) => {
        e.stopPropagation();
        adp.open ? adpClose() : adpOpen();
    });
    document.getElementById("adp-prev")?.addEventListener("click", (e) => {
        e.stopPropagation();
        adp.viewMonth--;
        if (adp.viewMonth < 0) { adp.viewMonth = 11; adp.viewYear--; }
        adpRender();
    });
    document.getElementById("adp-next")?.addEventListener("click", (e) => {
        e.stopPropagation();
        adp.viewMonth++;
        if (adp.viewMonth > 11) { adp.viewMonth = 0; adp.viewYear++; }
        adpRender();
    });
    document.getElementById("adp-today")?.addEventListener("click", (e) => {
        e.stopPropagation();
        adpSelectDate(adpIsoNow());
    });
    const adpReposition = () => { if (adp.open) adpPlace(); };
    document.getElementById("alarm-editor-body")?.addEventListener("scroll", adpReposition, { passive: true });
    document.getElementById("alarm-editor-overlay")?.addEventListener("scroll", adpReposition, { passive: true });
    window.addEventListener("resize", adpReposition);
    // Close on outside click. The popover is moved onto the overlay while open,
    // so it is not a descendant of the trigger wrap.
    document.addEventListener("click", (e) => {
        if (!adp.open) return;
        const wrap = document.getElementById("alarm-datepicker-wrap");
        const popover = document.getElementById("alarm-datepicker-popover");
        if (wrap && wrap.contains(e.target)) return;
        if (popover && popover.contains(e.target)) return;
        adpClose();
    }, true);
    // ─────────────────────────────────────────────────────────────────────────

    function syncAlarmTimeControls(value = "09:00") {
        ensureAlarmTimeControls();
        const [rawHour, rawMinute] = String(value).split(":").map(Number);
        const hour24 = Number.isFinite(rawHour) ? Math.max(0, Math.min(23, rawHour)) : 9;
        const minuteValue = Number.isFinite(rawMinute) ? Math.max(0, Math.min(59, rawMinute)) : 0;
        const period = hour24 >= 12 ? "PM" : "AM";
        const hour12 = hour24 % 12 || 12;
        const hour = document.getElementById("alarm-edit-hour");
        const minute = document.getElementById("alarm-edit-minute");
        const periodControl = document.getElementById("alarm-edit-period");
        if (hour) hour.value = String(hour12).padStart(2, "0");
        if (minute) minute.value = String(minuteValue).padStart(2, "0");
        if (periodControl) periodControl.value = period;
        mountAlarmChoices();
        [hour, minute, periodControl].forEach((select) => syncAlarmChoice(select));
        syncAlarmTimeInput();
    }

    function syncAlarmTimeInput() {
        const hour = Number(document.getElementById("alarm-edit-hour")?.value) || 12;
        const minute = Number(document.getElementById("alarm-edit-minute")?.value) || 0;
        const period = document.getElementById("alarm-edit-period")?.value || "AM";
        let hour24 = hour % 12;
        if (period === "PM") hour24 += 12;
        const time = document.getElementById("alarm-edit-time");
        if (time) time.value = `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
        return time?.value || "09:00";
    }

    function syncAlarmEditorSchedule() {
        const repeat = document.getElementById("alarm-edit-repeat")?.value || "once";
        const hero = document.querySelector("#alarm-editor-overlay .alarm-form-hero");
        const dateWrap = document.getElementById("alarm-edit-date-wrap");
        const daysWrap = document.getElementById("alarm-edit-days-wrap");
        const showDate = repeat === "once";
        if (hero) hero.classList.toggle("is-once", showDate);
        if (dateWrap) dateWrap.hidden = !showDate;
        if (daysWrap) daysWrap.hidden = repeat !== "weekly";
    }

    const ALARM_ICONS = [
        "bell", "cake", "calendar", "heart", "phone", "star",
        "cash", "alert", "briefcase", "pill", "coffee", "dumbbell",
        "utensils", "moon", "clock", "plane", "home", "gift",
        "book", "flame", "music", "sun", "laptop", "trophy"
    ];

    function setAlarmEditorIcon(iconName) {
        const hidden = document.getElementById("alarm-edit-icon");
        const preview = document.getElementById("alarm-icon-preview");
        const icon = ALARM_ICONS.includes(iconName) ? iconName : "bell";
        if (hidden) hidden.value = icon;
        if (preview) {
            preview.setAttribute("data-ico", icon);
            if (window.ccIcons) window.ccIcons.replaceIcons(preview.parentElement);
        }
        if (alarmEditorDraft) alarmEditorDraft.icon = icon;
        closeAlarmIconPopover();
    }

    function openAlarmIconPopover() {
        const popover = document.getElementById("alarm-icon-popover");
        const trigger = document.getElementById("alarm-icon-trigger");
        if (!popover || !trigger) return;
        renderAlarmIconGrid();
        popover.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        repositionAlarmIconPopover();
    }

    function closeAlarmIconPopover() {
        const popover = document.getElementById("alarm-icon-popover");
        const trigger = document.getElementById("alarm-icon-trigger");
        if (popover) popover.hidden = true;
        if (trigger) trigger.setAttribute("aria-expanded", "false");
    }

    function repositionAlarmIconPopover() {
        const popover = document.getElementById("alarm-icon-popover");
        const trigger = document.getElementById("alarm-icon-trigger");
        if (!popover || !trigger || popover.hidden) return;
        const rect = trigger.getBoundingClientRect();
        const margin = 8;
        const popW = popover.offsetWidth || 284;
        let left = rect.left;
        if (left + popW > window.innerWidth - margin) {
            left = window.innerWidth - popW - margin;
        }
        left = Math.max(margin, left);
        popover.style.top = `${Math.round(rect.bottom + 6)}px`;
        popover.style.left = `${Math.round(left)}px`;
    }

    function renderAlarmIconGrid() {
        const grid = document.getElementById("alarm-icon-grid");
        if (!grid) return;
        const currentIcon = document.getElementById("alarm-edit-icon")?.value || "bell";
        grid.innerHTML = ALARM_ICONS.map((icon) => {
            const isSelected = icon === currentIcon;
            const tooltip = window.ccI18n ? window.ccI18n.t(`alarms.icon.${icon}`) : icon;
            return `
                <button type="button" class="alarm-icon-cell${isSelected ? " is-selected" : ""}" data-icon="${icon}" data-tooltip="${alarmEscape(tooltip)}" data-tooltip-dir="bottom" aria-label="${alarmEscape(tooltip)}">
                    <span data-ico="${icon}"></span>
                </button>
            `;
        }).join("");
        if (window.ccIcons) window.ccIcons.replaceIcons(grid);
    }

    function openAlarmEditor(alarm = null, options = {}) {
        const isExisting = options.isExisting !== false;
        alarmEditorId = alarm && isExisting ? alarm.id : null;
        alarmEditorDraft = alarm ? { ...alarm } : newAlarmDraft();
        const overlay = document.getElementById("alarm-editor-overlay");
        if (!overlay) return;

        const kickerEl = document.querySelector("#alarm-editor-overlay .alarms-kicker [data-i18n]");
        if (kickerEl) {
            kickerEl.textContent = alarmEditorId
                ? (window.ccI18n ? window.ccI18n.t("alarms.editor.editTitle").toUpperCase() : "EDIT ALARM")
                : (window.ccI18n ? window.ccI18n.t("alarms.editor.kicker") : "NEW ALARM");
        }

        const title = document.getElementById("alarm-editor-title");
        const time = document.getElementById("alarm-edit-time");
        const repeat = document.getElementById("alarm-edit-repeat");
        const message = document.getElementById("alarm-edit-message");
        const sound = document.getElementById("alarm-edit-sound");
        if (time) time.value = `${String(alarmEditorDraft.hour).padStart(2, "0")}:${String(alarmEditorDraft.minute).padStart(2, "0")}`;
        syncAlarmTimeControls(time?.value);
        if (!alarmEditorDraft.label) alarmEditorDraft.label = nextAlarmLabel(alarmEditorId);
        if (title) title.value = alarmEditorDraft.label;
        if (repeat) {
            repeat.value = alarmEditorDraft.repeatMode || (alarmEditorDraft.daysMask ? "weekly" : "once");
            syncAlarmChoice(repeat);
        }
        adpSetDate(alarmEditorDraft.date || alarmTodayIso());
        adpClose();
        if (message) message.value = alarmEditorDraft.message || "";
        if (sound) {
            const chosen = alarmEditorDraft.sound || "none";
            sound.value = [...sound.options].some((option) => option.value === chosen) ? chosen : "none";
        }
        syncAlarmSoundTrigger();
        const untilDismiss = !!alarmEditorDraft.soundUntilDismiss;
        const countRadio = document.getElementById("alarm-edit-repeat-count");
        const untilRadio = document.getElementById("alarm-edit-repeat-until");
        const countInput = document.getElementById("alarm-edit-sound-count");
        const pauseInput = document.getElementById("alarm-edit-sound-pause");
        if (countRadio) countRadio.checked = !untilDismiss;
        if (untilRadio) untilRadio.checked = untilDismiss;
        if (countInput) {
            const countVal = String(alarmEditorDraft.soundRepeatCount || 1);
            if (![...countInput.options].some((o) => o.value === countVal)) {
                const opt = document.createElement("option");
                opt.value = countVal;
                opt.textContent = countVal;
                countInput.appendChild(opt);
            }
            countInput.value = countVal;
            syncAlarmChoice(countInput);
        }
        if (pauseInput) {
            const pauseVal = String(alarmEditorDraft.soundPauseSecs ?? 1);
            if (![...pauseInput.options].some((o) => o.value === pauseVal)) {
                const opt = document.createElement("option");
                opt.value = pauseVal;
                const secUnit = window.ccI18n ? window.ccI18n.t("alarms.editor.soundSeconds") : "sec";
                opt.textContent = `${pauseVal} ${secUnit}`;
                pauseInput.appendChild(opt);
            }
            pauseInput.value = pauseVal;
            syncAlarmChoice(pauseInput);
        }
        const deleteAfter = document.getElementById("alarm-edit-delete-after");
        if (deleteAfter) deleteAfter.checked = !!alarmEditorDraft.deleteAfter;
        const voiceRead = document.getElementById("alarm-edit-voice");
        if (voiceRead) {
            const vr = alarmEditorDraft.voiceRead || "default";
            voiceRead.value = [...voiceRead.options].some((option) => option.value === vr) ? vr : "default";
            syncAlarmChoice(voiceRead);
        }
        const cloneBtn = document.getElementById("alarm-editor-clone");
        if (cloneBtn) cloneBtn.hidden = !alarmEditorId;
        const templateStatus = document.getElementById("alarm-template-status");
        if (templateStatus) templateStatus.hidden = true;
        syncAlarmSoundRepeat();
        document.querySelectorAll("#alarm-edit-days .alarm-day").forEach((day) => {
            const dayOn = (Number(alarmEditorDraft.daysMask) & Number(day.dataset.day)) !== 0;
            day.classList.toggle("on", dayOn);
            day.setAttribute("aria-pressed", String(dayOn));
        });
        setAlarmEditorFileLabel(alarmEditorDraft.customPath);
        syncAlarmEditorSchedule();
        const chosenIcon = alarmEditorDraft.icon || "bell";
        const iconHidden = document.getElementById("alarm-edit-icon");
        const iconPreview = document.getElementById("alarm-icon-preview");
        if (iconHidden) iconHidden.value = chosenIcon;
        if (iconPreview) {
            iconPreview.setAttribute("data-ico", chosenIcon);
            if (window.ccIcons) window.ccIcons.replaceIcons(iconPreview.parentElement);
        }
        closeAlarmIconPopover();
        overlay.hidden = false;
        requestAnimationFrame(() => overlay.classList.add("open"));
        setTimeout(() => document.getElementById("alarm-edit-hour")?.focus(), 30);
    }

    function closeAlarmEditor() {
        const overlay = document.getElementById("alarm-editor-overlay");
        if (!overlay) return;
        closeAlarmIconPopover();
        adpClose();
        closeAlarmSoundMenu();
        overlay.classList.remove("open");
        overlay.hidden = true;
        alarmEditorId = null;
        alarmEditorDraft = null;
    }

    function collectAlarmDraft() {
        const time = syncAlarmTimeInput();
        const [hour, minute] = time.split(":").map(Number);
        const repeatMode = document.getElementById("alarm-edit-repeat")?.value || "once";
        let daysMask = 0;
        document.querySelectorAll("#alarm-edit-days .alarm-day.on").forEach((day) => {
            daysMask |= Number(day.dataset.day);
        });
        daysMask = alarmMaskForMode(repeatMode, daysMask);
        if (repeatMode === "weekly" && !daysMask) {
            showAlarmNotice({
                label: alarmText("alarms.editor.days", "Days"),
                message: alarmText("alarms.card.noDays", "Choose at least one day"),
            });
            return null;
        }
        return {
            ...(alarmEditorDraft || newAlarmDraft()),
            icon: document.getElementById("alarm-edit-icon")?.value || "bell",
            label: document.getElementById("alarm-editor-title")?.value.trim() || nextAlarmLabel(alarmEditorId),
            message: document.getElementById("alarm-edit-message")?.value.trim() || "",
            hour: Number.isFinite(hour) ? hour : 9,
            minute: Number.isFinite(minute) ? minute : 0,
            repeatMode,
            date: document.getElementById("alarm-edit-date")?.value || alarmTodayIso(),
            daysMask,
            sound: document.getElementById("alarm-edit-sound")?.value || "none",
            snoozeMinutes: Math.max(1, Number(alarmEditorDraft?.snoozeMinutes) || 10),
            soundUntilDismiss: document.getElementById("alarm-edit-repeat-until")?.checked === true,
            soundRepeatCount: Math.max(1, Math.min(20, Number(document.getElementById("alarm-edit-sound-count")?.value) || 1)),
            soundPauseSecs: Math.max(0, Math.min(60, Number(document.getElementById("alarm-edit-sound-pause")?.value ?? 1))),
            voiceRead: document.getElementById("alarm-edit-voice")?.value || "default",
            deleteAfter: document.getElementById("alarm-edit-delete-after")?.checked === true,
            enabled: alarmEditorDraft?.enabled !== false,
        };
    }

    function saveAlarmFromEditor() {
        const draft = collectAlarmDraft();
        if (!draft) return;
        const list = Array.isArray(cfg.customAlarms) ? [...cfg.customAlarms] : [];
        const index = alarmEditorId
            ? list.findIndex((alarm, i) => alarmIdFor(alarm, i) === alarmEditorId)
            : -1;
        if (index >= 0) list[index] = draft;
        else list.push(draft);
        cfg.customAlarms = list;
        closeAlarmEditor();
        renderAlarmsView();
        window.cc.saveSettings({ customAlarms: list }).catch(console.error);
    }

    function updateAlarmById(id, patch) {
        const list = (Array.isArray(cfg.customAlarms) ? cfg.customAlarms : []).map((alarm, index) => {
            return alarmIdFor(alarm, index) === id ? { ...alarm, ...patch } : alarm;
        });
        cfg.customAlarms = list;
        renderAlarmsView();
        window.cc.saveSettings({ customAlarms: list }).catch(console.error);
    }

    function deleteAlarmById(id) {
        const list = (Array.isArray(cfg.customAlarms) ? cfg.customAlarms : []).filter((alarm, index) => alarmIdFor(alarm, index) !== id);
        cfg.customAlarms = list;
        renderAlarmsView();
        window.cc.saveSettings({ customAlarms: list }).catch(console.error);
    }

    function cloneLabel(label) {
        const suffix = alarmText("alarms.clone.suffix", "copy");
        const mark = ` (${suffix})`;
        const raw = (label || "").trim() || alarmText("alarms.notice.title", "Alarm");
        const stem = raw.toLowerCase().endsWith(mark.toLowerCase())
            ? raw.slice(0, raw.length - mark.length).trim()
            : raw;
        const used = new Set(
            (Array.isArray(cfg.customAlarms) ? cfg.customAlarms : [])
                .map((alarm) => alarmDisplayLabel(alarm).trim().toLowerCase()),
        );
        for (let n = 1; n < 100; n++) {
            const candidate = (n === 1 ? `${stem}${mark}` : `${stem}${mark} ${n}`).slice(0, 48);
            if (!used.has(candidate.toLowerCase())) return candidate;
        }
        return `${stem}${mark}`.slice(0, 48);
    }

    function insertClonedAlarm(source) {
        const copy = {
            ...source,
            id: `alarm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            label: cloneLabel(alarmDisplayLabel(source)),
            enabled: source.enabled !== false,
        };
        const list = [...(Array.isArray(cfg.customAlarms) ? cfg.customAlarms : []), copy];
        cfg.customAlarms = list;
        closeAlarmEditor();
        renderAlarmsView();
        window.cc.saveSettings({ customAlarms: list }).catch(console.error);
        requestAnimationFrame(() => {
            const card = document.querySelector(`[data-alarm-id="${CSS.escape(copy.id)}"]`);
            if (!card) return;
            card.classList.add("is-fresh");
            card.scrollIntoView({ block: "nearest" });
            window.setTimeout(() => card.classList.remove("is-fresh"), 1600);
        });
    }

    function cloneAlarmFromEditor() {
        const draft = collectAlarmDraft();
        if (!draft) return;
        insertClonedAlarm(draft);
    }

    function saveTemplateFromEditor() {
        const draft = collectAlarmDraft();
        if (!draft) return;
        const templates = Array.isArray(cfg.alarmTemplates) ? [...cfg.alarmTemplates] : [];
        const labelKey = (draft.label || "").trim().toLowerCase();
        const existing = templates.findIndex((item) => (item.label || "").trim().toLowerCase() === labelKey);
        const stored = {
            ...draft,
            id: existing >= 0 && templates[existing].id
                ? templates[existing].id
                : `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            enabled: false,
        };
        if (existing >= 0) templates[existing] = stored;
        else templates.unshift(stored);
        const capped = templates.slice(0, 24);
        cfg.alarmTemplates = capped;
        renderAlarmTemplates();
        window.cc.saveSettings({ alarmTemplates: capped }).catch(console.error);
        const templateStatus = document.getElementById("alarm-template-status");
        const templateStatusText = document.getElementById("alarm-template-status-text");
        if (templateStatusText) templateStatusText.textContent = alarmText("alarms.templates.saved", "Template saved");
        if (templateStatus) templateStatus.hidden = false;
    }

    function openAlarmFromTemplate(template) {
        if (!template) return;
        const { id, ...rest } = template;
        openAlarmEditor(newAlarmDraft({ ...rest, enabled: true }), { isExisting: false });
    }

    function deleteAlarmTemplate(id) {
        const templates = (Array.isArray(cfg.alarmTemplates) ? cfg.alarmTemplates : [])
            .filter((item) => item.id !== id);
        cfg.alarmTemplates = templates;
        renderAlarmTemplates();
        window.cc.saveSettings({ alarmTemplates: templates }).catch(console.error);
    }

    function renderAlarmTemplates() {
        const wrap = document.getElementById("alarm-templates");
        const list = document.getElementById("alarm-templates-list");
        if (!wrap || !list) return;
        const templates = Array.isArray(cfg.alarmTemplates) ? cfg.alarmTemplates : [];
        wrap.hidden = templates.length === 0;
        list.replaceChildren();
        templates.forEach((template) => {
            const row = document.createElement("div");
            row.className = "alarm-template";

            const use = document.createElement("button");
            use.type = "button";
            use.className = "alarm-template-use";
            use.dataset.templateId = template.id || "";

            const name = document.createElement("strong");
            name.textContent = (template.label || "").trim() || alarmText("alarms.notice.title", "Alarm");
            const meta = document.createElement("span");
            meta.textContent = `${alarmTimeString(template.hour, template.minute)} · ${alarmRepeatLabel(template)}`;
            use.append(name, meta);

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "alarm-template-remove";
            remove.dataset.templateRemove = template.id || "";
            remove.setAttribute("aria-label", alarmText("alarms.templates.remove", "Remove template"));
            const icon = document.createElement("span");
            icon.setAttribute("data-ico", "x");
            remove.append(icon);

            row.append(use, remove);
            list.append(row);
        });
        if (window.ccIcons) window.ccIcons.replaceIcons(list);
    }

    function showAlarmNotice(payload = {}) {
        const notice = document.getElementById("alarm-notice");
        if (!notice) return;
        alarmNoticeAlarm = payload;
        const title = document.getElementById("alarm-notice-title");
        const message = document.getElementById("alarm-notice-message");
        const snooze = document.getElementById("alarm-notice-snooze");
        const takeover = !!payload.alarmId;
        notice.classList.toggle("is-takeover", takeover);
        const noticeIcon = notice.querySelector(".alarm-notice-icon");
        if (noticeIcon) {
            const ico = payload.icon || "bell";
            noticeIcon.innerHTML = `<span data-ico="${alarmEscape(ico)}"></span>`;
            if (window.ccIcons) window.ccIcons.replaceIcons(noticeIcon);
        }
        if (title) title.textContent = alarmDisplayLabel({ label: payload.label });
        if (message) {
            const text = (payload.message || "").trim();
            message.textContent = text || (takeover ? "" : alarmText("alarms.notice.now", "It's time"));
            message.hidden = takeover && !text;
        }
        if (snooze) {
            const wrap = document.getElementById("alarm-notice-snooze-wrap");
            if (wrap) wrap.hidden = !takeover;
            const mins = document.getElementById("alarm-notice-snooze-mins");
            if (mins) {
                const def = String(Number(payload.snoozeMinutes) || 10);
                mins.value = [...mins.options].some((option) => option.value === def) ? def : "10";
            }
            const label = snooze.querySelector("span");
            if (label) label.textContent = alarmText("alarms.notice.snooze", "Snooze");
        }
        const dismiss = document.getElementById("alarm-notice-dismiss");
        if (dismiss) {
            if (takeover) dismiss.removeAttribute("data-tooltip");
            else dismiss.setAttribute("data-tooltip", alarmText("alarms.notice.dismiss", "Dismiss alarm"));
        }
        notice.hidden = false;
        refreshAlarmStageClock();
        if (takeover) requestAnimationFrame(() => dismiss?.focus());
        clearTimeout(alarmNoticeTimer);
        alarmNoticeTimer = null;
        // A real alarm stays until the user snoozes or dismisses it.
        // Validation hints still fade on their own.
        if (!payload.alarmId) {
            alarmNoticeTimer = setTimeout(() => {
                notice.hidden = true;
                alarmNoticeAlarm = null;
            }, 12000);
        }
    }

    function hideAlarmNotice() {
        const notice = document.getElementById("alarm-notice");
        if (alarmNoticeAlarm?.alarmId && window.audioEngine?.stopAlarmAlert) {
            window.audioEngine.stopAlarmAlert();
        }
        if (notice) {
            notice.hidden = true;
            notice.classList.remove("is-takeover");
            const noticeIcon = notice.querySelector(".alarm-notice-icon");
            if (noticeIcon) {
                noticeIcon.innerHTML = '<span data-ico="bell"></span>';
                if (window.ccIcons) window.ccIcons.replaceIcons(noticeIcon);
            }
        }
        clearTimeout(alarmNoticeTimer);
        alarmNoticeAlarm = null;
    }

    async function dismissAlarmNotice() {
        const payload = alarmNoticeAlarm;
        const id = payload?.alarmId;
        hideAlarmNotice();
        if (!id || !window.cc?.dismissAlarm) return;
        try {
            await window.cc.dismissAlarm(id);
        } catch (err) {
            console.error(err);
            if (payload.deleteAfter) deleteAlarmById(id);
        }
    }

    function syncAlarmSoundRepeat() {
        const until = document.getElementById("alarm-edit-repeat-until")?.checked === true;
        const countSelect = document.getElementById("alarm-edit-sound-count");
        if (countSelect) {
            countSelect.disabled = until;
            const trigger = countSelect.previousElementSibling;
            if (trigger && trigger.classList.contains("alarm-choice-trigger")) {
                trigger.classList.toggle("is-dimmed", until);
            }
        }
    }

    let alarmConfirmCallback = null;

    function openAlarmConfirm(onOk) {
        alarmConfirmCallback = onOk;
        const overlay = document.getElementById("alarm-confirm-overlay");
        if (!overlay) return;
        overlay.hidden = false;
        requestAnimationFrame(() => {
            overlay.classList.add("open");
            document.getElementById("alarm-confirm-ok")?.focus();
        });
    }

    function closeAlarmConfirm() {
        const overlay = document.getElementById("alarm-confirm-overlay");
        if (overlay) {
            overlay.classList.remove("open");
            overlay.hidden = true;
        }
        alarmConfirmCallback = null;
    }

    function wireAlarmView() {
        document.getElementById("alarms-overview-signal")?.addEventListener("click", () => {
            openSettings("time");
            requestAnimationFrame(() => {
                document.getElementById("s-sec-chimes")?.scrollIntoView({ block: "start" });
            });
        });

        const add = document.getElementById("alarms-add");
        const emptyAdd = document.getElementById("alarms-empty-add");
        add?.addEventListener("click", () => openAlarmEditor());
        emptyAdd?.addEventListener("click", () => openAlarmEditor());
        document.querySelectorAll(".alarm-preset[data-preset]").forEach((button) => {
            button.addEventListener("click", () => openAlarmEditor(alarmPreset(button.dataset.preset), { isExisting: false }));
        });

        const list = document.getElementById("alarms-list");
        list?.addEventListener("click", (event) => {
            const action = event.target.closest("[data-action]")?.dataset.action;
            const card = event.target.closest("[data-alarm-id]");
            if (!action || !card) return;
            const id = card.dataset.alarmId;
            const index = (cfg.customAlarms || []).findIndex((alarm, i) => alarmIdFor(alarm, i) === id);
            const alarm = index >= 0 ? cfg.customAlarms[index] : null;
            if (!alarm) return;
            if (action === "toggle") updateAlarmById(id, { enabled: !alarm.enabled });
            if (action === "edit") openAlarmEditor({ ...alarm, id }, { isExisting: true });
            if (action === "delete") openAlarmConfirm(() => deleteAlarmById(id));
        });

        ensureAlarmTimeControls();
        ["alarm-edit-hour", "alarm-edit-minute", "alarm-edit-period"].forEach((id) => {
            document.getElementById(id)?.addEventListener("change", syncAlarmTimeInput);
        });
        document.getElementById("alarm-edit-repeat")?.addEventListener("change", syncAlarmEditorSchedule);
        // WebView2 shows the Windows "Saved info" popup on normal text fields.
        // Keeping them readonly until focus stops that panel; typing still works.
        ["alarm-editor-title", "alarm-edit-message"].forEach((id) => {
            const field = document.getElementById(id);
            if (!field) return;
            field.addEventListener("focus", () => {
                window.setTimeout(() => field.removeAttribute("readonly"), 0);
            });
            field.addEventListener("blur", () => field.setAttribute("readonly", "readonly"));
        });
        // Pencil affordance next to the alarm name: the input is readonly
        // until focus (WebView2 quirk), so the click must unlock it first.
        document.getElementById("alarm-editor-rename")?.addEventListener("click", () => {
            const field = document.getElementById("alarm-editor-title");
            if (!field) return;
            field.removeAttribute("readonly");
            field.focus();
            field.select();
        });
        document.querySelectorAll("#alarm-edit-days .alarm-day").forEach((day) => {
            day.addEventListener("click", () => {
                day.classList.toggle("on");
                day.setAttribute("aria-pressed", String(day.classList.contains("on")));
            });
        });
        document.getElementById("alarm-editor-save")?.addEventListener("click", saveAlarmFromEditor);
        document.getElementById("alarm-editor-clone")?.addEventListener("click", cloneAlarmFromEditor);
        document.getElementById("alarm-editor-template")?.addEventListener("click", saveTemplateFromEditor);
        document.getElementById("alarm-templates-list")?.addEventListener("click", (event) => {
            const remove = event.target.closest("[data-template-remove]");
            if (remove) {
                deleteAlarmTemplate(remove.dataset.templateRemove);
                return;
            }
            const use = event.target.closest("[data-template-id]");
            if (!use) return;
            const template = (cfg.alarmTemplates || []).find((item) => item.id === use.dataset.templateId);
            openAlarmFromTemplate(template);
        });
        document.getElementById("alarm-icon-trigger")?.addEventListener("click", (e) => {
            e.stopPropagation();
            const popover = document.getElementById("alarm-icon-popover");
            if (popover && !popover.hidden) {
                closeAlarmIconPopover();
            } else {
                openAlarmIconPopover();
            }
        });
        document.getElementById("alarm-icon-grid")?.addEventListener("click", (e) => {
            const cell = e.target.closest(".alarm-icon-cell");
            if (cell && cell.dataset.icon) {
                setAlarmEditorIcon(cell.dataset.icon);
            }
        });
        document.addEventListener("pointerdown", (event) => {
            const popover = document.getElementById("alarm-icon-popover");
            if (!popover || popover.hidden) return;
            if (event.target.closest("#alarm-icon-popover, #alarm-icon-trigger")) return;
            closeAlarmIconPopover();
        });
        window.addEventListener("resize", repositionAlarmIconPopover);

        document.getElementById("alarm-editor-close")?.addEventListener("click", closeAlarmEditor);
        document.getElementById("alarm-edit-repeat-count")?.addEventListener("change", syncAlarmSoundRepeat);
        document.getElementById("alarm-edit-repeat-until")?.addEventListener("change", syncAlarmSoundRepeat);
        mountAlarmChoices();
        document.getElementById("alarm-sound-trigger")?.addEventListener("click", () => {
            const trigger = document.getElementById("alarm-sound-trigger");
            const select = document.getElementById("alarm-edit-sound");
            openAlarmChoiceMenu(select, trigger, (value) => {
                rememberAlarmSound(value);
                syncAlarmSoundTrigger();
            });
        });
        document.addEventListener("pointerdown", (event) => {
            const menu = document.getElementById("alarm-sound-menu");
            if (!menu || menu.hidden) return;
            if (event.target.closest("#alarm-sound-menu, #alarm-sound-trigger, .alarm-choice-trigger")) return;
            closeAlarmSoundMenu();
        });
        document.getElementById("alarm-editor-body")?.addEventListener("scroll", closeAlarmSoundMenu);
        document.getElementById("alarm-edit-file")?.addEventListener("click", async () => {
            const path = await window.cc.openFileDialog(["mp3", "wav"]);
            if (path && alarmEditorDraft) {
                alarmEditorDraft.customPath = path;
                setAlarmEditorFileLabel(path);
            }
        });
        document.getElementById("alarm-edit-file-clear")?.addEventListener("click", (event) => {
            event.stopPropagation();
            if (!alarmEditorDraft) return;
            alarmEditorDraft.customPath = null;
            setAlarmEditorFileLabel(null);
        });
        document.getElementById("alarm-edit-test")?.addEventListener("click", () => {
            if (!alarmCanTestSound() || !window.audioEngine) return;
            const path = alarmCustomPath();
            const sound = document.getElementById("alarm-edit-sound")?.value || "none";
            const volume = cfg.alarmVolume || 0.75;
            window.audioEngine.stopAlarmFile?.();
            if (path) window.audioEngine.playAlarmFile(path, volume);
            else window.audioEngine.chime(sound, volume);
        });
        document.getElementById("alarm-notice-dismiss")?.addEventListener("click", () => {
            if (alarmNoticeAlarm?.alarmId) dismissAlarmNotice();
            else hideAlarmNotice();
        });
        document.getElementById("alarm-notice-snooze")?.addEventListener("click", async () => {
            if (alarmNoticeAlarm?.alarmId && window.cc.snoozeAlarm) {
                const mins = Number(document.getElementById("alarm-notice-snooze-mins")?.value)
                    || Number(alarmNoticeAlarm.snoozeMinutes) || 10;
                await window.cc.snoozeAlarm(alarmNoticeAlarm.alarmId, mins);
            }
            hideAlarmNotice();
        });
        document.getElementById("alarm-confirm-ok")?.addEventListener("click", async () => {
            const cb = alarmConfirmCallback;
            closeAlarmConfirm();
            if (cb) await cb();
        });
        document.getElementById("alarm-confirm-cancel")?.addEventListener("click", closeAlarmConfirm);
        document.getElementById("alarm-confirm-overlay")?.addEventListener("click", (event) => {
            if (event.target.id === "alarm-confirm-overlay") closeAlarmConfirm();
        });
        document.addEventListener("keydown", (event) => {
            if (event.target.closest?.(":is(select:open)")) return;
            const confirm = document.getElementById("alarm-confirm-overlay");
            const confirmOpen = confirm && !confirm.hidden;
            if (event.key === "Enter" && confirmOpen) {
                event.preventDefault();
                event.stopPropagation();
                const canceling = event.target?.id === "alarm-confirm-cancel";
                if (canceling) closeAlarmConfirm();
                else document.getElementById("alarm-confirm-ok")?.click();
                return;
            }
            if (event.key !== "Escape") return;
            const notice = document.getElementById("alarm-notice");
            if (alarmNoticeAlarm?.alarmId && notice && !notice.hidden) {
                dismissAlarmNotice();
                return;
            }
            if (confirmOpen) {
                closeAlarmConfirm();
                return;
            }
            if (document.getElementById("alarm-editor-overlay")?.hidden) return;
            const iconPopover = document.getElementById("alarm-icon-popover");
            if (iconPopover && !iconPopover.hidden) {
                closeAlarmIconPopover();
                return;
            }
            const soundMenu = document.getElementById("alarm-sound-menu");
            if (soundMenu && !soundMenu.hidden) {
                closeAlarmSoundMenu();
                return;
            }
            if (adp.open) {
                adpClose();
                return;
            }
            closeAlarmEditor();
        });
    }

    wireAlarmView();

    // Accent tint — shared engine in shared/tint.js. The structural
    // palette never changes; only the accent family and the kissed
    // panels do.
    function applyTint(t) {
        const id = window.CCTint.apply(t);
        document.querySelectorAll(".tint-swatch").forEach((d) => {
            const isOn = d.dataset.tint === id;
            d.classList.toggle("on", isOn);
            d.setAttribute("aria-pressed", String(isOn));
        });
    }

    // Build the tint swatch grid once at boot; applySettings keeps
    // the selection in sync and ccI18n translates the tooltips.
    (function buildTintSwatches() {
        const grid = document.getElementById("tint-grid");
        const onbRow = document.getElementById("onb-tint-row");
        window.CCTint.PRESETS.forEach((p) => {
            for (const container of [grid, onbRow]) {
                if (!container) continue;
                const sw = document.createElement("button");
                sw.type = "button";
                sw.className = "tint-swatch";
                sw.dataset.tint = p.id;
                sw.style.background = window.CCTint.normalizeSeed(p.seed);
                sw.setAttribute(
                    "data-i18n-attr",
                    `data-tooltip:settings.appearance.tint.${p.id},aria-label:settings.appearance.tint.${p.id}`,
                );
                sw.setAttribute("data-tooltip-dir", "up");
                sw.setAttribute("data-tooltip", p.id);
                sw.addEventListener("click", () => {
                    if (!sw.closest("#onb-tint-row")) {
                        window.cc.saveSettings({ theme: p.id });
                        applyTint(p.id);
                        return;
                    }
                    const previous = (cfg && cfg.theme) || "cyan";
                    applyTint(p.id);
                    void saveOnboardingChoice({ theme: p.id }).then((saved) => {
                        if (!saved) applyTint(previous);
                    });
                });
                container.appendChild(sw);
            }
        });
    })();

    // First-run onboarding wizard + replay from Settings -> General
    let onboardingStep = 0;
    let onboardingOpenedOnBoot = false;
    let onboardingReturnFocus = null;
    let onboardingBusy = false;

    function syncOnboardingControls() {
        const effectiveLang = window.ccI18n.getEffectiveLang();
        const storedLang = (cfg && cfg.language) || "auto";
        const activeLang = storedLang === "auto" ? effectiveLang : storedLang;
        document.querySelectorAll("[data-onb-lang]").forEach((btn) => {
            btn.classList.toggle("is-active", btn.dataset.onbLang === activeLang);
        });
        const fmt = (cfg && cfg.clockFormat) || "24h";
        document.querySelectorAll("[data-onb-fmt]").forEach((btn) => {
            btn.classList.toggle("is-active", btn.dataset.onbFmt === fmt);
        });
        const startMini = cfg && cfg.startInMiniMode === true;
        document.querySelectorAll("[data-onb-launch]").forEach((btn) => {
            const wantMini = btn.dataset.onbLaunch === "mini";
            btn.classList.toggle("is-active", startMini ? wantMini : !wantMini);
        });
        syncPressedGroups();
    }

    function hideOnboardingError() {
        const error = document.getElementById("onb-error");
        if (!error) return;
        error.hidden = true;
        error.textContent = "";
    }

    function showOnboardingError() {
        const error = document.getElementById("onb-error");
        if (!error) return;
        error.textContent = window.ccI18n
            ? window.ccI18n.t("onboarding.saveError")
            : "Could not save your changes. Try again.";
        error.hidden = false;
        const body = error.closest(".onb-body");
        if (body) body.scrollTop = 0;
    }

    function focusOnboardingHeading() {
        const panel = document.querySelector(`[data-onb-step="${onboardingStep}"]`);
        const heading = panel?.querySelector(".onb-title");
        const modal = document.getElementById("onb-modal");
        if (heading?.id && modal) modal.setAttribute("aria-labelledby", heading.id);
        if (heading) heading.focus({ preventScroll: true });
        const live = document.getElementById("onb-step-live");
        if (live && heading) live.textContent = heading.textContent || "";
    }

    function setOnboardingStep(step, { focus = true } = {}) {
        onboardingStep = Math.max(0, Math.min(2, step));
        document.querySelectorAll("[data-onb-step]").forEach((panel) => {
            panel.hidden = Number(panel.dataset.onbStep) !== onboardingStep;
        });
        document.querySelectorAll("[data-onb-dot]").forEach((dot) => {
            const idx = Number(dot.dataset.onbDot);
            const active = idx === onboardingStep;
            dot.classList.toggle("is-active", active);
            dot.classList.toggle("is-done", idx < onboardingStep);
            if (active) dot.setAttribute("aria-current", "step");
            else dot.removeAttribute("aria-current");
        });
        const backBtn = document.getElementById("onb-back");
        const nextBtn = document.getElementById("onb-next");
        const finishBtn = document.getElementById("onb-finish");
        if (backBtn) backBtn.hidden = onboardingStep === 0;
        if (nextBtn) nextBtn.hidden = onboardingStep === 2;
        if (finishBtn) finishBtn.hidden = onboardingStep !== 2;
        const body = document.querySelector("#onb-modal .onb-body");
        if (body) body.scrollTop = 0;
        if (focus) focusOnboardingHeading();
    }

    function advanceOnboarding() {
        if (onboardingBusy) return;
        if (onboardingStep < 2) setOnboardingStep(onboardingStep + 1);
        else void closeOnboarding();
    }

    async function saveOnboardingChoice(patch) {
        if (onboardingBusy) return null;
        hideOnboardingError();
        try {
            const saved = await window.cc.saveSettings(patch);
            if (saved && typeof saved === "object") cfg = saved;
            else Object.assign(cfg || (cfg = {}), patch);
            syncOnboardingControls();
            return saved || cfg;
        } catch (err) {
            showOnboardingError();
            console.error("Onboarding save failed:", err);
            return null;
        }
    }

    function openOnboarding() {
        const overlay = document.getElementById("onb-overlay");
        if (!overlay) return;
        const active = document.activeElement;
        if (
            active instanceof HTMLElement &&
            active !== document.body &&
            !overlay.contains(active)
        ) {
            onboardingReturnFocus = active;
        }
        onboardingBusy = false;
        hideOnboardingError();
        syncOnboardingControls();
        setOnboardingStep(0, { focus: false });
        overlay.inert = false;
        overlay.hidden = false;
        const appRoot = document.querySelector(".app");
        if (appRoot) appRoot.inert = true;
        requestAnimationFrame(() => focusOnboardingHeading());
    }

    async function closeOnboarding() {
        const overlay = document.getElementById("onb-overlay");
        if (!overlay || overlay.hidden || onboardingBusy) return;
        const needsSave = !cfg || cfg.onboardingDone !== true;
        const modal = document.getElementById("onb-modal");
        if (needsSave) {
            hideOnboardingError();
            onboardingBusy = true;
            if (modal) modal.setAttribute("aria-busy", "true");
            try {
                const saved = await window.cc.saveSettings({ onboardingDone: true });
                if (saved && typeof saved === "object") cfg = saved;
                else Object.assign(cfg || (cfg = {}), { onboardingDone: true });
            } catch (err) {
                onboardingBusy = false;
                if (modal) modal.removeAttribute("aria-busy");
                showOnboardingError();
                console.error("Onboarding completion save failed:", err);
                return;
            }
            onboardingBusy = false;
            if (modal) modal.removeAttribute("aria-busy");
        }
        overlay.hidden = true;
        overlay.inert = true;
        const appRoot = document.querySelector(".app");
        if (appRoot) appRoot.inert = false;
        hideOnboardingError();
        const returnFocus = onboardingReturnFocus;
        onboardingReturnFocus = null;
        const target = returnFocus && returnFocus.isConnected
            ? returnFocus
            : document.getElementById("tbar-btn-settings");
        if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
    }

    (function initOnboardingModal() {
        const langGrid = document.getElementById("onb-lang-grid");
        if (langGrid && window.ccI18n && Array.isArray(window.ccI18n.LANGUAGE_OPTIONS)) {
            window.ccI18n.LANGUAGE_OPTIONS.forEach((opt) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "onb-choice-btn";
                btn.dataset.onbLang = opt.value;
                btn.textContent = opt.label;
                btn.addEventListener("click", () => {
                    void saveOnboardingChoice({ language: opt.value });
                });
                langGrid.appendChild(btn);
            });
        }
        document.querySelectorAll("[data-onb-fmt]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const nextFmt = btn.dataset.onbFmt;
                void saveOnboardingChoice({ clockFormat: nextFmt, miniClockFormat: nextFmt });
            });
        });
        document.querySelectorAll("[data-onb-launch]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const startMini = btn.dataset.onbLaunch === "mini";
                void saveOnboardingChoice({ startInMiniMode: startMini });
            });
        });
        document.getElementById("onb-back")?.addEventListener("click", () => setOnboardingStep(onboardingStep - 1));
        document.getElementById("onb-next")?.addEventListener("click", () => setOnboardingStep(onboardingStep + 1));
        document.getElementById("onb-skip")?.addEventListener("click", () => { void closeOnboarding(); });
        document.getElementById("onb-finish")?.addEventListener("click", () => { void closeOnboarding(); });
        document.getElementById("onb-close")?.addEventListener("click", () => { void closeOnboarding(); });
        document.getElementById("onb-overlay")?.addEventListener("mousedown", (event) => {
            if (event.button === 0 && event.target === event.currentTarget) void closeOnboarding();
        });
        document.getElementById("s-btn-welcome-guide")?.addEventListener("click", () => {
            if (typeof closeSettings === "function") closeSettings();
            openOnboarding();
        });
        document.addEventListener("keydown", (event) => {
            const overlay = document.getElementById("onb-overlay");
            if (!overlay || overlay.hidden || event.defaultPrevented || event.isComposing) return;
            if (event.key === "Escape") {
                if (event.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
                event.preventDefault();
                void closeOnboarding();
                return;
            }
            if (event.key === "Enter") {
                if (
                    event.getModifierState &&
                    (
                        event.getModifierState("Control") ||
                        event.getModifierState("Alt") ||
                        event.getModifierState("Meta") ||
                        event.getModifierState("Shift")
                    )
                ) return;
                const active = document.activeElement;
                if (!active || !overlay.contains(active)) return;
                if (active.closest?.('button, a[href], input, select, textarea, [contenteditable="true"], [role="button"], [role="radio"], [role="checkbox"], [role="switch"]')) return;
                event.preventDefault();
                advanceOnboarding();
                return;
            }
            if (event.key !== "Tab") return;
            const focusables = [...overlay.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            )].filter((el) => el.getClientRects().length > 0);
            if (!focusables.length) {
                event.preventDefault();
                return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = document.activeElement;
            const index = focusables.indexOf(active);
            if (index < 0) {
                event.preventDefault();
                if (active && overlay.contains(active)) {
                    const before = event.shiftKey
                        ? [...focusables].reverse().find((el) => active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)
                        : null;
                    const after = event.shiftKey
                        ? null
                        : focusables.find((el) => active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
                    (event.shiftKey ? before || last : after || first).focus();
                } else {
                    (event.shiftKey ? last : first).focus();
                }
            } else if (event.shiftKey && index === 0) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && index === focusables.length - 1) {
                event.preventDefault();
                first.focus();
            }
        });
    })();

    // ══════════════════════════════════════════════════════════════
    // ALARM SCHEDULER TIME HELPERS
    // ══════════════════════════════════════════════════════════════
    function buildAlarmSchedTimeOptions() {
        const is12 = cfg.clockFormat === '12h';
        ['start', 'end'].forEach(prefix => {
            const hSel = document.getElementById(`s-alarm-sched-${prefix}-h`);
            const mSel = document.getElementById(`s-alarm-sched-${prefix}-m`);
            const apSel = document.getElementById(`s-alarm-sched-${prefix}-ap`);
            if (!hSel || !mSel || !apSel) return;
            hSel.innerHTML = '';
            const hStart = is12 ? 1 : 0, hEnd = is12 ? 12 : 23;
            for (let h = hStart; h <= hEnd; h++) {
                const o = document.createElement('option');
                o.value = String(h); o.textContent = pad(h);
                hSel.appendChild(o);
            }
            if (!mSel.options.length) {
                for (let m = 0; m <= 59; m++) {
                    const o = document.createElement('option');
                    o.value = String(m); o.textContent = pad(m);
                    mSel.appendChild(o);
                }
            }
            apSel.style.display = is12 ? '' : 'none';
        });
    }
    function setAlarmSchedTime(prefix, hhmm) {
        const [H, M] = (hhmm || '08:00').split(':').map(Number);
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById(`s-alarm-sched-${prefix}-h`);
        const mSel = document.getElementById(`s-alarm-sched-${prefix}-m`);
        const apSel = document.getElementById(`s-alarm-sched-${prefix}-ap`);
        if (!hSel) return;
        mSel.value = String(M);
        if (is12) {
            let h12 = H % 12; if (h12 === 0) h12 = 12;
            hSel.value = String(h12);
            apSel.value = H >= 12 ? 'PM' : 'AM';
        } else {
            hSel.value = String(H);
        }
    }
    function getAlarmSchedTime(prefix) {
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById(`s-alarm-sched-${prefix}-h`);
        const mSel = document.getElementById(`s-alarm-sched-${prefix}-m`);
        const apSel = document.getElementById(`s-alarm-sched-${prefix}-ap`);
        if (!hSel) return '08:00';
        let H = parseInt(hSel.value, 10);
        const M = parseInt(mSel.value, 10);
        if (is12) {
            if (apSel.value === 'AM') { if (H === 12) H = 0; }
            else { if (H !== 12) H += 12; }
        }
        return pad(H) + ':' + pad(M);
    }

    // ══════════════════════════════════════════════════════════════
    // VOICE ANNOUNCER HELPERS
    // ══════════════════════════════════════════════════════════════
    function buildVoiceQuietTimeOptions() {
        const is12 = cfg.clockFormat === '12h';
        ['start', 'end'].forEach(prefix => {
            const hSel = document.getElementById(`s-voice-quiet-${prefix}-h`);
            const mSel = document.getElementById(`s-voice-quiet-${prefix}-m`);
            const apSel = document.getElementById(`s-voice-quiet-${prefix}-ap`);
            if (!hSel || !mSel) return;
            hSel.innerHTML = '';
            const hStart = is12 ? 1 : 0, hEnd = is12 ? 12 : 23;
            for (let h = hStart; h <= hEnd; h++) {
                const o = document.createElement('option');
                o.value = String(h); o.textContent = pad(h);
                hSel.appendChild(o);
            }
            if (!mSel.options.length) {
                for (let m = 0; m <= 59; m++) {
                    const o = document.createElement('option');
                    o.value = String(m); o.textContent = pad(m);
                    mSel.appendChild(o);
                }
            }
            if (apSel) apSel.style.display = is12 ? '' : 'none';
        });
    }

    function setVoiceQuietTime(prefix, hhmm) {
        const defaultTime = prefix === 'start' ? '22:00' : '08:00';
        const [H, M] = (hhmm || defaultTime).split(':').map(Number);
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById(`s-voice-quiet-${prefix}-h`);
        const mSel = document.getElementById(`s-voice-quiet-${prefix}-m`);
        const apSel = document.getElementById(`s-voice-quiet-${prefix}-ap`);
        if (!hSel) return;
        if (mSel) mSel.value = String(isNaN(M) ? 0 : M);
        const validH = isNaN(H) ? (prefix === 'start' ? 22 : 8) : H;
        if (is12) {
            let h12 = validH % 12; if (h12 === 0) h12 = 12;
            hSel.value = String(h12);
            if (apSel) apSel.value = validH >= 12 ? 'PM' : 'AM';
        } else {
            hSel.value = String(validH);
        }
    }

    function getVoiceQuietTime(prefix) {
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById(`s-voice-quiet-${prefix}-h`);
        const mSel = document.getElementById(`s-voice-quiet-${prefix}-m`);
        const apSel = document.getElementById(`s-voice-quiet-${prefix}-ap`);
        if (!hSel) return prefix === 'start' ? '22:00' : '08:00';
        let H = parseInt(hSel.value, 10);
        const M = mSel ? parseInt(mSel.value, 10) : 0;
        if (is12 && apSel) {
            if (apSel.value === 'AM') { if (H === 12) H = 0; }
            else { if (H !== 12) H += 12; }
        }
        return pad(H) + ':' + pad(M);
    }

    function populateVoiceSelectOptions() {
        const sel = document.getElementById('s-voice-select');
        if (!sel) return;
        const currentVal = sel.value;
        const va = cfg.voiceAnnouncer || {};
        const savedVal = va.voiceName || va.voiceGender || 'auto';

        sel.querySelector('optgroup')?.remove();

        if (window.VoiceAnnouncer) {
            const voices = window.VoiceAnnouncer.getVoices();
            if (voices && voices.length > 0) {
                const grp = document.createElement('optgroup');
                grp.label = window.ccI18n ? (window.ccI18n.t("voice.voice") || "Voices") : "Voices";
                voices.forEach(v => {
                    const opt = document.createElement('option');
                    opt.value = v.name;
                    opt.textContent = `${v.name} (${v.lang})`;
                    grp.appendChild(opt);
                });
                sel.appendChild(grp);
            }
        }

        if (savedVal && Array.from(sel.options).some(o => o.value === savedVal)) {
            sel.value = savedVal;
        } else if (currentVal && Array.from(sel.options).some(o => o.value === currentVal)) {
            sel.value = currentVal;
        } else {
            sel.value = 'auto';
        }
    }

    // ══════════════════════════════════════════════════════════════
    // SETTINGS APPLICATION
    // ══════════════════════════════════════════════════════════════

    function getDialDesignName(designNum) {
        const keys = {
            1: "settings.appearance.dialSegments",
            2: "settings.appearance.dialMinimal",
            3: "settings.appearance.dialClassic",
            4: "settings.appearance.dialHud",
            5: "settings.appearance.dialQuantum",
            6: "settings.appearance.dialChrono",
            7: "settings.appearance.dialMatrix",
            8: "settings.appearance.dialReactor",
            9: "settings.appearance.dialCircuit",
            10: "settings.appearance.dialGemCrown",
        };
        const key = keys[designNum] || keys[1];
        return window.ccI18n ? window.ccI18n.t(key) : "Segments";
    }

    function updateDialDesignUI(designNum) {
        const design = Math.min(10, Math.max(1, parseInt(designNum, 10) || 1));
        const val = String(design);
        document
            .querySelectorAll("[data-clock-design]")
            .forEach((b) =>
                b.classList.toggle("on", b.dataset.clockDesign === val),
            );
        const badgeNum = document.getElementById("dial-badge-num");
        const badgeEl = document.getElementById("dial-badge");
        if (badgeNum) badgeNum.textContent = `${design}/10`;
        if (badgeEl) badgeEl.setAttribute("data-tooltip", getDialDesignName(design));
        const ctxDialLbl = document.getElementById("ctx-dial-current-lbl");
        if (ctxDialLbl) ctxDialLbl.textContent = getDialDesignName(design);
    }

    let clockAutoCycleTimer = null;
    function setupClockAutoCycle() {
        if (clockAutoCycleTimer) {
            clearInterval(clockAutoCycleTimer);
            clockAutoCycleTimer = null;
        }
        if (!cfg.clockAutoCycle || (typeof isMainActive === "function" && !isMainActive())) return;
        const mins = Math.max(1, parseInt(cfg.clockAutoCycleInterval, 10) || 15);
        const ms = mins * 60 * 1000;
        clockAutoCycleTimer = setInterval(() => {
            if (document.hidden || (typeof isMainActive === "function" && !isMainActive())) return;
            const cur = Math.min(10, Math.max(1, parseInt(cfg.clockDesign, 10) || 1));
            let next;
            if (cfg.clockAutoCycleMode === "random") {
                const others = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((n) => n !== cur);
                next = others[Math.floor(Math.random() * others.length)];
            } else {
                next = (cur % 10) + 1;
            }
            cfg.clockDesign = next;
            window.cc.saveSettings({ clockDesign: next });
            updateDialDesignUI(next);
        }, ms);
    }

    function cycleDialDesign(delta) {
        const cur = Math.min(10, Math.max(1, parseInt(cfg.clockDesign, 10) || 1));
        let next = cur + delta;
        if (next > 10) next = 1;
        if (next < 1) next = 10;
        cfg.clockDesign = next;
        window.cc.saveSettings({ clockDesign: next });
        updateDialDesignUI(next);
    }

    // Settings switches and fields sit beside a visible row title, but most
    // rows never associate the two: a screen reader announced an unnamed
    // checkbox for every toggle. Copy the row title into aria-label for any
    // control that has no accessible name of its own. Runs after every
    // i18n apply, so the copied label always follows the active language.
    function labelSettingsControls() {
        const clean = (el) => (el?.textContent || "").trim().replace(/\s+/g, " ");
        document.querySelectorAll(".s-row, .r-sched-row").forEach((row) => {
            const lbl = row.querySelector(".s-lbl");
            const titleEl = lbl?.querySelector(":scope > span") || lbl || row.querySelector(".r-sched-k");
            const faceText = clean(row.querySelector(".mini-face-k"));
            const rowText = clean(titleEl) || faceText;
            row.querySelectorAll("input, select, textarea").forEach((ctrl) => {
                if (ctrl.type === "hidden") return;
                if (ctrl.getAttribute("aria-label") || ctrl.getAttribute("aria-labelledby")) return;
                if (ctrl.id && row.querySelector(`label[for="${ctrl.id}"]`)) return;
                const wrap = ctrl.closest("label");
                if (wrap && (wrap.textContent || "").trim()) return;
                // A switch can carry its own local caption beside it (the
                // mini typography Bold/Italic pairs); prefer that, scoped by
                // the row's face label when there is one ("Time Bold").
                let localText = "";
                const host = ctrl.closest("label.s-tog")?.parentElement;
                const localSpan = host && [...host.children].find(
                    (el) => el.tagName === "SPAN" && !el.classList.contains("s-row-ico") && clean(el),
                );
                if (localSpan) localText = clean(localSpan);
                const text = localText ? (faceText ? `${faceText} ${localText}` : localText) : rowText;
                if (text) ctrl.setAttribute("aria-label", text);
            });
        });
    }

    // Option groups (text size, formats, dial style, mini layout/design,
    // backup keep-count, tints, onboarding choices, alarm days) convey the
    // selection with a class only. Mirror it into aria-pressed in one sweep
    // after applySettings has synced the classes, so every group — present
    // and future .s-fmt rows alike — announces which option is active.
    function syncPressedGroups() {
        const pressedSelector = [
            "#s-ui-scale .s-fmt",
            ".s-fmt[data-fmt]",
            ".s-fmt[data-mini-fmt]",
            "[data-clock-design]",
            "[data-mini-layout]",
            "[data-mini-design]",
            "#s-auto-backup-keep .s-fmt",
            ".tint-swatch",
            ".alarm-day",
            "[data-onb-lang]",
            "[data-onb-fmt]",
            "[data-onb-launch]",
        ].join(", ");
        document.querySelectorAll(pressedSelector).forEach((el) => {
            el.setAttribute("aria-pressed", String(el.classList.contains("on") || el.classList.contains("is-active")));
        });
    }

    function applySettings(s) {
        cfg = s;
        renderUpdateNotice();
        // Restore the expanded clock each time this window is created.
        if (!clockStageRestoredOnce) {
            clockStageRestoredOnce = true;
            if (s.clockStageOpen === true) openClockStage(false);
        }
        if (Array.isArray(cfg.customAlarms)) {
            const kept = cfg.customAlarms.filter((alarm) => !isUnnamedLegacyAlarm(alarm));
            if (kept.length !== cfg.customAlarms.length) {
                cfg.customAlarms = kept;
                window.cc?.saveSettings?.({ customAlarms: kept }).catch(console.error);
            }
        }
        applyTint(s.theme || "cyan");
        // Text size tier: labels, body copy and values. Display digits
        // and layout metrics stay fixed, so nothing reflows badly.
        const scale = Number(s.uiScale) >= 0 ? Number(s.uiScale) : 1;
        document.documentElement.style.setProperty(
            "--ui-scale",
            String(scale || 1),
        );
        updateDigital();

        // Settings modal controls
        document
            .querySelectorAll(".s-fmt[data-fmt]")
            .forEach((b) =>
                b.classList.toggle(
                    "on",
                    b.dataset.fmt === (s.clockFormat || "24h"),
                ),
            );
        const secEl = document.getElementById("s-sec");
        if (secEl) secEl.checked = s.showSeconds !== false;
        // Mini clock format: independent of the full window's. Reads fall
        // back to the legacy shared keys until the seed migration below ran.
        document
            .querySelectorAll(".s-fmt[data-mini-fmt]")
            .forEach((b) =>
                b.classList.toggle(
                    "on",
                    b.dataset.miniFmt === (s.miniClockFormat ?? s.clockFormat ?? "24h"),
                ),
            );
        const miniSecEl = document.getElementById("s-mini-sec");
        if (miniSecEl) {
            miniSecEl.checked =
                (s.miniShowSeconds ?? s.showSeconds) !== false;
        }
        // One-time seed: the format used to be one shared setting; split it
        // so both sides start from the value the user already chose. The
        // Rust side serves unset Option fields as null, so cover null too.
        if (s.miniClockFormat == null) {
            window.cc?.saveSettings?.({ miniClockFormat: s.clockFormat || "24h" });
        }
        if (s.miniShowSeconds == null) {
            window.cc?.saveSettings?.({ miniShowSeconds: s.showSeconds !== false });
        }
        // Text size buttons: mark the active tier (data-ui-scale strings
        // compare exactly with the persisted value).
        const uiScaleVal = String(scale || 1);
        document
            .querySelectorAll("#s-ui-scale .s-fmt")
            .forEach((b) =>
                b.classList.toggle("on", b.dataset.uiScale === uiScaleVal),
            );
        // Dial design buttons: mark the active design (1..5; anything
        // unknown falls back to Segments, same as currentClockDesign()).
        // Covers BOTH the Settings picker and the floating dial
        // switcher — they share the data-clock-design contract.
        updateDialDesignUI(s.clockDesign);

        const clockAutoCycleEl = document.getElementById("s-clock-auto-cycle");
        if (clockAutoCycleEl) clockAutoCycleEl.checked = s.clockAutoCycle === true;
        const clockAutoCycleSub = document.getElementById("s-clock-auto-cycle-sub");
        if (clockAutoCycleSub) clockAutoCycleSub.style.display = s.clockAutoCycle ? "flex" : "none";
        const clockAutoCycleIntervalEl = document.getElementById("s-clock-auto-cycle-interval");
        if (clockAutoCycleIntervalEl) clockAutoCycleIntervalEl.value = String(s.clockAutoCycleInterval || 15);
        const clockAutoCycleModeEl = document.getElementById("s-clock-auto-cycle-mode");
        if (clockAutoCycleModeEl) clockAutoCycleModeEl.value = s.clockAutoCycleMode || "sequential";
        setupClockAutoCycle();

        const clockNameEl = document.getElementById("s-clock-name");
        if (clockNameEl) {
            clockNameEl.value = s.clockBrand || "CYBERGEMS";
            // Keep the Reset button in sync with the loaded value.
            if (typeof refreshClockNameRestoreBtn === "function") {
                refreshClockNameRestoreBtn();
            }
        }
        const clockShowBrandEl = document.getElementById("s-clock-show-brand");
        if (clockShowBrandEl) {
            clockShowBrandEl.checked = s.clockShowBrand !== false;
        }
        syncClockBrandUI(s.clockShowBrand !== false);
        // Hide analog clock / hide calendar (full-mode Home): collapse either
        // panel and let the other absorb the full width. Both hidden would
        // empty the panel, so a config saved that way re-shows the calendar.
        let hideClock = s.fullHideClock === true;
        let hideCalendar = s.fullHideCalendar === true;
        if (hideClock && hideCalendar) {
            hideCalendar = false;
            window.cc.saveSettings({ fullHideCalendar: false });
        }
        const homeView = document.getElementById("view-home");
        if (homeView) {
            homeView.classList.toggle("no-clock", hideClock);
            homeView.classList.toggle("no-calendar", hideCalendar);
        }
        document.body.classList.toggle("home-no-calendar", hideCalendar);
        // Solo-clock mode auto-hides the nav: while hidden it must also
        // leave the tab order and pointer events entirely (inert), until
        // the bottom-edge reveal below brings it back.
        const floatingNavEl = document.querySelector(".floating-nav");
        if (floatingNavEl) floatingNavEl.inert = hideCalendar && !floatingNavEl.classList.contains("nav-revealed");
        const stageEl = document.querySelector(".clock-stage");
        const panelEl = document.querySelector(".clock-panel");
        if (stageEl && panelEl) {
            const h = panelEl.clientHeight || (window.innerHeight - 120) || 450;
            const parentW = panelEl.parentElement?.clientWidth || window.innerWidth || 1024;
            const targetW = hideCalendar ? parentW : parentW * 0.44;
            const targetPadX = hideCalendar ? 64 : 72;
            const targetPadY = hideCalendar ? 48 : 36;
            const targetSize = Math.max(120, Math.min(targetW - targetPadX, h - targetPadY));
            stageEl.style.setProperty("--stage-size", `${targetSize}px`);
        }
        const hideClockEl = document.getElementById("s-hide-clock");
        if (hideClockEl) hideClockEl.checked = hideClock;
        const hideCalEl = document.getElementById("s-hide-cal");
        if (hideCalEl) hideCalEl.checked = hideCalendar;
        syncHomeClock();
        const aotEl = document.getElementById("s-aot");
        if (aotEl) aotEl.checked = !!s.alwaysOnTop;
        const suEl = document.getElementById("s-startup");
        if (suEl) suEl.checked = s.startWithWindows !== false;
        document.getElementById("s-update-notifications").checked = s.autoUpdate !== false;
        const tooltipsEl = document.getElementById("s-tooltips");
        if (tooltipsEl) tooltipsEl.checked = s.showTooltips !== false;
        const widgetHintsEl = document.getElementById("s-widget-hints");
        if (widgetHintsEl) widgetHintsEl.checked = s.showWidgetHints !== false;
        const suMiniRow = document.getElementById("s-startup-mini-row");
        if (suMiniRow) suMiniRow.style.display = (s.startWithWindows !== false) ? "flex" : "none";
        const suMiniEl = document.getElementById("s-startup-mini");
        if (suMiniEl) suMiniEl.checked = s.startInMiniMode !== false;
        const audioMuteEl = document.getElementById("s-audio-mute");
        if (audioMuteEl) audioMuteEl.checked = s.audioMuted === true;
        const showSuiteEl = document.getElementById("s-show-suite");
        if (showSuiteEl) showSuiteEl.checked = s.showSuiteRecommendations !== false;

        const closeActionEl = document.getElementById("s-close-action");
        if (closeActionEl) {
            if (s.closeAction === "mini") closeActionEl.value = "mini";
            else if (s.closeAction === "tray" || s.closeToTray === true) closeActionEl.value = "tray";
            else if (s.closeAction === "quit" || s.closeToTray === false) closeActionEl.value = "quit";
            else closeActionEl.value = "ask";
        }
        if (typeof updateCloseButtonTooltip === "function") updateCloseButtonTooltip();

        const clockAccEl = document.getElementById("s-clock-acc");
        if (clockAccEl) clockAccEl.checked = s.clockAccuracyEnabled !== false;
        const clockAutoSyncEl = document.getElementById("s-clock-auto-sync");
        if (clockAutoSyncEl) clockAutoSyncEl.checked = s.clockAutoSync === true;
        const displayAutoEl = document.getElementById("s-display-auto");
        if (displayAutoEl) displayAutoEl.checked = s.displayAuto !== false;
        if (typeof syncDisplayAutoUI === "function") syncDisplayAutoUI(s.displayAuto !== false);
        const fullAutoRevertEl = document.getElementById("s-full-auto-revert");
        if (fullAutoRevertEl) fullAutoRevertEl.value = String(s.fullAutoRevertSecs || 0);
        if (typeof syncFullAutoRevertTimer === "function") syncFullAutoRevertTimer(s.fullAutoRevertSecs || 0);
        if (typeof renderHotkey === "function") renderHotkey();
        if (typeof renderClockAccuracy === "function") renderClockAccuracy(s);
        if (typeof updateClockDriftBanner === "function") updateClockDriftBanner(s);
        if (typeof renderTimeSyncSettings === "function") renderTimeSyncSettings();

        // Apply the language before rebuilding the selectors: the "system
        // default" option is created with the language active at that moment.
        window.ccI18n.setLang(s.language || "auto");
        window.ccI18n.populateLanguageSelects(document);
        const langEl = document.getElementById("s-lang");
        if (langEl) langEl.value = s.language || "auto";
        const displayNameEl = document.getElementById("s-display-name");
        if (displayNameEl) displayNameEl.value = s.displayName || "";
        window.ccI18n.apply(document);
        labelSettingsControls();
        syncOnboardingControls();
        syncPressedGroups();
        const gripEl = document.getElementById("clock-grip");
        if (gripEl) {
            const gripKey = hideClock ? "tooltip.showClock" : "tooltip.hideClock";
            const gripLabel = window.ccI18n.t(gripKey);
            gripEl.setAttribute("data-tooltip", gripLabel);
            gripEl.setAttribute("aria-label", gripLabel);
            gripEl.removeAttribute("title");
        }
        const calGripEl = document.getElementById("cal-grip");
        if (calGripEl) {
            const calGripKey = hideCalendar ? "tooltip.showCalendar" : "tooltip.hideCalendar";
            const calGripLabel = window.ccI18n.t(calGripKey);
            calGripEl.setAttribute("data-tooltip", calGripLabel);
            calGripEl.setAttribute("aria-label", calGripLabel);
            calGripEl.removeAttribute("title");
        }
        if (typeof refreshMoreMenuViewItems === "function") refreshMoreMenuViewItems();
        syncAlarmSoundTrigger();
        ["alarm-edit-hour", "alarm-edit-minute", "alarm-edit-period", "alarm-edit-repeat"].forEach((id) => {
            syncAlarmChoice(document.getElementById(id));
        });
        renderAlarmsView();
        updateGreeting();
        if (typeof renderBrandVersion === "function") renderBrandVersion();
        updateDigital();
        if (typeof renderCalendar === "function" && typeof calYear !== "undefined") {
            renderCalendar();
        }

        if (document.getElementById("s-overlay").classList.contains("open")) {
            loadScreensList();
        }

        const chimeMaster = document.getElementById("s-chimes-en");
        if (chimeMaster) chimeMaster.checked = !!s.hourlyChimesEnabled;
        const ah = s.alarmHalfHour || {};
        const af = s.alarmFullHour || {};
        const aq = s.alarmQuarterHour || {};
        const hEn = document.getElementById("s-half-en");
        if (hEn) hEn.checked = !!ah.enabled;
        const fEn = document.getElementById("s-full-en");
        if (fEn) fEn.checked = !!af.enabled;
        const qEn = document.getElementById("s-quart-en");
        if (qEn) qEn.checked = !!aq.enabled;
        const hSnd = document.getElementById("s-half-snd");
        if (hSnd) hSnd.value = ah.sound || "chime-crystal";
        const fSnd = document.getElementById("s-full-snd");
        if (fSnd) fSnd.value = af.sound || "chime-digital";
        const qSnd = document.getElementById("s-quart-snd");
        if (qSnd) qSnd.value = aq.sound || "chime-crystal";
        if (ah.customPath) showCustomFile("half", ah.customPath); else showCustomFile("half", null);
        if (af.customPath) showCustomFile("full", af.customPath); else showCustomFile("full", null);
        if (aq.customPath) showCustomFile("quart", aq.customPath); else showCustomFile("quart", null);

        // Apply alarm time restriction schedule controls
        buildAlarmSchedTimeOptions();
        const alSchedEn = document.getElementById("s-alarm-sched-en");
        if (alSchedEn) alSchedEn.checked = !!s.alarmScheduleEnabled;
        setAlarmSchedTime("start", s.alarmScheduleStart || "08:00");
        setAlarmSchedTime("end", s.alarmScheduleEnd || "17:00");

        // Voice Time Announcer (Talking Clock)
        const va = s.voiceAnnouncer || {};
        const vEn = document.getElementById("s-voice-en");
        if (vEn) vEn.checked = !!va.enabled;
        const vRead = document.getElementById("s-voice-alarm-read");
        if (vRead) vRead.checked = !!va.readAlarms;
        const vInt = document.getElementById("s-voice-interval");
        if (vInt) vInt.value = va.interval || "1h";
        const vSty = document.getElementById("s-voice-style");
        if (vSty) vSty.value = va.style || "natural";
        const vChime = document.getElementById("s-voice-chime");
        if (vChime) vChime.checked = va.chimeBefore !== false;
        const vQuietEn = document.getElementById("s-voice-quiet-en");
        if (vQuietEn) vQuietEn.checked = !!va.quietHoursEnabled;
        const vQuietRow = document.getElementById("s-voice-quiet-row");
        if (vQuietRow) vQuietRow.style.display = va.quietHoursEnabled ? "" : "none";
        buildVoiceQuietTimeOptions();
        setVoiceQuietTime("start", va.quietHoursStart || "22:00");
        setVoiceQuietTime("end", va.quietHoursEnd || "08:00");
        populateVoiceSelectOptions();
        const vVol = document.getElementById("s-voice-vol");
        if (vVol) {
            const vv = Math.round((va.volume ?? 0.85) * 100);
            vVol.value = vv;
            const vvVal = document.getElementById("s-voice-vol-val");
            if (vvVal) vvVal.textContent = vv + "%";
        }
        if (typeof updateChimeStatesUI === "function") updateChimeStatesUI();

        const avEl = document.getElementById("s-avol");
        if (avEl) {
            const v = Math.round((s.alarmVolume || 0.75) * 100);
            avEl.value = v;
            document.getElementById("s-avol-val").textContent = v + "%";
        }
        const cvEl = document.getElementById("s-cvol");
        if (cvEl) {
            const v = Math.round((s.chimeVolume ?? s.alarmVolume ?? 0.75) * 100);
            cvEl.value = v;
            const cvVal = document.getElementById("s-cvol-val");
            if (cvVal) cvVal.textContent = v + "%";
        }
        applyRelaxMasterVolume(pendingMasterVolume?.relaxVolume ?? s.relaxVolume ?? 0.8);
        for (const { id } of RELAX_TRACKS) {
            const level = pendingLayerVolumes.get(id) ?? pendingPresetLoad?.relaxLayerVolumes[id]
                ?? s.relaxLayerVolumes?.[id] ?? 1;
            window.audioEngine.setLayerVolume(id, level);
        }
        if (!pendingRelaxMix && !pendingPresetLoad) {
            const savedLayers = Array.isArray(s.relaxMixLayers) ? s.relaxMixLayers : [];
            relaxMixLayers = [...new Set(savedLayers)].filter(id => RELAX_TRACKS.some(track => track.id === id));
        }
        if (!pendingPresetWrites) relaxSavedMixes = s.relaxSavedMixes ?? [];
        if (!pendingPresetWrites && !pendingPresetLoad) relaxActiveMixName = s.relaxActiveMixName ?? null;
        setRelaxMixExpanded(pendingRelaxDisclosures.get("relaxMixExpanded")?.expanded ?? (s.relaxMixExpanded === true));
        const autoStopMinutes = isRelaxAutoStopOption(s.relaxAutoTimer) ? s.relaxAutoTimer : 0;
        if (!pendingAutoStop && autoStopMinutes !== preferredAutoStopMinutes) {
            preferredAutoStopMinutes = autoStopMinutes;
            applyRelaxAutoStop(autoStopMinutes);
        }
        window.audioEngine.setMuted(s.audioMuted === true);
        // Quiet but unmissable hint while a global mute silences the
        // Relax engine (otherwise the module looks simply "broken").
        const muteBanner = document.getElementById("r-mute-banner");
        if (muteBanner) muteBanner.style.display = s.audioMuted === true ? "" : "none";
        const muteWrap = document.getElementById("r-mute-wrap");
        if (muteWrap) muteWrap.style.display = s.audioMuted === true ? "" : "none";
        if (s.audioMuted === true && window.audioEngine.isPlaying && typeof rPause === "function" && !rPaused) {
            rPause();
        }
        if (s.lastRelaxTrack && !window.audioEngine.isPlaying) preSelectRelaxTrack(s.lastRelaxTrack);
        updateMixStateUI();
        rAstUpdateDisplay();
        if (typeof updatePlayingTrackCardClass === "function") {
            updatePlayingTrackCardClass(window.audioEngine.isPlaying);
        }
        if (typeof applySchedUI === "function") applySchedUI(s);

        // Automatic backups (Backup & Data)
        const sAutoBk = document.getElementById("s-auto-backup");
        if (sAutoBk) sAutoBk.checked = s.autoBackupEnabled !== false;
        const autoKeepVal = String(s.autoBackupKeep ?? 3);
        document
            .querySelectorAll("#s-auto-backup-keep .s-fmt")
            .forEach((b) => b.classList.toggle("on", b.dataset.keep === autoKeepVal));
        const autoDirLbl = document.getElementById("s-auto-backup-dir-label");
        if (autoDirLbl) {
            autoDirLbl.textContent =
                s.autoBackupDir || window.ccI18n.t("settings.backup.autoDefaultDir");
        }
        refreshAutoBackupList();

        // Mini mode layout. Show Date off hides the date and locks 2 rows,
        // so that layout only changes the bar by a few pixels.
        const collapseOn = s.miniCollapseDate === true;
        const miniLayout = collapseOn ? "inline" : (s.miniLayout || "stacked");
        document.querySelectorAll('[data-mini-layout]').forEach((b) => {
            b.classList.toggle('on', b.dataset.miniLayout === miniLayout);
        });
        const stackedLayoutBtn = document.getElementById('s-mini-layout-stacked');
        if (stackedLayoutBtn) {
            stackedLayoutBtn.classList.toggle('is-locked', collapseOn);
            stackedLayoutBtn.setAttribute('aria-disabled', collapseOn ? 'true' : 'false');
            const tipKey = collapseOn ? 'settings.mini.layoutStackedLocked' : 'settings.mini.layoutStacked';
            stackedLayoutBtn.setAttribute('data-i18n-attr', 'data-tooltip:' + tipKey);
            stackedLayoutBtn.setAttribute('data-tooltip', window.ccI18n.t(tipKey));
        }

        // Mini mode controls
        const miniDesign = s.miniDesign || 1;
        document.querySelectorAll('[data-mini-design]').forEach((b) => {
            b.classList.toggle('on', parseInt(b.dataset.miniDesign) === miniDesign);
        });

        // Mini mode typography
        const miniFont = document.getElementById('s-mini-font');
        if (miniFont) miniFont.value = s.miniCustomFont || 'default';
        const miniFontBold = document.getElementById('s-mini-font-bold');
        if (miniFontBold) miniFontBold.checked = s.miniFontBold === true;
        const miniFontItalic = document.getElementById('s-mini-font-italic');
        if (miniFontItalic) miniFontItalic.checked = s.miniFontItalic === true;
        const miniDateFont = document.getElementById('s-mini-date-font');
        if (miniDateFont) miniDateFont.value = s.miniDateFont || 'default';
        const miniDateBold = document.getElementById('s-mini-date-font-bold');
        if (miniDateBold) miniDateBold.checked = s.miniDateFontBold === true;
        const miniDateItalic = document.getElementById('s-mini-date-font-italic');
        if (miniDateItalic) miniDateItalic.checked = s.miniDateFontItalic === true;
        window.ccMiniZoom.sync(document.getElementById('s-mini-zoom'), s.miniZoom);
        const miniBgOp = document.getElementById('s-minibg-op');
        if (miniBgOp) {
            const v = Math.round((s.miniBgOpacity ?? 1.0) * 100);
            miniBgOp.value = v;
            document.getElementById('s-minibg-op-val').textContent = v + '%';
        }
        const miniOp = document.getElementById('s-mini-op');
        if (miniOp) {
            const v = Math.round((s.miniOpacity ?? 1.0) * 100);
            miniOp.value = v;
            document.getElementById('s-mini-op-val').textContent = v + '%';
        }
        const miniLock = document.getElementById('s-mini-lock');
        if (miniLock) miniLock.checked = s.miniPositionLocked || false;
        const miniCollapse = document.getElementById('s-mini-collapse');
        if (miniCollapse) miniCollapse.checked = s.miniCollapseDate !== true;
        const miniDayProgress = document.getElementById('s-mini-day-progress');
        if (miniDayProgress) miniDayProgress.checked = s.miniDayProgress === true;
        const miniClickThrough = document.getElementById('s-mini-clickthrough');
        if (miniClickThrough) miniClickThrough.checked = s.miniClickThrough === true;
        const miniAnim = document.getElementById('s-mini-anim');
        if (miniAnim) miniAnim.checked = s.miniNoAnimations !== true;
        const miniEdgeLimits = document.getElementById('s-mini-edge-limits');
        if (miniEdgeLimits) miniEdgeLimits.checked = s.miniEdgeLimits !== false;
        const miniHideOnFullscreen = document.getElementById('s-mini-hide-on-fullscreen');
        if (miniHideOnFullscreen) miniHideOnFullscreen.checked = s.hideWidgetsOnFullscreen !== false;
        const miniAutoFade = document.getElementById('s-mini-auto-fade');
        if (miniAutoFade) miniAutoFade.value = s.miniAutoFade || 'off';

        const miniAutoCycleEl = document.getElementById("s-mini-auto-cycle");
        if (miniAutoCycleEl) miniAutoCycleEl.checked = s.miniAutoCycle === true;
        const miniAutoCycleSub = document.getElementById("s-mini-auto-cycle-sub");
        if (miniAutoCycleSub) miniAutoCycleSub.style.display = s.miniAutoCycle ? "flex" : "none";
        const miniAutoCycleIntervalEl = document.getElementById("s-mini-auto-cycle-interval");
        if (miniAutoCycleIntervalEl) miniAutoCycleIntervalEl.value = String(s.miniAutoCycleInterval || 15);
        const miniAutoCycleModeEl = document.getElementById("s-mini-auto-cycle-mode");
        if (miniAutoCycleModeEl) miniAutoCycleModeEl.value = s.miniAutoCycleMode || "sequential";

        const sWidgetsTaskbar = document.getElementById("s-widgets-taskbar");
        if (sWidgetsTaskbar) sWidgetsTaskbar.checked = s.showWidgetsInTaskbar === true;
        const sRestoreFloatWidgets = document.getElementById("s-restore-float-widgets");
        if (sRestoreFloatWidgets) sRestoreFloatWidgets.checked = s.restoreFloatWidgets !== false;
    }

    function showCustomFile(which, p) {
        const lbl = document.getElementById(`s-${which}-flbl`);
        if (!lbl) return;
        const name = document.getElementById(`s-${which}-fname`);
        if (p) {
            lbl.style.display = "flex";
            name.textContent = p.split(/[/\\]/).pop();
        } else {
            lbl.style.display = "none";
        }
    }

    // ── Custom alarms (3 slots, day-of-week repetition) ──────
    // The legacy 3-slot editor was removed from the settings UI; the
    // per-alarm Alarm view (customAlarms vs custom_alarms) replaced it.

    // ══════════════════════════════════════════════════════════════
    // DIGITAL CLOCK
    // ══════════════════════════════════════════════════════════════
    let digitalTick = null;
    const titlebarLed = document.querySelector(".tbar-dot");

    function isMainWindowVisible() {
        return mainActive && !document.hidden;
    }

    function syncDigitalClock() {
        clearTimeout(digitalTick);
        digitalTick = null;
        if (!isMainWindowVisible()) return;
        updateDigital();
        const delay = 1000 - (Date.now() % 1000) + 12;
        digitalTick = setTimeout(syncDigitalClock, delay);
    }

    // WebView2 on Windows does not reliably expose visibility/focus to
    // the page: document.hidden, document.hasFocus() and even Tauri's
    // native isFocused() all keep reporting this window as visible+
    // focused after it is hidden via .hide() in mini mode. That left
    // the analog-clock rAF loop painting off-screen and the GPU process
    // compositing those wasted frames (~5% CPU while "idle" in mini).
    // The Rust backend is the only reliable source of truth for which
    // window is on screen, so it drives this flag via "cc:active-window"
    // (see broadcast_active_window). The heavy canvas loop runs only
    // while the main window is the active one and resumes instantly
    // (with the correct time) when it is shown again.
    let mainActive = false;
    function escapeHtml(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function welcomeGreetingKey() {
        const hour = new Date().getHours();
        if (hour >= 5 && hour < 12) return "welcome.goodMorning";
        if (hour >= 12 && hour < 18) return "welcome.goodAfternoon";
        return "welcome.goodEvening";
    }

    function welcomeGreetingText() {
        const name = String(cfg.displayName || "").trim().replace(/\s+/g, " ").slice(0, 32);
        const suffix = name ? ", " + name : "";
        return window.ccI18n ? window.ccI18n.t(welcomeGreetingKey(), { name: suffix }) : (name ? `Hello, ${name}` : "Hello");
    }

    function updateGreeting() {
        const hour = new Date().getHours();
        const key = welcomeGreetingKey();
        const name = String(cfg.displayName || "").trim().replace(/\s+/g, " ").slice(0, 32);
        const suffix = name ? ", " + name : "";
        const text = window.ccI18n ? window.ccI18n.t(key, { name: suffix }) : (name ? `Hello, ${name}` : "Hello");
        const calEl = document.getElementById("cal-greeting-text");
        if (calEl) {
            if (name) {
                const baseGreeting = window.ccI18n ? window.ccI18n.t(key, { name: "" }) : "Hello";
                calEl.innerHTML = `${escapeHtml(baseGreeting)}, <span class="cal-greeting-name">${escapeHtml(name)}</span>`;
            } else {
                calEl.textContent = text;
            }
        }
        const icoEl = document.getElementById("cal-greeting-ico");
        if (icoEl) {
            let icoName = "moon";
            let timeClass = "time-evening";
            if (hour >= 5 && hour < 12) {
                icoName = "coffee";
                timeClass = "time-morning";
            } else if (hour >= 12 && hour < 18) {
                icoName = "sun";
                timeClass = "time-afternoon";
            }
            icoEl.className = `cal-greeting-ico ${timeClass}`;
            icoEl.setAttribute("data-ico", icoName);
            if (window.ccIcons && window.ccIcons.replaceIcons) {
                window.ccIcons.replaceIcons(icoEl.parentElement);
            }
        }
        const tbarEl = document.getElementById("tbar-welcome");
        if (tbarEl) tbarEl.textContent = text;
    }

    function isMainActive() {
        return mainActive;
    }
    function setMainActive(v) {
        const nv = !!v;
        const wasActive = mainActive;
        mainActive = nv;
        document.body.classList.toggle("cc-inactive", !nv);
        if (nv && !wasActive) updateGreeting();
        if (nv) {
            setupClock();
            setupClockAutoCycle();
        } else {
            if (clockAutoCycleTimer) {
                clearInterval(clockAutoCycleTimer);
                clockAutoCycleTimer = null;
            }
            stopClockAnim();
        }
        syncHomeClock();
        syncDigitalClock();
    }

    let stopClockTimer = null;
    function syncHomeClock() {
        const hidden = document
            .getElementById("view-home")
            ?.classList.contains("no-clock");
        if (!hidden && isMainActive() && curView === "home") {
            if (stopClockTimer) {
                clearTimeout(stopClockTimer);
                stopClockTimer = null;
            }
            startClockAnim();
        } else if (!isMainActive()) {
            if (stopClockTimer) {
                clearTimeout(stopClockTimer);
                stopClockTimer = null;
            }
            stopClockAnim();
        } else {
            // Keep drawing during the CSS collapse transition so the clock slides away fluidly
            if (stopClockTimer) clearTimeout(stopClockTimer);
            stopClockTimer = setTimeout(() => {
                if (document.getElementById("view-home")?.classList.contains("no-clock") || curView !== "home" || !isMainActive()) {
                    stopClockAnim();
                }
            }, 460);
        }
    }

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && isMainActive()) setupClock();
        syncHomeClock();
        syncDigitalClock();
    });

    window.cc.onActiveWindow((label) => {
        const isMain = label === "main";
        setMainActive(isMain);
        if (isMain) setupClock();
    });

    function digitalTimeString(now, forceSeconds = false) {
        let h = now.getHours(),
            m = now.getMinutes(),
            s = now.getSeconds(),
            t;
        const withSeconds = forceSeconds || cfg.showSeconds !== false;
        if (cfg.clockFormat === "12h") {
            const ap = h >= 12 ? "PM" : "AM";
            h = h % 12 || 12;
            t = `${pad(h)}:${pad(m)}${withSeconds ? ":" + pad(s) : ""} ${ap}`;
        } else {
            t = `${pad(h)}:${pad(m)}${withSeconds ? ":" + pad(s) : ""}`;
        }
        return t;
    }

    function digitalDateString(now) {
        return `${getDays()[now.getDay()]}·${pad(now.getDate())} ${getMonths()[now.getMonth()]} ${now.getFullYear()}`;
    }

    function updateDigital() {
        const now = new Date();
        window.syncClockLed(titlebarLed, now);
        setDigits(document.getElementById("dig-time"), digitalTimeString(now));
        document.getElementById("dig-date").textContent = digitalDateString(now);
        refreshAlarmOverviewLead();
        refreshAlarmStageClock();
        updateClockStage();
    }

    // ══════════════════════════════════════════════════════════════
    // EXPANDED CLOCK STAGE
    // Fullscreen digital clock over the whole window, shown when the
    // titlebar clock/date is clicked. It feeds off updateDigital()'s
    // single tick, so it can never drift from the header clock. The
    // window is never reloaded between modes: hiding it in mini mode
    // keeps this overlay open, so returning to full mode restores the
    // stage exactly as it was.
    // ══════════════════════════════════════════════════════════════
    let clockStageHideTimer = null;
    let clockStageBrandWord = "";
    let clockStageBarPct = -1;
    let clockStageGreeting = "";
    let clockStageNextLine = "";
    let clockStageRestoredOnce = false;

    function clockStageIsOpen() {
        const stage = document.getElementById("expanded-clock");
        return !!stage && !stage.hidden;
    }

    function updateClockStage() {
        const stage = document.getElementById("expanded-clock");
        if (!stage || stage.hidden) return;
        const now = new Date();

        // The expanded clock always shows seconds, independent of the
        // full and mini showSeconds preferences: its seconds progress
        // bar is part of the design.
        setDigits(document.getElementById("expanded-clock-time"), digitalTimeString(now, true));
        const dateText = digitalDateString(now);
        const dateEl = document.getElementById("expanded-clock-date");
        if (dateEl.textContent !== dateText) dateEl.textContent = dateText;

        // Seconds hairline: one sweep per minute, animated by a 1s CSS
        // transition that is skipped on the 59→00 wrap so the reset is
        // instant instead of visibly sliding back.
        const pct = Math.round((now.getSeconds() / 60) * 1000) / 10;
        if (pct !== clockStageBarPct) {
            const fill = document.getElementById("expanded-clock-bar-fill");
            if (fill) {
                fill.classList.toggle("no-anim", pct < clockStageBarPct);
                fill.style.width = pct + "%";
            }
            clockStageBarPct = pct;
        }

        // Brand wordmark with the analog dial's pendulum glow sweep:
        // the lit letter walks left↔right, one letter per second, with
        // the same triangle wave the canvas dial uses.
        const brandEl = document.getElementById("expanded-clock-brand");
        const showBrand = cfg.clockShowBrand !== false;
        brandEl.hidden = !showBrand;
        if (showBrand) {
            const word = (String(cfg.clockBrand || "").trim() || "CYBERGEMS").toUpperCase().slice(0, 16);
            if (word !== clockStageBrandWord) {
                clockStageBrandWord = word;
                brandEl.textContent = "";
                for (const ch of word) {
                    const letter = document.createElement("span");
                    letter.textContent = ch;
                    brandEl.append(letter);
                }
            }
            const letters = brandEl.children;
            const span = word.length - 1;
            const per = span > 0 ? span * 2 : 0;
            const ph = per > 0 ? now.getSeconds() % per : 0;
            const center = span > 0 ? (ph <= span ? ph : per - ph) : 0;
            for (let i = 0; i < letters.length; i++) {
                letters[i].classList.toggle("lit", Math.abs(i - center) < 1.7);
            }
        }

        const greeting = welcomeGreetingText();
        if (greeting !== clockStageGreeting) {
            clockStageGreeting = greeting;
            document.getElementById("expanded-clock-greeting").textContent = greeting;
        }

        const next = nextUpcomingAlarm(now);
        const line = next
            ? `${alarmText("alarms.overview.next", "NEXT ALARM")} · ${nextAlarmLeadLine(next, now)}`
            : "";
        if (line !== clockStageNextLine) {
            clockStageNextLine = line;
            const nextEl = document.getElementById("expanded-clock-next");
            nextEl.hidden = !line;
            nextEl.textContent = line;
        }
    }

    function openClockStage(persist = true) {
        const stage = document.getElementById("expanded-clock");
        if (!stage || !stage.hidden) return;
        if (clockStageHideTimer) {
            clearTimeout(clockStageHideTimer);
            clockStageHideTimer = null;
        }
        stage.hidden = false;
        if (persist) window.cc.saveSettings({ clockStageOpen: true });
        requestAnimationFrame(() => stage.classList.add("open"));
        clockStageBarPct = -1;
        updateClockStage();
        document.getElementById("expanded-clock-back")?.focus({ preventScroll: true });
    }

    function closeClockStage(persist = true) {
        const stage = document.getElementById("expanded-clock");
        if (!stage || stage.hidden) return;
        if (persist) window.cc.saveSettings({ clockStageOpen: false });
        stage.classList.remove("open");
        if (clockStageHideTimer) clearTimeout(clockStageHideTimer);
        clockStageHideTimer = setTimeout(() => {
            clockStageHideTimer = null;
            stage.hidden = true;
        }, 340);
        const trigger = document.getElementById("tbar-mid");
        if (trigger) trigger.focus({ preventScroll: true });
    }

    document.getElementById("tbar-mid")?.addEventListener("click", openClockStage);
    document.getElementById("expanded-clock-back")?.addEventListener("click", closeClockStage);
    // Mini Mode from inside the stage: the window hides but the stage
    // stays open, so returning to full mode lands back on the clock.
    document.getElementById("expanded-clock-mini")?.addEventListener("click", () => window.cc.goMini());
    // The brand wordmark edits like the analog dial's: Settings opens
    // on Full Mode with the brand field focused and selected.
    document.getElementById("expanded-clock-brand")?.addEventListener("click", () =>
        openSettings("display", "#s-clock-name"),
    );
    // Click on the empty stage closes it; clicks inside the panel (the
    // clock itself) do nothing, so brushing the time never dismisses it.
    document.getElementById("expanded-clock")?.addEventListener("click", (e) => {
        if (!e.target.closest(".expanded-clock-panel")) closeClockStage();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !clockStageIsOpen()) return;
        // Dedicated surfaces handle Esc first: settings drawer, note
        // editor, close prompt, alarm takeover, titlebar menu, editor.
        if (document.querySelector(
            ".s-overlay.open, .note-overlay.open, .shortcuts-overlay.open, #first-close-overlay.open, .alarm-notice.is-takeover, #tbar-more-menu:not([hidden]), .alarm-editor-overlay.open, #alarm-confirm-overlay.open, #confirm-overlay.open",
        )) return;
        closeClockStage();
    });

    // ══════════════════════════════════════════════════════════════
    // ANALOG CLOCK (Canvas)
    // ══════════════════════════════════════════════════════════════
    let clockRaf = null;
    // Cap the analog clock to ~30fps. The sweeping second hand and the
    // breathing rim look identical to the eye at 30fps, but on 60/120/144Hz
    // displays this avoids redrawing shadowBlur'd hands + glow every vsync.
    const CLOCK_FRAME_MS = 1000 / 30;
    let clockLastFrame = 0;
    let cybergemsCacheKey = null;
    let cybergemsWidths = null;
    let cybergemsTotal = 0;
    let cybergemsFontPx = 0;

    function setupClock() {
        const canvas = document.getElementById("clock-canvas");
        if (!canvas) return;
        const stage = document.querySelector(".clock-stage");
        const panel = document.querySelector(".clock-panel") || canvas.closest(".clock-panel");
        if (!panel) return;
        const homeView = document.getElementById("view-home");
        if (homeView && homeView.classList.contains("no-clock")) {
            return;
        }
        const isSolo = (typeof cfg !== "undefined" && cfg.fullHideCalendar === true) || (homeView && homeView.classList.contains("no-calendar"));
        const padX = isSolo ? 64 : 72;
        const padY = isSolo ? 48 : 36;

        const parentW = panel.parentElement?.clientWidth || window.innerWidth || 1024;
        const parentH = panel.parentElement?.clientHeight || (window.innerHeight - 120) || 450;
        let w = isSolo ? parentW : (panel.clientWidth || Math.round(parentW * 0.44));
        let h = panel.clientHeight || parentH;

        if (w < 50 || h < 50) {
            // Initial boot fallback: use window dimensions so the clock renders immediately
            const winW = window.innerWidth || 1024;
            const winH = window.innerHeight || 768;
            w = isSolo ? winW : Math.round(winW * 0.44);
            h = winH - (isSolo ? 96 : 144);
            requestAnimationFrame(setupClock);
        }

        const size = Math.max(120, Math.min(
            w - padX,
            h - padY,
        ));
        if (stage) {
            stage.style.setProperty("--stage-size", `${size}px`);
        }

        // Fixed high-DPI canvas buffer (900x900) so mode transitions scale the surface smoothly via GPU
        // without clearing the framebuffer, eliminating any end-of-transition blink!
        const targetRes = 900;
        if (canvas.width !== targetRes || canvas.height !== targetRes) {
            canvas.width = targetRes;
            canvas.height = targetRes;
            cybergemsCacheKey = null;
            clockFaceCanvas = null;
            clockFaceKey = null;
        }
        if (isMainActive() && curView === "home") {
            drawClock(performance.now(), true);
        }
    }

    if (document.fonts) {
        document.fonts.ready.then(() => {
            cybergemsCacheKey = null;
            clockFaceCanvas = null;
            clockFaceKey = null;
        });
    }

    function themeColors() {
        const cs = getComputedStyle(document.body);
        const g = (n) => cs.getPropertyValue(n).trim();
        return {
            accent: g("--accent-a") || "#00d4ff",
            handSec: g("--hand-sec") || "#ff4444",
            rgb: g("--rgb-accent") || "0,212,255",
        };
    }

    // ── Static face cache ──
    // The clock face (glow, dome, bezel, lip, 60 ticks, 12 hour markers,
    // 12/3/6/9 numerals) never changes between frames, but the original
    // drawClock() redrew all of it — including dozens of shadowBlur
    // strokes — 60 times per second. That continuous repaint was the main
    // idle CPU sink. We render it once to an offscreen canvas and only
    // rebuild when the canvas size or accent color changes.
    let clockFaceCanvas = null;
    let clockFaceKey = null;

    function buildClockFace(W, H, cx, cy, R, c) {
        const design = currentClockDesign();
        if (design === 2) return buildFaceMinimal(W, H, cx, cy, R, c);
        if (design === 3) return buildFaceClassic(W, H, cx, cy, R, c);
        if (design === 4) return buildFaceHud(W, H, cx, cy, R, c);
        if (design === 5) return buildFaceQuantum(W, H, cx, cy, R, c);
        if (design === 6) return buildFaceChrono(W, H, cx, cy, R, c);
        if (design === 7) return buildFaceMatrix(W, H, cx, cy, R, c);
        if (design === 8) return buildFaceReactor(W, H, cx, cy, R, c);
        if (design === 9) return buildFaceCircuit(W, H, cx, cy, R, c);
        if (design === 10) return buildFaceGemCrown(W, H, cx, cy, R, c);
        return buildFaceSegments(W, H, cx, cy, R, c);
    }

    // Settings id of the analog dial design (1..10). Unknown values and
    // missing keys fall back to the Segments face, matching the backend
    // default (clockDesign: 1).
    function currentClockDesign() {
        const d = parseInt(cfg.clockDesign, 10);
        return d >= 1 && d <= 10 ? d : 1;
    }

    // ── Design 3: Classic (bezel + domed glass + 12/3/6/9 numerals) ──
    function buildFaceClassic(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Face glow
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.1);
        bg.addColorStop(0, `rgba(${c.rgb},.07)`);
        bg.addColorStop(0.65, `rgba(${c.rgb},.025)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // ── Recessed face shading (domed glass, lit from top) ──
        // Single virtual light source above the dial: the upper half
        // catches a faint lift, the lower half sinks into shadow, so the
        // face reads as a shallow concave well under glass.
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
        ctx.clip();
        const dome = ctx.createLinearGradient(
            cx,
            cy - R * 0.9,
            cx,
            cy + R * 0.9,
        );
        dome.addColorStop(0, `rgba(${c.rgb},.10)`);
        dome.addColorStop(0.5, "rgba(0,0,0,0)");
        dome.addColorStop(1, "rgba(0,0,0,.42)");
        ctx.fillStyle = dome;
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
        ctx.restore();

        // ── Beveled bezel (raised rim, lit from top) ──
        // Top of the band catches white light, the hue band wraps the
        // middle, the bottom falls into shadow — the classic read of a
        // solid ring lit from above.
        const bezel = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
        // Highlight is carried by the accent hue itself (no white), so
        // the crown reads as a brighter band of the same cyan instead of
        // a desaturated metallic-grey sheen.
        bezel.addColorStop(0, `rgba(${c.rgb},.55)`);
        bezel.addColorStop(0.45, `rgba(${c.rgb},.12)`);
        bezel.addColorStop(1, "rgba(0,0,0,.5)");
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
        ctx.lineWidth = R * 0.08;
        ctx.strokeStyle = bezel;
        ctx.stroke();
        ctx.restore();

        // ── Inner lip occlusion ring (recess shadow) ──
        // Inverse gradient to the bezel: the top inner edge sits in the
        // bezel's shadow, the bottom inner edge catches bounced light —
        // this inversion is what sells the "sunken face".
        const lip = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
        lip.addColorStop(0, "rgba(0,0,0,.5)");
        lip.addColorStop(1, `rgba(${c.rgb},.18)`);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.892, 0, Math.PI * 2);
        ctx.lineWidth = R * 0.018;
        ctx.strokeStyle = lip;
        ctx.stroke();
        ctx.restore();

        // Minute ticks
        for (let i = 0; i < 60; i++) {
            if (i % 5 === 0) continue;
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            ctx.save();
            ctx.strokeStyle = `rgba(${c.rgb},.32)`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(
                cx + Math.cos(a) * R * 0.845,
                cy + Math.sin(a) * R * 0.845,
            );
            ctx.lineTo(
                cx + Math.cos(a) * R * 0.885,
                cy + Math.sin(a) * R * 0.885,
            );
            ctx.stroke();
            ctx.restore();
        }

        // Hour markers
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2,
                big = i % 3 === 0;
            ctx.save();
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = big ? 3 : 1.5;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = big ? 14 : 5;
            ctx.beginPath();
            ctx.moveTo(
                cx + Math.cos(a) * R * (big ? 0.66 : 0.74),
                cy + Math.sin(a) * R * (big ? 0.66 : 0.74),
            );
            ctx.lineTo(
                cx + Math.cos(a) * R * 0.885,
                cy + Math.sin(a) * R * 0.885,
            );
            ctx.stroke();
            ctx.restore();
        }

        // Numbers 12/3/6/9
        ctx.save();
        ctx.fillStyle = c.accent;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 10;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `bold ${R * 0.098}px Orbitron,monospace`;
        [
            [0, "12"],
            [3, "3"],
            [6, "6"],
            [9, "9"],
        ].forEach(([i, lbl]) => {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            ctx.fillText(
                lbl,
                cx + Math.cos(a) * R * 0.6,
                cy + Math.sin(a) * R * 0.6,
            );
        });
        ctx.restore();

        return off;
    }

    // ── Design 2: Minimal (dot markers, no bezel, thin ring) ──
    function buildFaceMinimal(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Soft face glow, kept faint: the design reads by absence.
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.05);
        bg.addColorStop(0, `rgba(${c.rgb},.05)`);
        bg.addColorStop(0.65, `rgba(${c.rgb},.02)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // Hairline ring instead of a bezel
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.30)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        // Dot markers: quarters are larger and glow a little; the rest
        // stay tiny and quiet. No numerals at all.
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const big = i % 3 === 0;
            const r = big ? R * 0.013 : R * 0.006;
            ctx.save();
            ctx.beginPath();
            ctx.arc(
                cx + Math.cos(a) * R * 0.86,
                cy + Math.sin(a) * R * 0.86,
                r,
                0,
                Math.PI * 2,
            );
            ctx.fillStyle = big ? c.accent : `rgba(${c.rgb},.45)`;
            if (big) {
                ctx.shadowColor = c.accent;
                ctx.shadowBlur = 8;
            }
            ctx.fill();
            ctx.restore();
        }

        return off;
    }

    // ── Design 1: Neon Segments (baton markers, flat bezel; the
    //    60-segment progress ring is the DYNAMIC layer, see drawClock) ──
    function buildFaceSegments(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Face glow, a touch stronger: neon earns its light.
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.08);
        bg.addColorStop(0, `rgba(${c.rgb},.09)`);
        bg.addColorStop(0.65, `rgba(${c.rgb},.03)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // Flat bezel: two clean concentric rings, no dome shading.
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.45)`;
        ctx.lineWidth = 2;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.80, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.16)`;
        ctx.lineWidth = 1;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();

        // Baton markers: fat quarters, slim hours, no minute ticks
        // (the segment ring already paces the perimeter).
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const big = i % 3 === 0;
            const len = big ? R * 0.10 : R * 0.045;
            const wid = big ? R * 0.018 : R * 0.009;
            ctx.save();
            ctx.translate(cx + Math.cos(a) * R * 0.71, cy + Math.sin(a) * R * 0.71);
            ctx.rotate(a + Math.PI / 2);
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = wid;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = big ? 12 : 4;
            ctx.beginPath();
            ctx.moveTo(0, -len / 2);
            ctx.lineTo(0, len / 2);
            ctx.stroke();
            ctx.restore();
        }

        return off;
    }

    // ── Design 4: Cyber HUD (radial grid, degree ticks, quarter
    //    targeting brackets) ──
    function buildFaceHud(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Face glow, cool and technical
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.08);
        bg.addColorStop(0, `rgba(${c.rgb},.08)`);
        bg.addColorStop(0.65, `rgba(${c.rgb},.025)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // Fine radial grid: 24 hairlines crossing the inner face
        ctx.save();
        ctx.strokeStyle = `rgba(${c.rgb},.10)`;
        ctx.lineWidth = 1;
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12);
            ctx.lineTo(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84);
            ctx.stroke();
        }
        // Two faint concentric grid circles
        [0.34, 0.58].forEach((f) => {
            ctx.beginPath();
            ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
            ctx.stroke();
        });
        ctx.restore();

        // Degree ticks on the outer ring: 60 minor + 12 major
        ctx.save();
        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            const big = i % 5 === 0;
            ctx.strokeStyle = big ? `rgba(${c.rgb},.55)` : `rgba(${c.rgb},.25)`;
            ctx.lineWidth = big ? 2 : 1;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * R * 0.885, cy + Math.sin(a) * R * 0.885);
            ctx.lineTo(cx + Math.cos(a) * R * 0.95, cy + Math.sin(a) * R * 0.95);
            ctx.stroke();
        }
        ctx.restore();

        // Targeting brackets at the quarters: open corner marks that
        // frame the dial like a visor readout.
        ctx.save();
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 2;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 8;
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
            const bx = cx + Math.cos(a) * R * 0.98;
            const by = cy + Math.sin(a) * R * 0.98;
            // Bracket tangent direction and its normal
            const t = a + Math.PI / 2;
            const arm = R * 0.07;
            const inw = R * 0.035;
            ctx.beginPath();
            ctx.moveTo(bx + Math.cos(t) * arm, by + Math.sin(t) * arm);
            ctx.lineTo(bx + Math.cos(t) * R * 0.02, by + Math.sin(t) * R * 0.02);
            ctx.lineTo(bx - Math.cos(a) * inw + Math.cos(t) * R * 0.02, by - Math.sin(a) * inw + Math.sin(t) * R * 0.02);
            ctx.lineTo(bx - Math.cos(a) * inw, by - Math.sin(a) * inw);
            ctx.stroke();
        }
        ctx.restore();

        return off;
    }

    // ── Design 5: Quantum Orbit (concentric particle rings, diamond
    //    reticle cardinal nodes, planetary orbital markers) ──
    function buildFaceQuantum(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Quantum core nebula glow
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.06);
        bg.addColorStop(0, `rgba(${c.rgb},.12)`);
        bg.addColorStop(0.45, `rgba(${c.rgb},.04)`);
        bg.addColorStop(0.85, `rgba(${c.rgb},.01)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // Quantum containment boundary ring with technical hash marks
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.38)`;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 6;
        ctx.stroke();

        // 36 Quantum containment ticks
        for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2;
            const isMajor = i % 9 === 0;
            const r0 = isMajor ? R * 0.895 : R * 0.92;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
            ctx.lineTo(cx + Math.cos(a) * R * 0.94, cy + Math.sin(a) * R * 0.94);
            ctx.strokeStyle = isMajor ? c.accent : `rgba(${c.rgb},.28)`;
            ctx.lineWidth = isMajor ? 2 : 1;
            ctx.stroke();
        }
        ctx.restore();

        // Concentric broken orbital ring arcs
        ctx.save();
        // Outer orbit track (dashed)
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2);
        ctx.setLineDash([14, 8]);
        ctx.strokeStyle = `rgba(${c.rgb},.20)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Middle orbit track (fine dotted)
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.60, 0, Math.PI * 2);
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = `rgba(${c.rgb},.16)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Inner particle accelerator ring with 24 fine radial hash lines
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.28, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.28)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * R * 0.26, cy + Math.sin(a) * R * 0.26);
            ctx.lineTo(cx + Math.cos(a) * R * 0.28, cy + Math.sin(a) * R * 0.28);
            ctx.strokeStyle = `rgba(${c.rgb},.24)`;
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        ctx.restore();

        // 12 Orbital Hour Nodes (4 Cardinal Diamond Reticles + 8 Planetary Nodes)
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const isCardinal = i % 3 === 0;
            const nx = cx + Math.cos(a) * R * 0.82;
            const ny = cy + Math.sin(a) * R * 0.82;

            ctx.save();
            if (isCardinal) {
                // Diamond Reticle Node at 12, 3, 6, 9
                const dSize = R * 0.045;
                ctx.translate(nx, ny);
                ctx.rotate(a + Math.PI / 2);

                // Crosshair whiskers
                ctx.beginPath();
                ctx.moveTo(0, -dSize * 1.6);
                ctx.lineTo(0, dSize * 1.6);
                ctx.moveTo(-dSize * 1.2, 0);
                ctx.lineTo(dSize * 1.2, 0);
                ctx.strokeStyle = `rgba(${c.rgb},.40)`;
                ctx.lineWidth = 1;
                ctx.stroke();

                // Diamond geometry
                ctx.beginPath();
                ctx.moveTo(0, -dSize);
                ctx.lineTo(dSize * 0.7, 0);
                ctx.lineTo(0, dSize);
                ctx.lineTo(-dSize * 0.7, 0);
                ctx.closePath();
                ctx.strokeStyle = c.accent;
                ctx.lineWidth = 2;
                ctx.fillStyle = `rgba(${c.rgb},.22)`;
                ctx.shadowColor = c.accent;
                ctx.shadowBlur = 12;
                ctx.fill();
                ctx.stroke();

                // Glowing core pin
                ctx.beginPath();
                ctx.arc(0, 0, R * 0.012, 0, Math.PI * 2);
                ctx.fillStyle = "#ffffff";
                ctx.shadowBlur = 8;
                ctx.fill();
            } else {
                // Planetary orbital nodes at 1, 2, 4, 5, 7, 8, 10, 11
                ctx.beginPath();
                ctx.arc(nx, ny, R * 0.018, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(${c.rgb},.45)`;
                ctx.lineWidth = 1.2;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(nx, ny, R * 0.008, 0, Math.PI * 2);
                ctx.fillStyle = c.accent;
                ctx.shadowColor = c.accent;
                ctx.shadowBlur = 6;
                ctx.fill();
            }
            ctx.restore();
        }

        return off;
    }

    // ── Design 6: Cyber Chrono (dual tactical subdials, tachymeter scale,
    //    faceted batons, telemetry instrumentation) ──
    function buildFaceChrono(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Precision matte face background
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.08);
        bg.addColorStop(0, `rgba(${c.rgb},.08)`);
        bg.addColorStop(0.7, `rgba(${c.rgb},.02)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // Outer Tachymeter / Telemetry Scale Bezel
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.32)`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.88, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.20)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 120 Telemetry ticks
        for (let i = 0; i < 120; i++) {
            const a = (i / 120) * Math.PI * 2 - Math.PI / 2;
            const isMajor = i % 10 === 0;
            const isSemi = i % 5 === 0;
            const len = isMajor ? R * 0.065 : isSemi ? R * 0.045 : R * 0.025;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * (R * 0.945 - len), cy + Math.sin(a) * (R * 0.945 - len));
            ctx.lineTo(cx + Math.cos(a) * R * 0.945, cy + Math.sin(a) * R * 0.945);
            ctx.strokeStyle = isMajor ? c.accent : isSemi ? `rgba(${c.rgb},.50)` : `rgba(${c.rgb},.22)`;
            ctx.lineWidth = isMajor ? 1.8 : 1;
            ctx.stroke();
        }

        // Mini telemetry markings at key angles
        const telemarks = [
            { a: 0, t: "60" },
            { a: 1, t: "400" },
            { a: 2, t: "300" },
            { a: 3, t: "240" },
            { a: 4, t: "180" },
            { a: 5, t: "140" },
            { a: 6, t: "120" },
            { a: 7, t: "100" },
            { a: 8, t: "85" },
            { a: 9, t: "75" },
            { a: 10, t: "68" },
            { a: 11, t: "64" },
        ];
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${R * 0.034}px "JetBrains Mono",monospace`;
        ctx.fillStyle = `rgba(${c.rgb},.55)`;
        telemarks.forEach((m) => {
            const a = (m.a / 12) * Math.PI * 2 - Math.PI / 2;
            const tx = cx + Math.cos(a) * R * 0.915;
            const ty = cy + Math.sin(a) * R * 0.915;
            ctx.fillText(m.t, tx, ty);
        });
        ctx.restore();

        // ── Subdial 1 (Left / 9 o'clock: 24-Hour Cycle) ──
        const subR = R * 0.20;
        const sub1X = cx - R * 0.38, sub1Y = cy;
        ctx.save();
        ctx.beginPath();
        ctx.arc(sub1X, sub1Y, subR, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${c.rgb},.04)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${c.rgb},.35)`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Subdial 1 ticks & labels (24, 6, 12, 18)
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
            const isMaj = i % 6 === 0;
            ctx.beginPath();
            ctx.moveTo(sub1X + Math.cos(a) * (subR - (isMaj ? subR * 0.22 : subR * 0.12)), sub1Y + Math.sin(a) * (subR - (isMaj ? subR * 0.22 : subR * 0.12)));
            ctx.lineTo(sub1X + Math.cos(a) * subR, sub1Y + Math.sin(a) * subR);
            ctx.strokeStyle = isMaj ? c.accent : `rgba(${c.rgb},.25)`;
            ctx.lineWidth = isMaj ? 1.5 : 0.8;
            ctx.stroke();
        }
        ctx.font = `700 ${R * 0.038}px "JetBrains Mono",monospace`;
        ctx.fillStyle = c.accent;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("24", sub1X, sub1Y - subR * 0.55);
        ctx.fillText("12", sub1X, sub1Y + subR * 0.55);
        ctx.fillText("6", sub1X + subR * 0.55, sub1Y);
        ctx.fillText("18", sub1X - subR * 0.55, sub1Y);
        ctx.restore();

        // ── Subdial 2 (Right / 3 o'clock: 60-Second Telemetry) ──
        const sub2X = cx + R * 0.38, sub2Y = cy;
        ctx.save();
        ctx.beginPath();
        ctx.arc(sub2X, sub2Y, subR, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${c.rgb},.04)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${c.rgb},.35)`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Subdial 2 ticks & labels (60, 15, 30, 45)
        for (let i = 0; i < 60; i++) {
            if (i % 5 !== 0 && i % 2 !== 0) continue;
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            const isMaj = i % 15 === 0;
            ctx.beginPath();
            ctx.moveTo(sub2X + Math.cos(a) * (subR - (isMaj ? subR * 0.22 : subR * 0.12)), sub2Y + Math.sin(a) * (subR - (isMaj ? subR * 0.22 : subR * 0.12)));
            ctx.lineTo(sub2X + Math.cos(a) * subR, sub2Y + Math.sin(a) * subR);
            ctx.strokeStyle = isMaj ? c.handSec : `rgba(${c.rgb},.25)`;
            ctx.lineWidth = isMaj ? 1.5 : 0.8;
            ctx.stroke();
        }
        ctx.font = `700 ${R * 0.038}px "JetBrains Mono",monospace`;
        ctx.fillStyle = `rgba(${c.rgb},.80)`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("60", sub2X, sub2Y - subR * 0.55);
        ctx.fillText("30", sub2X, sub2Y + subR * 0.55);
        ctx.fillText("15", sub2X + subR * 0.55, sub2Y);
        ctx.fillText("45", sub2X - subR * 0.55, sub2Y);
        ctx.restore();

        // ── Faceted Chronograph Hour Batons ──
        for (let i = 0; i < 12; i++) {
            // Skip 3 and 9 indices to leave room for subdials
            if (i === 3 || i === 9) continue;
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const is12 = i === 0;
            const is6 = i === 6;
            const bLen = is12 ? R * 0.11 : is6 ? R * 0.09 : R * 0.075;
            const bWid = is12 ? R * 0.024 : R * 0.016;

            ctx.save();
            ctx.translate(cx + Math.cos(a) * (R * 0.865 - bLen / 2), cy + Math.sin(a) * (R * 0.865 - bLen / 2));
            ctx.rotate(a + Math.PI / 2);

            // Faceted index body
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = bWid;
            ctx.lineCap = "butt";
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = is12 ? 10 : 5;
            ctx.beginPath();
            ctx.moveTo(0, -bLen / 2);
            ctx.lineTo(0, bLen / 2);
            ctx.stroke();

            // Luminous tip block
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-bWid * 0.4, bLen / 2 - R * 0.018, bWid * 0.8, R * 0.018);
            ctx.restore();
        }

        return off;
    }

    // ── Design 7: Hex Matrix (cybernetic honeycomb lattice, 12-sided bezel,
    //    chevron vector hour glyphs, illuminated neural vertices) ──
    function buildFaceMatrix(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Background glow
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.05);
        bg.addColorStop(0, `rgba(${c.rgb},.10)`);
        bg.addColorStop(0.5, `rgba(${c.rgb},.03)`);
        bg.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // 12-Sided Faceted Hex Bezel
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const px = cx + Math.cos(a) * R * 0.94;
            const py = cy + Math.sin(a) * R * 0.94;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${c.rgb},.42)`;
        ctx.lineWidth = 2;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 8;
        ctx.stroke();

        // Inner polygon frame
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const px = cx + Math.cos(a) * R * 0.87;
            const py = cy + Math.sin(a) * R * 0.87;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${c.rgb},.18)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        // Hexagonal Honeycomb Matrix (clipped to R * 0.85 circle)
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.85, 0, Math.PI * 2);
        ctx.clip();

        const hexR = R * 0.12;
        const hexW = Math.sqrt(3) * hexR;
        const hexH = 1.5 * hexR;
        const cols = Math.ceil((R * 2) / hexW) + 2;
        const rows = Math.ceil((R * 2) / hexH) + 2;

        ctx.strokeStyle = `rgba(${c.rgb},.08)`;
        ctx.lineWidth = 1;
        for (let row = -rows; row <= rows; row++) {
            for (let col = -cols; col <= cols; col++) {
                const hx = cx + col * hexW + (row % 2 !== 0 ? hexW / 2 : 0);
                const hy = cy + row * hexH;
                const dist = Math.hypot(hx - cx, hy - cy);
                if (dist > R * 0.86) continue;

                ctx.beginPath();
                for (let k = 0; k < 6; k++) {
                    const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
                    const vx = hx + Math.cos(ang) * hexR * 0.92;
                    const vy = hy + Math.sin(ang) * hexR * 0.92;
                    if (k === 0) ctx.moveTo(vx, vy);
                    else ctx.lineTo(vx, vy);
                }
                ctx.closePath();
                ctx.stroke();
            }
        }
        ctx.restore();

        // 12 Chevron Vector Hour Glyphs
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const isCardinal = i % 3 === 0;
            const gx = cx + Math.cos(a) * R * 0.76;
            const gy = cy + Math.sin(a) * R * 0.76;

            ctx.save();
            ctx.translate(gx, gy);
            ctx.rotate(a + Math.PI / 2);

            ctx.strokeStyle = c.accent;
            ctx.lineWidth = isCardinal ? 2.5 : 1.6;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = isCardinal ? 12 : 5;

            const cw = isCardinal ? R * 0.045 : R * 0.03;
            const ch = isCardinal ? R * 0.025 : R * 0.016;

            // Outer chevron
            ctx.beginPath();
            ctx.moveTo(-cw, -ch);
            ctx.lineTo(0, ch);
            ctx.lineTo(cw, -ch);
            ctx.stroke();

            // Double chevron for cardinals
            if (isCardinal) {
                ctx.beginPath();
                ctx.moveTo(-cw * 0.75, -ch - R * 0.02);
                ctx.lineTo(0, ch - R * 0.02);
                ctx.lineTo(cw * 0.75, -ch - R * 0.02);
                ctx.stroke();
            }

            // Circuit trace extending outward to the bezel
            ctx.beginPath();
            ctx.moveTo(0, ch + R * 0.01);
            ctx.lineTo(0, ch + R * 0.08);
            ctx.strokeStyle = `rgba(${c.rgb},.30)`;
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.restore();
        }

        return off;
    }

    // ── Design 8: Reactor Core (Fusion Tokamak / Arc Reactor plasma core,
    //    magnetic containment rings, 12 radial injector coils, thermal slots) ──
    function buildFaceReactor(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        // Near-black stage. A milky radial wash read as cloud and
        // sat on top of the plasma lines.
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
        ctx.fillStyle = "#07090d";
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.50)`;
        ctx.lineWidth = 3;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 10;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.88, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.22)`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            const isHour = i % 5 === 0;
            const r1 = isHour ? R * 0.885 : R * 0.90;
            const r2 = R * 0.935;
            const x1 = cx + Math.cos(a) * r1;
            const y1 = cy + Math.sin(a) * r1;
            const x2 = cx + Math.cos(a) * r2;
            const y2 = cy + Math.sin(a) * r2;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = isHour ? c.accent : `rgba(${c.rgb},.32)`;
            ctx.lineWidth = isHour ? 2.2 : 1;
            ctx.stroke();
        }

        const cardAngles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
        for (let k = 0; k < 4; k++) {
            const ca = cardAngles[k];
            ctx.save();
            ctx.translate(cx + Math.cos(ca) * (R * 0.94), cy + Math.sin(ca) * (R * 0.94));
            ctx.rotate(ca + Math.PI / 2);
            ctx.beginPath();
            const bw = R * 0.034, bh = R * 0.040;
            ctx.rect(-bw, -bh / 2, bw * 2, bh);
            ctx.fillStyle = "#12151e";
            ctx.fill();
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.6;
            ctx.shadowBlur = 6;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, R * 0.010, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.restore();
        }

        // Small nodes on an open orbit. The old coils read as solar
        // panels and ran into the wordmark. These stay outside it.
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.68, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.14)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        for (let i = 0; i < 12; i++) {
            const hNum = i === 0 ? 12 : i;
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const cosA = Math.cos(a), sinA = Math.sin(a);
            const mx = cx + cosA * R * 0.68;
            const my = cy + sinA * R * 0.68;
            const cardinal = i % 3 === 0;

            ctx.save();
            ctx.translate(mx, my);
            ctx.rotate(a + Math.PI / 2);
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = cardinal ? 8 : 4;
            if (cardinal) {
                const d = R * 0.028;
                ctx.beginPath();
                ctx.moveTo(0, -d);
                ctx.lineTo(d * 0.72, 0);
                ctx.lineTo(0, d);
                ctx.lineTo(-d * 0.72, 0);
                ctx.closePath();
                ctx.strokeStyle = c.accent;
                ctx.lineWidth = 1.4;
                ctx.fillStyle = `rgba(${c.rgb},.16)`;
                ctx.fill();
                ctx.stroke();
            } else {
                ctx.beginPath();
                ctx.arc(0, 0, R * 0.016, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(${c.rgb},.55)`;
                ctx.lineWidth = 1.2;
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(0, 0, cardinal ? R * 0.006 : R * 0.005, 0, Math.PI * 2);
            ctx.fillStyle = cardinal ? "#ffffff" : c.accent;
            ctx.fill();
            ctx.restore();

            const numR = R * 0.80;
            const nx = cx + cosA * numR;
            const ny = cy + sinA * numR;
            ctx.font = `bold ${Math.round(R * 0.082)}px Orbitron, monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = c.accent;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 6;
            ctx.fillText(hNum < 10 ? `0${hNum}` : `${hNum}`, nx, ny);
        }

        const coreR = R * 0.28;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(12, 16, 24, 0.92)";
        ctx.fill();
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 1.8;
        ctx.shadowBlur = 10;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 0.70, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.16)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 0.40, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.10)`;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();
        return off;
    }

    // ── Design 9: Circuit PCB (Silicon microprocessor, 45-degree bus traces,
    //    SMD solder pads, micro-vias, ground plane matrix) ──
    function buildFaceCircuit(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
        ctx.fillStyle = "#0c1017";
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.93, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.35)`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.88, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.16)`;
        ctx.lineWidth = 1.0;
        ctx.stroke();

        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            const isHour = i % 5 === 0;
            const r1 = isHour ? R * 0.895 : R * 0.905;
            const r2 = R * 0.93;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
            ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
            ctx.strokeStyle = isHour ? c.accent : `rgba(${c.rgb},.28)`;
            ctx.lineWidth = isHour ? 1.6 : 1;
            ctx.stroke();
        }

        const chipSz = R * 0.22;
        ctx.save();
        ctx.translate(cx, cy);

        ctx.beginPath();
        ctx.rect(-chipSz, -chipSz, chipSz * 2, chipSz * 2);
        ctx.fillStyle = "#141822";
        ctx.fill();
        ctx.strokeStyle = `rgba(${c.rgb},.60)`;
        ctx.lineWidth = 1.8;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(-chipSz + R * 0.030, -chipSz + R * 0.030, R * 0.012, 0, Math.PI * 2);
        ctx.fillStyle = c.accent;
        ctx.fill();

        const pins = 4;
        const pinSpan = (chipSz * 1.35) / (pins - 1);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = `rgba(${c.rgb},.45)`;
        for (let p = 0; p < pins; p++) {
            const offset = -chipSz * 0.8 + p * pinSpan;
            ctx.beginPath(); ctx.moveTo(offset, -chipSz); ctx.lineTo(offset, -chipSz - R * 0.035); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(offset, chipSz); ctx.lineTo(offset, chipSz + R * 0.035); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(-chipSz, offset); ctx.lineTo(-chipSz - R * 0.035, offset); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(chipSz, offset); ctx.lineTo(chipSz + R * 0.035, offset); ctx.stroke();
        }

        ctx.font = `bold ${Math.round(R * 0.034)}px "Space Grotesk", monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = c.accent;
        ctx.shadowBlur = 0;
        ctx.fillText("CPU-64", 0, -chipSz * 0.64);
        ctx.font = `600 ${Math.round(R * 0.026)}px "Space Grotesk", monospace`;
        ctx.fillStyle = `rgba(${c.rgb},.65)`;
        ctx.fillText("CLK", 0, chipSz * 0.64);

        ctx.restore();

        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const cosA = Math.cos(a), sinA = Math.sin(a);
            const isCardinal = i % 3 === 0;

            // Straight runs in the outer band, clear of the wordmark.
            const rStart = R * 0.62;
            const rEnd = R * 0.74;
            const x0 = cx + cosA * rStart;
            const y0 = cy + sinA * rStart;
            const x2 = cx + cosA * rEnd;
            const y2 = cy + sinA * rEnd;

            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = `rgba(${c.rgb},.40)`;
            ctx.lineWidth = isCardinal ? 1.5 : 1.1;
            ctx.stroke();

            const padR = R * 0.68;
            ctx.save();
            ctx.translate(cx + cosA * padR, cy + sinA * padR);
            ctx.rotate(a + Math.PI / 2);
            const pw = R * 0.020;
            const ph = R * 0.009;
            ctx.beginPath();
            ctx.rect(-pw, -ph, pw * 2, ph * 2);
            ctx.fillStyle = "#1a1e28";
            ctx.fill();
            ctx.strokeStyle = `rgba(${c.rgb},.45)`;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();

            ctx.beginPath();
            ctx.arc(x2, y2, isCardinal ? R * 0.013 : R * 0.008, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${c.rgb},.55)`;
            ctx.lineWidth = 1.1;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x2, y2, isCardinal ? R * 0.004 : R * 0.0025, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();

            const numR = R * 0.80;
            const hNum = i === 0 ? 12 : i;
            const nx = cx + cosA * numR;
            const ny = cy + sinA * numR;
            const txt = hNum < 10 ? `[0${hNum}]` : `[${hNum}]`;
            ctx.font = `bold ${Math.round(R * 0.062)}px "Space Grotesk", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = c.accent;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 5;
            ctx.fillText(txt, nx, ny);
        }

        ctx.restore();
        return off;
    }

    // ── Design 10: Gem Crown (accent-tinted facets and a fine bezel) ──
    function buildFaceGemCrown(W, H, cx, cy, R, c) {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d");

        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.06);
        bg.addColorStop(0,    `rgba(${c.rgb},.08)`);
        bg.addColorStop(0.35, `rgba(${c.rgb},.04)`);
        bg.addColorStop(0.55, `rgba(${c.rgb},.025)`);
        bg.addColorStop(0.75, `rgba(${c.rgb},.01)`);
        bg.addColorStop(1,    "transparent");
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();

        // ── Outer bezel: fine accent rings ──
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.35)`;
        ctx.lineWidth = 2;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 6;
        ctx.stroke();

        // Inner bezel ring
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.895, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.18)`;
        ctx.lineWidth = 1;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();

        // ── Subtle inset bezel band ──
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.9225, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.10)`;
        ctx.lineWidth = R * 0.035;
        ctx.stroke();
        ctx.restore();

        // ── Minute dots ──
        for (let i = 0; i < 60; i++) {
            if (i % 5 === 0) continue;
            const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
            ctx.save();
            ctx.beginPath();
            ctx.arc(
                cx + Math.cos(a) * R * 0.86,
                cy + Math.sin(a) * R * 0.86,
                R * 0.0055, 0, Math.PI * 2
            );
            ctx.fillStyle = `rgba(${c.rgb},.45)`;
            ctx.fill();
            ctx.restore();
        }

        // ── Concentric setting rings ──
        ctx.save();
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.70, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.14)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.38, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${c.rgb},.12)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // ── 12 Faceted Gem Hour Markers (Bespoke CyberGems Diamond Cut) ──
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            const isCardinal = i % 3 === 0;
            const is12 = i === 0;
            const gx = cx + Math.cos(a) * R * 0.82;
            const gy = cy + Math.sin(a) * R * (is12 ? 0.77 : 0.82);
            const color = c.accent;

            ctx.save();
            ctx.translate(gx, gy);
            ctx.rotate(a + Math.PI / 2);

            if (is12) {
                // ── Position 12: Master CyberGems Official Logo Emblem ──
                // Exact official vector silhouette of CyberGems (C & G glyphs)
                // from the brand design system in the active accent.
                const CG_LOGO_SVG =
                    "M4.18,5.02L4.18,4.09C4.18,3.92 4.06,3.79 3.91,3.79L3.55,3.79C3.4,3.79 3.28,3.92 3.28,4.09L3.28,4.7C3.28,4.96 3.29,5.25 3.11,5.2C3.04,5.18 2.55,4.46 2.46,4.34C2.34,4.2 1.33,2.99 1.3,2.9C1.24,2.74 1.39,2.62 1.45,2.55L2.38,1.39C2.43,1.33 2.55,1.17 2.64,1.14C2.68,1.12 2.85,1.12 3.01,1.12C3.26,1.12 3.31,1.12 3.31,1.41C3.31,1.83 3.32,2.33 3.3,2.39L3.31,2.39C3.31,2.45 3.3,2.5 3.3,2.54C3.31,2.7 3.43,2.84 3.57,2.84L3.9,2.84C4.04,2.84 4.17,2.71 4.17,2.54L4.17,2.28C4.18,1.85 4.19,1.08 4.17,0.59L4.17,0.39C4.17,0.29 4.16,0.21 4.14,0.15C4.13,0.14 4.13,0.13 4.13,0.13C4.09,0.07 4.04,0.03 3.96,0.01C3.88,-0 3.33,0.01 3.03,0.01C2.78,-0 2.45,-0.01 2.29,0.02C2.09,0.06 1.89,0.36 1.76,0.52C1.69,0.62 1.61,0.72 1.53,0.81L0.13,2.55C-0.17,2.91 0.08,3.03 0.48,3.53C0.79,3.91 1.1,4.28 1.42,4.67C1.57,4.86 1.73,5.04 1.89,5.23C2.04,5.43 2.2,5.61 2.36,5.81C2.82,6.35 3.31,6.97 3.78,7.51C3.84,7.58 3.94,7.75 4.08,7.69C4.2,7.64 4.17,7.41 4.17,7.24C4.18,6.5 4.18,5.76 4.18,5.02ZM4.85,0.02C4.68,0.05 4.63,0.18 4.63,0.39L4.63,7.22C4.63,7.4 4.59,7.67 4.75,7.7C4.87,7.73 4.96,7.59 5.08,7.46C5.17,7.35 5.25,7.25 5.34,7.14C5.39,7.08 5.43,7.04 5.48,6.98L6.67,5.55C6.76,5.43 6.85,5.35 6.94,5.23L7.2,4.91C7.4,4.64 8.7,3.17 8.73,3.06C8.82,2.81 8.54,2.85 8.39,2.85L6.8,2.85L6.45,2.85C6.27,2.85 6.17,2.93 6.15,3.12C6.14,3.25 6.14,3.53 6.17,3.62C6.29,3.91 6.51,3.72 6.62,3.82C6.68,3.87 6.66,3.97 6.62,4.03C6.58,4.08 6.53,4.13 6.49,4.18L5.69,5.15C5.64,5.21 5.54,5.23 5.52,5.13C5.5,5.08 5.51,1.84 5.51,1.42C5.51,1.12 5.56,1.12 5.81,1.12C5.99,1.12 6.16,1.09 6.28,1.21C6.44,1.38 6.93,2.06 7.07,2.16C7.14,2.21 7.26,2.22 7.37,2.22C7.58,2.22 7.8,2.23 8,2.23C8.22,2.22 8.36,2.16 8.14,1.87C8.05,1.75 7.97,1.66 7.87,1.54C7.78,1.44 7.7,1.31 7.62,1.21L6.83,0.24C6.61,-0.07 6.42,0.01 5.94,0.01C5.77,0.01 4.94,-0 4.85,0.02Z";

                if (typeof Path2D !== "undefined") {
                    const cgPath = new Path2D(CG_LOGO_SVG);
                    const targetH = R * 0.15;
                    const s = targetH / 7.82;
                    ctx.scale(s, s);
                    ctx.translate(-4.325, -3.84);

                    // Solid ink and a fine edge keep the small glyphs distinct.
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = c.accent;
                    ctx.fill(cgPath);
                    ctx.strokeStyle = `rgba(${c.rgb},.85)`;
                    ctx.lineWidth = 0.10;
                    ctx.stroke(cgPath);
                }
            } else {
                // ── Positions 1..11: 3D Faceted Brilliant Cut Diamonds ──
                const gSize = isCardinal ? R * 0.046 : R * 0.034;
                const wT = gSize * 0.58;   // table half-width
                const wG = gSize * 1.05;   // girdle half-width
                const hT = gSize * 0.80;   // top level (-hT)
                const hG = gSize * 0.20;   // girdle level (-hG)
                const hP = gSize * 1.18;   // culet point (+hP)
                const tH = -hG * 0.35;     // inner facet center

                // 1. Outer diamond silhouette with glow
                ctx.shadowColor = color;
                ctx.shadowBlur = isCardinal ? 6 : 3;

                // Left facet plane (light reflection side)
                ctx.beginPath();
                ctx.moveTo(-wT, -hT);
                ctx.lineTo(0, -hT);
                ctx.lineTo(0, tH);
                ctx.lineTo(-wT * 0.6, tH);
                ctx.lineTo(-wG, -hG);
                ctx.closePath();
                ctx.fillStyle = `rgba(${c.rgb},0.45)`;
                ctx.fill();

                // Right facet plane (body shade)
                ctx.beginPath();
                ctx.moveTo(0, -hT);
                ctx.lineTo(wT, -hT);
                ctx.lineTo(wG, -hG);
                ctx.lineTo(wT * 0.6, tH);
                ctx.lineTo(0, tH);
                ctx.closePath();
                ctx.fillStyle = `rgba(${c.rgb},0.28)`;
                ctx.fill();

                // Left lower pavilion facet
                ctx.beginPath();
                ctx.moveTo(-wG, -hG);
                ctx.lineTo(0, tH);
                ctx.lineTo(0, hP);
                ctx.closePath();
                ctx.fillStyle = `rgba(${c.rgb},0.38)`;
                ctx.fill();

                // Right lower pavilion facet
                ctx.beginPath();
                ctx.moveTo(wG, -hG);
                ctx.lineTo(0, tH);
                ctx.lineTo(0, hP);
                ctx.closePath();
                ctx.fillStyle = `rgba(${c.rgb},0.22)`;
                ctx.fill();

                // Table facet (crown brilliant kite)
                ctx.beginPath();
                ctx.moveTo(0, -hT * 0.96);
                ctx.lineTo(wT * 0.55, tH);
                ctx.lineTo(0, hG * 0.5);
                ctx.lineTo(-wT * 0.55, tH);
                ctx.closePath();
                ctx.fillStyle = "rgba(255,255,255,0.40)";
                ctx.fill();

                // Outer silhouette stroke
                ctx.beginPath();
                ctx.moveTo(-wT, -hT);
                ctx.lineTo(wT, -hT);
                ctx.lineTo(wG, -hG);
                ctx.lineTo(0, hP);
                ctx.lineTo(-wG, -hG);
                ctx.closePath();
                ctx.strokeStyle = color;
                ctx.lineWidth = isCardinal ? 1.6 : 1.2;
                ctx.stroke();

                // Fine internal facet lines
                ctx.beginPath();
                ctx.moveTo(-wT, -hT); ctx.lineTo(0, tH);
                ctx.moveTo(wT, -hT);  ctx.lineTo(0, tH);
                ctx.moveTo(-wG, -hG); ctx.lineTo(0, tH);
                ctx.moveTo(wG, -hG);  ctx.lineTo(0, tH);
                ctx.moveTo(0, hP);    ctx.lineTo(0, tH);
                ctx.strokeStyle = "rgba(255,255,255,0.35)";
                ctx.lineWidth = 0.8;
                ctx.shadowBlur = 0;
                ctx.stroke();

                // 4-Prong micro-chaton claws at the 4 key corners
                ctx.fillStyle = "rgba(255,255,255,0.90)";
                const pR = gSize * 0.08;
                const prongs = [
                    [-wT, -hT],
                    [wT, -hT],
                    [-wG, -hG],
                    [wG, -hG]
                ];
                for (let p = 0; p < 4; p++) {
                    ctx.beginPath();
                    ctx.arc(prongs[p][0], prongs[p][1], pR, 0, Math.PI * 2);
                    ctx.fill();
                }

                // Central brilliance white spark
                ctx.beginPath();
                ctx.arc(0, tH * 0.8, gSize * 0.16, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(255,255,255,0.85)";
                ctx.shadowColor = color;
                ctx.shadowBlur = isCardinal ? 4 : 2;
                ctx.fill();
            }

            ctx.restore();
        }

        return off;
    }

    function drawClock(ts, force) {

        const canvas = document.getElementById("clock-canvas");
        if (!canvas || curView !== "home" || !mainActive) {
            clockRaf = null;
            return;
        }
        // Schedule the next frame first, then bail out early if we are
        // still inside the current frame budget (framerate cap).
        if (!force) {
            clockRaf = requestAnimationFrame(drawClock);
        }
        if (ts === undefined) ts = performance.now();
        if (!force && ts - clockLastFrame < CLOCK_FRAME_MS - 0.5) {
            return;
        }
        clockLastFrame = ts;

        const ctx = canvas.getContext("2d");
        const W = canvas.width,
            H = canvas.height;
        const cx = W / 2,
            cy = H / 2,
            R = Math.min(W, H) * 0.46;
        const c = themeColors();

        const now = new Date();
        const ms = now.getMilliseconds();
        const sec = now.getSeconds() + ms / 1000;
        const min = now.getMinutes() + sec / 60;
        const hr = (now.getHours() % 12) + min / 60;
        const secA = (sec / 60) * Math.PI * 2 - Math.PI / 2;
        const minA = (min / 60) * Math.PI * 2 - Math.PI / 2;
        const hrA = (hr / 12) * Math.PI * 2 - Math.PI / 2;

        ctx.clearRect(0, 0, W, H);

        // Static face: rendered once to an offscreen canvas and reused
        // every frame (see buildClockFace). Rebuilt only when the canvas
        // size, accent color or dial design changes — the ticks/markers/
        // numerals and their shadowBlur strokes no longer redraw at 60fps.
        const design = currentClockDesign();
        const faceKey = `${W}x${H}|${c.accent}|${c.rgb}|d${design}`;
        if (faceKey !== clockFaceKey) {
            clockFaceCanvas = buildClockFace(W, H, cx, cy, R, c);
            clockFaceKey = faceKey;
        }
        ctx.drawImage(clockFaceCanvas, 0, 0);

        // ── Breathing outer rim highlight (signature glow) ──
        // Segments keeps the rim flat: its 60-segment ring IS the
        // second indicator, a second glow would fight it.
        if (design !== 1) {
            const rimR = design === 5 || design === 7 || design === 8 || design === 9 || design === 10 ? R * 0.94 : R * 0.985;
            const br =
                0.68 +
                0.18 * (1 - Math.cos((Date.now() * 2 * Math.PI) / 3200));
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, rimR, 0, Math.PI * 2);
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = design === 5 ? 2.5 : 2;
            ctx.globalAlpha = br;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = design === 5 ? 16 : 10;
            ctx.stroke();
            ctx.restore();
        }

        // ── Segments: 60-segment progress ring (design 1) ──
        // Lit segments = whole elapsed seconds; the leading segment
        // fills smoothly with the in-flight second, so the ring sweeps
        // once per minute exactly like the second hand it replaces.
        if (design === 1) {
            const segR = R * 0.885;
            const gap = (Math.PI * 2) / 240; // angular gap between segments
            const total = 60;
            for (let i = 0; i < total; i++) {
                const lit = sec >= i + 1;
                const partial = Math.min(1, Math.max(0, sec - i));
                const a0 = (i / total) * Math.PI * 2 - Math.PI / 2 + gap;
                const a1 = ((i + 1) / total) * Math.PI * 2 - Math.PI / 2 - gap;
                const alpha = lit ? 0.85 : 0.18 + partial * 0.67;
                ctx.save();
                ctx.beginPath();
                ctx.arc(cx, cy, segR, a0, Math.max(a0 + 0.001, a1));
                ctx.strokeStyle = `rgba(${c.rgb},${alpha})`;
                ctx.lineWidth = R * 0.045;
                ctx.shadowColor = c.accent;
                ctx.shadowBlur = lit || partial > 0 ? 8 : 0;
                ctx.stroke();
                ctx.restore();
            }
        }

        // ── Quantum Orbit: Dynamic Rotating Quantum Arcs (design 5) ──
        if (design === 5) {
            const rot1 = ((Date.now() / 4800) % (Math.PI * 2));
            const rot2 = -((Date.now() / 6200) % (Math.PI * 2));
            ctx.save();
            ctx.strokeStyle = `rgba(${c.rgb},.30)`;
            ctx.lineWidth = 1.2;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 6;
            // Arc 1
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.60, rot1, rot1 + Math.PI * 0.7);
            ctx.stroke();
            // Arc 2
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.72, rot2, rot2 + Math.PI * 0.5);
            ctx.stroke();
            ctx.restore();
        }

        // ── Cyber Chrono: Dynamic Functional Subdial Needles (design 6) ──
        if (design === 6) {
            const sub1X = cx - R * 0.38, sub1Y = cy;
            const sub2X = cx + R * 0.38, sub2Y = cy;
            const subLen = R * 0.135;

            // Subdial 1: 24-Hour needle
            const a24 = (((now.getHours() % 24) + min / 60) / 24) * Math.PI * 2 - Math.PI / 2;
            ctx.save();
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.6;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 5;
            ctx.beginPath();
            ctx.moveTo(sub1X - Math.cos(a24) * (subLen * 0.25), sub1Y - Math.sin(a24) * (subLen * 0.25));
            ctx.lineTo(sub1X + Math.cos(a24) * subLen, sub1Y + Math.sin(a24) * subLen);
            ctx.stroke();
            // Pivot pin
            ctx.beginPath();
            ctx.arc(sub1X, sub1Y, R * 0.015, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.restore();

            // Subdial 2: 60-Second telemetry needle
            const a60 = (sec / 60) * Math.PI * 2 - Math.PI / 2;
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.4;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 6;
            ctx.beginPath();
            ctx.moveTo(sub2X - Math.cos(a60) * (subLen * 0.25), sub2Y - Math.sin(a60) * (subLen * 0.25));
            ctx.lineTo(sub2X + Math.cos(a60) * subLen, sub2Y + Math.sin(a60) * subLen);
            ctx.stroke();
            // Pivot pin
            ctx.beginPath();
            ctx.arc(sub2X, sub2Y, R * 0.015, 0, Math.PI * 2);
            ctx.fillStyle = c.handSec;
            ctx.fill();
            ctx.restore();
        }

        // ── Reactor Core: Dynamic Plasma Vortex & Flux Pulse (design 8) ──
        if (design === 8) {
            const plasmaRot = ((Date.now() / 4200) % (Math.PI * 2));
            ctx.save();
            ctx.strokeStyle = `rgba(${c.rgb},.75)`;
            ctx.lineWidth = 1.6;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 6;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.23, plasmaRot, plasmaRot + Math.PI * 0.6);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.23, plasmaRot + Math.PI, plasmaRot + Math.PI * 1.6);
            ctx.stroke();
            const pulse = 0.03 + 0.03 * (1 + Math.sin(Date.now() / 500));
            ctx.fillStyle = `rgba(${c.rgb},${pulse})`;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.14, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // ── Circuit PCB: Dynamic Clock Signal Activity (design 9) ──
        if (design === 9) {
            const pulseStep = Math.floor((Date.now() / 400) % 4);
            const cardAngles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
            const a = cardAngles[pulseStep];
            const px = cx + Math.cos(a) * (R * 0.74);
            const py = cy + Math.sin(a) * (R * 0.74);
            ctx.save();
            ctx.fillStyle = c.accent;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(px, py, R * 0.016, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Brand wordmark — pendulum sweep: a soft glow walks across the
        // word one letter per exact second, swinging left↔right like a
        // metronome. The text is user-editable (settings: clockBrand);
        // empty falls back to the default, and it is always uppercased.
        if (cfg.clockShowBrand !== false) {
        ctx.save();
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const rawBrand = (cfg.clockBrand || "").trim();
        const word = (rawBrand || "CYBERGEMS").toUpperCase().slice(0, 16);
        const tracking = R * 0.004;
        const fontLoaded = document.fonts ? document.fonts.check("16px Orbitron") : true;
        const gemsKey = `${R}|${tracking}|${word}|${fontLoaded}`;
        if (gemsKey !== cybergemsCacheKey) {
            cybergemsCacheKey = gemsKey;
            // Start at the nominal size, then shrink to fit the dial so long
            // names never overflow the face. Measured with the real font so
            // the fit is exact per glyph.
            let fontPx = R * 0.066;
            const maxWidth = R * 1.18;
            const measure = (px) => {
                ctx.font = `${px}px Orbitron,monospace`;
                const widths = [];
                let total = 0;
                for (let i = 0; i < word.length; i++) {
                    widths.push(ctx.measureText(word[i]).width);
                    total += widths[i] + (i < word.length - 1 ? tracking : 0);
                }
                return { widths, total };
            };
            let m = measure(fontPx);
            if (m.total > maxWidth && m.total > 0) {
                fontPx *= maxWidth / m.total;
                m = measure(fontPx);
            }
            cybergemsFontPx = fontPx;
            cybergemsWidths = m.widths;
            cybergemsTotal = m.total;
        }
        ctx.font = `${cybergemsFontPx}px Orbitron,monospace`;
        const widths = cybergemsWidths;
        const total = cybergemsTotal;
        // Triangle wave: 0→span then span→0, advancing one unit per second,
        // so the peak lands exactly on a letter on every whole second and
        // works for any word length.
        const span = word.length - 1;
        const per = span * 2;
        const ph = per > 0 ? sec % per : 0;
        const center = span > 0 ? (ph <= span ? ph : per - ph) : 0;
        const wy = cy + R * 0.44;
        let wx = cx - total / 2;
        for (let i = 0; i < word.length; i++) {
            const lit = Math.max(0, 1 - Math.abs(i - center) / 1.7);
            const a = 0.34 + 0.58 * lit;
            ctx.fillStyle = `rgba(${c.rgb},${a})`;
            ctx.shadowColor = c.accent;
            ctx.shadowBlur = 2 + 6 * lit;
            ctx.fillText(word[i], wx, wy);
            wx += widths[i] + tracking;
        }
        ctx.restore();
        }

        // Hands — per-design character:
        // 1 (Segments), 3 (Classic): standard cast-shadowed hands
        // 2 (Minimal): slim glow-only hands
        // 4 (HUD): angular HUD vector indicators
        // 5 (Quantum): energy lance hands with diamond aperture + comet second tracer
        // 6 (Chrono): faceted skeleton sword hands with lume windows + precision second needle
        // 7 (Hex Matrix): stealth angular arrowhead vector hands
        if (design === 2) {
            hand(ctx, cx, cy, hrA, R * 0.50, 2.5, c.accent, 8);
            hand(ctx, cx, cy, minA, R * 0.74, 2, c.accent, 6);
            hand(ctx, cx, cy, secA, R * 0.85, 1, c.handSec, 10);
        } else if (design === 4) {
            hudHand(ctx, cx, cy, hrA, R * 0.52, R * 0.10, 3.5, c.accent);
            hudHand(ctx, cx, cy, minA, R * 0.74, R * 0.12, 3, c.accent);
            hudHand(ctx, cx, cy, secA, R * 0.86, R * 0.14, 1.5, c.handSec);
        } else if (design === 5) {
            quantumHand(ctx, cx, cy, hrA, R * 0.50, 4.0, c.accent);
            quantumHand(ctx, cx, cy, minA, R * 0.74, 2.8, c.accent);
            // Quantum Second hand: laser beam with comet tracer at tip & diamond tail
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.4;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.14), cy - Math.sin(secA) * (R * 0.14));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.84), cy + Math.sin(secA) * (R * 0.84));
            ctx.stroke();

            // Orbital Comet node at second tip
            const stx = cx + Math.cos(secA) * (R * 0.84);
            const sty = cy + Math.sin(secA) * (R * 0.84);
            ctx.beginPath();
            ctx.arc(stx, sty, R * 0.02, 0, Math.PI * 2);
            ctx.fillStyle = c.handSec;
            ctx.shadowBlur = 16;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(stx, sty, R * 0.009, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            ctx.restore();
        } else if (design === 6) {
            chronoHand(ctx, cx, cy, hrA, R * 0.50, 5.2, c.accent);
            chronoHand(ctx, cx, cy, minA, R * 0.74, 3.8, c.accent);
            // Chrono Second needle with circular balance ring
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.5;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.16), cy - Math.sin(secA) * (R * 0.16));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.85), cy + Math.sin(secA) * (R * 0.85));
            ctx.stroke();
            // Balance ring
            const bx = cx - Math.cos(secA) * (R * 0.09);
            const by = cy - Math.sin(secA) * (R * 0.09);
            ctx.beginPath();
            ctx.arc(bx, by, R * 0.024, 0, Math.PI * 2);
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.restore();
        } else if (design === 7) {
            matrixHand(ctx, cx, cy, hrA, R * 0.48, 5.0, c.accent);
            matrixHand(ctx, cx, cy, minA, R * 0.72, 3.5, c.accent);
            // Matrix Second needle with chevron arrow tip
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.5;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.14), cy - Math.sin(secA) * (R * 0.14));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.83), cy + Math.sin(secA) * (R * 0.83));
            ctx.stroke();
            // Chevron arrow tip
            const sx = cx + Math.cos(secA) * (R * 0.83);
            const sy = cy + Math.sin(secA) * (R * 0.83);
            ctx.translate(sx, sy);
            ctx.rotate(secA + Math.PI / 2);
            ctx.beginPath();
            ctx.moveTo(-R * 0.022, R * 0.025);
            ctx.lineTo(0, -R * 0.02);
            ctx.lineTo(R * 0.022, R * 0.025);
            ctx.stroke();
            ctx.restore();
        } else if (design === 8) {
            reactorHand(ctx, cx, cy, hrA, R * 0.50, 4.8, c.accent);
            reactorHand(ctx, cx, cy, minA, R * 0.74, 3.4, c.accent);
            // Reactor Core second hand: high-energy ion beam with plasma particle tip
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.5;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.16), cy - Math.sin(secA) * (R * 0.16));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.86), cy + Math.sin(secA) * (R * 0.86));
            ctx.stroke();
            // Ion particle at tip
            const ix = cx + Math.cos(secA) * (R * 0.86);
            const iy = cy + Math.sin(secA) * (R * 0.86);
            ctx.beginPath();
            ctx.arc(ix, iy, R * 0.016, 0, Math.PI * 2);
            ctx.fillStyle = c.handSec;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(ix, iy, R * 0.007, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            ctx.restore();
        } else if (design === 9) {
            circuitHand(ctx, cx, cy, hrA, R * 0.48, 5.2, c.accent);
            circuitHand(ctx, cx, cy, minA, R * 0.72, 3.6, c.accent);
            // Circuit PCB second hand: precision gold probe needle with SMD square balance
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.2;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.14), cy - Math.sin(secA) * (R * 0.14));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.85), cy + Math.sin(secA) * (R * 0.85));
            ctx.stroke();
            // SMD balance square at tail
            const bx = cx - Math.cos(secA) * (R * 0.10);
            const by = cy - Math.sin(secA) * (R * 0.10);
            ctx.save();
            ctx.translate(bx, by);
            ctx.rotate(secA);
            ctx.beginPath();
            const sq = R * 0.016;
            ctx.rect(-sq, -sq, sq * 2, sq * 2);
            ctx.fillStyle = c.handSec;
            ctx.fill();
            ctx.restore();
            ctx.restore();
        } else if (design === 10) {
            gemHand(ctx, cx, cy, hrA, R * 0.50, 4.0, c.accent);
            gemHand(ctx, cx, cy, minA, R * 0.74, 2.8, c.accent);
            // Gem Crown second hand: slim needle with gem tip
            ctx.save();
            ctx.strokeStyle = c.handSec;
            ctx.lineWidth = 1.4;
            ctx.shadowColor = c.handSec;
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(secA) * (R * 0.14), cy - Math.sin(secA) * (R * 0.14));
            ctx.lineTo(cx + Math.cos(secA) * (R * 0.84), cy + Math.sin(secA) * (R * 0.84));
            ctx.stroke();
            // Small gem at second tip
            const gtx = cx + Math.cos(secA) * (R * 0.84);
            const gty = cy + Math.sin(secA) * (R * 0.84);
            ctx.beginPath();
            ctx.save();
            ctx.translate(gtx, gty);
            ctx.rotate(secA + Math.PI / 2);
            for (let k = 0; k < 4; k++) {
                const ang = (k / 4) * Math.PI * 2;
                const px = Math.cos(ang) * R * 0.018;
                const py = Math.sin(ang) * R * 0.018;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fillStyle = c.handSec;
            ctx.shadowBlur = 14;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(0, 0, R * 0.007, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            ctx.restore();
            ctx.restore();
        } else {
            hand(ctx, cx, cy, hrA, R * 0.52, 5.5, c.accent, 10);
            hand(ctx, cx, cy, minA, R * 0.74, 3.5, c.accent, 8);
            hand(ctx, cx, cy, secA, R * 0.83, 1.5, c.handSec, 12);
            hand(ctx, cx, cy, secA + Math.PI, R * 0.14, 3.5, c.handSec, 8);
        }

        // Center jewel — per-design finish
        ctx.save();
        ctx.shadowColor = c.accent;
        if (design === 2) {
            // Minimal: single clean dot
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.018, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
        } else if (design === 5) {
            // Quantum: pulsing multi-ring particle core
            ctx.shadowBlur = 18;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.038, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${c.rgb},.30)`;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.024, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.012, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
        } else if (design === 6) {
            // Chrono: knurled precision chronograph pivot
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.032, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${c.rgb},.40)`;
            ctx.fill();
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.014, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
        } else if (design === 7) {
            // Hex Matrix: glowing 6-sided crystal polygon
            ctx.shadowBlur = 14;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
                const hx = cx + Math.cos(ang) * R * 0.034;
                const hy = cy + Math.sin(ang) * R * 0.034;
                if (k === 0) ctx.moveTo(hx, hy);
                else ctx.lineTo(hx, hy);
            }
            ctx.closePath();
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.012, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
        } else if (design === 8) {
            // Reactor Core: pulsing tokamak core with concentric plasma containment rings
            ctx.shadowBlur = 16;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.038, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${c.rgb},.35)`;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.022, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.010, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
        } else if (design === 9) {
            // Circuit PCB: gold-plated square CPU die cap with pin 1 marker
            ctx.shadowBlur = 10;
            const dieSz = R * 0.032;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.beginPath();
            ctx.rect(-dieSz, -dieSz, dieSz * 2, dieSz * 2);
            ctx.fillStyle = "#1e222a";
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.5;
            ctx.fill();
            ctx.stroke();
            // Pin 1 dot
            ctx.beginPath();
            ctx.arc(-dieSz * 0.52, -dieSz * 0.52, R * 0.005, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.restore();
        } else if (design === 10) {
            // A compact stationary gem keeps the hand base quiet.
            const jewR = R * 0.038;
            ctx.save();
            ctx.shadowBlur = 4;
            ctx.shadowColor = c.accent;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
                const gx = cx + Math.cos(ang) * jewR;
                const gy = cy + Math.sin(ang) * jewR;
                if (k === 0) ctx.moveTo(gx, gy);
                else ctx.lineTo(gx, gy);
            }
            ctx.closePath();
            ctx.fillStyle = `rgba(${c.rgb},.42)`;
            ctx.fill();
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.2;
            ctx.stroke();

            // Internal facet cuts (gem table cut)
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx + Math.cos(ang) * jewR, cy + Math.sin(ang) * jewR);
            }
            ctx.strokeStyle = "rgba(255,255,255,0.30)";
            ctx.lineWidth = 0.9;
            ctx.shadowBlur = 0;
            ctx.stroke();

            // Center brilliance table
            ctx.beginPath();
            ctx.arc(cx, cy, jewR * 0.38, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${c.rgb},.85)`;
            ctx.shadowColor = "#ffffff";
            ctx.shadowBlur = 0;
            ctx.fill();
            ctx.restore();
        } else {
            // Classic & HUD: layered jeweled cap
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.028, 0, Math.PI * 2);
            ctx.fillStyle = c.accent;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.048, 0, Math.PI * 2);
            ctx.strokeStyle = c.accent;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, R * 0.016, 0, Math.PI * 2);
            ctx.fillStyle = "white";
            ctx.globalAlpha = 0.55;
            ctx.fill();
        }
        ctx.restore();
    }

    // ── Quantum Energy Lance Hand (Design 5) ──
    function quantumHand(ctx, cx, cy, angle, len, width, color) {
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const baseLen = len * 0.14;
        const apPos = len * 0.68;
        const apSize = width * 1.5;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;

        // Base shaft
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(cx - ux * baseLen, cy - uy * baseLen);
        ctx.lineTo(cx + ux * (apPos - apSize), cy + uy * (apPos - apSize));
        ctx.stroke();

        // Diamond aperture
        const ax = cx + ux * apPos;
        const ay = cy + uy * apPos;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(angle + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -apSize);
        ctx.lineTo(apSize * 0.8, 0);
        ctx.lineTo(0, apSize);
        ctx.lineTo(-apSize * 0.8, 0);
        ctx.closePath();
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, apSize * 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Tip lance
        ctx.lineWidth = Math.max(1, width * 0.6);
        ctx.beginPath();
        ctx.moveTo(cx + ux * (apPos + apSize), cy + uy * (apPos + apSize));
        ctx.lineTo(cx + ux * len, cy + uy * len);
        ctx.stroke();

        ctx.restore();
    }

    // ── Skeleton Sword Chrono Hand (Design 6) ──
    function chronoHand(ctx, cx, cy, angle, len, width, color) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.PI / 2);
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;

        const w2 = width / 2;
        const baseLen = len * 0.16;

        // Counterweight tail
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, baseLen);
        ctx.stroke();

        // Skeleton sword blade with lume window
        ctx.beginPath();
        ctx.moveTo(-w2, 0);
        ctx.lineTo(-w2, -len * 0.78);
        ctx.lineTo(0, -len);
        ctx.lineTo(w2, -len * 0.78);
        ctx.lineTo(w2, 0);
        ctx.closePath();
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Lume window cutout
        ctx.beginPath();
        ctx.moveTo(-w2 * 0.5, -len * 0.25);
        ctx.lineTo(-w2 * 0.5, -len * 0.70);
        ctx.lineTo(0, -len * 0.78);
        ctx.lineTo(w2 * 0.5, -len * 0.70);
        ctx.lineTo(w2 * 0.5, -len * 0.25);
        ctx.closePath();
        ctx.stroke();

        // Luminous pointer tip
        ctx.beginPath();
        ctx.moveTo(-w2 * 0.6, -len * 0.80);
        ctx.lineTo(0, -len * 0.96);
        ctx.lineTo(w2 * 0.6, -len * 0.80);
        ctx.closePath();
        ctx.fillStyle = "#ffffff";
        ctx.fill();

        ctx.restore();
    }

    // ── Stealth Arrowhead Matrix Hand (Design 7) ──
    function matrixHand(ctx, cx, cy, angle, len, width, color) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.PI / 2);
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;

        const w = width * 1.6;
        const baseLen = len * 0.15;

        // Tail
        ctx.lineWidth = width * 0.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, baseLen);
        ctx.stroke();

        // Chevron vector shaft
        ctx.lineWidth = width * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -len * 0.62);
        ctx.stroke();

        // Stealth Arrowhead Tip
        ctx.beginPath();
        ctx.moveTo(-w, -len * 0.60);
        ctx.lineTo(0, -len);
        ctx.lineTo(w, -len * 0.60);
        ctx.lineTo(0, -len * 0.72);
        ctx.closePath();
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 255, 255, 0.45)`;
        ctx.fill();

        ctx.restore();
    }

    // ── Reactor Core Hand (Design 8) ──
    // Tapered dual-rail ion-channel lance with luminescent tip and industrial counterweight
    function reactorHand(ctx, cx, cy, angle, len, width, color) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.PI / 2);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;

        // Base counterweight notch
        ctx.lineWidth = width * 1.2;
        ctx.beginPath();
        ctx.moveTo(-width * 0.8, len * 0.16);
        ctx.lineTo(width * 0.8, len * 0.16);
        ctx.lineTo(width * 0.5, 0);
        ctx.lineTo(-width * 0.5, 0);
        ctx.closePath();
        ctx.fill();

        // Main dual-rail magnetic blade
        ctx.lineWidth = width * 0.45;
        const w = width * 0.7;
        ctx.beginPath();
        ctx.moveTo(-w, 0);
        ctx.lineTo(-w * 0.35, -len * 0.74);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w, 0);
        ctx.lineTo(w * 0.35, -len * 0.74);
        ctx.stroke();

        // Core plasma emitter tip
        ctx.beginPath();
        ctx.moveTo(-w * 0.5, -len * 0.72);
        ctx.lineTo(0, -len);
        ctx.lineTo(w * 0.5, -len * 0.72);
        ctx.closePath();
        ctx.fillStyle = "#ffffff";
        ctx.shadowBlur = 14;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.restore();
    }

    // ── Circuit PCB Hand (Design 9) ──
    // Copper PCB bus trace with plated solder contact pad and 45-degree chamfered arrow
    function circuitHand(ctx, cx, cy, angle, len, width, color) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.PI / 2);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 8;

        // Tail via pad (circular ring with inner hole)
        const tailLen = len * 0.15;
        ctx.beginPath();
        ctx.arc(0, tailLen, width * 0.85, 0, Math.PI * 2);
        ctx.lineWidth = width * 0.4;
        ctx.stroke();

        // Main trace bus
        ctx.lineWidth = width * 0.65;
        ctx.beginPath();
        ctx.moveTo(0, tailLen - width * 0.85);
        ctx.lineTo(0, -len * 0.65);
        ctx.stroke();

        // SMD Component contact block at 65% mark
        const padY = -len * 0.65;
        const pw = width * 1.1;
        const ph = len * 0.12;
        ctx.beginPath();
        ctx.rect(-pw, padY - ph, pw * 2, ph);
        ctx.fillStyle = "#1e222a";
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Solder fillets
        ctx.fillStyle = color;
        ctx.fillRect(-pw, padY - ph, pw * 2, ph * 0.28);
        ctx.fillRect(-pw, padY - ph * 0.28, pw * 2, ph * 0.28);

        // 45-degree chamfered arrow tip
        ctx.beginPath();
        ctx.moveTo(-width * 0.6, padY - ph);
        ctx.lineTo(0, -len);
        ctx.lineTo(width * 0.6, padY - ph);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();

        ctx.restore();
    }

    // ── Gem Crown Hand (Design 10) ──
    // Slim polished hand with a small hexagonal gem set near the tip,
    // evoking haute horlogerie jewelled hands.
    function gemHand(ctx, cx, cy, angle, len, width, color) {
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const baseLen = len * 0.14;
        const gemPos = len * 0.72;
        const gemR = width * 1.2;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;

        // Base shaft
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(cx - ux * baseLen, cy - uy * baseLen);
        ctx.lineTo(cx + ux * (gemPos - gemR * 1.2), cy + uy * (gemPos - gemR * 1.2));
        ctx.stroke();

        // Diamond cut gem setting
        const gx = cx + ux * gemPos;
        const gy = cy + uy * gemPos;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(angle + Math.PI / 2);

        const wT = gemR * 0.60;
        const wG = gemR * 1.05;
        const hT = gemR * 0.80;
        const hG = gemR * 0.20;
        const hP = gemR * 1.15;

        ctx.beginPath();
        ctx.moveTo(-wT, -hT);
        ctx.lineTo(wT, -hT);
        ctx.lineTo(wG, -hG);
        ctx.lineTo(0, hP);
        ctx.lineTo(-wG, -hG);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.40;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Facet lines
        ctx.beginPath();
        ctx.moveTo(-wT, -hT); ctx.lineTo(0, 0);
        ctx.moveTo(wT, -hT);  ctx.lineTo(0, 0);
        ctx.moveTo(-wG, -hG); ctx.lineTo(0, 0);
        ctx.moveTo(wG, -hG);  ctx.lineTo(0, 0);
        ctx.moveTo(0, hP);    ctx.lineTo(0, 0);
        ctx.strokeStyle = "rgba(255,255,255,0.45)";
        ctx.lineWidth = 0.8;
        ctx.shadowBlur = 0;
        ctx.stroke();

        // Gem brilliance
        ctx.beginPath();
        ctx.arc(0, 0, gemR * 0.30, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.restore();

        // Tip lance past the gem
        ctx.lineWidth = Math.max(1, width * 0.6);
        ctx.beginPath();
        ctx.moveTo(cx + ux * (gemPos + gemR * 1.2), cy + uy * (gemPos + gemR * 1.2));
        ctx.lineTo(cx + ux * len, cy + uy * len);
        ctx.stroke();

        ctx.restore();
    }

    // Angular HUD hand: a short base bar, a gap, then the pointed tip
    // segment — reads as a vector indicator, not a physical needle.
    function hudHand(ctx, cx, cy, angle, len, tipLen, width, color) {
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        // Base-bar counterweight length, relative to the hand length so
        // all three hands share the same proportion at any dial size.
        const baseLen = len * 0.12;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 9;
        ctx.lineCap = "butt";
        // Base bar
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(cx - ux * baseLen, cy - uy * baseLen);
        ctx.lineTo(cx + ux * (len - tipLen), cy + uy * (len - tipLen));
        ctx.stroke();
        // Tip segment, slightly thinner and brighter
        ctx.lineWidth = Math.max(1, width * 0.6);
        ctx.beginPath();
        ctx.moveTo(cx + ux * len, cy + uy * len);
        ctx.lineTo(cx + ux * (len - tipLen), cy + uy * (len - tipLen));
        ctx.stroke();
        ctx.restore();
    }

    function hand(ctx, cx, cy, angle, len, width, color, blur) {
        const ex = cx + Math.cos(angle) * len;
        const ey = cy + Math.sin(angle) * len;

        // Cast shadow: single light from above → shadow falls down-right.
        // Offset scales with hand thickness so the bolder hour hand sits
        // visibly higher above the face than the slim second hand.
        ctx.save();
        ctx.translate(width * 0.7, width * 1.3);
        ctx.strokeStyle = "rgba(0,0,0,.45)";
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.shadowColor = "rgba(0,0,0,.45)";
        ctx.shadowBlur = 4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.restore();

        // Glowing hand at its true position, floating above the shadow.
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.shadowColor = color;
        ctx.shadowBlur = blur;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.restore();
    }

    function startClockAnim() {
        if (!mainActive || curView !== "home") return;
        if (!clockRaf) drawClock();
    }
    function stopClockAnim() {
        if (clockRaf) {
            cancelAnimationFrame(clockRaf);
            clockRaf = null;
        }
    }

    // ══════════════════════════════════════════════════════════════
    // CALENDAR
    // ══════════════════════════════════════════════════════════════
    let calYear,
        calMonth,
        selDate = null,
        calNotes = {};

    // ISO date key "YYYY-MM-DD" (m is 0-based)
    function isoKey(y, m, d) {
        return `${y}-${pad(m + 1)}-${pad(d)}`;
    }

    function renderCalendar() {
        const container = document.getElementById("cal-months");
        container.innerHTML = "";
        const today = new Date();
        for (let off = -1; off <= 1; off++) {
            let y = calYear,
                m = calMonth + off;
            if (m < 0) {
                m = 11;
                y--;
            }
            if (m > 11) {
                m = 0;
                y++;
            }
            const col = document.createElement("div");
            col.className = "cal-month" + (off === 0 ? "" : " adj");
            const hdr = document.createElement("div");
            hdr.className = "cal-mhdr";
            const monthsLong = getCalMonthsLong();
            hdr.textContent = `${monthsLong[m]} ${y}`;
            col.appendChild(hdr);
            const dlRow = document.createElement("div");
            dlRow.className = "cal-dhdr";
            getCalDays().forEach((l) => {
                const d = document.createElement("div");
                d.className = "cal-dlbl";
                d.textContent = l;
                dlRow.appendChild(d);
            });
            col.appendChild(dlRow);
            const grid = document.createElement("div");
            grid.className = "cal-grid";
            const startDow = (new Date(y, m, 1).getDay() + 6) % 7;
            for (let i = 0; i < startDow; i++) {
                const d = document.createElement("div");
                d.className = "cal-day om";
                grid.appendChild(d);
            }
            const lastDay = new Date(y, m + 1, 0).getDate();
            for (let d = 1; d <= lastDay; d++) {
                const cell = document.createElement("div");
                cell.className = "cal-day";
                cell.textContent = d;
                // Days must be reachable and operable from the keyboard: a div
                // with only a click handler cannot be focused, and the README
                // documented Enter/Space on a focused day that never worked.
                cell.setAttribute("role", "button");
                cell.tabIndex = 0;
                const key = isoKey(y, m, d);
                if (
                    y === today.getFullYear() &&
                    m === today.getMonth() &&
                    d === today.getDate()
                )
                    cell.classList.add("today");
                if (selDate === key) cell.classList.add("sel");
                if (calNotes[key] && calNotes[key].trim())
                    cell.classList.add("has-note");
                const cy = y,
                    cm = m,
                    cd = d;
                cell.addEventListener("click", () => {
                    document
                        .querySelectorAll(".cal-day.sel")
                        .forEach((c) => c.classList.remove("sel"));
                    cell.classList.add("sel");
                    selDate = key;
                    openNoteModal(cy, cm, cd);
                });
                // Enter and Space behave like the click, which is what the
                // README always claimed. Arrow keys move between days so the
                // grid is usable without the mouse; Escape leaves the grid.
                cell.addEventListener("keydown", (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        cell.click();
                        return;
                    }
                    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
                    if (!step) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const days = Array.from(cell.parentElement.querySelectorAll(".cal-day:not(.om)"));
                    const target = days[days.indexOf(cell) + step];
                    if (target) target.focus();
                });
                cell.addEventListener("contextmenu", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    // Right-click on a day with a note → quick-delete it.
                    const ck = isoKey(cy, cm, cd);
                    if (calNotes[ck] && calNotes[ck].trim()) {
                        delete calNotes[ck];
                        persistNotes();
                        renderCalendar();
                    }
                });
                grid.appendChild(cell);
            }
            col.appendChild(grid);
            container.appendChild(col);
        }
        renderDashboard();
    }

    document
        .getElementById("cal-prev")
        .addEventListener("click", () => {
            calMonth--;
            if (calMonth < 0) {
                calMonth = 11;
                calYear--;
            }
            renderCalendar();
        });
    document
        .getElementById("cal-next")
        .addEventListener("click", () => {
            calMonth++;
            if (calMonth > 11) {
                calMonth = 0;
                calYear++;
            }
            renderCalendar();
        });
        document
            .getElementById("cal-today")
            .addEventListener("click", () => {
                const t = new Date();
                calYear = t.getFullYear();
                calMonth = t.getMonth();
                renderCalendar();
            });
        const calFloatBtn = document.getElementById("cal-float-btn");
        if (calFloatBtn) {
            calFloatBtn.addEventListener("click", () => {
                if (window.cc && window.cc.spawnFloat) {
                    window.cc.spawnFloat("cal");
                }
            });
        }
        document.getElementById("t-float")?.addEventListener("click", () => {
            if (window.cc && window.cc.spawnFloat) window.cc.spawnFloat("timer");
        });
        document.getElementById("sw-float")?.addEventListener("click", () => {
            if (window.cc && window.cc.spawnFloat) window.cc.spawnFloat("sw");
        });
        const clockFloatBtn = document.getElementById("clock-float-btn");
        if (clockFloatBtn) {
            clockFloatBtn.addEventListener("click", () => {
                if (window.cc && window.cc.spawnFloat) {
                    window.cc.spawnFloat("analog");
                }
            });
        }

    // ── Note modal ────────────────────────────────────────────────
    let noteEditKey = null;

    function longDateLabel(y, m, d) {
        const dt = new Date(y, m, d);
        let dateStr = dt.toLocaleDateString(window.ccI18n.intlLocale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
        return dateStr.charAt(0).toUpperCase() + dateStr.slice(1);
    }

    function updateNoteCharCounter() {
        const ta = document.getElementById("note-text");
        const counter = document.getElementById("note-char-counter");
        const saveBtn = document.getElementById("note-save");
        if (!ta) return;
        const text = ta.value;
        const len = text.length;
        if (counter) {
            counter.textContent = `${len} / 500`;
            counter.classList.toggle("warning", len >= 420 && len < 490);
            counter.classList.toggle("limit", len >= 490);
        }
        if (saveBtn) {
            saveBtn.disabled = text.trim().length === 0;
        }
    }

    function openNoteModal(y, m, d) {
        noteEditKey = isoKey(y, m, d);
        document.getElementById("note-date-lbl").textContent =
            longDateLabel(y, m, d);
        const ta = document.getElementById("note-text");
        ta.value = calNotes[noteEditKey] || "";
        updateNoteCharCounter();
        document.getElementById("note-delete").style.display = (
            calNotes[noteEditKey] || ""
        ).trim()
            ? ""
            : "none";
        const noteOverlay = document.getElementById("note-overlay");
        noteOverlay.inert = false;
        noteOverlay.classList.add("open");
        setTimeout(() => ta.focus(), 60);
    }

    function closeNoteModal() {
        const noteOverlay = document.getElementById("note-overlay");
        noteOverlay.classList.remove("open");
        noteOverlay.inert = true;
        noteEditKey = null;
    }

    function persistNotes() {
        window.cc.saveSettings({ calendarNotes: calNotes });
    }

    function saveNote() {
        if (!noteEditKey) return;
        const text = document.getElementById("note-text").value.trim();
        if (!text) return;
        calNotes[noteEditKey] = text;
        persistNotes();
        closeNoteModal();
        renderCalendar();
    }

    function deleteNote() {
        if (!noteEditKey) return;
        delete calNotes[noteEditKey];
        persistNotes();
        closeNoteModal();
        renderCalendar();
    }

    document
        .getElementById("note-save")
        .addEventListener("click", saveNote);
    document
        .getElementById("note-delete")
        .addEventListener("click", deleteNote);
    document
        .getElementById("note-close")
        .addEventListener("click", closeNoteModal);
    document
        .getElementById("note-text")
        .addEventListener("input", updateNoteCharCounter);
    document
        .getElementById("note-overlay")
        .addEventListener("click", (e) => {
            if (e.target === e.currentTarget) closeNoteModal();
        });
    document
        .getElementById("note-text")
        .addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                saveNote();
            } else if (e.key === "Escape") {
                e.preventDefault();
                closeNoteModal();
            }
        });
    document
        .getElementById("note-overlay")
        .addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                closeNoteModal();
            }
        });

    // ── Event deletion confirmation ────────────────────────────────
    // ── Confirmation modal ─────────────────────────────────────────
    let eventDeleteKey = null;
    let confirmCustomCallback = null;

    /**
     * Put the confirmation icon in the header.
     *
     * The icons are stroke-only SVGs that inherit `currentColor`, so the
     * neutral colour lives in CSS and no artwork carries its own tint. The
     * header holds one slot, so a modal never shows two icons.
     *
     * `replaceIcons` consumes `data-ico`: it removes the attribute after
     * cloning the glyph. That is why the chosen name is also kept in
     * `data-confirm-icon`, which survives and lets a check read it back.
     */
    function setConfirmIcon(name) {
        const slot = document.getElementById("confirm-ico");
        if (!slot) return;
        slot.dataset.confirmIcon = name;
        slot.dataset.ico = name;
        // `replaceIcons` walks [data-ico]; it has to run again after the
        // attribute changes, or the previous glyph stays in place.
        slot.replaceChildren();
        if (window.ccIcons && window.ccIcons.replaceIcons) {
            window.ccIcons.replaceIcons(slot.parentElement || document);
        }
    }

    /**
     * Show the confirmation modal and put the keyboard on it.
     *
     * The dialog takes focus instead of the OK button: the button would also
     * fire on Space, while the dialog leaves Space inert and requires an
     * explicit Enter or click to run the action.
     */
    function revealConfirmModal() {
        const overlay = document.getElementById("confirm-overlay");
        overlay.classList.add("open");
        requestAnimationFrame(() => {
            document.getElementById("confirm-modal")?.focus();
        });
    }

    function showConfirmModal(key) {
        eventDeleteKey = key;
        confirmCustomCallback = null;
        document.getElementById("confirm-title-lbl").textContent = window.ccI18n.t("calendar.confirmDeleteTitle");
        document.getElementById("confirm-msg-lbl").textContent = window.ccI18n.t("calendar.confirmDeleteMsg");
        document.getElementById("confirm-ok").textContent = window.ccI18n.t("calendar.delete");
        setConfirmIcon("trash");
        revealConfirmModal();
    }

    /**
     * Confirm dialog for anything outside the calendar.
     *
     * `icon` is one of the sprite names in icons.js: a check for a completed
     * action, an alert for a failure, a trash can for a destructive one, and
     * the plain info mark when the caller does not say.
     */
    function openCustomConfirm({ title, msg, okText, onOk, icon = "info" }) {
        eventDeleteKey = null;
        confirmCustomCallback = onOk;
        document.getElementById("confirm-title-lbl").textContent = title;
        document.getElementById("confirm-msg-lbl").textContent = msg;
        document.getElementById("confirm-ok").textContent = okText;
        setConfirmIcon(icon);
        revealConfirmModal();
    }

    function closeConfirmModal() {
        document.getElementById("confirm-overlay").classList.remove("open");
        eventDeleteKey = null;
        confirmCustomCallback = null;
    }

    document.getElementById("confirm-ok").addEventListener("click", async () => {
        if (confirmCustomCallback) {
            const cb = confirmCustomCallback;
            closeConfirmModal();
            await cb();
        } else if (eventDeleteKey) {
            delete calNotes[eventDeleteKey];
            persistNotes();
            closeConfirmModal();
            renderCalendar();
        }
    });

    document.getElementById("confirm-cancel").addEventListener("click", closeConfirmModal);
    document.getElementById("confirm-close").addEventListener("click", closeConfirmModal);
    document.getElementById("confirm-overlay").addEventListener("click", (e) => {
        if (e.target === e.currentTarget) closeConfirmModal();
    });
    // The dialog had no keyboard path: Escape did nothing and Enter never
    // reached the OK button. Both now work, matching the alarm confirmation
    // dialog. Focus starts on the dialog itself rather than on OK, so Space
    // cannot fire the action and only an explicit Enter or click does.
    document.addEventListener("keydown", (e) => {
        const overlay = document.getElementById("confirm-overlay");
        if (!overlay.classList.contains("open") || e.defaultPrevented || e.isComposing) return;
        if (e.target.closest?.("select:open")) return;
        if (e.key === "Escape") {
            e.preventDefault();
            closeConfirmModal();
        } else if (e.key === "Enter") {
            e.preventDefault();
            document.getElementById("confirm-ok").click();
        }
    });

    // ── Dashboard: Agenda (upcoming notes) + Today stats ──────────
    const MOON_SVGS = [
        // 0: New Moon
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" stroke="var(--border-bright)" stroke-width="1.2" fill="rgba(var(--rgb-accent), 0.08)" style="filter:drop-shadow(0 0 2px var(--border-bright));" /></svg>`,
        // 1: Waxing Crescent
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 1 12 20 A 4 8 0 0 0 12 4" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`,
        // 2: First Quarter
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 1 12 20 Z" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`,
        // 3: Waxing Gibbous
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 1 12 20 A 4 8 0 0 1 12 4 Z" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`,
        // 4: Full Moon
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="var(--accent-a)" stroke="var(--accent-a)" stroke-width="1" style="filter:drop-shadow(0 0 4px var(--accent-a));" /></svg>`,
        // 5: Waning Gibbous
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 0 12 20 A 4 8 0 0 0 12 4 Z" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`,
        // 6: Last Quarter
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 0 12 20 Z" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`,
        // 7: Waning Crescent
        `<svg viewBox="0 0 24 24" class="moon-svg" style="width:16px;height:16px;overflow:visible;"><circle cx="12" cy="12" r="8" fill="rgba(var(--rgb-accent), 0.08)" stroke="var(--border)" stroke-width="1" /><path d="M 12 4 A 8 8 0 0 0 12 20 A 4 8 0 0 1 12 4" fill="var(--accent-a)" style="filter:drop-shadow(0 0 3px var(--accent-a));" /></svg>`
    ];

    function isoWeek(date) {
        const t = new Date(
            Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
        );
        // Thursday of the current week determines the ISO year/week
        t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
        const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
        return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
    }

    function moonPhaseIdx(date) {
        const synodic = 29.53058867;
        const ref = Date.UTC(2000, 0, 6, 18, 14); // known new moon
        let days = (date.getTime() - ref) / 86400000;
        let phase = (days % synodic) / synodic;
        if (phase < 0) phase += 1;
        return Math.round(phase * 8) % 8;
    }

    function renderDashboard() {
        const now = new Date();
        const todayKey = isoKey(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
        );

        // Agenda — upcoming days (today onward) that carry a note
        const list = document.getElementById("cal-agenda-list");
        list.innerHTML = "";
        const upcoming = Object.keys(calNotes)
            .filter((k) => (calNotes[k] || "").trim() && k >= todayKey)
            .sort()
            .slice(0, 12);
        if (!upcoming.length) {
            const empty = document.createElement("div");
            empty.className = "agenda-empty";
            const ico = document.createElement("div");
            ico.className = "agenda-empty-ico";
            ico.innerHTML = `
                <svg class="cc-ico" viewBox="0 0 24 24" fill="none" style="width: 48px; height: 48px;">
                    <path stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="14 2 14 8 20 8" />
                    <line stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" x1="16" y1="13" x2="8" y2="13" />
                    <line stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" x1="16" y1="17" x2="8" y2="17" />
                    <polyline stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="10 9 9 9 8 9" />
                </svg>
            `;
            ico.addEventListener("click", () => {
                let y, m, d;
                if (selDate) {
                    [y, m, d] = selDate.split("-").map(Number);
                    m = m - 1;
                } else {
                    const today = new Date();
                    y = today.getFullYear();
                    m = today.getMonth();
                    d = today.getDate();
                    selDate = isoKey(y, m, d);
                    document
                        .querySelectorAll(".cal-day.sel")
                        .forEach((c) => c.classList.remove("sel"));
                    const todayCell = Array.from(document.querySelectorAll(".cal-day")).find(cell => 
                        cell.textContent == d && !cell.classList.contains("om")
                    );
                    if (todayCell) todayCell.classList.add("sel");
                }
                openNoteModal(y, m, d);
            });
            const title = document.createElement("div");
            title.className = "agenda-empty-title";
            title.textContent = window.ccI18n.t("calendar.noNotes");
            const tip = document.createElement("div");
            tip.className = "agenda-empty-tip";
            tip.textContent = window.ccI18n.t("calendar.noNotesTip");
            empty.appendChild(ico);
            empty.appendChild(title);
            empty.appendChild(tip);
            list.appendChild(empty);
        } else {
            upcoming.forEach((k) => {
                const [yy, mm, dd] = k.split("-").map(Number);
                const m0 = mm - 1;
                const row = document.createElement("div");
                row.className = "agenda-row";
                const chip = document.createElement("div");
                chip.className = "agenda-chip";
                chip.innerHTML = `${MONTHS_S[m0]}<span class="agenda-chip-d">${pad(dd)}</span>`;
                const prev = document.createElement("div");
                prev.className = "agenda-prev";
                prev.textContent = (calNotes[k] || "")
                    .split("\n")[0]
                    .trim();
                row.appendChild(chip);
                row.appendChild(prev);
                
                const delBtn = document.createElement("button");
                delBtn.className = "agenda-del-btn";
                delBtn.innerHTML = `<span data-ico="x"></span>`;
                row.appendChild(delBtn);

                row.addEventListener("click", () => {
                    calYear = yy;
                    calMonth = m0;
                    selDate = k;
                    renderCalendar();
                    openNoteModal(yy, m0, dd);
                });

                delBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    showConfirmModal(k);
                });

                list.appendChild(row);
                
                // Parse icons for newly injected tags
                window.ccIcons && window.ccIcons.replaceIcons(row);
            });
        }

        // Today stats
        const yearStart = new Date(now.getFullYear(), 0, 1);
        const dayOfYear =
            Math.floor((now - yearStart) / 86400000) + 1;
        const isLeap =
            (now.getFullYear() % 4 === 0 &&
                now.getFullYear() % 100 !== 0) ||
            now.getFullYear() % 400 === 0;
        const daysInYear = isLeap ? 366 : 365;
        const lastOfMonth = new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            0,
        ).getDate();
        const set = (id, v, isHtml = false) => {
            const el = document.getElementById(id);
            if (el) {
                if (isHtml) el.innerHTML = v;
                else el.textContent = v;
            }
        };
        set("stat-doy", `${dayOfYear} / ${daysInYear}`);
        set("stat-week", isoWeek(now));
        set("stat-dly", daysInYear - dayOfYear);
        set("stat-dlm", lastOfMonth - now.getDate());
        set("stat-moon", MOON_SVGS[moonPhaseIdx(now)], true);
        updateGreeting();
    }

    // ══════════════════════════════════════════════════════════════
    // TIMER
    // ══════════════════════════════════════════════════════════════
    let tAcc = 0,
        tTotal = 0,
        tRunning = false,
        tLastTick = null,
        tInterval = null,
        tActivePreset = null;

    // Dim the untouched display: before the timer has ever been started
    // (or after a reset with nothing armed) the all-zero digits read as
    // placeholder, not as information. Any armed time or running state
    // brings back full presence.
    function tRefreshIdle() {
        const idle = !tRunning && tAcc === 0 && !tActivePreset;
        document
            .getElementById("t-disp")
            .classList.toggle("idle", idle);
    }

    function tSetDisplay(secs) {
        secs = Math.max(0, secs);
        const totalMs = Math.floor(secs * 1000);
        setDigits(
            document.getElementById("t-h"),
            pad(Math.floor(totalMs / 3600000)),
        );
        setDigits(
            document.getElementById("t-m"),
            pad(Math.floor((totalMs % 3600000) / 60000)),
        );
        setDigits(
            document.getElementById("t-s"),
            pad(Math.floor((totalMs % 60000) / 1000)),
        );
        setDigits(
            document.getElementById("t-ms"),
            pad(totalMs % 1000, 3),
        );
        const pct = tTotal > 0 ? ((tTotal - secs) / tTotal) * 100 : 0;
        document.getElementById("t-prog").style.width = pct + "%";
        document.getElementById("t-prog").style.background =
            secs <= 10 && secs > 0 ? "var(--danger-a)" : "var(--accent-a)";
        const disp = document.getElementById("t-disp");
        disp.classList.toggle(
            "warn",
            secs <= 10 && secs > 0 && tRunning,
        );
    }

    function tGetInputSecs() {
        return (
            (parseInt(document.getElementById("t-ih").value) || 0) *
                3600 +
            (parseInt(document.getElementById("t-im").value) || 0) *
                60 +
            (parseInt(document.getElementById("t-is").value) || 0)
        );
    }
    function tSetInputs(s) {
        document.getElementById("t-ih").value = Math.floor(s / 3600);
        document.getElementById("t-im").value = Math.floor(
            (s % 3600) / 60,
        );
        document.getElementById("t-is").value = s % 60;
    }

    // Reflects whether a duration is armed: START glows & invites the
    // click when there's something to run, stays dim & quiet otherwise.
    let tHintTimer = null;
    function tRefreshReady() {
        if (tRunning) return; // running/paused state owns the button
        const ready = tAcc > 0 || tGetInputSecs() > 0;
        const startBtn = document.getElementById("t-start");
        startBtn.classList.toggle("ready", ready);
        startBtn.classList.toggle("dormant", !ready);
        document.getElementById("t-reset").disabled = !ready;
    }

    // Pressed START with nothing set: instead of a dead no-op, guide the
    // user to where time is chosen (shake + focus + transient hint).
    function tNudge() {
        ["t-presets", "t-manual"].forEach((id) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.remove("shake");
            void el.offsetWidth; // reflow so the animation restarts
            el.classList.add("shake");
        });
        const hint = document.getElementById("t-hint");
        hint.classList.add("show");
        clearTimeout(tHintTimer);
        tHintTimer = setTimeout(
            () => hint.classList.remove("show"),
            3400,
        );
        const im = document.getElementById("t-im");
        im.focus();
        im.select();
    }

    // The attract sweep retires for good once the user engages with
    // time-setting (a preset or the custom inputs). Start/Reset do NOT
    // set a time, so they deliberately leave the invitation running.
    let tAttractStopped = false;
    function tStopAttract() {
        if (tAttractStopped) return;
        tAttractStopped = true;
        document
            .getElementById("t-presets")
            .classList.remove("attract");
    }

    function tStartStop() {
        if (tRunning) {
            tRunning = false;
            tAcc = Math.max(0, tAcc - (Date.now() - tLastTick) / 1000);
            clearInterval(tInterval);
            tRefreshIdle();
        document.getElementById("t-start").innerHTML =
            '<span data-ico="play"></span> RESUME';
        window.ccIcons &&
            window.ccIcons.replaceIcons(
                document.getElementById("t-start"),
            );
            document.getElementById("t-c1").classList.remove("blink");
            document.getElementById("t-c2").classList.remove("blink");
            tRefreshReady(); // RESUME stays armed & inviting
        } else {
            if (tAcc === 0) {
                tTotal = tGetInputSecs();
                tAcc = tTotal;
            }
            if (tAcc <= 0) {
                tNudge();
                return;
            }
            tRunning = true;
            tLastTick = Date.now();
            tRefreshIdle();
            document
                .getElementById("t-start")
                .classList.remove("dormant", "ready");
            document.getElementById("t-start").innerHTML =
                '<span data-ico="pause"></span> PAUSE';
            window.ccIcons &&
                window.ccIcons.replaceIcons(
                    document.getElementById("t-start"),
                );
            document.getElementById("t-reset").disabled = false;
            document.getElementById("t-c1").classList.add("blink");
            document.getElementById("t-c2").classList.add("blink");
            clearInterval(tInterval);
            tInterval = setInterval(() => {
                if (!tRunning) return;
                const now = Date.now();
                tAcc = Math.max(0, tAcc - (now - tLastTick) / 1000);
                tLastTick = now;
                tSetDisplay(tAcc);
                if (tAcc <= 0) {
                    clearInterval(tInterval);
                    tRunning = false;
                    tAcc = 0;
                    tOnComplete();
                }
            }, 50);
        }
    }

    function tReset() {
        clearInterval(tInterval);
        tRunning = false;
        tAcc = 0;
        tTotal = 0;
        tSetDisplay(0);
        document.getElementById("t-prog").style.width = "0%";
        document.getElementById("t-start").innerHTML =
            '<span data-ico="play"></span> START';
        window.ccIcons &&
            window.ccIcons.replaceIcons(
                document.getElementById("t-start"),
            );
        document.getElementById("t-reset").disabled = true;
        document.getElementById("t-c1").classList.remove("blink");
        document.getElementById("t-c2").classList.remove("blink");
        document.getElementById("t-disp").classList.remove("warn");
        document
            .querySelectorAll(".preset-btn")
            .forEach((b) => b.classList.remove("on"));
        tActivePreset = null;
        tRefreshReady(); // back to the dim, "set a time" resting state
        tRefreshIdle();  // untouched zeros dim back down
    }

    function tOnComplete() {
        tSetDisplay(0);
        document.getElementById("t-prog").style.width = "100%";
        document.getElementById("t-start").innerHTML =
            '<span data-ico="play"></span> START';
        window.ccIcons &&
            window.ccIcons.replaceIcons(
                document.getElementById("t-start"),
            );
        document.getElementById("t-c1").classList.remove("blink");
        document.getElementById("t-c2").classList.remove("blink");
        window.audioEngine.chime(
            cfg.alarmSound || "chime-crystal",
            cfg.alarmVolume || 0.75,
        );
        let fl = 0;
        const fi = setInterval(() => {
            const segs = document.querySelectorAll(".t-seg");
            segs.forEach(
                (s) =>
                    (s.style.opacity =
                        s.style.opacity === "0.15" ? "1" : "0.15"),
            );
            if (++fl >= 6) {
                clearInterval(fi);
                segs.forEach((s) => (s.style.opacity = "1"));
            }
        }, 200);
        document.getElementById("t-done").classList.add("vis");
        tRefreshReady(); // inputs still hold the value → re-run is armed
        tRefreshIdle();  // countdown finished at zero → dims unless re-armed
    }

    document
        .getElementById("t-start")
        .addEventListener("click", tStartStop);
    document.getElementById("t-reset").addEventListener("click", () => {
        tReset();
        if (tActivePreset) {
            tAcc = tActivePreset;
            tTotal = tActivePreset;
            tSetDisplay(tActivePreset);
            tSetInputs(tActivePreset);
        }
    });
    document
        .getElementById("t-dismiss")
        .addEventListener("click", () => {
            document.getElementById("t-done").classList.remove("vis");
            tReset();
            if (tActivePreset) {
                tAcc = tActivePreset;
                tTotal = tActivePreset;
                tSetDisplay(tActivePreset);
                tSetInputs(tActivePreset);
            }
        });
    document.querySelectorAll(".preset-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (tRunning) return;
            const s = parseInt(btn.dataset.s);
            tTotal = s;
            tAcc = s;
            tSetDisplay(s);
            tSetInputs(s);
            document
                .querySelectorAll(".preset-btn")
                .forEach((b) => b.classList.remove("on"));
            btn.classList.add("on");
            tActivePreset = s;
            tStopAttract(); // user engaged → end the invitation
            tRefreshReady(); // a preset just armed the timer → light up START
            tRefreshIdle();  // armed digits wake up from the dim rest
        });
    });
    ["t-ih", "t-im", "t-is"].forEach((id) => {
        const onEdit = () => {
            if (!tRunning) {
                const s = tGetInputSecs();
                tAcc = s;
                tTotal = s;
                tSetDisplay(s);
                tStopAttract(); // editing a custom time ends the invitation
                tRefreshReady();
            }
        };
        const el = document.getElementById(id);
        el.addEventListener("input", onEdit); // live, as digits change
        el.addEventListener("change", onEdit);
    });

    tRefreshReady(); // initial resting state: START dim until a time is set

    // ══════════════════════════════════════════════════════════════
    // STOPWATCH
    // ══════════════════════════════════════════════════════════════
    let swRunning = false,
        swStart = null,
        swPaused = 0,
        swElapsed = 0,
        swRaf = null;
    let laps = [],
        lastLapTotal = 0;

    // Untouched zeros read as placeholder, not information — dim them
    // until the first start; any elapsed time (running or paused)
    // brings the digits back to full presence.
    function swRefreshIdle() {
        const idle = !swRunning && swElapsed === 0;
        document
            .getElementById("sw-disp")
            .classList.toggle("idle", idle);
    }

    function swFmt(ms) {
        const t = Math.floor(ms);
        return {
            h: pad(Math.floor(t / 3600000)),
            m: pad(Math.floor((t % 3600000) / 60000)),
            s: pad(Math.floor((t % 60000) / 1000)),
            ms: pad(t % 1000, 3),
        };
    }
    function swDurStr(ms) {
        const t = swFmt(ms);
        return `${t.h}:${t.m}:${t.s}.${t.ms}`;
    }

    function swUpdate() {
        if (swRunning)
            swElapsed = performance.now() - swStart + swPaused;
        const t = swFmt(swElapsed);
        setDigits(document.getElementById("sw-h"), t.h);
        setDigits(document.getElementById("sw-m"), t.m);
        setDigits(document.getElementById("sw-s"), t.s);
        setDigits(document.getElementById("sw-ms"), t.ms);
        if (swRunning) swRaf = requestAnimationFrame(swUpdate);
    }

    function swStartStop() {
        if (swRunning) {
            swRunning = false;
            swPaused = swElapsed;
            cancelAnimationFrame(swRaf);
            swRefreshIdle();
            document.getElementById("sw-start").innerHTML =
                '<span data-ico="play"></span> RESUME';
            window.ccIcons &&
                window.ccIcons.replaceIcons(
                    document.getElementById("sw-start"),
                );
            document.getElementById("sw-reset").disabled = false;
            document.getElementById("sw-lap").disabled = true;
            document.getElementById("run-dot").classList.remove("on");
        } else {
            swRunning = true;
            swStart = performance.now();
            swRefreshIdle();
            document.getElementById("sw-start").innerHTML =
                '<span data-ico="pause"></span> PAUSE';
            window.ccIcons &&
                window.ccIcons.replaceIcons(
                    document.getElementById("sw-start"),
                );
            document.getElementById("sw-reset").disabled = true;
            document.getElementById("sw-lap").disabled = false;
            document.getElementById("run-dot").classList.add("on");
            swRaf = requestAnimationFrame(swUpdate);
        }
    }

    function swReset() {
        if (swRunning) return;
        swRunning = false;
        swPaused = 0;
        swElapsed = 0;
        laps = [];
        lastLapTotal = 0;
        swUpdate();
        swRenderLaps();
        document.getElementById("sw-start").innerHTML =
            '<span data-ico="play"></span> START';
        window.ccIcons &&
            window.ccIcons.replaceIcons(
                document.getElementById("sw-start"),
            );
        document.getElementById("sw-reset").disabled = true;
        document.getElementById("sw-lap").disabled = true;
        document.getElementById("sw-clear").disabled = true;
        document.getElementById("run-dot").classList.remove("on");
        swRefreshIdle(); // fresh zeros go back to the dim resting state
    }

    function swLap() {
        if (!swRunning) return;
        const tot = swElapsed,
            time = tot - lastLapTotal;
        lastLapTotal = tot;
        laps.push({ n: laps.length + 1, lapTime: time, total: tot });
        swRenderLaps();
        document.getElementById("sw-clear").disabled = false;
    }

    function swRenderLaps() {
        const list = document.getElementById("lap-list");
        const empty = document.getElementById("lap-empty");
        if (!laps.length) {
            empty.style.display = "block";
            list.querySelectorAll(".lap-row").forEach((r) =>
                r.remove(),
            );
            return;
        }
        empty.style.display = "none";
        list.querySelectorAll(".lap-row").forEach((r) => r.remove());
        const times = laps.map((l) => l.lapTime);
        const best = Math.min(...times),
            worst = Math.max(...times);
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        [...laps].reverse().forEach((l) => {
            const row = document.createElement("div");
            row.className = "lap-row";
            if (laps.length > 1) {
                if (l.lapTime === best) row.classList.add("best");
                if (l.lapTime === worst) row.classList.add("worst");
            }
            const d = l.lapTime - avg;
            row.innerHTML = `<div class="lap-num">${l.n}</div><div class="lap-time">${swDurStr(l.lapTime)}</div><div class="lap-delta">${d >= 0 ? "+" : "-"}${swDurStr(Math.abs(d))}</div><div class="lap-total">${swDurStr(l.total)}</div>`;
            list.insertBefore(row, list.firstChild);
        });
    }

    document
        .getElementById("sw-start")
        .addEventListener("click", swStartStop);
    document
        .getElementById("sw-reset")
        .addEventListener("click", swReset);
    document.getElementById("sw-lap").addEventListener("click", swLap);
    document.getElementById("sw-copy").addEventListener("click", () => {
        if (!laps.length) return;
        const avg =
            laps.reduce((s, x) => s + x.lapTime, 0) / laps.length;
        const lines = [
            window.ccI18n.t("stopwatch.lapHeader"),
            ...laps.map((l) => {
                const d = l.lapTime - avg;
                return `${l.n}\t${swDurStr(l.lapTime)}\t${d >= 0 ? "+" : "-"}${swDurStr(Math.abs(d))}\t${swDurStr(l.total)}`;
            }),
        ];
        navigator.clipboard.writeText(lines.join("\n")).catch(() => {});
    });
    document
        .getElementById("sw-clear")
        .addEventListener("click", () => {
            if (swRunning) return;
            laps = [];
            lastLapTotal = 0;
            swRenderLaps();
            document.getElementById("sw-clear").disabled = true;
        });

    // Both displays open untouched: rest dim until the first interaction.
    tRefreshIdle();
    swRefreshIdle();

    // ══════════════════════════════════════════════════════════════
    // RELAX + AUDIO ENGINE
    // ══════════════════════════════════════════════════════════════
    const RELAX_TRACKS = [
        { id: "night",     icon: "stars" },
        { id: "forest",    icon: "trees" },
        { id: "space",     icon: "planet" },
        { id: "ocean",     icon: "waves" },
        { id: "rain",      icon: "cloud-rain" },
        { id: "fireplace", icon: "flame" },
    ];

    // Build the track cards once, from the same single source of truth
    // used by Zen Flow and the scheduler — no duplicated markup to drift.
    function buildTrackCards() {
        const grid = document.getElementById("track-grid");
        if (!grid) return;
        grid.innerHTML = "";
        RELAX_TRACKS.forEach(({ id, icon }) => {
            const card = document.createElement("div");
            card.className = "tcard";
            card.dataset.track = id;
            card.innerHTML = `
                <button type="button" class="tcard-play">
                    <span class="tcard-dot" aria-hidden="true"></span>
                    <span class="tcard-ico"><span data-ico="${icon}" data-ico-size="26"></span></span>
                    <span class="tcard-name" data-i18n="relax.track.${id}"></span>
                    <span class="tcard-desc" data-i18n="relax.track.${id}.desc"></span>
                </button>
                <button type="button" class="tcard-add" data-tooltip-dir="bottom">
                    <span aria-hidden="true">+</span>
                </button>
                <div class="tcard-volume">
                    <span data-ico="volume-low" data-ico-size="13" aria-hidden="true"></span>
                    <input type="range" min="0" max="100" value="100" disabled>
                    <span class="tcard-level" aria-hidden="true">100%</span>
                </div>
            `;
            const play = card.querySelector(".tcard-play");
            const add = card.querySelector(".tcard-add");
            const slider = card.querySelector("input");
            play.addEventListener("click", event => playRelaxCard(id, event));
            add.addEventListener("click", () => addRelaxLayer(id));
            slider.addEventListener("input", () => updateRelaxLayerVolume(id, slider.valueAsNumber / 100));
            slider.addEventListener("change", () => updateRelaxLayerVolume(id, slider.valueAsNumber / 100, true));
            // Native buttons generate clicks for keyboard activation.
            // Retain the existing modifier shortcut on the play button.
            play.addEventListener("keydown", event => {
                if ((event.key === "Enter" || event.key === " ") && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    if (!event.repeat) playRelaxCard(id, event);
                }
            });
            grid.appendChild(card);
        });
        // i18n fills the name/desc placeholders; icons need the replacer.
        if (window.ccI18n) window.ccI18n.apply(grid);
        if (window.ccIcons) window.ccIcons.replaceIcons(grid);
    }

    const ZEN_FLOW_TRACK_DURATION = 15 * 60 * 1000; // 15 minutes per track
    const pendingLayerVolumes = new Map();
    let relaxSettingsSave = Promise.resolve();
    let relaxMixLayers = [];
    let relaxSavedMixes = [];
    let relaxActiveMixName = null;
    let pendingPresetLoad = null;
    let pendingPresetWrites = 0;
    let relaxMixRevision = 0;
    let pendingRelaxMix = null;
    const pendingRelaxDisclosures = new Map();
    let preferredAutoStopMinutes = 0;
    let pendingAutoStop = null;
    let pendingMasterVolume = null;

    let rSelected = null,
        rSesStart = null,
        rSesInterval = null;
    let rAstMins = 0,
        rAstRemain = 0,
        rAstDeadline = null,
        rAstTimer = null,
        vizRaf = null;
    let vizResizeObserver = null;
    let zenFlowActive = false,
        zenFlowTimer = null,
        zenFlowQueue = [];

    function startZenFlow() {
        if (cfg && cfg.audioMuted === true) return;
        window.audioEngine.clearLayers();
        rPaused = false;
        zenFlowActive = true;
        if (zenFlowTimer) clearTimeout(zenFlowTimer);
        
        const track = nextZenFlowTrack();
        preSelectRelaxTrack(track);
        
        window.audioEngine.playTrack(track);
        window.audioEngine.setVolume(cfg.relaxVolume ?? 0.8);
        
        rStartSession();
        updateMixStateUI();
        startViz();
        window.cc.saveSettings({ lastRelaxTrack: rSelected });
        if (rAstMins > 0) rStartAutoStop(rAstMins * 60);
        
        updatePlayingTrackCardClass(true);
        scheduleNextZenFlowTrack();
    }

    function stopZenFlow() {
        zenFlowActive = false;
        zenFlowQueue = [];
        if (zenFlowTimer) {
            clearTimeout(zenFlowTimer);
            zenFlowTimer = null;
        }
    }

    function scheduleNextZenFlowTrack() {
        if (zenFlowTimer) clearTimeout(zenFlowTimer);
        zenFlowTimer = setTimeout(() => {
            if (zenFlowActive && window.audioEngine.isPlaying) {
                const track = nextZenFlowTrack();
                preSelectRelaxTrack(track);
                
                window.audioEngine.playTrack(track);
                updatePlayButtonUI(true);
                window.cc.saveSettings({ lastRelaxTrack: rSelected });
                
                updatePlayingTrackCardClass(true);
                scheduleNextZenFlowTrack();
            }
        }, ZEN_FLOW_TRACK_DURATION);
    }

    function nextZenFlowTrack() {
        const tracks = ['night', 'forest', 'space', 'ocean', 'rain', 'fireplace'];
        if (zenFlowQueue.length === 0) {
            // Create shuffled list of all 6 tracks
            zenFlowQueue = [...tracks].sort(() => Math.random() - 0.5);
            // Ensure the first track of the new set doesn't match the last played track
            if (rSelected && zenFlowQueue[0] === rSelected && zenFlowQueue.length > 1) {
                const tmp = zenFlowQueue[0];
                zenFlowQueue[0] = zenFlowQueue[1];
                zenFlowQueue[1] = tmp;
            }
        }
        return zenFlowQueue.shift();
    }

    function updateRelaxPlayerTitle(isPlaying) {
        const track = (isPlaying && window.audioEngine.currentTrack) || rSelected;
        const title = document.getElementById("r-player-track");
        const key = !isPlaying && relaxMixLayers.length > 0 ? "relax.savedMix"
            : track ? `relax.track.${track}` : "relax.noTrack";
        const name = currentNamedRelaxMix() ?? window.ccI18n.t(key);
        if (title.textContent !== name) title.textContent = name;
    }

    function updatePlayButtonUI(isPlaying) {
        const playBtn = document.getElementById("r-play");
        if (!playBtn) return;
        document.getElementById("r-stop").disabled = !isPlaying;
        const iconName = isPlaying && !rPaused ? "pause" : "play";
        const track = (isPlaying && window.audioEngine.currentTrack) || rSelected;
        const mixReady = !isPlaying && relaxMixLayers.length > 0;
        updateRelaxPlayerTitle(isPlaying);

        // Tray sync: report what's playing (last track while paused) so
        // the tray menu can show and toggle it from anywhere.
        if (window.cc && window.cc.reportRelaxPlaying) {
            window.cc.reportRelaxPlaying(isPlaying ? track : null, rPaused);
        }

        const isMuted = cfg && cfg.audioMuted === true;
        playBtn.disabled = isMuted;

        let text = "";
        let labelKey = "";
        let tooltipKey = "";
        if (isMuted) {
            labelKey = "relax.play";
            text = window.ccI18n.t("relax.play");
            tooltipKey = "relax.tooltip.unmute";
        } else if (mixReady || (isPlaying && rPaused)) {
            labelKey = "relax.resume";
            text = window.ccI18n.t("relax.resume");
            tooltipKey = "relax.tooltip.resume";
        } else if (isPlaying) {
            labelKey = "relax.pause";
            text = window.ccI18n.t("relax.pause");
            tooltipKey = "relax.tooltip.pause";
        } else {
            labelKey = "relax.play";
            text = window.ccI18n.t("relax.play");
            tooltipKey = "relax.tooltip.play";
        }

        playBtn.innerHTML = `<span data-ico="${iconName}"></span> <span id="r-play-text" data-i18n="${labelKey}">${text}</span>`;
        if (window.ccIcons) {
            window.ccIcons.replaceIcons(playBtn);
        }

        // Update dynamic tooltip wrapper
        const playWrap = document.getElementById("r-play-wrap");
        if (playWrap) {
            playWrap.setAttribute("data-i18n-attr", `data-tooltip:${tooltipKey}`);
            playWrap.setAttribute("data-tooltip", window.ccI18n.t(tooltipKey));
            playWrap.classList.toggle("is-disabled", isMuted);
        }

        // Shuffle button shows its active state while Zen Flow runs
        const shuffleBtn = document.getElementById("r-shuffle");
        if (shuffleBtn) {
            shuffleBtn.classList.toggle("on", !isMuted && zenFlowActive);
        }
        publishRelaxPlayback();
    }

    function publishRelaxPlayback() {
        const engine = window.audioEngine;
        const playing = engine.isPlaying;
        const layers = currentRelaxLayers();
        const mixName = currentNamedRelaxMix();
        savedMixMenu.render(relaxSavedMixes, layers.length > 0, mixName);
        window.cc.sendRelaxPlayback({
            track: (playing && engine.currentTrack) || rSelected,
            layers: playing ? engine.activeLayerIds() : [],
            layerVolumes: Object.fromEntries(layers.map(id => [id, engine.getLayerVolume(id)])),
            availableLayers: RELAX_TRACKS.map(track => track.id),
            savedMixes: relaxSavedMixes.map(({ name }) => ({ name })),
            mixName,
            mixRevision: relaxMixRevision,
            mixReady: !playing && relaxMixLayers.length > 0,
            playing,
            paused: playing && rPaused,
            shuffled: zenFlowActive,
            volume: engine.volume,
            startedAt: rSesStart,
            pausedAt: rPaused ? rPauseResumedAt : null,
            autoStopMinutes: rAstMins,
            autoStop: rAstRemain > 0 ? { deadline: rAstDeadline, remaining: rAstRemain } : null
        }).catch(console.error);
    }

    function preSelectRelaxTrack(id) {
        rSelected = id;
        document
            .querySelectorAll(".tcard")
            .forEach((c) =>
                c.classList.toggle("on", c.dataset.track === id),
            );
    }

    function updatePlayingTrackCardClass(isPlaying) {
        const playing = typeof isPlaying === "boolean" ? isPlaying : window.audioEngine.isPlaying;
        document.querySelectorAll(".tcard").forEach((c) => {
            const shouldPlay = playing && c.dataset.track === rSelected;
            c.classList.toggle("playing", shouldPlay);
        });
    }

    // Normal track play (triggered when a track is clicked manually)
    function rPlayTrack() {
        if (!rSelected || (cfg && cfg.audioMuted === true)) return;
        stopZenFlow();
        window.audioEngine.playTrack(rSelected);
        window.audioEngine.setVolume(cfg.relaxVolume ?? 0.8);
        rStartSession();
        updateMixStateUI();
        startViz();
        window.cc.saveSettings({ lastRelaxTrack: rSelected });
        if (rAstMins > 0) rStartAutoStop(rAstMins * 60);
        updatePlayingTrackCardClass(true);
    }

    function rStop(isManual = false) {
        stopZenFlow();
        const fade = isManual ? 1.6 : 2.0;
        window.audioEngine.stop(fade);
        // Undo any auto-stop slow fade so the next session starts at
        // the configured volume, not whatever the glide left behind.
        window.audioEngine.setVolume(cfg.relaxVolume ?? 0.8);
        rPaused = false;
        rStopSession();
        rClearAutoStop();
        selectRelaxAutoStop(preferredAutoStopMinutes);
        updatePlayingTrackCardClass(false);
        updateMixStateUI();
    }

    function rTogglePlay() {
        if (cfg && cfg.audioMuted === true) return;
        if (window.audioEngine.isPlaying) {
            rPauseOrResume();
        } else if (relaxMixLayers.length > 0) {
            startRelaxMix(relaxMixLayers);
        } else if (rSelected) {
            rPlayTrack();
        } else {
            // Nothing selected yet: Zen Flow is the sensible default
            startZenFlow();
        }
    }

    // Real pause: suspends the whole AudioContext (positions freeze in
    // place) and freezes the session clock. Resume restores
    // everything without losing elapsed time.
    let rPaused = false;
    let rPauseResumedAt = 0;

    function rPause() {
        if (!window.audioEngine.isPlaying || rPaused) return;
        rPaused = true;
        rPauseResumedAt = Date.now();
        window.audioEngine.pauseAmbient();
        // Freeze the auto-stop countdown by stopping its interval; the
        // remaining seconds stay in rAstRemain until resume re-arms it.
        if (rAstTimer) {
            rAstRemain = Math.max(0, Math.ceil((rAstDeadline - rPauseResumedAt) / 1000));
            clearInterval(rAstTimer);
            rAstTimer = null;
            rAstDeadline = null;
            rAstUpdateDisplay();
        }
        updatePlayButtonUI(true); // re-render with the Resume label
    }

    function rResume() {
        if (!rPaused) return;
        rPaused = false;
        const pauseMs = Date.now() - rPauseResumedAt;
        window.audioEngine.resumeAmbient();
        // Guard: if an auto-stop slow fade started before the pause, the
        // master gain may still be gliding toward 0 — pin it back to the
        // configured volume so resuming is actually audible.
        window.audioEngine.setVolume(cfg.relaxVolume ?? 0.8);
        // Session clock: shift the epoch so elapsed time skips the pause.
        if (rSesStart) rSesStart += pauseMs;
        if (rAstMins > 0 && rAstRemain > 0) rStartAutoStop(rAstRemain);
        updatePlayButtonUI(true);
    }

    function rPauseOrResume() {
        if (rPaused) rResume();
        else rPause();
    }

    function rStartSession() {
        if (rSesInterval) clearInterval(rSesInterval);
        if (!rSesStart) rSesStart = Date.now();
        rSesInterval = setInterval(() => {
            // While paused, the clock is frozen on screen (rSesStart is
            // shifted on resume); skipping the update keeps the display
            // from ticking forward during the pause.
            if (rPaused) return;
            const ms = Date.now() - rSesStart;
            const h = Math.floor(ms / 3600000),
                m = Math.floor((ms % 3600000) / 60000),
                s = Math.floor((ms % 60000) / 1000);
            document.getElementById("r-ses").textContent =
                `${pad(h)}:${pad(m)}:${pad(s)}`;
        }, 1000);
    }
    function rStopSession() {
        if (rSesInterval) clearInterval(rSesInterval);
        rSesInterval = null;
        rSesStart = null;
        document.getElementById("r-ses").textContent = "00:00:00";
    }

    // Auto-stop: instead of a hard cut at 0, the master gain glides to
    // silence over the last minute so sleep sessions fade out gently.
    const AUTO_STOP_FADE_SECS = 60;
    function rStartAutoStop(secs) {
        if (rAstTimer) clearInterval(rAstTimer);
        rAstRemain = secs;
        rAstDeadline = Date.now() + secs * 1000;
        rAstUpdateDisplay();
        publishRelaxPlayback();
        if (secs <= AUTO_STOP_FADE_SECS) window.audioEngine.beginSlowFade(secs);
        rAstTimer = setInterval(() => {
            if (!window.audioEngine.isPlaying) return;
            const previous = rAstRemain;
            rAstRemain = Math.max(0, Math.ceil((rAstDeadline - Date.now()) / 1000));
            rAstUpdateDisplay();
            if (previous > AUTO_STOP_FADE_SECS && rAstRemain > 0 && rAstRemain <= AUTO_STOP_FADE_SECS) {
                window.audioEngine.beginSlowFade(rAstRemain);
            }
            if (rAstRemain <= 0) {
                rStop();
                rShowNotify(window.ccI18n.t("relax.sessionComplete"));
            }
        }, 1000);
    }
    function rClearAutoStop() {
        if (rAstTimer) clearInterval(rAstTimer);
        rAstTimer = null;
        rAstDeadline = null;
        rAstRemain = 0;
        rAstUpdateDisplay();
    }
    function rAstUpdateDisplay() {
        const m = Math.floor(rAstRemain / 60),
            s = rAstRemain % 60;
        const el = document.getElementById("r-ast-cd");
        el.hidden = rAstRemain <= 0;
        el.textContent = el.hidden ? "" : window.ccI18n.t("relax.stopsIn", { time: pad(m) + ":" + pad(s) });
    }
    function rShowNotify(msg) {
        const el = document.getElementById("r-notify");
        el.textContent = msg;
        el.classList.add("show");
        setTimeout(() => el.classList.remove("show"), 3000);
    }

    // Visualizer
    function startViz() {
        if (vizRaf || curView !== "relax") return;
        const canvas = document.getElementById("viz-canvas");
        const ctx = canvas.getContext("2d");
        const bins = new Float32Array(128);
        function resize() {
            const width = canvas.clientWidth;
            const height = canvas.clientHeight;
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
        }
        resize();
        vizResizeObserver = new ResizeObserver(resize);
        vizResizeObserver.observe(canvas);
        function draw() {
            if (curView !== "relax") {
                stopViz();
                return;
            }
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);
            // Cache theme colors per frame (theme changes are rare;
            // reading getComputedStyle twice per bar per frame was
            // the single hottest cost in this loop).
            const bodyStyle = getComputedStyle(document.body);
            const acc = bodyStyle.getPropertyValue("--accent-a").trim() || "#00d4ff";
            const rgb = bodyStyle.getPropertyValue("--rgb-accent").trim() || "0,212,255";
            if (window.audioEngine.isPlaying) {
                window.audioEngine.readAnalyserDecibels(bins);
                const bars = 56;
                const gap = w / bars;
                const maxActiveBin = Math.floor(bins.length * 0.32);
                const usableHeight = Math.max(0, h - 6);
                // One shared gradient per frame instead of one per bar:
                // all bars span the same y range (0..h).
                const g = ctx.createLinearGradient(0, 0, 0, h);
                g.addColorStop(0, acc);
                g.addColorStop(1, `rgba(${rgb},.18)`);
                for (let i = 0; i < bars; i++) {
                    const percent = i / (bars - 1 || 1);
                    const idx = Math.floor(Math.pow(percent, 1.8) * maxActiveBin);
                    const level = Math.max(0, (bins[idx] + 100) / 70) * (1 + percent * 0.12);
                    // Compress peaks smoothly so loud bins keep their shape.
                    const v = level <= 0.8 ? level : 1 - 0.2 * Math.exp((0.8 - level) / 0.2);
                    const bh = Math.max(2, v * usableHeight),
                        x = Math.floor(i * gap),
                        nextX = Math.floor((i + 1) * gap),
                        barW = Math.max(1, nextX - x - 1),
                        y = h - bh;
                    ctx.fillStyle = g;
                    ctx.fillRect(x, y, barW, bh);
                    ctx.fillStyle = acc;
                    ctx.fillRect(x, y, barW, 2);
                }
            } else {
                const time = Date.now() * 0.00065;
                ctx.lineWidth = 1.5;
                
                ctx.strokeStyle = `rgba(${rgb}, 0.065)`;
                ctx.beginPath();
                ctx.moveTo(0, h / 2);
                ctx.lineTo(w, h / 2);
                ctx.stroke();

                for (let wIdx = 0; wIdx < 3; wIdx++) {
                    ctx.beginPath();
                    const opacity = 0.04 + (wIdx * 0.033);
                    ctx.strokeStyle = `rgba(${rgb}, ${opacity})`;

                    const freq = 0.008 + (wIdx * 0.004);
                    const amp = 15 + (wIdx * 8);
                    const speed = 1.2 + (wIdx * 0.5);

                    for (let x = 0; x < w; x++) {
                        const angle = (x * freq) + (time * speed);
                        const y = (h / 2) + Math.sin(angle) * amp * Math.cos(x * 0.002);
                        if (x === 0) ctx.moveTo(x, y);
                        else ctx.lineTo(x, y);
                    }
                    ctx.stroke();
                }
                // No standby text: idle waves alone read as "waiting".
            }
            vizRaf = requestAnimationFrame(draw);
        }
        draw();
    }
    function stopViz() {
        vizResizeObserver?.disconnect();
        vizResizeObserver = null;
        if (vizRaf) {
            cancelAnimationFrame(vizRaf);
            vizRaf = null;
        }
        const canvas = document.getElementById("viz-canvas");
        if (canvas) {
            const ctx = canvas.getContext("2d");
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
    }

    // Track cards
    buildTrackCards();
    const mixToggle = document.getElementById("r-mix-toggle");
    const mixList = document.getElementById("r-mix-layers");
    const savedMixMenu = window.bindRelaxMixMenu(document.getElementById("r-saved-mixes"), {
        mutate: editNamedRelaxMix,
        load: loadNamedRelaxMix,
        position: (panel, trigger) => {
            const rect = trigger.getBoundingClientRect();
            panel.style.left = Math.max(8, rect.right - 276) + "px";
            if (innerHeight - rect.bottom >= 308 || rect.top < innerHeight / 2) {
                panel.style.top = rect.bottom + 6 + "px";
                panel.style.bottom = "auto";
                panel.style.maxHeight = Math.min(300, innerHeight - rect.bottom - 14) + "px";
            } else {
                panel.style.top = "auto";
                panel.style.bottom = innerHeight - rect.top + 6 + "px";
                panel.style.maxHeight = Math.min(300, rect.top - 14) + "px";
            }
        },
    });
    mixToggle.addEventListener("click", () => {
        const expanded = mixList.hidden;
        setRelaxMixExpanded(expanded);
        saveRelaxDisclosure("relaxMixExpanded", expanded);
    });

    function setRelaxMixExpanded(expanded) {
        mixList.hidden = !expanded;
        mixToggle.setAttribute("aria-expanded", String(expanded));
    }

    function saveRelaxDisclosure(setting, expanded) {
        const change = { expanded };
        pendingRelaxDisclosures.set(setting, change);
        relaxSettingsSave = relaxSettingsSave.then(async () => {
            if (pendingRelaxDisclosures.get(setting) !== change) return;
            try {
                await window.cc.saveSettings({ [setting]: expanded });
            } finally {
                if (pendingRelaxDisclosures.get(setting) === change) {
                    pendingRelaxDisclosures.delete(setting);
                }
            }
        }).catch(console.error);
    }

    function playRelaxCard(track, event) {
        const engine = window.audioEngine;
        if (event.ctrlKey || event.metaKey) {
            if (currentRelaxLayers().includes(track)) removeRelaxLayer(track);
            else addRelaxLayer(track);
            return;
        }

        if (cfg?.audioMuted) return;
        rememberRelaxMix([]);
        stopZenFlow();
        if (engine.isPlaying && rSelected === track && engine.activeLayerIds().length === 0) {
            rPauseOrResume();
            return;
        }
        rPaused = false;
        engine.clearLayers();
        preSelectRelaxTrack(track);
        if (engine.isPlaying) {
            engine.playTrack(track);
            updatePlayingTrackCardClass(true);
            window.cc.saveSettings({ lastRelaxTrack: track });
            updateMixStateUI();
        } else {
            rPlayTrack();
        }
    }

    function currentRelaxLayers() {
        const engine = window.audioEngine;
        return engine.isPlaying ? engine.activeLayerIds() : relaxMixLayers;
    }

    function currentNamedRelaxMix() {
        const layers = currentRelaxLayers();
        const engine = window.audioEngine;
        const matches = mix => mix.layers.length === layers.length && layers.every(id =>
            mix.layers.includes(id) && (mix.layerVolumes[id] ?? 1) === engine.getLayerVolume(id)
        );
        const selected = relaxSavedMixes.find(mix => mix.name === relaxActiveMixName);
        return selected && matches(selected) ? selected.name : relaxSavedMixes.find(matches)?.name ?? null;
    }

    function rememberRelaxMix(layers) {
        if (layers.join() === relaxMixLayers.join()) return;
        relaxMixLayers = layers;
        pendingRelaxMix = layers;
        relaxSettingsSave = relaxSettingsSave.then(async () => {
            try {
                await window.cc.saveSettings({ relaxMixLayers: layers });
            } finally {
                if (pendingRelaxMix === layers) pendingRelaxMix = null;
            }
        }).catch(console.error);
    }

    function editNamedRelaxMix({ type, target, name }) {
        const snapshotNeeded = type === "save" || type === "update";
        const nameNeeded = type === "save" || type === "rename";
        const messages = {
            save: "relax.mixSaved",
            rename: "relax.mixRenamed",
            update: "relax.mixUpdated",
            delete: "relax.mixDeleted",
        };
        if (!Object.hasOwn(messages, type)) return Promise.resolve({ error: "relax.mixSaveFailed" });
        name = typeof name === "string" ? Array.from(name.trim()).slice(0, 48).join("") : "";
        if (nameNeeded && !name) return Promise.resolve({ error: "relax.mixNameRequired" });
        const layers = currentRelaxLayers();
        if (snapshotNeeded && !layers.length) return Promise.resolve({ error: "relax.mixSaveEmpty" });
        const engine = window.audioEngine;
        const snapshot = snapshotNeeded ? {
            layers: [...layers],
            layerVolumes: Object.fromEntries(layers.map(id => [id, engine.getLayerVolume(id)])),
        } : null;
        pendingPresetWrites++;
        const save = relaxSettingsSave.then(async () => {
            const index = relaxSavedMixes.findIndex(mix => mix.name === target);
            if (type !== "save" && index < 0) return { error: "relax.mixMissing" };
            if (nameNeeded && relaxSavedMixes.some((mix, i) =>
                (type === "save" || i !== index) && mix.name.toLowerCase() === name.toLowerCase()
            )) {
                return { error: "relax.mixNameTaken" };
            }
            const mixes = [...relaxSavedMixes];
            const patch = { relaxSavedMixes: mixes };
            if (type === "save") {
                mixes.push({ name, ...snapshot });
                patch.relaxActiveMixName = name;
            } else if (type === "update") {
                mixes[index] = { name: target, ...snapshot };
                patch.relaxActiveMixName = target;
            } else if (type === "rename") {
                mixes[index] = { ...mixes[index], name };
                if (relaxActiveMixName === target) patch.relaxActiveMixName = name;
            } else {
                mixes.splice(index, 1);
                if (relaxActiveMixName === target) patch.relaxActiveMixName = null;
            }
            const saved = await window.cc.saveSettings(patch);
            relaxSavedMixes = saved.relaxSavedMixes ?? mixes;
            if (!pendingPresetLoad && Object.hasOwn(patch, "relaxActiveMixName")) {
                relaxActiveMixName = patch.relaxActiveMixName;
            }
            updatePlayButtonUI(engine.isPlaying);
            return { message: messages[type] };
        }).catch(error => {
            console.error(error);
            return { error: "relax.mixSaveFailed" };
        }).finally(() => pendingPresetWrites--);
        relaxSettingsSave = save;
        return save;
    }

    function loadNamedRelaxMix(name) {
        if (pendingPresetWrites) {
            relaxSettingsSave.then(() => loadNamedRelaxMix(name)).catch(console.error);
            return;
        }
        const mix = relaxSavedMixes.find(saved => saved.name === name);
        if (!mix) return;
        const layers = [...new Set(mix.layers)].filter(id => RELAX_TRACKS.some(track => track.id === id));
        if (!layers.length) return;
        const engine = window.audioEngine;
        const levels = Object.fromEntries(layers.map(id => {
            const value = mix.layerVolumes[id];
            return [id, Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1];
        }));
        const change = { relaxMixLayers: layers, relaxLayerVolumes: levels, relaxActiveMixName: name };
        pendingPresetLoad = change;
        relaxActiveMixName = name;
        relaxMixRevision++;
        pendingLayerVolumes.clear();
        relaxMixLayers = layers;
        for (const id of layers) engine.setLayerVolume(id, levels[id]);
        if (engine.isPlaying) {
            stopZenFlow();
            // Add first so switching between disjoint mixes keeps the session and pause state.
            for (const id of layers) engine.addLayer(id);
            for (const id of engine.activeLayerIds()) {
                if (!layers.includes(id)) engine.removeLayer(id);
            }
            rSelected = engine.currentTrack;
            updatePlayingTrackCardClass(true);
        }
        updateMixStateUI();
        relaxSettingsSave = relaxSettingsSave.then(async () => {
            try {
                await window.cc.saveSettings(change);
            } finally {
                if (pendingPresetLoad === change) pendingPresetLoad = null;
            }
        }).catch(console.error);
    }

    function updateMixStateUI() {
        const engine = window.audioEngine;
        const layered = currentRelaxLayers();
        document.querySelectorAll(".tcard").forEach(card => {
            const id = card.dataset.track;
            const inMix = layered.includes(id);
            card.classList.toggle("on", layered.length ? inMix : id === rSelected);
            const add = card.querySelector(".tcard-add");
            const track = window.ccI18n.t(`relax.track.${id}`);
            const key = inMix ? "relax.layerAdded" : "relax.addLayer";
            const label = window.ccI18n.t(key, { track });
            add.setAttribute("aria-label", label);
            add.setAttribute("data-tooltip", cfg?.audioMuted ? window.ccI18n.t("relax.tooltip.unmute") : label);
            add.setAttribute("aria-disabled", String(inMix || !!cfg?.audioMuted));
            const slider = card.querySelector("input");
            slider.disabled = !inMix;
            slider.setAttribute("aria-label", window.ccI18n.t("relax.layerVolume", { track }));
            applyRelaxLayerSlider(card, ".tcard-level", engine.getLayerVolume(id));
        });
        const list = mixList;
        document.getElementById("r-mix").hidden = layered.length === 0;
        document.getElementById("r-mix-summary").textContent =
            layered.map(id => window.ccI18n.t(`relax.track.${id}`)).join(" · ");
        const rendered = Array.from(list.children, item => item.dataset.track);
        if (layered.join() !== rendered.join()) {
            list.replaceChildren(...layered.map(id => {
                const item = document.createElement("li");
                item.className = "r-mix-layer";
                item.dataset.track = id;
                item.innerHTML = `
                    <span class="r-mix-name"></span>
                    <input type="range" min="0" max="100" step="1">
                    <span class="r-mix-level" aria-hidden="true"></span>
                    <button type="button"><span data-ico="x" data-ico-size="13"></span></button>
                `;
                const slider = item.querySelector("input");
                slider.addEventListener("input", () => updateRelaxLayerVolume(id, slider.valueAsNumber / 100));
                slider.addEventListener("change", () => updateRelaxLayerVolume(id, slider.valueAsNumber / 100, true));
                const remove = item.querySelector("button");
                remove.addEventListener("click", () => {
                    const next = item.nextElementSibling || item.previousElementSibling;
                    const nextId = next?.dataset.track;
                    removeRelaxLayer(id);
                    (nextId && list.querySelector(`[data-track="${nextId}"] button`)
                        || document.getElementById("r-play")).focus();
                });
                return item;
            }));
            window.ccIcons.replaceIcons(list);
        }
        for (const item of list.children) {
            const id = item.dataset.track;
            const name = window.ccI18n.t(`relax.track.${id}`);
            item.querySelector(".r-mix-name").textContent = name;
            const slider = item.querySelector("input");
            slider.setAttribute("aria-label", window.ccI18n.t("relax.layerVolume", { track: name }));
            applyRelaxLayerSlider(item, ".r-mix-level", engine.getLayerVolume(id));
            item.querySelector("button").setAttribute("aria-label", window.ccI18n.t("relax.removeLayer", { track: name }));
        }
        updatePlayButtonUI(engine.isPlaying);
    }

    function saveRelaxLayerVolume(id) {
        const level = pendingLayerVolumes.get(id);
        if (level === undefined) return;
        // Keep completed edits in order and preserve any slider value
        // currently being dragged when another settings event arrives.
        relaxSettingsSave = relaxSettingsSave.then(async () => {
            try {
                await window.cc.saveSettings({ relaxLayerVolumes: { [id]: level } });
            } finally {
                if (pendingLayerVolumes.get(id) === level) pendingLayerVolumes.delete(id);
            }
        }).catch(console.error);
    }

    function applyRelaxLayerSlider(container, levelSelector, level) {
        if (!container) return;
        const percent = String(Math.round(level * 100));
        const slider = container.querySelector("input");
        if (slider.value !== percent) slider.value = percent;
        container.querySelector(levelSelector).textContent = percent + "%";
    }

    function updateRelaxLayerVolume(id, volume, commit = false) {
        if (!Number.isFinite(volume) || !currentRelaxLayers().includes(id)) return;
        const level = Math.max(0, Math.min(1, volume));
        pendingLayerVolumes.set(id, level);
        window.audioEngine.setLayerVolume(id, level);
        applyRelaxLayerSlider(document.querySelector(`.tcard[data-track="${id}"]`), ".tcard-level", level);
        applyRelaxLayerSlider(mixList.querySelector(`[data-track="${id}"]`), ".r-mix-level", level);
        updateRelaxPlayerTitle(window.audioEngine.isPlaying);
        publishRelaxPlayback();
        if (commit) saveRelaxLayerVolume(id);
    }

    function addRelaxLayer(id) {
        const engine = window.audioEngine;
        const layers = currentRelaxLayers();
        if (cfg?.audioMuted || layers.includes(id)) return;
        if (!engine.isPlaying) {
            const next = [...layers, id];
            rememberRelaxMix(next);
            if (layers.length === 0) startRelaxMix(next);
            else updateMixStateUI();
            return;
        }
        stopZenFlow();
        engine.addLayer(id);
        rememberRelaxMix(engine.activeLayerIds());
        updateMixStateUI();
    }

    function startRelaxMix(layers) {
        const engine = window.audioEngine;
        stopZenFlow();
        rPaused = false;
        for (const id of layers) engine.addLayer(id);
        rSelected = engine.currentTrack;
        engine.setVolume(cfg.relaxVolume ?? 0.8);
        rStartSession();
        startViz();
        if (rAstMins > 0) rStartAutoStop(rAstMins * 60);
        updatePlayingTrackCardClass(true);
        updateMixStateUI();
    }

    function removeRelaxLayer(id) {
        const engine = window.audioEngine;
        if (!engine.isPlaying) {
            rememberRelaxMix(relaxMixLayers.filter(track => track !== id));
            updateMixStateUI();
            return;
        }
        if (engine.activeLayerIds().length === 1 && engine.isLayerActive(id)) {
            rememberRelaxMix([]);
            rStop(true);
            return;
        }
        engine.removeLayer(id);
        rememberRelaxMix(engine.activeLayerIds());
        if (engine.isPlaying) {
            rSelected = engine.currentTrack;
            updateMixStateUI();
        } else {
            rStop(true);
        }
        updatePlayingTrackCardClass(engine.isPlaying);
    }

    document
        .getElementById("r-play")
        .addEventListener("click", rTogglePlay);
    document.getElementById("r-shuffle").addEventListener("click", toggleRelaxShuffle);

    function toggleRelaxShuffle() {
        // Zen Flow (continuous shuffle) is a deliberate mode choice,
        // separate from the primary Play/Pause CTA.
        if (zenFlowActive) {
            rStop(true);
        } else {
            if (cfg && cfg.audioMuted === true) return;
            rememberRelaxMix([]);
            if (rSelected) preSelectRelaxTrack(null);
            startZenFlow();
        }
    }

    const relaxControlReady = window.cc.onRelaxControl(action => {
        if (action?.type === "auto-stop") {
            if (isRelaxAutoStopOption(action.minutes)) {
                configureRelaxAutoStop(action.minutes);
            }
        } else if (action?.type === "volume" && Number.isFinite(action.volume)) {
            updateRelaxMasterVolume(action.volume, action.commit === true);
        } else if (action?.type === "layer-volume") {
            if (action.mixRevision === relaxMixRevision) {
                updateRelaxLayerVolume(action.track, action.volume, action.commit === true);
            }
        } else if (action?.type === "edit-mix" && action.change && typeof action.id === "string") {
            editNamedRelaxMix(action.change)
                .then(result => window.cc.sendRelaxMixResult({ id: action.id, result }))
                .catch(console.error);
        } else if (action?.type === "load-mix") {
            loadNamedRelaxMix(action.name);
        } else if (action?.type === "add-layer" && RELAX_TRACKS.some(track => track.id === action.track)) {
            addRelaxLayer(action.track);
        } else if (action?.type === "remove-layer" && currentRelaxLayers().includes(action.track)) {
            removeRelaxLayer(action.track);
        } else if (action === "state") {
            publishRelaxPlayback();
        } else if (action === "spectrum") {
            if (window.audioEngine.isPlaying && !rPaused && !cfg?.audioMuted) {
                const data = window.audioEngine.getAnalyserData();
                window.cc.sendRelaxSpectrum(Array.from(data.subarray(0, Math.floor(data.length * 0.32))))
                    .catch(console.error);
            }
        } else if (action === "toggle") {
            rTogglePlay();
        } else if (action === "stop") {
            stopRelaxManually();
        } else if (action === "shuffle") {
            toggleRelaxShuffle();
        } else if (action === "next" && !cfg?.audioMuted) {
            const current = window.audioEngine.currentTrack || rSelected;
            if (zenFlowActive) {
                const next = nextZenFlowTrack();
                preSelectRelaxTrack(next);
                window.audioEngine.playTrack(next);
                window.cc.saveSettings({ lastRelaxTrack: next });
                updatePlayingTrackCardClass(true);
                if (rPaused) rResume();
                else updatePlayButtonUI(true);
                scheduleNextZenFlowTrack();
            } else {
                const index = RELAX_TRACKS.findIndex(track => track.id === current);
                playRelaxCard(RELAX_TRACKS[(index + 1) % RELAX_TRACKS.length].id, {});
            }
        }
    });
    document.getElementById("r-stop").addEventListener("click", stopRelaxManually);

    function stopRelaxManually() {
        if (!window.audioEngine.isPlaying) return;
        rSelected = null;
        rStop(true);
    }
    const rFloatBtn = document.getElementById("r-float");
    const rFloatWrap = document.getElementById("r-float-wrap");
    let relaxWidgetOpen = false;
    let changingRelaxWidget = true;
    let relaxWidgetStateVersion = 0;

    function renderRelaxWidgetButton() {
        const key = relaxWidgetOpen ? "relax.closeWidget" : "float.newRelax";
        rFloatBtn.disabled = changingRelaxWidget;
        rFloatBtn.setAttribute("aria-pressed", String(relaxWidgetOpen));
        rFloatWrap.dataset.tooltip = window.ccI18n.t(key);
        rFloatWrap.dataset.i18nAttr = "data-tooltip:" + key;
    }

    function updateRelaxWidgetOpen(open) {
        relaxWidgetStateVersion++;
        relaxWidgetOpen = open;
        renderRelaxWidgetButton();
    }

    rFloatBtn.addEventListener("click", async () => {
        if (changingRelaxWidget) return;
        const hadFocus = document.activeElement === rFloatBtn;
        changingRelaxWidget = true;
        renderRelaxWidgetButton();
        try {
            if (relaxWidgetOpen) await window.cc.closeRelaxWidget();
            else await window.cc.spawnFloat("relax");
        } catch (error) {
            console.error(error);
        } finally {
            changingRelaxWidget = false;
            renderRelaxWidgetButton();
            if (hadFocus && (document.activeElement === document.body || document.activeElement === rFloatBtn)) {
                rFloatBtn.focus();
            }
        }
    });

    window.cc.onRelaxWidgetOpen(updateRelaxWidgetOpen).then(async () => {
        const version = relaxWidgetStateVersion;
        const open = (await window.cc.getOpenFloatLabels()).includes("float-relax-1");
        if (relaxWidgetStateVersion === version) updateRelaxWidgetOpen(open);
    }).catch(console.error).finally(() => {
        changingRelaxWidget = false;
        renderRelaxWidgetButton();
    });

    const relaxVolumeSlider = document.getElementById("r-vol");
    relaxVolumeSlider.addEventListener("input", () => updateRelaxMasterVolume(relaxVolumeSlider.valueAsNumber / 100));
    relaxVolumeSlider.addEventListener("change", () => updateRelaxMasterVolume(relaxVolumeSlider.valueAsNumber / 100, true));

    function applyRelaxMasterVolume(volume) {
        cfg.relaxVolume = volume;
        window.audioEngine.setVolume(volume);
        const percent = String(Math.round(volume * 100));
        if (relaxVolumeSlider.value !== percent) relaxVolumeSlider.value = percent;
        document.getElementById("r-vol-val").textContent = percent + "%";
    }

    function updateRelaxMasterVolume(volume, commit = false) {
        const change = { relaxVolume: Math.max(0, Math.min(1, volume)) };
        pendingMasterVolume = change;
        applyRelaxMasterVolume(change.relaxVolume);
        publishRelaxPlayback();
        if (!commit) return;
        relaxSettingsSave = relaxSettingsSave.then(async () => {
            try {
                await window.cc.saveSettings(change);
            } finally {
                if (pendingMasterVolume === change) pendingMasterVolume = null;
            }
        }).catch(console.error);
    }

    // Mute banner and control row mute indicator: one click clears
    // the global mute that silences every sound in the app.
    function clearAudioMute() {
        if (cfg) cfg.audioMuted = false;
        window.audioEngine.setMuted(false);
        const muteBanner = document.getElementById("r-mute-banner");
        if (muteBanner) muteBanner.style.display = "none";
        const muteWrap = document.getElementById("r-mute-wrap");
        if (muteWrap) muteWrap.style.display = "none";
        updatePlayButtonUI(window.audioEngine.isPlaying);
        window.cc.saveSettings({ audioMuted: false });
    }

    const rMuteBtn = document.getElementById("r-mute-btn");
    if (rMuteBtn) {
        rMuteBtn.addEventListener("click", clearAudioMute);
    }

    const rMuteEnable = document.getElementById("r-mute-enable");
    if (rMuteEnable) {
        rMuteEnable.addEventListener("click", clearAudioMute);
    }

    const relaxAutoStopButtons = Array.from(document.querySelectorAll(".ast-btn"));
    relaxAutoStopButtons.forEach(button => {
        button.addEventListener("click", () => configureRelaxAutoStop(Number(button.dataset.min)));
    });
    // Radio pattern: one tab stop (selectRelaxAutoStop owns tabindex);
    // arrow movement is handled by the shared navigation handler below
    // the Settings tabs wiring.

    function configureRelaxAutoStop(minutes) {
        if (minutes !== preferredAutoStopMinutes) {
            preferredAutoStopMinutes = minutes;
            const change = { relaxAutoTimer: minutes };
            pendingAutoStop = change;
            relaxSettingsSave = relaxSettingsSave.then(async () => {
                await window.cc.saveSettings(change);
                if (pendingAutoStop === change) pendingAutoStop = null;
            }).catch(console.error);
        }
        applyRelaxAutoStop(minutes);
    }

    function isRelaxAutoStopOption(minutes) {
        return relaxAutoStopButtons.some(button => Number(button.dataset.min) === minutes);
    }

    function applyRelaxAutoStop(minutes) {
        selectRelaxAutoStop(minutes);
        if (minutes > 0 && window.audioEngine.isPlaying) {
            if (!rPaused) {
                rStartAutoStop(minutes * 60);
                return;
            }
            rAstRemain = minutes * 60;
            rAstUpdateDisplay();
        } else {
            rClearAutoStop();
        }
        publishRelaxPlayback();
    }

    function selectRelaxAutoStop(minutes) {
        rAstMins = minutes;
        relaxAutoStopButtons.forEach(button => {
            const selected = Number(button.dataset.min) === minutes;
            button.classList.toggle("on", selected);
            button.setAttribute("aria-checked", String(selected));
            button.tabIndex = selected ? 0 : -1;
        });
    }

    // ══════════════════════════════════════════════════════════════
    // SETTINGS MODAL
    // ══════════════════════════════════════════════════════════════
    let sDebounce = {};

    // ── Mini preview (peek) ──────────────────────────────────
    // While the "Modo Mini" tab is open in the settings modal, the
    // real mini window is shown as a live preview (set_mini_preview).
    // The mini re-applies every settings change on its own, so the
    // sliders update it as they move — no more blind adjustments.
    function syncMiniPreview() {
        const open = document
            .getElementById("s-overlay")
            .classList.contains("open");
        const active = document.querySelector(".s-nav-btn.on");
        const searching = document.getElementById("s-overlay").classList.contains("has-settings-query");
        const on = open && !searching && !!active && active.dataset.stab === "mini";
        window.cc
            .setMiniPreview(on)
            .catch((e) => console.error("mini preview failed:", e));
    }

    function switchSettingsTab(tabName) {
        document.querySelectorAll(".s-nav-btn").forEach((t) => {
            const isActive = t.dataset.stab === tabName;
            t.classList.toggle("on", isActive);
            t.setAttribute("aria-selected", String(isActive));
        });
        document
            .querySelectorAll(".s-panel")
            .forEach((p) => p.classList.toggle("on", p.id === "stab-" + tabName));
        settingsSearch.reset();
    }

    // Focus captured before Settings takes it, restored on close so Escape
    // lands back on the opener instead of <body> (CK-KB-001).
    let settingsReturnFocus = null;

    function openSettings(targetTab, focusSelector) {
        const active = document.activeElement;
        const overlayEl = document.getElementById("s-overlay");
        if (active instanceof HTMLElement && active !== document.body && !(overlayEl && overlayEl.contains(active))) {
            settingsReturnFocus = active;
        }
        settingsSearch.reset();
        settingsFeedback.reset();
        const settingsOverlay = document.getElementById("s-overlay");
        settingsOverlay.inert = false;
        settingsOverlay.classList.add("open");
        if (typeof renderTimeSyncSettings === "function") renderTimeSyncSettings();
        // Only explicit string tabs switch; raw event objects from direct
        // click bindings must never clear the active tab.
        if (typeof targetTab === "string" && targetTab) {
            switchSettingsTab(targetTab);
        } else {
            // Reopening without an explicit tab keeps the previous one
            // active — re-sync the peek with whatever tab is showing.
            syncMiniPreview();
        }
        loadScreensList();
        if (!targetTab && !focusSelector) requestAnimationFrame(() => settingsSearch.focus());
        // Focus (and select) a specific control once the modal is painted,
        // e.g. clicking the clock opens Settings with the name field ready.
        if (focusSelector) {
            requestAnimationFrame(() => {
                const el = document.querySelector(focusSelector);
                if (el) {
                    el.focus();
                    if (typeof el.select === "function") el.select();
                }
            });
        }
    }

    function loadScreensList() {
        window.cc.getScreens().then((screens) => {
            const el = document.getElementById("s-screens");
            el.innerHTML = "";
            screens.forEach((s) => {
                const card = document.createElement("div");
                card.className = "s-screen-card" + (s.current ? " s-screen-current" : "");
                const primaryText = window.ccI18n.t('settings.display.primary');
                const activeText = window.ccI18n.t('settings.display.active');
                const inUseText = window.ccI18n.t('settings.display.inUse');

                card.innerHTML = `
                  <span class="s-row-ico" data-ico="monitor"></span>
                  <div style="flex:1;min-width:0;">
                    <div style="font-family:var(--font-ui);font-size:13px;font-weight:500;
                      letter-spacing:.1px;color:var(--text-hi);margin-bottom:3px;">
                      ${s.label}
                      ${s.primary ? `<span style="font-size:9px;font-weight:600;background:var(--accent-dim);border:1px solid var(--border-bright);color:var(--accent-a);border-radius:4px;padding:1px 6px;margin-left:6px;">${primaryText}</span>` : ""}
                      ${s.current ? `<span style="font-size:9px;font-weight:600;background:rgba(var(--rgb-accent),.2);border:1px solid var(--border-active);color:var(--accent-a);border-radius:4px;padding:1px 4px;margin-left:4px;">${activeText}</span>` : ""}
                    </div>
                    <div style="font-family:var(--font-ui);font-size:12px;color:var(--text-md);">
                      ${s.width} × ${s.height} px  &nbsp;·&nbsp;
                      pos (${s.x}, ${s.y})
                    </div>
                  </div>
                  ${s.current ? `<span style="font-family:var(--font-mono);font-size:9px;letter-spacing:.5px;color:var(--accent-a);">${inUseText}</span>` : ""}
                `;
                if (!s.current) {
                    // The whole card selects this display.
                    card.addEventListener("click", async () => {
                        const res = await settingsFeedback.run(() => window.cc.selectDisplay(s.id));
                        if (res) {
                            // Refresh list to show new ACTIVE state
                            setTimeout(loadScreensList, 150);
                        }
                    });
                }
                el.appendChild(card);
            });

            // The monitor tiles were inserted after the initial icon
            // pass ran at load; render them now.
            if (window.ccIcons) window.ccIcons.replaceIcons(el);
        });
    }
    function closeSettings() {
        const overlay = document.getElementById("s-overlay");
        // Commit any pending field edit (e.g. the clock name) before hiding:
        // blur fires the control's change handler while it is still live.
        const active = document.activeElement;
        if (active && overlay.contains(active)) active.blur();
        overlay.classList.remove("open");
        overlay.inert = true;
        settingsSearch.reset();
        settingsFeedback.reset();
        // End the mini peek if it was running.
        syncMiniPreview();
        const returnFocus = settingsReturnFocus;
        settingsReturnFocus = null;
        if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    }

    // Confirm completed saves only in the current modal session.
    const settingsFeedback = window.CCSettingsFeedback.create({
        save: window.cc.saveSettings.bind(window.cc),
        isOpen: () => document.getElementById("s-overlay").classList.contains("open"),
        onVisibility: (visible) => {
            const pill = document.getElementById("s-autosave-pill");
            pill.classList.toggle("is-hidden", !visible);
            pill.classList.remove("is-saved");
            if (visible) {
                // Restart the confirmation animation even after a fast save.
                void pill.offsetWidth;
                pill.classList.add("is-saved");
            }
        },
    });
    window.cc.saveSettings = settingsFeedback.saveSettings;

    const settingsSearch = window.CCSettingsSearch.create({
        root: document.getElementById("s-overlay"),
        t: (key, vars) => window.ccI18n.t(key, vars),
        selectTab: switchSettingsTab,
        onQueryChange: syncMiniPreview,
    });
    // The search field always takes focus when Settings opens; this listener
    // covers the case where focus stays on the trigger instead. The chord is
    // announced on the input through aria-keyshortcuts.
    document.addEventListener("keydown", event => {
        if (event.defaultPrevented || !document.getElementById("s-overlay").classList.contains("open")) return;
        if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
            event.preventDefault();
            settingsSearch.focus();
        }
    });

    const btnSettings = document.getElementById("btn-settings");
    if (btnSettings)
        btnSettings.addEventListener("click", () => openSettings());
    const tbarSettings = document.getElementById("tbar-btn-settings");
    if (tbarSettings)
        tbarSettings.addEventListener("click", () => openSettings());
    document
        .getElementById("s-close")
        .addEventListener("click", closeSettings);
    document
        .getElementById("s-overlay")
        .addEventListener("click", (e) => {
            if (e.target === e.currentTarget) closeSettings();
        });
    document.getElementById("s-open-alarms")?.addEventListener("click", () => {
        closeSettings();
        navigate("alarms");
    });
    // Escape closes Settings; Enter keeps its normal control behavior.
    document.addEventListener("keydown", (e) => {
        const overlay = document.getElementById("s-overlay");
        if (!overlay.classList.contains("open") || e.defaultPrevented || e.isComposing) return;
        if (e.key !== "Escape" || e.target.closest?.("select:open")) return;
        e.preventDefault();
        closeSettings();
    });

    // Shared modal focus trap (CK-KB-002): the background behind an overlay
    // is not inert (view inert states belong to navigation), so the trap wraps
    // focus at the overlay edges and pulls stray focus back in. Settings and
    // the keyboard shortcuts sheet both route through it.
    function modalFocusables(overlay) {
        return [...overlay.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )].filter((el) => el.getClientRects().length > 0);
    }

    function trapFocusWithin(overlay, e) {
        if (e.key !== "Tab" || e.defaultPrevented || e.isComposing) return;
        if (e.target.closest?.("select:open")) return;
        const focusables = modalFocusables(overlay);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!active || !overlay.contains(active)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
        }
    }

    document.addEventListener("keydown", (e) => {
        if (e.key !== "Tab" || e.defaultPrevented || e.isComposing) return;
        const shortcutsOverlayEl = document.getElementById("shortcuts-overlay");
        if (shortcutsOverlayEl && shortcutsOverlayEl.classList.contains("open")) {
            trapFocusWithin(shortcutsOverlayEl, e);
            return;
        }
        const overlay = document.getElementById("s-overlay");
        if (!overlay.classList.contains("open")) return;
        trapFocusWithin(overlay, e);
    });

    // Space toggles play/pause while the Relax view is active. Skips
    // editable controls so typing (e.g. clock name) never triggers it.
    document.addEventListener("keydown", (e) => {
        if (e.key !== " " || curView !== "relax") return;
        const tag = (document.activeElement && document.activeElement.tagName) || "";
        if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON") return;
        e.preventDefault();
        rTogglePlay();
    });

    // Settings tabs (sidebar nav buttons in the settings modal). Arrow keys
    // move between tabs and activate on the move, per the tablist pattern.
    const settingsTabButtons = [...document.querySelectorAll(".s-nav-btn")];
    settingsTabButtons.forEach((btn) => {
        btn.addEventListener("click", () => switchSettingsTab(btn.dataset.stab));
    });
    // Arrow/Home/End navigation for the two radio-like groups in this
    // window (Settings tabs and the Relax Auto-Stop options), in one
    // delegated handler scoped by where focus actually is. A single lookup
    // table keeps one interpretation of each navigation key per window;
    // native arrow behavior inside fields and selects always wins.
    const ARROW_NAV_ACTIONS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };
    document.addEventListener("keydown", (e) => {
        const navAction = ARROW_NAV_ACTIONS[e.key];
        if (navAction === undefined) return;
        const active = document.activeElement;
        if (!active || active === document.body) return;
        if (active.closest?.("input, select, textarea, [contenteditable]")) return;
        const groups = [
            { buttons: settingsTabButtons, hit: active.closest?.('[role="tablist"]'), apply: (btn) => switchSettingsTab(btn.dataset.stab) },
            { buttons: relaxAutoStopButtons, hit: active.closest?.(".ast-group"), apply: (btn) => configureRelaxAutoStop(Number(btn.dataset.min)) },
        ];
        for (const group of groups) {
            if (!group.hit) continue;
            const current = group.buttons.indexOf(active);
            if (current < 0) return;
            const next = navAction === "first" ? 0
                : navAction === "last" ? group.buttons.length - 1
                : (current + navAction + group.buttons.length) % group.buttons.length;
            e.preventDefault();
            group.apply(group.buttons[next]);
            group.buttons[next].focus();
            return;
        }
    });
    document.querySelectorAll("[data-open-voice-settings]").forEach((button) => {
        button.addEventListener("click", () => {
            switchSettingsTab("voice");
            document.getElementById("s-voice-heading").focus();
        });
    });

    // Format (Full Mode's digital clocks; the mini bar has its own copy)
    document.querySelectorAll(".s-fmt[data-fmt]").forEach((b) => {
        b.addEventListener("click", () => {
            window.cc.saveSettings({ clockFormat: b.dataset.fmt });
            document
                .querySelectorAll(".s-fmt[data-fmt]")
                .forEach((x) => x.classList.remove("on"));
            b.classList.add("on");
        });
    });

    // Mini clock format (Mini Mode tab)
    document.querySelectorAll(".s-fmt[data-mini-fmt]").forEach((b) => {
        b.addEventListener("click", () => {
            window.cc.saveSettings({ miniClockFormat: b.dataset.miniFmt });
            document
                .querySelectorAll(".s-fmt[data-mini-fmt]")
                .forEach((x) => x.classList.remove("on"));
            b.classList.add("on");
        });
    });
    document
        .getElementById("s-mini-sec")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({ miniShowSeconds: e.target.checked }),
        );

    // Text size tiers (Full Mode tab): apply live via the CSS var so the
    // change is visible instantly, and persist for next launch.
    document.querySelectorAll("#s-ui-scale .s-fmt").forEach((b) => {
        b.addEventListener("click", () => {
            const scale = parseFloat(b.dataset.uiScale) || 1;
            window.cc.saveSettings({ uiScale: scale });
            document.documentElement.style.setProperty(
                "--ui-scale",
                String(scale),
            );
            document
                .querySelectorAll("#s-ui-scale .s-fmt")
                .forEach((x) => x.classList.toggle("on", x === b));
        });
    });

    // Dial design (Appearance + floating switcher): the canvas loop picks
    // the new design on the very next frame (the face cache key includes
    // the design id), so persisting is all the live-apply it needs.
    // Both surfaces share the data-clock-design contract; match by value,
    // not by element, so a switcher click also lights the picker up.
    document.querySelectorAll("[data-clock-design]").forEach((b) => {
        b.addEventListener("click", () => {
            const design = parseInt(b.dataset.clockDesign, 10) || 1;
            cfg.clockDesign = design;
            window.cc.saveSettings({ clockDesign: design });
            updateDialDesignUI(design);
        });
    });
    const dialPrev = document.getElementById("dial-prev");
    const dialNext = document.getElementById("dial-next");
    if (dialPrev) {
        dialPrev.addEventListener("click", (e) => {
            e.stopPropagation();
            dialPrev.classList.add("hide-tooltip");
            dialPrev.blur();
            cycleDialDesign(1);
        });
        dialPrev.addEventListener("mouseleave", () => {
            dialPrev.classList.remove("hide-tooltip");
        });
    }
    // The badge looks like a button (and is one): clicking it advances to
    // the next dial, the same as the up arrow (dialPrev).
    const dialBadge = document.getElementById("dial-badge");
    if (dialBadge) {
        dialBadge.addEventListener("click", (e) => {
            e.stopPropagation();
            dialBadge.classList.add("hide-tooltip");
            dialBadge.blur();
            cycleDialDesign(1);
        });
        dialBadge.addEventListener("mouseleave", () => {
            dialBadge.classList.remove("hide-tooltip");
        });
    }
    if (dialNext) {
        dialNext.addEventListener("click", (e) => {
            e.stopPropagation();
            dialNext.classList.add("hide-tooltip");
            dialNext.blur();
            cycleDialDesign(-1);
        });
        dialNext.addEventListener("mouseleave", () => {
            dialNext.classList.remove("hide-tooltip");
        });
    }

    const sClockAutoCycle = document.getElementById("s-clock-auto-cycle");
    if (sClockAutoCycle) {
        sClockAutoCycle.addEventListener("change", (e) => {
            const val = e.target.checked;
            cfg.clockAutoCycle = val;
            const sub = document.getElementById("s-clock-auto-cycle-sub");
            if (sub) sub.style.display = val ? "flex" : "none";
            window.cc.saveSettings({ clockAutoCycle: val });
            setupClockAutoCycle();
        });
    }
    const sClockAutoCycleInterval = document.getElementById("s-clock-auto-cycle-interval");
    if (sClockAutoCycleInterval) {
        sClockAutoCycleInterval.addEventListener("change", (e) => {
            const val = parseInt(e.target.value, 10) || 15;
            cfg.clockAutoCycleInterval = val;
            window.cc.saveSettings({ clockAutoCycleInterval: val });
            setupClockAutoCycle();
        });
    }
    const sClockAutoCycleMode = document.getElementById("s-clock-auto-cycle-mode");
    if (sClockAutoCycleMode) {
        sClockAutoCycleMode.addEventListener("change", (e) => {
            const val = e.target.value;
            cfg.clockAutoCycleMode = val;
            window.cc.saveSettings({ clockAutoCycleMode: val });
            setupClockAutoCycle();
        });
    }


    // Toggles
    document
        .getElementById("s-sec")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({ showSeconds: e.target.checked }),
        );
    // Analog clock brand wordmark — free text, max 16 chars; blank restores
    // the default. Saved on change (blur/Enter) to avoid a write per keystroke.
    // The Reset button appears only while the name differs from the default,
    // so the resting UI stays clean.
    const CLOCK_NAME_DEFAULT = "CYBERGEMS";
    const sClockName = document.getElementById("s-clock-name");
    const sClockNameRestore = document.getElementById("s-clock-name-restore");
    function refreshClockNameRestoreBtn() {
        if (!sClockName || !sClockNameRestore) return;
        const changed = (sClockName.value || "").trim() !== CLOCK_NAME_DEFAULT;
        sClockNameRestore.style.display = changed ? "" : "none";
    }
    if (sClockName) {
        sClockName.addEventListener("input", refreshClockNameRestoreBtn);
        sClockName.addEventListener("change", () => {
            const text = sClockName.value.trim().slice(0, 16);
            sClockName.value = text;
            window.cc.saveSettings({ clockBrand: text });
            refreshClockNameRestoreBtn();
        });
    }
    if (sClockNameRestore) {
        sClockNameRestore.addEventListener("click", () => {
            if (sClockName) sClockName.value = CLOCK_NAME_DEFAULT;
            window.cc.saveSettings({ clockBrand: CLOCK_NAME_DEFAULT });
            refreshClockNameRestoreBtn();
        });
    }
    // Initial visibility for the loaded settings (applySettings fills the
    // input before this runs via onInit → applySettings ordering).
    refreshClockNameRestoreBtn();

    function syncClockBrandUI(show) {
        const isShown = show !== false;
        const brandWrap = document.getElementById("s-clock-brand-wrap");
        const nameInp = document.getElementById("s-clock-name");
        const restoreBtn = document.getElementById("s-clock-name-restore");
        if (brandWrap) {
            brandWrap.classList.toggle("is-disabled", !isShown);
        }
        if (nameInp) {
            nameInp.disabled = !isShown;
        }
        if (restoreBtn && !isShown) {
            restoreBtn.style.display = "none";
        } else if (typeof refreshClockNameRestoreBtn === "function") {
            refreshClockNameRestoreBtn();
        }
    }

    const sClockShowBrand = document.getElementById("s-clock-show-brand");
    if (sClockShowBrand) {
        sClockShowBrand.addEventListener("change", () => {
            const on = sClockShowBrand.checked;
            cfg.clockShowBrand = on;
            syncClockBrandUI(on);
            window.cc.saveSettings({ clockShowBrand: on });
        });
    }
    syncClockBrandUI(cfg.clockShowBrand !== false);

    // Optional display name for the full-mode welcome greeting. Saved on
    // change so typing stays local and does not trigger a write per key.
    const sDisplayName = document.getElementById("s-display-name");
    if (sDisplayName) {
        sDisplayName.addEventListener("input", () => {
            const text = sDisplayName.value.trim().replace(/\s+/g, " ").slice(0, 32);
            cfg.displayName = text;
            updateGreeting();
        });
        sDisplayName.addEventListener("change", () => {
            const text = sDisplayName.value.trim().replace(/\s+/g, " ").slice(0, 32);
            sDisplayName.value = text;
            cfg.displayName = text;
            window.cc.saveSettings({ displayName: text });
            updateGreeting();
        });
    }

    // Hide analog clock / hide calendar: side grips on Home view, Settings
    // toggles and the More menu items drive the respective settings through
    // broadcast round-trip. Hiding both would leave the Home panel empty, so
    // turning one on brings the other back.
    function setFullHide(key, value) {
        const patch = { [key]: value };
        if (value) {
            const other = key === "fullHideClock" ? "fullHideCalendar" : "fullHideClock";
            if (cfg[other] === true) patch[other] = false;
        }
        window.cc.saveSettings(patch);
    }
    const clockGrip = document.getElementById("clock-grip");
    if (clockGrip) {
        clockGrip.addEventListener("click", () => {
            setFullHide("fullHideClock", !(cfg.fullHideClock === true));
        });
    }
    const sHideClock = document.getElementById("s-hide-clock");
    if (sHideClock) {
        sHideClock.addEventListener("change", (e) => {
            setFullHide("fullHideClock", e.target.checked);
        });
    }
    const calGrip = document.getElementById("cal-grip");
    if (calGrip) {
        calGrip.addEventListener("click", () => {
            setFullHide("fullHideCalendar", !(cfg.fullHideCalendar === true));
        });
    }
    const sHideCal = document.getElementById("s-hide-cal");
    if (sHideCal) {
        sHideCal.addEventListener("change", (e) => {
            setFullHide("fullHideCalendar", e.target.checked);
        });
    }
    // Greeting card click opens Settings on General tab with username field focused and selected
    const calGreetingCard = document.getElementById("cal-greeting-card");
    if (calGreetingCard) {
        calGreetingCard.addEventListener("click", () => {
            openSettings("general", "#s-display-name");
        });
    }
    // Mini layout controls
    document.querySelectorAll('[data-mini-layout]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.classList.contains('is-locked')) return;
            const layout = btn.dataset.miniLayout;
            document.querySelectorAll('[data-mini-layout]').forEach((b) => b.classList.remove('on'));
            btn.classList.add('on');
            window.cc.saveSettings({ miniLayout: layout });
        });
    });

    // Mini mode settings
    document.querySelectorAll('[data-mini-design]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = parseInt(btn.dataset.miniDesign);
            document.querySelectorAll('[data-mini-design]').forEach((b) => b.classList.remove('on'));
            btn.classList.add('on');
            window.cc.saveSettings({ miniDesign: mode });
        });
    });

    const sMiniFont = document.getElementById('s-mini-font');
    if (sMiniFont) {
        sMiniFont.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniCustomFont: e.target.value });
        });
    }

    const sMiniFontBold = document.getElementById('s-mini-font-bold');
    if (sMiniFontBold) {
        sMiniFontBold.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniFontBold: e.target.checked });
        });
    }

    const sMiniFontItalic = document.getElementById('s-mini-font-italic');
    if (sMiniFontItalic) {
        sMiniFontItalic.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniFontItalic: e.target.checked });
        });
    }

    const sMiniDateFont = document.getElementById('s-mini-date-font');
    if (sMiniDateFont) {
        sMiniDateFont.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniDateFont: e.target.value });
        });
    }
    const sMiniDateBold = document.getElementById('s-mini-date-font-bold');
    if (sMiniDateBold) {
        sMiniDateBold.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniDateFontBold: e.target.checked });
        });
    }
    const sMiniDateItalic = document.getElementById('s-mini-date-font-italic');
    if (sMiniDateItalic) {
        sMiniDateItalic.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniDateFontItalic: e.target.checked });
        });
    }

    const sMiniAutoCycle = document.getElementById("s-mini-auto-cycle");
    if (sMiniAutoCycle) {
        sMiniAutoCycle.addEventListener("change", (e) => {
            const val = e.target.checked;
            cfg.miniAutoCycle = val;
            const sub = document.getElementById("s-mini-auto-cycle-sub");
            if (sub) sub.style.display = val ? "flex" : "none";
            window.cc.saveSettings({ miniAutoCycle: val });
        });
    }
    const sMiniAutoCycleInterval = document.getElementById("s-mini-auto-cycle-interval");
    if (sMiniAutoCycleInterval) {
        sMiniAutoCycleInterval.addEventListener("change", (e) => {
            const val = parseInt(e.target.value, 10) || 15;
            cfg.miniAutoCycleInterval = val;
            window.cc.saveSettings({ miniAutoCycleInterval: val });
        });
    }
    const sMiniAutoCycleMode = document.getElementById("s-mini-auto-cycle-mode");
    if (sMiniAutoCycleMode) {
        sMiniAutoCycleMode.addEventListener("change", (e) => {
            const val = e.target.value;
            cfg.miniAutoCycleMode = val;
            window.cc.saveSettings({ miniAutoCycleMode: val });
        });
    }
    const sMiniBgOp = document.getElementById('s-minibg-op');
    if (sMiniBgOp) {
        sMiniBgOp.addEventListener('input', (e) => {
            const v = parseInt(e.target.value);
            document.getElementById('s-minibg-op-val').textContent = v + '%';
            window.cc.saveSettings({ miniBgOpacity: v / 100 });
        });
    }
    const sMiniOp = document.getElementById('s-mini-op');
    if (sMiniOp) {
        sMiniOp.addEventListener('input', (e) => {
            const v = parseInt(e.target.value);
            document.getElementById('s-mini-op-val').textContent = v + '%';
            window.cc.saveSettings({ miniOpacity: v / 100 });
        });
    }
    window.ccMiniZoom.bind(document.getElementById('s-mini-zoom'), (zoom) => {
        window.cc.saveSettings({ miniZoom: zoom });
    });
    const sMiniLock = document.getElementById('s-mini-lock');
    if (sMiniLock) {
        sMiniLock.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniPositionLocked: e.target.checked });
        });
    }
    const sMiniCollapse = document.getElementById('s-mini-collapse');
    if (sMiniCollapse) {
        sMiniCollapse.addEventListener('change', (e) => {
            const show = e.target.checked;
            const collapse = !show;
            const patch = { miniCollapseDate: collapse };
            const stackedBtn = document.getElementById('s-mini-layout-stacked');
            if (collapse && stackedBtn && stackedBtn.classList.contains('on')) {
                patch.miniLayout = 'inline';
            }
            window.cc.saveSettings(patch);
        });
    }
    const sMiniDayProgress = document.getElementById('s-mini-day-progress');
    if (sMiniDayProgress) {
        sMiniDayProgress.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniDayProgress: e.target.checked });
        });
    }
    const sMiniClickThrough = document.getElementById('s-mini-clickthrough');
    if (sMiniClickThrough) {
        sMiniClickThrough.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniClickThrough: e.target.checked });
        });
    }
    const sMiniAnim = document.getElementById('s-mini-anim');
    if (sMiniAnim) {
        sMiniAnim.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniNoAnimations: !e.target.checked });
        });
    }
    const sMiniEdgeLimits = document.getElementById('s-mini-edge-limits');
    if (sMiniEdgeLimits) {
        sMiniEdgeLimits.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniEdgeLimits: e.target.checked });
        });
    }
    const sMiniHideOnFullscreen = document.getElementById('s-mini-hide-on-fullscreen');
    if (sMiniHideOnFullscreen) {
        sMiniHideOnFullscreen.addEventListener('change', (e) => {
            window.cc.saveSettings({ hideWidgetsOnFullscreen: e.target.checked });
        });
    }
    const sMiniAutoFade = document.getElementById('s-mini-auto-fade');
    if (sMiniAutoFade) {
        sMiniAutoFade.addEventListener('change', (e) => {
            window.cc.saveSettings({ miniAutoFade: e.target.value });
        });
    }

    const sWidgetsTaskbar = document.getElementById("s-widgets-taskbar");
    if (sWidgetsTaskbar) {
        sWidgetsTaskbar.addEventListener("change", (e) => {
            window.cc.saveSettings({ showWidgetsInTaskbar: e.target.checked });
        });
    }

    const sRestoreFloatWidgets = document.getElementById("s-restore-float-widgets");
    if (sRestoreFloatWidgets) {
        sRestoreFloatWidgets.addEventListener("change", (e) => {
            window.cc.saveSettings({ restoreFloatWidgets: e.target.checked });
        });
    }

    const btnCenterWidgets = document.getElementById("s-btn-center-widgets");
    if (btnCenterWidgets) {
        btnCenterWidgets.addEventListener("click", () => {
            if (window.cc && window.cc.centerOpenWidgets) {
                window.cc.centerOpenWidgets();
            }
        });
    }

    const btnPinTaskbar = document.getElementById("s-btn-pin-taskbar");
    if (btnPinTaskbar) {
        btnPinTaskbar.addEventListener("click", () => {
            if (window.cc && window.cc.openTaskbarSettings) {
                window.cc.openTaskbarSettings();
            }
        });
    }

    document
        .getElementById("s-aot")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({ alwaysOnTop: e.target.checked }),
        );
    document
        .getElementById("s-startup")
        .addEventListener("change", (e) => {
            const checked = e.target.checked;
            window.cc.setStartup(checked);
            document.getElementById("s-startup-mini-row").style.display = checked ? "flex" : "none";
            window.cc.saveSettings({
                startWithWindows: checked,
            });
        });
    const updateNotifications = document.getElementById("s-update-notifications");
    updateNotifications.addEventListener("change", (e) => {
        window.cc.saveSettings({ autoUpdate: e.target.checked });
    });
    window.cc.isMsStore().then((isStore) => {
        if (!isStore) document.getElementById("s-update-notifications-row").style.display = "";
    }).catch(console.error);

    const sTooltips = document.getElementById("s-tooltips");
    if (sTooltips) {
        sTooltips.addEventListener("change", (e) => {
            window.cc.saveSettings({ showTooltips: e.target.checked });
        });
    }
    const sWidgetHints = document.getElementById("s-widget-hints");
    if (sWidgetHints) {
        sWidgetHints.addEventListener("change", (e) => {
            window.cc.saveSettings({ showWidgetHints: e.target.checked });
        });
    }
    document
        .getElementById("s-startup-mini")
        .addEventListener("change", (e) => {
            window.cc.saveSettings({
                startInMiniMode: e.target.checked,
            });
        });
    // Master audio mute (same setting the tray toggle drives)
    const sCloseAction = document.getElementById("s-close-action");
    if (sCloseAction) {
        sCloseAction.addEventListener("change", (e) => {
            const val = e.target.value;
            let closeToTray = null;
            let closeAction = null;
            if (val === "tray") {
                closeToTray = true;
                closeAction = "tray";
            } else if (val === "mini") {
                closeToTray = null;
                closeAction = "mini";
            } else if (val === "quit") {
                closeToTray = false;
                closeAction = "quit";
            }
            window.cc.saveSettings({ closeToTray, closeAction });
            if (typeof updateCloseButtonTooltip === "function") updateCloseButtonTooltip();
        });
    }
    const sAudioMute = document.getElementById("s-audio-mute");
    if (sAudioMute) {
        sAudioMute.addEventListener("change", (e) => {
            window.cc.saveSettings({ audioMuted: e.target.checked });
        });
    }
    document
        .getElementById("s-lang")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({ language: e.target.value }),
        );

    // ── Brand footer / About ────────────────────────────────
    // The update flow, diagnostics and links live in the dedicated About
    // window (src/about/) since v1.3 — the settings modal only shows the
    // brand footer (version + copyright) that launches it, mirroring
    // CyberViewer's config modal.
    let appVersion = "";

    function renderBrandVersion() {
        const el = document.getElementById("s-brand-version");
        if (!el) return;
        el.textContent = `v${appVersion || "…"}`;
    }

    window.cc.getAppVersion().then((v) => {
        appVersion = v;

        renderBrandVersion();
        renderUpdateNotice();
    });

    const brandAboutBtn = document.getElementById("s-brand-about");
    if (brandAboutBtn) {
        brandAboutBtn.addEventListener("click", () => {
            window.cc.openWindow("about");
        });
    }

    // Windows Integration: open the classic date and time properties
    // dialog (timedate.cpl), same as the taskbar clock's context menu.
    const sBtnDatetime = document.getElementById("s-btn-datetime");
    if (sBtnDatetime) {
        sBtnDatetime.addEventListener("click", () => {
            window.cc.openDatetimeProperties();
        });
    }

    // Clock accuracy: drift readout under the Windows Integration
    // section. The backend checks on its own (boot retries + every 6h)
    // and notifies when the drift exceeds a minute; this UI only shows
    // the measurement and offers a manual check.
    function formatDriftString(drift) {
        if (drift == null) return "";
        const abs = Math.abs(drift);
        const driftTxt = abs < 60000 ? (abs / 1000).toFixed(1) + " s"
            : abs < 3600000 ? Math.round(abs / 60000) + " min"
            : abs < 86400000 ? Math.round(abs / 3600000) + " h"
            : Math.round(abs / 86400000) + " d";
        const sign = drift >= 0 ? "+" : "-";
        return sign + driftTxt;
    }

    function renderClockAccuracy(s) {
        const el = document.getElementById("s-clock-status");
        if (!el) return;
        const drift = s ? s.clockDriftMs : null;
        const at = s ? s.clockCheckedAt : null;
        if (drift == null || at == null) {
            el.textContent = window.ccI18n.t("settings.general.clockNever");
            return;
        }
        const when = new Date(at * 1000).toLocaleString();
        el.textContent = window.ccI18n.t("settings.general.clockDrift") + ": " + formatDriftString(drift)
            + " · " + window.ccI18n.t("settings.general.clockLastCheck") + ": " + when;
    }

    let clockDriftBannerDismissed = false;

    function updateClockDriftBanner(s) {
        const banner = document.getElementById("clock-drift-banner");
        if (!banner) return;
        const drift = s ? s.clockDriftMs : null;
        if (drift != null && Math.abs(drift) > 60000 && !clockDriftBannerDismissed) {
            const desc = document.getElementById("clock-drift-banner-desc");
            if (desc) {
                desc.textContent = window.ccI18n.t("banner.clockDriftMsg", {
                    drift: formatDriftString(drift)
                });
            }
            banner.hidden = false;
        } else {
            banner.hidden = true;
        }
    }

    const btnDriftDismiss = document.getElementById("btn-drift-dismiss");
    if (btnDriftDismiss) {
        btnDriftDismiss.addEventListener("click", () => {
            clockDriftBannerDismissed = true;
            const banner = document.getElementById("clock-drift-banner");
            if (banner) banner.hidden = true;
        });
    }

    const btnDriftSync = document.getElementById("btn-drift-sync");
    if (btnDriftSync) {
        btnDriftSync.addEventListener("click", async () => {
            btnDriftSync.disabled = true;
            btnDriftSync.classList.add("is-syncing");
            try {
                const res = await window.cc.syncSystemClock();
                if (res && res.drift_ms != null) {
                    cfg.clockDriftMs = res.drift_ms;
                    cfg.clockCheckedAt = res.checked_at;
                    renderClockAccuracy(cfg);
                    updateClockDriftBanner(cfg);
                }
            } catch (e) {
                console.error("Time sync failed:", e);
            } finally {
                btnDriftSync.disabled = false;
                btnDriftSync.classList.remove("is-syncing");
            }
        });
    }

    if (window.cc.onClockAccuracy) {
        window.cc.onClockAccuracy((payload) => {
            if (!payload) return;
            if (payload.source === "unreachable") {
                const el = document.getElementById("s-clock-status");
                if (el) el.textContent = window.ccI18n.t("settings.general.clockUnreachable");
                return;
            }
            cfg.clockDriftMs = payload.driftMs;
            cfg.clockCheckedAt = payload.checkedAt;
            renderClockAccuracy(cfg);
            updateClockDriftBanner(cfg);
        });
    }

    const sClockAcc = document.getElementById("s-clock-acc");
    if (sClockAcc) {
        sClockAcc.addEventListener("change", (e) => {
            window.cc.saveSettings({ clockAccuracyEnabled: e.target.checked });
        });
    }

    // Automatic monitor: full mode opens where the mouse is.
    // Automatic monitor: full mode opens where the mouse is. While it
    // is on, the manual picker below has no effect, so it is disabled.
    function syncDisplayAutoUI(auto) {
        const screens = document.getElementById("s-screens");
        if (screens) screens.classList.toggle("is-disabled", auto === true);
    }
    const sDisplayAuto = document.getElementById("s-display-auto");
    if (sDisplayAuto) {
        sDisplayAuto.addEventListener("change", (e) => {
            window.cc.saveSettings({ displayAuto: e.target.checked });
            syncDisplayAutoUI(e.target.checked);
        });
    }

    // ── Full Mode Idle Auto-Revert to Mini ───────────────────────
    let fullAutoRevertSecs = 0;
    let fullAutoRevertTimer = null;
    let lastFullUserActivity = Date.now();

    function isFullModeRevertBlocked() {
        if (document.hidden) return true;
        const sOverlay = document.getElementById("s-overlay");
        if (sOverlay && sOverlay.classList.contains("open")) return true;
        const anyModal = document.querySelector(".modal-overlay.open, .alarm-overlay.open, #first-close-overlay.open, .shortcuts-overlay.open");
        if (anyModal) return true;
        const tag = (document.activeElement && document.activeElement.tagName) || "";
        if (tag === "INPUT" || tag === "TEXTAREA" || (tag === "SELECT" && document.activeElement.id !== "s-full-auto-revert")) return true;
        return false;
    }

    function checkFullAutoRevert() {
        if (fullAutoRevertSecs <= 0) return;
        if (isFullModeRevertBlocked()) {
            scheduleFullAutoRevertCheck(3000);
            return;
        }
        const elapsed = (Date.now() - lastFullUserActivity) / 1000;
        if (elapsed >= fullAutoRevertSecs) {
            if (window.cc && window.cc.goMini) {
                window.cc.goMini();
            }
        } else {
            scheduleFullAutoRevertCheck(Math.max(1000, (fullAutoRevertSecs - elapsed) * 1000));
        }
    }

    function scheduleFullAutoRevertCheck(delayMs) {
        clearTimeout(fullAutoRevertTimer);
        if (fullAutoRevertSecs <= 0) return;
        const timeout = delayMs != null ? delayMs : (fullAutoRevertSecs * 1000);
        fullAutoRevertTimer = setTimeout(checkFullAutoRevert, timeout);
    }

    function onFullUserActivity() {
        lastFullUserActivity = Date.now();
        if (fullAutoRevertSecs > 0) {
            scheduleFullAutoRevertCheck();
        }
    }

    function syncFullAutoRevertTimer(secs) {
        fullAutoRevertSecs = Number(secs) || 0;
        lastFullUserActivity = Date.now();
        clearTimeout(fullAutoRevertTimer);
        if (fullAutoRevertSecs > 0) {
            scheduleFullAutoRevertCheck();
        }
    }

    let lastActivityThrottle = 0;
    function handleUserActivityThrottled() {
        const now = Date.now();
        if (now - lastActivityThrottle < 1000) return;
        lastActivityThrottle = now;
        onFullUserActivity();
    }

    ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"].forEach((evt) => {
        window.addEventListener(evt, handleUserActivityThrottled, { passive: true });
    });

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            onFullUserActivity();
        } else {
            clearTimeout(fullAutoRevertTimer);
        }
    });

    window.addEventListener("focus", () => {
        onFullUserActivity();
    });

    const sFullAutoRevert = document.getElementById("s-full-auto-revert");
    if (sFullAutoRevert) {
        sFullAutoRevert.addEventListener("change", (e) => {
            const val = parseInt(e.target.value, 10) || 0;
            window.cc.saveSettings({ fullAutoRevertSecs: val });
            syncFullAutoRevertTimer(val);
        });
    }

    // Global hotkey recorder: click the field, press the combination.
    // Backspace/Delete or the X button clear it (disabled); Escape
    // cancels. Bare keys are ignored so typing is never hijacked.
    const sHotkey = document.getElementById("s-hotkey");
    const sHotkeyDesc = document.getElementById("s-hotkey-desc");
    const DEFAULT_HOTKEY = "Alt+Shift+C";
    const HOTKEY_MODIFIER_KEYS = ["Control", "Shift", "Alt", "Meta"];

    function friendlyHotkey(canonical) {
        if (!canonical) return "";
        return canonical
            .split("+")
            .map((part) => part.replace(/^Key/, "").replace(/^Digit/, ""))
            .join("+");
    }
    function renderHotkey() {
        if (!sHotkey) return;
        const val = cfg.hotkeyToggle || "";
        sHotkey.value = friendlyHotkey(val);
        sHotkey.classList.toggle("is-empty", !val);
        sHotkey.classList.remove("is-recording");
        // Announce the binding assistive technology reads. The stored value is
        // canonical ("Alt+Shift+KeyC"), so the key token is unwrapped to the
        // form the attribute expects; an empty setting removes the attribute.
        const announced = val
            ? val.split("+").map((part) => part.replace(/^Key/, "").replace(/^Digit/, "")).join("+")
            : "";
        if (announced) sHotkey.setAttribute("aria-keyshortcuts", announced);
        else sHotkey.removeAttribute("aria-keyshortcuts");
        if (sHotkeyDesc) {
            sHotkeyDesc.textContent = window.ccI18n.t(
                val ? "settings.general.hotkeyDesc" : "settings.general.hotkeyOff",
            );
        }
    }
    async function commitHotkey(raw) {
        try {
            const normalized = await settingsFeedback.run(() => window.cc.setHotkey(raw));
            cfg.hotkeyToggle = normalized || "";
        } catch (err) {
            console.warn("setHotkey rejected:", err);
            if (sHotkeyDesc) {
                sHotkeyDesc.textContent = window.ccI18n.t("settings.general.hotkeyInvalid");
            }
        }
        renderHotkey();
    }
    if (sHotkey) {
        sHotkey.addEventListener("keydown", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") {
                renderHotkey();
                sHotkey.blur();
                return;
            }
            if (e.key === "Backspace" || e.key === "Delete") {
                commitHotkey("");
                return;
            }
            if (HOTKEY_MODIFIER_KEYS.includes(e.key)) {
                // Modifiers alone: show the partial combo and wait for
                // the final key.
                const mods = [];
                if (e.ctrlKey) mods.push("Ctrl");
                if (e.altKey) mods.push("Alt");
                if (e.shiftKey) mods.push("Shift");
                if (e.metaKey) mods.push("Win");
                sHotkey.value = mods.join("+") + "+…";
                sHotkey.classList.add("is-recording");
                return;
            }
            if (!(e.ctrlKey || e.altKey || e.metaKey)) {
                // Bare keys would hijack normal typing: ignore.
                renderHotkey();
                return;
            }
            const parts = [];
            if (e.ctrlKey) parts.push("Ctrl");
            if (e.altKey) parts.push("Alt");
            if (e.shiftKey) parts.push("Shift");
            if (e.metaKey) parts.push("Win");
            let keyLabel = e.key === " " ? "Space" : e.key;
            parts.push(keyLabel.length === 1 ? keyLabel.toUpperCase() : keyLabel);
            commitHotkey(parts.join("+"));
        });
        sHotkey.addEventListener("blur", renderHotkey);
    }
    const sHotkeyClear = document.getElementById("s-hotkey-clear");
    if (sHotkeyClear) {
        sHotkeyClear.addEventListener("click", () => commitHotkey(""));
    }
    const sHotkeyRestore = document.getElementById("s-hotkey-restore");
    if (sHotkeyRestore) {
        sHotkeyRestore.addEventListener("click", () => commitHotkey(DEFAULT_HOTKEY));
    }

    const sBtnClockCheck = document.getElementById("s-btn-clock-check");
    if (sBtnClockCheck) {
        sBtnClockCheck.addEventListener("click", async () => {
            sBtnClockCheck.disabled = true;
            const lbl = sBtnClockCheck.querySelector('[data-i18n="settings.general.clockCheck"]');
            const prev = lbl ? lbl.textContent : null;
            if (lbl) lbl.textContent = window.ccI18n.t("settings.general.clockChecking");
            try {
                const res = await window.cc.checkClockAccuracy();
                // Success and unreachable both arrive via the
                // clock:accuracy event; a null result (bridge fallback)
                // still gets the unreachable text.
                if (!res) {
                    const el = document.getElementById("s-clock-status");
                    if (el) el.textContent = window.ccI18n.t("settings.general.clockUnreachable");
                }
            } finally {
                sBtnClockCheck.disabled = false;
                if (lbl && prev != null) lbl.textContent = prev;
            }
        });
    }

    // Unattended time synchronization settings and actions
    async function renderTimeSyncSettings() {
        if (!window.cc || !window.cc.getTimeSyncTaskStatus) return;
        try {
            const isRegistered = await window.cc.getTimeSyncTaskStatus();
            const badge = document.getElementById("s-timesync-task-status");
            const btnLbl = document.getElementById("s-btn-timesync-task-lbl");
            const autoRow = document.getElementById("s-row-clock-auto-sync");
            if (badge) {
                badge.textContent = window.ccI18n.t(
                    isRegistered ? "settings.general.timeSyncStatusActive" : "settings.general.timeSyncStatusInactive"
                );
                badge.classList.toggle("active", isRegistered);
            }
            if (btnLbl) {
                btnLbl.textContent = window.ccI18n.t(
                    isRegistered ? "settings.general.timeSyncBtnAuthorized" : "settings.general.timeSyncBtnEnable"
                );
            }
            if (sBtnTimeSyncTask) {
                sBtnTimeSyncTask.disabled = isRegistered;
            }
            if (sClockAutoSync) {
                sClockAutoSync.disabled = !isRegistered;
            }
            if (autoRow) {
                autoRow.classList.toggle("is-disabled", !isRegistered);
            }
        } catch (e) {
            console.warn("renderTimeSyncSettings error:", e);
        }
    }

    const sClockAutoSync = document.getElementById("s-clock-auto-sync");
    if (sClockAutoSync) {
        sClockAutoSync.addEventListener("change", (e) => {
            window.cc.saveSettings({ clockAutoSync: e.target.checked });
        });
    }

    const sShowSuite = document.getElementById("s-show-suite");
    if (sShowSuite) {
        sShowSuite.addEventListener("change", (e) => {
            window.cc.saveSettings({ showSuiteRecommendations: e.target.checked });
        });
    }

    const sBtnTimeSyncTask = document.getElementById("s-btn-timesync-task");
    if (sBtnTimeSyncTask) {
        sBtnTimeSyncTask.addEventListener("click", async () => {
            const btnLbl = document.getElementById("s-btn-timesync-task-lbl");
            const badge = document.getElementById("s-timesync-task-status");
            sBtnTimeSyncTask.disabled = true;
            if (btnLbl) btnLbl.textContent = window.ccI18n.t("settings.general.timeSyncAuthorizing");
            if (badge) badge.textContent = window.ccI18n.t("settings.general.timeSyncAuthorizing");
            try {
                const isRegistered = await window.cc.getTimeSyncTaskStatus();
                if (isRegistered) {
                    await window.cc.removeTimeSyncTask();
                } else {
                    await window.cc.setupTimeSyncTask();
                }
                await renderTimeSyncSettings();
            } catch (e) {
                console.error("Task setup/remove failed:", e);
                await renderTimeSyncSettings();
            } finally {
                sBtnTimeSyncTask.disabled = false;
            }
        });
    }

    const sBtnSyncTime = document.getElementById("s-btn-sync-time");
    if (sBtnSyncTime) {
        sBtnSyncTime.addEventListener("click", async () => {
            sBtnSyncTime.disabled = true;
            const statusEl = document.getElementById("s-timesync-run-status");
            if (statusEl) {
                statusEl.style.display = "inline-block";
                statusEl.className = "s-status-badge warning";
                statusEl.textContent = window.ccI18n.t("settings.general.timeSyncing");
            }
            try {
                const res = await window.cc.syncSystemClock();
                if (res && res.drift_ms != null) {
                    cfg.clockDriftMs = res.drift_ms;
                    cfg.clockCheckedAt = res.checked_at;
                    renderClockAccuracy(cfg);
                    updateClockDriftBanner(cfg);
                    if (statusEl) {
                        statusEl.className = "s-status-badge active";
                        statusEl.textContent = window.ccI18n.t("settings.general.timeSyncSuccess");
                        setTimeout(() => { statusEl.style.display = "none"; }, 4000);
                    }
                }
            } catch (e) {
                if (statusEl) {
                    statusEl.className = "s-status-badge warning";
                    statusEl.textContent = window.ccI18n.t("settings.general.timeSyncError");
                    setTimeout(() => { statusEl.style.display = "none"; }, 4000);
                }
            } finally {
                sBtnSyncTime.disabled = false;
            }
        });
    }

    const sBtnReset = document.getElementById("s-btn-reset");
    if (sBtnReset) {
        sBtnReset.addEventListener("click", () => {
            openCustomConfirm({
                title: window.ccI18n.t("settings.general.resetConfirmTitle"),
                icon: "alert",
                msg: window.ccI18n.t("settings.general.resetConfirmMsg"),
                okText: window.ccI18n.t("settings.general.resetBtn"),
                onOk: async () => {
                    const newSettings = await window.cc.resetSettings();
                    applySettings(newSettings);
                    renderCalendar();
                },
            });
        });
    }

    // Backup & Data: Export
    const sBtnExport = document.getElementById("s-btn-export-data");
    if (sBtnExport) {
        sBtnExport.addEventListener("click", async () => {
            sBtnExport.disabled = true;
            try {
                const saved = await window.cc.exportBackup();
                if (saved) {
                    openCustomConfirm({
                        title: window.ccI18n.t("settings.backup.exportSuccessTitle"),
                        icon: "check",
                        msg: window.ccI18n.t("settings.backup.exportSuccessMsg"),
                        okText: "OK",
                        onOk: () => {},
                    });
                }
            } catch (err) {
                console.error("Export failed:", err);
            } finally {
                sBtnExport.disabled = false;
            }
        });
    }

    // Backup & Data: Import
    const sBtnImport = document.getElementById("s-btn-import-data");
    if (sBtnImport) {
        sBtnImport.addEventListener("click", () => {
            openCustomConfirm({
                title: window.ccI18n.t("settings.backup.importConfirmTitle"),
                icon: "download",
                msg: window.ccI18n.t("settings.backup.importConfirmMsg"),
                okText: window.ccI18n.t("settings.backup.importBtn"),
                onOk: async () => {
                    sBtnImport.disabled = true;
                    try {
                        const result = await window.cc.importBackup();
                        if (result) {
                            applySettings(result);
                            renderCalendar();
                            openCustomConfirm({
                                title: window.ccI18n.t("settings.backup.importSuccessTitle"),
                                icon: "check",
                                msg: window.ccI18n.t("settings.backup.importSuccessMsg"),
                                okText: "OK",
                                onOk: () => {},
                            });
                        }
                    } catch (err) {
                        console.error("Import failed:", err);
                        openCustomConfirm({
                            title: window.ccI18n.t("settings.backup.importErrorTitle"),
                            icon: "alert",
                            msg: window.ccI18n.t("settings.backup.importErrorMsg"),
                            okText: "OK",
                            onOk: () => {},
                        });
                    } finally {
                        sBtnImport.disabled = false;
                    }
                },
            });
        });
    }

    // Backup & Data: Open data folder
    const sBtnOpenFolder = document.getElementById("s-btn-open-data-folder");
    if (sBtnOpenFolder) {
        sBtnOpenFolder.addEventListener("click", () => {
            window.cc.openDataFolder();
        });
    }

    // ── Automatic rotating backups ─────────────────────────────
    const AUTO_BACKUP_PREFIX = "cyberclock-backup-";
    function autoBackupFriendlyName(name) {
        // "cyberclock-backup-YYYYMMDD-HHMMSS.json" → "YYYY-MM-DD HH:MM"
        // Snapshots carrying custom sounds end in ".zip", so the extension
        // length is read rather than assumed to be the five characters of
        // ".json": the wrong cut showed the raw file name for those.
        const dot = name.lastIndexOf(".");
        if (dot <= AUTO_BACKUP_PREFIX.length) return name;
        const stem = name.slice(AUTO_BACKUP_PREFIX.length, dot);
        if (stem.length !== 15) return name;
        return `${stem.slice(0, 4)}-${stem.slice(4, 6)}-${stem.slice(6, 8)} ${stem.slice(9, 11)}:${stem.slice(11, 13)}`;
    }

    async function refreshAutoBackupList() {
        const wrap = document.getElementById("s-auto-backup-list");
        if (!wrap) return;
        let items = [];
        try {
            items = (await window.cc.listAutoBackups()) || [];
        } catch (err) {
            console.error("List auto backups failed:", err);
        }
        // The list is newest-first, so the head of it is the newest copy.
        // Shown above the rows so it is readable without scanning the list.
        const latest = document.getElementById("s-auto-backup-latest");
        if (latest) {
            if (items.length) {
                latest.textContent = window.ccI18n.t("settings.backup.autoLatest", {
                    when: autoBackupFriendlyName(items[0].name),
                });
                latest.hidden = false;
            } else {
                latest.hidden = true;
            }
        }
        wrap.replaceChildren();
        if (!items.length) {
            const empty = document.createElement("small");
            empty.style.color = "var(--text-lo)";
            empty.textContent = window.ccI18n.t("settings.backup.autoEmpty");
            wrap.appendChild(empty);
            return;
        }
        const restoreText = window.ccI18n.t("settings.backup.autoRestore");
        items.forEach((it) => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:10px;padding:4px 0;";
            const nm = document.createElement("span");
            nm.style.cssText =
                "font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--text-md);flex:1;";
            const kb = Math.max(1, Math.round((it.size || 0) / 1024));
            nm.textContent = `${autoBackupFriendlyName(it.name)}  ·  ${kb} KB`;
            row.append(nm);
            // Two snapshots from the same minute can differ in what they carry:
            // the .zip holds the custom alarm sounds, the .json does not. Say
            // which is which instead of leaving it to the extension.
            const carriesSounds = /\.zip$/i.test(it.name);
            const badge = document.createElement("span");
            badge.style.cssText =
                "font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.4px;" +
                "padding:1px 6px;border-radius:4px;white-space:nowrap;" +
                (carriesSounds
                    ? "color:var(--accent-a);border:1px solid var(--border-active);"
                    : "color:var(--text-lo);border:1px solid var(--border);");
            badge.textContent = window.ccI18n.t(
                carriesSounds ? "settings.backup.badgeZip" : "settings.backup.badgeJson",
            );
            const btn = document.createElement("button");
            btn.className = "s-abtn";
            btn.type = "button";
            btn.textContent = restoreText;
            btn.addEventListener("click", () => restoreAutoBackupEntry(it.name));
            row.append(badge, btn);
            wrap.appendChild(row);
        });
    }

    function restoreAutoBackupEntry(name) {
        openCustomConfirm({
            title: window.ccI18n.t("settings.backup.autoRestoreConfirmTitle"),
            icon: "rotate-ccw",
            msg: window.ccI18n.t("settings.backup.autoRestoreConfirmMsg"),
            okText: window.ccI18n.t("settings.backup.autoRestore"),
            onOk: async () => {
                try {
                    const result = await window.cc.restoreAutoBackup(name);
                    applySettings(result);
                    renderCalendar();
                    const st = document.getElementById("s-auto-backup-status");
                    if (st) st.textContent = window.ccI18n.t("settings.backup.autoRestored");
                    // The undo snapshot the backend took belongs in the list.
                    refreshAutoBackupList();
                } catch (err) {
                    console.error("Restore failed:", err);
                    openCustomConfirm({
                        title: window.ccI18n.t("settings.backup.importErrorTitle"),
                        icon: "alert",
                        msg: window.ccI18n.t("settings.backup.importErrorMsg"),
                        okText: "OK",
                        onOk: () => {},
                    });
                }
            },
        });
    }

    const sAutoBackup = document.getElementById("s-auto-backup");
    if (sAutoBackup) {
        sAutoBackup.addEventListener("change", (e) => {
            window.cc.saveSettings({ autoBackupEnabled: e.target.checked });
        });
    }
    document.querySelectorAll("#s-auto-backup-keep .s-fmt").forEach((b) => {
        b.addEventListener("click", () => {
            window.cc.saveSettings({ autoBackupKeep: parseInt(b.dataset.keep, 10) });
            document
                .querySelectorAll("#s-auto-backup-keep .s-fmt")
                .forEach((x) => x.classList.remove("on"));
            b.classList.add("on");
        });
    });
    const sAutoDirChoose = document.getElementById("s-auto-backup-dir-choose");
    if (sAutoDirChoose) {
        sAutoDirChoose.addEventListener("click", async () => {
            try {
                const dir = await window.cc.pickAutoBackupDir();
                if (dir) window.cc.saveSettings({ autoBackupDir: dir });
            } catch (err) {
                console.error("Pick backup folder failed:", err);
            }
        });
    }
    const sAutoDirReset = document.getElementById("s-auto-backup-dir-reset");
    if (sAutoDirReset) {
        sAutoDirReset.addEventListener("click", () => {
            window.cc.saveSettings({ autoBackupDir: null });
        });
    }
    const sAutoOpen = document.getElementById("s-auto-backup-open");
    if (sAutoOpen) {
        sAutoOpen.addEventListener("click", () => window.cc.openAutoBackupDir());
    }
    const sAutoNow = document.getElementById("s-auto-backup-now");
    if (sAutoNow) {
        sAutoNow.addEventListener("click", async () => {
            sAutoNow.disabled = true;
            try {
                await window.cc.autoBackupNow();
                const st = document.getElementById("s-auto-backup-status");
                if (st) st.textContent = window.ccI18n.t("settings.backup.autoCreated");
                refreshAutoBackupList();
            } catch (err) {
                console.error("Backup now failed:", err);
            } finally {
                sAutoNow.disabled = false;
            }
        });
    }

    const chimeMaster = document.getElementById("s-chimes-en");
    const voiceMaster = document.getElementById("s-voice-en");
    chimeMaster.addEventListener("change", () => {
        const enabled = chimeMaster.checked;
        if (enabled) {
            voiceMaster.checked = false;
            if (!document.querySelector('input[name="s-chime-interval"]:checked')) {
                document.getElementById("s-full-en").checked = true;
            }
        }
        updateChimeStatesUI();
        window.cc.saveSettings(enabled
            ? { hourlyChimesEnabled: true, voiceAnnouncer: { enabled: false } }
            : { hourlyChimesEnabled: false });
    });
    voiceMaster.addEventListener("change", () => {
        const enabled = voiceMaster.checked;
        if (enabled) chimeMaster.checked = false;
        updateChimeStatesUI();
        window.cc.saveSettings(enabled
            ? { voiceAnnouncer: { enabled: true }, hourlyChimesEnabled: false }
            : { voiceAnnouncer: { enabled: false } });
    });

    const chimeIntervals = {
        "s-full-en": "alarmFullHour",
        "s-half-en": "alarmHalfHour",
        "s-quart-en": "alarmQuarterHour"
    };
    for (const [id, setting] of Object.entries(chimeIntervals)) {
        document.getElementById(id).addEventListener("change", () => {
            const patch = Object.fromEntries(Object.values(chimeIntervals).map(key => [
                key, { enabled: key === setting }
            ]));
            updateChimeStatesUI();
            window.cc.saveSettings(patch);
        });
    }
    document
        .getElementById("s-half-snd")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({
                alarmHalfHour: { sound: e.target.value },
            }),
        );
    document
        .getElementById("s-full-snd")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({
                alarmFullHour: { sound: e.target.value },
            }),
        );
    document
        .getElementById("s-quart-snd")
        .addEventListener("change", (e) =>
            window.cc.saveSettings({
                alarmQuarterHour: { sound: e.target.value },
            }),
        );
    document
        .getElementById("s-half-test")
        .addEventListener("click", () => {
            const ah = cfg.alarmHalfHour || {};
            const vol = cfg.chimeVolume ?? cfg.alarmVolume ?? 0.75;
            if (ah.customPath) {
                window.audioEngine.playFile(ah.customPath, { loop: false, volume: vol });
            } else {
                window.audioEngine.chime(
                    document.getElementById("s-half-snd").value,
                    vol,
                );
            }
        });
    document
        .getElementById("s-full-test")
        .addEventListener("click", () => {
            const af = cfg.alarmFullHour || {};
            const vol = cfg.chimeVolume ?? cfg.alarmVolume ?? 0.75;
            if (af.customPath) {
                window.audioEngine.playFile(af.customPath, { loop: false, volume: vol });
            } else {
                window.audioEngine.chime(
                    document.getElementById("s-full-snd").value,
                    vol,
                );
            }
        });
    document
        .getElementById("s-quart-test")
        .addEventListener("click", () => {
            const aq = cfg.alarmQuarterHour || {};
            const vol = cfg.chimeVolume ?? cfg.alarmVolume ?? 0.75;
            if (aq.customPath) {
                window.audioEngine.playFile(aq.customPath, { loop: false, volume: vol });
            } else {
                window.audioEngine.chime(
                    document.getElementById("s-quart-snd").value,
                    vol,
                );
            }
        });
    document
        .getElementById("s-half-file")
        .addEventListener("click", async () => {
            const p = await window.cc.openFileDialog();
            if (p) {
                window.cc.saveSettings({
                    alarmHalfHour: { customPath: p },
                });
                showCustomFile("half", p);
            }
        });
    document
        .getElementById("s-full-file")
        .addEventListener("click", async () => {
            const p = await window.cc.openFileDialog();
            if (p) {
                window.cc.saveSettings({
                    alarmFullHour: { customPath: p },
                });
                showCustomFile("full", p);
            }
        });
    document
        .getElementById("s-quart-file")
        .addEventListener("click", async () => {
            const p = await window.cc.openFileDialog();
            if (p) {
                window.cc.saveSettings({
                    alarmQuarterHour: { customPath: p },
                });
                showCustomFile("quart", p);
            }
        });
    document
        .getElementById("s-half-fclr")
        .addEventListener("click", () => {
            window.cc.saveSettings({
                alarmHalfHour: { customPath: null },
            });
            showCustomFile("half", null);
        });
    document
        .getElementById("s-full-fclr")
        .addEventListener("click", () => {
            window.cc.saveSettings({
                alarmFullHour: { customPath: null },
            });
            showCustomFile("full", null);
        });
    document
        .getElementById("s-quart-fclr")
        .addEventListener("click", () => {
            window.cc.saveSettings({
                alarmQuarterHour: { customPath: null },
            });
            showCustomFile("quart", null);
        });

    // Alarm Schedule Restrictions
    document.getElementById("s-alarm-sched-en").addEventListener("change", (e) => {
        window.cc.saveSettings({ alarmScheduleEnabled: e.target.checked });
    });
    ['s-alarm-sched-start-h', 's-alarm-sched-start-m', 's-alarm-sched-start-ap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("change", () => {
                window.cc.saveSettings({ alarmScheduleStart: getAlarmSchedTime("start") });
            });
        }
    });
    ['s-alarm-sched-end-h', 's-alarm-sched-end-m', 's-alarm-sched-end-ap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("change", () => {
                window.cc.saveSettings({ alarmScheduleEnd: getAlarmSchedTime("end") });
            });
        }
    });

    const sVoiceAlarmRead = document.getElementById("s-voice-alarm-read");
    if (sVoiceAlarmRead) {
        sVoiceAlarmRead.addEventListener("change", (e) => {
            window.cc.saveSettings({ voiceAnnouncer: { readAlarms: e.target.checked } });
        });
    }

    const sVoiceInterval = document.getElementById("s-voice-interval");
    if (sVoiceInterval) {
        sVoiceInterval.addEventListener("change", (e) => {
            window.cc.saveSettings({ voiceAnnouncer: { interval: e.target.value } });
        });
    }

    const sVoiceSelect = document.getElementById("s-voice-select");
    if (sVoiceSelect) {
        sVoiceSelect.addEventListener("change", (e) => {
            const val = e.target.value;
            if (val === 'female' || val === 'male' || val === 'auto') {
                window.cc.saveSettings({ voiceAnnouncer: { voiceGender: val, voiceName: null } });
            } else {
                window.cc.saveSettings({ voiceAnnouncer: { voiceGender: 'custom', voiceName: val } });
            }
        });
    }

    const sVoiceStyle = document.getElementById("s-voice-style");
    if (sVoiceStyle) {
        sVoiceStyle.addEventListener("change", (e) => {
            window.cc.saveSettings({ voiceAnnouncer: { style: e.target.value } });
        });
    }

    const sVoiceChime = document.getElementById("s-voice-chime");
    if (sVoiceChime) {
        sVoiceChime.addEventListener("change", (e) => {
            window.cc.saveSettings({ voiceAnnouncer: { chimeBefore: e.target.checked } });
        });
    }

    const sVoiceQuietEn = document.getElementById("s-voice-quiet-en");
    if (sVoiceQuietEn) {
        sVoiceQuietEn.addEventListener("change", (e) => {
            const row = document.getElementById("s-voice-quiet-row");
            if (row) row.style.display = e.target.checked ? "" : "none";
            window.cc.saveSettings({ voiceAnnouncer: { quietHoursEnabled: e.target.checked } });
        });
    }

    ['s-voice-quiet-start-h', 's-voice-quiet-start-m', 's-voice-quiet-start-ap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("change", () => {
                window.cc.saveSettings({ voiceAnnouncer: { quietHoursStart: getVoiceQuietTime("start") } });
            });
        }
    });

    ['s-voice-quiet-end-h', 's-voice-quiet-end-m', 's-voice-quiet-end-ap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("change", () => {
                window.cc.saveSettings({ voiceAnnouncer: { quietHoursEnd: getVoiceQuietTime("end") } });
            });
        }
    });

    const sVoiceVol = document.getElementById("s-voice-vol");
    if (sVoiceVol) {
        sVoiceVol.addEventListener("input", (e) => {
            const num = document.getElementById("s-voice-vol-val");
            if (num) num.textContent = e.target.value + "%";
            clearTimeout(sDebounce.vvol);
            sDebounce.vvol = setTimeout(() => {
                window.cc.saveSettings({ voiceAnnouncer: { volume: e.target.value / 100 } });
            }, 300);
        });
    }

    const sVoiceTest = document.getElementById("s-voice-test");
    if (sVoiceTest) {
        sVoiceTest.addEventListener("click", () => {
            if (window.VoiceAnnouncer) {
                const now = new Date();
                const sel = document.getElementById("s-voice-select");
                const sty = document.getElementById("s-voice-style");
                const chm = document.getElementById("s-voice-chime");
                const vol = document.getElementById("s-voice-vol");
                const selVal = sel ? sel.value : 'auto';
                const isGender = selVal === 'female' || selVal === 'male' || selVal === 'auto';
                const testCfg = {
                    ...cfg,
                    voiceAnnouncer: {
                        ...(cfg.voiceAnnouncer || {}),
                        voiceGender: isGender ? selVal : 'custom',
                        voiceName: isGender ? null : selVal,
                        style: sty ? sty.value : 'natural',
                        chimeBefore: chm ? chm.checked : true,
                        volume: vol ? (parseInt(vol.value, 10) / 100) : 0.85
                    }
                };
                window.VoiceAnnouncer.announce(testCfg, now.getHours(), now.getMinutes(), { force: true });
            }
        });
    }

    const sVoiceRefreshBtn = document.getElementById("s-voice-refresh-btn");

    const sVoiceAddBtn = document.getElementById("s-voice-add-btn");
    if (sVoiceAddBtn) {
        sVoiceAddBtn.addEventListener("click", () => {
            if (sVoiceRefreshBtn) {
                sVoiceRefreshBtn.disabled = false;
            }
            if (window.cc && window.cc.openExternalUrl) {
                window.cc.openExternalUrl("ms-settings:speech");
            }
        });
    }
    if (sVoiceRefreshBtn) {
        sVoiceRefreshBtn.addEventListener("click", () => {
            const icon = sVoiceRefreshBtn.querySelector("[data-ico]");
            if (icon) icon.classList.add("is-spinning");
            setTimeout(() => {
                if (icon) icon.classList.remove("is-spinning");
            }, 600);
            if (window.VoiceAnnouncer && window.VoiceAnnouncer.reloadVoices) {
                window.VoiceAnnouncer.reloadVoices();
            }
            populateVoiceSelectOptions();
        });
    }

    if (window.VoiceAnnouncer && window.VoiceAnnouncer.onVoicesReady) {
        window.VoiceAnnouncer.onVoicesReady(() => {
            populateVoiceSelectOptions();
        });
    }

    // Volumes
    document.getElementById("s-avol")?.addEventListener("input", (e) => {
        document.getElementById("s-avol-val").textContent =
            e.target.value + "%";
        clearTimeout(sDebounce.av);
        sDebounce.av = setTimeout(
            () =>
                window.cc.saveSettings({
                    alarmVolume: e.target.value / 100,
                }),
            300,
        );
    });
    document.getElementById("s-cvol")?.addEventListener("input", (e) => {
        const valEl = document.getElementById("s-cvol-val");
        if (valEl) valEl.textContent = e.target.value + "%";
        clearTimeout(sDebounce.cv);
        sDebounce.cv = setTimeout(
            () =>
                window.cc.saveSettings({
                    chimeVolume: e.target.value / 100,
                }),
            300,
        );
    });

    // ══════════════════════════════════════════════════════════════
    // TITLE BAR BUTTONS
    // ══════════════════════════════════════════════════════════════
    // No dragging here on purpose: full mode always covers the work
    // area of its monitor (only minimize is allowed), and starting a
    // system caption drag would re-enable the native double-click
    // maximize/restore toggle, which let the window end up bigger
    // than the monitor on multi-DPI setups.
    const btnAot = document.getElementById("btn-aot");
    if (btnAot) {
        btnAot.addEventListener("click", async () => {
            const on = await window.cc.toggleAlwaysOnTop();
            btnAot.classList.toggle("on", on);
        });
    }
    // ── First-Close Confirmation Modal & Close Action ─────────
    const firstCloseOverlay = document.getElementById("first-close-overlay");
    const firstCloseModal = document.querySelector(".first-close-modal");
    const firstCloseRememberChk = document.getElementById("first-close-remember-chk");
    const btnFirstCloseQuit = document.getElementById("btn-first-close-quit");
    const btnFirstCloseTray = document.getElementById("btn-first-close-tray");
    const btnFirstCloseMini = document.getElementById("btn-first-close-mini");
    const btnFirstCloseCancel = document.getElementById("btn-first-close-cancel");

    function updateCloseButtonTooltip() {
        const btnClose = document.getElementById("btn-close");
        if (!btnClose) return;
        const action = (cfg && cfg.closeAction) || (cfg && cfg.closeToTray === true ? "tray" : (cfg && cfg.closeToTray === false ? "quit" : "ask"));
        let key = "closeBtn.ask";
        if (action === "tray") key = "closeBtn.tray";
        else if (action === "mini") key = "closeBtn.mini";
        else if (action === "quit") key = "closeBtn.quit";

        btnClose.setAttribute("data-i18n-attr", `data-tooltip:${key}, aria-label:${key}`);
        if (window.ccI18n && window.ccI18n.t) {
            const tipText = window.ccI18n.t(key);
            btnClose.setAttribute("data-tooltip", tipText);
            btnClose.setAttribute("aria-label", tipText);
        }
    }

    function updateChimeStatesUI() {
        const fEn = document.getElementById("s-full-en");
        const hEn = document.getElementById("s-half-en");
        const qEn = document.getElementById("s-quart-en");
        const vEn = document.getElementById("s-voice-en");

        const fCtrls = document.getElementById("s-full-ctrls");
        const hCtrls = document.getElementById("s-half-ctrls");
        const qCtrls = document.getElementById("s-quart-ctrls");
        const vSub = document.getElementById("s-voice-subcontrols");

        const chimesOff = !document.getElementById("s-chimes-en")?.checked;
        setHourlyControlsInactive(document.getElementById("s-chime-controls"), chimesOff);
        setHourlyControlsInactive(fCtrls, !fEn?.checked);
        setHourlyControlsInactive(hCtrls, !hEn?.checked);
        setHourlyControlsInactive(qCtrls, !qEn?.checked);
        setHourlyControlsInactive(vSub, !vEn?.checked);
    }

    function setHourlyControlsInactive(controls, inactive) {
        if (!controls) return;
        controls.inert = inactive;
        controls.classList.toggle("is-disabled-controls", inactive);
    }

    function openFirstCloseModal() {
        if (!firstCloseOverlay) return;
        if (firstCloseRememberChk) firstCloseRememberChk.checked = false;
        firstCloseOverlay.hidden = false;
        // Give the dialog a keyboard position without focusing a card: Space and
        // M stay global shortcuts here, and a focused button would swallow them
        // (Space activates the button, M is ignored by the key handler).
        requestAnimationFrame(() => {
            if (firstCloseModal) firstCloseModal.focus();
        });
    }

    function closeFirstCloseModal() {
        if (firstCloseOverlay) firstCloseOverlay.hidden = true;
    }

    function handleFirstCloseChoice(action) {
        closeFirstCloseModal();
        const remember = firstCloseRememberChk ? firstCloseRememberChk.checked : false;
        if (remember) {
            let closeToTray = null;
            if (action === "tray") closeToTray = true;
            else if (action === "quit") closeToTray = false;
            window.cc.saveSettings({ closeToTray, closeAction: action });
        }
        if (action === "mini") {
            window.cc.goMini();
        } else if (action === "tray") {
            window.cc.hideWindow("main");
        } else {
            quitFromMainWindow();
        }
        updateCloseButtonTooltip();
    }

    if (btnFirstCloseMini) {
        btnFirstCloseMini.addEventListener("click", () => handleFirstCloseChoice("mini"));
    }
    if (btnFirstCloseQuit) {
        btnFirstCloseQuit.addEventListener("click", () => handleFirstCloseChoice("quit"));
    }
    if (btnFirstCloseTray) {
        btnFirstCloseTray.addEventListener("click", () => handleFirstCloseChoice("tray"));
    }
    if (btnFirstCloseCancel) {
        btnFirstCloseCancel.addEventListener("click", closeFirstCloseModal);
    }
    if (firstCloseOverlay) {
        firstCloseOverlay.addEventListener("click", (e) => {
            if (e.target === firstCloseOverlay) {
                closeFirstCloseModal();
            }
        });
    }

    // ── Titlebar More Menu ────────────────────────────────────
    const tbarBtnMore = document.getElementById("tbar-btn-more");
    const tbarMoreMenu = document.getElementById("tbar-more-menu");
    const tbarHelpMenu = document.getElementById("tbar-help-menu");
    const tbarHelpBtn = tbarMoreMenu ? tbarMoreMenu.querySelector('[data-action="help"]') : null;
    let lastMenuPointerX = -1;
    let lastMenuPointerY = -1;
    let helpFlyoutTimer = null;

    function helpMenuItems() {
        return Array.from(tbarHelpMenu ? tbarHelpMenu.querySelectorAll(".tbar-more-item") : [])
            .filter(item => item.getClientRects().length > 0);
    }

    function focusHelpMenuItem(index) {
        const items = helpMenuItems();
        if (!items.length) return;
        const clamped = (index + items.length) % items.length;
        if (tbarHelpMenu) tbarHelpMenu.classList.add("keyboard-nav");
        items[clamped].focus();
    }

    function clearHelpFlyoutTimer() {
        if (helpFlyoutTimer) {
            clearTimeout(helpFlyoutTimer);
            helpFlyoutTimer = null;
        }
    }

    // Opens the Help flyout beside the Help row, aligned with it. It prefers
    // the right side and flips to the left when the row sits too close to the
    // right edge, then clamps the top inside the viewport.
    function openHelpFlyout(trigger, fromKeyboard = false) {
        if (!tbarHelpMenu || !trigger) return;
        clearHelpFlyoutTimer();
        const rect = trigger.getBoundingClientRect();
        const gap = 6;
        const margin = 8;
        // Measure the flyout while it is visible to size against it.
        const wasHidden = tbarHelpMenu.hidden;
        if (wasHidden) tbarHelpMenu.hidden = false;
        const width = tbarHelpMenu.offsetWidth;
        if (wasHidden) tbarHelpMenu.hidden = true;
        const spaceRight = window.innerWidth - rect.right - gap - margin;
        const spaceLeft = rect.left - gap - margin;
        let left;
        let flipped = false;
        if (spaceRight >= width) {
            left = rect.right + gap;
        } else if (spaceLeft >= width) {
            left = rect.left - gap - width;
            flipped = true;
        } else {
            flipped = spaceLeft > spaceRight;
            left = flipped ? margin : Math.max(margin, window.innerWidth - width - margin);
        }
        const top = Math.max(margin, Math.min(rect.top, window.innerHeight - margin));
        tbarHelpMenu.classList.toggle("is-flipped", flipped);
        tbarHelpMenu.style.left = `${left}px`;
        tbarHelpMenu.style.top = `${top}px`;
        tbarHelpMenu.style.maxHeight = `calc(100vh - ${top + margin}px)`;
        tbarHelpMenu.style.overflowY = "auto";
        tbarHelpMenu.hidden = false;
        if (tbarHelpBtn) tbarHelpBtn.setAttribute("aria-expanded", "true");
        if (fromKeyboard) {
            requestAnimationFrame(() => {
                if (tbarHelpMenu && !tbarHelpMenu.hidden) focusHelpMenuItem(0);
            });
        }
    }

    function closeHelpFlyout(refocus = false) {
        clearHelpFlyoutTimer();
        if (!tbarHelpMenu || tbarHelpMenu.hidden) return false;
        tbarHelpMenu.hidden = true;
        tbarHelpMenu.style.removeProperty("left");
        tbarHelpMenu.style.removeProperty("top");
        tbarHelpMenu.style.removeProperty("max-height");
        tbarHelpMenu.style.removeProperty("overflow-y");
        tbarHelpMenu.classList.remove("keyboard-nav");
        if (tbarHelpBtn) tbarHelpBtn.setAttribute("aria-expanded", "false");
        if (refocus && tbarHelpBtn) tbarHelpBtn.focus();
        return true;
    }

    function scheduleHelpFlyoutOpen(fromKeyboard = false) {
        clearHelpFlyoutTimer();
        helpFlyoutTimer = setTimeout(() => openHelpFlyout(tbarHelpBtn, fromKeyboard), 120);
    }

    function scheduleHelpFlyoutClose() {
        clearHelpFlyoutTimer();
        helpFlyoutTimer = setTimeout(() => closeHelpFlyout(false), 220);
    }

    function getMoreMenuItems() {
        return Array.from(tbarMoreMenu ? tbarMoreMenu.querySelectorAll(":scope > .tbar-more-item") : [])
            .filter(item => item.getClientRects().length > 0);
    }

    function focusMoreMenuItem(index) {
        const items = getMoreMenuItems();
        if (!items.length) return;
        const clamped = (index + items.length) % items.length;
        if (tbarMoreMenu) tbarMoreMenu.classList.add("keyboard-nav");
        items[clamped].focus();
    }

    function hideTbarMoreMenu(returnFocus = false) {
        if (!tbarMoreMenu || tbarMoreMenu.hidden) return;
        closeHelpFlyout(false);
        tbarMoreMenu.hidden = true;
        tbarMoreMenu.classList.remove("keyboard-nav");
        if (tbarBtnMore) {
            tbarBtnMore.setAttribute("aria-expanded", "false");
            tbarBtnMore.classList.remove("on");
            if (returnFocus) {
                tbarBtnMore.focus();
            }
        }
    }

    function setMoreMenuItemIcon(item, name) {
        const ico = item?.querySelector(".ico");
        if (!ico) return;
        ico.setAttribute("data-ico", name);
        ico.replaceChildren();
        if (window.ccIcons) window.ccIcons.replaceIcons(item);
    }

    // The More menu mirrors the Home view's side grips: its clock and
    // calendar items follow the current fullHideClock / fullHideCalendar
    // state, so labels and icons swap between hide and show.
    function refreshMoreMenuViewItems() {
        const pairs = [
            ["more-item-toggle-clock", cfg.fullHideClock === true, "tooltip.showClock", "tooltip.hideClock"],
            ["more-item-toggle-calendar", cfg.fullHideCalendar === true, "tooltip.showCalendar", "tooltip.hideCalendar"],
        ];
        for (const [id, hidden, showKey, hideKey] of pairs) {
            const item = document.getElementById(id);
            if (!item) continue;
            const key = hidden ? showKey : hideKey;
            const lbl = item.querySelector(".lbl");
            if (lbl) {
                lbl.setAttribute("data-i18n", key);
                lbl.textContent = window.ccI18n ? window.ccI18n.t(key) : key;
            }
            setMoreMenuItemIcon(item, hidden ? "eye" : "eye-off");
        }
    }

    function toggleTbarMoreMenu(fromKeyboard = false) {
        if (!tbarMoreMenu) return;
        const willShow = tbarMoreMenu.hidden;
        hideAllContextMenus();
        tbarMoreMenu.hidden = !willShow;
        if (tbarBtnMore) {
            tbarBtnMore.setAttribute("aria-expanded", String(willShow));
            tbarBtnMore.classList.toggle("on", willShow);
        }
        if (willShow) {
            refreshMoreMenuViewItems();
            if (fromKeyboard) {
                tbarMoreMenu.classList.add("keyboard-nav");
                lastMenuPointerX = -1;
                lastMenuPointerY = -1;
                // Focus the first item (Donate) so the user can immediately navigate with arrows and press Enter
                requestAnimationFrame(() => {
                    const first = tbarMoreMenu.querySelector(".tbar-more-item");
                    if (first) first.focus();
                });
            } else {
                tbarMoreMenu.classList.remove("keyboard-nav");
            }
        } else {
            closeHelpFlyout(false);
            tbarMoreMenu.classList.remove("keyboard-nav");
            if (fromKeyboard && tbarBtnMore) {
                tbarBtnMore.focus();
            }
        }
    }

    if (tbarBtnMore && tbarMoreMenu) {
        tbarBtnMore.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleTbarMoreMenu(false);
        });
        document.addEventListener("pointerdown", (e) => {
            if (!tbarMoreMenu || tbarMoreMenu.hidden) return;
            if (e.target.closest("#tbar-more-menu, #tbar-help-menu, #tbar-btn-more")) return;
            hideTbarMoreMenu(false);
        }, true);
        document.addEventListener("pointermove", (e) => {
            if (!tbarMoreMenu || tbarMoreMenu.hidden) return;
            // Only switch from keyboard mode if the pointer physically moved
            if (lastMenuPointerX >= 0 && lastMenuPointerY >= 0) {
                const dist = Math.hypot(e.clientX - lastMenuPointerX, e.clientY - lastMenuPointerY);
                if (dist > 3) {
                    tbarMoreMenu.classList.remove("keyboard-nav");
                }
            }
            lastMenuPointerX = e.clientX;
            lastMenuPointerY = e.clientY;
        }, true);

        if (tbarHelpBtn) {
            tbarHelpBtn.addEventListener("mouseenter", () => scheduleHelpFlyoutOpen(false));
            tbarHelpBtn.addEventListener("mouseleave", scheduleHelpFlyoutClose);
        }
        if (tbarHelpMenu) {
            tbarHelpMenu.addEventListener("mouseenter", clearHelpFlyoutTimer);
            tbarHelpMenu.addEventListener("mouseleave", scheduleHelpFlyoutClose);
            tbarHelpMenu.addEventListener("focusin", clearHelpFlyoutTimer);
            tbarHelpMenu.addEventListener("focusout", (e) => {
                if (tbarHelpMenu && !tbarHelpMenu.contains(e.relatedTarget)) scheduleHelpFlyoutClose();
            });
        }

        const allMoreItems = [
            ...tbarMoreMenu.querySelectorAll(".tbar-more-item"),
            ...(tbarHelpMenu ? tbarHelpMenu.querySelectorAll(".tbar-more-item") : []),
        ];
        allMoreItems.forEach((btn) => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const action = btn.dataset.action;
                if (action === "help") {
                    if (tbarHelpMenu && !tbarHelpMenu.hidden) {
                        closeHelpFlyout(false);
                    } else {
                        openHelpFlyout(btn, false);
                    }
                    return;
                }
                hideTbarMoreMenu(false);
                if (action === "shortcuts") {
                    openShortcutsSheet(tbarBtnMore);
                } else if (action === "github-star") {
                    void window.cc.starRepository().catch(console.error);
                } else if (action === "donate") {
                    window.cc.openExternalUrl("https://github.com/CyberGems/CyberClock#%EF%B8%8F-donate");
                } else if (action === "center_widgets") {
                    if (window.cc && window.cc.trayMenuAction) {
                        window.cc.trayMenuAction("center_widgets");
                    }
                } else if (action === "datetime_properties") {
                    if (window.cc && window.cc.openDatetimeProperties) {
                        window.cc.openDatetimeProperties();
                    }
                } else if (action === "expand_clock") {
                    openClockStage();
                } else if (action === "toggle_clock") {
                    setFullHide("fullHideClock", !(cfg.fullHideClock === true));
                } else if (action === "toggle_calendar") {
                    setFullHide("fullHideCalendar", !(cfg.fullHideCalendar === true));
                } else if (action === "docs") {
                    window.cc.openExternalUrl("https://github.com/CyberGems/CyberClock/wiki");
                } else if (action === "faq") {
                    window.cc.openExternalUrl("https://github.com/CyberGems/CyberClock/wiki/FAQ");
                } else if (action === "changelog") {
                    window.cc.openExternalUrl("https://github.com/CyberGems/CyberClock/blob/master/CHANGELOG.md");
                } else if (action === "report_issue") {
                    window.cc.openExternalUrl("https://github.com/CyberGems/CyberClock/issues");
                } else if (action === "pin_tray_icon") {
                    if (window.cc && window.cc.showTrayPinTip) {
                        window.cc.showTrayPinTip().catch((error) => console.error("showTrayPinTip failed:", error));
                    }
                } else if (action === "website") {
                    window.cc.openExternalUrl("https://cybergems.org");
                } else if (action === "check_updates") {
                    if (window.cc && window.cc.trayMenuAction) {
                        window.cc.trayMenuAction("check-updates");
                    }
                } else if (action === "about") {
                    window.cc.showAboutWindow();
                } else if (action === "exit") {
                    requestWindowClose();
                }
            });
        });
    }

    // ══════════════════════════════════════════════════════════════
    // KEYBOARD SHORTCUTS SHEET
    // ══════════════════════════════════════════════════════════════
    const shortcutsOverlay = document.getElementById("shortcuts-overlay");
    const shortcutsSearchInput = document.getElementById("shortcuts-search-input");
    const shortcutsSearchClear = document.getElementById("shortcuts-search-clear");
    const shortcutsGroupsEl = document.getElementById("shortcuts-groups");
    const shortcutsEmptyEl = document.getElementById("shortcuts-empty");
    let shortcutsReturnFocus = null;

    function shortcutsText(key) {
        return window.ccI18n ? window.ccI18n.t(key) : key;
    }

    function shortcutsModalIsOpen() {
        return !!(shortcutsOverlay && shortcutsOverlay.classList.contains("open"));
    }

    function buildShortcutsGroups() {
        const sheet = window.CCShortcutsSheet;
        if (!sheet) return [];
        const groups = sheet.SHORTCUTS_SHEET.map((group) => ({
            id: group.id,
            label: shortcutsText(group.labelKey),
            entries: group.entries.map((entry) => {
                const row = {
                    id: entry.id,
                    label: shortcutsText(entry.labelKey),
                    scope: entry.scopeKey ? shortcutsText(entry.scopeKey) : "",
                    hint: entry.hintKey ? shortcutsText(entry.hintKey) : "",
                    chords: Array.isArray(entry.chords) ? [...entry.chords] : [],
                    empty: "",
                };
                if (entry.dynamic === "hotkeyToggle") {
                    const chord = sheet.friendlyChord(cfg.hotkeyToggle || "");
                    row.chords = chord ? [chord] : [];
                    row.empty = chord ? "" : shortcutsText(sheet.DISABLED_KEY);
                }
                return row;
            }),
        }));
        return sheet.filterGroups(groups, shortcutsSearchInput ? shortcutsSearchInput.value : "");
    }

    function renderShortcutsSheet() {
        if (!shortcutsGroupsEl) return;
        const query = shortcutsSearchInput ? shortcutsSearchInput.value : "";
        if (shortcutsSearchClear) shortcutsSearchClear.hidden = !query;
        shortcutsGroupsEl.replaceChildren();
        const groups = buildShortcutsGroups();
        if (shortcutsEmptyEl) shortcutsEmptyEl.hidden = groups.length > 0;
        for (const group of groups) {
            const section = document.createElement("section");
            section.className = "shortcuts-group";
            section.setAttribute("aria-label", group.label);
            const heading = document.createElement("h3");
            heading.className = "shortcuts-group-title";
            heading.textContent = group.label;
            const list = document.createElement("dl");
            list.className = "shortcuts-list";
            for (const entry of group.entries) {
                const row = document.createElement("div");
                row.className = "shortcuts-row";
                row.dataset.shortcutId = entry.id;
                const dt = document.createElement("dt");
                const labelWrap = document.createElement("span");
                labelWrap.className = "shortcuts-label-wrap";
                const label = document.createElement("span");
                label.className = "shortcuts-label";
                label.textContent = entry.label;
                labelWrap.append(label);
                if (entry.scope) {
                    const scope = document.createElement("span");
                    scope.className = "shortcuts-scope";
                    scope.textContent = entry.scope;
                    labelWrap.append(scope);
                }
                dt.append(labelWrap);
                if (entry.hint) {
                    const hint = document.createElement("span");
                    hint.className = "shortcuts-hint";
                    hint.textContent = entry.hint;
                    dt.append(hint);
                }
                const dd = document.createElement("dd");
                dd.className = "shortcuts-chords";
                if (!entry.chords.length) {
                    const none = document.createElement("span");
                    none.className = "shortcuts-none";
                    none.textContent = entry.empty;
                    dd.append(none);
                } else {
                    entry.chords.forEach((chord, index) => {
                        if (index > 0) {
                            const or = document.createElement("span");
                            or.className = "shortcuts-or";
                            or.setAttribute("aria-hidden", "true");
                            or.textContent = "/";
                            dd.append(or);
                        }
                        const chordGroup = document.createElement("span");
                        chordGroup.className = "shortcuts-chord-group";
                        chord.split("+").forEach((part, partIndex) => {
                            if (partIndex > 0) {
                                const plus = document.createElement("span");
                                plus.className = "shortcuts-plus";
                                plus.setAttribute("aria-hidden", "true");
                                plus.textContent = "+";
                                chordGroup.append(plus);
                            }
                            const key = document.createElement("kbd");
                            key.className = "shortcuts-key";
                            key.textContent = part;
                            chordGroup.append(key);
                        });
                        dd.append(chordGroup);
                    });
                }
                row.append(dt, dd);
                list.append(row);
            }
            section.append(heading, list);
            shortcutsGroupsEl.append(section);
        }
        if (window.ccIcons) window.ccIcons.replaceIcons(shortcutsGroupsEl);
    }

    function openShortcutsSheet(returnFocus = null) {
        if (!shortcutsOverlay || !window.CCShortcutsSheet || shortcutsModalIsOpen()) return;
        // Never stack the sheet over another modal or the onboarding wizard.
        if (document.querySelector(
            "#onb-overlay:not([hidden]), #first-close-overlay:not([hidden]), #alarm-confirm-overlay:not([hidden]), .alarm-editor-overlay:not([hidden]), #note-overlay.open, .s-overlay.open, #confirm-overlay.open",
        )) return;
        let opener = returnFocus;
        const active = document.activeElement;
        const insideMenu = active instanceof HTMLElement
            && (active.closest?.(".ctx-menu") || (tbarMoreMenu && tbarMoreMenu.contains(active)));
        if (!opener && active instanceof HTMLElement && active !== document.body && active.isConnected && !insideMenu) {
            opener = active;
        }
        if (tbarMoreMenu && !tbarMoreMenu.hidden) hideTbarMoreMenu(false);
        hideAllContextMenus();
        ttHide();
        if (!opener || !opener.isConnected) opener = tbarBtnMore || document.getElementById("tbar-btn-more");
        shortcutsReturnFocus = opener && opener.isConnected ? opener : null;
        if (shortcutsSearchInput) shortcutsSearchInput.value = "";
        renderShortcutsSheet();
        shortcutsOverlay.inert = false;
        shortcutsOverlay.classList.add("open");
        requestAnimationFrame(() => {
            if (!shortcutsSearchInput) return;
            shortcutsSearchInput.focus();
            if (typeof shortcutsSearchInput.select === "function") shortcutsSearchInput.select();
        });
    }

    function closeShortcutsSheet() {
        if (!shortcutsOverlay || !shortcutsModalIsOpen()) return;
        shortcutsOverlay.classList.remove("open");
        shortcutsOverlay.inert = true;
        if (shortcutsSearchInput) shortcutsSearchInput.value = "";
        const returnFocus = shortcutsReturnFocus;
        shortcutsReturnFocus = null;
        let target = returnFocus;
        if (!target || !target.isConnected
            || (typeof target.getClientRects === "function" && target.getClientRects().length === 0)) {
            target = document.getElementById("tbar-btn-more");
        }
        if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
    }

    if (shortcutsOverlay) {
        document.getElementById("shortcuts-close")?.addEventListener("click", closeShortcutsSheet);
        document.getElementById("shortcuts-close-foot")?.addEventListener("click", closeShortcutsSheet);
        shortcutsOverlay.addEventListener("click", (e) => {
            if (e.target === shortcutsOverlay) closeShortcutsSheet();
        });
        shortcutsSearchInput?.addEventListener("input", renderShortcutsSheet);
        shortcutsSearchClear?.addEventListener("click", () => {
            if (!shortcutsSearchInput) return;
            shortcutsSearchInput.value = "";
            renderShortcutsSheet();
            shortcutsSearchInput.focus();
        });
        document.addEventListener("keydown", (e) => {
            if (!shortcutsModalIsOpen() || e.defaultPrevented || e.isComposing) return;
            if (e.key === "Escape") {
                if (e.target.closest?.("select:open")) return;
                e.preventDefault();
                e.stopPropagation();
                if (shortcutsSearchInput && shortcutsSearchInput.value) {
                    shortcutsSearchInput.value = "";
                    renderShortcutsSheet();
                    shortcutsSearchInput.focus();
                } else {
                    closeShortcutsSheet();
                }
                return;
            }
        });
        window.ccI18n?.onChange?.(() => {
            queueMicrotask(() => {
                if (shortcutsModalIsOpen()) renderShortcutsSheet();
            });
        });
    }

    window.addEventListener("keydown", (e) => {
        if (e.target.closest?.(":is(select:open)")) return;
        if (shortcutsModalIsOpen()) return;
        if (firstCloseOverlay && !firstCloseOverlay.hidden) {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeFirstCloseModal();
            } else if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                handleFirstCloseChoice("tray");
            } else if (e.key === "m" || e.key === "M" || e.code === "KeyM") {
                const tag = (e.target && e.target.tagName) || "";
                if (tag === "INPUT" || tag === "BUTTON") return;
                e.preventDefault();
                e.stopPropagation();
                handleFirstCloseChoice("mini");
            } else if (e.key === " " || e.code === "Space") {
                const tag = (e.target && e.target.tagName) || "";
                if (tag === "INPUT" || tag === "BUTTON") return;
                e.preventDefault();
                e.stopPropagation();
                handleFirstCloseChoice("quit");
            }
            return;
        }

        // ── Active Help Flyout Navigation ────────────────────────
        // The flyout owns the keyboard while it is open and focus is inside
        // it: arrows stay within it, ArrowLeft and Escape return to the
        // Help row, Enter and Space activate the focused row.
        if (tbarHelpMenu && !tbarHelpMenu.hidden) {
            const flyoutItems = helpMenuItems();
            const flyoutIndex = flyoutItems.indexOf(document.activeElement);
            if (flyoutIndex !== -1 || document.activeElement === tbarHelpBtn) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    closeHelpFlyout(true);
                    return;
                }
                if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    e.stopPropagation();
                    closeHelpFlyout(true);
                    return;
                }
                if (flyoutIndex !== -1) {
                    if (e.key === "ArrowDown") {
                        e.preventDefault();
                        e.stopPropagation();
                        focusHelpMenuItem(flyoutIndex + 1);
                        return;
                    }
                    if (e.key === "ArrowUp") {
                        e.preventDefault();
                        e.stopPropagation();
                        focusHelpMenuItem(flyoutIndex - 1);
                        return;
                    }
                    if (e.key === "Home") {
                        e.preventDefault();
                        e.stopPropagation();
                        focusHelpMenuItem(0);
                        return;
                    }
                    if (e.key === "End") {
                        e.preventDefault();
                        e.stopPropagation();
                        focusHelpMenuItem(flyoutItems.length - 1);
                        return;
                    }
                    if (e.key === "Tab") {
                        e.preventDefault();
                        e.stopPropagation();
                        const delta = e.shiftKey ? -1 : 1;
                        focusHelpMenuItem(flyoutIndex + delta);
                        return;
                    }
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        document.activeElement.click();
                        return;
                    }
                }
            }
        }

        // ── Active More Menu Navigation ──────────────────────────
        if (tbarMoreMenu && !tbarMoreMenu.hidden) {
            const items = getMoreMenuItems();
            const currentIndex = items.indexOf(document.activeElement);

            if (e.key === "ArrowRight" && document.activeElement === tbarHelpBtn) {
                e.preventDefault();
                e.stopPropagation();
                openHelpFlyout(tbarHelpBtn, true);
                return;
            }
            if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                const nextIdx = currentIndex === -1 ? 0 : currentIndex + 1;
                focusMoreMenuItem(nextIdx);
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                const prevIdx = currentIndex === -1 ? items.length - 1 : currentIndex - 1;
                focusMoreMenuItem(prevIdx);
                return;
            }
            if (e.key === "Home") {
                e.preventDefault();
                e.stopPropagation();
                focusMoreMenuItem(0);
                return;
            }
            if (e.key === "End") {
                e.preventDefault();
                e.stopPropagation();
                focusMoreMenuItem(items.length - 1);
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                hideTbarMoreMenu(true);
                return;
            }
            if (e.key === "Tab") {
                e.preventDefault();
                e.stopPropagation();
                const delta = e.shiftKey ? -1 : 1;
                const targetIdx = currentIndex === -1 ? (e.shiftKey ? items.length - 1 : 0) : currentIndex + delta;
                focusMoreMenuItem(targetIdx);
                return;
            }
            if (e.key === "Enter" || e.key === " ") {
                if (document.activeElement && document.activeElement.classList.contains("tbar-more-item")) {
                    e.preventDefault();
                    e.stopPropagation();
                    document.activeElement.click();
                    return;
                }
            }
        }

        // ── Titlebar Hotkeys (CyberNotes pattern) ─────────────────
        // 1. Alt+F4 -> Close / requestWindowClose()
        if (e.altKey && (e.key === "F4" || e.code === "F4")) {
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            // Alt+F4 is the close shortcut even when the X is configured to
            // minimize, hide to the tray or switch to mini mode.
            void quitFromMainWindow();
            return;
        }

        // 2. F1 -> About CyberClock
        if (e.key === "F1" || e.code === "F1") {
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            if (window.cc && window.cc.showAboutWindow) {
                window.cc.showAboutWindow();
            }
            return;
        }

        // 3. Ctrl+, -> Settings
        if (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === "," || e.code === "Comma")) {
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            const sOverlay = document.getElementById("s-overlay");
            if (sOverlay && sOverlay.classList.contains("open")) {
                closeSettings();
            } else {
                openSettings();
            }
            return;
        }

        // 4. Ctrl+/ -> Keyboard shortcuts sheet
        if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "/") {
            const tag = (e.target && e.target.tagName) || "";
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            openShortcutsSheet();
            return;
        }

        // 5. Alt+M -> More Menu
        if (e.altKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyM") {
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            // The menu paints inside .tbar (z 20) and can never surface
            // above the expanded clock stage, so don't open it blind.
            if (clockStageIsOpen()) return;
            toggleTbarMoreMenu(true /* fromKeyboard */);
            return;
        }

        // 6. Alt+C -> Switch to Mini Mode
        const isAltC = e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === "c" || e.key === "C" || e.code === "KeyC");
        if (isAltC) {
            const tag = (e.target && e.target.tagName) || "";
            if (tag === "INPUT" || tag === "TEXTAREA") return;
            e.preventDefault();
            e.stopPropagation();
            ttHide();
            window.cc.goMini();
            return;
        }
    });

    async function quitFromMainWindow() {
        while (pendingRelaxDisclosures.size || pendingPresetWrites || pendingPresetLoad) {
            await relaxSettingsSave;
        }
        if (window.cc && window.cc.closeWindow) window.cc.closeWindow();
        else window.close();
    }

    function requestWindowClose() {
        const action = (cfg && cfg.closeAction) || (cfg && cfg.closeToTray === true ? "tray" : (cfg && cfg.closeToTray === false ? "quit" : null));
        if (action === "mini") {
            window.cc.goMini();
        } else if (action === "tray") {
            window.cc.hideWindow("main");
        } else if (action === "quit") {
            quitFromMainWindow();
        } else {
            openFirstCloseModal();
        }
    }

    if (window.cc && window.cc.onCloseRequested) {
        window.cc.onCloseRequested(() => {
            requestWindowClose();
        });
    }

    const btnMin = document.getElementById("btn-minimize");
    if (btnMin) {
        btnMin.addEventListener("click", () => {
            ttHide();
            btnMin.blur();
            if (document.activeElement && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }
            if (window.cc && window.cc.minimizeWindow) {
                window.cc.minimizeWindow();
            }
        });
    }

    document
        .getElementById("btn-mini")
        .addEventListener("click", () => window.cc.goMini());
    document
        .getElementById("btn-close")
        .addEventListener("click", () => requestWindowClose());

    // ── Titlebar Brand (click -> About window) ────────────────
    const tbarBrand = document.getElementById("tbar-brand");
    if (tbarBrand) {
        tbarBrand.addEventListener("click", () => {
            if (window.cc && window.cc.showAboutWindow) {
                window.cc.showAboutWindow();
            }
        });
        tbarBrand.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                if (window.cc && window.cc.showAboutWindow) {
                    window.cc.showAboutWindow();
                }
            }
        });
    }

    // ── Titlebar Tooltip System with Hotkey Badges (CyberNotes pattern) ──
    const TT_SHOW_DELAY_MS = 250;
    const TT_VIEWPORT_MARGIN = 8;
    const TT_GAP = 8;
    let ttCard = null;
    let ttLabelEl = null;
    let ttKbdEl = null;
    let ttAnchor = null;
    let ttShowTimer = null;

    function ttTextFor(el) {
        let text = el.getAttribute("data-tooltip") || "";
        text = text.replace(/\s*\((?:Alt\+F4|Ctrl\+M|Alt\+N|Ctrl\+,|Alt\+M|F1)\)\s*/gi, "").trim();
        return text;
    }

    function ttSuppressedWhileOpen(el) {
        if (el.id === "tbar-btn-more") {
            const m = document.getElementById("tbar-more-menu");
            return !!(m && !m.hidden);
        }
        if (el.id === "tbar-btn-settings") {
            const ov = document.getElementById("s-overlay");
            return !!(ov && ov.classList.contains("open"));
        }
        return false;
    }

    function ttPositionCard() {
        if (!ttCard || !ttAnchor) return;
        const rect = ttAnchor.getBoundingClientRect();
        const card = ttCard.getBoundingClientRect();
        let left = rect.left + rect.width / 2 - card.width / 2;
        left = Math.max(TT_VIEWPORT_MARGIN, Math.min(left, window.innerWidth - card.width - TT_VIEWPORT_MARGIN));
        const top = rect.bottom + TT_GAP;
        const arrowX = Math.max(12, Math.min(rect.left + rect.width / 2 - left, card.width - 12));
        ttCard.style.left = `${Math.round(left)}px`;
        ttCard.style.top = `${Math.round(top)}px`;
        ttCard.style.setProperty("--tt-arrow-x", `${Math.round(arrowX)}px`);
    }

    function ttShow(el) {
        if (!el || ttSuppressedWhileOpen(el)) return;
        const text = ttTextFor(el);
        if (!text) return;
        if (!ttCard) {
            ttCard = document.createElement("div");
            ttCard.id = "titlebar-tooltip";
            ttCard.setAttribute("role", "tooltip");
            ttCard.hidden = true;
            ttLabelEl = document.createElement("span");
            ttLabelEl.className = "tt-label";
            ttKbdEl = document.createElement("kbd");
            ttKbdEl.className = "tooltip-shortcut-key";
            ttKbdEl.hidden = true;
            ttCard.append(ttLabelEl, ttKbdEl);
            document.body.appendChild(ttCard);
        }
        ttAnchor = el;
        // While the JS card is up, suppress this element's CSS suite
        // tooltip ([data-tooltip]::after): both fire on hover and, for
        // dir/align variants, they misalign into a visible double.
        el.setAttribute("data-tt-js", "");
        ttLabelEl.textContent = text;
        const kbd = el.dataset.tooltipKbd;
        ttKbdEl.textContent = kbd || "";
        ttKbdEl.hidden = !kbd;
        ttCard.hidden = false;
        ttPositionCard();
        requestAnimationFrame(() => {
            if (ttCard) ttCard.classList.add("is-visible");
        });
    }

    function ttHide() {
        clearTimeout(ttShowTimer);
        ttShowTimer = null;
        if (ttAnchor) ttAnchor.removeAttribute("data-tt-js");
        ttAnchor = null;
        if (ttCard) {
            ttCard.classList.remove("is-visible");
            ttCard.hidden = true;
        }
    }

    function ttBind(el, blurOnClick = true) {
        if (!el) return;
        el.addEventListener("mouseenter", () => {
            clearTimeout(ttShowTimer);
            ttShowTimer = setTimeout(() => ttShow(el), TT_SHOW_DELAY_MS);
        });
        el.addEventListener("mouseleave", ttHide);
        el.addEventListener("focus", () => {
            if (el.matches(":focus-visible")) {
                ttShow(el);
            }
        });
        el.addEventListener("blur", ttHide);
        el.addEventListener("click", () => {
            ttHide();
            if (blurOnClick) el.blur();
        });
    }

    ["wheel", "scroll"].forEach((type) => window.addEventListener(type, ttHide, true));
    window.addEventListener("blur", ttHide);
    window.addEventListener("focus", () => {
        ttHide();
        if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("wmbtn")) {
            document.activeElement.blur();
        }
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) ttHide();
    });

    ["tbar-brand", "tbar-mid", "tbar-btn-settings", "tbar-btn-more", "btn-minimize", "btn-mini", "btn-close", "expanded-clock-mini", "expanded-clock-back", "r-saved-mixes"].forEach((id) => {
        ttBind(document.getElementById(id));
    });
    document.querySelectorAll(".tcard-add").forEach(button => ttBind(button, false));
    ttBind(rFloatWrap, false);
    rFloatBtn.addEventListener("focus", () => {
        if (rFloatBtn.matches(":focus-visible")) ttShow(rFloatWrap);
    });
    rFloatBtn.addEventListener("blur", ttHide);

    // ══════════════════════════════════════════════════════════════
    // CUSTOM CONTEXT MENUS (Full Mode & Alarms)
    // ══════════════════════════════════════════════════════════════
    const fullCtxMenu = document.getElementById("full-ctx-menu");
    const alarmCtxMenu = document.getElementById("alarm-ctx-menu");
    let alarmCtxId = null;

    function positionCtxMenu(menuEl, x, y) {
        menuEl.style.display = "block";
        const menuWidth = menuEl.offsetWidth;
        const menuHeight = menuEl.offsetHeight;
        const posX = (x + menuWidth > window.innerWidth) ? Math.max(8, window.innerWidth - menuWidth - 8) : Math.max(8, x);
        const posY = (y + menuHeight > window.innerHeight) ? Math.max(8, window.innerHeight - menuHeight - 8) : Math.max(8, y);
        menuEl.style.left = `${posX}px`;
        menuEl.style.top = `${posY}px`;
    }

    let ctxReturnFocus = null;

    function showFullContextMenu(x, y) {
        hideAllContextMenus();
        if (!fullCtxMenu) return;
        ctxReturnFocus = document.activeElement;
        positionCtxMenu(fullCtxMenu, x, y);
        fullCtxMenu.querySelector(".ctx-item")?.focus();
    }

    function hideAllContextMenus() {
        if (fullCtxMenu) fullCtxMenu.style.display = "none";
        if (alarmCtxMenu) alarmCtxMenu.style.display = "none";
        alarmCtxId = null;
    }

    function showAlarmContextMenu(x, y, id) {
        hideAllContextMenus();
        if (!alarmCtxMenu) return;
        const index = (cfg.customAlarms || []).findIndex((alarm, i) => alarmIdFor(alarm, i) === id);
        const alarm = index >= 0 ? cfg.customAlarms[index] : null;
        if (!alarm) return;
        alarmCtxId = id;
        const toggleLabel = alarmCtxMenu.querySelector("#alarm-ctx-toggle .label");
        const toggleKey = alarm.enabled ? "alarms.card.disable" : "alarms.card.enable";
        if (toggleLabel) {
            toggleLabel.dataset.i18n = toggleKey;
            toggleLabel.textContent = alarmText(
                toggleKey,
                alarm.enabled ? "Disable alarm" : "Enable alarm",
            );
        }
        ctxReturnFocus = document.activeElement;
        positionCtxMenu(alarmCtxMenu, x, y);
        alarmCtxMenu.querySelector(".ctx-item")?.focus();
    }

    document.addEventListener("contextmenu", (e) => {
        if (e.target.closest(".ctx-menu")) {
            e.preventDefault();
            return;
        }
        const alarmCard = e.target.closest(".alarm-card");
        e.preventDefault();
        if (e.target.closest("#alarm-editor-overlay, .relax-mix-menu")) {
            hideAllContextMenus();
            return;
        }
        if (alarmCard?.dataset.alarmId) {
            showAlarmContextMenu(e.clientX, e.clientY, alarmCard.dataset.alarmId);
        } else if (clockStageIsOpen()) {
            // The stage covers the UI the full context menu targets;
            // right-click there should not summon a menu over the clock.
            hideAllContextMenus();
        } else {
            showFullContextMenu(e.clientX, e.clientY);
        }
    });

    // Keyboard opening: Shift+F10 or the Menu key opens the context menu for
    // the focused element, mirroring the right-click routing above. Editable
    // fields are handled earlier by the shared text context menu.
    document.addEventListener("keydown", (e) => {
        if (!window.ccContextMenuKey || !window.ccContextMenuKey.isContextMenuKey(e)) return;
        if (e.defaultPrevented) return;
        const active = document.activeElement;
        if (active?.closest?.(".ctx-menu")) return;
        if (active?.closest?.("#alarm-editor-overlay, .relax-mix-menu")) {
            hideAllContextMenus();
            return;
        }
        if (clockStageIsOpen()) return;
        if (active?.closest?.("input, textarea, [contenteditable]")) return;
        e.preventDefault();
        e.stopPropagation();
        const point = window.ccContextMenuKey.anchorPoint(active);
        const alarmCard = active?.closest?.(".alarm-card");
        if (alarmCard?.dataset.alarmId) {
            showAlarmContextMenu(point.x, point.y, alarmCard.dataset.alarmId);
        } else {
            showFullContextMenu(point.x, point.y);
        }
    });

    // Close context menu on outside click
    document.addEventListener("click", (e) => {
        if (!e.target.closest(".ctx-menu")) {
            hideAllContextMenus();
        }
    });

    // Context menu keys: Escape closes and returns focus to the trigger,
    // arrows/Home/End move between items, Tab closes and moves on.
    document.addEventListener("keydown", (e) => {
        const openMenu = [fullCtxMenu, alarmCtxMenu].find((m) => m && m.style.display === "block");
        if (e.key === "Escape") {
            hideAllContextMenus();
            if (openMenu) ctxReturnFocus?.focus?.();
            return;
        }
        if (!openMenu) return;
        const items = [...openMenu.querySelectorAll(".ctx-item")];
        const current = items.indexOf(document.activeElement);
        if (current < 0) return;
        const navAction = { ...ARROW_NAV_ACTIONS, Tab: "close" }[e.key];
        if (navAction === "close") {
            hideAllContextMenus();
            ctxReturnFocus?.focus?.();
            return;
        }
        if (navAction === undefined) return;
        e.preventDefault();
        const next = navAction === "first" ? 0
            : navAction === "last" ? items.length - 1
            : (current + navAction + items.length) % items.length;
        items[next].focus();
    });

    // Close context menu on blur (when clicking outside window)
    window.addEventListener("blur", () => {
        hideAllContextMenus();
    });

    // Wire context menu items
    document.getElementById("ctx-btn-mini").addEventListener("click", () => {
        hideAllContextMenus();
        window.cc.goMini();
    });
    document.getElementById("ctx-btn-home").addEventListener("click", () => {
        hideAllContextMenus();
        navigate("home");
    });
    document.getElementById("ctx-btn-timer").addEventListener("click", () => {
        hideAllContextMenus();
        navigate("timer");
    });
    document.getElementById("ctx-btn-stopwatch").addEventListener("click", () => {
        hideAllContextMenus();
        navigate("stopwatch");
    });
    document.getElementById("ctx-btn-relax").addEventListener("click", () => {
        hideAllContextMenus();
        navigate("relax");
    });
    document.getElementById("ctx-btn-dial-cycle")?.addEventListener("click", () => {
        hideAllContextMenus();
        cycleDialDesign(1);
    });
    document.getElementById("ctx-btn-settings").addEventListener("click", () => {
        hideAllContextMenus();
        openSettings();
    });
    document.getElementById("ctx-btn-close").addEventListener("click", () => {
        hideAllContextMenus();
        window.cc.hideWindow("main");
    });

    function alarmFromCtx() {
        const id = alarmCtxId;
        const index = (cfg.customAlarms || []).findIndex((alarm, i) => alarmIdFor(alarm, i) === id);
        const alarm = index >= 0 ? cfg.customAlarms[index] : null;
        return alarm ? { id, alarm } : null;
    }
    document.getElementById("alarm-ctx-edit")?.addEventListener("click", () => {
        const entry = alarmFromCtx();
        hideAllContextMenus();
        if (!entry) return;
        openAlarmEditor({ ...entry.alarm, id: entry.id }, { isExisting: true });
    });
    document.getElementById("alarm-ctx-clone")?.addEventListener("click", () => {
        const entry = alarmFromCtx();
        hideAllContextMenus();
        if (!entry) return;
        insertClonedAlarm({ ...entry.alarm, id: entry.id });
    });
    document.getElementById("alarm-ctx-toggle")?.addEventListener("click", () => {
        const entry = alarmFromCtx();
        hideAllContextMenus();
        if (!entry) return;
        updateAlarmById(entry.id, { enabled: !entry.alarm.enabled });
    });
    document.getElementById("alarm-ctx-delete")?.addEventListener("click", () => {
        const entry = alarmFromCtx();
        hideAllContextMenus();
        if (!entry) return;
        openAlarmConfirm(() => deleteAlarmById(entry.id));
    });

    // Wire text context menu actions
    // ═══════════════════════════════════════════════════════════
    // AUTO SCHEDULER (Backend Assisted)
    // ═══════════════════════════════════════════════════════════
    const ALL_TRACKS = ['night','forest','space','ocean','rain','fireplace'];
    let shuffleQueue = [];

    // Custom time selector (honours 12h/24h from settings; stores 24h "HH:MM")
    function buildSchedTimeOptions() {
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById('sched-time-h');
        const mSel = document.getElementById('sched-time-m');
        const apSel = document.getElementById('sched-time-ap');
        if (!hSel || !mSel || !apSel) return;
        hSel.innerHTML = '';
        const hStart = is12 ? 1 : 0, hEnd = is12 ? 12 : 23;
        for (let h = hStart; h <= hEnd; h++) {
            const o = document.createElement('option');
            o.value = String(h); o.textContent = pad(h);
            hSel.appendChild(o);
        }
        if (!mSel.options.length) {
            for (let m = 0; m <= 59; m++) {
                const o = document.createElement('option');
                o.value = String(m); o.textContent = pad(m);
                mSel.appendChild(o);
            }
        }
        apSel.style.display = is12 ? '' : 'none';
    }
    function setSchedTime(hhmm) {
        const [H, M] = (hhmm || '22:00').split(':').map(Number);
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById('sched-time-h');
        const mSel = document.getElementById('sched-time-m');
        const apSel = document.getElementById('sched-time-ap');
        if (!hSel) return;
        mSel.value = String(M);
        if (is12) {
            let h12 = H % 12; if (h12 === 0) h12 = 12;
            hSel.value = String(h12);
            apSel.value = H >= 12 ? 'PM' : 'AM';
        } else {
            hSel.value = String(H);
        }
    }
    function getSchedTime() {
        const is12 = cfg.clockFormat === '12h';
        const hSel = document.getElementById('sched-time-h');
        const mSel = document.getElementById('sched-time-m');
        const apSel = document.getElementById('sched-time-ap');
        let H = parseInt(hSel.value, 10);
        const M = parseInt(mSel.value, 10);
        if (is12) {
            if (apSel.value === 'AM') { if (H === 12) H = 0; }
            else { if (H !== 12) H += 12; }
        }
        return pad(H) + ':' + pad(M);
    }
    function fmtSchedDisplay(H, M) {
        if (cfg.clockFormat === '12h') {
            const ap = H >= 12 ? 'PM' : 'AM';
            let h12 = H % 12; if (h12 === 0) h12 = 12;
            return `${pad(h12)}:${pad(M)} ${ap}`;
        }
        return `${pad(H)}:${pad(M)}`;
    }

    function applySchedUI(s) {
        setRelaxSchedulerExpanded(pendingRelaxDisclosures.get("relaxSchedulerExpanded")?.expanded ?? (s.relaxSchedulerExpanded === true));
        const sched = s.relaxScheduler || {};
        document.getElementById('sched-enable').checked = !!sched.enabled;
        buildSchedTimeOptions();
        setSchedTime(sched.time || '22:00');
        document.getElementById('sched-repeat').value = String(sched.repeat !== undefined ? sched.repeat : 60);
        document.getElementById('sched-track').value = sched.track || 'random-one';
        document.getElementById('sched-duration').value = String(sched.duration !== undefined ? sched.duration : 15);
        updateSchedStatus(sched);
    }
    function getSchedTrack(trackOverride) {
        const sched = cfg.relaxScheduler || {};
        const t = trackOverride || sched.track || 'random-one';
        if (t === 'random-one') return ALL_TRACKS[Math.floor(Math.random() * ALL_TRACKS.length)];
        if (t === 'shuffle-all') {
            if (shuffleQueue.length === 0) shuffleQueue = [...ALL_TRACKS].sort(() => Math.random() - 0.5);
            return shuffleQueue.shift();
        }
        return t;
    }
    function updateSchedStatus(sched) {
        const statusEl = document.getElementById('sched-status');
        const nextEl = document.getElementById('sched-next');
        const t = (key, vars) => window.ccI18n.t(key, vars);
        if (!sched || !sched.enabled) {
            if (statusEl) { statusEl.textContent = t("relax.schedOff"); statusEl.classList.remove('on'); }
            if (nextEl) nextEl.textContent = t("relax.schedOffNext");
            updateRelaxSchedLine(sched);
            return;
        }
        if (statusEl) { statusEl.textContent = t("relax.schedOn"); statusEl.classList.add('on'); }

        // Next run: the backend's loop re-fires every `repeat` minutes
        // from the first firing at `time`, so mirror that math here.
        const [h, m] = (sched.time || '22:00').split(':').map(Number);
        const repeat = sched.repeat !== undefined ? sched.repeat : 60;
        const now = new Date();
        let next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
        if (repeat > 0) {
            // Recurring: roll forward from the start time by full repeat
            // intervals until we're strictly past "now".
            while (next <= now) {
                next = new Date(next.getTime() + repeat * 60000);
            }
        } else if (next <= now) {
            next.setDate(next.getDate() + 1);
        }
        if (nextEl) {
            nextEl.textContent = t("relax.schedNextRun", {
                time: fmtSchedDisplay(next.getHours(), next.getMinutes()),
            });
        }
        updateRelaxSchedLine(sched, next);
    }

    // Compact status line on the Relax view: "Next: 22:00 · Rain · 15m".
    // The scheduler's controls live in the Relax view's collapsible
    // panel; the collapsed header carries the next-run summary.
    function updateRelaxSchedLine(sched, next) {
        const lineEl = document.getElementById('r-sched-line');
        const hdrEl = document.getElementById('r-sched-toggle');
        if (hdrEl) hdrEl.classList.toggle("on", !!(sched && sched.enabled));
        if (!lineEl) return;
        if (!sched || !sched.enabled) {
            lineEl.textContent = "";
            lineEl.style.display = "none";
            return;
        }
        const t = (key, vars) => window.ccI18n.t(key, vars);
        const durKey = `relax.duration.${sched.duration}m`;
        let duration;
        if (sched.duration === 0) duration = t("relax.duration.stopped");
        else if (sched.duration === 60) duration = t("relax.duration.1h");
        else duration = t(durKey);
        const trackLabel = sched.track === 'random-one' ? t("relax.track.randomOne")
            : sched.track === 'shuffle-all' ? t("relax.track.shuffleAll")
            : t(`relax.track.${sched.track}`);
        const when = next
            ? fmtSchedDisplay(next.getHours(), next.getMinutes())
            : (sched.time || '22:00');
        lineEl.style.display = "";
        lineEl.textContent = t("relax.schedStatus", {
            time: when, track: trackLabel, duration,
        });
    }

    // Scheduler event listeners
    const schedToggle = document.getElementById('r-sched-toggle');
    const schedPanel = document.getElementById('r-sched');
    const schedBody = document.getElementById('r-sched-body');
    function setRelaxSchedulerExpanded(expanded) {
        schedBody.hidden = !expanded;
        schedPanel.classList.toggle("open", expanded);
        schedToggle.setAttribute("aria-expanded", String(expanded));
    }
    schedToggle.addEventListener('click', () => {
        const expanded = schedBody.hidden;
        setRelaxSchedulerExpanded(expanded);
        saveRelaxDisclosure("relaxSchedulerExpanded", expanded);
    });
    document.getElementById('sched-enable').addEventListener('change', (e) => {
        window.cc.saveSettings({
            relaxScheduler: { ...cfg.relaxScheduler, enabled: e.target.checked }
        });
    });
    ['sched-time-h', 'sched-time-m', 'sched-time-ap'].forEach((id) => {
        document.getElementById(id).addEventListener('change', () => {
            window.cc.saveSettings({
                relaxScheduler: { ...cfg.relaxScheduler, time: getSchedTime() }
            });
        });
    });
    document.getElementById('sched-repeat').addEventListener('change', (e) => {
        window.cc.saveSettings({
            relaxScheduler: { ...cfg.relaxScheduler, repeat: parseInt(e.target.value) }
        });
    });
    document.getElementById('sched-track').addEventListener('change', (e) => {
        window.cc.saveSettings({
            relaxScheduler: { ...cfg.relaxScheduler, track: e.target.value }
        });
    });
    document.getElementById('sched-duration').addEventListener('change', (e) => {
        window.cc.saveSettings({
            relaxScheduler: { ...cfg.relaxScheduler, duration: parseInt(e.target.value) }
        });
    });

    window.ccI18n.onChange(() => {
        // setLang notifies before the caller re-applies the catalog to the DOM;
        // refresh the search index after that pass so it indexes the new labels.
        queueMicrotask(() => settingsSearch.refresh());
        updateDialDesignUI(cfg.clockDesign || 1);
        renderUpdateNotice();
        // Views built by script do not re-render on their own: the alarm
        // overview writes its own labels, and the greeting and calendar
        // headers follow the active language.
        renderAlarmsView();
        if (typeof updateGreeting === "function") updateGreeting();
        if (typeof renderDashboard === "function") renderDashboard();
        if (typeof renderCalendar === "function" && typeof calYear === "number") renderCalendar();
        if (typeof updateDigital === "function") updateDigital();
    });

    // ══════════════════════════════════════════════════════════════
    // IPC
    // ══════════════════════════════════════════════════════════════
    updateElement("action").addEventListener("click", handleUpdateNoticeAction);
    updateElement("skip").addEventListener("click", skipCurrentUpdate);
    updateElement("release").addEventListener("click", openCurrentRelease);
    for (const control of ["close", "later"]) {
        updateElement(control).addEventListener("click", () => {
            void runUpdateAction(dismissUpdateNotice, "dismissError");
        });
    }
    updateElement("cancel").addEventListener("click", () => {
        if (updateStatus?.state === "downloading") {
            void runUpdateAction(() => window.cc.cancelUpdateDownload(updateStatus.version), "cancelError");
        }
    });
    updateElement().addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (updateStatus) void runUpdateAction(dismissUpdateNotice, "dismissError");
    });
    if (window.cc && window.cc.onUpdateStatus) {
        let receivedStatus = false;
        window.cc.onUpdateStatus(payload => {
            receivedStatus = true;
            handleUpdateStatus(payload);
        }).then(async () => {
            const savedStatus = await window.cc.getUpdateStatus();
            if (!receivedStatus && savedStatus) handleUpdateStatus(savedStatus);
        }).catch(console.error);
    }

    const mainInitialized = window.cc.onInit(async (s) => {
        applySettings(s);
        if (!onboardingOpenedOnBoot && s && s.onboardingDone === false) {
            onboardingOpenedOnBoot = true;
            openOnboarding();
        }
        let isActive = s && s.windowMode === "full";
        if (window.cc && window.cc.getActiveWindow) {
            try {
                const activeWin = await window.cc.getActiveWindow();
                if (activeWin && activeWin !== "none") {
                    isActive = activeWin === "main";
                }
            } catch (e) {
                console.error("getActiveWindow failed:", e);
            }
        }
        setMainActive(isActive);
        syncDigitalClock();
        calNotes = s.calendarNotes || {};
        const now = new Date();
        calYear = now.getFullYear();
        calMonth = now.getMonth();
        renderCalendar();
        requestAnimationFrame(() => {
            if (isMainActive()) {
                setupClock();
                syncHomeClock();
                if (typeof drawClock === "function" && curView === "home") {
                    drawClock();
                }
            } else {
                stopClockAnim();
            }
        });
        // Clicking the analog clock opens Settings on Appearance with the
        // clock-name field focused and selected, ready to type.
        const clockCanvas = document.getElementById("clock-canvas");
        if (clockCanvas) {
            clockCanvas.style.cursor = "pointer";
            clockCanvas.addEventListener("click", () =>
                openSettings("display", "#s-clock-name"),
            );
        }
        window.addEventListener("resize", () => {
            stopClockAnim();
            setupClock();
            syncHomeClock();
        });
        // Dynamically adjust clock canvas whenever the clock panel resizes (debounced to keep CSS animations silky smooth)
        const clockPanelEl = document.querySelector(".clock-panel");
        if (clockPanelEl && typeof ResizeObserver !== "undefined") {
            let prevW = 0, prevH = 0;
            let resizeTimer = null;
            const ro = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const w = Math.floor(entry.contentRect.width);
                    const h = Math.floor(entry.contentRect.height);
                    if (w !== prevW || h !== prevH) {
                        prevW = w;
                        prevH = h;
                        if (resizeTimer) clearTimeout(resizeTimer);
                        resizeTimer = setTimeout(() => {
                            setupClock();
                        }, 460);
                    }
                }
            });
            ro.observe(clockPanelEl);
        }

        // Auto-reveal bottom navigation bar when cursor approaches the bottom in solo-clock mode
        document.addEventListener("mousemove", (e) => {
            if (document.body.classList.contains("home-no-calendar")) {
                const nearBottom = e.clientY >= window.innerHeight - 80;
                const nav = document.querySelector(".floating-nav");
                if (nav) {
                    nav.classList.toggle("nav-revealed", nearBottom);
                    nav.inert = !nearBottom;
                }
            }
        });
    });

    window.cc.onSettingsUpdated((s) => {
        applySettings(s);
        // Keep calendar notes in sync if changed elsewhere.
        let notesChanged = false;
        if (s.calendarNotes) {
            if (
                JSON.stringify(s.calendarNotes) !==
                JSON.stringify(calNotes)
            ) {
                calNotes = s.calendarNotes;
                notesChanged = true;
            }
        }
        if (typeof calYear === "number") {
            // Full re-render when notes changed; otherwise just refresh
            // the dashboard so agenda/stats follow a language switch.
            if (notesChanged) renderCalendar();
            else renderDashboard();
        }
        const overlay = document.getElementById("s-overlay");
        if (overlay && overlay.classList.contains("open")) {
            loadScreensList();
        }
    });

    const miniMenuActionReady = window.cc.onMiniMenuAction((action) => {
        if (action === "settings") {
            openSettings();
        } else if (action === "keyboard-shortcuts") {
            const settingsOverlay = document.getElementById("s-overlay");
            if (settingsOverlay && settingsOverlay.classList.contains("open")) closeSettings();
            openShortcutsSheet();
        } else if (action.startsWith("open-note:")) {
            const dateStr = action.split(":")[1];
            const [y, m, d] = dateStr.split("-").map(Number);
            const m0 = m - 1;
            
            navigate("home");
            calYear = y;
            calMonth = m0;
            selDate = dateStr;
            renderCalendar();
            openNoteModal(y, m0, d);
        } else if (action === "new-alarm") {
            navigate("alarms");
            openAlarmEditor();
        } else if (VIEW_ORDER.includes(action)) {
            navigate(action);
        }
    });

    if (window.cc.onAlarmSnoozed) {
        window.cc.onAlarmSnoozed((p) => {
            if (!p || !p.alarmId || !p.until) return;
            snoozedAlarmUntil.set(p.alarmId, Number(p.until));
            if (alarmNoticeAlarm?.alarmId === p.alarmId) hideAlarmNotice();
            renderAlarmsView();
        });
    }

    if (window.cc.onAlarmDismissed) {
        window.cc.onAlarmDismissed((p) => {
            if (p?.alarmId && alarmNoticeAlarm?.alarmId === p.alarmId) hideAlarmNotice();
        });
    }

    // Voice for ringing alarms: the per-alarm choice wins ("on"/"off"),
    // otherwise the read-aloud toggle in the voice settings section.
    // Quiet hours never apply: the spoken line is part of the alarm.
    function speakAlarmIfEnabled(p) {
        if (!window.VoiceAnnouncer || !p) return;
        const mode = p.voiceRead || "default";
        const want = mode === "on"
            ? true
            : mode === "off"
                ? false
                : !!(cfg.voiceAnnouncer && cfg.voiceAnnouncer.readAlarms);
        if (!want) return;
        window.VoiceAnnouncer.announceAlarm(cfg, p);
    }

    let receivedAlarm = false;
    const alarmReady = window.cc.onAlarmChime((p) => {
        if (p.type === "custom") {
            receivedAlarm = true;
            ttHide();
            showAlarmNotice(p);
            if (!p.silent && window.audioEngine?.playAlarmAlert) window.audioEngine.playAlarmAlert(p);
            if (!p.silent) speakAlarmIfEnabled(p);
            return;
        }
        const vol = p.volume != null ? p.volume : (cfg.chimeVolume ?? cfg.alarmVolume ?? 0.75);
        if (!window.audioEngine.muted && !p.audioMuted) {
            if (p.customPath) window.audioEngine.playFile(p.customPath, { loop: false, volume: vol });
            else window.audioEngine.chime(p.sound || "chime-digital", vol);
        }
    });

    const voiceReady = window.cc.onVoiceAnnounceTime?.((p) => {
        if (window.VoiceAnnouncer) {
            window.VoiceAnnouncer.announce(cfg, p.hour, p.minute, { occurrence: p.occurrence });
        }
    });

    const relaxTriggerReady = window.cc.onRelaxTrigger((p) => {
        const track = getSchedTrack(p.track);
        // Scheduled sessions always start from silence (not blended with
        // whatever might still be fading out) and at the configured volume.
        window.audioEngine.clearLayers();
        rPaused = false;
        selectRelaxAutoStop(Number(p.duration) || 0);
        rClearAutoStop();
        preSelectRelaxTrack(track);
        rPlayTrack();
    });

    const idleCheckReady = window.cc.onMainIdleCheck(ticket => {
        relaxSettingsSave.then(() => {
            // Local timers and draft edits must survive Mini Mode.
            const hasPendingWork = window.audioEngine.isPlaying || tRunning || tAcc > 0 || tGetInputSecs() > 0
                || swRunning || swElapsed > 0
                || document.querySelector(".note-overlay.open, .s-overlay.open, .shortcuts-overlay.open, .alarm-editor-overlay.open, #t-done.vis");
            if (!hasPendingWork) return window.cc.releaseIdleMain(ticket);
        }).catch(console.error);
    });

    Promise.all([mainInitialized, relaxControlReady, relaxTriggerReady, miniMenuActionReady,
        alarmReady, voiceReady, idleCheckReady]).then(async () => {
        await window.cc.mainReady();
        const activeAlarm = await window.cc.getActiveAlarm();
        if (!receivedAlarm && activeAlarm) showAlarmNotice(activeAlarm);
    }).catch(console.error);

