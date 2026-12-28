/**
 * CyberClock — Internationalization (i18n) Engine
 * Reusable singleton window.ccI18n
 *
 * The language list lives in `languages.js` (mirror of `languages.json`) and
 * the catalogs in `locales.generated.js` (generated from `locales/*.json` by
 * `npm run i18n:sync`). Both load before this file as classic scripts, so the
 * engine reads them synchronously and every window keeps working without a
 * module loader.
 */
(function () {
    const registry = window.ccLanguages;
    const catalogs = window.ccLocales || {};

    if (!registry) {
        throw new Error("ccI18n: languages.js must load before i18n.js");
    }

    const LOCALES = catalogs;
    const DEFAULT_LANGUAGE = registry.DEFAULT_LANGUAGE;
    const AUTO = registry.AUTO;

    let currentLang = AUTO;
    let listeners = [];

    /** Language the engine renders with: the stored code or the system one. */
    function detectDefault() {
        const system = navigator.language || "";
        return registry.normalizeLanguage(system) || DEFAULT_LANGUAGE;
    }

    function getEffectiveLang() {
        return registry.resolveLanguage(currentLang, navigator.language);
    }

    /** Entry for a language code, used by the date and month helpers. */
    function languageInfo(lang) {
        return registry.languageInfo(lang || getEffectiveLang());
    }

    function intlLocale(lang) {
        return registry.intlLocale(lang || getEffectiveLang());
    }

    // Keeps the document language in sync with the rendered one, so the
    // platform picks the right fonts, spell checker and screen-reader voice.
    function syncDocumentLang() {
        if (typeof document === "undefined" || !document.documentElement) return;
        document.documentElement.lang = registry.htmlLang(getEffectiveLang());
    }

    /** Pick the plural form for `count` with the language's own CLDR rules. */
    function selectPlural(form, count, lang) {
        if (!form || typeof form !== "object") return undefined;
        let category = "other";
        try {
            category = new Intl.PluralRules(registry.intlLocale(lang)).select(count);
        } catch (_) {
            category = count === 1 ? "one" : "other";
        }
        return form[category] ?? form.other ?? form.one ?? Object.values(form)[0];
    }

    /**
     * Translate `key` for one language, interpolating `{name}` placeholders.
     *
     * With `{ count }` the engine resolves the `_<category>` family through
     * `Intl.PluralRules` for that language, so a language that marks 0 as
     * `one` (French, Portuguese) gets its own form instead of an English-style
     * `count === 1`.
     */
    function translateInLang(lang, key, vars = {}) {
        const catalog = LOCALES[lang] || LOCALES[DEFAULT_LANGUAGE] || {};

        // Counted key: prefer the family form for this language.
        let value;
        if (typeof vars.count === "number") {
            const family = {};
            for (const category of ["zero", "one", "two", "few", "many", "other"]) {
                const form = catalog[`${key}_${category}`];
                if (form !== undefined) family[category] = form;
            }
            if (Object.keys(family).length > 0) {
                value = selectPlural(family, vars.count, lang);
            }
        }

        // Lookup key, fallback to the default dictionary, then to the key itself
        if (value === undefined) {
            value = catalog[key] ?? LOCALES[DEFAULT_LANGUAGE]?.[key] ?? key;
        }

        if (Array.isArray(value)) {
            return value;
        }

        // String interpolation of {variable}. A function replacer keeps `$&`,
        // `$'` and similar sequences in the value literal.
        if (typeof value === "string") {
            Object.keys(vars).forEach(vKey => {
                value = value.replace(
                    new RegExp(`{${vKey}}`, "g"),
                    () => String(vars[vKey] ?? "")
                );
            });
        }
        return value;
    }

    window.ccI18n = {
        LOCALES,

        LANGUAGE_CODES: registry.LANGUAGE_CODES,
        LANGUAGE_OPTIONS: registry.LANGUAGE_OPTIONS,
        DEFAULT_LANGUAGE,

        detectDefault,
        getEffectiveLang,
        languageInfo,
        intlLocale,
        setLang: (lang) => {
            // "auto" follows the system. Any registered code is accepted; an
            // unknown value is treated as "auto" so a stale setting cannot
            // leave the UI without a catalog.
            currentLang = lang === AUTO || registry.isSupportedLanguage(lang)
                ? (lang === AUTO ? AUTO : registry.normalizeLanguage(lang))
                : AUTO;
            const effective = getEffectiveLang();

            syncDocumentLang();

            // Notify listeners
            listeners.forEach(fn => {
                try { fn(effective, currentLang); } catch (e) { console.error(e); }
            });
        },

        getLang: () => currentLang,

        // Stored default names from the old slots are English ("Alarm 1").
        // Show them in the active language. A name the user typed stays as stored.
        displayAlarmLabel: (label) => {
            const stored = String(label || "").trim();
            const lang = getEffectiveLang();
            const base = LOCALES[lang]?.["alarms.notice.title"]
                ?? LOCALES[DEFAULT_LANGUAGE]["alarms.notice.title"]
                ?? "Alarm";
            if (!stored) return base;
            const legacy = stored.match(/^(?:Alarm|Alarma)\s+(\d+)$/i);
            return legacy ? `${base} ${legacy[1]}` : stored;
        },

        t: (key, vars = {}) => translateInLang(getEffectiveLang(), key, vars),

        /**
         * Same as `t`, for a preview of one language that must not switch the
         * whole UI (the voice test reads its sentence in the tested language).
         */
        tIn: (lang, key, vars = {}) => translateInLang(
            !lang || lang === AUTO
                ? getEffectiveLang()
                : (registry.normalizeLanguage(lang) || DEFAULT_LANGUAGE),
            key,
            vars
        ),

        apply: function (root = document) {
            // Translate textContent
            root.querySelectorAll('[data-i18n]').forEach(el => {
                const key = el.getAttribute('data-i18n');
                el.textContent = this.t(key);
            });

            // Translate attributes e.g. data-i18n-attr="placeholder:settings.searchPlaceholder"
            root.querySelectorAll('[data-i18n-attr]').forEach(el => {
                const spec = el.getAttribute('data-i18n-attr');
                if (!spec) return;
                spec.split(/[,;]/).forEach(pair => {
                    const parts = pair.split(':');
                    const attr = parts[0]?.trim();
                    const key = parts.slice(1).join(':')?.trim();
                    if (attr && key) {
                        el.setAttribute(attr, this.t(key));
                    }
                });
            });
        },

        onChange: (fn) => {
            if (typeof fn === "function") {
                listeners.push(fn);
            }
        }
    };

    // Language selectors render their options from the registry, so adding a
    // language never needs a second list in the markup.
    function populateLanguageSelects(root = document) {
        root.querySelectorAll("select[data-i18n-language-select]").forEach(select => {
            const current = select.value;
            select.innerHTML = "";
            const auto = document.createElement("option");
            auto.value = AUTO;
            auto.textContent = window.ccI18n.t("settings.langAuto");
            select.appendChild(auto);
            registry.LANGUAGE_OPTIONS.forEach(({ value, label }) => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                select.appendChild(option);
            });
            select.value = current || AUTO;
        });
    }

    window.ccI18n.populateLanguageSelects = populateLanguageSelects;
    syncDocumentLang();
})();
