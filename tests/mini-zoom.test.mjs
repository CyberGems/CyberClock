import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const helper = fs.readFileSync(new URL('../src/shared/mini-zoom.js', import.meta.url), 'utf8');

for (const [surface, htmlPath, scriptPath, rootId] of [
    ['Settings', '../src/main/index.html', '../src/main/app.js', 's-mini-zoom'],
    ['context menu', '../src/mini/menu.html', '../src/mini/menu.js', 'mini-zoom-options'],
]) {
    function setup() {
        const html = fs.readFileSync(new URL(htmlPath, import.meta.url), 'utf8');
        const values = [...html.matchAll(/data-mini-zoom="([^"]+)"/g)].map(match => Number(match[1]));
        assert.deepEqual(values, [0.75, 1, 1.25, 1.5, 2]);
        const buttons = values.map(value => {
            const button = new EventTarget();
            const classes = new Set();
            button.dataset = { miniZoom: String(value) };
            button.attributes = {};
            button.classList = { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) };
            button.setAttribute = (name, value) => { button.attributes[name] = value; };
            button.selected = () => classes.has('active');
            return button;
        });
        const root = { querySelectorAll: () => buttons };
        const saves = [];
        const context = vm.createContext({
            window: { cc: { saveSettings: value => saves.push(value) } },
            document: { getElementById: id => { assert.equal(id, rootId); return root; } },
            currentCfg: {},
        });
        vm.runInContext(helper, context);
        const script = fs.readFileSync(new URL(scriptPath, import.meta.url), 'utf8');
        const binding = script.match(/window\.ccMiniZoom\.bind\(document\.getElementById\(['"][^'"]+['"]\),[\s\S]*?\n    \}\);/);
        assert.ok(binding, 'The shipped surface binds the shared selector');
        vm.runInContext(binding[0], context);
        return { buttons, root, saves, sync: context.window.ccMiniZoom.sync };
    }

    test(`${surface}: selecting every zoom saves its factor and exposes one selection`, () => {
        const ui = setup();
        for (const button of ui.buttons) {
            button.dispatchEvent(new Event('click'));
            assert.equal(ui.saves.at(-1).miniZoom, Number(button.dataset.miniZoom));
            assert.deepEqual(ui.buttons.filter(item => item.selected()), [button]);
            assert.deepEqual(ui.buttons.filter(item => item.attributes['aria-pressed'] === 'true'), [button]);
        }
    });

    test(`${surface}: reopening restores saved zoom without saving again`, () => {
        const ui = setup();
        for (const zoom of [0.75, 1, 1.25, 1.5, 2]) {
            ui.sync(ui.root, zoom);
            assert.equal(Number(ui.buttons.find(button => button.selected()).dataset.miniZoom), zoom);
        }
        ui.sync(ui.root, undefined);
        assert.equal(ui.buttons[1].selected(), true);
        assert.equal(ui.saves.length, 0);
    });

    test(`${surface}: legacy zoom stays unchanged until a new percentage is chosen`, () => {
        const ui = setup();
        for (const zoom of [0.5, 4]) {
            ui.sync(ui.root, zoom);
            assert.equal(ui.buttons.some(button => button.selected()), false);
            assert.equal(ui.buttons.some(button => button.attributes['aria-pressed'] === 'true'), false);
        }
        assert.equal(ui.saves.length, 0);
    });
}

test('Mini bounds ignore skin decoration overflow throughout a reveal', () => {
    const source = fs.readFileSync(new URL('../src/mini/mini.js', import.meta.url), 'utf8');
    const measure = source.slice(source.indexOf('    function measureBaseSize()'),
        source.indexOf('    function getCurrentTargetSize()'));
    for (const zoom of [0.75, 1, 1.25, 1.5, 2]) {
        for (const hidden of [28, 17.5, 0]) {
            // Skin 8 has a rotating layer twice as large as its border box.
            const width = 284.5 - 2 * hidden;
            const shell = {
                scrollWidth: Math.round(width * 1.5),
                scrollHeight: 52,
                getBoundingClientRect: () => ({ width: width * zoom, height: 36 * zoom }),
            };
            const context = {
                document: { getElementById: () => shell },
                zoomFactor: () => zoom,
                getComputedStyle: () => ({ getPropertyValue: () => hidden + 'px' }),
            };
            const size = vm.runInNewContext(measure + '\nmeasureBaseSize()', context);
            assert.equal(size.w, 285);
            assert.equal(size.h, 36);
        }
    }
});
