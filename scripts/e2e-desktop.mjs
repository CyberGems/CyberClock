// Desktop end-to-end test for CyberClock (Tauri + WebView2).
//
// It launches the real built debug app over a throwaway profile, switches from
// Full Mode to Mini Mode by clicking the app's own button through the DevTools
// protocol, proves the change reached `cyberclock-settings.json` on disk, quits
// through the app's own close command and relaunches over the same profile: the
// app must come back in Mini Mode, which can only happen if it read the value
// back from disk.
//
// Why the JSON file is the assertion: it is what the app's settings actually
// are. Checking only the DOM would pass even if the write silently failed.
//
// Why the DevTools port is not left to the environment: a hosted GitHub runner
// starts WebView2 without `--remote-debugging-port` even when
// `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` reaches the process (the investigation
// lives in `.github/workflows/tray-rows.yml`). `CYBERCLOCK_TEST_WEBVIEW2_ARGS`
// passes the same flags through the window builder, which the hosted runner does
// honour. Debug builds only.
//
// Usage: node scripts/e2e-desktop.mjs [--keep-profile]
// Requires a built app: cargo build in src-tauri (the desktop-e2e CI job does it).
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

const KEY = {
  Enter: { key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 },
  ShiftTab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: 8 },
};

async function press(session, spec) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
}

