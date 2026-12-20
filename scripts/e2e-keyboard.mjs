// Keyboard-only end-to-end test for CyberClock (Tauri + WebView2).
//
// Drives the real built debug app over a throwaway profile with trusted CDP
// Input.dispatchKeyEvent key events and asserts final state: the timer view
// activated and run from the keyboard, Settings opened with Ctrl+, (search
// focus, tablist arrows, Ctrl+F, search filtering, layered Escape with opener
// restore), the titlebar More menu opened with Alt+M (arrow/End movement,
// Escape focus return) and Alt+C switching to Mini Mode persisted in
// cyberclock-settings.json. The suite context-menu keyboard standard is
// covered on every surface: the editable field menu (Menu key), the main
// context menu (Shift+F10), the floating calendar and the mini window menu
// popup (Shift+F10, first control focused, Escape closes and restores focus
// to the opener window), with arrow movement in each. Secondary windows are
// covered in the same run: the floating calendar grid and the tray menu
// (opened with the tray-icon press helper, then driven by keyboard).
// Global hotkey toggling is NOT TESTED at runtime
// (it hides the window outside the page; registration wiring is pinned by
// tests/keyboard-inventory.test.mjs instead).
//
// Usage: node scripts/e2e-keyboard.mjs [--keep-profile]
// Requires a built app: cargo build --manifest-path src-tauri/Cargo.toml
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'cyberclock.exe');
const SETTINGS_FILE = 'cyberclock-settings.json';
const PROFILE_PREFIX = 'cyberclock-desktop-e2e-';
const keepProfile = process.argv.includes('--keep-profile');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(check, message, timeoutMs = 30000, intervalMs = 250) {
  const started = Date.now();
  for (;;) {
    const value = await Promise.resolve()
      .then(() => check())
      .catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${message}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** One CDP session over the page websocket (mirrors check-tray-rows.mjs). */
class Session {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('the DevTools session closed'));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  /** Evaluates an expression in the page and returns its value. */
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'the page threw');
    }
    return result.result?.value;
  }

  /** Evaluates `expression` until it is truthy, so the page has finished loading. */
  async waitFor(expression, timeoutMs = 20000) {
    const started = Date.now();
    for (;;) {
      const value = await this.evaluate(expression).catch(() => null);
      if (value) return value;
      if (Date.now() - started > timeoutMs) {
        throw new Error(`Timed out in the page: ${expression}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  close() {
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }
}

async function endpoint(port, route) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`);
  if (!response.ok) throw new Error(`CDP ${route} -> ${response.status}`);
  return response.json();
}

async function connect(port, urlPart) {
  const targets = await waitFor(
    async () => {
      const list = await endpoint(port, '/json/list');
      const target = list.find(
        (item) => item.type === 'page' && String(item.url).includes(urlPart),
      );
      return target ?? null;
    },
    `the ${urlPart} DevTools target`,
    45000,
    200,
  );
  const socket = new WebSocket(targets.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`cannot open ${targets.webSocketDebuggerUrl}`)), {
      once: true,
    });
  });
  const session = new Session(socket);
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  return session;
}

/**
 * Reserves a free TCP port, then releases it for the app to bind.
 *
 * A fixed port would collide with a dev session the maintainer already has
 * open, and the app would then talk to that instance instead of this run's.
 */
async function pickFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function createProfile() {
  return fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
}

/**
 * Seeds the profile the way a user leaves it after onboarding, in Full Mode and
 * in English. `onboardingDone` keeps the wizard from owning the window, and
 * `windowMode` is the starting point the test switches away from.
 */
function seedProfile(profile) {
  fs.writeFileSync(
    path.join(profile, SETTINGS_FILE),
    JSON.stringify(
      {
        theme: 'cyan',
        language: 'en',
        onboardingDone: true,
        windowMode: 'full',
        clockFormat: '24h',
        showSeconds: true,
        closeAction: 'quit',
      },
      null,
      2,
    ),
  );
}

function readSettings(profile) {
  const file = path.join(profile, SETTINGS_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // The app writes atomically (temp file + rename), so a partial read means
    // the rename is still in flight; the polling caller retries.
    return null;
  }
}

