import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Peek = require('../src/shared/appearance-peek.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('appearance peek holds through a pointer drag past the idle window', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = new Map();
  const win = {
    addEventListener(type, fn) {
      const set = listeners.get(type) || new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type) { for (const fn of [...(listeners.get(type) || [])]) fn(); },
  };
  const classes = new Set();
  const overlay = {
    classList: { add: (n) => classes.add(n), remove: (n) => classes.delete(n) },
  };
  const target = { closest: (selector) => (selector === '#s-overlay' ? overlay : null) };
  const peek = Peek.create({ overlaySelector: '#s-overlay', window: win, document: { querySelectorAll: () => [] } });
  try {
    peek.start(target, { holdPointer: true });
    assert.equal(classes.has('is-peeking'), true);
    peek.start(target);
    t.mock.timers.tick(Peek.PEEK_IDLE_MS + 2000);
    assert.equal(classes.has('is-peeking'), true, 'hold survives the idle timeout');
    win.dispatch('pointerup');
    t.mock.timers.tick(Peek.PEEK_RELEASE_MS);
    assert.equal(classes.has('is-peeking'), false);
    peek.start(target);
    t.mock.timers.tick(Peek.PEEK_IDLE_MS);
    assert.equal(classes.has('is-peeking'), false);
  } finally {
    peek.dispose();
    t.mock.timers.reset();
  }
});

test('new appearance peek helper, CSS and settings hook are wired', () => {
  const html = read('src/main/index.html');
  const app = read('src/main/app.js');
  const css = read('src/main/app.css');
  assert.ok(html.indexOf('../shared/appearance-peek.js') < html.indexOf('src="app.js"'));
  assert.match(app, /CCAppearancePeek\.create\(\{ overlaySelector: '#s-overlay' \}\)/);
  assert.match(app, /clockAppearancePeek\.start\(sw\)/);
  assert.match(app, /clockAppearancePeek\.stop\(\)/);
  assert.match(css, /\.s-overlay\.is-peeking\s*\{[^}]*background:\s*transparent/);
  assert.match(css, /\.s-overlay\.is-peeking \.s-modal/);
});
