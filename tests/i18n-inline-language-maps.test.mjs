import test from 'node:test';
import assert from 'node:assert/strict';

const { inlineLanguageMapProblems } = await import(
    new URL('../scripts/check-i18n.mjs', import.meta.url).href
);

// Per-language tables. CyberClock shipped one for years in `suite-data.js`: an
// `{ en, es }` pair per suite row, read with a language check, so German,
// French, Italian and Portuguese all rendered English. That file is generated
// now, but the shape is still the easiest way to write a new one. The rule counts
// languages rather than matching a shape: a correct six-language table still
// writes `en, es` on one line.
const CODES = ["en", "es", "de", "fr", "it", "pt"];
const SIX = "en: 'Clock', es: 'Reloj', de: 'Uhr', fr: 'Horloge', it: 'Orologio', pt: 'Relógio'";
const table = (body) => `const TABLE = {\n${body}\n};\n`;
const entry = (name, value) => `  ${name}: { ${value} },`;
const problems = (source) => inlineLanguageMapProblems(source, CODES);

test('a two-language entry is reported with the codes it lacks', () => {
    const found = problems(table(entry("cyberclock", "es: 'Reloj', en: 'Clock'")));
    assert.equal(found.length, 1);
    assert.equal(found[0].entry, "cyberclock");
    assert.deepEqual(found[0].missing, ["de", "fr", "it", "pt"]);
});

test('a correct six-language table passes', () => {
    assert.deepEqual(problems(table(entry("cyberclock", SIX))), []);
});

test('a partial revert is reported even when a sibling entry is complete', () => {
    const source = `${table(entry("cyberclock", SIX))}\n${table(entry("cyberwall", "en: 'Wall', es: 'Muro'"))}`;
    const found = problems(source);
    assert.equal(found.length, 1);
    assert.equal(found[0].entry, "cyberwall");
});

test('a single shipped code on its own is reported too', () => {
    // Stricter than a pair match: `{ en: 'Clock' }` works in one language out of
    // six, which is the same defect as `{ es, en }`.
    const found = problems(table(entry("label", "en: 'Clock'")));
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].missing, ["es", "de", "fr", "it", "pt"]);
});

test('a code the app does not ship is not a per-language table', () => {
    assert.deepEqual(problems(table(entry("label", "ja: '時計'"))), []);
});

test('a catalog lookup is not a per-language table', () => {
    // Reading `t(key)` is the fix, so the check must accept it.
    assert.deepEqual(problems(table(entry("cyberclock", "t('suiteAppShort.cyberclock')"))), []);
});

test('a typed declaration is read through its annotation', () => {
    const source = `const T: Record<string, Lang> = {\n  x: { en: 'A', es: 'B' },\n};\n`;
    const found = problems(source);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].missing, ["de", "fr", "it", "pt"]);
});

test('a nested table is read through its braces, not its depth', () => {
    assert.deepEqual(problems(`const TABLE = {\n  x: { short: { ${SIX} } },\n};\n`), []);
    const partial = `const TABLE = {\n  x: { short: { en: 'A', es: 'B' } },\n};\n`;
    assert.equal(problems(partial).length, 1);
});
