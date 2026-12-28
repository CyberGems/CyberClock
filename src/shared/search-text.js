/**
 * CyberClock — shared text normalization for search surfaces.
 *
 * Settings search and the shortcuts sheet both match against accents,
 * casing and repeated whitespace; keeping one implementation guarantees
 * the two surfaces behave the same way.
 */
(function (root) {
    "use strict";

    function normalize(value) {
        return String(value || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/\s+/g, " ")
            .trim();
    }

    root.CCSearchText = { normalize };
})(typeof window !== "undefined" ? window : globalThis);
