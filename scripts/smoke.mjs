import { execFileSync } from 'node:child_process';
// Minimal deterministic smoke check for CyberClock.
// Verifies that the repo still has its entry points and the core domain vocabulary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

// Release workflow hardening (SUITE-SECURITY.md section 6): pinned actions,
// build provenance, SBOM and reusable-workflow pins must stay in place.
execFileSync(process.execPath, ['scripts/check-release-workflow.mjs'], { stdio: 'inherit' });

const APP = path.basename(process.cwd());
const CHECKS = {
  "CyberClock": {
    "files": [
      "src-tauri/tauri.conf.json",
      "src"
    ],
    "keywords": [
      "clock",
      "timer",
      "calendar"
    ]
  },
  "CyberFeeds": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "rss",
      "feed",
      "youtube"
    ]
  },
  "CyberFiles": {
    "files": [
      "src-tauri/tauri.conf.json",
      "src"
    ],
    "keywords": [
      "dual",
      "pane",
      "file"
    ]
  },
  "CyberGo": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "reminder",
      "agenda",
      "task"
    ]
  },
  "CyberLauncher": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "hotkey",
      "launcher",
      "terminal"
    ]
  },
  "CyberManager": {
    "files": [
      "Directory.Build.props",
      "src"
    ],
    "keywords": [
      "process",
      "task manager",
      "compact"
    ]
  },
  "CyberNotes": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "note",
      "folder",
      "floating"
    ]
  },
  "CyberPaste": {
    "files": [
      "src-tauri/tauri.conf.json",
      "frontend"
    ],
    "keywords": [
      "clipboard",
      "history",
      "local"
    ],
    "walk": [
      "frontend",
      "src-tauri",
      "scripts"
    ]
  },
  "CyberSnap": {
    "files": [
      "Directory.Build.props",
      "tests/CyberSnap.ResultTabs.Smoke"
    ],
    "keywords": [
      "capture",
      "annotation",
      "ocr"
    ]
  },
  "CyberTray": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "hotspot",
      "tray",
      "shortcut"
    ]
  },
  "CyberViewer": {
    "files": [
      "package.json",
      "main.js"
    ],
    "keywords": [
      "viewer",
      "video",
      "audio"
    ],
    "walk": [
      "."
    ]
  },
  "CyberWall": {
    "files": [
      "Directory.Build.props",
      "src"
    ],
    "keywords": [
      "firewall",
      "mode",
      "connection"
    ]
  }
};
const cfg = CHECKS[APP];
if (!cfg) {
  console.error(`No smoke config for ${APP}`);
  process.exit(1);
}

const problems = [];
if (APP === 'CyberClock') {
  // Local tray-row runner mirrors the CI builder hook and keeps wrapper/logs
  // out of the repository root.
  const trayRunner = fs.readFileSync('scripts/run-tray-check.ps1', 'utf8');
  assert.ok(trayRunner.includes('$env:CYBERCLOCK_TEST_WEBVIEW2_ARGS = "--remote-debugging-port=$Port"'),
    'run-tray-check.ps1 must set CYBERCLOCK_TEST_WEBVIEW2_ARGS for the debug builder hook');
  assert.ok(trayRunner.includes('$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"'),
    'run-tray-check.ps1 must keep WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS aligned');
  assert.ok(!trayRunner.includes("Set-Content -Path '") && !trayRunner.includes('Set-Content -Path dev'),
    'run-tray-check.ps1 must not write wrapper scripts or logs into the repository root');

  const properties = {};
  const context = {
    window: {},
    document: { body: { dataset: {}, style: {
      setProperty: (name, value) => { properties[name] = value; },
    } } },
  };
  vm.runInNewContext(fs.readFileSync('src/shared/tint.js', 'utf8'), context);
  const tint = context.window.CCTint;
  assert.equal(tint.DEFAULT_ID, 'cyan');
  assert.equal(tint.PRESETS.length, 10);
  assert.equal(tint.PRESETS[0].id, 'cyan');
  // The list comes from another VM realm, so it is compared as a string.
  assert.equal(
    tint.PRESETS.map((preset) => preset.id).join(','),
    'cyan,blue,violet,pink,rose,red,coral,amber,green,silver',
  );
  assert.equal(tint.PRESETS.at(-1).id, 'silver');
  // The five tints that left the set still resolve, to their successor.
  assert.equal(tint.resolve('azure').id, 'blue');
  assert.equal(tint.resolve('ice').id, 'silver');
  assert.equal(tint.resolve('blue').seed, '#5e7bd4');

  // Every pair is visibly apart once normalized (SUITE-TINTS.md: CIE Lab 20).
  const labOf = (hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const channel = (c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const r = channel((n >> 16) & 255);
    const g = channel((n >> 8) & 255);
    const b = channel(n & 255);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
  };
  const seeds = tint.PRESETS.map((preset) => tint.normalizeSeed(preset.seed));
  for (let i = 0; i < seeds.length; i += 1) {
    for (let j = i + 1; j < seeds.length; j += 1) {
      const a = labOf(seeds[i]);
      const b = labOf(seeds[j]);
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      assert.ok(
        distance >= 20,
        `${tint.PRESETS[i].id}/${tint.PRESETS[j].id} are only ${distance.toFixed(1)} apart`,
      );
    }
  }
  assert.equal(tint.resolve('cyan').seed, '#5ac8dc');
  assert.equal(tint.apply(), 'cyan');
  const css = fs.readFileSync('src/shared/themes.css', 'utf8');
  for (const name of ['--rgb-accent', '--rgb-b', '--rgb-c']) {
    assert.equal(css.match(new RegExp(`${name}:\\s*([^;]+);`))[1], properties[name]);
  }
  const silverSeed = tint.normalizeSeed(tint.resolve('silver').seed);
  assert.equal(silverSeed.slice(1, 3), silverSeed.slice(3, 5));
  assert.equal(silverSeed.slice(3, 5), silverSeed.slice(5, 7));
  assert.equal(tint.apply('silver'), 'silver');
  for (const name of ['--rgb-accent', '--rgb-b', '--rgb-c']) {
    const parts = properties[name].split(',').map((n) => Number(n.trim()));
    assert.equal(parts[0], parts[1]);
    assert.equal(parts[1], parts[2]);
  }
  assert.equal(properties['--bg-01'], '#0e1117');
  assert.match(fs.readFileSync('src/main/app.css', 'utf8'), /\.tbar-name-b\s*\{[^}]*color:\s*var\(--brand-wordmark-suffix\)/);
  assert.match(fs.readFileSync('src/about/about.css', 'utf8'), /\.ab-name-b\s*\{[^}]*color:\s*var\(--brand-wordmark-suffix\)/);
  assert.match(fs.readFileSync('src-tauri/src/settings.rs', 'utf8'), /theme: "cyan"\.to_string\(\)/);
  for (const preset of tint.PRESETS) {
    assert.equal(tint.apply(preset.id), preset.id);
    for (const token of ['--brand-base', '--brand-mid', '--brand-bright', '--brand-tab', '--brand-line', '--rgb-brand-mid', '--brand-wordmark-suffix']) {
      assert.ok(properties[token], `${preset.id} did not set ${token}`);
    }
  }
  // CyberClock ships one structural palette today; gray/light brand buckets
  // return with those themes. The active palette lookup stays pinned.
  const silverPalette = tint.getBrandPalette('silver');
  assert.equal(silverPalette.mid, '#87919e');
  assert.equal(silverPalette.bright, '#bcc5d1');
  for (const page of ['src/main/index.html', 'src/about/index.html', 'src/tray/menu.html']) {
    const markup = fs.readFileSync(page, 'utf8');
    assert.ok(!markup.includes('assets/images/icon.png'), `${page} still references fixed icon.png`);
    assert.ok(markup.includes('var(--brand-mid'), `${page} missing adaptive brand SVG`);
  }
  const pinMarkup = fs.readFileSync('src/tray/pin-tip.html', 'utf8');
  const pinHead = pinMarkup.slice(0, pinMarkup.indexOf('tray-pin-anim-stage'));
  const pinAnim = pinMarkup.slice(pinMarkup.indexOf('tray-pin-anim-stage'));
  assert.ok(!pinHead.includes('assets/images/icon.png') && pinHead.includes('var(--brand-mid'), 'pin-tip header must use adaptive SVG');
  assert.ok(pinAnim.includes('assets/images/icon.png'), 'pin-tip Windows taskbar tutorial must keep official cyan icon.png');
  vm.runInNewContext(fs.readFileSync('src/shared/analog-engine.js', 'utf8'), context);
  const analog = context.window.CCAnalog;
  assert.equal(analog.getDialDesignName(), 'Segments');
  assert.equal(analog.getDialDesignName(3), 'Classic');
  const html = fs.readFileSync('src/main/index.html', 'utf8');
  for (const preset of analog.DIAL_DESIGNS) {
    assert.ok(html.includes(`data-clock-design="${preset.id}" data-i18n="${preset.key}"`));
  }
  // Check the animated ring as well as the static dial selection.
  const arcs = [];
  const gradient = { addColorStop() {} };
  const canvasContext = new Proxy({}, {
    get: (_, name) => name === 'arc' ? (...args) => arcs.push(args)
      : name === 'measureText' ? () => ({ width: 0 })
      : name === 'createLinearGradient' || name === 'createRadialGradient' ? () => gradient
      : () => {},
  });
  for (const [design, count] of [[undefined, 60], [1, 60], [3, 0]]) {
    arcs.length = 0;
    analog.renderClock(canvasContext, 200, 200, {
      design, faceCanvas: {}, showBrand: false, date: new Date(2026, 0, 1, 3, 15, 30),
      colors: { accent: '#61c3d5', handSec: '#ff6699', rgb: '97, 195, 213' },
    });
    assert.equal(arcs.filter((arc) => Math.abs(arc[2] - 92 * 0.885) < 1e-9).length, count);
  }

}
for (const rel of cfg.files) {
  if (!fs.existsSync(path.resolve(rel))) problems.push(`missing: ${rel}`);
}

const skip = new Set(['node_modules', 'dist', 'target', 'bin', 'obj', '.git', 'artifacts']);
const exts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cs', '.rs', '.json', '.html', '.css']);
const chunks = [];
function walk(dir, depth = 0) {
  if (depth > 8 || !fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, depth + 1);
    else if (exts.has(path.extname(entry.name))) {
      try { chunks.push(fs.readFileSync(full, 'utf8')); } catch {}
    }
  }
}
for (const dir of cfg.walk ?? ['src', 'tests', 'src-tauri']) walk(dir);
const corpus = chunks.join('\n').toLowerCase();

