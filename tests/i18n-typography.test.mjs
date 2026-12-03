import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { typographyProblems } = await import(
    new URL('../scripts/check-i18n.mjs', import.meta.url).href
);

/** `entries` is the flat [key, value] list a catalog would hold. */
const problems = (code, entries) => typographyProblems(code, Object.fromEntries(entries));

test('flags an Italian particle separated from its word by a space', () => {
    const found = problems('it', [
        ['settings.startup', "All' avvio"],
        ['settings.instances', "aprire un' altra finestra"],
        ['files.filter', "Filtra l' elenco"],
    ]);
    assert.equal(found.length, 3);
    assert.ok(found.every((item) => item.rule === 'space after an apostrophe'));
});

test('accepts Italian elision written without a space', () => {
    assert.deepEqual(
        problems('it', [
            ['a', "All'avvio"],
            ['b', "un'altra finestra"],
        ]),
        []
    );
});

test("accepts the apocope in \"un po'\" even though it precedes a word", () => {
    // po' is a truncated "poco", not an elision, so the space is correct.
    assert.deepEqual(
        problems('it', [['a', "potrebbe volerci un po' e mostrare molti elementi"]]),
        []
    );
});

test("flags \"e'\" used as a substitute for è", () => {
    const found = problems('it', [
        ['a', "La cronologia e' vuota."],
        ['b', "E' andato a buon fine"],
    ]);
    assert.equal(found.length, 2);
    assert.ok(found.every((item) => item.rule === 'ASCII "e\'" for "è"'));
});

test('accepts correctly accented Italian vowels', () => {
    assert.deepEqual(
        problems('it', [
            ['a', 'La cronologia è vuota.'],
            ['b', 'È andato a buon fine'],
        ]),
        []
    );
});

test('flags the corrupted sort labels in every language', () => {
    for (const code of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
        const found = problems(code, [
            ['sidebar.quickAccessSortName', 'Arzyz'],
            ['sidebar.quickAccessSortNameDescending', 'ZILOGA'],
        ]);
        assert.equal(found.length, 2, `${code} should flag both`);
        assert.ok(found.every((item) => item.rule === 'corrupted sort label'));
    }
});

test('accepts the A-Z / Z-A sort labels in every language', () => {
    for (const code of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
        assert.deepEqual(
            problems(code, [
                ['sidebar.quickAccessSortName', 'A–Z'],
                ['sidebar.quickAccessSortNameDescending', 'Z–A'],
            ]),
            [],
            `${code} should accept the labels`
        );
    }
});

test('reports an ASCII hyphen in a sort label as its own defect', () => {
    const found = problems('en', [
        ['sidebar.quickAccessSortName', 'A-Z'],
        ['sidebar.quickAccessSortNameDescending', 'Z-A'],
    ]);
    assert.equal(found.length, 2);
    assert.ok(found.every((item) => item.rule === 'ASCII hyphen in a sort label'));
    assert.match(found[0].hint, /en dash/);
});

test('does not apply Italian rules to other languages', () => {
    assert.deepEqual(problems('fr', [['a', "l' autre"]]), []);
    assert.deepEqual(problems('pt', [['a', "d' água"]]), []);
});

test('ignores non-string values instead of throwing', () => {
    assert.deepEqual(problems('it', [['a', 42], ['b', null]]), []);
});
