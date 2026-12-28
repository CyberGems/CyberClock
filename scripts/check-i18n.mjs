#!/usr/bin/env node
/**
 * i18n guard: fail when a shipped locale is out of sync with English.
 *
 * Checks:
 *   - the runtime registry files match `languages.json` and every registered
 *     language has a catalog;
 *   - key parity against `en.json` (missing and orphaned keys), except extra
 *     plural forms a target language legitimately needs;
 *   - placeholder drift (`{name}` sets must match);
 *   - empty values;
 *   - plural categories from `Intl.PluralRules`, and counted strings that
 *     never got a family;
 *   - the generated `locales.generated.js` artifact matches the JSON sources;
 *   - `data-i18n*` keys used by the markup all resolve, and no catalog key is
 *     completely unused;
 *   - `tauri.conf.json` NSIS languages and `installer.nsh` LangString LCIDs
 *     agree with the registry.
 *
 * Usage: npm run i18n:check
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const sharedDir = path.join(root, "src", "shared");
const localesDir = path.join(sharedDir, "locales");

const registryPath = path.join(sharedDir, "languages.json");
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const CODES = registry.languages.map((language) => language.code);
const DEFAULT_LOCALE = registry.defaultLanguage;
const PLURAL_CATEGORIES = ["zero", "one", "two", "few", "many", "other"];
const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER_RE = /\{(\w+)\}/g;
const COUNTED_RE = /\{\s*(count|n)\s*\}/;

/** Failures by category, printed as the suite's shared summary block. */
const failures = new Map();
let failed = false;

function record(category) {
    failures.set(category, (failures.get(category) ?? 0) + 1);
}

function problem(category, message) {
    console.error(`  - ${message}`);
    record(category);
    failed = true;
}

function printSummary() {
    if (failures.size === 0) return;
    const total = [...failures.values()].reduce((sum, count) => sum + count, 0);
    console.error(`\nLocalization: ${total} problem(s) found:`);
    for (const [category, count] of [...failures.entries()].sort((a, b) => b[1] - a[1])) {
        console.error(`  ${category.padEnd(32)} ${count}`);
    }
}

function placeholders(value) {
    return [...String(value).matchAll(PLACEHOLDER_RE)].map((match) => match[1]).sort().join(",");
}

