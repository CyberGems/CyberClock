import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../src/shared/search-text.js', import.meta.url), 'utf8'), context);
vm.runInNewContext(fs.readFileSync(new URL('../src/shared/settings-search.js', import.meta.url), 'utf8'), context);
const { normalize, search } = context.window.CCSettingsSearch;
const options = [
    { label: 'Campanadas horarias', description: 'Reproduce un sonido cada hora', section: 'Hora', tabLabel: 'Hora' },
    { label: 'Anunciar la hora', description: 'Escucha la hora con una voz', section: 'Voz', tabLabel: 'Voz', extra: 'Femenina Masculina' },
    { label: 'Volumen', description: 'Nivel de audio', section: 'Campanadas horarias', tabLabel: 'Hora' },
    { label: 'Notificaciones', description: 'Avisos de actualización', section: 'General', tabLabel: 'General' },
];
test('search ignores case, accents and repeated whitespace', () => {
    assert.equal(normalize('  NOTIFICACIÓN   de VOZ '), 'notificacion de voz');
    assert.equal(search(options, 'ACTUALIZACION')[0], options[3]);
});
test('all words must match, across labels and descriptions', () => {
    assert.equal(search(options, 'voz hora')[0], options[1]);
    assert.equal(search(options, 'voz volumen').length, 0);
});
test('specific label matches outrank broad section matches', () => {
    const matches = search(options, 'campanadas');
    assert.equal(matches[0], options[0]);
    assert.equal(matches[1], options[2]);
});
test('localized choices are searchable without needing selected values', () => {
    assert.equal(search(options, 'femenina')[0], options[1]);
});
test('empty queries and punctuation have no accidental regular-expression matches', () => {
    assert.equal(search(options, '   ').length, 0);
    assert.equal(search(options, '.*').length, 0);
    assert.equal(search(options, '<img onerror=alert(1)>').length, 0);
});
test('search preserves source entries and stable ordering for equivalent results', () => {
    const entries = [{ label: 'One', description: 'sound' }, { label: 'Two', description: 'sound' }];
    const before = JSON.stringify(entries);
    assert.equal(search(entries, 'sound')[0], entries[0]);
    assert.equal(search(entries, 'sound')[1], entries[1]);
    assert.equal(JSON.stringify(entries), before);
});
