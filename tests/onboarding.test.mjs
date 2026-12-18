import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const html = read('src/main/index.html');
const css = read('src/main/onboarding.css');
const app = read('src/main/app.js');
const catalog = (code) => JSON.parse(read(`src/shared/locales/${code}.json`));

const closeStart = app.indexOf('    async function closeOnboarding() {');
const closeEnd = app.indexOf('    (function initOnboardingModal()', closeStart);
assert.ok(closeStart >= 0 && closeEnd > closeStart, 'closeOnboarding source not found');
const closeSource = app.slice(closeStart, closeEnd);

function setupClose({ cfg = { onboardingDone: false }, save, returnFocus = false, overlayHidden = false }) {
    const calls = { errorsShown: 0, errorsHidden: 0, focused: [] };
    const overlay = { hidden: overlayHidden, inert: false };
    const appRoot = { inert: !overlayHidden };
    const attrs = new Map();
    const modal = {
        setAttribute: (key, value) => attrs.set(key, value),
        removeAttribute: (key) => attrs.delete(key),
    };
    const fallbackTarget = { isConnected: true, focus: () => calls.focused.push('fallback') };
    const opener = returnFocus ? { isConnected: true, focus: () => calls.focused.push('opener') } : null;
    const document = {
        getElementById: (id) => {
            if (id === 'onb-overlay') return overlay;
            if (id === 'onb-modal') return modal;
            if (id === 'tbar-btn-settings') return fallbackTarget;
            return null;
        },
        querySelector: (selector) => (selector === '.app' ? appRoot : null),
    };
    const window = { cc: { saveSettings: save } };
    const context = {
        window,
        document,
        console: { ...console, error: () => {} },
        __returnEl: opener,
        hideOnboardingError: () => { calls.errorsHidden += 1; },
        showOnboardingError: () => { calls.errorsShown += 1; },
    };
    vm.createContext(context);
    vm.runInContext(
        `let cfg = ${JSON.stringify(cfg)};
         let onboardingBusy = false;
         let onboardingReturnFocus = ${returnFocus ? '__returnEl' : 'null'};
         ${closeSource}
         globalThis.__api = {
             closeOnboarding,
             state: () => ({ cfg, onboardingBusy, onboardingReturnFocus }),
         };`,
        context,
    );
    return { api: context.__api, window, overlay, modal, appRoot, attrs, calls };
}

test('CyberClock onboarding markup, layout and locales follow the suite contract', () => {
    assert.match(html, /id="onb-modal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="onb-step1-title"/);
    assert.match(html, /id="onb-overlay"[^>]*\binert\b/);
    for (let step = 1; step <= 3; step += 1) {
        assert.match(html, new RegExp(`<h2[^>]*id="onb-step${step}-title"[^>]*tabindex="-1"`));
    }
    assert.match(html, /id="onb-error"[^>]*role="alert"[^>]*hidden/);
    assert.match(html, /id="onb-step-live"[^>]*aria-live="polite"/);
    assert.doesNotMatch(html, /id="onb-startup"|onb-check-card|step2Startup/);
    assert.doesNotMatch(app, /onb-startup|step2Startup/);
    assert.doesNotMatch(css, /onb-check-card/);

    assert.match(html, /id="onb-skip"[\s\S]*?<kbd class="btn-kbd" aria-hidden="true">Esc<\/kbd>/);
    for (const id of ['onb-next', 'onb-finish']) {
        assert.match(html, new RegExp(`id="${id}"[\\s\\S]*?<kbd class="btn-kbd" aria-hidden="true"><svg`));
    }

    assert.match(css, /\.onb-modal\s*\{[^}]*width:\s*min\(600px, 100%\);/);
    assert.match(css, /\.onb-modal\s*\{[^}]*height:\s*min\(512px, calc\(100vh - 32px\)\);/);
    assert.match(css, /\.onb-body\s*\{[^}]*overflow-y:\s*auto;/);

    for (const fragment of [
        'modal.setAttribute("aria-labelledby", heading.id)',
        'appRoot.inert = true',
        'appRoot.inert = false',
        'event.key === "Escape"',
        'event.key === "Enter"',
        'event.key !== "Tab"',
        'Node.DOCUMENT_POSITION_FOLLOWING',
        'await window.cc.saveSettings({ onboardingDone: true })',
        'onboarding.saveError',
        'saveOnboardingChoice',
        's-btn-welcome-guide',
    ]) {
        assert.ok(app.includes(fragment), `app.js is missing onboarding behavior: ${fragment}`);
    }

    const guideRow = html.indexOf('settings.general.welcomeGuide');
    assert.ok(guideRow >= 0 && html.slice(guideRow, guideRow + 900).includes('s-btn-welcome-guide'));

    const en = catalog('en');
    for (const code of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
        const cat = catalog(code);
        assert.equal(cat['onboarding.step2Startup'], undefined, `${code} still defines onboarding.step2Startup`);
        assert.ok(cat['onboarding.saveError']?.trim(), `${code} is missing onboarding.saveError`);
        if (code !== 'en') assert.notEqual(cat['onboarding.saveError'], en['onboarding.saveError'], `${code} copies the English error`);
    }
});

test('closing onboarding keeps the modal open and reports a failed completion save', async () => {
    let reject = true;
    let saves = 0;
    const { api, window, overlay, appRoot, attrs, calls } = setupClose({
        save: async () => {
            saves += 1;
            if (reject) throw new Error('disk full');
            return { onboardingDone: true };
        },
    });

    await api.closeOnboarding();
    assert.equal(saves, 1);
    assert.equal(overlay.hidden, false);
    assert.equal(overlay.inert, false);
    assert.equal(appRoot.inert, true);
    assert.equal(calls.errorsShown, 1);
    assert.equal(attrs.has('aria-busy'), false);
    assert.equal(api.state().onboardingBusy, false);
    assert.equal(api.state().cfg.onboardingDone, false);
    assert.deepEqual(calls.focused, []);

    reject = false;
    window.cc.saveSettings = async () => {
        saves += 1;
        return { onboardingDone: true };
    };
    await api.closeOnboarding();
    assert.equal(saves, 2);
    assert.equal(overlay.hidden, true);
    assert.equal(overlay.inert, true);
    assert.equal(appRoot.inert, false);
    assert.equal(api.state().cfg.onboardingDone, true);
    assert.deepEqual(calls.focused, ['fallback']);
});

test('closing a replay restores the opener without writing completion again', async () => {
    let saves = 0;
    const { api, overlay, appRoot, calls } = setupClose({
        cfg: { onboardingDone: true },
        save: async () => { saves += 1; return {}; },
        returnFocus: true,
    });

    await api.closeOnboarding();
    assert.equal(saves, 0);
    assert.equal(overlay.hidden, true);
    assert.equal(appRoot.inert, false);
    assert.deepEqual(calls.focused, ['opener']);
});