function readCatalog(code) {
    const file = path.join(localesDir, `${code}.json`);
    if (!fs.existsSync(file)) {
        throw new Error(`Missing locale file: ${path.relative(root, file)}`);
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** Base key of a plural form, or null when the key is not a plural form. */
function pluralBase(key) {
    const match = PLURAL_SUFFIX_RE.exec(key);
    return match ? key.slice(0, -match[0].length) : null;
}

/** Categories a language can select for realistic counts. */
function reachableCategories(code) {
    const rules = new Intl.PluralRules(code === "pt" ? "pt-BR" : code);
    const categories = new Set();
    for (const sample of [0, 1, 2, 5, 1000000, 2000000]) {
        categories.add(rules.select(sample));
    }
    return categories;
}

/** True when the catalog carries at least one form of `base`. */
function hasFamily(keys, base) {
    return PLURAL_CATEGORIES.some((category) => keys.has(`${base}_${category}`));
}

/* ── 1. Registry and catalogs ─────────────────────────────── */

const catalogs = {};
for (const code of CODES) {
    try {
        catalogs[code] = readCatalog(code);
    } catch (error) {
        console.error(`i18n:check: ${error.message}`);
        record("Missing catalog");
        failed = true;
    }
}

if (!catalogs[DEFAULT_LOCALE]) {
    console.error(`i18n:check: the default catalog (${DEFAULT_LOCALE}.json) is missing`);
    process.exit(1);
}

const reference = catalogs[DEFAULT_LOCALE];
const referenceKeys = Object.keys(reference);
// A guard that loads no key passes every comparison below. Fail loudly.
if (referenceKeys.length === 0) {
    console.error(`i18n:check: ${DEFAULT_LOCALE}.json has no keys; the guard checked nothing`);
    process.exit(1);
}

/* ── 2. Runtime mirror of the registry ─────────────────────── */

function checkRegistryMirror() {
    const file = path.join(sharedDir, "languages.js");
    if (!fs.existsSync(file)) {
        problem("Registry mirror", "src/shared/languages.js is missing");
        return;
    }
    const require = createRequire(import.meta.url);
    let mirror;
    try {
        delete require.cache[require.resolve(file)];
        mirror = require(file);
    } catch (error) {
        problem("Registry mirror", `languages.js could not be loaded: ${error.message}`);
        return;
    }
    if (mirror?.DEFAULT_LANGUAGE !== registry.defaultLanguage) {
        problem(
            "Registry mirror",
            `languages.js DEFAULT_LANGUAGE is ${JSON.stringify(mirror?.DEFAULT_LANGUAGE)}, languages.json has ${JSON.stringify(registry.defaultLanguage)}`
        );
    }
    const mirrorEntries = Array.isArray(mirror?.LANGUAGES) ? mirror.LANGUAGES : [];
    if (mirrorEntries.length !== registry.languages.length) {
        problem(
            "Registry mirror",
            `languages.js declares ${mirrorEntries.length} entries, languages.json has ${registry.languages.length}`
        );
    }
    const fields = ["code", "nativeName", "htmlLang", "intlLocale", "nsisLanguage", "nsisLcid"];
    const count = Math.max(mirrorEntries.length, registry.languages.length);
    for (let index = 0; index < count; index += 1) {
        const mirrorEntry = mirrorEntries[index];
        const jsonEntry = registry.languages[index];
        if (!mirrorEntry) {
            problem("Registry mirror", `languages.js is missing entry ${index + 1} (${jsonEntry.code})`);
            continue;
        }
        if (!jsonEntry) {
            problem("Registry mirror", `languages.js has extra entry ${index + 1} (${mirrorEntry.code})`);
            continue;
        }
        if (mirrorEntry.code !== jsonEntry.code) {
            problem(
                "Registry mirror",
                `languages.js entry ${index + 1} is ${mirrorEntry.code}, languages.json has ${jsonEntry.code} (order mismatch)`
            );
        }
        for (const field of fields) {
            if (!Object.hasOwn(mirrorEntry, field)) {
                problem("Registry mirror", `languages.js entry ${index + 1} (${mirrorEntry.code}) is missing ${field}`);
                continue;
            }
            if (mirrorEntry[field] !== jsonEntry[field]) {
                problem(
                    "Registry mirror",
                    `languages.js ${mirrorEntry.code || `entry ${index + 1}`}.${field} is ${JSON.stringify(mirrorEntry[field])}, languages.json has ${JSON.stringify(jsonEntry[field])}`
                );
            }
        }
    }
}

/* ── 3. Key parity and placeholders ────────────────────────── */

function checkLocales() {
    const referenceSet = new Set(referenceKeys);
    const referenceFamilies = new Set(referenceKeys.map(pluralBase).filter(Boolean));

    for (const code of CODES) {
        const catalog = catalogs[code];
        if (!catalog) continue;
        const keys = Object.keys(catalog);
        const keySet = new Set(keys);
        const families = new Set(keys.map(pluralBase).filter(Boolean));

        for (const key of referenceKeys) {
            if (keySet.has(key)) continue;
            // A counted base is satisfied by its family in the target locale.
            if (hasFamily(keySet, key)) continue;
            if (families.has(key) && hasFamily(keySet, key)) continue;
            problem("Missing keys", `${code}.json: ${key} (present in ${DEFAULT_LOCALE})`);
        }

        for (const key of keys) {
            if (referenceSet.has(key)) continue;
            const base = pluralBase(key);
            // Extra plural forms are legitimate when the language needs them.
            if (base && (referenceSet.has(base) || referenceFamilies.has(base))) continue;
            if (base && hasFamily(referenceSet, base)) continue;
            problem("Orphaned keys", `${code}.json: ${key} (not in ${DEFAULT_LOCALE})`);
        }

        for (const key of keys) {
            const category = pluralBase(key) ? key.slice(key.lastIndexOf("_") + 1) : null;
            let expected = reference[key];
            if (expected === undefined && category) {
                // Compare a plural form against the same category of the
                // reference family, then its _other, then any sibling.
                const base = pluralBase(key);
                expected = reference[`${base}_${category}`]
                    ?? reference[`${base}_other`]
                    ?? Object.entries(reference).find(([other]) => pluralBase(other) === base)?.[1];
            }
            if (expected === undefined) continue;
            if (placeholders(expected) !== placeholders(catalog[key])) {
                problem(
                    "Placeholder mismatches",
                    `${code}.json: ${key} (${placeholders(expected)} vs ${placeholders(catalog[key])})`
                );
            }
        }

        for (const key of keys) {
            if (typeof catalog[key] === "string" && catalog[key].trim() === "") {
                problem("Empty values", `${code}.json: ${key} is empty`);
            }
        }

        for (const { key, rule, hint, value } of typographyProblems(code, catalog)) {
            problem(
                "Typography",
                `${code}.json: ${key} [${rule}] ${JSON.stringify(value)}\n      ${hint}`
            );
        }
    }
}

/* ── 3b. Typography ────────────────────────────────────────── */

/**
 * Defects the automatic translation passes left behind. They are invisible to
 * a key or placeholder check and only show up when the interface is read in
 * the app, so each one is spelled out as a rule scoped to its language.
 *
 * Italian: a space after an elision ("un' istanza", "l' elenco"), or an ASCII
 * "e'" standing in for "è".
 */
const TYPOGRAPHY_RULES = [
    {
        codes: ["it"],
        rule: "space after an apostrophe",
        // Only elided particles take an apostrophe directly before a word.
        // The list is explicit because a bare match also hits the apocope
        // "un po' e", which is correct Italian.
        re: /\b(?:l|un|una|uno|all|dall|nell|sull|coll|dell|quest|quell|anch|dov|com|n|m|t|s|c|v|gl)' [A-Za-zÀ-ÿ]/i,
        hint: "Italian elides without a space: un'istanza, All'avvio.",
    },
    {
        codes: ["it"],
        rule: "ASCII \"e'\" for \"è\"",
        re: /\b[EAea]'(?=\s|$|[.,;:!?])/,
        hint: "Write è (or the correct accented vowel), not an apostrophe.",
    },
];

/** The sort menu's two labels, identical in every shipped language. */
const SORT_LABELS = { quickAccessSortName: "A–Z", quickAccessSortNameDescending: "Z–A" };

/** Returns every typographic defect in one catalog. */
function typographyProblems(code, catalog) {
    const problems = [];
    for (const [key, value] of Object.entries(catalog)) {
        if (typeof value !== "string") continue;
        for (const { codes, rule, re, hint } of TYPOGRAPHY_RULES) {
            if (!codes.includes(code)) continue;
            if (re.test(value)) problems.push({ key, rule, hint, value });
        }
        const leaf = key.split(".").pop();
        if (leaf in SORT_LABELS && value !== SORT_LABELS[leaf]) {
            // The separator is an en dash, not a hyphen: `A-Z` reads as a
            // range of three characters next to the app's typography, so it
            // is reported separately instead of as a garbage label.
            const ascii = /^[A-Za-z]-[A-Za-z]$/.test(value);
            problems.push({
                key,
                rule: ascii ? "ASCII hyphen in a sort label" : "corrupted sort label",
                hint: ascii
                    ? `Use an en dash: ${SORT_LABELS[leaf]}, not ${value}.`
                    : `The sort buttons read ${SORT_LABELS[leaf]} in every language.`,
                value,
            });
        }
    }
    return problems;
}

/* ── 4. Plural families ────────────────────────────────────── */

function checkPlurals() {
    const referenceFamilies = new Set(referenceKeys.map(pluralBase).filter(Boolean));

    // A counted string needs a family; the bare key alone cannot pluralize.
    for (const [key, value] of Object.entries(reference)) {
        if (typeof value !== "string" || !COUNTED_RE.test(value)) continue;
        if (pluralBase(key) || referenceFamilies.has(key)) continue;
        problem("Counted strings without a family", `${DEFAULT_LOCALE}.json: ${key} = "${value}"`);
    }

    for (const code of CODES) {
        const catalog = catalogs[code];
        if (!catalog) continue;
        const reachable = reachableCategories(code);
        const families = new Set(Object.keys(catalog).map(pluralBase).filter(Boolean));
        for (const family of families) {
            const present = new Set(
                Object.keys(catalog)
                    .filter((key) => pluralBase(key) === family)
                    .map((key) => key.slice(key.lastIndexOf("_") + 1))
            );
            for (const category of reachable) {
                // `other` is the engine's fallback, so only report a missing
                // form when the family has neither that form nor a fallback.
                if (present.has(category)) continue;
                if (!present.has("other") && !present.has("many")) {
                    problem(
                        "Plural categories",
                        `${code}.json: ${family}_${category} is missing and there is no fallback form`
                    );
                }
            }
        }
    }
}

/* ── 5. Generated artifact ─────────────────────────────────── */

function checkGeneratedArtifact() {
    const file = path.join(sharedDir, "locales.generated.js");
    if (!fs.existsSync(file)) {
        problem("Generated artifact", "src/shared/locales.generated.js is missing, run npm run i18n:sync");
        return;
    }
    let actual;
    try {
        const source = fs.readFileSync(file, "utf8");
        const json = source.slice(source.indexOf("window.ccLocales =") + "window.ccLocales =".length);
        actual = JSON.parse(json.trim().replace(/;$/, ""));
    } catch (error) {
        problem("Generated artifact", `locales.generated.js is not readable: ${error.message}`);
        return;
    }
    for (const code of CODES) {
        if (JSON.stringify(actual[code]) !== JSON.stringify(catalogs[code])) {
            problem("Generated artifact", `locales.generated.js: ${code} is stale, run npm run i18n:sync`);
        }
    }
}

/**
 * `src/shared/suite-data.js` must be the bundled manifest, not a second copy.
 *
 * It used to be hand-maintained, so its `short` and `tagline` tables drifted
 * from the shipped UI and kept rendering English in four languages while the
 * manifest already had six. It is generated now, and this is what makes the
 * generation authoritative: an edit to either side that skips
 * `npm run i18n:sync` fails here.
 *
 * The tagline is also required to carry every shipped language, because that is
 * the bug the two-language table caused. The short label is not checked here:
 * it lives in the catalogs and `suiteAppShort` is verified below.
 */
function checkSuiteArtifact() {
    const artifact = path.join(sharedDir, "suite-data.js");
    const manifestFile = path.join(root, "src", "assets", "suite", "suite.json");
    if (!fs.existsSync(artifact)) {
        problem("Suite artifact", "src/shared/suite-data.js is missing, run npm run i18n:sync");
        return;
    }
    if (!fs.existsSync(manifestFile)) {
        problem("Suite artifact", "src/assets/suite/suite.json is missing; the suite menu has no source");
        return;
    }
    let generated;
    let manifest;
    try {
        const source = fs.readFileSync(artifact, "utf8");
        const json = source.slice(source.indexOf("window.CC_SUITE_DATA =") + "window.CC_SUITE_DATA =".length);
        generated = JSON.parse(json.trim().replace(/;$/, ""));
    } catch (error) {
        problem("Suite artifact", `suite-data.js is not readable: ${error.message}`);
        return;
    }
    try {
        manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    } catch (error) {
        problem("Suite artifact", `src/assets/suite/suite.json is not readable: ${error.message}`);
        return;
    }

    const expected = JSON.stringify({
        updated: manifest.updated ?? "",
        count: Array.isArray(manifest.apps) ? manifest.apps.length : 0,
        apps: (manifest.apps ?? []).map((app) => ({
            slug: app.slug,
            name: app.name,
            tagline: app.tagline,
            site: app.site,
            repo: app.repo ?? null,
            wiki: app.wiki ?? null,
        })),
    });
    if (JSON.stringify(generated) !== expected) {
        problem("Suite artifact", "suite-data.js does not match src/assets/suite/suite.json, run npm run i18n:sync");
    }

    for (const app of manifest.apps ?? []) {
        const tagline = app.tagline ?? {};
        const missing = CODES.filter((code) => typeof tagline[code] !== "string");
        if (missing.length > 0) {
            problem(
                "Suite artifact",
                `suite.json: ${app.slug} has no tagline for ${missing.join(", ")}, so its row falls back to English`
            );
        }
    }

    // Every published slug needs a short label in every catalog, or the tray
    // row ships empty in that language. The catalogs are flat, so the label is
    // the key `suiteAppShort.<slug>`.
    for (const code of CODES) {
        const missing = (manifest.apps ?? [])
            .map((app) => app.slug)
            .filter((slug) => {
                const value = catalogs[code]?.[`suiteAppShort.${slug}`];
                return typeof value !== "string" || value.trim() === "";
            });
        if (missing.length > 0) {
            problem("Suite artifact", `${code}.json: suiteAppShort is missing ${missing.join(", ")}`);
        }
    }
}

/* ── 6. Markup coverage ────────────────────────────────────── */

/** Every HTML file that ships in the app. */
function htmlFiles() {
    const files = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".html")) files.push(full);
        }
    })(path.join(root, "src"));
    return files;
}

