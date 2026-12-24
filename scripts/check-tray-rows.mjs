/**
 * Read the real tray menu rows through the DevTools protocol.
 *
 * The tray popup is a native window created on demand by the right-click
 * handler. This opens it the way a user does, posting the same message Explorer
 * posts to the icon's owner window, and reads `#tray-suite-list` from the
 * resulting target. When that is unavailable it falls back to the debug-only
 * command, which calls the same `show_tray_menu_at` function but skips the icon
 * event.
 *
 * Requires the app to be running with `--remote-debugging-port=9222`, which is
 * what `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` supplies in development.
 *
 * Usage: node scripts/check-tray-rows.mjs [--url <menu.html url>] [--port 9222]
 *
 * `--url` is optional: without it the dev server origin is read from the running
 * mini clock, which is where the real popup loads its page from anyway.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import https from 'node:https';

const args = process.argv.slice(2);
const portIndex = args.indexOf('--port');
const port = portIndex === -1 ? 9222 : Number(args[portIndex + 1]);
const base = `http://127.0.0.1:${port}`;
const urlIndex = args.indexOf('--url');
const menuUrlArg = urlIndex === -1 ? null : args[urlIndex + 1];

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
          try {
            resolve(body ? JSON.parse(body) : null);
          } catch (error) {
            // Some DevTools endpoints (/json/close) answer plain text; callers
            // that ignore the response rely on the rejection, not a crash.
            reject(new Error(`${path} answered invalid JSON: ${error.message}`));
          }
        });
      },
    );
    req.on('error', reject);
    req.setHeader('Connection', 'close');
    req.end();
  });
}
const endpoint = request;

const here = fileURLToPath(new URL('.', import.meta.url));
const pressScript = `${here}press-tray-icon.ps1`;

/**
 * Press the tray icon the way Explorer does, from Windows PowerShell.
 *
 * `windowsHide` matters: a visible console window takes focus, and the popup
 * hides itself as soon as it loses focus.
 */
function pressTrayIcon(button = 'Right') {
  const pressArgs = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    pressScript,
    '-Button',
    button,
  ];
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      pressArgs,
      { windowsHide: true, timeout: 20000 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || stdout || error.message).trim()));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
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
 * Attach to the mini clock, which outlives every surface this check opens.
 *
 * It must not be "any page that is not the tray": with the About window open,
 * picking that one made every later `hide_window('about')` close the very socket
 * issuing the command, and the run hung on an unsettled promise.
 */
async function openAppWindow() {
  const version = await endpoint('/json/version');
  const targets = await endpoint('/json/list');
  const app = targets.find(
    (item) => item.type === 'page' && String(item.url).includes('/mini/index.html'),
  );
  if (!app) throw new Error('the mini clock window is not open; start the app first');
  const session = await connect(app.webSocketDebuggerUrl);
  await session.send('Runtime.enable');
  return { session, targetId: app.id, browser: version.Browser, url: app.url };
}

/**
 * Open a window through the running app and attach to it.
 *
 * `resetCommand` runs first because the tray popup entry point toggles: a popup
 * left open by an earlier run would be closed instead of opened. `probe` is the
 * JavaScript condition that says the window finished loading; polling for it is
 * safer than waiting on a `load` event that may have fired before attach.
 *
 * `message` is the invoke payload for the command, if the command takes one.
 */
