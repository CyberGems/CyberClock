import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// update-utils.js is a browser IIFE that reads the language from window.ccI18n,
// so the test harness provides a minimal window global before importing it.
globalThis.window = { ccI18n: { getEffectiveLang: () => 'en' } };
await import(pathToFileURL(path.join(here, '../src/shared/update-utils.js')).href);
const { clearLegacySkip, isSkipped, parseChangelogHighlights, portableUrl, releaseUrl } = globalThis.window.ccUpdates;

const nestedBody = `## 📋 CyberClock v1.17.0: Release Notes

<!-- changelog-summary:start -->
Summary line for toasts.
<!-- changelog-summary:end -->

> **New to CyberLauncher?** Placeholder quote.

---

### ✨ Key Features & Highlights

- 🕐 **Mini Mode windows**:
  - First nested detail line.
  - Second nested detail that
  continues on a soft-wrapped line.
- 🧘 **Full Mode in background**: flat bullet text.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades

- 🕐 **Ventanas del Modo Mini**:
  - Primer detalle anidado.

### ⚠️ Antes de instalar

- **Windows:** esta versión aún no está firmada digitalmente.

</details>

---

### ⚠️ Before you install

- **Windows:** this release is not code-signed yet.
`;

test('parseChangelogHighlights keeps flat bullet bodies unchanged', () => {
  const peek = parseChangelogHighlights('- Flat bullet one\n- Flat bullet two\n- Flat bullet three');
  assert.equal(peek.length, 3);
  assert.equal(peek[0], 'Flat bullet one');
});

test('parseChangelogHighlights absorbs nested sub-bullets into their parent bullet', () => {
  const peek = parseChangelogHighlights(nestedBody);
  assert.equal(peek.length, 2);
  assert.match(peek[0], /^🕐 Mini Mode windows/);
  assert.match(peek[0], /First nested detail line/);
  assert.match(peek[0], /Second nested detail that continues on a soft-wrapped line/);
  assert.equal(peek[1], '🧘 Full Mode in background: flat bullet text.');
});

test('parseChangelogHighlights merges soft-wrapped continuation lines', () => {
  const peek = parseChangelogHighlights('- Bullet that\nkeeps going.\n- Next bullet');
  assert.deepEqual(peek, ['Bullet that keeps going.', 'Next bullet']);
});

test('parseChangelogHighlights picks the Spanish block when the language is es', () => {
  globalThis.window.ccI18n.getEffectiveLang = () => 'es';
  const peek = parseChangelogHighlights(nestedBody);
  assert.equal(peek.length, 1);
  assert.match(peek[0], /^🕐 Ventanas del Modo Mini/);
  // The install guidance stays stripped from in-app previews.
  assert.doesNotMatch(peek[0], /firmada digitalmente/);
  globalThis.window.ccI18n.getEffectiveLang = () => 'en';
});

test('parseChangelogHighlights falls back to paragraphs when no bullets exist', () => {
  const peek = parseChangelogHighlights('Just a paragraph.\n\nAnother one.');
  assert.deepEqual(peek, ['Just a paragraph.', 'Another one.']);
});

test('English fallback strips a Spanish heading section as well as a details block', () => {
  const body = `### New features
- English highlight

### 🇪🇸 Español
- Novedad en español

### Another English section
- Kept bullet`;
  const peek = parseChangelogHighlights(body);
  assert.deepEqual(peek, ['English highlight', 'Kept bullet']);
});

test('parseChangelogHighlights dedupes and keeps the tail of the list', () => {
  const peek = parseChangelogHighlights('- One\n- One\n- Two\n- Three\n- Four\n- Five');
  assert.deepEqual(peek, ['One', 'Two', 'Three', 'Four', 'Five']);
});

test('releaseUrl handles missing and prefixed versions', () => {
  assert.match(releaseUrl(null), /releases$/);
  assert.match(releaseUrl('v1.2.3'), /releases\/tag\/v1\.2\.3$/);
});

test('the peek excludes installer, package and checksums sections from the release template', () => {
    const body = `### Highlights
- Faster timers

### ℹ️ Before you install
- Installer documentation

### 📦 Downloads & Packages
- Installer and portable ZIP

### 🔐 VirusTotal and SHA256
- Checksum details`;
    assert.deepEqual(parseChangelogHighlights(body), ['Faster timers']);
    assert.deepEqual(parseChangelogHighlights(body.replace('Before you install', 'Antes de instalar')), ['Faster timers']);
});

test('the portable action links directly to the versioned ZIP', () => {
    assert.equal(portableUrl('v1.2.3'),
        'https://github.com/CyberGems/CyberClock/releases/download/v1.2.3/CyberClock_1.2.3_x64-portable.zip');
});

test('existing Full Mode and Mini skips still apply to the matching version', () => {
    const storage = new Map([
        ['cyberclock_skipped_update_version', 'v1.1.0'],
        ['cc_update_skip_version', '1.2.3'],
    ]);
    globalThis.localStorage = {
        getItem: (key) => storage.get(key),
        removeItem: (key) => storage.delete(key),
    };
    try {
        assert.equal(isSkipped('1.1.0'), true);
        assert.equal(isSkipped('v1.2.3'), true);
        assert.equal(isSkipped('1.2.4', 'v1.2.4'), true);
        clearLegacySkip('1.2.3');
        assert.equal(isSkipped('1.2.3'), false);
        assert.equal(isSkipped('1.1.0'), true);
    } finally {
        delete globalThis.localStorage;
    }
});