function markupKeys() {
    const keys = new Set();
    for (const file of htmlFiles()) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(/data-i18n="([^"]+)"/g)) keys.add(match[1]);
        // data-i18n-attr="attr:key, attr:key"
        for (const match of source.matchAll(/data-i18n-attr="([^"]+)"/g)) {
            for (const pair of match[1].split(/[,;]/)) {
                const key = pair.split(":").slice(1).join(":").trim();
                if (key) keys.add(key);
            }
        }
    }
    return keys;
}

/**
 * Visible text written straight into the markup.
 *
 * A node such as `<span>Settings</span>` never reaches the catalog, so it
 * ships in English to all six languages. Two kinds of line are accepted:
 *
 *  - `<title>`: window titles come from `tauri.conf.json` and name the window
 *    ("CyberClock · About"), they are not translated.
 *  - a node with an `id` whose text a script assigns at runtime. Those ids are
 *    listed in `RUNTIME_REPLACED` below, and each entry says which function
 *    writes it, so a stale entry can be checked instead of guessed.
 *
 * Everything else is a candidate for review: the check refuses to add a new
 * literal that would ship in English without a `data-i18n` hook.
 */
const RUNTIME_REPLACED = new Set([
    // app.js: renderClockAccuracy / renderTimeSyncSettings / syncAlarmSoundTrigger
    "s-clock-status", "s-timesync-task-status", "alarm-sound-trigger-label",
    // app.js: renderUpdateNotice
    "update-notice-later", "update-notice-action",
    // app.js: nextAlarmLeadLine writes the chimes hint
    "alarms-chimes-hint",
    // app.js: clock drift banner message
    "clock-drift-banner-desc",
    // app.js: renderAlarmsView
    "alarm-notice-snooze-label",
    // app.js: date line and tray status
    "dig-date", "lbl-clock-status",
    // mini/menu.js and tray/tray.js write their whole lists at render time
    "ctx-brand-widget", "ctx-timer-skin-badge", "lbl-relax-toggle",
    // The version chip is filled from the app version.
    "brand-version", "ab-version", "tray-version"
]);

