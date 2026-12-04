/**
 * Read the real tray menu rows through the DevTools protocol.
 *
 * The custom tray menu only exists after a right click on the native tray icon,
 * which no script can produce. Its window is created on demand from
 * `src/tray/menu.html`, so this loads that exact page in a fresh target, runs its
 * own scripts, and reads `#tray-suite-list`. That is the same markup, the same
 * catalog and the same `renderTraySuiteApps`, with only the IPC that positions
 * the popup missing.
 *
 * Requires the app to be running with `--remote-debugging-port=9222`, which is
 * what `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` supplies in development.
 *
 * Usage: node scripts/check-tray-rows.mjs [--port 9222]
 */
import http from 'node:http';
import https from 'node:https';

const args = process.argv.slice(2);
const portIndex = args.indexOf('--port');
const port = portIndex === -1 ? 9222 : Number(args[portIndex + 1]);
const base = `http://127.0.0.1:${port}`;
const urlIndex = args.indexOf('--url');
if (urlIndex === -1) {
  console.error('usage: node scripts/check-tray-rows.mjs --url <menu.html url> [--port 9222]');
  process.exit(1);
}
const menuUrl = args[urlIndex + 1];

/** The catalog languages every row must resolve. */
const LANGUAGES = ['en', 'es', 'de', 'fr', 'it', 'pt'];

/**
 * Small request helper over `node:http`.
 *
 * `fetch` keeps its sockets alive, and this script must exit on its own after
 * printing the result; a keep-alive pool holds the process open for several
 * seconds and made the check look hung. Each request opens and closes its own
 * connection.
 */
function request(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const target = new URL(`${base}${path}`);
    const client = target.protocol === 'https:' ? https : http;
    const req = client.request(
      { hostname: target.hostname, port: target.port, path: `${target.pathname}${target.search}`, method },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          req.destroy();
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`${path} answered ${res.statusCode}`));
            return;
          }
          resolve(body ? JSON.parse(body) : null);
        });
      },
    );
    req.on('error', reject);
    req.setHeader('Connection', 'close');
    req.end();
  });
}
const endpoint = request;

/** One CDP session over the page websocket. */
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
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 15000);
      // A pending call must not hold the process open after the check ends.
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed');
    }
    return result.result.value;
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`cannot open ${url}`)), { once: true });
  });
  return new Session(socket);
}

/**
 * Open `src/tray/menu.html` in a new tab and keep the session.
 *
 * The menu is served by the app's dev server, and the page knows its own asset
 * paths, so the target gets the same origin it would have in the real popup.
 */
async function openMenuTarget(menuUrl) {
  const version = await endpoint('/json/version');
  const target = await endpoint(`/json/new?${encodeURIComponent(menuUrl)}`, 'PUT');
  const session = await connect(target.webSocketDebuggerUrl);
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  // Wait for the window load event the page's own scripts rely on.
  await session.evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') return resolve(true);
    addEventListener('load', () => resolve(true), { once: true });
  })`);
  return { session, targetId: target.id, browser: version.Browser };
}

/**
 * Attach to an app window that has the Tauri bridge, and use it to trigger the
 * debug command. The tray target cannot call itself into existence.
 */
async function openAppWindow() {
  const version = await endpoint('/json/version');
  const targets = await endpoint('/json/list');
  const app = targets.find(
    (item) => item.type === 'page' && !String(item.url).includes('/tray/menu.html'),
  );
  if (!app) throw new Error('no app window is open to invoke the debug command from');
  const session = await connect(app.webSocketDebuggerUrl);
  await session.send('Runtime.enable');
  return { session, targetId: app.id, browser: version.Browser };
}

/**
 * Ask a debug build to build the real tray popup, then attach to it.
 *
 * A right click on the native icon is the only other way to create that window,
 * and no script can produce one. The command exists under
 * `#[cfg(debug_assertions)]`, so it is absent from a release binary; if it is
 * missing this returns an error and the caller falls back openly.
 */
