// Settings panel accessibility and cleanup guard.
// Pins the report fixes: every Settings control has a static accessible
// name, the modal announces itself as a dialog, chime intervals are
// checkboxes, no inline styles remain in the modal, the tab intro has
// its own cardless style, dead CSS is gone, and scope notes exist in
// all shipped catalogs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const html = read('src/main/index.html');
const css = read('src/main/app.css');
const appJs = read('src/main/app.js');
const searchJs = read('src/shared/settings-search.js');
const start = html.indexOf('<div class="s-overlay"');
const end = html.indexOf('<!-- s-overlay -->', start);
const modal = html.slice(start, end);

function controls() {
    return [...modal.matchAll(/<(input|select|textarea)\b[^>]*>/g)].map((match) => match[0]);
}

function hasStaticName(tag) {
    if (/\baria-label(?:ledby)?=/.test(tag)) return true;
    if (/data-i18n-attr="[^"]*\baria-label:/.test(tag)) return true;
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    if (!id) return false;
    const forLabel = new RegExp(`<label[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)</label>`, 'i').exec(html);
    if (forLabel) {
        const openTag = forLabel[0].slice(0, forLabel[0].indexOf('>') + 1);
        return /data-i18n=/.test(openTag) || /\S/.test(forLabel[1].replace(/<[^>]+>/g, ''));
    }
    const wrapping = new RegExp(`<label[^>]*>(?:(?!</label>)[\\s\\S])*?\\bid="${id}"[\\s\\S]*?</label>`, 'i').exec(html);
    return !!wrapping && /\S/.test(wrapping[0].replace(/<[^>]+>/g, ''));
}

test('every Settings control has a static accessible name', () => {
    const all = controls();
    assert.equal(all.length, 78);
    assert.deepEqual(all.filter((tag) => !hasStaticName(tag)), []);
});

test('Settings modal exposes dialog semantics', () => {
    assert.ok(modal.includes('<div class="s-modal" role="dialog" aria-modal="true" aria-labelledby="s-settings-title">'));
    assert.match(modal, /id="s-settings-title"[^>]*data-i18n="menu\.settings"/);
});

test('chime intervals are checkboxes and behave as independent toggles', () => {
    assert.equal(modal.match(/type="radio"/g)?.length ?? 0, 0);
    const chimeInputs = [...modal.matchAll(/<input[^>]*class="s-chime-interval"[^>]*>/g)].map((match) => match[0]);
    assert.equal(chimeInputs.length, 3);
    for (const tag of chimeInputs) {
        assert.match(tag, /type="checkbox"/);
        assert.doesNotMatch(tag, /\bname=/);
    }
    assert.match(appJs, /\.s-chime-interval:checked/);
    assert.doesNotMatch(appJs, /input\[name="s-chime-interval"\]/);
    assert.match(appJs, /const enabled = e\.target\.checked;[\s\S]*key === setting && enabled/);
    assert.match(appJs, /patch\.alarmFullHour = \{ enabled: true \}/);
});

test('settings modal markup has no inline style attributes', () => {
    assert.equal(modal.match(/\bstyle="/g)?.length ?? 0, 0);
});

test('settings stylesheet owns the tab intro and drops dead selectors', () => {
    assert.match(css, /\.s-sec\.s-tab-intro\s*\{/);
    assert.doesNotMatch(css, /\.s-nav-close/);
    assert.doesNotMatch(css, /\.s-alarm-row/);
    assert.doesNotMatch(searchJs, /s-alarm-row/);
    assert.match(css, /\.s-fmt:focus-visible,[\s\S]*?\.s-abtn:focus-visible,[\s\S]*?\.s-nav-btn:focus-visible\s*\{/);
    assert.match(css, /\.s-mini-skin-grid\s*\{[\s\S]*?repeat\(auto-fill, minmax\(44px, 1fr\)\)/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.s-modal,\s*\.s-overlay\s*\{[\s\S]*?transition: none;[\s\S]*?\.s-panel\s*\{[\s\S]*?animation: none;[\s\S]*?\.s-inp:focus\s*\{[\s\S]*?animation: none;/);
});

test('scope notes exist in every shipped catalog and are wired in the markup', () => {
    for (const key of ['settings.scope.fullOnly', 'settings.scope.miniOnly']) {
        assert.ok(modal.includes(`data-i18n="${key}"`), `markup missing ${key}`);
        for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
            const catalog = JSON.parse(read(`src/shared/locales/${lang}.json`));
            assert.ok(typeof catalog[key] === 'string' && catalog[key].trim(), `${lang}.json missing ${key}`);
        }
    }
});
