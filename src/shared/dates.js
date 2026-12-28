/**
 * CyberClock — Date and calendar labels
 *
 * Weekday and month names come from `Intl.DateTimeFormat` with the active
 * language's `intlLocale`, so adding a language never needs a hand-written
 * name list. Two surfaces fix a shorter abbreviation than CLDR returns
 * (the three-letter month in the date line and the calendar's Wednesday
 * letter), so those cells are read from the catalog first and fall back to
 * the derived value.
 */
(function (root) {
    "use strict";

    function registry() {
        return root.ccLanguages;
    }

    function locale() {
        const i18n = root.ccI18n;
        return i18n ? i18n.intlLocale() : registry().intlLocale(registry().DEFAULT_LANGUAGE);
    }

    const formatterCache = new Map();

    function formatter(options) {
        const key = `${locale()}|${options.weekday || ""}|${options.month || ""}`;
        let cached = formatterCache.get(key);
        if (!cached) {
            cached = new Intl.DateTimeFormat(locale(), Object.assign({ timeZone: "UTC" }, options));
            formatterCache.set(key, cached);
        }
        return cached;
    }

    /** Clear cached formatters; the engine calls this after a language switch. */
    function reset() {
        formatterCache.clear();
    }

    function stripPeriod(value) {
        return String(value).replace(/\.$/, "");
    }

    function capitalize(value) {
        const text = String(value);
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    function catalog(key) {
        const i18n = root.ccI18n;
        const value = i18n ? i18n.t(key) : key;
        return value === key ? "" : value;
    }

    // A fixed UTC date makes the output deterministic; only the weekday or
    // month component of the formatted result is used.
    const WEEKDAY_SAMPLES = [7, 8, 9, 10, 11, 12, 13]; // Sunday..Saturday 2024-01
    const MONTH_SAMPLES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

    function sample(dateIndex) {
        return new Date(Date.UTC(2024, 0, WEEKDAY_SAMPLES[dateIndex]));
    }

    /** Short weekday for a `Date.getDay()` index, uppercase ("SUN", "MIÉ"). */
    function weekdayShortUpper(day) {
        return stripPeriod(formatter({ weekday: "short" }).format(sample(day))).toUpperCase();
    }

    /** Short weekday for a `Date.getDay()` index, lowercase with a trailing dot. */
    function weekdayShortLowerDot(day) {
        return `${stripPeriod(formatter({ weekday: "short" }).format(sample(day))).toLowerCase()}.`;
    }

    /** Narrow weekday for a Monday-first index (0 = Monday). */
    function weekdayNarrow(day) {
        const actual = (day + 1) % 7;
        return formatter({ weekday: "narrow" }).format(sample(actual));
    }

    /**
     * Narrow weekday for the main calendar header.
     *
     * Spanish CLDR returns "X" for Wednesday; the shipped calendar uses "M".
     * The design fixes that letter, so the catalog wins when it has one.
     */
    function weekdayNarrowCal(day) {
        return catalog(`dates.calWeekday.${day}`) || weekdayNarrow(day);
    }

    /** Short month, lowercase and without the trailing dot. */
    function monthShortLower(month) {
        const fixed = catalog(`dates.monthShort.${month}`);
        if (fixed) return fixed;
        return stripPeriod(
            formatter({ month: "short" }).format(new Date(Date.UTC(2024, month, 15)))
        ).toLowerCase();
    }

    /** Short month, uppercase, for the compact date line ("DEC", "DIC"). */
    function monthShortUpper(month) {
        return monthShortLower(month).toUpperCase();
    }

    /** Long month, capitalized ("December", "Diciembre"). */
    function monthLong(month) {
        return capitalize(monthLongLower(month));
    }

    /** Long month in the language's natural casing ("december", "diciembre"). */
    function monthLongLower(month) {
        // Not every locale lowercases month names (German keeps "Januar"), so
        // this returns CLDR as-is; the capitalized variant is built on top.
        return formatter({ month: "long" }).format(new Date(Date.UTC(2024, month, 15)));
    }

    /** Weekday long, capitalized, for a `Date.getDay()` index. */
    function weekdayLong(day) {
        return capitalize(formatter({ weekday: "long" }).format(sample(day)));
    }

    /**
     * "1 de enero" -> "1 de Enero", "January 1" -> "January 1".
     *
     * Intl returns the month in the language's natural casing, which is
     * lowercase in Spanish, French and Italian. The alarm line capitalizes it
     * for visual weight, so the month token is matched by name and replaced;
     * the day/month order stays whatever the locale produced.
     */
    function monthDayCapitalized(date) {
        const text = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(date);
        const month = date.getMonth();
        const lower = monthLongLower(month);
        const capitalized = capitalize(lower);
        return lower === capitalized ? text : text.replace(lower, capitalized);
    }

    root.ccDates = {
        locale,
        reset,
        weekdayShortUpper,
        weekdayShortLowerDot,
        weekdayNarrow,
        weekdayNarrowCal,
        monthShortLower,
        monthShortUpper,
        monthLong,
        monthLongLower,
        weekdayLong,
        monthDayCapitalized
    };

    // Clear cached formatters whenever the language changes so the cache
    // stays bounded to the active locale.
    if (root.ccI18n && root.ccI18n.onChange) {
        root.ccI18n.onChange(() => reset());
    }
})(typeof globalThis !== "undefined" ? globalThis : this);
