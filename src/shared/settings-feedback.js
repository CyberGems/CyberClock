/* Settings confirmation lifecycle, shared with deterministic smoke checks. */
(function () {
    "use strict";

    function create({ save, isOpen, onVisibility, showFor = 2400 }) {
        let revision = 0;
        let hideTimer = null;

        function reset() {
            revision += 1;
            clearTimeout(hideTimer);
            hideTimer = null;
            onVisibility(false);
        }

        async function run(operation) {
            const inModal = isOpen();
            reset();
            const request = revision;
            const result = await operation();
            if (inModal && isOpen() && request === revision) {
                onVisibility(true);
                hideTimer = setTimeout(reset, showFor);
            }
            return result;
        }

        return { reset, run, saveSettings: (patch) => run(() => save(patch)) };
    }

    window.CCSettingsFeedback = { create };
})();
