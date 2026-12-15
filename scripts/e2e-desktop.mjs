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

async function main() {
  assert(
    fs.existsSync(exePath),
    `cyberclock.exe is missing at ${exePath}. Build first: cargo build --manifest-path src-tauri/Cargo.toml`,
  );

  const port = await pickFreePort();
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