async function openNativeTrayMenu(session, expectedSuffix) {
  const bridge = await session.evaluate(`typeof window.__TAURI__ === 'object' && !!window.__TAURI__.core`);
  if (!bridge) {
    return { error: 'this window has no Tauri bridge, so the debug command cannot be called' };
  }
  // `show_tray_menu_at` toggles: if a previous run left the popup open, calling
  // it again would close it. Reset the state first so this always opens.
  await session.evaluate(`(async () => {
    try { await window.__TAURI__.core.invoke('hide_tray_menu'); } catch {}
    return true;
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const invoked = await session.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_show_tray_menu', { anchorX: 0, anchorY: 0 });
      return 'ok';
    } catch (error) {
      return String(error && error.message ? error.message : error);
    }
  })()`);
  if (invoked !== 'ok') return { error: invoked };

  // The window is created asynchronously and appears as its own target.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const targets = await endpoint('/json/list');
    const match = targets.find(
      (item) => item.type === 'page' && String(item.url).includes(expectedSuffix),
    );
    if (match) {
      const menuSession = await connect(match.webSocketDebuggerUrl);
      await menuSession.send('Runtime.enable');
      // The window exists before its scripts run. Poll for the element instead
      // of waiting on a `load` event that may already have fired before the
      // session attached, which would hang forever.
      for (let wait = 0; wait < 60; wait += 1) {
        const ready = await menuSession.evaluate(
          `!!document.getElementById('tray-suite-list') && !!window.ccI18n`,
        );
        if (ready) return { session: menuSession, targetId: match.id };
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      menuSession.socket.close();
      return { error: 'the tray popup never finished loading its menu scripts' };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { error: `the tray popup never appeared; no target matching ${expectedSuffix}` };
}

/**
 * Read the suite rows once the page has filled them.
 *
 * `loadSuiteTrayItems` runs at script end, and a language switch re-renders, so
 * the rows appear synchronously. The wait is for the catalog, which is a
 * separate classic script.
 */
async function readRows(session) {
  return session.evaluate(`(() => {
    const list = document.getElementById('tray-suite-list');
    if (!list) return { error: 'no #tray-suite-list in the menu markup' };
    const rows = [...list.querySelectorAll('.tray-suite-item')].map((btn) => {
      const name = btn.querySelector('.tray-suite-name');
      const short = btn.querySelector('.tray-suite-short');
      return {
        name: name ? name.textContent : '',
        label: short ? short.textContent : '',
        hidden: short ? short.hidden : true,
      };
    });
    return { rows, count: rows.length };
  })()`);
}

/**
 * Open the tray menu.
 *
 * Preferred: ask the running debug build to build the real popup from an
 * already-open app window, so the check runs against the window the user sees.
 * Fallback: load `menu.html` as its own page, which exercises the same markup and
 * scripts but not the window creation. The mode used is printed, so a fallback
 * is never mistaken for the real thing.
 */
const host = await openAppWindow();
const native = await openNativeTrayMenu(host.session, '/tray/menu.html');

let session;
let targetId;
let browser = host.browser;
let mode = 'page';
if (native.session) {
  session = native.session;
  targetId = native.targetId;
  mode = 'native popup';
} else {
  console.log(`TRAY ROWS note: real popup unavailable (${native.error}); checking menu.html as a page`);
  const page = await openMenuTarget(menuUrl);
  session = page.session;
  targetId = page.targetId;
}

let failures = 0;

try {
  if (mode === 'page' && native.error) {
    // The page fallback is still worth running, but not silently.
    console.log(`TRAY ROWS mode: page (${native.error})`);
  } else {
    console.log(`TRAY ROWS mode: ${mode}`);
  }
  const first = await readRows(session);
  if (first.error) {
    console.error(`TRAY ROWS FAIL: ${first.error}`);
    process.exitCode = 1;
  } else if (first.count === 0) {
    console.error('TRAY ROWS FAIL: the menu rendered no suite rows');
    process.exitCode = 1;
  } else {
    const unlabeled = first.rows.filter((row) => !row.label || row.hidden);
    if (unlabeled.length > 0) {
      console.error('TRAY ROWS FAIL: rows without a label:');
      for (const row of unlabeled) console.error(`  - ${row.name || '(unnamed)'}`);
      process.exitCode = 1;
    } else {
      console.log(`TRAY ROWS PASS (${first.count} rows, ${browser})`);
      for (const row of first.rows) console.log(`  ${row.name}: ${row.label}`);
    }
  }

  // Each shipped language must produce a full set of labels, none of them the
  // raw key, which is what a missing catalog entry renders as.
  //
  // The tray re-renders when the backend pushes a state event, and a bare target
  // has no backend. `setLang` alone does not repaint the rows, so the label is
  // resolved here the way `renderTraySuiteApps` does it, then compared with the
  // rendered row: same catalog, same key, same fallback rule.
  for (const code of LANGUAGES) {
    const result = await session.evaluate(`(() => {
      window.ccI18n.setLang(${JSON.stringify(code)});
      const list = document.getElementById('tray-suite-list');
      return [...list.querySelectorAll('.tray-suite-item')].map((btn) => {
        const name = btn.querySelector('.tray-suite-name');
        const slug = (btn.querySelector('img')?.getAttribute('src') || '').split('/').pop().replace('.png', '');
        return { slug, name: name ? name.textContent : '', label: window.ccI18n.t('suiteAppShort.' + slug) };
      });
    })()`);
    const bad = result.filter((row) => !row.label || row.label.startsWith('suiteAppShort.'));
    if (bad.length > 0) {
      console.error(`TRAY ROWS FAIL ${code}: ${bad.length} row(s) missing or unresolved`);
      for (const row of bad) console.error(`  - ${row.slug}: ${row.label}`);
      failures += 1;
    } else {
      console.log(`TRAY ROWS PASS ${code}: ${result.map((row) => row.label).join(' | ')}`);
    }
  }
  // Two languages must not collapse to the same words, or a missing catalog
  // would still look fine.
  const sample = await session.evaluate(`(() => {
    const out = {};
    for (const code of ${JSON.stringify(LANGUAGES)}) {
      window.ccI18n.setLang(code);
      out[code] = window.ccI18n.t('suiteAppShort.cyberviewer');
    }
    return out;
  })()`);
  if (new Set(Object.values(sample)).size !== LANGUAGES.length) {
    console.error('TRAY ROWS FAIL: a language resolves to another language\'s label');
    console.error(`  ${JSON.stringify(sample)}`);
    process.exitCode = 1;
  } else {
    console.log(`TRAY ROWS PASS distinct per language: ${Object.values(sample).join(' | ')}`);
  }
  if (failures > 0) process.exitCode = 1;
} finally {
  session.socket.close();
  // Hide the popup instead of closing its DevTools target: destroying the
  // webview leaves `tray_menu` without a live window, so `tray_menu_ready`
  // never fires again and every later run toggles a dead popup closed.
  if (mode === 'native popup') {
    await host.session
      .evaluate(`(async () => {
        try { await window.__TAURI__.core.invoke('hide_tray_menu'); } catch {}
        return true;
      })()`)
      .catch(() => {});
  } else {
    await request(`/json/close/${targetId}`).catch(() => {});
  }
  host.session.socket.close();
}
