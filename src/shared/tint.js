/* ═══════════════════════════════════════════════════════════
   CyberClock — Accent Tint Engine · CyberGems © 2026
   Reusable singleton window.CCTint

   The interface has ONE sober structural palette (themes.css).
   Color enters through a single accent seed per tint, which is
   normalized into a quiet saturation/luminance band, expanded
   into the accent family (a/b/c) and kissed into the dark
   panels at a fixed low ratio — a hue breath, never a flood.
═══════════════════════════════════════════════════════════ */
(function () {
    "use strict";

    // Curated tints, hue-separated, in the suite's canonical order
    // (SUITE-TINTS.md). `seed` is normalized before use, so these
    // hexes are starting points, not exact paints (swatch pickers
    // should render normalizeSeed(seed) instead).
    const PRESETS = [
        { id: "cyan",   seed: "#5ac8dc" },
        { id: "blue",   seed: "#5e7bd4" },
        { id: "violet", seed: "#b39ddb" },
        { id: "pink",   seed: "#d45ead" },
        { id: "rose",   seed: "#d98fa8" },
        { id: "red",    seed: "#d45e5e" },
        { id: "coral",  seed: "#e09888" },
        { id: "amber",  seed: "#d4bc5e" },
        { id: "green",  seed: "#5ed485" },
        { id: "silver", seed: "#c2c2c2" },
    ];

    // Decoupled per-theme/tint icon palettes synced from C:/CyberGems/_Branding/palette.json.
    // Includes overrides.cyberclock.light.silver for clock-hand contrast on warm light surfaces.
    const BRAND_ICON_PALETTES = {
        default: {
            cyan:   { base: "#11161f", mid: "#249bb3", bright: "#5fd4e8", tab: "#7bc6d4", line: "#e6e8ec" },
            blue:   { base: "#11161f", mid: "#4b83d6", bright: "#7caef5", tab: "#9fc2f5", line: "#e6e8ec" },
            violet: { base: "#11161f", mid: "#8c6dc7", bright: "#b89ced", tab: "#cab5f2", line: "#e6e8ec" },
            pink:   { base: "#11161f", mid: "#c45b8f", bright: "#e88cb8", tab: "#f0b0ce", line: "#e6e8ec" },
            rose:   { base: "#11161f", mid: "#c2526b", bright: "#e88298", tab: "#f0a8b8", line: "#e6e8ec" },
            red:    { base: "#11161f", mid: "#c45454", bright: "#eb8383", tab: "#f2a8a8", line: "#e6e8ec" },
            coral:  { base: "#11161f", mid: "#c76d50", bright: "#eb977a", tab: "#f2b8a2", line: "#e6e8ec" },
            amber:  { base: "#11161f", mid: "#bf8b38", bright: "#e5b865", tab: "#edd093", line: "#e6e8ec" },
            green:  { base: "#11161f", mid: "#439c68", bright: "#76cc98", tab: "#9fd9b6", line: "#e6e8ec" },
            silver: { base: "#11161f", mid: "#87919e", bright: "#bcc5d1", tab: "#d2d8e0", line: "#e6e8ec" },
        },
        gray: {
            cyan:   { base: "#1c1c20", mid: "#249bb3", bright: "#5fd4e8", tab: "#7bc6d4", line: "#e2e2e6" },
            blue:   { base: "#1c1c20", mid: "#4b83d6", bright: "#7caef5", tab: "#9fc2f5", line: "#e2e2e6" },
            violet: { base: "#1c1c20", mid: "#8c6dc7", bright: "#b89ced", tab: "#cab5f2", line: "#e2e2e6" },
            pink:   { base: "#1c1c20", mid: "#c45b8f", bright: "#e88cb8", tab: "#f0b0ce", line: "#e2e2e6" },
            rose:   { base: "#1c1c20", mid: "#c2526b", bright: "#e88298", tab: "#f0a8b8", line: "#e2e2e6" },
            red:    { base: "#1c1c20", mid: "#c45454", bright: "#eb8383", tab: "#f2a8a8", line: "#e2e2e6" },
            coral:  { base: "#1c1c20", mid: "#c76d50", bright: "#eb977a", tab: "#f2b8a2", line: "#e2e2e6" },
            amber:  { base: "#1c1c20", mid: "#bf8b38", bright: "#e5b865", tab: "#edd093", line: "#e2e2e6" },
            green:  { base: "#1c1c20", mid: "#439c68", bright: "#76cc98", tab: "#9fd9b6", line: "#e2e2e6" },
            silver: { base: "#1c1c1c", mid: "#8e8e8e", bright: "#c2c2c2", tab: "#d6d6d6", line: "#e2e2e2" },
        },
        light: {
            cyan:   { base: "#1a2430", mid: "#1f8499", bright: "#1993ad", tab: "#5cb3c4", line: "#f0f3f7" },
            blue:   { base: "#19202e", mid: "#3b6fc2", bright: "#3f78d1", tab: "#7fa6e0", line: "#f0f4fa" },
            violet: { base: "#1e1a2b", mid: "#7658b5", bright: "#7e5ec2", tab: "#a892d6", line: "#f4f1fa" },
            pink:   { base: "#241821", mid: "#b0487c", bright: "#bd4d85", tab: "#d689b0", line: "#f8f0f5" },
            rose:   { base: "#24181e", mid: "#b0405a", bright: "#bd4560", tab: "#d68396", line: "#f8f0f3" },
            red:    { base: "#241818", mid: "#b04545", bright: "#bd4a4a", tab: "#d68989", line: "#f8f1f1" },
            coral:  { base: "#211c1e", mid: "#b55b3e", bright: "#c46243", tab: "#d99882", line: "#f5f2f0" },
            amber:  { base: "#241e16", mid: "#a67326", bright: "#b87e28", tab: "#cfa96b", line: "#f8f5ee" },
            green:  { base: "#18241e", mid: "#338556", bright: "#37945e", tab: "#76b891", line: "#f0f7f2" },
            silver: { base: "#1f242c", mid: "#9aa3b2", bright: "#4b5563", tab: "#a5adb8", line: "#f1f3f6" },
        },
    };

    const DEFAULT_ID = "cyan";

    // Settings saved by earlier versions carry ids that no longer
    // exist: the pre-tint skin ids, and the five tints that left when
    // the set was standardized to ten. Each maps onto the tint that
    // inherited its palette.
    const LEGACY_IDS = {
        "arctic-ice":    "silver",
        "cyber-blue":    "cyan",
        "neon-green":    "green",
        "plasma-purple": "violet",
        "solar-orange":  "amber",
        "ice":           "silver",
        "azure":         "blue",
        "sage":          "green",
        "mint":          "green",
        "gold":          "amber",
    };

    // No tint may leave this band: accents stay readable on the
    // dark base and none of them floods the interface.
    const SAT_MIN = 0.3;
    const SAT_MAX = 0.58;
    const LUM_MIN = 0.6;
    const LUM_MAX = 0.86;

    // Ambient kiss: panels shift this ratio toward a mid-tone of
    // the accent hue (lightness/saturation-neutral target, so the
    // base darkness never washes out).
    const BG_KISS = 0.04;
    const BG_BASE = {
        "bg-01": "#0e1117",
        "bg-02": "#141820",
        "bg-03": "#1b202a",
        "bg-04": "#232936",
    };

    function clamp(v, lo, hi) {
        return Math.min(hi, Math.max(lo, v));
    }

    function hexToRgb(hex) {
        const h = hex.replace("#", "");
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16),
        };
    }

    function rgbToHsl(r, g, b) {
        const rn = r / 255;
        const gn = g / 255;
        const bn = b / 255;
        const max = Math.max(rn, gn, bn);
        const min = Math.min(rn, gn, bn);
        const l = (max + min) / 2;
        const d = max - min;
        let h = 0;
        let s = 0;
        if (d !== 0) {
            s = d / (1 - Math.abs(2 * l - 1));
            if (max === rn) h = 60 * (((gn - bn) / d) % 6);
            else if (max === gn) h = 60 * ((bn - rn) / d + 2);
            else h = 60 * ((rn - gn) / d + 4);
            if (h < 0) h += 360;
        }
        return { h, s, l };
    }

    function hslToHex(h, s, l) {
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const hp = ((h % 360) + 360) % 360 / 60;
        const x = c * (1 - Math.abs((hp % 2) - 1));
        let rn = 0;
        let gn = 0;
        let bn = 0;
        if (hp < 1)       { rn = c; gn = x; }
        else if (hp < 2)  { rn = x; gn = c; }
        else if (hp < 3)  { gn = c; bn = x; }
        else if (hp < 4)  { gn = x; bn = c; }
        else if (hp < 5)  { rn = x; bn = c; }
        else              { rn = c; bn = x; }
        const m = l - c / 2;
        const to = (v) =>
            Math.round(clamp(v + m, 0, 1) * 255)
                .toString(16)
                .padStart(2, "0");
        return `#${to(rn)}${to(gn)}${to(bn)}`;
    }

    function triplet(hex) {
        const { r, g, b } = hexToRgb(hex);
        return `${r}, ${g}, ${b}`;
    }

    function mixHex(baseHex, tintHex, ratio) {
        const a = hexToRgb(baseHex);
        const b = hexToRgb(tintHex);
        const ch = (x, y) =>
            Math.round(x + (y - x) * ratio)
                .toString(16)
                .padStart(2, "0");
        return `#${ch(a.r, b.r)}${ch(a.g, b.g)}${ch(a.b, b.b)}`;
    }

    // Pull any seed into the shared quiet band (keep achromatic seeds neutral).
    function normalizeSeed(hex) {
        const { h, s, l } = rgbToHsl(
            hexToRgb(hex).r,
            hexToRgb(hex).g,
            hexToRgb(hex).b,
        );
        return hslToHex(
            h,
            s === 0 ? 0 : clamp(s, SAT_MIN, SAT_MAX),
            clamp(l, LUM_MIN, LUM_MAX),
        );
    }

    // a = the normalized seed; b = quieter darker sibling (hover
    // borders, secondary glows); c = pale highlight (gradient tops).
    function deriveAccent(normalizedHex) {
        const { h, s, l } = rgbToHsl(
            hexToRgb(normalizedHex).r,
            hexToRgb(normalizedHex).g,
            hexToRgb(normalizedHex).b,
        );
        const b = hslToHex(h, s * 0.9, clamp(l - 0.15, 0.3, 1));
        const c = hslToHex(h, s * 0.8, clamp(l + 0.08, 0, 0.93));
        return { a: normalizedHex, b, c };
    }

    function resolve(id) {
        const key = LEGACY_IDS[id] || id;
        return (
            PRESETS.find((p) => p.id === key) ||
            PRESETS.find((p) => p.id === DEFAULT_ID)
        );
    }

    function getBrandPalette(id, theme = "default") {
        const preset = resolve(id);
        const bucket = BRAND_ICON_PALETTES[theme] || BRAND_ICON_PALETTES.default;
        return bucket[preset.id] || BRAND_ICON_PALETTES.default.cyan;
    }

    // Apply a tint by preset id (legacy ids accepted). Sets the
    // seed triplets + kissed panels inline on <body>; themes.css
    // derives the rest. Returns the resolved preset id.
    function apply(id) {
        const preset = resolve(id);
        const { a, b, c } = deriveAccent(normalizeSeed(preset.seed));
        const st = document.body.style;
        st.setProperty("--rgb-accent", triplet(a));
        st.setProperty("--rgb-b", triplet(b));
        st.setProperty("--rgb-c", triplet(c));
        const brand = getBrandPalette(preset.id, "default");
        st.setProperty("--brand-base", brand.base);
        st.setProperty("--brand-mid", brand.mid);
        st.setProperty("--brand-bright", brand.bright);
        st.setProperty("--brand-tab", brand.tab);
        st.setProperty("--brand-line", brand.line);
        st.setProperty("--rgb-brand-mid", triplet(brand.mid));
        st.setProperty(
            "--brand-wordmark-suffix",
            "color-mix(in srgb, var(--brand-bright) 55%, var(--text-hi))",
        );
        const hslA = rgbToHsl(hexToRgb(a).r, hexToRgb(a).g, hexToRgb(a).b);
        if (hslA.s === 0) {
            for (const [name, base] of Object.entries(BG_BASE)) {
                st.setProperty(`--${name}`, base);
            }
        } else {
            // Mid-tone of the accent hue: carries the hue into the
            // panels without dragging the base darkness around.
            const kissTarget = hslToHex(hslA.h, 0.5, 0.45);
            for (const [name, base] of Object.entries(BG_BASE)) {
                st.setProperty(`--${name}`, mixHex(base, kissTarget, BG_KISS));
            }
        }
        document.body.dataset.tint = preset.id;
        return preset.id;
    }

    // Text-size scale for windows beyond the main one: themes.css holds
    // the 1 default on :root, each window stamps its setting here so its
    // font-size calc()s follow the same 0.9/1/1.1 tiers as Full Mode.
    function applyUiScale(value) {
        const scale = Number(value);
        const clamped = Number.isFinite(scale) ? Math.min(1.15, Math.max(0.85, scale)) : 1;
        document.documentElement.style.setProperty("--ui-scale", String(clamped));
        return clamped;
    }

    window.CCTint = { PRESETS, DEFAULT_ID, BRAND_ICON_PALETTES, resolve, getBrandPalette, normalizeSeed, apply, applyUiScale };
})();