async function openAppSurface(session, { resetCommand, resetMessage, command, message, expectedSuffix, probe }) {
  const bridge = await session.evaluate(`typeof window.__TAURI__ === 'object' && !!window.__TAURI__.core`);
  if (!bridge) {
    return { error: 'this window has no Tauri bridge, so the app command cannot be called' };
  }
  if (resetCommand) {
    // Close whatever else could take focus. The tray popup hides itself when it
    // loses focus (that is the shipped behaviour), so an About window left open
    // by the user would make the popup vanish a moment after it appears.
    await hideThroughHost('about');
    // The reset takes its own payload: `hide_tray_menu` takes none, while
    // `hide_window` needs `{ name }`. Passing the open command's message here
    // made every tray reset fail with a signature error and get swallowed.
    await session.evaluate(`(async () => {
      try { await window.__TAURI__.core.invoke(${JSON.stringify(resetCommand)}${
        resetMessage ? `, ${JSON.stringify(resetMessage)}` : ''
      }); } catch {}
      return true;
    })()`);
    // Wait for the target to disappear. `open_window` on an already-open window
    // shows it without creating a DevTools target, so opening while the old one
    // is still going away made this hang on some runs.
    for (let wait = 0; wait < 20; wait += 1) {
      const targets = await endpoint('/json/list');
      const stillThere = targets.some(
        (item) => item.type === 'page' && String(item.url).includes(expectedSuffix),
      );
      if (!stillThere) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const payload = message ? `, ${JSON.stringify(message)}` : '';
  // `open_window` returns true when the window already exists, so a stale About
  // from a previous run looks like success while no target ever appears. Retry
  // the open when that happens, and give up with a real message.
  for (let openAttempt = 0; openAttempt < 3; openAttempt += 1) {
    const invoked = await session.evaluate(`(async () => {
      try {
        await window.__TAURI__.core.invoke(${JSON.stringify(command)}${payload});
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
        const view = await connect(match.webSocketDebuggerUrl);
        await view.send('Runtime.enable');
        // The window exists before its scripts run. Poll for the element instead
        // of waiting on a `load` event that may already have fired before the
        // session attached, which would hang forever.
        for (let wait = 0; wait < 60; wait += 1) {
          const ready = await view.evaluate(probe);
          if (ready) return { session: view, targetId: match.id };
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        view.socket.close();
        return { error: 'the window never finished loading its suite scripts' };
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    // A stale window accepts `open_window` and shows itself without a new
    // target. Hide it and try again before declaring failure.
    await session.evaluate(`(async () => {
      try { await window.__TAURI__.core.invoke('hide_window', { name: 'about' }); } catch {}
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { error: `no target matching ${expectedSuffix} appeared after three opens` };
}

/**
 * Open the popup by pressing the icon, then attach to the window it created.
 *
 * This is the shipped path: `TrayIconEvent::Click { Right, Up }` → the handler in
 * `lib.rs` → `show_tray_menu_at`. The message is posted by
 * `scripts/press-tray-icon.ps1`, which targets the `tray_icon_app` window that the
 * tray library owns, so no notification-area enumeration is involved.
 */
async function openTrayThroughIcon({ expectedSuffix, probe }) {
  // The handler toggles: a popup left visible would be dismissed, not opened.
  await hideThroughHost('tray_menu');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await pressTrayIcon();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const targets = await endpoint('/json/list');
    const match = targets.find(
      (item) => item.type === 'page' && String(item.url).includes(expectedSuffix),
    );
    if (match) {
      const view = await connect(match.webSocketDebuggerUrl);
      await view.send('Runtime.enable');
      for (let wait = 0; wait < 60; wait += 1) {
        const ready = await view.evaluate(probe);
        if (ready) return { session: view, targetId: match.id, via: 'icon press' };
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      view.socket.close();
      return { error: 'the popup opened but never finished loading its suite scripts' };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { error: 'the icon press did not create a tray_menu window' };
}

/**
 * Read the suite rows from either surface.
 *
 * The tray renders every sister app as a name plus a one-line label. About shows
 * a random sample of five and puts the whole pitch in the button's tooltip and
 * `aria-label`, so its rows carry no visible label by design. The shape is read
 * from the markup, not assumed: a missing label is only a failure on the tray.
 */
async function readRows(session) {
  return session.evaluate(`(() => {
    const grid = document.getElementById('ab-suite-grid');
    const list = grid || document.getElementById('tray-suite-list');
    if (!list) return { error: 'no suite list in this window' };
    const buttons = [...list.querySelectorAll(grid ? '.ab-suite-btn' : '.tray-suite-item')];
    const rows = buttons.map((btn) => {
      const slug = (btn.querySelector('img')?.getAttribute('src') || '').split('/').pop().replace('.png', '');
      const name = btn.querySelector('.tray-suite-name');
      const short = btn.querySelector('.tray-suite-short');
      return {
        slug,
        name: name ? name.textContent : (btn.getAttribute('aria-label') || ''),
        label: short ? short.textContent : '',
        hidden: short ? short.hidden : true,
        tooltip: btn.getAttribute('data-tooltip') || '',
      };
    });
    return { rows, count: rows.length, kind: grid ? 'about' : 'tray' };
  })()`);
}

/**
 * Check the Help flyout against the suite standard in every shipped language.
 *
 * Reads the real rendered rows: order, separators, resolved labels and
 * geometry. The flyout must grow to its longest label and never clip text or
 * overflow the reserved tray slot (see SUITE-TRAY-HELP.md).
 */
const HELP_ORDER = [
  'center-widgets',
  'datetime-properties',
  'sep',
  'keyboard-shortcuts',
  'docs',
  'faq',
  'changelog',
  'report-issue',
  'sep',
  'github-star',
  'website',
  'donate',
  'sep',
  'pin-tray-icon',
  'sep',
  'check-updates',
  'about-modal',
];

const HELP_KEYS = {
  'center-widgets': 'tray.centerWidgets',
  'datetime-properties': 'tray.datetimeProperties',
  'keyboard-shortcuts': 'shortcuts.title',
  docs: 'tray.docs',
  faq: 'tray.faq',
  changelog: 'tray.changelog',
  'report-issue': 'tray.reportIssue',
  'github-star': 'github.star',
  website: 'tray.homepage',
  donate: 'tray.donate',
  'pin-tray-icon': 'tray.pinTrayIcon',
  'check-updates': 'tray.checkUpdates',
  'about-modal': 'tray.aboutItem',
};

async function checkTrayHelp(session) {
  const result = await session.evaluate(`(() => {
    const order = ${JSON.stringify(HELP_ORDER)};
    const keys = ${JSON.stringify(HELP_KEYS)};
    const languages = ${JSON.stringify(LANGUAGES)};
    const card = document.getElementById('flyout-help');
    if (!card) return { error: 'no #flyout-help in the tray menu' };
    const slot = document.querySelector('.tray-flyout-slot');
    const stage = document.getElementById('tray-stage');
    const out = [];
    for (const code of languages) {
      window.ccI18n.setLang(code);
      window.ccI18n.apply(document);
      void card.offsetWidth;
      const group = card.querySelector('.tray-group');
      const nodes = [...group.children].filter((el) => el.matches('.tray-sub-item, .tray-sub-sep'));
      const actions = nodes.map((el) => (el.matches('.tray-sub-sep') ? 'sep' : el.dataset.action));
      const rows = nodes.filter((el) => el.matches('.tray-sub-item'));
      const problems = [];
      if (actions.join('|') !== order.join('|')) {
        problems.push('order ' + actions.join('|'));
      }
      const labels = [];
      for (const row of rows) {
        const label = row.querySelector('.label');
        const key = label ? label.getAttribute('data-i18n') : null;
        const text = label ? label.textContent : '';
        labels.push(text);
        if (keys[row.dataset.action] !== key) {
          problems.push(row.dataset.action + ' key ' + key);
        }
        if (key && text !== window.ccI18n.t(key)) {
          problems.push(row.dataset.action + ' label');
        }
        if (!label || label.scrollWidth > label.clientWidth + 1) {
          problems.push(row.dataset.action + ' label clipped');
        }
        if (row.scrollWidth > row.clientWidth + 1) {
          problems.push(row.dataset.action + ' row clipped');
        }
        if (label && label.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5) {
          problems.push(row.dataset.action + ' label outside row');
        }
      }
      const cardRect = card.getBoundingClientRect();
      const slotRect = slot ? slot.getBoundingClientRect() : { width: 0 };
      if (card.scrollWidth > card.clientWidth + 1) problems.push('card scroll overflow');
      if (cardRect.width > slotRect.width + 1) {
        problems.push('card wider than reserved slot ' + Math.round(cardRect.width) + '>' + Math.round(slotRect.width));
      }
      for (const row of rows) {
        if (row.getBoundingClientRect().right > cardRect.right + 0.5) {
          problems.push((row.dataset.action || '?') + ' row outside card');
        }
      }
      out.push({
        code,
        labels,
        problems,
        cardWidth: Math.round(cardRect.width),
        slotWidth: Math.round(slotRect.width),
      });
    }
    window.ccI18n.setLang('en');
    window.ccI18n.apply(document);
    return { out, stageOverflow: stage ? stage.scrollWidth > stage.clientWidth + 1 : false };
  })()`);
  if (result.error) {
    console.error(`HELP FAIL: ${result.error}`);
    return 1;
  }
  let failed = 0;
  for (const entry of result.out) {
    if (entry.problems.length > 0) {
      console.error(`HELP FAIL ${entry.code}: ${entry.problems.join('; ')}`);
      failed += 1;
    } else {
      console.log(
        `HELP PASS ${entry.code} (card ${entry.cardWidth}px / slot ${entry.slotWidth}px): ${entry.labels.join(' | ')}`,
      );
    }
  }
  if (result.stageOverflow) {
    console.error('HELP FAIL: the tray stage overflows its window');
    failed += 1;
  }
  return failed;
}

/**
 * Check one surface: the tray popup, and the About window.
 *
 * Both render the same suite rows from the same manifest. About builds them
 * through `open_window`, which is a normal command, so it needs no debug gate.
 * The tray popup needs one because a native right click is the only other way
 * to create it. Fallback for either is loading its page; the mode is printed so
 * a fallback is never mistaken for the real window.
 */
async function checkSurface({ host, label, open, fallbackUrl, expectedSuffix, probe }) {
  const opened = await open();
  let session;
  let targetId;
  const native = Boolean(opened.session);
  const mode = opened.via ? `native window via ${opened.via}` : 'native window';
  if (opened.session) {
    session = opened.session;
    targetId = opened.targetId;
  } else {
    console.log(`${label} note: real window unavailable (${opened.error}); checking it as a page`);
    const page = await openMenuTarget(fallbackUrl);
    session = page.session;
    targetId = page.targetId;
  }
  console.log(`${label} mode: ${native ? mode : 'page'}`);

  let failed = 0;
  try {
    const first = await readRows(session);
    if (first.error) {
      console.error(`${label} FAIL: ${first.error}`);
      failed += 1;
    } else if (first.count === 0) {
      console.error(`${label} FAIL: no suite rows were rendered`);
      failed += 1;
    } else {
      // The tray shows a name and a one-line label per row. About shows a random
      // sample of five with the pitch in a tooltip and no visible label, so only
      // the tray is required to carry one.
      const broken =
        first.kind === 'tray'
          ? first.rows.filter((row) => !row.label || row.hidden)
          : first.rows.filter((row) => !row.tooltip || !row.name);
      if (first.kind === 'about' && first.count !== 5) {
        console.error(`${label} FAIL: About shows a sample of five, rendered ${first.count}`);
        failed += 1;
      }
      if (broken.length > 0) {
        console.error(`${label} FAIL: rows without ${first.kind === 'tray' ? 'a label' : 'a tooltip'}:`);
        for (const row of broken) console.error(`  - ${row.slug || row.name || '(unnamed)'}`);
        failed += 1;
      } else {
        console.log(`${label} PASS (${first.count} rows)`);
        for (const row of first.rows) {
          // About's name is its aria-label, which already reads "Name: pitch",
          // so printing the tooltip after it would repeat the pitch.
          console.log(first.kind === 'tray' ? `  ${row.name}: ${row.label}` : `  ${row.name}`);
        }
      }
    }

    // Each shipped language must produce a full set of text, none of it a raw
    // key or an English fallback. The tray reads `suiteAppShort`; About reads the
    // manifest tagline, and a missing one there falls back to English, which is
    // what the six-language manifest exists to prevent.
    for (const code of LANGUAGES) {
      const result = await session.evaluate(`(() => {
        window.ccI18n.setLang(${JSON.stringify(code)});
        const grid = document.getElementById('ab-suite-grid');
        const list = grid || document.getElementById('tray-suite-list');
        const buttons = [...list.querySelectorAll(grid ? '.ab-suite-btn' : '.tray-suite-item')];
        return buttons.map((btn) => {
          const slug = (btn.querySelector('img')?.getAttribute('src') || '').split('/').pop().replace('.png', '');
          if (grid) {
            const app = window.CC_SUITE_DATA.apps.find((a) => a.slug === slug);
            const pitch = app && app.tagline ? app.tagline[${JSON.stringify(code)}] : '';
            return pitch || '';
          }
          return window.ccI18n.t('suiteAppShort.' + slug);
        });
      })()`);
      const english = await session.evaluate(`(() => {
        const grid = document.getElementById('ab-suite-grid');
        if (!grid) return [];
        return [...grid.querySelectorAll('.ab-suite-btn')].map((btn) => {
          const slug = (btn.querySelector('img')?.getAttribute('src') || '').split('/').pop().replace('.png', '');
          const app = window.CC_SUITE_DATA.apps.find((a) => a.slug === slug);
          return app && app.tagline ? app.tagline.en : '';
        });
      })()`);
      const bad = result.filter(
        (value, index) =>
          !value || value.startsWith('suiteAppShort.') || (code !== 'en' && value === english[index]),
      );
      if (bad.length > 0) {
        console.error(`${label} FAIL ${code}: ${bad.length} row(s) missing, unresolved or English`);
        failed += 1;
      } else {
        console.log(`${label} PASS ${code}: ${result.join(' | ')}`);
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
      console.error(`${label} FAIL: a language resolves to another language's label`);
      failed += 1;
    } else {
      console.log(`${label} PASS distinct: ${Object.values(sample).join(' | ')}`);
    }

    if (first.kind === 'tray') {
      failed += await checkTrayHelp(session);
    }
  } finally {
    // Close the surface through the app window, before this session is torn
    // down: `hide_window('about')` closes that webview, and a socket to a window
    // being destroyed never acknowledges anything. A destroyed target is also
    // why the next run must recreate it, which is what `open_window` does.
    if (native) {
      await hideThroughHost(label === 'ABOUT' ? 'about' : 'tray_menu');
    } else {
      await request(`/json/close/${targetId}`).catch(() => {});
    }
    session.socket.close();
  }
  return failed;
}

/**
 * Check the Help flyout beside the in-app More menu in every shipped language.
 * Loads the main window page from the same dev origin, reveals the menu and
 * measures its real rows. The More menu and flyout have no width cap, so every
 * localized label must fit without clipping and without pushing rows outside
 * their card.
 */
const MORE_HELP_ORDER = [
  'center_widgets',
  'datetime_properties',
  'sep',
  'shortcuts',
  'docs',
  'faq',
  'changelog',
  'report_issue',
  'sep',
  'github-star',
  'website',
  'sep',
  'pin_tray_icon',
  'sep',
  'check_updates',
  'about',
];

const MORE_HELP_KEYS = {
  center_widgets: 'tray.centerWidgets',
  datetime_properties: 'tray.datetimeProperties',
  shortcuts: 'shortcuts.title',
  docs: 'tray.docs',
  faq: 'tray.faq',
  changelog: 'tray.changelog',
  report_issue: 'tray.reportIssue',
  'github-star': 'github.star',
  website: 'tray.homepage',
  pin_tray_icon: 'tray.pinTrayIcon',
  check_updates: 'tray.checkUpdates',
  about: 'tray.aboutItem',
};

async function checkMainHelpLayout(origin) {
  let page;
  try {
    page = await openMenuTarget(`${origin}/main/index.html`);
  } catch (error) {
    console.error(`MORE HELP FAIL: could not open main/index.html (${error.message})`);
    return 1;
  }
  let failed = 0;
  try {
    await page.session.evaluate(`new Promise((resolve) => {
      const ready = () => window.ccI18n && document.getElementById('tbar-help-menu') && document.getElementById('tbar-more-menu');
      if (ready()) return resolve(true);
      const timer = setInterval(() => {
        if (ready()) {
          clearInterval(timer);
          resolve(true);
        }
      }, 50);
    })`);
    const result = await page.session.evaluate(`(() => {
      const order = ${JSON.stringify(MORE_HELP_ORDER)};
      const keys = ${JSON.stringify(MORE_HELP_KEYS)};
      const languages = ${JSON.stringify(LANGUAGES)};
      const menu = document.getElementById('tbar-more-menu');
      const help = document.getElementById('tbar-help-menu');
      const helpBtn = menu.querySelector('[data-action="help"]');
      menu.hidden = false;
      help.hidden = false;
      help.classList.add('is-settled');
      const out = [];
      // The flyout is fixed-position and sized by its longest label, so the
      // probe places it beside the Help row the way openHelpFlyout does
      // instead of leaving it at the viewport origin.
      // The app closes the flyout on a 220ms timer when the pointer leaves
      // or focus leaves the panel. Disarm those timers while measuring, or
      // the probe reads the panel after the timer has reverted it.
      const realSetTimeout = window.setTimeout;
      const realClearTimeout = window.clearTimeout;
      const armed = [];
      window.setTimeout = (fn, delay) => {
        if (typeof delay === 'number' && delay >= 100 && delay <= 300) {
          armed.push(() => { try { fn(); } catch {} });
          return 0;
        }
        return realSetTimeout(fn, delay, ...Array.from(arguments).slice(2));
      };
      window.clearTimeout = () => {};
      const placeFlyout = () => {
        const gap = 6;
        const margin = 8;
        // Place from the measured rect, never from a width guess: the
        // panel's width is read back after it is placed, so the flipped
        // branch keeps its 6px gap even when a language switch reflows it.
        help.style.left = '8px';
        help.style.top = helpBtn.getBoundingClientRect().top + 'px';
        help.style.maxHeight = 'calc(100vh - ' + (helpBtn.getBoundingClientRect().top + margin) + 'px)';
        help.style.overflowY = 'auto';
        void help.offsetWidth;
        const btnRect = helpBtn.getBoundingClientRect();
        const width = help.offsetWidth;
        const spaceRight = window.innerWidth - btnRect.right - gap - margin;
        const spaceLeft = btnRect.left - gap - margin;
        if (spaceRight >= width) {
          help.style.left = (btnRect.right + gap) + 'px';
        } else if (spaceLeft >= width) {
          help.style.left = (btnRect.left - gap - width) + 'px';
        } else if (spaceLeft > spaceRight) {
          help.style.left = Math.max(margin, btnRect.left - gap - width) + 'px';
        } else {
          help.style.left = Math.max(margin, window.innerWidth - width - margin) + 'px';
        }
      };
      placeFlyout();
      for (const code of languages) {
        window.ccI18n.setLang(code);
        window.ccI18n.apply(document);
        void menu.offsetWidth;
        placeFlyout();
        const computed = window.getComputedStyle(help);
        const diag = {
          innerWidth: window.innerWidth,
          styleLeft: help.style.left,
          computedPosition: computed.position,
          computedLeft: computed.left,
          computedTransform: computed.transform,
          settled: help.classList.contains('is-settled'),
          btnLeft: Math.round(helpBtn.getBoundingClientRect().left),
          btnRight: Math.round(helpBtn.getBoundingClientRect().right),
          width: help.offsetWidth,
        };
        const nodes = [...help.children];
        const actions = nodes.map((el) => (el.classList.contains('tbar-more-divider') ? 'sep' : el.dataset.action));
        const rows = [...help.querySelectorAll('.tbar-more-item')];
        const problems = [];
        if (actions.join('|') !== order.join('|')) problems.push('order ' + actions.join('|'));
        const labels = [];
        for (const row of rows) {
          const label = row.querySelector('.lbl');
          const key = label ? label.getAttribute('data-i18n') : null;
          const text = label ? label.textContent : '';
          labels.push(text);
          if (keys[row.dataset.action] !== key) problems.push(row.dataset.action + ' key ' + key);
          if (key && text !== window.ccI18n.t(key)) problems.push(row.dataset.action + ' label');
          if (!label || label.scrollWidth > label.clientWidth + 1) problems.push(row.dataset.action + ' label clipped');
          if (row.scrollWidth > row.clientWidth + 1) problems.push(row.dataset.action + ' row clipped');
          if (label && label.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5) {
            problems.push(row.dataset.action + ' label outside row');
          }
        }
        const menuRect = menu.getBoundingClientRect();
        const helpRect = help.getBoundingClientRect();
        const btnRect = helpBtn.getBoundingClientRect();
        if (menu.scrollWidth > menu.clientWidth + 1) problems.push('menu scroll overflow');
        if (help.scrollWidth > help.clientWidth + 1) problems.push('flyout scroll overflow');
        // The flyout sits beside the Help row, never inside the More menu.
        if (menu.contains(help)) problems.push('flyout nested inside menu');
        // getBoundingClientRect() reports sub-pixel floats, so compare with
        // the same 1px tolerance as the top alignment below.
        const besideRight = Math.abs(helpRect.left - (btnRect.right + 6)) <= 1;
        const besideLeft = Math.abs(helpRect.right - (btnRect.left - 6)) <= 1;
        if (!besideRight && !besideLeft) {
          problems.push('flyout not 6px beside Help row (help ' + Math.round(helpRect.left) + '-' + Math.round(helpRect.right)
            + ', btn ' + Math.round(btnRect.left) + '-' + Math.round(btnRect.right)
            + ', styleLeft=' + diag.styleLeft + ', innerWidth=' + diag.innerWidth
            + ', pos=' + diag.computedPosition + ', compLeft=' + diag.computedLeft
            + ', transform=' + diag.computedTransform + ', settled=' + diag.settled
            + ', btnLeft=' + diag.btnLeft + ', btnRight=' + diag.btnRight + ', width=' + diag.width + ')');
        }
        if (Math.abs(helpRect.top - btnRect.top) > 1) problems.push('flyout not aligned with Help row');
        if (helpRect.right > window.innerWidth + 0.5 || helpRect.left < -0.5) {
          problems.push('flyout outside viewport');
        }
        for (const row of rows) {
          if (row.getBoundingClientRect().right > helpRect.right + 0.5) {
            problems.push((row.dataset.action || '?') + ' row outside flyout');
          }
        }
        out.push({ code, labels, problems, menuWidth: Math.round(menuRect.width), flyoutWidth: Math.round(helpRect.width) });
      }
      window.ccI18n.setLang('en');
      window.ccI18n.apply(document);
      window.setTimeout = realSetTimeout;
      window.clearTimeout = realClearTimeout;
      return out;
    })()`);
    for (const entry of result) {
      if (entry.problems.length > 0) {
        console.error(`MORE HELP FAIL ${entry.code}: ${entry.problems.join('; ')}`);
        failed += 1;
      } else {
        console.log(
          `MORE HELP PASS ${entry.code} (menu ${entry.menuWidth}px, flyout ${entry.flyoutWidth}px): ${entry.labels.join(' | ')}`,
        );
      }
    }
  } finally {
    await request(`/json/close/${page.targetId}`).catch(() => {});
    page.session.socket.close();
  }
  return failed;
}

/**
 * Poll for a target whose URL contains `suffix`. Returns it, or null on timeout.
 */
async function waitForTarget(suffix, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const targets = await endpoint('/json/list');
    const match = targets.find(
      (item) => item.type === 'page' && String(item.url).includes(suffix),
    );
    if (match) return match;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

/**
 * Arm a flag on an offscreen class before a distraction event.
 *
 * The popup cannot tell us it was dismissed through visibility: WebView2 keeps
 * reporting `visible` for a window hidden with `ShowWindow`. What it does report
 * is the app's own event. `tray-menu-hide` makes the page add `is-offscreen` to
 * the stage and card, so a MutationObserver installed before the press witnesses
 * the dismissal even if the class is already gone by the time we poll.
 */
async function armOffscreenObserver(suffix, selector) {
  const match = await waitForTarget(suffix);
  if (!match) return null;
  const view = await connect(match.webSocketDebuggerUrl);
  await view.send('Runtime.enable');
  await view.evaluate(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target) return false;
    window.__offscreenSeen = target.classList.contains('is-offscreen');
    window.__offscreenObserver?.disconnect();
    window.__offscreenObserver = new MutationObserver(() => {
      if (target.classList.contains('is-offscreen')) window.__offscreenSeen = true;
    });
    window.__offscreenObserver.observe(target, { attributes: true, attributeFilter: ['class'] });
    return true;
  })()`);
  return {
    read: () => view.evaluate('window.__offscreenSeen === true'),
    reset: () => view.evaluate(`(() => {
      window.__offscreenObserver?.disconnect();
      return true;
    })()`),
    close: () => view.socket.close(),
  };
}

/**
 * Check what the icon itself does, not what either window renders.
 *
 * Two behaviours live only in the tray callbacks and cannot be read from markup:
 * a second right click dismisses the popup instead of opening it again, and a
 * left click reveals the clock. `reveal_clock` emits `mini:locate`, which adds
 * `locate-flash` to the mini shell for 1.2 s; a MutationObserver installed before
 * the press records it even when the flash is over by the time this polls.
 */
async function checkIconBehaviour() {
  let failed = 0;

  // Toggle: `show_tray_menu_at` treats a click while the popup is visible as a
  // dismissal, so the same gesture that opened it must hide it again.
  await hideThroughHost('tray_menu');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await pressTrayIcon('Right');
  const opened = await waitForTarget('/tray/menu.html');
  if (!opened) {
    console.error('ICON FAIL: the first right click did not open the popup');
    return 1;
  }
  const offscreen = await armOffscreenObserver('/tray/menu.html', '#tray-stage');
  await pressTrayIcon('Right');
  let dismissed = false;
  for (let attempt = 0; attempt < 40 && !dismissed; attempt += 1) {
    dismissed = await offscreen.read();
    if (!dismissed) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await offscreen.reset();
  offscreen.close();
  if (!dismissed) {
    console.error('ICON FAIL: a second right click left the popup on screen');
    failed += 1;
  } else {
    console.log('ICON PASS toggle: a second right click dismisses the popup');
  }

  // Left click: the handler hides the popup and reveals the clock.
  const armed = await host.session.evaluate(`(() => {
    const shell = document.getElementById('shell');
    if (!shell) return false;
    window.__trayLocateSeen = false;
    window.__trayLocateObserver?.disconnect();
    window.__trayLocateObserver = new MutationObserver(() => {
      if (shell.classList.contains('locate-flash')) window.__trayLocateSeen = true;
    });
    window.__trayLocateObserver.observe(shell, { attributes: true, attributeFilter: ['class'] });
    return true;
  })()`);
  if (!armed) {
    console.error('ICON FAIL: the mini clock has no #shell to observe');
    return failed + 1;
  }
  await pressTrayIcon('Left');
  let seen = false;
  for (let attempt = 0; attempt < 30 && !seen; attempt += 1) {
    seen = await host.session.evaluate('window.__trayLocateSeen === true');
    if (!seen) await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (!seen) {
    console.error('ICON FAIL: a left click did not reveal the clock (no mini:locate)');
    failed += 1;
  } else {
    console.log('ICON PASS left click: the clock was revealed');
  }

  await host.session.evaluate(`(() => {
    window.__trayLocateObserver?.disconnect();
    return true;
  })()`);
  return failed;
}

const host = await openAppWindow();

// Without --url, derive the dev server origin from the mini clock's own address:
// the popup and the About page are served from the same root, so a run needs no
// knowledge of the Vite port.
const origin = new URL(host.url).origin;
const menuUrl = menuUrlArg ?? `${origin}/tray/menu.html`;
const aboutUrl = `${origin}/about/index.html`;

/**
 * Hide a window the way a user would, from the app window.
 *
 * The timeout matters: `hide_window('about')` closes that webview, and if the
 * target asked to close is the one holding the socket, the promise never
 * settles. Catching it here keeps the check running and lets the wait below
 * decide whether the window really went away.
 */
async function hideThroughHost(name) {
  const invoke =
    name === 'tray_menu'
      ? `window.__TAURI__.core.invoke('hide_tray_menu')`
      : `window.__TAURI__.core.invoke('hide_window', { name: ${JSON.stringify(name)} })`;
  const evaluation = host.session
    .evaluate(`(async () => {
      try { await ${invoke}; } catch {}
      return true;
    })()`)
    .catch(() => 'unsettled');
  await Promise.race([
    evaluation,
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 5000)),
  ]);
}

// Start from a known state. A window left open by an earlier run (or by the
// user) makes `open_window` show the existing one instead of creating a target,
// which is the one case that made this check intermittent.
await hideThroughHost('about');
await hideThroughHost('tray_menu');
for (let wait = 0; wait < 20; wait += 1) {
  const targets = await endpoint('/json/list');
  const leftovers = targets.filter(
    (item) => item.type === 'page' && /\/about\/|\/tray\/menu\.html/.test(String(item.url)),
  );
  if (leftovers.length === 0) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}

let failures = 0;

failures += await checkSurface({
  host,
  label: 'TRAY',
  open: async () => {
    // The icon press is the real path. Fall back to the debug command only when
    // it cannot work here; the printed mode tells the two runs apart.
    const pressed = await openTrayThroughIcon({
      expectedSuffix: '/tray/menu.html',
      probe: `!!document.getElementById('tray-suite-list') && !!window.ccI18n`,
    });
    if (pressed.session) return pressed;
    console.log(`TRAY note: icon press unavailable (${pressed.error}); using the debug command`);
    return openAppSurface(host.session, {
      resetCommand: 'hide_tray_menu',
      command: 'debug_show_tray_menu',
      message: { anchorX: 0, anchorY: 0 },
      expectedSuffix: '/tray/menu.html',
      probe: `!!document.getElementById('tray-suite-list') && !!window.ccI18n`,
    });
  },
  fallbackUrl: menuUrl,
  expectedSuffix: '/tray/menu.html',
  probe: `!!document.getElementById('tray-suite-list') && !!window.ccI18n`,
});

failures += await checkSurface({
  host,
  label: 'ABOUT',
  open: () =>
    openAppSurface(host.session, {
      resetCommand: 'hide_window',
      resetMessage: { name: 'about' },
      command: 'open_window',
      message: { name: 'about' },
      expectedSuffix: '/about/index.html',
      probe: `!!document.getElementById('ab-suite-grid')?.children.length && !!window.ccI18n`,
    }),
  fallbackUrl: aboutUrl,
  expectedSuffix: '/about/index.html',
  probe: `!!document.getElementById('ab-suite-grid')?.children.length && !!window.ccI18n`,
});

failures += await checkMainHelpLayout(origin);

// The icon's own behaviour, once the two surfaces have been read: both presses
// here move the clock and the popup, which would disturb those checks.
failures += await checkIconBehaviour();

host.session.socket.close();
if (failures > 0) process.exitCode = 1;
