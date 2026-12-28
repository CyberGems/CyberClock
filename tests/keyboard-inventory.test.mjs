// Static keyboard inventory guard (suite Keyboard Everywhere, layer 1).
// Pins the documented local shortcuts to their dispatch sites, scans for
// same-line two-modifier local chords (reserved for system-wide hotkeys),
// and enumerates the global hotkey registration wiring. Runtime behaviour
// is covered by scripts/e2e-keyboard.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const appJs = read('src/main/app.js');
const calJs = read('src/float/cal.js');
const miniMenuJs = read('src/mini/menu.js');
const miniJs = read('src/mini/mini.js');
const floatJs = read('src/float/float.js');
const analogJs = read('src/float/analog.js');
const relaxJs = read('src/float/relax.js');
const trayJs = read('src/tray/tray.js');
const settingsSearch = read('src/shared/settings-search.js');
const textMenuJs = read('src/shared/text-context-menu.js');
const contextMenuKeyJs = read('src/shared/context-menu-key.js');
const libRs = read('src-tauri/src/lib.rs');

const INVENTORY = [
  { chord: 'Alt+F4', scope: 'main window quit', source: appJs, anchors: ['e.key === "F4" || e.code === "F4"', 'quitFromMainWindow()'] },
  { chord: 'F1', scope: 'show About', source: appJs, anchors: ['e.key === "F1" || e.code === "F1"', 'window.cc.showAboutWindow()'] },
  { chord: 'Ctrl+,', scope: 'toggle Settings', source: appJs, anchors: ['e.key === "," || e.code === "Comma"', 'openSettings()', 'closeSettings()'] },
  { chord: 'Alt+M', scope: 'open More menu', source: appJs, anchors: ['e.code === "KeyM"', 'toggleTbarMoreMenu(true /* fromKeyboard */)'] },
  { chord: 'Alt+C', scope: 'switch to Mini Mode', source: appJs, anchors: ['const isAltC = e.altKey', 'window.cc.goMini()'] },
  { chord: 'Ctrl+F', scope: 'focus settings search', source: appJs, anchors: ['event.key.toLowerCase() === "f"', 'settingsSearch.focus()'] },
  { chord: 'Ctrl+F', scope: 'focus settings search (search module)', source: settingsSearch, anchors: ['event.key.toLowerCase() === "f"', 'focus()'] },
  { chord: 'Escape', scope: 'close Settings', source: appJs, anchors: ['if (!overlay.classList.contains("open")', 'closeSettings()'] },
  { chord: 'Tab trap', scope: 'Settings focus trap (CK-KB-002)', source: appJs, anchors: ['if (e.key !== "Tab" || e.defaultPrevented || e.isComposing) return;', 'if (!active || !overlay.contains(active))', '(e.shiftKey ? last : first).focus();'] },
  { chord: 'Escape (layered)', scope: 'clear settings query first', source: settingsSearch, anchors: ['event.key === "Escape" && input.value', 'reset(); focus()'] },
  { chord: 'Focus restore', scope: 'Settings close returns focus to opener (CK-KB-001)', source: appJs, anchors: ['settingsReturnFocus = active;', 'if (returnFocus && returnFocus.isConnected) returnFocus.focus();'] },
  { chord: 'Arrows/Home/End', scope: 'settings tablist navigation', source: appJs, anchors: ['const ARROW_NAV_ACTIONS', 'group.buttons[next].focus()'] },
  { chord: 'Arrows', scope: 'settings search result navigation', source: settingsSearch, anchors: ['buttons[next].focus()'] },
  { chord: 'Arrows/Home/End', scope: 'More menu navigation', source: appJs, anchors: ['function focusMenuItemByPanel(panel, index)', 'focusMenuItemByPanel(activePanel, currentIndex + 1)', 'focusMenuItemByPanel(activePanel, items.length - 1)'] },
  { chord: 'ArrowRight', scope: 'open Help flyout from Help row', source: appJs, anchors: ['if (e.key === "ArrowRight" && document.activeElement === tbarHelpBtn)', 'openHelpFlyout(tbarHelpBtn, true)'] },
  { chord: 'ArrowLeft', scope: 'close Help flyout with focus return', source: appJs, anchors: ['if (activePanel === "help" && e.key === "ArrowLeft")', 'closeHelpFlyout(true)'] },
  { chord: 'Escape', scope: 'close More menu with focus return', source: appJs, anchors: ['hideTbarMoreMenu(true)'] },
  { chord: 'Enter', scope: 'open floating calendar from main', source: appJs, anchors: ['document.getElementById("cal-float-btn")', 'window.cc.spawnFloat("cal")'] },
  { chord: 'Arrows', scope: 'floating calendar grid navigation', source: calJs, anchors: ['const CAL_GRID_NAV', 'cells[next].focus()'] },
  { chord: 'Escape', scope: 'close floating calendar (non-destructive guard)', source: calJs, anchors: ['} else if (e.key === "Escape") {'] },
  { chord: 'Arrows/Home/End', scope: 'mini menu tablist navigation', source: miniMenuJs, anchors: ['const MINI_TAB_NAV', 'tabs[next].focus();'] },
  { chord: 'Arrows/Home/End', scope: 'mini menu row navigation', source: miniMenuJs, anchors: ['const MENU_ROW_NAV', 'rows[next].focus();'] },
  { chord: 'Focus restore', scope: 'mini menu Escape returns focus to caller', source: miniMenuJs, anchors: ['focusFirstMenuControl()', 'window.cc.closeMenuPopup({ restoreFocus: true });'] },
  { chord: 'Escape', scope: 'close mini menu popup', source: miniMenuJs, anchors: ['window.cc.closeMenuPopup({ restoreFocus: true });'] },
  { chord: 'Shift+F10 / Menu', scope: 'shared context-menu key recognizer', source: contextMenuKeyJs, anchors: ['event.key === "ContextMenu"', 'event.key === "F10"', 'function anchorPoint'] },
  { chord: 'Shift+F10 / Menu', scope: 'main window context menu', source: appJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'showAlarmContextMenu(point.x, point.y, alarmCard.dataset.alarmId)', 'showFullContextMenu(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'mini context menu', source: miniJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'openContextMenuAt(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'floating timer/stopwatch context menu', source: floatJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'openMenuAt(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'floating analog clock context menu', source: analogJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'openMenuAt(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'floating calendar context menu', source: calJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'openMenuAt(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'floating relax context menu', source: relaxJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(e)', 'openMenuAt(point.x, point.y)'] },
  { chord: 'Shift+F10 / Menu', scope: 'editable text field context menu', source: textMenuJs, anchors: ['window.ccContextMenuKey.isContextMenuKey(event)', 'openMenu(field, point.x, point.y)', 'hide(true)'] },
  { chord: 'Arrows', scope: 'tray menu item navigation', source: trayJs, anchors: ['buttons[nextIdx]?.focus();'] },
  { chord: 'Escape', scope: 'tray layered Escape (flyout, then hide)', source: trayJs, anchors: ['closeFlyoutAndReturnFocus();'] },
  { chord: 'Ctrl+/', scope: 'open keyboard shortcuts sheet', source: appJs, anchors: ['e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "/"', 'openShortcutsSheet()'] },
  { chord: 'Win+↓', scope: 'minimize main window', source: appJs, anchors: ['document.getElementById("btn-minimize")', 'window.cc.minimizeWindow()'] },
  { chord: 'Enter/Space', scope: 'activate focused control', source: appJs, anchors: ['if (e.key === "Enter" || e.key === " ") {', 'document.activeElement.classList.contains("tbar-more-item")', 'document.activeElement.click();'] },
  { chord: 'Enter', scope: 'open first settings search result', source: settingsSearch, anchors: ['event.key === "Enter" && buttons.length', 'buttons[0].click()'] },
  { chord: 'Home/End', scope: 'settings tablist ends', source: appJs, anchors: ['Home: "first", End: "last"', 'navAction === "first" ? 0'] },
  { chord: 'Backspace/Delete', scope: 'clear hotkey recorder', source: appJs, anchors: ['if (e.key === "Backspace" || e.key === "Delete")', 'commitHotkey("")'] },
  { chord: 'Escape', scope: 'cancel hotkey recorder', source: appJs, anchors: ['sHotkey.addEventListener("keydown", (e) => {', 'renderHotkey();', 'sHotkey.blur();'] },
  { chord: 'Up/Down & Home/End', scope: 'More menu item and boundary navigation', source: appJs, anchors: ['if (e.key === "ArrowDown") {', 'if (e.key === "ArrowUp") {', 'focusMenuItemByPanel(activePanel, 0)', 'focusMenuItemByPanel(activePanel, items.length - 1)'] },
  { chord: 'Tab/Shift+Tab', scope: 'More menu item cycling', source: appJs, anchors: ['if (e.key === "Tab") {', 'const targetIdx = e.shiftKey', 'focusMenuItemByPanel(activePanel, targetIdx)'] },
  { chord: 'Enter/Space', scope: 'activate mini menu rows', source: miniMenuJs, anchors: ['const row = e.target.closest?.(".ctx-item, .switch-row, .gallery-card");', 'row.click();'] },
  { chord: 'Enter/Space', scope: 'floating calendar day activation', source: calJs, anchors: ['if (!cell) return;', 'cell.click();', 'togglePicker();'] },
  { chord: 'Enter / Shift+Enter', scope: 'day note save and newline', source: appJs, anchors: ['if (e.key === "Enter" && !e.shiftKey) {', 'saveNote();'] },
  { chord: 'Escape', scope: 'close note, confirm and editor dialogs', source: appJs, anchors: ['closeNoteModal();', 'closeConfirmModal();'] },
  { chord: 'Enter', scope: 'confirm confirmation dialog', source: appJs, anchors: ['document.getElementById("confirm-ok").click();'] },
  { chord: 'Enter', scope: 'first-close prompt: keep in tray', source: appJs, anchors: ['if (firstCloseOverlay && !firstCloseOverlay.hidden)', 'handleFirstCloseChoice("tray")'] },
  { chord: 'M', scope: 'first-close prompt: switch to Mini Mode', source: appJs, anchors: ['if (interactive || !inModal) return;', 'handleFirstCloseChoice("mini")'] },
  { chord: 'Space', scope: 'first-close prompt: quit', source: appJs, anchors: ['if (interactive || !inModal) return;', 'handleFirstCloseChoice("quit")'] },
  { chord: 'Escape', scope: 'first-close prompt: cancel', source: appJs, anchors: ['closeFirstCloseModal();'] },
  { chord: 'Space', scope: 'relax play/pause in main view', source: appJs, anchors: ['if (e.key !== " " || curView !== "relax") return;', 'rTogglePlay();'] },
  { chord: 'Space', scope: 'relax play/pause in floating widget', source: relaxJs, anchors: ['if (e.code === "Space" && !e.repeat && e.target === document.body)', 'sendControl("toggle")'] },
  { chord: 'Ctrl+Enter', scope: 'relax card track play/add', source: appJs, anchors: ['(event.key === "Enter" || event.key === " ") && (event.ctrlKey || event.metaKey)', 'playRelaxCard(id, event)'] },
  { chord: 'Space', scope: 'floating timer/stopwatch play/pause', source: floatJs, anchors: ['if (e.code === "Space" && !e.repeat && e.target === document.body)', 'if (KIND === "sw") swToggle(); else tToggle();'] },
  { chord: 'Escape', scope: 'floating timer/stopwatch idle close', source: floatJs, anchors: ['if (!isReset()) return;', 'window.cc.closeWindow()'] },
  { chord: 'Escape', scope: 'floating analog clock close', source: analogJs, anchors: ['if (popupMenuOpen && window.cc && window.cc.closeMenuPopup)', 'closeWindow();'] },
  { chord: 'Escape', scope: 'floating calendar close', source: calJs, anchors: ['if (popoverEl && !popoverEl.hidden)', 'closeWindow();'] },
  { chord: 'Escape', scope: 'floating relax close (position lock guard)', source: relaxJs, anchors: ['if (cfg.relaxPositionLocked === true) return;', 'window.cc.closeWindow'] },
  { chord: 'Arrows', scope: 'floating analog clock design switch', source: analogJs, anchors: ['e.key === "ArrowLeft" || e.key === "ArrowUp"', 'setDesign(prev, true)', 'e.key === "ArrowRight" || e.key === "ArrowDown"', 'setDesign(next, true)'] },
  { chord: 'Arrows/PageUp/PageDown', scope: 'floating calendar month/year change', source: calJs, anchors: ['e.key === "ArrowLeft"', 'viewMonth--;', 'viewYear--;', 'viewMonth++;'] },
  { chord: 'Home', scope: 'floating calendar jump to today', source: calJs, anchors: ['else if (e.key === "Home") {', 'viewYear = t.getFullYear();'] },
  { chord: 'Left/Right', scope: 'tray flyout open/close', source: trayJs, anchors: ['const openKey = flyoutSide === "left" ? "ArrowLeft" : "ArrowRight";', 'openFlyoutAndFocusFirst(triggerTarget)', 'closeFlyoutAndReturnFocus();'] },
  { chord: 'Escape', scope: 'mini menu gallery and popup close', source: miniMenuJs, anchors: ['if (e.key === "Escape" && !e.target.closest?.(":is(select:open)")) {', 'closeGallery();', 'window.cc.closeMenuPopup({ restoreFocus: true });'] },
];

test('every documented local shortcut still exists at its dispatch site', () => {
  const missing = [];
  for (const entry of INVENTORY) {
    for (const anchor of entry.anchors) {
      if (!entry.source.includes(anchor)) missing.push(`${entry.chord} (${entry.scope}): missing anchor "${anchor}"`);
    }
  }
  assert.deepEqual(missing, []);
});

// Two-modifier chords are reserved for system-wide hotkeys (suite scope
// rule). Local guards written as `ctrlKey && !altKey && !shiftKey` are the
// compliant shape: negated modifiers are stripped before the scan, and a
// chord needs an actual `&&` joining two positive modifiers on one line.
// The hotkey recorder builds display parts on separate lines, so it never
// matches. Exemptions: none needed today; add one only with the platform
// convention that fixes that exact chord.
test('no local handler requires two modifiers on one line', () => {
  const violations = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) {
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        lines.forEach((line, index) => {
          const positives = line.replace(/!(?:event|e)\.(?:ctrlKey|altKey|shiftKey|metaKey)/g, '');
          if (/(?:ctrlKey|altKey|metaKey)\s*&&[^|\n]*(?:ctrlKey|altKey|shiftKey|metaKey)/.test(positives)
            && !positives.includes('||')) {
            violations.push(`${path.relative(process.cwd(), full)}:${index + 1}: ${line.trim()}`);
          }
        });
      }
    }
  };
  walk(new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.deepEqual(violations, []);
});