const INLINE_TEXT_SKIP = new Set([
    // Product and brand names are not translated on purpose.
    "CyberClock", "CyberGems", "Cyber", "Clock", "STOPWATCH", "TIMER",
    // Short units, formats and keys carry no words.
    "AM", "PM", "OFF", "ON", "HH", "MM", "SS", "MS", "24H", "12H",
    // Keyboard and physical keys shown in shortcut chips.
    "Esc", "Enter", "Ctrl+Z", "Ctrl+Y", "Ctrl+X", "Ctrl+C", "Ctrl+V",
    "Ctrl+A", "Del", "Alt+Shift+C",
    // Progress and template placeholders a script always replaces.
    "Version v…", "v…", "Skin 1", "Next run: —",
    // Sample date in the markup; updateClock()/renderCalendar() replace it.
    "SAT · 01 JAN 2026", "SUN · 01 JAN 2026",
    // Brand copyright line; the product name is not translated.
    "© 2026 CyberGems",
    // Font family samples are proper names.
    "Orbitron (Cyber)", "Share Tech Mono (Tactical)", "JetBrains Mono (Matrix)",
    "Space Grotesk (Modern)", "Outfit (Clean)"
]);

/**
 * Weekday headers of the floating calendar, replaced by `renderCalendar` from
 * `ccDates`. They are listed apart because they appear as seven sibling spans
 * without ids, so the id-based exemption above cannot match them.
 */
