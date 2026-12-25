// Suite Help submenu standard for CyberClock (SUITE-TRAY-HELP.md).
//
// Pins the order, separators, localized labels, destinations, diamond website
// icon and no-clipping layout contract for both the tray Help flyout and the
// Help flyout inside the in-app More menu. Runtime geometry is measured in
// scripts/check-tray-rows.mjs while a real build is running.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const trayHtml = read('src/tray/menu.html');
const mainHtml = read('src/main/index.html');
const trayJs = read('src/tray/tray.js');
const appJs = read('src/main/app.js');
const aboutJs = read('src/about/about.js');
const trayCss = read('src/tray/tray.css');
const appCss = read('src/main/app.css');
const libRs = read('src-tauri/src/lib.rs');

const LANGUAGES = ['en', 'es', 'de', 'fr', 'it', 'pt'];

function extractById(html, id) {
  const marker = `id="${id}"`;
  const at = html.indexOf(marker);
  assert.notEqual(at, -1, `missing #${id}`);
  const open = html.lastIndexOf('<div', at);
  assert.ok(open !== -1, `missing opening div for #${id}`);
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = open;
  let depth = 0;
  for (let match = re.exec(html); match; match = re.exec(html)) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) return html.slice(open, re.lastIndex);
    } else {
      depth += 1;
    }
  }
  throw new Error(`unbalanced markup for #${id}`);
}

function parseMenuTokens(block) {
  const tokens = [];
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>|<div\b([^>]*)><\/div>/g;
  for (let match = re.exec(block); match; match = re.exec(block)) {
    if (match[1] !== undefined) {
      const attrs = match[1];
      const body = match[2];
      const action = /data-action="([^"]+)"/.exec(attrs)?.[1];
      assert.ok(action, `button without data-action in Help menu: ${attrs}`);
      const label = /<(?:span|div)\b[^>]*class="(?:label|lbl)"[^>]*>/.exec(body)?.[0] ?? '';
      const key = /data-i18n="([^"]+)"/.exec(label)?.[1]
        ?? /data-i18n="([^"]+)"/.exec(body)?.[1];
      assert.ok(key, `Help row ${action} has no data-i18n label`);
      const icon = /data-ico="([^"]+)"/.exec(body)?.[1] ?? '';
      tokens.push({ type: 'item', action, key, icon });
    } else {
      const attrs = match[3];
      if (/class="[^"]*(?:tray-sub-sep|tbar-more-divider)[^"]*"/.test(attrs)) {
        tokens.push({ type: 'sep' });
      }
    }
  }
  return tokens;
}

const TRAYCASE = [
  ['center-widgets', 'tray.centerWidgets'],
  ['datetime-properties', 'tray.datetimeProperties'],
  ['sep'],
  ['keyboard-shortcuts', 'shortcuts.title'],
  ['docs', 'tray.docs'],
  ['faq', 'tray.faq'],
  ['changelog', 'tray.changelog'],
  ['report-issue', 'tray.reportIssue'],
  ['copy-diagnostic-info', 'about.linkDiag'],
  ['sep'],
  ['github-star', 'github.star'],
  ['website', 'tray.homepage'],
  ['donate', 'tray.donate'],
  ['sep'],
  ['pin-tray-icon', 'tray.pinTrayIcon'],
  ['sep'],
  ['check-updates', 'tray.checkUpdates'],
  ['about-modal', 'tray.aboutItem'],
];

const MORECASE = [
  ['center_widgets', 'tray.centerWidgets'],
  ['datetime_properties', 'tray.datetimeProperties'],
  ['sep'],
  ['shortcuts', 'shortcuts.title'],
  ['docs', 'tray.docs'],
  ['faq', 'tray.faq'],
  ['changelog', 'tray.changelog'],
  ['report_issue', 'tray.reportIssue'],
  ['copy_diagnostic_info', 'about.linkDiag'],
  ['sep'],
  ['github-star', 'github.star'],
  ['website', 'tray.homepage'],
  ['sep'],
  ['pin_tray_icon', 'tray.pinTrayIcon'],
  ['sep'],
  ['check_updates', 'tray.checkUpdates'],
  ['about', 'tray.aboutItem'],
];

function expectedTokens(spec) {
  return spec.map(([action, key]) => (action === 'sep' ? { type: 'sep' } : { type: 'action', action, key }));
}

