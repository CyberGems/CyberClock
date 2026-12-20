/**
 * CyberClock — Keyboard shortcuts sheet data.
 *
 * One source for the in-app shortcuts sheet: every entry names the catalog
 * keys of its label, scope and hint, and lists the chords its real handler
 * accepts. The static keyboard inventory test pins each group and entry to
 * the source that dispatches it, so a new chord in this table without a
 * handler (or the reverse) fails the guard.
 */
(function (root) {
    "use strict";

    const SHORTCUTS_SHEET = [
        {
            id: "global",
            labelKey: "shortcuts.groupGlobal",
            entries: [
                {
                    id: "toggleClock",
                    labelKey: "settings.general.hotkey",
                    scopeKey: "shortcuts.scopeGlobal",
                    hintKey: "shortcuts.hintHotkey",
                    dynamic: "hotkeyToggle",
                    chords: [],
                },
            ],
        },
        {
            id: "main",
            labelKey: "shortcuts.groupMain",
            entries: [
                { id: "openSheet", labelKey: "shortcuts.itemOpenSheet", chords: ["Ctrl+/"] },
                { id: "about", labelKey: "shortcuts.itemAbout", chords: ["F1"] },
                { id: "settings", labelKey: "shortcuts.itemSettings", chords: ["Ctrl+,"] },
                { id: "moreMenu", labelKey: "shortcuts.itemMoreMenu", chords: ["Alt+M"] },
                { id: "miniMode", labelKey: "tooltip.switchToMini", chords: ["Alt+C"] },
                { id: "closeApp", labelKey: "shortcuts.itemCloseApp", chords: ["Alt+F4"] },
                { id: "minimize", labelKey: "common.minimize", chords: ["Win+↓"] },
                { id: "activateControl", labelKey: "shortcuts.itemActivateControl", chords: ["Enter", "Space"] },
            ],
        },
        {
            id: "settings",
            labelKey: "shortcuts.groupSettings",
            entries: [
                { id: "focusSearch", labelKey: "shortcuts.itemFocusSearch", chords: ["Ctrl+F"] },
                { id: "searchResults", labelKey: "shortcuts.itemSearchResults", chords: ["↑", "↓"] },
                { id: "openFirstResult", labelKey: "shortcuts.itemOpenFirstResult", chords: ["Enter"] },
                { id: "settingsTabs", labelKey: "shortcuts.itemSettingsTabs", chords: ["←", "→", "↑", "↓"] },
                { id: "settingsTabEnds", labelKey: "shortcuts.itemSettingsTabEnds", chords: ["Home", "End"] },
                { id: "settingsClose", labelKey: "shortcuts.itemSettingsEsc", chords: ["Esc"] },
                { id: "recorderClear", labelKey: "shortcuts.itemRecorderClear", chords: ["Backspace", "Delete"] },
                { id: "recorderCancel", labelKey: "shortcuts.itemRecorderCancel", chords: ["Esc"] },
            ],
        },
        {
            id: "menus",
            labelKey: "shortcuts.groupMenus",
            entries: [
                { id: "contextMenu", labelKey: "shortcuts.itemContextMenu", chords: ["Shift+F10", "Menu"] },
                { id: "menuMove", labelKey: "shortcuts.itemMenuMove", chords: ["↑", "↓"] },
                { id: "menuEnds", labelKey: "shortcuts.itemMenuEnds", chords: ["Home", "End"] },
                { id: "menuCycle", labelKey: "shortcuts.itemMenuCycle", chords: ["Tab", "Shift+Tab"] },
                { id: "menuActivate", labelKey: "shortcuts.itemMenuActivate", chords: ["Enter", "Space"] },
                { id: "menuClose", labelKey: "shortcuts.itemMenuClose", chords: ["Esc"] },
            ],
        },
        {
            id: "calendar",
            labelKey: "shortcuts.groupCalendar",
            entries: [
                { id: "calendarMove", labelKey: "shortcuts.itemCalendarMove", chords: ["←", "→", "↑", "↓"] },
                { id: "calendarOpen", labelKey: "shortcuts.itemCalendarOpen", chords: ["Enter", "Space"] },
                { id: "noteSave", labelKey: "shortcuts.itemNoteSave", chords: ["Enter"] },
                { id: "noteNewline", labelKey: "shortcuts.itemNoteNewline", chords: ["Shift+Enter"] },
                { id: "editorClose", labelKey: "shortcuts.itemEditorClose", chords: ["Esc"] },
                { id: "dialogConfirm", labelKey: "shortcuts.itemDialogConfirm", chords: ["Enter"] },
            ],
        },
        {
            id: "closePrompt",
            labelKey: "shortcuts.groupClosePrompt",
            entries: [
                { id: "closePromptTray", labelKey: "closeModal.minimize", chords: ["Enter"] },
                { id: "closePromptMini", labelKey: "tooltip.switchToMini", chords: ["M"] },
                { id: "closePromptQuit", labelKey: "tray.exit", chords: ["Space"] },
                { id: "closePromptCancel", labelKey: "shortcuts.itemCloseCancel", chords: ["Esc"] },
            ],
        },
        {
            id: "relax",
            labelKey: "shortcuts.groupRelax",
            entries: [
                { id: "relaxToggle", labelKey: "shortcuts.itemRelaxToggle", chords: ["Space"] },
                { id: "relaxTrack", labelKey: "shortcuts.itemRelaxTrack", chords: ["Ctrl+Enter"] },
            ],
        },
        {
            id: "widgets",
            labelKey: "shortcuts.groupWidgets",
            entries: [
                { id: "floatTimerToggle", labelKey: "shortcuts.itemFloatTimerToggle", chords: ["Space"] },
                { id: "floatTimerReset", labelKey: "shortcuts.itemFloatTimerReset", chords: ["R"] },
                { id: "widgetClose", labelKey: "shortcuts.itemWidgetClose", chords: ["Esc"] },
                { id: "analogDesign", labelKey: "shortcuts.itemAnalogDesign", chords: ["←", "→", "↑", "↓"] },
                { id: "floatCalendarNav", labelKey: "shortcuts.itemFloatCalendarNav", chords: ["←", "→", "↑", "↓"] },
                { id: "floatCalendarToday", labelKey: "shortcuts.itemFloatCalendarToday", chords: ["Home"] },
            ],
        },
        {
            id: "trayMini",
            labelKey: "shortcuts.groupTrayMini",
            entries: [
                { id: "trayMove", labelKey: "shortcuts.itemTrayMove", chords: ["↑", "↓"] },
                { id: "trayFlyout", labelKey: "shortcuts.itemTrayFlyout", chords: ["←", "→"] },
                { id: "trayClose", labelKey: "shortcuts.itemTrayClose", chords: ["Esc"] },
                { id: "miniTabs", labelKey: "shortcuts.itemMiniTabs", chords: ["←", "→", "↑", "↓", "Home", "End"] },
                { id: "miniClose", labelKey: "shortcuts.itemMiniClose", chords: ["Esc"] },
            ],
        },
    ];

    const NO_RESULTS_KEY = "shortcuts.noResults";
    const DISABLED_KEY = "settings.general.hotkeyOff";

    /** Accent- and case-insensitive text used for search matching. */
    function normalize(value) {
        return String(value || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/\s+/g, " ")
            .trim();
    }

    /** Canonical hotkey ("Alt+Shift+KeyC") to its display form ("Alt+Shift+C"). */
    function friendlyChord(canonical) {
        if (!canonical) return "";
        return String(canonical)
            .split("+")
            .map((part) => part.replace(/^Key/, "").replace(/^Digit/, ""))
            .join("+");
    }

    function entryMatches(entry, query) {
        const terms = normalize(query).split(" ").filter(Boolean);
        if (!terms.length) return true;
        const haystack = normalize(
            [entry.label, entry.scope, entry.hint, entry.empty, (entry.chords || []).join(" ")].join(" "),
        );
        return terms.every((term) => haystack.includes(term));
    }

    /** Filter already-localized groups without mutating the input. */
    function filterGroups(groups, query) {
        return groups
            .map((group) => ({
                ...group,
                entries: (group.entries || []).filter((entry) => entryMatches(entry, query)),
            }))
            .filter((group) => group.entries.length > 0);
    }

    root.CCShortcutsSheet = {
        SHORTCUTS_SHEET,
        NO_RESULTS_KEY,
        DISABLED_KEY,
        normalize,
        friendlyChord,
        entryMatches,
        filterGroups,
    };
})(typeof window !== "undefined" ? window : globalThis);