for (const kw of cfg.keywords) {
  if (!corpus.includes(kw.toLowerCase())) problems.push(`missing keyword: ${kw}`);
}

if (fs.existsSync('package.json')) {
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (!pkg.scripts?.build && !pkg.scripts?.dev && !pkg.scripts?.start) problems.push('package.json has no build/dev/start script');
  } catch (err) {
    problems.push(`invalid package.json: ${err.message}`);
  }
}

if (fs.existsSync('src-tauri/Cargo.toml')) {
  const cargo = fs.readFileSync('src-tauri/Cargo.toml', 'utf8');
  if (!cargo.includes('[package]')) problems.push('src-tauri/Cargo.toml has no [package] section');
}

if (!fs.existsSync('LICENSE')) problems.push('missing: LICENSE');

if (problems.length) {
  console.error(`SMOKE FAIL ${APP}`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}
console.log(`SMOKE PASS ${APP} (${cfg.files.length} paths, ${cfg.keywords.length} keywords)`);

execFileSync(process.execPath, ['--test', 'tests/onboarding.test.mjs', 'tests/settings-feedback.test.mjs', 'tests/settings-search.test.mjs', 'tests/settings-accessibility.test.mjs', 'tests/float-control-hints.test.mjs', 'tests/mini-zoom.test.mjs', 'tests/keyboard-inventory.test.mjs', 'tests/shortcuts-sheet.test.mjs', 'tests/tray-help.test.mjs'], { stdio: 'inherit' });

const onbLibRs = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');
const onbHtml = fs.readFileSync('src/main/index.html', 'utf8');
assert.ok(onbLibRs.includes('onboarding_done'), 'lib.rs must gate tray pin tip on onboarding_done');
assert.ok(onbHtml.includes('id="onb-overlay"'), 'index.html missing onboarding overlay');

execFileSync(process.execPath, ['scripts/check-github-star.mjs'], { stdio: 'inherit' });

/**
 * Inspect the already-built NSIS installer.
 *
 * The i18n guard compiles `installer.nsh` against the stock template, which
 * catches a missing macro or a broken `!define`. This adds the two things that
 * compile check cannot see: that the installer was produced at all, and that
 * every shipped language carries the startup checkbox and the downgrade strings
 * that the hook and upstream's German fix depend on.
 *
 * A real silent install is not possible here: `installMode: both` makes the
 * installer request `Highest` execution level, so running it without an
 * interactive UAC prompt fails with EACCES. Testing that path belongs to a
 * signed release run, not to a fast local smoke. What is checked instead is the
 * compiled script NSIS embeds, which is where a broken hook shows up first.
 *
 * Skipped when the bundle has not been built, so a fresh checkout still passes.
 */
function smokeInstallerContents() {
  const bundleDir = path.join('src-tauri', 'target', 'release', 'bundle', 'nsis');
  if (!fs.existsSync(bundleDir)) return;
  const installer = fs
    .readdirSync(bundleDir)
    .filter((name) => name.endsWith('-setup.exe'))
    .map((name) => path.join(bundleDir, name))
    .sort()
    .pop();
  if (!installer) return;

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberclock-nsis-'));
  try {
    // 7z unpacks the embedded `[NSIS].nsi` script from the installer. It is a
    // per-user App Installer package on this project's machines, so it lands in
    // WindowsApps rather than Program Files; both are checked, and the skip is
    // explicit so a machine without it says so instead of passing silently.
    const candidates = [
      path.join(process.env.ProgramFiles ?? 'C:\\Program Files', '7-Zip', '7z.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', '7z.exe'),
    ].filter((candidate) => candidate && fs.existsSync(candidate));
    // The WindowsApps entry is an App Execution Alias, a reparse point that
    // `existsSync` reports as missing. `where` resolves it the way the shell
    // would, so the alias still counts.
    let sevenZip = candidates[0];
    if (!sevenZip) {
      try {
        sevenZip = execFileSync('where', ['7z.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
      } catch {
        sevenZip = undefined;
      }
    }
    if (!sevenZip) {
      console.log('SMOKE SKIP installer contents (7z not found)');
      return;
    }
    execFileSync(sevenZip, ['x', '-y', path.resolve(installer), '[NSIS].nsi'], {
      cwd: tempRoot,
      timeout: 120_000,
      stdio: 'pipe',
    });
    const script = fs.readFileSync(path.join(tempRoot, '[NSIS].nsi'), 'utf8');

    const lcids = JSON.parse(
      fs.readFileSync(path.join('src', 'shared', 'languages.json'), 'utf8')
    ).languages.map((language) => language.nsisLcid);
    for (const lcid of lcids) {
      // One checkbox string per language, or the Finish page falls back to
      // English for that language.
      const checkbox = new RegExp(`LangString LSTR_\\d+ ${lcid} `, 'g');
      assert.ok(script.match(checkbox)?.length >= 1, `installer has no strings for LCID ${lcid}`);
    }
    // The hook creates the checkbox exactly once, on the Finish page.
    assert.equal(
      (script.match(/CreateControl BUTTON[^\n]*LSTR_\d+/g) ?? []).length >= 1,
      true,
      'installer never creates the startup checkbox'
    );
    console.log(`SMOKE PASS installer contents (${path.basename(installer)}, ${lcids.length} languages)`);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

if (fs.existsSync(path.join('src-tauri', 'target', 'release', 'bundle', 'nsis'))) {
  smokeInstallerContents();
}

/**
 * A file that is both ignored and tracked is always a mistake: the ignore rule
 * says it is generated, and git keeps shipping it anyway. Tracking
 * `src-tauri/gen/schemas` was undone twice in this suite that way, so this
 * asks git for the whole class instead of naming one folder.
 */
function smokeNoTrackedIgnoredFiles() {
  let tracked;
  try {
    tracked = execFileSync('git', ['ls-files', '-ci', '--exclude-standard'], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    // Not a git checkout (an exported release tree, for example): there is
    // nothing to verify and no reason to fail.
    return;
  }
  if (tracked.length > 0) {
    console.error('SMOKE FAIL files are ignored but still tracked:');
    for (const file of tracked) console.error(`  - ${file}`);
    console.error('  Run `git rm -r --cached <path>` for each, so the ignore rule applies.');
    process.exitCode = 1;
    return;
  }
  // The file the query above depends on: if it disappears while nothing is
  // tracked, the query stays clean and the next build reintroduces the problem.
  if (!fs.existsSync(path.join('src-tauri', '.gitignore'))) {
    console.error('SMOKE FAIL src-tauri/.gitignore is missing, so gen/schemas is not ignored');
    console.error('  Restore it: Tauri writes /target/ and /gen/schemas there.');
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS no ignored file is tracked, and gen/schemas is ignored');
}

/**
 * The tray and about windows read the suite catalog from a generated global.
 *
 * `src/shared/suite-data.js` used to be hand-maintained and drifted from the
 * shipped UI; it is generated from `src/assets/suite/suite.json` now. This
 * checks the artifact loads as a script and that every row the tray can render
 * has its six taglines and its catalog label, without launching the app.
 */
function smokeSuiteCatalog() {
  const artifact = path.join('src', 'shared', 'suite-data.js');
  const manifestFile = path.join('src', 'assets', 'suite', 'suite.json');
  const catalogsFile = path.join('src', 'shared', 'locales.generated.js');
  for (const file of [artifact, manifestFile, catalogsFile]) {
    if (!fs.existsSync(file)) {
      console.error(`SMOKE FAIL ${file} is missing`);
      process.exitCode = 1;
      return;
    }
  }

  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(catalogsFile, 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(artifact, 'utf8'), sandbox);

  const suite = sandbox.window.CC_SUITE_DATA;
  const locales = sandbox.window.ccLocales;
  if (!suite || !Array.isArray(suite.apps) || suite.apps.length === 0) {
    console.error('SMOKE FAIL suite-data.js did not define CC_SUITE_DATA.apps');
    process.exitCode = 1;
    return;
  }
  if (!locales) {
    console.error('SMOKE FAIL locales.generated.js did not define ccLocales');
    process.exitCode = 1;
    return;
  }

  const codes = Object.keys(locales);
  const problems = [];
  for (const app of suite.apps) {
    for (const code of codes) {
      if (!app.tagline?.[code]) problems.push(`${app.slug}: no ${code} tagline`);
      if (!locales[code]?.[`suiteAppShort.${app.slug}`]) {
        problems.push(`${app.slug}: no ${code} suiteAppShort label`);
      }
    }
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL the suite tray would fall back or render empty:');
    for (const problem of problems.slice(0, 12)) console.error(`  - ${problem}`);
    if (problems.length > 12) console.error(`  - ... and ${problems.length - 12} more`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `SMOKE PASS suite catalog (${suite.apps.length} apps, ${codes.length} languages, tagline and label each)`,
  );
}

smokeSuiteCatalog();

/**
 * The Help and tray "FAQ" entries must land on the wiki FAQ page.
 *
 * Both the tray popup and the main Help handler open the same destination. The
 * tray builds it as `${REPO_URL}/wiki/FAQ`; the main window carries the full URL
 * inline. A `/wiki#faq` anchor silently drops the reader on the wiki home, which
 * is where this regressed once, so the two spellings are asserted directly.
 */
function smokeFaqLinks() {
  const tray = fs.readFileSync(path.join('src', 'tray', 'tray.js'), 'utf8');
  const main = fs.readFileSync(path.join('src', 'main', 'app.js'), 'utf8');
  const expected = 'https://github.com/CyberGems/CyberClock/wiki/FAQ';
  const problems = [];
  if (!tray.includes('faq: `${REPO_URL}/wiki/FAQ`')) {
    problems.push('src/tray/tray.js: HELP_URLS.faq does not point at /wiki/FAQ');
  }
  if (!main.includes(`openExternalUrl("${expected}")`)) {
    problems.push(`src/main/app.js: the Help FAQ action does not open ${expected}`);
  }
  for (const [file, text, label] of [
    ['src/tray/tray.js', tray, 'tray'],
    ['src/main/app.js', main, 'main'],
  ]) {
    if (text.includes('wiki#faq')) problems.push(`${file}: still contains the old wiki#faq anchor (${label})`);
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL FAQ links do not reach the FAQ page:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS FAQ links point at the wiki FAQ page');
}

smokeFaqLinks();

/**
 * The alarm designer's sound list is documented as "twenty synthesized tones".
 *
 * That number is not a constant anywhere: it is the six chime entries plus the
 * fourteen voices in `ALARM_VOICES`. Editing either list silently invalidates
 * the README and the wiki, which is exactly how an audit came to "correct" the
 * number to fourteen. This recomputes both sides from source and compares the
 * result, so the docs and the selector cannot drift apart unnoticed.
 */
function smokeAlarmToneCount() {
  const html = fs.readFileSync(path.join('src', 'main', 'index.html'), 'utf8');
  const engine = fs.readFileSync(path.join('src', 'shared', 'audio-engine.js'), 'utf8');
  const problems = [];

  // The editor select is the one with id="alarm-edit-sound".
  const select = html.match(/<select id="alarm-edit-sound"[\s\S]*?<\/select>/);
  if (!select) {
    problems.push('index.html: the alarm editor select #alarm-edit-sound is missing');
  }
  const selected = select ? select[0] : '';
  const chimes = [...selected.matchAll(/<option value="(chime-[^"]+)"/g)].map((m) => m[1]);
  const voices = [...selected.matchAll(/<option value="(alarm-[^"]+)"/g)].map((m) => m[1]);

  const voicesBlock = engine.match(/const ALARM_VOICES = \{([\s\S]*?)\n\};/);
  if (!voicesBlock) {
    problems.push('audio-engine.js: ALARM_VOICES not found');
  }
  const declared = voicesBlock
    ? [...voicesBlock[1].matchAll(/^  '([^']+)':/gm)].map((m) => m[1])
    : [];

  if (chimes.length !== 6) problems.push(`editor lists ${chimes.length} chimes, expected 6`);
  if (declared.length !== 14) problems.push(`ALARM_VOICES declares ${declared.length} voices, expected 14`);
  if (voices.length !== declared.length) {
    problems.push(`editor lists ${voices.length} alarm voices but ALARM_VOICES has ${declared.length}`);
  }
  for (const id of declared) {
    if (!voices.includes(id)) problems.push(`editor is missing the ${id} option`);
  }

  const total = chimes.length + declared.length;
  if (problems.length > 0) {
    console.error('SMOKE FAIL the alarm sound list changed; update the docs and this check:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `SMOKE PASS alarm tone count (${chimes.length} chimes + ${declared.length} voices = ${total}, documented as twenty)`,
  );
}

smokeAlarmToneCount();

/**
 * The Mini Mode Auto-Fade select and both READMEs must describe the same presets.
 *
 * The select encodes each option as "<opacity>_<seconds>". The documentation
 * spells the same set out in prose, and it drifted once: it promised 20% at 10
 * seconds, an option the select does not offer. Deriving the phrase from the
 * select keeps the two in step, and adding or removing a preset now fails here
 * until the READMEs are updated.
 */
function smokeAutoFadePresets() {
  const html = fs.readFileSync(path.join('src', 'main', 'index.html'), 'utf8');
  const problems = [];

  const select = html.match(/<select id="s-mini-auto-fade"[\s\S]*?<\/select>/);
  if (!select) {
    problems.push('index.html: the Auto-Fade select #s-mini-auto-fade is missing');
  }
  const pairs = [...(select ? select[0] : '').matchAll(/<option value="(\d+)_(\d+)"/g)]
    .map((match) => [Number(match[1]), Number(match[2])]);
  if (pairs.length === 0) problems.push('index.html: the Auto-Fade select has no presets');

  const seconds = [...new Set(pairs.map(([, time]) => time))].sort((a, b) => a - b);
  const byOpacity = new Map();
  for (const [opacity, time] of pairs) {
    if (!byOpacity.has(opacity)) byOpacity.set(opacity, new Set());
    byOpacity.get(opacity).add(time);
  }
  const everywhere = [...byOpacity]
    .filter(([, times]) => seconds.length > 0 && seconds.every((time) => times.has(time)))
    .map(([opacity]) => opacity)
    .sort((a, b) => b - a);
  const shortOnly = [...byOpacity]
    .filter(([, times]) => !seconds.every((time) => times.has(time)))
    .map(([opacity]) => opacity)
    .sort((a, b) => b - a);

  if (problems.length === 0) {
    // Match the prose the READMEs use: comma-separated with a conjunction before
    // the last item, never the raw array join.
    const join = (items, conjunction) => (items.length <= 1
      ? items.join('')
      : `${items.slice(0, -1).join(', ')} ${conjunction} ${items.at(-1)}`);
    const en = [
      `to ${join(everywhere.map((value) => `${value}%`), 'or')} after ${join(seconds, 'or')} seconds`,
      shortOnly.length > 0 ? `or to ${join(shortOnly.map((value) => `${value}%`), 'or')} after ${seconds[0]} seconds` : '',
    ].filter(Boolean).join(', ');
    const es = [
      `al ${join(everywhere.map((value) => `${value} %`), 'o')} tras ${join(seconds, 'o')} segundos`,
      shortOnly.length > 0 ? `o al ${join(shortOnly.map((value) => `${value} %`), 'o')} tras ${seconds[0]} segundos` : '',
    ].filter(Boolean).join(', ');

    for (const [file, phrase, label] of [
      ['README.md', en, 'English'],
      ['README.es.md', es, 'Spanish'],
    ]) {
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes(phrase)) {
        problems.push(`${file}: Auto-Fade does not describe the presets as "${phrase}" (${label})`);
      }
    }
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL the Auto-Fade presets and the docs disagree:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `SMOKE PASS Auto-Fade presets (${pairs.length} options, ${everywhere.join('/')}% at ${seconds.join(' and ')}s` +
    `${shortOnly.length ? `, ${shortOnly.join('/')}% only at ${seconds[0]}s` : ''})`,
  );
}

smokeAutoFadePresets();

/**
 * Every wiki link a README publishes must resolve to a page in the wiki.
 *
 * The READMEs link to GitHub wiki pages by name (`/wiki/FAQ`), and the wiki is a
 * separate repository. A renamed or deleted page leaves a 404 that neither the
 * README sync check nor the i18n guard can see: they only compare the two
 * READMEs with each other. When the sibling `../CyberClock.wiki` checkout is
 * present this verifies each target file, and it also enforces the link
 * convention: the English README points at English pages, the Spanish one at
 * `-es` pages. CI has no wiki checkout, so it skips explicitly instead of
 * passing silently.
 */
function smokeWikiLinks() {
  const wikiDir = path.join('..', 'CyberClock.wiki');
  if (!fs.existsSync(wikiDir)) {
    console.log('SMOKE SKIP wiki links (../CyberClock.wiki is not checked out)');
    return;
  }
  const problems = [];
  const linkRe = /https:\/\/github\.com\/CyberGems\/CyberClock\/wiki(?:\/([A-Za-z0-9-]+))?/g;
  for (const [readme, lang] of [
    ['README.md', 'en'],
    ['README.es.md', 'es'],
  ]) {
    const text = fs.readFileSync(readme, 'utf8');
    for (const match of text.matchAll(linkRe)) {
      const page = match[1];
      // A bare /wiki link is the wiki home, which GitHub renders from Home.md.
      const file = `${page ?? 'Home'}.md`;
      if (!fs.existsSync(path.join(wikiDir, file))) {
        problems.push(`${readme}: /wiki/${page ?? ''} has no ${file}`);
      }
      if (lang === 'es' && page && !page.endsWith('-es')) {
        problems.push(`${readme}: the Spanish README links to the English page ${page}`);
      }
      if (lang === 'en' && page && page.endsWith('-es')) {
        problems.push(`${readme}: the English README links to the Spanish page ${page}`);
      }
    }
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL README wiki links do not resolve:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS README wiki links resolve to their pages');
}

smokeWikiLinks();

/**
 * The onboarding language grid must read the registry's option shape.
 *
 * `LANGUAGE_OPTIONS` entries are `{ value, label }` (`src/shared/languages.js`).
 * The wizard once read `opt.code` / `opt.nativeName` instead, so every language
 * button rendered empty, never showed as active, and saved `undefined` on
 * click — first-run users could not pick a language in the wizard. This loads
 * the real registry mirror, checks the shape the wizard depends on, and pins
 * the wizard source to that shape so the two cannot drift apart again silently.
 */
function smokeOnboardingLanguageOptions() {
  const problems = [];
  const appJs = fs.readFileSync('src/main/app.js', 'utf8');
  if (!/btn\.dataset\.onbLang = opt\.value;/.test(appJs)) {
    problems.push('src/main/app.js: onboarding language buttons do not set dataset.onbLang from opt.value');
  }
  if (!/btn\.textContent = opt\.label;/.test(appJs)) {
    problems.push('src/main/app.js: onboarding language buttons do not render opt.label (they would show empty)');
  }
  if (!/saveOnboardingChoice\(\{ language: opt\.value \}\)/.test(appJs)) {
    problems.push('src/main/app.js: onboarding language click does not save { language: opt.value }');
  }
  if (appJs.includes('opt.nativeName') || appJs.includes('opt.code')) {
    problems.push('src/main/app.js: still reads opt.code/opt.nativeName, which LANGUAGE_OPTIONS does not provide');
  }

  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('src/shared/languages.js', 'utf8'), sandbox);
  const options = sandbox.ccLanguages?.LANGUAGE_OPTIONS;
  if (!Array.isArray(options) || options.length === 0) {
    problems.push('src/shared/languages.js: LANGUAGE_OPTIONS did not load any entries');
  } else {
    for (const opt of options) {
      if (!opt.value || typeof opt.label !== 'string' || !opt.label.trim()) {
        problems.push(`src/shared/languages.js: option ${JSON.stringify(opt.value)} has no usable value/label pair`);
      }
    }
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL the onboarding language grid reads a registry shape that does not exist:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`SMOKE PASS onboarding language options (${options.length} entries, value/label shape pinned in app.js)`);
}

/**
 * The About diagnostic copy must not read an undeclared portable flag.
 *
 * `copyDiagnosticInfo` branches on `updatePortable`, which was never declared
 * or loaded, so the diagnostic button threw a ReferenceError. The flag travels
 * the same path as the Microsoft Store one: declared beside it and filled from
 * `window.cc.isPortable()`.
 */
function smokeAboutPortableFlag() {
  const about = fs.readFileSync('src/about/about.js', 'utf8');
  const problems = [];
  if (!/let updatePortable = false;/.test(about)) {
    problems.push('src/about/about.js: updatePortable is not declared (copyDiagnosticInfo would throw)');
  }
  if (!/window\.cc\.isPortable\(\)/.test(about)) {
    problems.push('src/about/about.js: never loads the portable flag via window.cc.isPortable()');
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL the About diagnostic copy reads state that is never loaded:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS About portable flag is declared and loaded from the bridge');
}

/**
 * Keyboard access: real nav buttons, inert hidden surfaces, labelled switches.
 *
 * The bottom nav used to be click-only `<div>`s, inactive views and closed
 * overlays stayed tabbable behind `opacity: 0`, and Settings toggles were
 * unnamed checkboxes with invisible focus. This pins the four mechanisms:
 * `<button>` nav items with `aria-current`, `inert` on every hidden view and
 * overlay (initial markup plus the JS toggles that show them), a
 * `:focus-visible` ring on the switch track, and the row-title labelling pass
 * that runs after each i18n apply.
 */
function smokeKeyboardFocusAccess() {
  const problems = [];
  const html = fs.readFileSync('src/main/index.html', 'utf8');
  const appJs = fs.readFileSync('src/main/app.js', 'utf8');
  const appCss = fs.readFileSync('src/main/app.css', 'utf8');

  const navButtons = html.match(/<button type="button" class="nav-item/g) ?? [];
  if (navButtons.length !== 5) {
    problems.push(`src/main/index.html: expected 5 <button> nav items, found ${navButtons.length} (nav must be keyboard-reachable)`);
  }
  for (const id of ['view-alarms', 'view-timer', 'view-stopwatch', 'view-relax', 's-overlay', 'note-overlay']) {
    if (!new RegExp(`id="${id}"[^>]*\\binert\\b`).test(html)) {
      problems.push(`src/main/index.html: #${id} does not start inert (its controls would stay tabbable while hidden)`);
    }
  }
  for (const snippet of [
    'fromEl.inert = true',
    'toEl.inert = false',
    'settingsOverlay.inert = false',
    'overlay.inert = true',
    'noteOverlay.inert = false',
    'noteOverlay.inert = true',
    'setAttribute("aria-current", "page")',
    'function labelSettingsControls()',
    'labelSettingsControls();',
  ]) {
    if (!appJs.includes(snippet)) problems.push(`src/main/app.js: missing "${snippet}"`);
  }
  for (const snippet of ['.nav-item:focus-visible', '.s-tog input:focus-visible ~ .s-tog-tr']) {
    if (!appCss.includes(snippet)) problems.push(`src/main/app.css: missing focus-visible rule "${snippet}"`);
  }
  for (const snippet of ['aria-label:timer.hours', 'aria-label:timer.mins', 'aria-label:timer.secs', 'aria-label:calendar.note']) {
    if (!html.includes(snippet)) problems.push(`src/main/index.html: missing "${snippet}"`);
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL keyboard/focus access regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS keyboard/focus access (button nav, inert hidden surfaces, labelled switches)');
}

/**
 * Secondary windows: contrast floor, shared focus ring, accessible names.
 *
 * Pins the turn-3 mechanisms across windows: the raised `--text-lo` token,
 * the shared `:focus-visible` rule in base.css (and no global suppression in
 * mini.css), inert tray flyouts, the pin-tip paint gate, aria-labelled icon
 * buttons in the float/about/mini-menu markup, aria-pressed/labeled skin
 * pills and chips in the mini menu, the Start/Pause label swap in the float
 * timer, and the dial badge acting as a real button.
 */
function smokeSecondaryFocusAndNames() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const themesCss = read('src/shared/themes.css');
  const baseCss = read('src/shared/base.css');
  const miniCss = read('src/mini/mini.css');
  const trayHtml = read('src/tray/menu.html');
  const trayJs = read('src/tray/tray.js');
  const pinTipJs = read('src/tray/pin-tip.js');
  const pinTipCss = read('src/tray/pin-tip.css');
  const menuJs = read('src/mini/menu.js');
  const floatJs = read('src/float/float.js');
  const mainJs = read('src/main/app.js');
  const mainCss = read('src/main/app.css');
  const aboutJs = read('src/about/about.js');

  if (!themesCss.includes('--text-lo: #768294')) problems.push('src/shared/themes.css: --text-lo is not the raised AA token');
  if (!baseCss.includes('button:focus-visible') || !baseCss.includes('[tabindex]:focus-visible')) {
    problems.push('src/shared/base.css: missing the shared :focus-visible ring');
  }
  if (miniCss.includes('*:focus-visible { outline: none; }')) {
    problems.push('src/mini/mini.css: still suppresses every focus-visible outline');
  }
  const inertFlyouts = trayHtml.match(/aria-hidden="true" inert/g) ?? [];
  if (inertFlyouts.length !== 4) problems.push(`src/tray/menu.html: expected 4 inert tray flyouts, found ${inertFlyouts.length}`);
  if (!trayJs.includes('panel.inert = !isOpen')) problems.push('src/tray/tray.js: flyouts do not toggle inert with open state');
  if (!pinTipCss.includes('body.pin-ready .card')) problems.push('src/tray/pin-tip.css: card is not gated behind body.pin-ready');
  if (/applyState\(\{\}\)/.test(pinTipJs)) problems.push('src/tray/pin-tip.js: still paints the fallback state before the backend state lands');
  if (!pinTipJs.includes('classList.add("pin-ready")')) problems.push('src/tray/pin-tip.js: never marks the card ready');
  if (!/\.shell\s*\{[^}]*padding:\s*44px/.test(pinTipCss)) problems.push('src/tray/pin-tip.css: shell lacks the 44px shadow bleed');
  if (!pinTipCss.includes('.tray-pin-anim-stage:not(.is-ready)')) problems.push('src/tray/pin-tip.css: animation stage is not gated until the icon is decoded');
  if (!/\.tray-pin-anim-tile\.is-source\s*\{[^}]*background:\s*transparent/.test(pinTipCss)) problems.push('src/tray/pin-tip.css: source tile still highlights the icon before pickup');
  if (!pinTipJs.includes('classList.add("is-ready")')) problems.push('src/tray/pin-tip.js: never marks the animation stage ready');
  const pinTipHtml = read('src/tray/pin-tip.html');
  const sourceIndex = pinTipHtml.indexOf('is-source');
  const tilesBeforeSource = sourceIndex === -1 ? -1 : (pinTipHtml.slice(0, sourceIndex).match(/class="tray-pin-anim-tile"/g) ?? []).length;
  if (tilesBeforeSource !== 1) problems.push('src/tray/pin-tip.html: source tile is not the second flyout tile (top row)');
  if (!/\.actions\s*\{[^}]*flex-wrap:\s*nowrap/.test(pinTipCss)) problems.push('src/tray/pin-tip.css: action buttons can wrap onto two rows');
  if (!/\.btn\s*\{[^}]*white-space:\s*nowrap;[^}]*flex-shrink:\s*0/.test(pinTipCss)) problems.push('src/tray/pin-tip.css: action buttons can shrink or break their labels');
  if (!/\.btn-icon\s*\{[^}]*width:\s*12px[^}]*height:\s*12px/.test(pinTipCss)) problems.push('src/tray/pin-tip.css: action buttons lack the 12 px suite icon');
  if (pinTipHtml.indexOf('id="tip-settings"') === -1 || pinTipHtml.indexOf('id="tip-settings"') > pinTipHtml.indexOf('id="tip-got-it"')) problems.push('src/tray/pin-tip.html: settings must be the left secondary button and Got it the right primary');
  if (!pinTipHtml.includes('M7 10v12')) problems.push('src/tray/pin-tip.html: dismiss button lacks the thumbs-up icon');
  if (pinTipHtml.includes('M18 13v6')) problems.push('src/tray/pin-tip.html: external-link glyph is still on the settings button');
  const slotKeyframes = pinTipCss.slice(pinTipCss.indexOf('@keyframes trayPinSlotGlow'));
  if (!/93%\s*\{\s*width:\s*24px;[^}]*opacity:\s*0/.test(slotKeyframes)) problems.push('src/tray/pin-tip.css: slot highlight still collapses while visible');
  if (!read('src/float/analog.html').includes('role="img"')) problems.push('src/float/analog.html: canvas has no role="img"');
  for (const [rel, snippet] of [
    ['src/float/cal.html', 'aria-label:float.prevMonth'],
    ['src/float/float.html', 'aria-label:float.start'],
    ['src/about/index.html', 'aria-label:about.linkDiag'],
    ['src/mini/menu.html', 'aria-label:gallery.close'],
  ]) {
    if (!read(rel).includes(snippet)) problems.push(`${rel}: missing "${snippet}"`);
  }
  const pressedCount = menuJs.split('setAttribute("aria-pressed"').length - 1;
  if (pressedCount < 8) problems.push(`src/mini/menu.js: expected aria-pressed syncs for pills and chips, found ${pressedCount}`);
  if (!menuJs.includes('card.setAttribute("aria-label", nameText)')) problems.push('src/mini/menu.js: gallery cards are not labelled');
  if (!floatJs.includes('window.ccI18n.t(running ? "float.pause" : "float.start")')) {
    problems.push('src/float/float.js: Start button label does not swap Start/Pause with state');
  }
  if (!aboutJs.includes('if (e.key === "Escape") closeAbout();')) problems.push('src/about/about.js: Escape does not close the dialog');
  if (!mainJs.includes('dialBadge.addEventListener("click"')) problems.push('src/main/app.js: dial badge is not wired as a button');
  if (!mainCss.includes('opacity: 0.45;')) problems.push('src/main/app.css: dial cycler is not resting partially visible');

  if (problems.length > 0) {
    console.error('SMOKE FAIL secondary-window focus/names regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS secondary focus and names (contrast token, shared ring, inert flyouts, pin-tip gate, labelled controls)');
}

smokeOnboardingLanguageOptions();
smokeAboutPortableFlag();
smokeKeyboardFocusAccess();
smokeSecondaryFocusAndNames();

/**
 * Turn 4: OS reduced-motion globally, non-destructive Escape, tip text menu,
 * and warning/danger colors driven by tokens instead of repeated literals.
 *
 * Pins: the base.css reduced-motion block, the float Escape guard (an active
 * timer/stopwatch survives Escape; an idle one still closes), the shared
 * text-context-menu wiring in the mini tip, the --rgb-warn triplet with
 * --danger-text derived from --rgb-danger, and the absence of the old
 * literal amber/grey/red hexes and hardcoded chrome surfaces outside the
 * per-skin palettes (which stay intentional).
 */
function smokeMotionEscapeAndTokens() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const baseCss = read('src/shared/base.css');
  const floatJs = read('src/float/float.js');
  const tipHtml = read('src/mini/tip.html');
  const themesCss = read('src/shared/themes.css');

  if (!baseCss.includes('@media (prefers-reduced-motion: reduce)')) {
    problems.push('src/shared/base.css: missing the global prefers-reduced-motion block');
  }
  if (!baseCss.includes('animation-duration: 0.01ms !important')) {
    problems.push('src/shared/base.css: reduced-motion block does not collapse animation durations');
  }
  if (!floatJs.includes('if (!isReset()) return;')) {
    problems.push('src/float/float.js: Escape no longer guards active timer/stopwatch state');
  }
  for (const snippet of ['../shared/text-context-menu.css', '../shared/text-context-menu.js']) {
    if (!tipHtml.includes(snippet)) problems.push(`src/mini/tip.html: missing ${snippet} (note field would get the native menu)`);
  }
  if (!themesCss.includes('--rgb-warn: 245, 158, 11')) problems.push('src/shared/themes.css: missing the --rgb-warn triplet');
  if (!themesCss.includes('color-mix(in srgb, rgb(var(--rgb-danger))')) {
    problems.push('src/shared/themes.css: --danger-text is not derived from --rgb-danger');
  }
  const literalFiles = [
    'src/main/app.css',
    'src/float/cal.css',
    'src/mini/mini.css',
    'src/float/float.css',
    'src/mini/menu.css',
    'src/float/analog.css',
  ];
  for (const rel of literalFiles) {
    const css = read(rel).toLowerCase();
    for (const literal of ['#f59e0b', 'rgba(245, 158, 11', '#94a3b8', '#ffb020', '#ff5470']) {
      if (css.includes(literal)) problems.push(`${rel}: literal ${literal} returned (use the warn/danger/text tokens)`);
    }
  }
  if (read('src/main/app.css').includes('rgba(30, 30, 35')) problems.push('src/main/app.css: context menu surface is hardcoded again');
  if (read('src/mini/menu.css').includes('#181920')) problems.push('src/mini/menu.css: menu background is hardcoded again');
  if (read('src/tray/tray.css').includes('rgba(10, 14, 25')) problems.push('src/tray/tray.css: card surface is hardcoded again');

  if (problems.length > 0) {
    console.error('SMOKE FAIL turn-4 motion/escape/token pins regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS motion, escape guard, tip text menu and tokenized warning colors');
}

smokeMotionEscapeAndTokens();

/**
 * Turn 5 semantics: real tablist tabs, aria-pressed option groups, and
 * localized schedule-time labels in all six catalogs.
 *
 * Pins: role=tab/tablist/tabpanel wiring in the Settings markup with
 * aria-selected synced by switchSettingsTab and arrow-key navigation, the
 * syncPressedGroups sweep mirroring .on/.is-active into aria-pressed for
 * every option group, alarm-day and tint pressed state at their toggle
 * sites, the Auto-Stop radio roving tabindex, and zero remaining literal
 * English schedule aria-labels (each select carries a catalog key instead,
 * with time.* present in every locale).
 */
function smokeTurn5Semantics() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const html = read('src/main/index.html');
  const appJs = read('src/main/app.js');

  const tabCount = html.match(/role="tab"/g)?.length ?? 0;
  if (tabCount !== 7) problems.push(`src/main/index.html: expected 7 role="tab" buttons, found ${tabCount}`);
  const panelCount = html.match(/role="tabpanel"/g)?.length ?? 0;
  if (panelCount !== 7) problems.push(`src/main/index.html: expected 7 role="tabpanel" panels, found ${panelCount}`);
  for (const snippet of [
    'setAttribute("aria-selected", String(isActive))',
    'ARROW_NAV_ACTIONS',
    'group.buttons[next].focus()',
    'function syncPressedGroups()',
    'syncPressedGroups();',
    'day.setAttribute("aria-pressed", String(dayOn))',
    'button.tabIndex = selected ? 0 : -1',
  ]) {
    if (!appJs.includes(snippet)) problems.push(`src/main/app.js: missing "${snippet}"`);
  }
  for (const literal of [
    'aria-label="Start Hour"',
    'aria-label="Start Minute"',
    'aria-label="Start AM/PM"',
    'aria-label="End Hour"',
    'aria-label="End Minute"',
    'aria-label="End AM/PM"',
    'aria-label="Previous month"',
    'aria-label="Next month"',
  ]) {
    if (html.includes(literal)) problems.push(`src/main/index.html: literal ${literal} returned (use a catalog key)`);
  }
  if (!html.includes('data-i18n-attr="aria-label:time.startHour"')) {
    problems.push('src/main/index.html: schedule hour selects do not carry the time.startHour catalog label');
  }
  for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const catalog = JSON.parse(read(`src/shared/locales/${lang}.json`));
    for (const key of ['time.startHour', 'time.startMinute', 'time.startPeriod', 'time.endHour', 'time.endMinute', 'time.endPeriod']) {
      if (!catalog[key]) problems.push(`src/shared/locales/${lang}.json: missing "${key}"`);
    }
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL turn-5 semantics regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS turn-5 semantics (tablist tabs, aria-pressed groups, localized schedule labels)');
}

smokeTurn5Semantics();

/**
 * Turn 6: keyboard access in the mini tip and float calendar, single cancel
 * per dialog, and --ui-scale reaching the secondary windows.
 *
 * Pins: real button wiring on the tip's clickable rows, the
 * calendar grid roving tabindex with its nav lookup and the now-styled
 * .cal-selected state, the removed duplicate cancel/close ids, the shared
 * applyUiScale helper reaching every secondary window (with ui_scale in the
 * tray payload), scaled font-size calc()s in the text-dominant stylesheets,
 * and the updated Text Size description mentioning scaled surfaces.
 */
function smokeTurn6FocusDuplicatesScale() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const tipJs = read('src/mini/tip.js');
  const calJs = read('src/float/cal.js');
  const calCss = read('src/float/cal.css');
  const html = read('src/main/index.html');
  const tintJs = read('src/shared/tint.js');
  const trayJs = read('src/tray/tray.js');
  const libRs = read('src-tauri/src/lib.rs');

  const activatable = tipJs.split('= makeButton("').length - 1;
  if (activatable !== 4) problems.push(`src/mini/tip.js: expected 4 real button rows, found ${activatable}`);
  if (!tipJs.includes('const button = document.createElement("button");')) {
    problems.push('src/mini/tip.js: makeButton must create a real button element');
  }
  for (const snippet of ['CAL_GRID_NAV', 'tabbableCell.tabIndex = 0', 'cells[next].focus()']) {
    if (!calJs.includes(snippet)) problems.push(`src/float/cal.js: missing "${snippet}"`);
  }
  if (!calCss.includes('.cal-day-cell.cal-selected')) problems.push('src/float/cal.css: .cal-selected has no style');
  for (const id of ['alarm-editor-cancel', 'note-cancel', 'alarm-confirm-close', 's-nav-close']) {
    if (html.includes(`id="${id}"`)) problems.push(`src/main/index.html: duplicate cancel/close #${id} returned`);
  }
  for (const snippet of ['function applyUiScale(value)', 'applyUiScale?.(state.ui_scale)']) {
    const src = snippet.includes('state.ui_scale') ? trayJs : tintJs;
    if (!src.includes(snippet)) problems.push(`missing "${snippet}"`);
  }
  if (!libRs.includes('ui_scale: settings.ui_scale')) problems.push('src-tauri/src/lib.rs: tray state does not carry ui_scale');
  for (const rel of ['src/tray/tray.css', 'src/about/about.css', 'src/mini/menu.css']) {
    const css = read(rel);
    if (!css.includes('font-size: calc(')) problems.push(`${rel}: no scaled font-size calc() found`);
    if (/font-size:\s*\d+(\.\d+)?px/.test(css)) problems.push(`${rel}: unscaled px font-size remains`);
  }
  const en = JSON.parse(read('src/shared/locales/en.json'));
  if (!en['settings.appearance.textSizeDesc']?.includes('floating widgets')) {
    problems.push('src/shared/locales/en.json: textSizeDesc does not mention scaled secondary surfaces');
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL turn-6 focus/duplicates/scale pins regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS turn-6 focus, single-cancel dialogs and secondary-window text scale');
}

smokeTurn6FocusDuplicatesScale();

/**
 * Turn 7 cleanup pins: localized bottom-nav labels, named calendar header
 * and clear-sound controls, keyboard-visible tooltips, themed lap/relax
 * scrollbars, inert auto-hidden nav, and no native title attributes or
 * stale version fallback left in the markup.
 */
function smokeTurn7Cleanup() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const html = read('src/main/index.html');
  const appJs = read('src/main/app.js');
  const appCss = read('src/main/app.css');
  const baseCss = read('src/shared/base.css');

  for (const snippet of ['data-i18n="nav.clock"', 'data-i18n="nav.timer"', 'data-i18n="nav.relax"']) {
    if (!html.includes(snippet)) problems.push(`src/main/index.html: missing "${snippet}"`);
  }
  if (!html.includes('data-tooltip:banner.dismiss, aria-label:banner.dismiss')) {
    problems.push('src/main/index.html: drift dismiss does not use the tooltip/aria catalog wiring');
  }
  if (html.includes('title="Dismiss notice"')) problems.push('src/main/index.html: drift dismiss still uses native title');
  if (!html.includes('id="cal-prev" data-i18n-attr="aria-label:float.prevMonth"')) {
    problems.push('src/main/index.html: calendar prev button has no localized aria-label');
  }
  const fclrButtons = html.match(/<button type="button" class="s-fclr"/g) ?? [];
  if (fclrButtons.length !== 3) problems.push(`src/main/index.html: expected 3 button clear-sound controls, found ${fclrButtons.length}`);
  if (!appJs.includes('nav.inert = !nearBottom')) problems.push('src/main/app.js: auto-hidden nav does not toggle inert with reveal');
  if (!appJs.includes('floatingNavEl.inert = hideCalendar')) problems.push('src/main/app.js: solo-clock toggle does not inert the nav');
  if (!baseCss.includes(':focus-visible::after')) problems.push('src/shared/base.css: tooltips never show on keyboard focus');
  for (const snippet of ['.lap-list::-webkit-scrollbar-thumb', '.relax-L::-webkit-scrollbar-thumb', '.relax-R::-webkit-scrollbar-thumb']) {
    if (!appCss.includes(snippet)) problems.push(`src/main/app.css: missing themed scrollbar "${snippet}"`);
  }
  if (read('src/tray/menu.html').includes('v1.7.0')) problems.push('src/tray/menu.html: stale version fallback returned');
  if (read('src/shared/relax-mixes.js').includes('button.title = name')) problems.push('src/shared/relax-mixes.js: mix buttons still use native title');

  if (problems.length > 0) {
    console.error('SMOKE FAIL turn-7 cleanup pins regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS turn-7 cleanup (nav labels, named header/clear controls, focus tooltips, themed scrollbars, inert solo nav)');
}

smokeTurn7Cleanup();

/**
 * Turn 8 pins: context menus as real menus, Mini tablist tabs, and localized
 * native window titles through the bridge helper.
 */
function smokeTurn8MenusTabsTitles() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const html = read('src/main/index.html');
  const appJs = read('src/main/app.js');
  const menuHtml = read('src/mini/menu.html');
  const menuJs = read('src/mini/menu.js');
  const bridge = read('src/shared/tauri-bridge.js');

  const ctxButtons = html.match(/<button type="button" role="menuitem" class="ctx-item/g) ?? [];
  if (ctxButtons.length !== 12) problems.push(`src/main/index.html: expected 12 menuitem buttons, found ${ctxButtons.length}`);
  if (!html.includes('id="full-ctx-menu" role="menu"') || !html.includes('id="alarm-ctx-menu" role="menu"')) {
    problems.push('src/main/index.html: context menus lack role="menu"');
  }
  for (const snippet of [
    'fullCtxMenu.querySelector(".ctx-item")?.focus()',
    'alarmCtxMenu.querySelector(".ctx-item")?.focus()',
    'ctxReturnFocus?.focus?.()',
    'ARROW_NAV_ACTIONS[e.key]',
  ]) {
    if (!appJs.includes(snippet)) problems.push(`src/main/app.js: missing "${snippet}"`);
  }
  const tabCount = menuHtml.match(/role="tab" aria-selected=/g)?.length ?? 0;
  if (tabCount !== 10) problems.push(`src/mini/menu.html: expected 10 role="tab" buttons, found ${tabCount}`);
  const panelCount = menuHtml.match(/role="tabpanel"/g)?.length ?? 0;
  if (panelCount !== 10) problems.push(`src/mini/menu.html: expected 10 role="tabpanel" panels, found ${panelCount}`);
  if (!menuJs.includes('MINI_TAB_NAV')) problems.push('src/mini/menu.js: missing MINI_TAB_NAV arrow handling');
  const selectedSyncs = menuJs.split('setAttribute("aria-selected"').length - 1;
  if (selectedSyncs < 10) problems.push(`src/mini/menu.js: expected aria-selected syncs at restore+click sites, found ${selectedSyncs}`);
  if (!bridge.includes('setWindowTitle: (key) =>')) problems.push('src/shared/tauri-bridge.js: missing setWindowTitle helper');
  for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const catalog = JSON.parse(read(`src/shared/locales/${lang}.json`));
    for (const key of ['windowTitle.mini', 'windowTitle.menu', 'windowTitle.tray', 'windowTitle.about', 'windowTitle.miniTip']) {
      if (!catalog[key]) problems.push(`src/shared/locales/${lang}.json: missing "${key}"`);
    }
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL turn-8 menus/tabs/titles regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS turn-8 menus, tabs and localized window titles');
}

smokeTurn8MenusTabsTitles();

/**
 * Context-menu keyboard standard: Shift+F10 / Menu key opens the context menu
 * for the focused element in every window that owns one, editable fields keep
 * their shared menu, and the Mini menu restores focus to its caller.
 */
function smokeContextMenuKeyboard() {
  const problems = [];
  const read = (rel) => fs.readFileSync(rel, 'utf8');
  const htmls = [
    'src/main/index.html',
    'src/mini/index.html',
    'src/mini/menu.html',
    'src/mini/tip.html',
    'src/float/float.html',
    'src/float/analog.html',
    'src/float/cal.html',
    'src/float/relax.html',
  ];
  for (const rel of htmls) {
    if (!read(rel).includes('../shared/context-menu-key.js')) {
      problems.push(`${rel}: missing ../shared/context-menu-key.js`);
    }
  }
  const keyJs = read('src/shared/context-menu-key.js');
  for (const snippet of ['isContextMenuKey', 'event.key === "ContextMenu"', 'event.key === "F10"', 'function anchorPoint']) {
    if (!keyJs.includes(snippet)) problems.push(`src/shared/context-menu-key.js: missing "${snippet}"`);
  }
  const appJs = read('src/main/app.js');
  for (const snippet of [
    'window.ccContextMenuKey.isContextMenuKey(e)',
    'showFullContextMenu(point.x, point.y)',
    'showAlarmContextMenu(point.x, point.y, alarmCard.dataset.alarmId)',
  ]) {
    if (!appJs.includes(snippet)) problems.push(`src/main/app.js: missing "${snippet}"`);
  }
  for (const rel of [
    'src/mini/mini.js',
    'src/float/float.js',
    'src/float/analog.js',
    'src/float/cal.js',
    'src/float/relax.js',
  ]) {
    if (!read(rel).includes('window.ccContextMenuKey.isContextMenuKey(e)')) {
      problems.push(`${rel}: missing Shift+F10 / Menu key handler`);
    }
  }
  const textMenuJs = read('src/shared/text-context-menu.js');
  for (const snippet of [
    'menu.setAttribute("role", "menu")',
    'window.ccContextMenuKey.isContextMenuKey(event)',
    'enabledButtons()[0]?.focus();',
    'hide(true)',
  ]) {
    if (!textMenuJs.includes(snippet)) problems.push(`src/shared/text-context-menu.js: missing "${snippet}"`);
  }
  const menuJs = read('src/mini/menu.js');
  for (const snippet of [
    'const MENU_ROW_NAV',
    'focusFirstMenuControl()',
    'window.cc.closeMenuPopup({ restoreFocus: true });',
  ]) {
    if (!menuJs.includes(snippet)) problems.push(`src/mini/menu.js: missing "${snippet}"`);
  }
  const libRs = read('src-tauri/src/lib.rs');
  for (const snippet of ['restore_focus: Option<bool>', 'window.set_focus();']) {
    if (!libRs.includes(snippet)) problems.push(`src-tauri/src/lib.rs: missing "${snippet}"`);
  }
  for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const catalog = JSON.parse(read(`src/shared/locales/${lang}.json`));
    if (!catalog['shortcuts.itemContextMenu']) {
      problems.push(`src/shared/locales/${lang}.json: missing "shortcuts.itemContextMenu"`);
    }
  }

  if (problems.length > 0) {
    console.error('SMOKE FAIL context-menu keyboard standard regressed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS context-menu keyboard standard (Shift+F10 / Menu key, field menu, Mini menu focus restore)');
}

smokeContextMenuKeyboard();

// Renderer isolation for a Tauri app: there is no Electron `sandbox` flag
// here, so the CSP and the capability windows are the lockdown. The CSP must
// stay set and complete, and every capability must name the windows it
// grants instead of `"*"`; a regression to `csp: null` or a wildcard fails
// here instead of at the next security audit.
function smokeRendererIsolation() {
  const problems = [];
  const tauriConfig = JSON.parse(fs.readFileSync(path.join('src-tauri', 'tauri.conf.json'), 'utf8'));
  const csp = tauriConfig.app?.security?.csp;
  if (typeof csp !== 'string' || !csp.trim()) {
    problems.push('src-tauri/tauri.conf.json app.security.csp is missing or empty');
  } else {
    if (!/default-src\s+'self'/.test(csp)) problems.push('CSP has no default-src \'self\'');
    if (!/script-src\s+'self'/.test(csp)) problems.push('CSP has no script-src \'self\'');
    if (/'unsafe-eval'/.test(csp)) problems.push('CSP allows \'unsafe-eval\'');
    if (!/object-src\s+'none'/.test(csp)) problems.push('CSP has no object-src \'none\'');
    if (!/base-uri\s+'none'/.test(csp)) problems.push('CSP has no base-uri \'none\'');
    if (!/form-action\s+'none'/.test(csp)) problems.push('CSP has no form-action \'none\'');
  }
  const capabilitiesDir = path.join('src-tauri', 'capabilities');
  const capabilityFiles = fs.readdirSync(capabilitiesDir).filter((name) => name.endsWith('.json'));
  if (capabilityFiles.length === 0) problems.push('src-tauri/capabilities has no capability files');
  for (const name of capabilityFiles) {
    const capability = JSON.parse(fs.readFileSync(path.join(capabilitiesDir, name), 'utf8'));
    if (capability.windows?.includes('*')) problems.push(`capabilities/${name} grants all windows`);
    if ((capability.permissions ?? []).includes('opener:default')) {
      problems.push(`capabilities/${name} grants opener:default, which allows any URL`);
    }
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL renderer isolation (CSP / capabilities):');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS CSP is complete and capabilities name their windows');
}

smokeRendererIsolation();

// Release gate: the signing secrets are checked before the build and the
// published .sig is verified right after it. The updater refuses an
// installer it cannot verify, so a release built without a signature must
// fail here instead of shipping an unusable draft.
function smokeReleaseGate() {
  const problems = [];
  const workflow = fs.readFileSync(path.join('.github', 'workflows', 'release.yml'), 'utf8');
  const gateIndex = workflow.indexOf('- name: Validate updater signing secrets');
  const buildIndex = workflow.indexOf('- name: Build and create draft release');
  const sigIndex = workflow.indexOf('- name: Verify the updater signature was published');
  const portableIndex = workflow.indexOf('- name: Package portable build');
  if (gateIndex === -1) {
    problems.push('the release workflow has no signing-secret gate before the build');
  } else {
    if (!workflow.slice(gateIndex, gateIndex + 1200).includes('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')) {
      problems.push('the signing-secret gate does not check TAURI_SIGNING_PRIVATE_KEY_PASSWORD');
    }
    if (gateIndex > buildIndex) problems.push('the signing-secret gate must run before the build');
  }
  if (sigIndex === -1) {
    problems.push('the release workflow has no updater signature check after the build');
  } else if (buildIndex === -1 || sigIndex < buildIndex || sigIndex > portableIndex) {
    problems.push('the updater signature check must run after the build and before packaging the portable build');
  }
  if (problems.length > 0) {
    console.error('SMOKE FAIL release gate (signing secrets / .sig):');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMOKE PASS release gates on signing secrets and verifies the published .sig');
}

smokeReleaseGate();

smokeNoTrackedIgnoredFiles();
