/**
 * CyberClock — Shared context-menu key recognizer.
 *
 * The suite keyboard standard opens the context menu for the focused element
 * with Shift+F10 or the Menu (ContextMenu) key, alongside right click. Every
 * window that owns a context menu loads this helper before its own script so
 * all surfaces recognize the same chords and anchor at the same point.
 */
(function () {
    "use strict";

    function isContextMenuKey(event) {
        if (!event || event.defaultPrevented || event.isComposing) return false;
        if (event.key === "ContextMenu" || event.code === "ContextMenu") return true;
        return event.shiftKey
            && !event.ctrlKey && !event.altKey && !event.metaKey
            && (event.key === "F10" || event.code === "F10");
    }

    function anchorPoint(target) {
        const doc = document;
        const el = target && target.nodeType === 1 ? target : doc.activeElement;
        if (el && el !== doc.body && el !== doc.documentElement && el.getBoundingClientRect) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0) {
                return {
                    x: Math.round(rect.left + Math.min(rect.width / 2, 24)),
                    y: Math.round(rect.bottom - 2),
                };
            }
        }
        return {
            x: Math.round(window.innerWidth / 2),
            y: Math.round(window.innerHeight / 2),
        };
    }

    window.ccContextMenuKey = {
        isContextMenuKey,
        anchorPoint,
    };
})();