const RUNTIME_REPLACED_TEXT = new Set([
    "lun.", "mar.", "mié.", "jue.", "vie.", "sáb.", "dom."
]);

function checkInlineText() {
    const referenceValues = new Set(Object.values(reference).map((value) => String(value)));
    const reported = new Set();
    for (const file of htmlFiles()) {
        const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
        let inComment = false;
        let inTitle = false;
        lines.forEach((line, index) => {
            if (/<!--/.test(line)) inComment = true;
            if (/-->/.test(line)) { inComment = false; return; }
            if (inComment) return;
            // Window titles are fixed Tauri window names, not UI strings.
            if (/<title>/.test(line)) inTitle = true;
            if (/<\/title>/.test(line)) { inTitle = false; return; }
            if (inTitle) return;
            // A line that wires a translation replaces the text it contains.
            if (/data-i18n/.test(line)) return;
            if (/<script|<\/script|<style|<\/style/.test(line)) return;
            for (const match of line.matchAll(/>([^<>]+)</g)) {
                const text = match[1].replace(/&[a-z]+;/gi, " ").replace(/\s+/g, " ").trim();
                if (!text || INLINE_TEXT_SKIP.has(text)) continue;
                if (RUNTIME_REPLACED_TEXT.has(text)) continue;
                // Needs a real word: three or more consecutive letters.
                if (!/[A-Za-zÀ-ÿ]{3,}/.test(text)) continue;
                // Already translated somewhere: a default a script may replace.
                if (referenceValues.has(text)) continue;
                // A node whose id a script fills is a placeholder, not copy.
                const idMatch = /id="([^"]+)"/.exec(line);
                if (idMatch && RUNTIME_REPLACED.has(idMatch[1])) continue;
                if (reported.has(text)) continue;
                reported.add(text);
                problem(
                    "Inline markup text",
                    `${path.relative(root, file)}:${index + 1}: "${text}" is written in the markup and has no data-i18n`
                );
            }
        });
    }
}

/**
 * A per-language table written into a script instead of the catalogs.
 *
 * CyberClock shipped one for years: `suite-data.js` described twenty rows with
 * an `{ en, es }` pair and picked between them with a language check, so the
 * other four shipped languages read English. That file is generated now, but the
 * shape is still the easiest way to write a new one, so the rule stays.
 *
 * The rule counts languages; it does not match a shape. A correct six-language
 * table still writes `en: '…', es: '…'` on one line, so a pair match would fail
 * the fix along with the bug. Each entry is checked on its own, because reading
 * the codes for a whole block passes as soon as one entry names them all, which
 * is how a partial revert slips through.
 */