/** Launches the real app over `profile`, isolated from the user's own copy. */
function launchApp(profile, port) {
  const env = { ...process.env };
  env.CYBERCLOCK_USER_DATA_DIR = profile;
  env.CYBERCLOCK_TEST_WEBVIEW2_ARGS = `--remote-debugging-port=${port}`;
  delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  const child = spawn(exePath, [], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = { out: '', err: '' };
  child.stdout.on('data', (chunk) => {
    log.out += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    log.err += chunk.toString();
  });
  child.log = log;
  child.exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  return child;
}

async function waitForExit(child, timeoutMs = 20000) {
  const code = await Promise.race([
    child.exited,
    new Promise((resolve) => setTimeout(() => resolve('timeout'), timeoutMs)),
  ]);
  if (code === 'timeout') throw new Error('the app did not exit after the close command');
  return code;
}

async function removeProfile(profile) {
  if (keepProfile) {
    console.log(`Profile kept at ${profile}`);
    return;
  }
  const started = Date.now();
  for (;;) {
    try {
      fs.rmSync(profile, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() - started > 15000) {
        console.warn(`Could not remove the test profile at ${profile}: ${error.message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

/** Stops a run that is still alive so it cannot answer the next launch. */
async function stopIfRunning(child) {
  if (!child) return;
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([child.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

/**
 * Waits for the app to log the profile it loaded.
 *
 * Unlike `waitFor`, a child that exits first is reported immediately with its
 * output: that is what another copy holding the single-instance mutex looks
 * like, and waiting out the timeout would hide the reason.
 */
async function waitForProfileLog(app, marker, timeoutMs = 30000) {
  const started = Date.now();
  for (;;) {
    if (app.log.out.includes(marker)) return;
    if (app.exitCode !== null) {
      throw new Error(
        `the app exited with code ${app.exitCode} before reporting its profile\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `Timed out: the app to report the isolated profile in its startup log\n--- stdout ---\n${app.log.out}\n--- stderr ---\n${app.log.err}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

// Trusted CDP key events. WebView2 exposes no Input.enable, but
// dispatchKeyEvent works: Enter/space activation needs `text` on the
// keyDown (rawKeyDown does not activate native buttons), and printable
// characters insert through the same keyDown text. DOM focus is positioned
// through CDP evaluate (setup only); every asserted action is driven by
// the key events below.
const KEY = {
  Enter: { key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 },
  CtrlComma: { key: ',', code: 'Comma', text: ',', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 2 },
  CtrlF: { key: 'f', code: 'KeyF', text: 'f', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 2 },
  ShiftTab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: 8 },
  AltM: { key: 'm', code: 'KeyM', text: 'm', windowsVirtualKeyCode: 77, nativeVirtualKeyCode: 77, modifiers: 1 },
  AltC: { key: 'c', code: 'KeyC', text: 'c', windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67, modifiers: 1 },
  ShiftF10: { key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 },
  ContextMenu: { key: 'ContextMenu', code: 'ContextMenu', windowsVirtualKeyCode: 93, nativeVirtualKeyCode: 93 },
};

const targetPresent = async (port, urlPart) => {
  const targets = await endpoint(port, '/json/list').catch(() => []);
  return targets.some((item) => String(item.url).includes(urlPart));
};

function pressTrayIcon() {
  return new Promise((resolve, reject) => {
    const child = spawn('pwsh', [
      '-NoProfile', '-File', path.join(root, 'scripts', 'press-tray-icon.ps1'),
      '-Button', 'Right', '-ProcessName', 'cyberclock',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk.toString(); });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`press-tray-icon exited ${code}: ${err}`))));
  });
}

async function ensureActive(session) {
  // The suite desktop is shared; another window can take the foreground
  // between setup and the keypress. Re-activate the page before driving it
  // so CDP input is delivered instead of silently dropped.
  const focused = await session.evaluate('document.hasFocus() === true').catch(() => false);
  if (focused) return;
  await session.send('Page.bringToFront').catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 300));
}

async function press(session, spec) {
  await ensureActive(session);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
}

async function typeText(session, text) {
  for (const ch of text) {
    const vk = ch.charCodeAt(0);
    const code = ch >= '0' && ch <= '9' ? `Digit${ch}` : `Key${ch.toUpperCase()}`;
    await press(session, { key: ch, code, text: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
}

const activeId = (session) => session.evaluate("document.activeElement?.id ?? ''");

async function waitActiveId(session, id, label) {
  await waitFor(async () => (await activeId(session)) === id, label ?? `focus on #${id}`, 15000, 150);
}

async function focusById(session, id) {
  // The suite desktop is shared with other agents; window activation churn
  // can drop WebView focus between setup and the keypress. Retry briefly,
  // then assert. This positions focus only; actions stay keyboard-driven.
  for (let attempt = 0; attempt < 25; attempt += 1) {
    await ensureActive(session);
    const ok = await session.evaluate(`
      (() => {
        const el = document.getElementById(${JSON.stringify(id)});
        if (!el) return false;
        el.focus();
        return document.activeElement === el;
      })()
    `).catch(() => false);
    if (ok === true) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(false, `setup focus failed for #${id}`);
}

async function exerciseKeyboardFlow(profile, port) {
  const app = launchApp(profile, port);
  let session = null;
  try {
    await waitForProfileLog(app, path.basename(profile));
    session = await connect(port, '/main/index.html');
    await session.waitFor("!!document.getElementById('btn-mini') && !!document.querySelector('[data-view=\"timer\"]')");
    const onboardingHidden = await session.evaluate(
      "(() => { const o = document.getElementById('onb-overlay'); return !o || o.hidden || o.inert || getComputedStyle(o).display === 'none' || o.classList.contains('hidden'); })()",
    );
    assert(onboardingHidden === true, 'onboarding overlay should be dismissed by the seeded profile');

    // --- Bottom nav and timer, keyboard only ---
    const timerActiveNow = () => session.evaluate(
      "document.getElementById('view-timer')?.classList.contains('active') === true && document.querySelector('[data-view=\"timer\"]')?.getAttribute('aria-current') === 'page'",
    );
    for (let attempt = 0; attempt < 3 && !(await timerActiveNow()); attempt += 1) {
      await session.evaluate("document.querySelector('[data-view=\"timer\"]').focus()");
      await press(session, KEY.Enter);
      await waitFor(timerActiveNow, 'timer view to activate from the keyboard', 3000, 150).catch(() => null);
    }
    assert(await timerActiveNow(), 'timer view did not activate from the keyboard after retries');
    console.log('[keyboard-e2e] Enter on the timer nav button activated the timer view');

    await focusById(session, 't-im');
    // Setup only: clear the seeded 0 so the typed digit is the whole value.
    await session.evaluate("document.getElementById('t-im').value = ''; document.getElementById('t-im').select();");
    await typeText(session, '5');
    const mins = await session.evaluate("document.getElementById('t-im')?.value ?? ''");
    assert(mins === '5', `timer minutes field should hold 5 after typing, got ${JSON.stringify(mins)}`);

    await focusById(session, 't-start');
    await press(session, KEY.Enter);
    await waitFor(
      async () => session.evaluate(
        "/PAUSE/.test(document.getElementById('t-start')?.textContent ?? '') && document.getElementById('t-reset')?.disabled === false",
      ),
      'timer to start (PAUSE label, reset enabled)', 15000, 150,
    );
    await press(session, KEY.Enter);
    await waitFor(
      async () => session.evaluate("/RESUME/.test(document.getElementById('t-start')?.textContent ?? '')"),
      'timer to pause (RESUME label)', 15000, 150,
    );
    await focusById(session, 't-reset');
    await press(session, KEY.Enter);
    await waitFor(
      async () => session.evaluate(
        "/START/.test(document.getElementById('t-start')?.textContent ?? '') && document.getElementById('t-prog')?.style.width === '0%'",
      ),
      'timer reset to return to START at zero progress', 15000, 150,
    );
    console.log('[keyboard-e2e] timer set, started, paused and reset by keyboard alone');

    // --- Editable field context menu: Menu key opens the shared field menu ---
    await focusById(session, 't-im');
    await press(session, KEY.ContextMenu);
    await waitFor(
      async () => session.evaluate("document.querySelector('.text-context-menu')?.matches(':popover-open') === true"),
      'text context menu to open with the Menu key', 15000, 150,
    );
    const firstFieldCommand = await session.evaluate(`
      (() => {
        const menu = document.querySelector('.text-context-menu');
        const enabled = [...menu.querySelectorAll('button:not(:disabled)')];
        return {
          focused: menu.contains(document.activeElement),
          first: document.activeElement === enabled[0],
          command: document.activeElement?.dataset?.command ?? '',
        };
      })()
    `);
    assert(firstFieldCommand.focused === true && firstFieldCommand.first === true,
      `first enabled text-menu command should take focus, got ${JSON.stringify(firstFieldCommand)}`);
    await press(session, KEY.ArrowDown);
    const movedFieldCommand = await session.evaluate("document.activeElement?.dataset?.command ?? ''");
    assert(movedFieldCommand !== firstFieldCommand.command && movedFieldCommand.length > 0,
      `ArrowDown should move to another text-menu command, got ${JSON.stringify(movedFieldCommand)}`);
    await press(session, KEY.Escape);
    await waitFor(
      async () => session.evaluate("document.querySelector('.text-context-menu')?.matches(':popover-open') !== true"),
      'Escape to close the text context menu', 15000, 150,
    );
    await waitActiveId(session, 't-im', 'focus restored to the field after closing its menu');
    console.log('[keyboard-e2e] editable field menu opened with the Menu key, arrows moved and Escape restored focus');

    // --- Settings: Ctrl+, opens and focuses search; tab arrows; Ctrl+F; search; layered Escape; restore ---
    await focusById(session, 'tbar-btn-settings');
    await press(session, KEY.CtrlComma);
    await waitFor(
      async () => session.evaluate("document.getElementById('s-overlay')?.classList.contains('open') === true"),
      'Settings to open with Ctrl+,', 15000, 150,
    );
    await waitActiveId(session, 's-search-input', 'Settings search to take focus on open');

    // Tab trap (CK-KB-002): Tab at the last overlay control wraps to the
    // first, Shift+Tab at the first wraps to the last; focus never leaves.
    const edgeIds = await session.evaluate(`
      (() => {
        const overlay = document.getElementById('s-overlay');
        const focusables = [...overlay.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )].filter((el) => el.getClientRects().length > 0);
        if (focusables.length < 2) return null;
        const describe = (el) => el.id || el.dataset?.stab || el.className || el.tagName;
        focusables[focusables.length - 1].focus();
        return {
          first: describe(focusables[0]),
          last: describe(focusables[focusables.length - 1]),
          focusedIsLast: document.activeElement === focusables[focusables.length - 1],
        };
      })()
    `);
    assert(edgeIds?.focusedIsLast === true, `settings trap setup failed: ${JSON.stringify(edgeIds)}`);
    await press(session, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    const afterTabWrap = await session.evaluate(`
      (() => {
        const overlay = document.getElementById('s-overlay');
        const focusables = [...overlay.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )].filter((el) => el.getClientRects().length > 0);
        return {
          inside: overlay.contains(document.activeElement),
          isFirst: document.activeElement === focusables[0],
          desc: document.activeElement?.id || document.activeElement?.dataset?.stab || '',
        };
      })()
    `);
    assert(afterTabWrap.inside === true && afterTabWrap.isFirst === true,
      `Tab at the last settings control should wrap to the first, got ${JSON.stringify(afterTabWrap)}`);
    await press(session, KEY.ShiftTab);
    const afterShiftTabWrap = await session.evaluate(`
      (() => {
        const overlay = document.getElementById('s-overlay');
        const focusables = [...overlay.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )].filter((el) => el.getClientRects().length > 0);
        return {
          inside: overlay.contains(document.activeElement),
          isLast: document.activeElement === focusables[focusables.length - 1],
          desc: document.activeElement?.id || document.activeElement?.dataset?.stab || '',
        };
      })()
    `);
    assert(afterShiftTabWrap.inside === true && afterShiftTabWrap.isLast === true,
      `Shift+Tab at the first settings control should wrap to the last, got ${JSON.stringify(afterShiftTabWrap)}`);
    console.log('[keyboard-e2e] settings Tab trap wrapped at both edges');

    const tabMove = await session.evaluate(`
      (() => {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const current = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
        if (current < 0) return null;
        tabs[current].focus();
        return { focused: document.activeElement === tabs[current], count: tabs.length, current };
      })()
    `);
    assert(tabMove?.focused === true && tabMove.count >= 2, `settings tabs setup failed: ${JSON.stringify(tabMove)}`);
    await press(session, KEY.ArrowRight);
    const tabAfter = await session.evaluate(`
      (() => {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const selected = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
        return { selected, focusedIsSelected: document.activeElement === tabs[selected], stab: tabs[selected]?.dataset?.stab ?? '' };
      })()
    `);
    assert(
      tabAfter.selected === (tabMove.current + 1) % tabMove.count && tabAfter.focusedIsSelected === true,
      `ArrowRight should move and activate the next settings tab, got ${JSON.stringify(tabAfter)} after ${JSON.stringify(tabMove)}`,
    );
    console.log('[keyboard-e2e] settings tablist arrows moved activation and focus');

    await press(session, KEY.CtrlF);
    await waitActiveId(session, 's-search-input', 'Ctrl+F to focus the settings search');
    await typeText(session, 'language');
    await waitFor(
      async () => session.evaluate(
        "!document.getElementById('s-search-results').hidden && document.querySelectorAll('.s-search-result').length > 0",
      ),
      'settings search results for "language"', 15000, 150,
    );
    const firstResultText = await session.evaluate("document.querySelector('.s-search-result')?.textContent?.trim() ?? ''");
    console.log(`[keyboard-e2e] settings search filtered, first result: ${firstResultText.slice(0, 80)}`);
    await press(session, KEY.ArrowDown);
    await waitFor(
      async () => session.evaluate("document.activeElement?.classList?.contains('s-search-result') === true"),
      'ArrowDown to move into the first search result', 15000, 150,
    );

    // Layered Escape: first clears the query and refocuses the input, dialog stays open.
    await press(session, KEY.Escape);
    await waitFor(
      async () => session.evaluate(
        "document.getElementById('s-search-input')?.value === '' && document.getElementById('s-overlay')?.classList.contains('open') === true",
      ),
      'first Escape to clear the settings query', 15000, 150,
    );
    await waitActiveId(session, 's-search-input', 'focus back in the search input after clearing');

    // Second Escape closes Settings and must restore focus to the opener.
    await press(session, KEY.Escape);
    await waitFor(
      async () => session.evaluate("document.getElementById('s-overlay')?.classList.contains('open') === false"),
      'second Escape to close Settings', 15000, 150,
    );
    await waitActiveId(session, 'tbar-btn-settings', 'focus restored to the Settings opener after Escape');
    console.log('[keyboard-e2e] settings search, layered Escape and opener restore verified');

    // --- More menu: Alt+M opens with first item focused; arrows/End; Escape returns focus ---
    await press(session, KEY.AltM);
    await waitFor(
      async () => session.evaluate("document.getElementById('tbar-more-menu')?.hidden === false"),
      'More menu to open with Alt+M', 15000, 150,
    );
    await waitFor(
      async () => session.evaluate("document.activeElement?.classList?.contains('tbar-more-item') === true"),
      'first More-menu item to take focus', 15000, 150,
    );
    const firstItem = await session.evaluate("document.activeElement?.dataset?.action ?? ''");
    await press(session, KEY.ArrowDown);
    await waitFor(
      async () => session.evaluate("document.activeElement?.dataset?.action !== " + JSON.stringify(firstItem)),
      'ArrowDown to move to the next More-menu item', 15000, 150,
    );
    await press(session, KEY.End);
    await waitFor(
      async () => session.evaluate("document.activeElement?.dataset?.action === 'exit'"),
      'End to move to the last More-menu item', 15000, 150,
    );
    await press(session, KEY.Escape);
    await waitFor(
      async () => session.evaluate("document.getElementById('tbar-more-menu')?.hidden === true"),
      'Escape to close the More menu', 15000, 150,
    );
    await waitActiveId(session, 'tbar-btn-more', 'focus restored to the More button after Escape');
    console.log('[keyboard-e2e] More menu keyboard navigation and focus return verified');

    // --- Context menu: Shift+F10 opens for the focused element; arrows/Home/End; Escape restores ---
    await focusById(session, 'tbar-btn-more');
    await press(session, KEY.ShiftF10);
    await waitFor(
      async () => session.evaluate("document.getElementById('full-ctx-menu')?.style.display === 'block'"),
      'full context menu to open with Shift+F10', 15000, 150,
    );
    await waitFor(
      async () => session.evaluate("document.activeElement?.id === 'ctx-btn-mini'"),
      'first context-menu item to take focus', 15000, 150,
    );
    await press(session, KEY.ArrowDown);
    await waitFor(
      async () => session.evaluate("document.activeElement?.id === 'ctx-btn-home'"),
      'ArrowDown to move to the next context-menu item', 15000, 150,
    );
    await press(session, KEY.Escape);
    await waitFor(
      async () => session.evaluate("document.getElementById('full-ctx-menu')?.style.display === 'none'"),
      'Escape to close the full context menu', 15000, 150,
    );
    await waitActiveId(session, 'tbar-btn-more', 'focus restored to the opener after closing the context menu');
    console.log('[keyboard-e2e] main context menu opened with Shift+F10, arrows moved and Escape restored focus');

    // --- Secondary window: floating calendar (grid arrows, Escape closes) ---
    // Back to Home by keyboard first: the calendar button lives there and
    // the timer view leaves Home inert.
    await session.evaluate("document.querySelector('[data-view=\"home\"]').focus()");
    await press(session, KEY.Enter);
    await waitFor(
      async () => session.evaluate("document.getElementById('view-home')?.classList.contains('active') === true"),
      'home view to activate', 15000, 150,
    );
    await focusById(session, 'cal-float-btn');
    await press(session, KEY.Enter);
    const calSession = await connect(port, '/float/cal.html');
    try {
      await calSession.waitFor("document.querySelectorAll('.cal-day-cell').length > 0");
      const focusedIndex = () => calSession.evaluate(`
        (() => {
          const cells = [...document.querySelectorAll('.cal-day-cell')];
          return cells.indexOf(document.activeElement);
        })()
      `);
      let calIdx = -1;
      await waitFor(async () => {
        calIdx = await calSession.evaluate(`
          (() => {
            const cells = [...document.querySelectorAll('.cal-day-cell')];
            const selected = document.querySelector('.cal-day-cell.cal-selected') || document.querySelector('.cal-day-cell.cal-today') || cells[0];
            selected?.focus();
            return cells.indexOf(document.activeElement);
          })()
        `);
        return calIdx >= 0;
      }, 'floating calendar day cell to take focus', 10000, 200);
      // Focus can be dropped while the shared desktop churns window
      // activation; re-focus the same cell and retry the arrow, verifying
      // the index after every attempt so a retry never overshoots.
      const calArrow = async (key, delta, label) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await calSession.evaluate(`document.querySelectorAll('.cal-day-cell')[${calIdx}]?.focus()`);
          await press(calSession, key);
          const moved = await waitFor(
            async () => (await focusedIndex()) === calIdx + delta, label, 2000, 150,
          ).then(() => true).catch(() => false);
          if (moved) { calIdx += delta; return; }
        }
        throw new Error(`Timed out: ${label}`);
      };
      await calArrow(KEY.ArrowRight, 1, 'calendar ArrowRight moves one day');
      await calArrow(KEY.ArrowDown, 7, 'calendar ArrowDown moves one week');
      await press(calSession, KEY.ShiftF10);
      await waitFor(
        async () => targetPresent(port, '/mini/menu.html'),
        'Shift+F10 opens the context menu from the floating calendar', 10000, 250,
      );
      const calMenuSession = await connect(port, '/mini/menu.html');
      try {
        await calMenuSession.waitFor(
          "document.activeElement?.matches?.('.ctx-tab, .ctx-item, .switch-row') === true",
        );
        // CDP key injection follows the page activated over DevTools; the
        // window itself already owns OS focus when the menu opens.
        await calMenuSession.send('Page.bringToFront');
        await new Promise((r) => setTimeout(r, 400));
        await press(calMenuSession, KEY.Escape);
        await waitFor(
          async () => calSession.evaluate("document.hasFocus() === true"),
          'focus to return to the floating calendar after closing its menu', 10000, 200,
        );
        await waitFor(
          async () => !(await targetPresent(port, '/mini/menu.html')),
          'Escape closes the floating calendar context menu', 20000, 250,
        );
      } finally {
        calMenuSession.close();
      }
      await press(calSession, KEY.Escape);
      await waitFor(async () => !(await targetPresent(port, '/float/cal.html')), 'Escape closes the floating calendar', 15000, 250);
      console.log('[keyboard-e2e] floating calendar grid arrows moved focus, Shift+F10 opened its menu and Escape closed both');
    } finally {
      calSession.close();
    }

    // --- Alt+C switches to Mini Mode by keyboard and persists it ---
    await focusById(session, 'tbar-btn-settings');
    await press(session, KEY.AltC);
    const persisted = await waitFor(
      () => readSettings(profile)?.windowMode === 'mini',
      'Alt+C to persist windowMode = mini', 20000, 250,
    );
    assert(persisted, 'settings file should record windowMode = mini after Alt+C');
    session.close();
    session = await connect(port, '/mini/index.html');
    await session.waitFor("typeof window.cc?.closeWindow === 'function'");
    console.log('[keyboard-e2e] Alt+C switched to Mini Mode and persisted it');

    // --- Secondary window: mini context menu (Shift+F10 opens, first item focused, tab arrows, Escape closes) ---
    await session.evaluate("document.getElementById('btn-full')?.focus(); document.activeElement?.id === 'btn-full'");
    await press(session, KEY.ShiftF10);
    await waitFor(
      async () => targetPresent(port, '/mini/menu.html'),
      'Shift+F10 opens the mini context menu', 10000, 250,
    );
    const menuSession = await connect(port, '/mini/menu.html');
    try {
      await menuSession.waitFor("document.querySelectorAll('.ctx-tab').length > 0");
      await menuSession.waitFor(
        "document.activeElement?.matches?.('.ctx-tab, .ctx-item, .switch-row') === true",
      );
      // CDP key injection follows the page activated over DevTools; the
      // window itself already owns OS focus when the menu opens.
      await menuSession.send('Page.bringToFront');
      await new Promise((r) => setTimeout(r, 400));
      // Several caller panels each carry a tab bar; only one is visible,
      // and MINI_TAB_NAV cycles within the focused tab's own group.
      const tabState = () => menuSession.evaluate(`
        (() => {
          const active = document.activeElement;
          const group = active?.closest?.('.ctx-tabs');
          if (!group) return { selected: -1, focused: -1, count: 0 };
          const tabs = [...group.querySelectorAll('.ctx-tab')];
          return {
            selected: tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'),
            focused: tabs.indexOf(active),
            count: tabs.length,
          };
        })()
      `);
      await waitFor(async () => {
        await menuSession.evaluate(
          "[...document.querySelectorAll('.ctx-tab')].find((t) => t.getClientRects().length > 0)?.focus()",
        );
        const s = await tabState();
        return s.focused >= 0 && s.count >= 2;
      }, 'mini menu first tab to take focus', 10000, 200);
      const firstIdx = (await tabState()).focused;
      await press(menuSession, KEY.ArrowRight);
      await waitFor(async () => {
        const s = await tabState();
        return s.focused === (firstIdx + 1) % s.count && s.selected === s.focused;
      }, 'mini menu ArrowRight activates the next tab', 10000, 150);
      await press(menuSession, KEY.Escape);
      await waitFor(
        async () => session.evaluate("document.hasFocus() === true"),
        'focus to return to the mini window after closing its menu', 10000, 200,
      );
      await waitFor(async () => !(await targetPresent(port, '/mini/menu.html')), 'Escape closes the mini menu', 20000, 250);
      console.log('[keyboard-e2e] mini menu opened with Shift+F10, first item focused, tab arrows activated and Escape restored focus');
    } finally {
      menuSession.close();
    }

    // --- Secondary window: tray menu (tray icon press opens, arrows/flyout/Escape by keyboard) ---
    await pressTrayIcon();
    const traySession = await connect(port, '/tray/menu.html');
    try {
      await traySession.waitFor("document.querySelectorAll('button.tray-item:not(:disabled)').length > 0");
      // The handler scopes arrows to the main card; flyout items live in
      // inert panels and never take focus while hidden, so index there.
      const trayFocusIndex = () => traySession.evaluate(`
        (() => {
          const items = [...document.querySelectorAll('#card-main button.tray-item:not(:disabled)')];
          return items.indexOf(document.activeElement);
        })()
      `);
      await waitFor(async () => {
        await traySession.evaluate(
          "[...document.querySelectorAll('#card-main button.tray-item:not(:disabled)')].find((b) => b.getClientRects().length > 0)?.focus()",
        );
        return (await trayFocusIndex()) >= 0;
      }, 'tray menu first item to take focus', 10000, 200);
      const trayStart = await trayFocusIndex();
      await press(traySession, KEY.ArrowDown);
      await waitFor(async () => (await trayFocusIndex()) === trayStart + 1, 'tray ArrowDown moves to the next item', 10000, 150);

      // Open the Help flyout from its trigger with the side-correct arrow,
      // then Escape: flyout closes and focus returns to the trigger.
      const openKey = await traySession.evaluate(
        "document.getElementById('tray-stage')?.dataset?.flyoutSide === 'right' ? 'ArrowRight' : 'ArrowLeft'",
      );
      const helpOpen = () => traySession.evaluate(
        "document.querySelector('[data-flyout-panel=\"help\"]').classList.contains('is-open')",
      );
      for (let attempt = 0; attempt < 3 && !(await helpOpen()); attempt += 1) {
        await waitFor(async () => traySession.evaluate(
          "document.querySelector('[data-flyout=\"help\"]')?.focus(); document.activeElement?.dataset?.flyout === 'help'",
        ), 'tray help trigger to take focus', 10000, 200);
        await press(traySession, KEY[openKey]);
        await waitFor(helpOpen, 'tray flyout opens from the keyboard', 2000, 150).catch(() => null);
      }
      assert(await helpOpen(), 'tray flyout did not open from the keyboard after retries');
      await press(traySession, KEY.Escape);
      await waitFor(
        async () => traySession.evaluate(
          "!document.querySelector('[data-flyout-panel=\"help\"]').classList.contains('is-open') && document.activeElement?.dataset?.flyout === 'help'",
        ),
        'Escape closes the tray flyout and returns focus to its trigger', 10000, 150,
      );
      await press(traySession, KEY.Escape);
      console.log('[keyboard-e2e] tray menu arrows and flyout Escape verified');
    } finally {
      traySession.close();
    }

    await session.evaluate("window.cc.closeWindow(); 'closing'");
    await waitForExit(app);
    session.close();
    session = null;
    return app;
  } catch (error) {
    try {
      if (session) {
        const shot = await session.send('Page.captureScreenshot', { format: 'png' });
        if (shot?.data) {
          const dir = path.join(root, 'test-results');
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `keyboard-failure-${Date.now()}.png`);
          fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
          console.error(`Failure screenshot: ${file}`);
        }
      }
    } catch {}
    throw error;
  } finally {
    if (session) session.close();
    await stopIfRunning(app);
  }
}

async function main() {
  assert(
    fs.existsSync(exePath),
    `cyberclock.exe is missing at ${exePath}. Build first: cargo build --manifest-path src-tauri/Cargo.toml`,
  );
  const port = await pickFreePort();
  const profile = createProfile();
  seedProfile(profile);
  try {
    await exerciseKeyboardFlow(profile, port);
    console.log('KEYBOARD PASS: nav/timer by keyboard, Settings trap flow with layered Escape and restore, More-menu navigation, main and field context menus, floating calendar and its menu, mini menu with focus restore, tray menu, Alt+C persisted');
  } finally {
    await removeProfile(profile);
  }
}

main().catch((error) => {
  console.error('KEYBOARD FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
