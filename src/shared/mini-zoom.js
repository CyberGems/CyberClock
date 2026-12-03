(function () {
    "use strict";

    function sync(root, value) {
        if (!root) return;
        const buttons = [...root.querySelectorAll("[data-mini-zoom]")];
        // Preserve legacy or custom factors without marking a different zoom.
        const zoom = Number.isFinite(value) && value > 0 ? value : 1;
        buttons.forEach(button => {
            const selected = Number(button.dataset.miniZoom) === zoom;
            button.classList.toggle("active", selected);
            button.setAttribute("aria-pressed", String(selected));
        });
    }

    function bind(root, onChange) {
        if (!root) return;
        root.querySelectorAll("[data-mini-zoom]").forEach(button => {
            button.addEventListener("click", () => {
                const zoom = Number(button.dataset.miniZoom);
                sync(root, zoom);
                onChange(zoom);
            });
        });
    }

    window.ccMiniZoom = { sync, bind };
}());
