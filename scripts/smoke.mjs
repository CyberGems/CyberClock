import { execFileSync } from 'node:child_process';
// Minimal deterministic smoke check for CyberClock.
// Verifies that the repo still has its entry points and the core domain vocabulary.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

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
  assert.equal(tint.PRESETS[0].id, 'cyan');
  assert.equal(tint.PRESETS[2].id, 'azure');
  assert.equal(tint.resolve('azure').seed, '#6f9fe8');
  assert.equal(tint.resolve('cyan').seed, '#5ac8dc');
  assert.equal(tint.apply(), 'cyan');
  const css = fs.readFileSync('src/shared/themes.css', 'utf8');
  for (const name of ['--rgb-accent', '--rgb-b', '--rgb-c']) {
    assert.equal(css.match(new RegExp(`${name}:\\s*([^;]+);`))[1], properties[name]);
  }
  assert.match(fs.readFileSync('src-tauri/src/settings.rs', 'utf8'), /theme: "cyan"\.to_string\(\)/);
  for (const preset of tint.PRESETS) assert.equal(tint.apply(preset.id), preset.id);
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

execFileSync(process.execPath, ['--test', 'tests/settings-feedback.test.mjs', 'tests/settings-search.test.mjs'], { stdio: 'inherit' });

const onbLibRs = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');
const onbHtml = fs.readFileSync('src/main/index.html', 'utf8');
assert.ok(onbLibRs.includes('onboarding_done'), 'lib.rs must gate tray pin tip on onboarding_done');
assert.ok(onbHtml.includes('id="onb-overlay"'), 'index.html missing onboarding overlay');

execFileSync(process.execPath, ['scripts/check-github-star.mjs'], { stdio: 'inherit' });
