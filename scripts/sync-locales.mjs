// Generate src/shared/locales.generated.js from src/shared/locales/*.json.
//
// Every window loads its scripts with a classic <script> tag, so the engine
// cannot import JSON as a module. The canonical catalogs stay in
// `src/shared/locales/<code>.json`; this file concatenates them into one
// global (`window.ccLocales`) the engine reads synchronously at startup.
//
// The i18n guard fails when this artifact is out of date, so a catalog edit
// that skips `npm run i18n:sync` cannot ship.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const sharedDir = path.join(root, "src", "shared");

const registry = JSON.parse(fs.readFileSync(path.join(sharedDir, "languages.json"), "utf8"));
const catalogs = {};
const missing = [];
for (const language of registry.languages) {
    const file = path.join(sharedDir, "locales", `${language.code}.json`);
    if (!fs.existsSync(file)) {
        // A registered language without a catalog is not shippable; the i18n
        // guard fails on it. Warn here so a partially translated tree can still
        // be previewed during the migration.
        missing.push(language.code);
        continue;
    }
    catalogs[language.code] = JSON.parse(fs.readFileSync(file, "utf8"));
}
if (missing.length > 0) {
    console.warn(`locales.generated.js: no catalog for ${missing.join(", ")} (not shippable until they exist)`);
}

const output = `/* Auto-generated from src/shared/locales/ — run: npm run i18n:sync */
window.ccLocales = ${JSON.stringify(catalogs, null, 4)};
`;

fs.writeFileSync(path.join(sharedDir, "locales.generated.js"), output);
console.log(
    `locales.generated.js: ${registry.languages.length} languages, ` +
        `${Object.keys(catalogs[registry.defaultLanguage]).length} keys each`
);