/** Fresh first-run profile: the onboarding wizard owns the window. */
function seedFreshProfile(profile) {
  fs.writeFileSync(
    path.join(profile, SETTINGS_FILE),
    JSON.stringify(
      {
        theme: 'cyan',
        language: 'en',
        onboardingDone: false,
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

function onboardingSnapshot(session) {
  return session.evaluate(`
    (() => {
      const overlay = document.getElementById('onb-overlay');
      const modal = document.getElementById('onb-modal');
      const body = modal.querySelector('.onb-body');
      const footer = modal.querySelector('.onb-footer');
      return {
        hidden: overlay.hidden,
        appInert: document.querySelector('.app').inert,
        labelledby: modal.getAttribute('aria-labelledby'),
        step: [...modal.querySelectorAll('[data-onb-step]')].find((p) => !p.hidden)?.dataset.onbStep ?? '',
        active: document.activeElement?.id || document.activeElement?.dataset?.onbFmt || document.activeElement?.tagName || '',
        top: Math.round(modal.getBoundingClientRect().top * 10) / 10,
        height: Math.round(modal.getBoundingClientRect().height * 10) / 10,
        footerTop: Math.round(footer.getBoundingClientRect().top * 10) / 10,
        innerHeight: window.innerHeight,
        errorHidden: document.getElementById('onb-error').hidden,
        errorText: document.getElementById('onb-error').textContent,
        busy: modal.getAttribute('aria-busy'),
        startupPresent: !!document.getElementById('onb-startup'),
        currentDot: modal.querySelector('[data-onb-dot][aria-current="step"]')?.dataset.onbDot ?? '',
        bodyScroll: body.scrollHeight,
        bodyClient: body.clientHeight,
      };
    })()
  `);
}

async function runOnboardingFlow(port) {
  const profile = createProfile();
  seedFreshProfile(profile);
  let app = null;
  let session = null;
  try {
    app = launchApp(profile, port);
    await waitForProfileLog(app, path.basename(profile));
    session = await connect(port, '/main/index.html');
    await session.waitFor(
      "!!document.getElementById('onb-overlay') && document.getElementById('onb-overlay').hidden === false",
    );
    await session.waitFor("document.activeElement?.id === 'onb-step1-title'", 15000);
    // Let the native window finish its first show/resize before measuring.
    await session.evaluate(`
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 250))))
    `);

    const first = await onboardingSnapshot(session);
    assert(first.hidden === false, 'first-run onboarding overlay should be visible');
    assert(first.appInert === true, 'the app behind onboarding should be inert');
    assert(first.labelledby === 'onb-step1-title', `step 1 aria-labelledby should point at its heading, got ${first.labelledby}`);
    assert(first.active === 'onb-step1-title', `initial focus should be on the step heading, got ${first.active}`);
    assert(first.startupPresent === false, 'onboarding must not offer Start with Windows');
    assert(first.currentDot === '0', `step 1 should be marked aria-current, got ${first.currentDot}`);
    assert(first.errorHidden === true, 'the save error should start hidden');

    await press(session, KEY.Enter);
    await session.waitFor("document.activeElement?.id === 'onb-step2-title'", 10000);
    const second = await onboardingSnapshot(session);
    assert(second.step === '1' && second.labelledby === 'onb-step2-title', `Enter should move to step 2, got ${JSON.stringify(second)}`);
    assert(second.height === first.height && second.footerTop === first.footerTop,
      `step 2 must keep the modal height and footer fixed: ${JSON.stringify({ first, second })}`);

    await press(session, KEY.Enter);
    await session.waitFor("document.activeElement?.id === 'onb-step3-title'", 10000);
    const third = await onboardingSnapshot(session);
    assert(third.step === '2' && third.labelledby === 'onb-step3-title', `Enter should move to step 3, got ${JSON.stringify(third)}`);
    assert(third.height === first.height && third.footerTop === first.footerTop,
      `step 3 must keep the modal height and footer fixed: ${JSON.stringify({ first, third })}`);
    assert(third.currentDot === '2', `step 3 should be marked aria-current, got ${third.currentDot}`);

    const edges = await session.evaluate(`
      (() => {
        const overlay = document.getElementById('onb-overlay');
        const list = [...overlay.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )].filter((el) => el.getClientRects().length > 0);
        return { first: list[0]?.id ?? '', last: list[list.length - 1]?.id ?? '' };
      })()
    `);
    assert(edges.first === 'onb-close' && edges.last === 'onb-finish', `unexpected onboarding focus edges: ${JSON.stringify(edges)}`);
    await session.evaluate("document.getElementById('onb-finish').focus(); true");
    await press(session, KEY.Tab);
    await session.waitFor("document.activeElement?.id === 'onb-close'", 10000);
    await press(session, KEY.ShiftTab);
    await session.waitFor("document.activeElement?.id === 'onb-finish'", 10000);

    // A failed completion save keeps the wizard open with a visible error.
    await session.evaluate(`
      window.__origSaveOnboarding = window.cc.saveSettings;
      window.cc.saveSettings = () => Promise.reject(new Error('disk full'));
      document.getElementById('onb-finish').focus();
      true
    `);
    await press(session, KEY.Enter);
    await session.waitFor("document.getElementById('onb-error').hidden === false", 10000);
    const failed = await onboardingSnapshot(session);
    assert(failed.hidden === false, 'a failed save must keep onboarding open');
    assert(failed.errorText.trim().length > 0, 'a failed save must show a localized error');
    assert(failed.busy === null, 'aria-busy must clear after a failed save');
    assert(failed.appInert === true, 'the background must stay inert while onboarding remains open');
    assert(readSettings(profile)?.onboardingDone === false, 'a failed save must not mark onboarding complete on disk');

    await session.evaluate(`
      window.cc.saveSettings = window.__origSaveOnboarding;
      document.getElementById('onb-finish').focus();
      true
    `);
    await press(session, KEY.Enter);
    await session.waitFor("document.getElementById('onb-overlay').hidden === true", 15000);
    await waitFor(() => readSettings(profile)?.onboardingDone === true, 'completion to reach cyberclock-settings.json', 15000);
    await session.waitFor("document.activeElement?.id === 'tbar-btn-settings'", 10000);
    assert((await onboardingSnapshot(session)).appInert === false, 'closing onboarding must release the app background');

    // Replay from Settings > General: search finds the row, the modal reopens
    // at step 1, a choice persists live and Escape closes without resaving.
    await session.evaluate("document.getElementById('tbar-btn-settings').click(); true");
    await session.waitFor("document.getElementById('s-overlay').classList.contains('open')");
    await session.evaluate(`
      (() => {
        const input = document.getElementById('s-search-input');
        input.value = 'welcome guide';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()
    `);
    await session.waitFor(
      "[...document.querySelectorAll('.s-search-result')].some((b) => /welcome guide/i.test(b.textContent || ''))",
      10000,
    );
    await session.evaluate(`
      (() => {
        const input = document.getElementById('s-search-input');
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('s-btn-welcome-guide').click();
        return true;
      })()
    `);
    await session.waitFor("!document.getElementById('onb-overlay').hidden && document.activeElement?.id === 'onb-step1-title'", 10000);
    const replay = await onboardingSnapshot(session);
    assert(replay.hidden === false && replay.step === '0', 'replay should start at step 1');
    assert(replay.errorHidden === true, 'replay should hide any earlier save error');
    assert(replay.labelledby === 'onb-step1-title', 'replay should label the dialog with step 1 heading');

    await press(session, KEY.Enter);
    await session.waitFor("document.activeElement?.id === 'onb-step2-title'", 10000);
    await press(session, KEY.Tab);
    await session.waitFor("document.activeElement?.dataset?.onbFmt === '24h'", 10000);
    await press(session, KEY.Tab);
    await session.waitFor("document.activeElement?.dataset?.onbFmt === '12h'", 10000);
    await press(session, KEY.Enter);
    await waitFor(() => readSettings(profile)?.clockFormat === '12h', 'onboarding choice to persist immediately', 15000);
    await press(session, KEY.Escape);
    await session.waitFor("document.getElementById('onb-overlay').hidden === true", 10000);
    await session.waitFor("document.activeElement?.id === 'tbar-btn-settings'", 10000);
    assert((await onboardingSnapshot(session)).appInert === false, 'closing a replay must release the app background');

    // Quit through the app's own close path so WebView2 releases the
    // DevTools port before the next isolated profile launches on it.
    await session.evaluate("window.cc.closeWindow(); 'closing'");
    await waitForExit(app);
    session.close();
    session = null;
    app = null;
    console.log('E2E PASS: onboarding keyboard flow, stable height, focus trap, save error, completion persistence and Settings replay');
  } finally {
    if (session) session.close();
    await stopIfRunning(app);
    await removeProfile(profile);
  }
}

async function main() {
  assert(
    fs.existsSync(exePath),
    `cyberclock.exe is missing at ${exePath}. Build first: cargo build --manifest-path src-tauri/Cargo.toml`,
  );

  const port = await pickFreePort();
  await runOnboardingFlow(port);
  const profile = createProfile();
  seedProfile(profile);
  let app = null;
  let session = null;
  try {
    app = launchApp(profile, port);

    // Isolation proof: the app itself reports the profile it loaded. The temp
    // folder name is unique per run, so the line can only come from this run.
    const marker = path.basename(profile);
    await waitForProfileLog(app, marker);

    session = await connect(port, '/main/index.html');
    await session.waitFor("!!document.getElementById('btn-mini')");

    // Real interaction: click the app's own Mini Mode button. The click runs
    // the same handler a mouse click does, which invokes the Rust command that
    // persists the mode and shows the mini clock.
    const clicked = await session.evaluate(
      "document.getElementById('btn-mini').click(); 'clicked'",
    );
    assert(clicked === 'clicked', `the Mini Mode button did not run: ${clicked}`);

    const persisted = await waitFor(
      () => readSettings(profile)?.windowMode === 'mini',
      'the mode to reach cyberclock-settings.json',
      15000,
    );
    assert(persisted, 'the settings file should record windowMode = mini');

    // The mini clock is the window that survives the switch; quit from it
    // through the app's own close command, which flushes and exits cleanly.
    session.close();
    session = await connect(port, '/mini/index.html');
    await session.waitFor("typeof window.cc?.closeWindow === 'function'");
    await session.evaluate("window.cc.closeWindow(); 'closing'");
    await waitForExit(app);
    session.close();
    session = null;
    app = null;

    // Restart over the same profile: Mini Mode can only come back if the value
    // was read from disk. The full window must not be created at all.
    app = launchApp(profile, port);
    session = await connect(port, '/mini/index.html');
    const targets = await endpoint(port, '/json/list');
    assert(
      !targets.some((item) => String(item.url).includes('/main/index.html')),
      `Full Mode should not open when the stored mode is mini: ${targets.map((item) => item.url).join(', ')}`,
    );
    const restored = readSettings(profile);
    assert(
      restored?.windowMode === 'mini',
      `the stored mode should still be mini after the restart, got ${restored?.windowMode}`,
    );

    await session.waitFor("typeof window.cc?.closeWindow === 'function'");
    await session.evaluate("window.cc.closeWindow(); 'closing'");
    await waitForExit(app);
    session.close();
    session = null;
    app = null;

    console.log(
      'E2E PASS: isolated profile, Mini Mode clicked in the real app, mode written to disk, mini mode restored after a restart',
    );
  } finally {
    if (session) session.close();
    await stopIfRunning(app);
    await removeProfile(profile);
  }
}

main().catch((error) => {
  console.error('E2E FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