test('tray Help flyout follows the suite order and uses the approved keys', () => {
  const tokens = parseMenuTokens(extractById(trayHtml, 'flyout-help'));
  assert.deepEqual(
    tokens.map((token) => (token.type === 'sep' ? { type: 'sep' } : { type: 'action', action: token.action, key: token.key })),
    expectedTokens(TRAYCASE),
  );
  const website = tokens.find((token) => token.action === 'website');
  assert.equal(website.icon, 'gem', 'the website row must use the suite diamond glyph');
  assert.ok(!tokens.some((token) => token.icon === 'globe'), 'Help must not use the globe glyph');
});

test('in-app More Help flyout matches the tray standard, with Donate only at the top', () => {
  const helpBlock = extractById(mainHtml, 'tbar-help-menu');
  const tokens = parseMenuTokens(helpBlock);
  assert.deepEqual(
    tokens.map((token) => (token.type === 'sep' ? { type: 'sep' } : { type: 'action', action: token.action, key: token.key })),
    expectedTokens(MORECASE),
  );
  assert.ok(!tokens.some((token) => token.action === 'donate'), 'Donate must not be repeated inside the More Help flyout');

  const website = tokens.find((token) => token.action === 'website');
  assert.equal(website.icon, 'gem', 'the website row must use the suite diamond glyph');

  const menuBlock = extractById(mainHtml, 'tbar-more-menu');
  const topLevel = parseMenuTokens(menuBlock).filter((token) => token.type === 'item');
  assert.equal(topLevel[0]?.action, 'donate', 'Donate stays first in the More menu');
  assert.ok(topLevel.some((token) => token.action === 'help' && token.key === 'tray.help'),
    'Help stays a top-level row in the More menu');
  assert.ok(!topLevel.some((token) => token.action === 'github-star'), 'Star on GitHub lives inside Help only');
  assert.ok(!topLevel.some((token) => token.action === 'center_widgets' || token.action === 'datetime_properties'),
    'CyberClock extras live in the Help flyout only');
  assert.ok(menuBlock.indexOf('id="tbar-help-menu"') === -1,
    'Help rows live outside the More menu, in their own flyout panel');
  assert.ok(mainHtml.indexOf('id="tbar-help-menu"') > mainHtml.indexOf('id="tbar-more-menu"'),
    'the Help flyout is a sibling after the More menu, not nested inside it');
  // Lives directly under <body>, after the .app root: outside .tbar (z-index 20)
  // so .floating-nav (z-index 50) can never paint above it.
  assert.ok(mainHtml.indexOf('id="tbar-help-menu"') > mainHtml.lastIndexOf('id="onb-finish"'),
    'the Help flyout lives outside the app shell and titlebar stacking context');
  assert.match(helpBlock, /class="tbar-help-flyout"/, 'the Help panel is a flyout, not an inline accordion section');
});

test('Help flyout opens beside the Help row, flips at the edge and closes with the More menu', () => {
  for (const fragment of [
    'function openHelpFlyout(trigger, fromKeyboard = false)',
    'function closeHelpFlyout(refocus = false)',
    'function scheduleHelpFlyoutOpen(fromKeyboard = false)',
    'function scheduleHelpFlyoutClose()',
    'const spaceRight = window.innerWidth - rect.right - gap - margin',
    'const spaceLeft = rect.left - gap - margin',
    'const footerNav = document.querySelector(".floating-nav");',
    'footerNav.getBoundingClientRect().top - margin',
    'const maxTop = Math.max(margin, bottomLimit - naturalHeight);',
    'const maxHeightPx = Math.max(margin, bottomLimit - top);',
    'tbarHelpBtn.addEventListener("mouseenter", () => scheduleHelpFlyoutOpen(false))',
    'tbarHelpBtn.addEventListener("mouseleave", scheduleHelpFlyoutClose)',
    'tbarHelpMenu.addEventListener("mouseenter", clearHelpFlyoutTimer)',
    'tbarHelpMenu.addEventListener("mouseleave", scheduleHelpFlyoutClose)',
    'function helpMenuItems()',
    'function focusHelpMenuItem(index)',
    'if (e.key === "ArrowRight" && document.activeElement === tbarHelpBtn)',
    'if (activePanel === "help" && e.key === "ArrowLeft")',
    'const inFlyout = !!(tbarHelpMenu && !tbarHelpMenu.hidden',
    'function focusMenuItemByPanel(panel, index)',
    'if (target !== tbarHelpBtn) closeHelpFlyout(false);',
    'closeHelpFlyout(true)',
    'if (action === "help")',
  ]) {
    assert.ok(appJs.includes(fragment), `app.js missing flyout behavior "${fragment}"`);
  }
  assert.ok(!appJs.includes('btn.querySelector("[data-help-chevron]").textContent'),
    'the chevron must rotate with CSS, not be swapped in JS');

  const flyoutRule = /\.tbar-help-flyout\s*\{[^}]*\}/.exec(appCss)?.[0] ?? '';
  assert.match(flyoutRule, /position:\s*fixed\s*;/, 'Help flyout positions itself in the viewport');
  assert.match(flyoutRule, /width:\s*max-content\s*;/, 'Help flyout must size to its longest label');
  assert.doesNotMatch(flyoutRule, /max-width\s*:/, 'Help flyout must not cap its width');
  assert.match(appCss, /\.tbar-help-flyout\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s,
    'a hidden flyout must stay out of layout');
  assert.match(appCss, /\.tbar-more-item\.help-item\[aria-expanded="true"\]\s*\[data-help-chevron\]\s*\{[^}]*transform:\s*rotate\(90deg\)/s,
    'the chevron rotates while the flyout is open');
});

