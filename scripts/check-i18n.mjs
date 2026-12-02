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
import path from "node:path";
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
    const source = fs.readFileSync(file, "utf8");
    const entries = [...source.matchAll(/\{\s*code:\s*"([a-z]+)",[^}]*\}/g)].map((match) => match[0]);
    if (entries.length !== CODES.length) {
        problem(
            "Registry mirror",
            `languages.js declares ${entries.length} entries, languages.json has ${CODES.length}`
        );
    }
    for (const language of registry.languages) {
        if (!source.includes(`"${language.intlLocale}"`)) {
            problem("Registry mirror", `languages.js is missing intlLocale ${language.intlLocale}`);
        }
        if (!source.includes(`nsisLanguage: "${language.nsisLanguage}"`)) {
            problem("Registry mirror", `languages.js is missing nsisLanguage ${language.nsisLanguage}`);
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
    }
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

/* ── 6. Markup coverage ────────────────────────────────────── */

function markupKeys() {
    const keys = new Set();
    const htmlFiles = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".html")) htmlFiles.push(full);
        }
    })(path.join(root, "src"));

    for (const file of htmlFiles) {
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
    try {
        configured = JSON.parse(fs.readFileSync(confPath, "utf8")).bundle.windows.nsis.languages;
    } catch (error) {
        problem("Installer language drift", `cannot read NSIS languages: ${error.message}`);
        return;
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
    for (const [, , text] of lcids) {
        if (text.trim() === "") problem("Installer language drift", "installer.nsh has an empty checkbox string");
    }
}

/* ── Run ───────────────────────────────────────────────────── */

console.log(`i18n:check: ${CODES.length} languages, ${referenceKeys.length} keys in ${DEFAULT_LOCALE}`);
checkRegistryMirror();
checkLocales();
checkPlurals();
checkGeneratedArtifact();
checkCoverage();
checkInstaller();

if (failed) {
    printSummary();
    process.exitCode = 1;
} else {
    console.log(
        `i18n:check passed (${CODES.length} languages: ${CODES.join(", ")}; ${referenceKeys.length} keys each)`
    );
}
