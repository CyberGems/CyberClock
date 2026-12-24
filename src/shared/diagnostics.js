/**
 * Shared CyberClock diagnostic report used by the About window and the
 * Help menus in the tray and the full window. One builder keeps every copy
 * action producing the same text.
 */
(() => {
    "use strict";

    const effectiveLanguage = () =>
        window.ccI18n && typeof window.ccI18n.getEffectiveLang === "function"
            ? window.ccI18n.getEffectiveLang()
            : "en";

    async function build() {
        const [settings, version, portable, msStore] = await Promise.all([
            window.cc && window.cc.getSettings ? window.cc.getSettings() : Promise.resolve({}),
            window.cc && window.cc.getAppVersion ? window.cc.getAppVersion() : Promise.resolve(""),
            window.cc && window.cc.isPortable ? window.cc.isPortable() : Promise.resolve(false),
            window.cc && window.cc.isMsStore ? window.cc.isMsStore() : Promise.resolve(false),
        ]);
        const s = settings || {};
        const theme = s.theme || "cyan";
        const autoUp = s.autoUpdate !== false;
        const now = new Date();
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const offset = -now.getTimezoneOffset() / 60;
        const offsetStr = `UTC${offset >= 0 ? "+" : ""}${offset}`;

        let installType = "Standard (Installer)";
        if (portable) installType = "Portable";
        else if (msStore) installType = "Microsoft Store";

        const lines = [
            "### CyberClock Diagnostic Information",
            `- **App Version:** v${version || "unknown"}`,
            `- **Installation Type:** ${installType}`,
            `- **OS / Platform:** ${navigator.platform || "Windows"} (${navigator.userAgent})`,
            `- **Display:** ${window.screen.width}x${window.screen.height} (DPR: ${window.devicePixelRatio || 1})`,
            `- **Language:** ${s.language || "auto"} (Effective: ${effectiveLanguage()})`,
            `- **Theme:** ${theme}`,
            `- **Startup Update Check:** ${autoUp ? "Enabled" : "Disabled"}`,
            `- **Chimes Enabled:** ${s.hourlyChimesEnabled !== false ? "Yes" : "No"}`,
            `- **Voice Announcer:** ${s.voiceAnnouncer && s.voiceAnnouncer.enabled ? "Yes" : "No"}`,
            `- **Audio Muted:** ${s.audioMuted ? "Yes" : "No"}`,
            `- **Local Time:** ${now.toLocaleString()} (${tz}, ${offsetStr})`,
        ];
        return lines.join("\n");
    }

    async function copy() {
        const text = await build();
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            throw new Error("Clipboard API unavailable");
        }
        await navigator.clipboard.writeText(text);
        return true;
    }

    window.ccDiagnostics = { build, copy };
})();