test('Help labels match the standard in English and Spanish and exist in all six locales', () => {
  const expected = {
    en: {
      'tray.help': 'Help',
      'shortcuts.title': 'Keyboard shortcuts',
      'tray.docs': 'Online documentation',
      'tray.faq': 'FAQ',
      'tray.changelog': 'Changelog',
      'tray.reportIssue': 'Report an issue',
      'about.linkDiag': 'Copy diagnostic info',
      'github.star': 'Star on GitHub',
      'tray.homepage': 'Official website',
      'tray.donate': 'Donate',
      'tray.pinTrayIcon': 'Keep visible in tray...',
      'tray.checkUpdates': 'Check for updates...',
      'tray.aboutItem': 'About CyberClock...',
    },
    es: {
      'tray.help': 'Ayuda',
      'shortcuts.title': 'Atajos de teclado',
      'tray.docs': 'Documentación online',
      'tray.faq': 'Preguntas frecuentes',
      'tray.changelog': 'Registro de cambios',
      'tray.reportIssue': 'Reportar un problema',
      'about.linkDiag': 'Copiar info de diagnóstico',
      'github.star': 'Dar una estrella en GitHub',
      'tray.homepage': 'Sitio web oficial',
      'tray.donate': 'Donar',
      'tray.pinTrayIcon': 'Mantener visible en la bandeja...',
      'tray.checkUpdates': 'Buscar actualizaciones...',
      'tray.aboutItem': 'Acerca de CyberClock...',
    },
  };
  const catalogs = {};
  for (const code of LANGUAGES) {
    catalogs[code] = JSON.parse(read(`src/shared/locales/${code}.json`));
    for (const key of Object.keys(expected.en)) {
      const value = catalogs[code][key];
      assert.equal(typeof value, 'string', `${code} missing ${key}`);
      assert.ok(value.trim(), `${code} has an empty ${key}`);
      assert.ok(!/[\r\n]/.test(value), `${code} ${key} must stay on one line`);
    }
  }
  for (const [code, values] of Object.entries(expected)) {
    for (const [key, value] of Object.entries(values)) {
      assert.equal(catalogs[code][key], value, `${code} ${key}`);
    }
  }
  // The four new or reworded standard strings must be real translations, not
  // English placeholders, in every non-English catalog.
  for (const code of LANGUAGES.filter((item) => item !== 'en')) {
    for (const key of ['tray.docs', 'tray.homepage', 'tray.pinTrayIcon', 'tray.reportIssue', 'about.linkDiag', 'tray.aboutItem']) {
      assert.notEqual(catalogs[code][key], catalogs.en[key], `${code} ${key} copies English`);
    }
  }
});

