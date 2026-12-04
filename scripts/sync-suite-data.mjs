/**
 * Generate src/shared/suite-data.js from src/assets/suite/suite.json.
 *
 * CyberClock's windows load their scripts with a classic <script> tag, so the
 * about and tray views cannot fetch the manifest before they paint. They read a
 * synchronous global instead. That global used to be a hand-written copy of the
 * suite catalog, which meant it drifted: its two-language `short` and `tagline`
 * tables were the second source that kept showing English in four languages,
 * and they had not followed the shipped v1.17.0 UI at all.
 *
 * This derives the global from the bundled manifest, so the tagline has one
 * source. The short label is CyberClock's own copy for the tray row, so it lives
 * in the catalogs as `suiteAppShort`, keyed by slug, exactly as CyberFiles does.
 *
 * The i18n guard fails when the generated file is out of date, so editing the
 * manifest or the catalog without running `npm run i18n:sync` cannot ship.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const manifestPath = path.join(root, "src", "assets", "suite", "suite.json");
const outputPath = path.join(root, "src", "shared", "suite-data.js");

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const apps = Array.isArray(manifest.apps) ? manifest.apps : [];

for (const app of apps) {
    if (!app || typeof app.slug !== "string" || typeof app.name !== "string") {
        console.error(`suite-data.js: ${manifestPath} has an entry without slug or name`);
        process.exit(1);
    }
    if (!app.tagline || typeof app.tagline !== "object") {
        console.error(`suite-data.js: ${app.slug} has no tagline in the manifest`);
        process.exit(1);
    }
}

const payload = {
    updated: manifest.updated ?? "",
    count: apps.length,
    apps: apps.map((app) => ({
        slug: app.slug,
        name: app.name,
        tagline: app.tagline,
        site: app.site,
        repo: app.repo ?? null,
        wiki: app.wiki ?? null,
    })),
};

const output = `/* Auto-generated from src/assets/suite/suite.json — run: npm run i18n:sync */
window.CC_SUITE_DATA = ${JSON.stringify(payload, null, 4).replace(/\n/g, "\n")};
`;

const previous = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : null;
if (previous !== output) fs.writeFileSync(outputPath, output);
console.log(`suite-data.js: ${apps.length} apps from the bundled manifest`);
