(function () {
    "use strict";

    const tipEl = document.getElementById("mini-tip");
    let currentPayload = null;
    let tipDesign = "1";
    let isEditingNote = false;

    function isoNow() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    // Clickable divs become keyboard-operable: focusable, announced as
    // buttons, and activated with Enter/Space through their click handler.
    function makeKeyboardActivatable(el) {
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                el.click();
            }
        });
        return el;
    }

    function renderTip(data) {
        if (!data || !tipEl) return;
        currentPayload = data;
        tipDesign = data.design || "1";
        tipEl.dataset.design = tipDesign;

        if (data.placement) document.body.dataset.placement = data.placement;
        if (window.CCTint && data.theme) window.CCTint.apply(data.theme);
        window.CCTint?.applyUiScale?.(data.uiScale);
        if (window.ccI18n && data.language) window.ccI18n.setLang(data.language);
        window.cc?.setWindowTitle?.("windowTitle.miniTip");

        const t = (key, vars) => (window.ccI18n ? window.ccI18n.t(key, vars) : key);
        tipEl.replaceChildren();

        // 1. Alarm notice (if active)
        if (data.alarm) {
            const alarmBlock = document.createElement("div");
            alarmBlock.className = "mini-tip-alarm";
            alarmBlock.addEventListener("click", (e) => e.stopPropagation());

            const alarmTitle = document.createElement("div");
            alarmTitle.className = "mini-tip-alarm-title";
            const iconSpan = document.createElement("span");
            iconSpan.setAttribute("data-ico", data.alarm.icon || "bell");
            alarmTitle.appendChild(iconSpan);
            const labelSpan = document.createElement("span");
            labelSpan.textContent = window.ccI18n?.displayAlarmLabel
                ? window.ccI18n.displayAlarmLabel(data.alarm.label)
                : (data.alarm.label || t("alarms.notice.title"));
            alarmTitle.appendChild(labelSpan);
            if (window.ccIcons) window.ccIcons.replaceIcons(alarmTitle);

            const alarmMsg = document.createElement("div");
            alarmMsg.className = "mini-tip-alarm-msg";
            alarmMsg.textContent = data.alarm.message || t("alarms.notice.now");

            const alarmActions = document.createElement("div");
            alarmActions.className = "mini-tip-alarm-actions";

            if (data.alarm.alarmId) {
                const snoozeMinutes = Number(data.alarm.snoozeMinutes) || 10;
                // Snooze duration is chosen at ring time; the alarm's
                // stored value only preselects it.
                const wrap = document.createElement("div");
                wrap.className = "mini-tip-snooze";
                const minsSel = document.createElement("select");
                minsSel.className = "mini-tip-snooze-select";
                minsSel.setAttribute("aria-label", t("alarms.editor.snooze"));
                const groups = [
                    { max: 59, label: t("alarms.snooze.groupMinutes") },
                    { max: Infinity, label: t("alarms.snooze.groupHours") },
                ];
                groups.forEach((group) => {
                    const optgroup = document.createElement("optgroup");
                    optgroup.label = group.label;
                    [3, 5, 10, 15, 20, 30, 45, 60, 120, 180, 240, 360, 480, 720]
                        .filter((n) => n <= group.max && n > (group.max === 59 ? 0 : 59))
                        .forEach((n) => {
                            const option = document.createElement("option");
                            option.value = String(n);
                            option.textContent = n < 60 ? `${n} min` : `${n / 60} h`;
                            if (n === snoozeMinutes) option.selected = true;
                            optgroup.appendChild(option);
                        });
                    minsSel.appendChild(optgroup);
                });
                wrap.appendChild(minsSel);
                const snoozeBtn = document.createElement("button");
                snoozeBtn.type = "button";
                snoozeBtn.className = "mini-tip-alarm-btn mini-tip-snooze-btn";
                snoozeBtn.setAttribute("data-ico", "snooze");
                snoozeBtn.setAttribute("aria-label", t("alarms.notice.snooze"));
                snoozeBtn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    if (window.cc?.snoozeAlarm) {
                        try {
                            await window.cc.snoozeAlarm(data.alarm.alarmId, Number(minsSel.value) || snoozeMinutes);
                        } catch (err) {
                            console.error(err);
                        }
                    }
                    if (window.cc?.hideMiniTip) window.cc.hideMiniTip();
                });
                wrap.appendChild(snoozeBtn);
                alarmActions.appendChild(wrap);
                if (window.ccIcons) window.ccIcons.replaceIcons(wrap);
            }

            const dismissBtn = document.createElement("button");
            dismissBtn.type = "button";
            dismissBtn.className = "mini-tip-alarm-btn";
            dismissBtn.textContent = t("alarms.notice.dismiss");
            dismissBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                if (window.cc?.dismissAlarm && data.alarm.alarmId) {
                    try {
                        await window.cc.dismissAlarm(data.alarm.alarmId);
                    } catch (err) {
                        console.error(err);
                    }
                }
                if (window.cc?.hideMiniTip) window.cc.hideMiniTip();
            });
            alarmActions.appendChild(dismissBtn);

            alarmBlock.appendChild(alarmTitle);
            alarmBlock.appendChild(alarmMsg);
            alarmBlock.appendChild(alarmActions);
            tipEl.appendChild(alarmBlock);
            tipEl.appendChild(document.createElement("div")).className = "mini-tip-divider";
        }

        // 2. Update notice (if active)
        if (data.updateVersion) {
            const updBlock = document.createElement("div");
            updBlock.className = "mini-tip-update";
            updBlock.addEventListener("click", (e) => e.stopPropagation());

            const updHeader = document.createElement("div");
            updHeader.className = "mini-tip-update-header";
            const updTitle = document.createElement("span");
            updTitle.className = "mini-tip-update-title";
            updTitle.textContent = "CyberClock";
            const updVer = document.createElement("span");
            updVer.className = "mini-tip-update-ver";
            updVer.textContent = `v${data.updateVersion}`;
            updHeader.appendChild(updTitle);
            updHeader.appendChild(updVer);
            updBlock.appendChild(updHeader);

            const updActions = document.createElement("div");
            updActions.className = "mini-tip-update-actions";

            const btnOpen = document.createElement("button");
            btnOpen.type = "button";
            btnOpen.className = "mini-tip-update-btn primary";
            btnOpen.textContent = t("mini.update.view");
            btnOpen.addEventListener("click", (e) => {
                e.stopPropagation();
                window.cc?.openUpdateNotice().catch(console.error);
            });

            updActions.appendChild(btnOpen);
            updBlock.appendChild(updActions);
            tipEl.appendChild(updBlock);
            tipEl.appendChild(document.createElement("div")).className = "mini-tip-divider";
        }

        // 3. Date header (clicking opens the full calendar)
        const dateDiv = makeKeyboardActivatable(document.createElement("div"));
        dateDiv.className = "mini-tip-date";
        dateDiv.textContent = data.dateStr || "";
        dateDiv.addEventListener("click", (e) => {
            e.stopPropagation();
            const todayKey = isoNow();
            if (window.cc?.goFull) window.cc.goFull();
            if (window.cc?.menuAction) window.cc.menuAction("open-note:" + todayKey);
            if (window.cc?.hideMiniTip) window.cc.hideMiniTip();
        });
        tipEl.appendChild(dateDiv);
        tipEl.appendChild(document.createElement("div")).className = "mini-tip-divider";

        // 4. Clock drift block (if significant)
        if (data.driftMs != null && Math.abs(data.driftMs) > 60000) {
            const abs = Math.abs(data.driftMs);
            const driftTxt = abs < 60000 ? (abs / 1000).toFixed(1) + " s"
                : abs < 3600000 ? Math.round(abs / 60000) + " min"
                : abs < 86400000 ? Math.round(abs / 3600000) + " h"
                : Math.round(abs / 86400000) + " d";
            const sign = data.driftMs >= 0 ? "+" : "-";

            const driftBlock = document.createElement("div");
            driftBlock.className = "mini-tip-drift-block";

            const driftHead = document.createElement("div");
            driftHead.className = "mini-tip-drift-head";
            driftHead.textContent = `⚠️ ${t("mini.tip.clockDriftTitle")}`;
            driftBlock.appendChild(driftHead);

            const driftMsg = document.createElement("div");
            driftMsg.className = "mini-tip-drift-msg";
            driftMsg.textContent = t("mini.tip.clockDriftMsg", { drift: sign + driftTxt });
            driftBlock.appendChild(driftMsg);

            const syncBtn = document.createElement("button");
            syncBtn.type = "button";
            syncBtn.className = "mini-tip-sync-btn";
            syncBtn.textContent = t("mini.tip.syncNow");
            syncBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                syncBtn.disabled = true;
                syncBtn.textContent = t("settings.general.timeSyncing");
                try {
                    await window.cc?.syncSystemClock();
                    if (window.cc?.hideMiniTip) window.cc.hideMiniTip();
                } catch (err) {
                    console.error(err);
                    syncBtn.textContent = t("settings.general.timeSyncError");
                }
            });
            driftBlock.appendChild(syncBtn);
            tipEl.appendChild(driftBlock);
            tipEl.appendChild(document.createElement("div")).className = "mini-tip-divider";
        }

        // 5. Note, inline editor, or empty note button
        if (isEditingNote) {
            const editorDiv = document.createElement("div");
            editorDiv.className = "mini-tip-editor";
            editorDiv.addEventListener("click", (e) => e.stopPropagation());

            const textarea = document.createElement("textarea");
            textarea.className = "mini-tip-textarea";
            textarea.rows = 2;
            textarea.maxLength = 300;
            textarea.placeholder = t("mini.tip.placeholder");
            textarea.value = data.note || "";

            const actionsDiv = document.createElement("div");
            actionsDiv.className = "mini-tip-edit-actions";

            const saveBtn = document.createElement("button");
            saveBtn.type = "button";
            saveBtn.className = "mini-tip-edit-btn save";
            saveBtn.textContent = `✓ ${t("mini.tip.save")}`;

            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "mini-tip-edit-btn cancel";
            cancelBtn.textContent = `✕ ${t("mini.tip.cancel")}`;

            const updateSaveState = () => {
                saveBtn.disabled = textarea.value.trim().length === 0;
            };

            const doSave = async () => {
                if (saveBtn.disabled) return;
                const text = textarea.value.trim();
                await saveNote(text);
            };

            const doCancel = () => {
                isEditingNote = false;
                renderTip(currentPayload);
            };

            saveBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                await doSave();
            });

            cancelBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                doCancel();
            });

            textarea.addEventListener("input", updateSaveState);
            updateSaveState();

            actionsDiv.appendChild(saveBtn);
            actionsDiv.appendChild(cancelBtn);

            if (data.note) {
                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.className = "mini-tip-edit-btn delete";
                delBtn.textContent = "🗑️";
                delBtn.setAttribute("data-tooltip", t("mini.tip.delete"));
                delBtn.setAttribute("aria-label", t("mini.tip.delete"));
                delBtn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    await saveNote("");
                });
                actionsDiv.appendChild(delBtn);
            }

            textarea.addEventListener("keydown", (e) => {
                e.stopPropagation();
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!saveBtn.disabled) doSave();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    doCancel();
                }
            });

            editorDiv.appendChild(textarea);
            editorDiv.appendChild(actionsDiv);
            tipEl.appendChild(editorDiv);

            setTimeout(() => {
                textarea.focus();
                textarea.setSelectionRange(textarea.value.length, textarea.value.length);
            }, 30);
        } else {
            if (data.note) {
                const noteDiv = makeKeyboardActivatable(document.createElement("div"));
                noteDiv.className = "mini-tip-note";
                noteDiv.textContent = `📝 ${data.note.split("\n")[0].trim()}`;
                noteDiv.addEventListener("click", (e) => {
                    e.stopPropagation();
                    isEditingNote = true;
                    renderTip(currentPayload);
                });
                tipEl.appendChild(noteDiv);
            } else {
                const emptyDiv = makeKeyboardActivatable(document.createElement("div"));
                emptyDiv.className = "mini-tip-note empty";
                emptyDiv.textContent = `🌸 ${t("mini.tip.noNotes")}`;
                emptyDiv.addEventListener("click", (e) => {
                    e.stopPropagation();
                    isEditingNote = true;
                    renderTip(currentPayload);
                });
                tipEl.appendChild(emptyDiv);

                const btnDiv = makeKeyboardActivatable(document.createElement("div"));
                btnDiv.className = "mini-tip-action-btn";
                btnDiv.textContent = t("mini.tip.createNote");
                btnDiv.addEventListener("click", (e) => {
                    e.stopPropagation();
                    isEditingNote = true;
                    renderTip(currentPayload);
                });
                tipEl.appendChild(btnDiv);
            }
        }

        // 6. Upcoming events stat
        //
        // The count is wrapped in <b>, so the sentence is built from the plural
        // family instead of splitting a rendered string: the form that matches
        // `upcoming` is selected through Intl.PluralRules, then the number is
        // replaced by a placeholder that is split apart for the <b> node. This
        // keeps word order free per language (the count is not always first).
        const upcoming = data.upcoming || 0;
        const statDiv = document.createElement("div");
        statDiv.className = "mini-tip-stat";
        if (upcoming > 1) {
            const form = t("mini.tip.nUpcoming", { count: upcoming, n: "\u0000" });
            const parts = String(form).split("\u0000");
            statDiv.appendChild(document.createTextNode(parts[0] || ""));
            const countEl = document.createElement("b");
            countEl.textContent = String(upcoming);
            statDiv.appendChild(countEl);
            statDiv.appendChild(document.createTextNode(parts.slice(1).join("\u0000") || ""));
        } else if (upcoming === 1) {
            // The singular form already spells the number ("1 upcoming event"),
            // so it is rendered as plain text, matching the previous layout.
            statDiv.textContent = t("mini.tip.nUpcoming", { count: 1 });
        } else {
            statDiv.textContent = t("mini.tip.scheduleClear");
        }
        tipEl.appendChild(statDiv);

        // Measure while hidden, before the backend shows the window.
        const rect = tipEl.getBoundingClientRect();
        window.cc?.miniTipReady?.(Math.ceil(rect.width + 32), Math.ceil(rect.height + 28));
    }

    async function saveNote(text) {
        const todayKey = isoNow();
        const hadNote = !!(currentPayload && currentPayload.note);
        try {
            const settings = await window.cc?.getSettings();
            const calNotes = Object.assign({}, settings?.calendarNotes || {});
            if (text) {
                calNotes[todayKey] = text;
            } else {
                delete calNotes[todayKey];
            }
            await window.cc?.saveSettings({ calendarNotes: calNotes });
            if (currentPayload) {
                currentPayload.note = text;
                if (text && !hadNote) {
                    currentPayload.upcoming = (currentPayload.upcoming || 0) + 1;
                } else if (!text && hadNote) {
                    currentPayload.upcoming = Math.max(0, (currentPayload.upcoming || 1) - 1);
                }
            }
        } catch (err) {
            console.error("Failed to save note inline:", err);
        }
        isEditingNote = false;
        renderTip(currentPayload);
    }

    // Click on tip card: open inline note editor if not already editing
    tipEl.addEventListener("click", () => {
        if (isEditingNote) return;
        isEditingNote = true;
        renderTip(currentPayload);
    });

    // Hover lifecycle
    document.body.addEventListener("mouseenter", () => {
        if (window.cc?.setMiniTipHovered) window.cc.setMiniTipHovered(true);
    });

    document.body.addEventListener("mouseleave", () => {
        if (isEditingNote) return;
        if (window.cc?.setMiniTipHovered) window.cc.setMiniTipHovered(false);
        if (window.cc?.scheduleHideMiniTip) window.cc.scheduleHideMiniTip();
    });

    window.addEventListener("blur", () => {
        if (isEditingNote) {
            isEditingNote = false;
            renderTip(currentPayload);
        }
        if (window.cc?.setMiniTipHovered) window.cc.setMiniTipHovered(false);
        if (window.cc?.hideMiniTip) window.cc.hideMiniTip();
    });

    // Listen for placement changes (above vs below clock)
    if (window.cc?.onTipPlacement) {
        window.cc.onTipPlacement((p) => {
            if (p && p.placement) {
                document.body.dataset.placement = p.placement;
            }
        });
    }

    // Listen for data payload
    const tipPayloadSubscription = window.cc?.onTipPayload?.((data) => {
        currentPayload = data;
        if (!isEditingNote || data.alarm) {
            if (data.alarm) isEditingNote = false;
            renderTip(data);
        }
    }) ?? Promise.resolve();

    function defaultPayload() {
        const now = new Date();
        const locale = window.ccI18n ? window.ccI18n.intlLocale() : undefined;
        let dateStr = now.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        dateStr = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);
        return {
            dateStr,
            note: "",
            upcoming: 0,
            design: "1",
            theme: "cyan",
            language: lang,
            placement: document.body.dataset.placement || "below"
        };
    }

    // Subscribe before querying so the first open works whichever side
    // finishes initialization first.
    tipPayloadSubscription.then(async () => {
        const data = await window.cc?.getMiniTipPayload?.();
        if (data && !currentPayload) renderTip(data);
        else if (!currentPayload && !window.__TAURI__) renderTip(defaultPayload());
    }).catch(console.error);

    // Also query initial placement
    if (window.cc?.getMiniTipPlacement) {
        window.cc.getMiniTipPlacement().then((p) => {
            if (p) document.body.dataset.placement = p;
        }).catch(() => {});
    }
})();