test('Help destinations point at each repository resource', () => {
  for (const fragment of [
    'docs: `${REPO_URL}/wiki`',
    'faq: `${REPO_URL}/wiki/FAQ`',
    'changelog: `${REPO_URL}/blob/master/CHANGELOG.md`',
    '"report-issue": `${REPO_URL}/issues`',
    'website: "https://cybergems.org"',
    'donate: "https://github.com/CyberGems/CyberClock#%EF%B8%8F-donate"',
    'action === "github-star"',
    'window.cc.starRepository()',
    'action === "pin-tray-icon"',
    'window.cc.showTrayPinTip',
    'HELP_URLS[action]',
  ]) {
    assert.ok(trayJs.includes(fragment), `tray.js missing "${fragment}"`);
  }
  for (const fragment of [
    'openExternalUrl("https://github.com/CyberGems/CyberClock/wiki")',
    'openExternalUrl("https://github.com/CyberGems/CyberClock/wiki/FAQ")',
    'openExternalUrl("https://github.com/CyberGems/CyberClock/blob/master/CHANGELOG.md")',
    'openExternalUrl("https://github.com/CyberGems/CyberClock/issues")',
    'action === "copy_diagnostic_info"',
    'window.ccDiagnostics.copy()',
    'openExternalUrl("https://cybergems.org")',
    'https://github.com/CyberGems/CyberClock#%EF%B8%8F-donate',
    'action === "report_issue"',
    'action === "pin_tray_icon"',
    'window.cc.showTrayPinTip',
    'window.cc.starRepository()',
  ]) {
    assert.ok(appJs.includes(fragment), `app.js missing "${fragment}"`);
  }
});

test('Help rows cannot clip: the flyout grows and More menu has no width cap', () => {
  const helpRule = /#flyout-help\s*\{[^}]*\}/.exec(trayCss)?.[0] ?? '';
  assert.match(helpRule, /width:\s*max-content\s*;/, '#flyout-help must size to its longest label');
  assert.doesNotMatch(helpRule, /max-width\s*:/, '#flyout-help must not cap its width');
  const helpLabelRule = /#flyout-help\s+\.tray-item\s+\.label\s*\{[^}]*\}/.exec(trayCss)?.[0] ?? '';
  assert.match(helpLabelRule, /overflow:\s*visible\s*;/, 'Help labels must not hide overflow');
  assert.match(helpLabelRule, /text-overflow:\s*clip\s*;/, 'Help labels must not use ellipsis');

  const slotWidth = Number(/\.tray-flyout-slot\s*\{[^}]*width:\s*(\d+)px/.exec(trayCss)?.[1]);
  const rustExtra = Number(/const TRAY_MENU_FLYOUT_EXTRA_W:\s*f64\s*=\s*([\d.]+)\s*;/.exec(libRs)?.[1]);
  assert.ok(Number.isFinite(slotWidth) && slotWidth > 250, 'the flyout slot must be wide enough for Help');
  assert.equal(rustExtra, slotWidth + 4, 'Rust geometry must reserve the same flyout slot width plus the 4px gap');

  const moreMenuRule = /\.tbar-more-menu\s*\{[^}]*\}/.exec(appCss)?.[0] ?? '';
  assert.match(moreMenuRule, /width:\s*max-content\s*;/, 'More menu must size to its content');
  assert.doesNotMatch(moreMenuRule, /max-width\s*:/, 'More menu must not cap its width');
  const moreLabelRule = /\.tbar-more-item\s+\.lbl\s*\{[^}]*\}/.exec(appCss)?.[0] ?? '';
  assert.doesNotMatch(moreLabelRule, /text-overflow|overflow:\s*hidden/, 'More menu labels must not clip');

  const flyoutRule = /\.tbar-help-flyout\s*\{[^}]*\}/.exec(appCss)?.[0] ?? '';
  assert.match(flyoutRule, /width:\s*max-content\s*;/, 'Help flyout must size to its longest label');
  assert.doesNotMatch(flyoutRule, /max-width\s*:/, 'Help flyout must not cap its width');
});


test('Copy diagnostic info shares one builder across About and both Help menus', () => {
  for (const rel of ['src/about/index.html', 'src/tray/menu.html', 'src/main/index.html']) {
    assert.ok(read(rel).includes('<script src="../shared/diagnostics.js"></script>'),
      `${rel} must load the shared diagnostics script`);
  }
  const shared = read('src/shared/diagnostics.js');
  for (const fragment of [
    'window.ccDiagnostics = { build, copy };',
    '### CyberClock Diagnostic Information',
    'navigator.clipboard.writeText(text)',
  ]) {
    assert.ok(shared.includes(fragment), `diagnostics.js missing "${fragment}"`);
  }
  assert.ok(aboutJs.includes('window.ccDiagnostics.copy()'),
    'About must use the shared diagnostics builder');
  assert.ok(!aboutJs.includes('### CyberClock Diagnostic Information'),
    'About must not duplicate the diagnostic report lines');
});
