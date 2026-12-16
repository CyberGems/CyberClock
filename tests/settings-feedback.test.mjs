import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/shared/settings-feedback.js', import.meta.url), 'utf8');
function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function setup(save = async patch => patch) {
    const timers = new Map();
    const state = { open: true, visible: false, confirmations: 0 };
    let timerId = 0;
    const context = {
        window: {},
        setTimeout: (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; },
        clearTimeout: id => timers.delete(id),
    };
    vm.runInNewContext(source, context);
    const feedback = context.window.CCSettingsFeedback.create({
        save, isOpen: () => state.open,
        onVisibility: visible => { state.visible = visible; if (visible) state.confirmations++; },
    });
    return { feedback, state, timers };
}

test('confirmation waits for persistence and disappears after its timeout', async () => {
    const pending = deferred();
    const { feedback, state, timers } = setup(() => pending.promise);
    const saving = feedback.saveSettings({ theme: 'cyan' });
    assert.equal(state.visible, false);
    assert.equal(timers.size, 0);
    const saved = { theme: 'cyan' };
    pending.resolve(saved);
    assert.equal(await saving, saved);
    assert.equal(state.visible, true);
    const timer = [...timers.values()][0];
    assert.equal(timer.delay, 2400);
    timer.fn();
    assert.equal(state.visible, false);
    assert.equal(timers.size, 0);
});

test('successive saves restart the confirmation and its timeout', async () => {
    const { feedback, state, timers } = setup();
    await feedback.saveSettings({ uiScale: 1 });
    const firstTimer = [...timers.keys()][0];
    await feedback.saveSettings({ uiScale: 1.1 });
    assert.equal(state.confirmations, 2);
    assert.equal(timers.size, 1);
    assert.equal(timers.has(firstTimer), false);
});

test('a rejected save never confirms success and preserves the error', async () => {
    const error = new Error('disk unavailable');
    const { feedback, state, timers } = setup(async () => { throw error; });
    await assert.rejects(feedback.saveSettings({ theme: 'cyan' }), e => e === error);
    assert.equal(state.visible, false);
    assert.equal(timers.size, 0);
});

test('saves outside Settings never show a confirmation on the next opening', async () => {
    const pending = deferred();
    const { feedback, state } = setup(() => pending.promise);
    state.open = false;
    const saving = feedback.saveSettings({ theme: 'cyan' });
    state.open = true;
    pending.resolve({});
    await saving;
    assert.equal(state.visible, false);
});

test('closing and reopening invalidates a pending save from the previous session', async () => {
    const pending = deferred();
    const { feedback, state } = setup(() => pending.promise);
    const saving = feedback.saveSettings({ theme: 'cyan' });
    state.open = false;
    feedback.reset();
    state.open = true;
    feedback.reset();
    pending.resolve({});
    await saving;
    assert.equal(state.visible, false);
});

test('an older completion cannot confirm a newer pending or rejected save', async () => {
    const first = deferred(), second = deferred();
    let calls = 0;
    const { feedback, state } = setup(() => ++calls === 1 ? first.promise : second.promise);
    const savingFirst = feedback.saveSettings({ theme: 'cyan' });
    const savingSecond = feedback.saveSettings({ theme: 'ice' });
    first.resolve({});
    await savingFirst;
    assert.equal(state.visible, false);
    second.reject(new Error('save failed'));
    await assert.rejects(savingSecond);
    assert.equal(state.visible, false);
});

test('direct settings commands use the same confirmation lifecycle', async () => {
    const { feedback, state } = setup();
    assert.equal(await feedback.run(async () => 'Alt+C'), 'Alt+C');
    assert.equal(state.visible, true);
    feedback.reset();
    assert.equal(state.visible, false);
});

test('Escape closes Settings, while Enter, handled keys and open selects do not', () => {
    const app = fs.readFileSync(new URL('../src/main/app.js', import.meta.url), 'utf8');
    const start = app.indexOf('    // Escape closes Settings;');
    const end = app.indexOf('    // Space toggles', start);
    assert.ok(start >= 0 && end > start);
    const listeners = [];
    let closed = 0, open = true;
    vm.runInNewContext(app.slice(start, end), {
        document: {
            addEventListener: (_, fn) => { listeners.push(fn); },
            getElementById: () => ({ classList: { contains: () => open } }),
        },
        closeSettings: () => { closed++; },
    });
    assert.ok(listeners.length >= 2, 'expected the Escape handler and the Tab trap in this block');
    const event = (key, extra = {}) => ({ key, target: { closest: () => null }, preventDefault() {}, ...extra });
    const dispatch = (e) => { for (const fn of listeners) fn(e); };
    dispatch(event('Enter'));
    dispatch(event('Escape', { defaultPrevented: true }));
    dispatch(event('Escape', { isComposing: true }));
    dispatch(event('Escape', { target: { closest: () => ({}) } }));
    assert.equal(closed, 0);
    dispatch(event('Escape'));
    assert.equal(closed, 1);
    open = false;
    dispatch(event('Escape'));
    assert.equal(closed, 1);
});