const INLINE_LANGUAGE_MAP_SKIP = new Map();
// A typed table writes `: Record<…>` between the name and the initializer.
const DESC_BLOCK_RE = /\bconst\s+([A-Z_]+)\s*(?::\s*[^=\n]+)?=\s*\{/g;
const ENTRY_HEAD_RE = /([A-Za-z][\w]*)\s*:\s*\{/g;
const LANGUAGE_KEY_RE = /(?:^|[\s{,])([a-z]{2})\s*:\s*['"`]/g;

/** Index of the `}` that closes the `{` at `open`, or -1 when unbalanced. */
function closingBrace(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        const char = source[i];
        if (char === "{") depth += 1;
        else if (char === "}") {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function inlineLanguageMapProblems(source, codes = CODES) {
    const problems = [];
    const shipped = new Set(codes);
    for (const block of source.matchAll(DESC_BLOCK_RE)) {
        const [, name] = block;
        const open = block.index + block[0].length - 1;
        const close = closingBrace(source, open);
        if (close === -1) continue;
        const body = source.slice(open + 1, close);
        for (const entry of body.matchAll(ENTRY_HEAD_RE)) {
            const entryOpen = entry.index + entry[0].length - 1;
            const entryClose = closingBrace(body, entryOpen);
            const entryBody =
                entryClose === -1 ? body.slice(entryOpen + 1) : body.slice(entryOpen + 1, entryClose);
            const present = new Set([...entryBody.matchAll(LANGUAGE_KEY_RE)].map((match) => match[1]));
            // A per-language entry names a shipped code anywhere inside it.
            if (![...present].some((code) => shipped.has(code))) continue;
            const missing = codes.filter((code) => !present.has(code));
            if (missing.length === 0) continue;
            const line = source.slice(0, open + 1 + entry.index).split(/\r?\n/).length;
            // A nested entry repeats what its parent already carries.
            if (problems.some((item) => item.line === line)) continue;
            problems.push({ name, entry: entry[1], missing, line });
        }
    }
    return problems;
}

function checkInlineLanguageMaps() {
    const jsFiles = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) jsFiles.push(full);
        }
    })(path.join(root, "src"));
    for (const file of jsFiles) {
        const relative = path.relative(root, file).split(path.sep).join("/");
        if (INLINE_LANGUAGE_MAP_SKIP.has(relative)) continue;
        for (const item of inlineLanguageMapProblems(fs.readFileSync(file, "utf8"))) {
            problem(
                "Inline language maps",
                `${relative}:${item.line}  ${item.name}.${item.entry} lacks ${item.missing.join(", ")}`
            );
        }
    }
}

/**
 * Keys the source can reach.
 *
 * The codebase builds many keys indirectly: `alarmText(key)` receives the key
 * from a table, `floating` widgets pick a name from a list, and the tray maps
 * actions to strings. So a key counts as used when it appears anywhere in the
 * JavaScript or markup as a quoted literal, in addition to the direct
 * `t("key")` and `alarmText("key")` calls. Template-built families
 * (`relax.track.${id}`) still need `DYNAMIC_PREFIXES` below.
 */
function sourceKeys() {
    const keys = new Set();
    const jsFiles = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) jsFiles.push(full);
        }
    })(path.join(root, "src"));

    const referenceSet = new Set(referenceKeys);
    for (const file of jsFiles) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(/\b(?:t|alarmText)\(\s*["']([a-zA-Z][a-zA-Z0-9_.]*)["']/g)) {
            keys.add(match[1]);
        }
        // Any quoted catalog key (tables, maps, key lists).
        for (const match of source.matchAll(/["']([a-zA-Z][a-zA-Z0-9_.]*)["']/g)) {
            const candidate = match[1];
            if (referenceSet.has(candidate) || hasFamily(referenceSet, candidate)) {
                keys.add(candidate);
            }
        }
    }
    return keys;
}

/**
 * Prefixes whose keys are assembled at runtime, so a static scan cannot see
 * the literal name:
 *  - `relax.track.<id>` / skin names: built from the widget's track and skin list.
 *  - `voice.speak.<form>`: the voice announcer picks the template by style,
 *    day part and minute form.
 *  - `dates.<...>`: the calendar reads the fixed abbreviations per index.
 *  - `notifications.<...>`: read by the Rust backend from the generated table.
 */
const DYNAMIC_PREFIXES = [
    "relax.track.",
    "relax.calSkin.",
    "relax.relaxSkin.",
    "voice.speak.",
    "dates.",
    "notifications."
];

function isDynamic(key) {
    return DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * `t("key")` calls whose literal key does not exist in the reference catalog.
 *
 * The engine falls back to returning the key itself, so a typo ships the raw
 * key into the UI. That is how `voice.sectionTitle` rendered as
 * "Hourly Chimes and voice.sectionTitle" in every language for months without
 * anything failing. Keys built from a template (`relax.track.${id}`) are not
 * matched by the literal scan.
 */
function checkSourceKeysExist() {
    const referenceSet = new Set(referenceKeys);
    const jsFiles = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) jsFiles.push(full);
        }
    })(path.join(root, "src"));

    for (const file of jsFiles) {
        const source = fs.readFileSync(file, "utf8");
        for (const match of source.matchAll(/\b(?:t|alarmText)\(\s*["']([a-zA-Z][a-zA-Z0-9_.]*)["']/g)) {
            const key = match[1];
            if (referenceSet.has(key) || hasFamily(referenceSet, key)) continue;
            // A template literal prefix (`relax.track.${id}`, `updates.${key}`)
            // is not a key by itself.
            if (key.endsWith(".")) continue;
            if (isDynamic(key)) continue;
            problem(
                "Unknown source keys",
                `${path.relative(root, file)}: "${key}" is not in ${DEFAULT_LOCALE}.json and would render as the key`
            );
        }
    }
}

function checkCoverage() {
    const used = markupKeys();
    const referenceSet = new Set(referenceKeys);
    for (const key of used) {
        if (referenceSet.has(key)) continue;
        if (hasFamily(referenceSet, key)) continue;
        problem("Markup keys", `data-i18n key "${key}" is not in ${DEFAULT_LOCALE}.json`);
    }
    if (used.size === 0) {
        problem("Markup keys", "the markup scan found no data-i18n key; the guard checked nothing");
    }

    const consumed = new Set([...used, ...sourceKeys()]);
    const unused = referenceKeys.filter((key) => {
        if (isDynamic(key)) return false;
        const base = pluralBase(key);
        if (base) return !consumed.has(base) && !consumed.has(key);
        return !consumed.has(key) && !consumed.has(`${key}_other`);
    });
    for (const key of unused) {
        problem("Unused keys", `${key} is never referenced by markup or source`);
    }
}

/* ── 7. Installer languages ────────────────────────────────── */

function checkInstaller() {
    const confPath = path.join(root, "src-tauri", "tauri.conf.json");
    let configured = [];
    let nsisConfig = null;
    try {
        nsisConfig = JSON.parse(fs.readFileSync(confPath, "utf8")).bundle.windows.nsis;
        configured = nsisConfig.languages;
    } catch (error) {
        problem("Installer language drift", `cannot read NSIS languages: ${error.message}`);
        return;
    }
    // Shipping six languages is not the same as offering six: without the
    // selector the installer silently takes the Windows language, and a user
    // who wants another one has no way to pick it. The selector is opt-in and
    // its default is false, so losing this line is a silent, easy regression.
    if (nsisConfig.displayLanguageSelector !== true) {
        problem(
            "Installer language drift",
            "tauri.conf.json does not set displayLanguageSelector: true, so the installer never lets the user choose among the shipped languages"
        );
    }
    const expected = registry.languages.map((language) => language.nsisLanguage);
    for (const name of expected) {
        if (!configured.includes(name)) {
            problem("Installer language drift", `tauri.conf.json NSIS languages is missing ${name}`);
        }
    }
    for (const name of configured) {
        if (!expected.includes(name)) {
            problem("Installer language drift", `tauri.conf.json ships ${name}, which is not in the registry`);
        }
    }

    // One LangString per LCID, and the number of strings must match the
    // registry (a language with no translated installer string is a silent
    // English fallback on the Finish page).
    const nshPath = path.join(root, "src-tauri", "installer.nsh");
    if (!fs.existsSync(nshPath)) return;
    const source = fs.readFileSync(nshPath, "utf8");
    const lcids = [...source.matchAll(/LangString\s+CC_STARTUP_CHECKBOX\s+(\d+)\s+"([^"]+)"/g)];
    if (lcids.length !== CODES.length) {
        problem(
            "Installer language drift",
            `installer.nsh defines ${lcids.length} CC_STARTUP_CHECKBOX strings, ${CODES.length} languages ship`
        );
    }
    const defined = new Set(lcids.map(([, lcid]) => Number(lcid)));
    for (const language of registry.languages) {
        if (!defined.has(language.nsisLcid)) {
            problem(
                "Installer language drift",
                `installer.nsh has no CC_STARTUP_CHECKBOX for ${language.code} (LCID ${language.nsisLcid})`
            );
        }
    }
    for (const [, , text] of lcids) {
        if (text.trim() === "") problem("Installer language drift", "installer.nsh has an empty checkbox string");
    }

    // The language dialog states that the choice only affects the installer.
    // Without a translated line the dialog falls back to English text next to
    // translated language names, so every locale needs its own.
    const infos = [...source.matchAll(/LangString\s+CC_LANGDLL_INFO\s+(\d+)\s+"([^"]*)"/g)];
    const infoLcids = new Set(infos.map(([, lcid]) => Number(lcid)));
    for (const language of registry.languages) {
        if (!infoLcids.has(language.nsisLcid)) {
            problem(
                "Installer language drift",
                `installer.nsh has no CC_LANGDLL_INFO for ${language.code} (LCID ${language.nsisLcid})`
            );
        }
    }
    for (const [, lcid, text] of infos) {
        if (text.trim() === "") {
            problem("Installer language drift", `installer.nsh has an empty language-dialog line for LCID ${lcid}`);
        }
    }
    if (!source.includes('!define MUI_LANGDLL_INFO "$(CC_LANGDLL_INFO)"')) {
        problem(
            "Installer language drift",
            "installer.nsh defines CC_LANGDLL_INFO but never assigns it to MUI_LANGDLL_INFO"
        );
    }
    // The dialog title must stay a fixed literal. NSIS resolves `$(Name)` once
    // at startup and caches it, so a translated title would stay in the
    // language detected at launch and ignore a choice made in this dialog.
    const title = /^!define\s+MUI_LANGDLL_WINDOWTITLE\s+"([^"]*)"\s*$/m.exec(source);
    if (!title) {
        problem(
            "Installer language drift",
            "installer.nsh does not set MUI_LANGDLL_WINDOWTITLE to a literal string"
        );
    } else if (title[1].trim() === "") {
        problem("Installer language drift", "installer.nsh has an empty language-dialog title");
    } else if (/\$\(|\$\{/.test(title[1])) {
        problem(
            "Installer language drift",
            `installer.nsh language-dialog title uses "${title[1]}", which NSIS resolves once at startup and never updates`
        );
    }
    // Tauri's template points MUI_LANGDLL_REGISTRY_* at HKCU. Without
    // ALWAYSSHOW, MUI stores the first choice there and never asks again, so
    // the selector looks broken from the second run onward and there is no way
    // to change the language short of editing the registry.
    if (!source.includes("!define MUI_LANGDLL_ALWAYSSHOW")) {
        problem(
            "Installer language drift",
            "installer.nsh does not define MUI_LANGDLL_ALWAYSSHOW, so the language dialog only ever appears once per machine"
        );
    }

    // The installer template calls the Finish-page hook right before it inserts
    // the page, and Tauri only gained that hook in 2.13. On an older CLI the
    // build fails with "macro not found", so fail earlier with a message that
    // names the requirement instead of a makensis abort 15 minutes in.
    const cliVersion = readTauriCliVersion();
    if (cliVersion && compareVersions(cliVersion, "2.13.0") < 0) {
        problem(
            "Installer template drift",
            `@tauri-apps/cli ${cliVersion} is older than 2.13.0; NSIS_HOOK_PREFINISHPAGE, which the Finish-page checkbox needs, does not exist there`
        );
    }
    if (cliVersion) {
        const marker = path.join(root, "node_modules", "@tauri-apps", "cli-win32-x64-msvc", "cli.win32-x64-msvc.node");
        if (fs.existsSync(marker)) {
            const binary = fs.readFileSync(marker, "utf8");
            if (!binary.includes("NSIS_HOOK_PREFINISHPAGE")) {
                problem(
                    "Installer template drift",
                    "the installed Tauri CLI binary does not contain NSIS_HOOK_PREFINISHPAGE; the Finish-page checkbox would not render"
                );
            }
        }
    }

    // A LangString added and never shown keeps six translations alive for text
    // no user will read, and a rename looks like a new string instead of a
    // broken reference. Every definition must be used somewhere outside its own
    // definition lines.
    const withoutDefinitions = source
        .split("\n")
        .filter((line) => !/^\s*LangString\s/.test(line))
        .join("\n");
    const definitions = new Set([...source.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+\d+/gm)].map((m) => m[1]));
    const references = new Set([...withoutDefinitions.matchAll(/\$\(([A-Za-z_][\w]*)\)/g)].map((m) => m[1]));
    for (const name of definitions) {
        if (references.has(name)) continue;
        problem("Installer strings", `installer.nsh defines LangString ${name} but never shows it`);
    }

    checkInstallerHooksCompile();
}

/**
 * Compile `installer.nsh` with the NSIS that Tauri ships, without the project
 * template.
 *
 * This is the check that would have caught the 2.13 upgrade earlier: the hook
 * file is included by the real template, so every macro and plugin call in it
 * must resolve against the stock includes. A `$()` language reference or a
 * `${}` macro that no longer exists aborts makensis after a full release
 * build, which takes minutes. Compiling the hook alone costs a second.
 *
 * Skipped when Tauri's bundled NSIS is not present (a fresh checkout that has
 * never bundled), so the guard still runs on a machine without it.
 */
function checkInstallerHooksCompile() {
    const makensis = path.join(
        process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? "", "AppData", "Local"),
        "tauri",
        "NSIS",
        "makensis.exe"
    );
    const nshPath = path.join(root, "src-tauri", "installer.nsh");
    if (!fs.existsSync(makensis) || !fs.existsSync(nshPath)) return;

    const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), "cyberclock-nsis-"));
    const probe = path.join(probeDir, "probe.nsi");
    try {
        // NSIS resolves `!include` relative to the current directory and does
        // not accept forward slashes on Windows, so the absolute path has to
        // keep its backslashes.
        fs.writeFileSync(
            probe,
            [
                "Unicode true",
                'OutFile "probe.exe"',
                `!include "${nshPath}"`,
                "Section",
                "SectionEnd",
            ].join("\r\n")
        );
        const result = spawnSync(makensis, ["/V2", probe], {
            cwd: probeDir,
            encoding: "utf8",
            // NSIS refuses to run when the caller looks like a non-interactive
            // service; the timeout keeps a hung probe from blocking the guard.
            timeout: 60_000,
        });
        if (result.status === 0) return;
        const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
        const detail = output
            .split(/\r?\n/)
            .find((line) => /not found|error/i.test(line))
            ?.trim();
        problem(
            "Installer hooks",
            `installer.nsh does not compile against the installed Tauri template${detail ? `: ${detail}` : ""}`
        );
    } finally {
        fs.rmSync(probeDir, { recursive: true, force: true });
    }
}