test('global hotkey registration wiring stays enumerated', () => {
  for (const anchor of [
    'fn register_app_hotkey',
    '.global_shortcut()',
    '.on_shortcut(shortcut.as_str()',
    'unregister(old_sc.as_str())',
    'tauri_plugin_global_shortcut::Builder::new().build()',
  ]) {
    assert.ok(libRs.includes(anchor), `lib.rs missing global hotkey anchor "${anchor}"`);
  }
});

test('keyboard shortcuts sheet wiring and labels stay pinned', () => {
  const html = read('src/main/index.html');
  const trayHtml = read('src/tray/menu.html');
  const shortcutsSheet = read('src/shared/shortcuts-sheet.js');
  const anchors = [
    ['Ctrl+/ handler', appJs, ['e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "/"', 'openShortcutsSheet()']],
    ['More > Help entry', html, ['data-action="shortcuts"', 'aria-keyshortcuts="Control+/"', 'data-i18n="shortcuts.title"']],
    ['modal markup', html, ['id="shortcuts-overlay"', 'role="dialog" aria-modal="true"', 'id="shortcuts-search-input"', '../shared/shortcuts-sheet.js']],
    ['modal behaviour', appJs, ['function openShortcutsSheet', 'function closeShortcutsSheet', 'trapFocusWithin(shortcutsOverlayEl, e)', 'shortcutsReturnFocus', 'shortcutsOverlay.classList.add("open")']],
    ['tray Help entry', trayHtml, ['data-action="keyboard-shortcuts"', 'data-i18n="shortcuts.title"']],
    ['tray action', trayJs, ['runAction("keyboard-shortcuts")']],
    ['mini menu action', appJs, ['action === "keyboard-shortcuts"']],
  ];
  for (const [label, source, needles] of anchors) {
    for (const needle of needles) assert.ok(source.includes(needle), `${label} missing "${needle}"`);
  }
  const enKeys = [...shortcutsSheet.matchAll(/(?:labelKey|scopeKey|hintKey|id): "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(enKeys.length > 40, 'shortcuts sheet should declare entries');
  for (const code of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const catalog = JSON.parse(read(`src/shared/locales/${code}.json`));
    for (const field of ['shortcuts.title', 'shortcuts.subtitle', 'shortcuts.searchPlaceholder', 'shortcuts.searchLabel', 'shortcuts.noResults', 'shortcuts.groupGlobal']) {
      assert.ok(typeof catalog[field] === 'string' && catalog[field].trim(), `${code} missing ${field}`);
    }
  }
});
