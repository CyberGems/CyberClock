import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/float/float.js', import.meta.url), 'utf8');
const handlers = source.slice(source.indexOf('    const tickerText ='), source.indexOf('    function cleanupSelfStorage()'));

function setup(kind) {
    const elements = new Map(['btn-start', 'btn-reset', 'btn-min', 'btn-close', 'btn-dismiss', 'btn-presets', 'ticker-text']
        .map(id => [id, new EventTarget()]));
    const controls = new EventTarget();
    controls.querySelectorAll = () => elements.values();
    const classes = new Set();
    const shell = { classList: { add: value => classes.add(value), remove: value => classes.delete(value) } };
    let nextTimer = 0;
    const timers = new Map();
    const context = vm.createContext({
        document: { getElementById: id => elements.get(id), querySelector: () => controls },
        shellEl: () => shell,
        cfg: {}, KIND: kind, swRunning: false, swElapsed: 0, tRunning: false,
        timerIdle: () => true, isRunning: () => false,
        ICO_PLAY: 'play', ICO_PAUSE: 'pause', ICO_RESET: 'reset', ICO_MIN: 'min',
        window: { ccI18n: { t: key => key } },
        swToggle() {}, tToggle() {}, swReset() {}, tReset() {},
        setTimeout: callback => { const id = ++nextTimer; timers.set(id, callback); return id; },
        clearTimeout: id => timers.delete(id),
    });
    vm.runInContext(handlers, context);
    return {
        enter: id => elements.get(id).dispatchEvent(new Event('mouseenter')),
        leave: id => elements.get(id).dispatchEvent(new Event('mouseleave')),
        leaveControls: () => controls.dispatchEvent(new Event('mouseleave')),
        visible: () => classes.has('has-action-ticker'),
        text: () => elements.get('ticker-text').textContent,
        expire: () => { for (const callback of [...timers.values()]) callback(); },
    };
}

for (const kind of ['timer', 'sw']) {
    test(`${kind}: crossing controls preserves the hint until the next button updates it`, () => {
        const ui = setup(kind);
        ui.enter('btn-start');
        assert.equal(ui.text(), 'float.start');
        ui.leave('btn-start');
        assert.equal(ui.visible(), true);
        ui.enter('btn-reset');
        assert.equal(ui.text(), 'float.reset');
        ui.leave('btn-reset');
        assert.equal(ui.visible(), true);
        ui.enter('btn-min');
        assert.equal(ui.text(), 'float.minTooltip');
        assert.equal(ui.visible(), true);
    });

    test(`${kind}: leaving the control group restores the clock`, () => {
        const ui = setup(kind);
        ui.enter('btn-reset');
        ui.leave('btn-reset');
        ui.leaveControls();
        assert.equal(ui.visible(), false);
    });

    test(`${kind}: a hovered hint stays visible without an icon`, () => {
        const ui = setup(kind);
        ui.enter('btn-reset');
        ui.expire();
        assert.equal(ui.visible(), true);
        assert.equal(ui.text(), 'float.reset');
        assert.equal(source.includes('ticker-ico'), false);
    });

    test(`${kind}: hints still expire after crossing a separator`, () => {
        const ui = setup(kind);
        ui.enter('btn-reset');
        ui.leave('btn-reset');
        ui.expire();
        assert.equal(ui.visible(), false);
    });
}