/** Version of `@tauri-apps/cli` resolved from the installed package, or null. */
function readTauriCliVersion() {
    const pkg = path.join(root, "node_modules", "@tauri-apps", "cli", "package.json");
    try {
        return JSON.parse(fs.readFileSync(pkg, "utf8")).version;
    } catch {
        return null;
    }
}

/** Numeric comparison of two dotted versions; returns <0, 0 or >0. */
function compareVersions(a, b) {
    const parse = (value) => value.split(".").map((part) => Number.parseInt(part, 10) || 0);
    const left = parse(a);
    const right = parse(b);
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
        const diff = (left[i] ?? 0) - (right[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

/* ── Run ───────────────────────────────────────────────────── */

// Importing this file from a test must be able to reach typographyProblems
// without running every check, so the run is skipped when a test imports it.
const runAsScript = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

export { typographyProblems, TYPOGRAPHY_RULES, SORT_LABELS, inlineLanguageMapProblems };

if (runAsScript) {
    console.log(`i18n:check: ${CODES.length} languages, ${referenceKeys.length} keys in ${DEFAULT_LOCALE}`);
    checkRegistryMirror();
    checkLocales();
    checkPlurals();
    checkGeneratedArtifact();
    checkSuiteArtifact();
    checkSourceKeysExist();
    checkCoverage();
    checkInlineText();
    checkInlineLanguageMaps();
    checkInstaller();

    if (failed) {
        printSummary();
        process.exitCode = 1;
    } else {
        console.log(
            `i18n:check passed (${CODES.length} languages: ${CODES.join(", ")}; ${referenceKeys.length} keys each)`
        );
    }
}
