/**
 * CyberClock — Language registry (runtime mirror of languages.json)
 *
 * Single source of truth at build time is `languages.json`; this file is its
 * plain-script mirror, because every window loads scripts with a classic
 * `<script>` tag and the i18n engine needs the language list synchronously at
 * startup. `scripts/check-i18n.mjs` fails when the two drift apart, so adding
 * a language is one JSON entry plus its catalog.
 *
 * `code` is the bare ISO 639-1 code used as the stored setting value and the
 * catalog file name. `intlLocale` drives Intl formatting, `htmlLang` is what
 * the document declares, `nsisLanguage` is the NSIS language name Tauri
 * expects in `tauri.conf.json`, and `nsisLcid` is the Windows LCID the compiled
 * installer uses for its own `LangString` entries in `installer.nsh`.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.ccLanguages = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    /** Stored value that means "follow the operating system language". */
    const AUTO = "auto";

    /** Language used when the setting is missing, unknown or unsupported. */
    const DEFAULT_LANGUAGE = "en";

    const LANGUAGES = [
        { code: "en", nativeName: "English", htmlLang: "en", intlLocale: "en-US", nsisLanguage: "English", nsisLcid: 1033 },
        { code: "es", nativeName: "Español", htmlLang: "es", intlLocale: "es-ES", nsisLanguage: "Spanish", nsisLcid: 1034 },
        { code: "de", nativeName: "Deutsch", htmlLang: "de", intlLocale: "de-DE", nsisLanguage: "German", nsisLcid: 1031 },
        { code: "fr", nativeName: "Français", htmlLang: "fr", intlLocale: "fr-FR", nsisLanguage: "French", nsisLcid: 1036 },
        { code: "it", nativeName: "Italiano", htmlLang: "it", intlLocale: "it-IT", nsisLanguage: "Italian", nsisLcid: 1040 },
        // Brazilian Portuguese, matching the suite's `pt` convention.
        { code: "pt", nativeName: "Português (Brasil)", htmlLang: "pt-BR", intlLocale: "pt-BR", nsisLanguage: "PortugueseBR", nsisLcid: 1046 }
    ];

    const LANGUAGE_CODES = LANGUAGES.map((language) => language.code);
    const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

    /** Bare lowercase language subtag, with the region dropped ("es-419" -> "es"). */
    function baseCode(value) {
        if (typeof value !== "string") return "";
        return value.trim().toLowerCase().split(/[-_]/)[0];
    }

    /** True when `value` names a language the UI ships translations for. */
    function isSupportedLanguage(value) {
        return BY_CODE.has(baseCode(value));
    }

    /** Shipped bare code for `value`, or "" when it is not one of ours. */
    function normalizeLanguage(value) {
        const base = baseCode(value);
        return BY_CODE.has(base) ? base : "";
    }

    /**
     * Resolve a stored setting into a shipped bare code.
     * `systemLanguage` is used for AUTO and as the last resort.
     */
    function resolveLanguage(value, systemLanguage) {
        if (value === AUTO || value == null || value === "") {
            return normalizeLanguage(systemLanguage) || DEFAULT_LANGUAGE;
        }
        return normalizeLanguage(value) || normalizeLanguage(systemLanguage) || DEFAULT_LANGUAGE;
    }

    /** Entry for a code, or the default entry when the code is unknown. */
    function languageInfo(value) {
        return BY_CODE.get(normalizeLanguage(value)) || BY_CODE.get(DEFAULT_LANGUAGE) || LANGUAGES[0];
    }

    /** Intl locale for a stored code, never empty. */
    function intlLocale(value) {
        return languageInfo(value).intlLocale;
    }

    /** BCP 47 tag for the document, never empty. */
    function htmlLang(value) {
        return languageInfo(value).htmlLang;
    }

    /** Settings menu entries: the code and the name the language calls itself. */
    const LANGUAGE_OPTIONS = LANGUAGES.map((language) => ({
        value: language.code,
        label: language.nativeName
    }));

    return {
        AUTO,
        DEFAULT_LANGUAGE,
        LANGUAGES,
        LANGUAGE_CODES,
        LANGUAGE_OPTIONS,
        baseCode,
        isSupportedLanguage,
        normalizeLanguage,
        resolveLanguage,
        languageInfo,
        intlLocale,
        htmlLang
    };
});
