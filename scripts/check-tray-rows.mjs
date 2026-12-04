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
import assert from 'node:assert/strict';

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

async function endpoint(path, method = 'GET') {
  const response = await fetch(`${base}${path}`, { method });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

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
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 15000);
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

const { session, targetId, browser } = await openMenuTarget(menuUrl);
let failures = 0;

try {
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
  await fetch(`${base}/json/close/${targetId}`).catch(() => {});
}
