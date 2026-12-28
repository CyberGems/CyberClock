import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const context = { window: {} };
vm.runInNewContext(read('src/shared/search-text.js'), context);
vm.runInNewContext(read('src/shared/shortcuts-sheet.js'), context);
const sheet = context.window.CCShortcutsSheet;
const catalogs = Object.fromEntries(
  ['en', 'es', 'de', 'fr', 'it', 'pt'].map((code) => [code, JSON.parse(read(`src/shared/locales/${code}.json`))]),
);

test('the sheet exposes grouped entries with unique ids and localizable keys', () => {
  assert.ok(sheet, 'CCShortcutsSheet did not load on window');
  assert.ok(Array.isArray(sheet.SHORTCUTS_SHEET) && sheet.SHORTCUTS_SHEET.length >= 6);
  const ids = new Set();
  for (const group of sheet.SHORTCUTS_SHEET) {
    assert.ok(group.id && group.labelKey.startsWith('shortcuts.group'), `bad group ${JSON.stringify(group.id)}`);
    assert.ok(catalogs.en[group.labelKey], `missing en key ${group.labelKey}`);
    assert.ok(group.entries.length > 0, `group ${group.id} has no entries`);
    for (const entry of group.entries) {
      assert.ok(entry.id && !ids.has(entry.id), `duplicate or missing entry id ${entry.id}`);
      ids.add(entry.id);
      assert.ok(catalogs.en[entry.labelKey], `missing en key ${entry.labelKey}`);
      for (const keyField of ['labelKey', 'scopeKey', 'hintKey']) {
        if (!entry[keyField]) continue;
        for (const [code, catalog] of Object.entries(catalogs)) {
          assert.ok(catalog[entry[keyField]]?.trim(), `${code} is missing ${entry[keyField]}`);
        }
      }
      if (entry.dynamic === 'hotkeyToggle') {
        assert.equal(entry.labelKey, 'settings.general.hotkey');
        assert.equal(entry.scopeKey, 'shortcuts.scopeGlobal');
        assert.equal(entry.chords.length, 0);
      } else {
        assert.ok(entry.chords.length > 0, `static entry ${entry.id} has no chords`);
      }
    }
  }
  assert.equal([...ids].filter((id) => id === 'toggleClock').length, 1);
});

test('no static chord in the sheet combines two modifiers', () => {
  const modifierTokens = new Set(['Ctrl', 'Alt', 'Shift', 'Win', 'Meta']);
  for (const group of sheet.SHORTCUTS_SHEET) {
    for (const entry of group.entries) {
      for (const chord of entry.chords) {
        const parts = String(chord).split('+');
        const modifiers = parts.filter((part) => modifierTokens.has(part));
        assert.ok(modifiers.length <= 1, `${entry.id}: ${chord} uses ${modifiers.length} modifiers`);
      }
    }
  }
});

test('every new shortcut label exists in all six catalogs with real text', () => {
  for (const code of ['es', 'de', 'fr', 'it', 'pt']) {
    const catalog = catalogs[code];
    for (const key of Object.keys(catalogs.en).filter((name) => name.startsWith('shortcuts.'))) {
      assert.equal(typeof catalog[key], 'string', `${code} is missing ${key}`);
      assert.ok(catalog[key].trim().length > 0, `${code} has an empty ${key}`);
    }
  }
  for (const code of ['es', 'de', 'fr', 'it', 'pt']) {
    assert.notEqual(catalogs[code]['shortcuts.title'], catalogs.en['shortcuts.title'], `${code} copies the English title`);
    assert.notEqual(catalogs[code]['shortcuts.subtitle'], catalogs.en['shortcuts.subtitle'], `${code} copies the English subtitle`);
  }
});

test('friendlyChord unwraps canonical key prefixes and handles empty values', () => {
  assert.equal(sheet.friendlyChord('Alt+Shift+KeyC'), 'Alt+Shift+C');
  assert.equal(sheet.friendlyChord('Ctrl+Digit5'), 'Ctrl+5');
  assert.equal(sheet.friendlyChord(''), '');
  assert.equal(sheet.friendlyChord(null), '');
});

test('filterGroups matches labels, chords and hints without mutating the input', () => {
  const groups = [
    {
      id: 'g',
      label: 'Configuración',
      entries: [
        { id: 'a', label: 'Enfocar la búsqueda de Configuración', chords: ['Ctrl+F'], scope: '', hint: '', empty: '' },
        { id: 'b', label: 'Mostrar u ocultar el reloj', chords: ['Alt+Shift+C'], scope: 'Global', hint: '', empty: '' },
        { id: 'c', label: 'Atajo desactivado', chords: [], scope: '', hint: '', empty: 'Desactivado' },
      ],
    },
  ];
  const original = JSON.stringify(groups);
  assert.equal(sheet.filterGroups(groups, '').length, 1);
  assert.equal(sheet.filterGroups(groups, 'configuracion')[0].entries[0].id, 'a');
  assert.equal(sheet.filterGroups(groups, 'ctrl+f')[0].entries[0].id, 'a');
  assert.equal(sheet.filterGroups(groups, 'ALT SHIFT')[0].entries[0].id, 'b');
  assert.equal(sheet.filterGroups(groups, 'desactivado')[0].entries[0].id, 'c');
  assert.equal(sheet.filterGroups(groups, 'no existe').length, 0);
  assert.equal(JSON.stringify(groups), original);
});
