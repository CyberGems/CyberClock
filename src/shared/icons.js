/**
 * CyberClock — Shared Icon System
 * Injects an SVG sprite + replaces `[data-ico]` placeholders with inline `<svg>`
 * cloned from the sprite symbols. This lets the consuming page style strokes
 * and fills freely (gradients, glow filters, etc.).
 */
(() => {
    "use strict";

    const SPRITE_ID = "__cc_icons_sprite__";
    const STYLE_ID = "__cc_icons_style__";

    function ensureStyle() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
          .cc-ico{display:inline-block;width:1em;height:1em;flex-shrink:0;vertical-align:-0.125em}
          .cc-ico > *{pointer-events:none}
          .cc-ico{color:currentColor}
        `;
        document.head.appendChild(style);
    }

    function ensureSprite() {
        if (document.getElementById(SPRITE_ID)) return;
        const wrap = document.createElement("div");
        wrap.id = SPRITE_ID;
        wrap.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
        wrap.innerHTML = `
<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <symbol id="cc-i-pin" viewBox="0 0 24 24">
    <g transform="rotate(45 12 12)">
      <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
        d="M5 17h14v-1.76a2 2 0 0 0-.44-1.24l-2.78-3.58A2 2 0 0 1 15 9.18V5a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4.18a2 2 0 0 1-.78 1.58l-2.78 3.58A2 2 0 0 0 5 15.24Z"/>
      <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
        d="M12 17v5"/>
    </g>
  </symbol>
  <symbol id="cc-i-lock" viewBox="0 0 24 24">
    <rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M8 11V7a4 4 0 0 1 8 0v4"/>
  </symbol>
  <symbol id="cc-i-click" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M8.5 2v3M3.8 3.8l2.2 2.2M2 8.5h3M3.5 13.5l2.2-2.2M13.5 3.5l-2.2 2.2"/>
    <path fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M8.5 8.5 21 14l-6 1-1 6Z"/>
  </symbol>
  <symbol id="cc-i-expand" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M15 3h6v6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M9 21H3v-6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M21 3l-7 7"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M3 21l7-7"/>
  </symbol>
  <symbol id="cc-i-gear" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
    <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-minimize" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
      d="M6 18h12"/>
  </symbol>
  <symbol id="cc-i-bounds" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5"/>
    <rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-maximize" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5"/>
    <rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-target" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="7.75" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <circle cx="12" cy="12" r="2.75" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <line x1="12" y1="2" x2="12" y2="5.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="12" y1="18.5" x2="12" y2="22" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="2" y1="12" x2="5.5" y2="12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="18.5" y1="12" x2="22" y2="12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  </symbol>
  <symbol id="cc-i-tray" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
      d="M12 3v10m0 0l-3.5-3.5M12 13l3.5-3.5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
      d="M4 14.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5"/>
  </symbol>
  <symbol id="cc-i-x" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
      d="M18 6 6 18"/>
    <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
      d="M6 6l12 12"/>
  </symbol>
  <symbol id="cc-i-dots" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="1.75" fill="currentColor"/>
    <circle cx="5" cy="12" r="1.75" fill="currentColor"/>
    <circle cx="19" cy="12" r="1.75" fill="currentColor"/>
  </symbol>
  <symbol id="cc-i-gem" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6 3h12l4 6-10 12L2 9z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M2 9h20M10 3l-2 6 4 12 4-12-2-6"/>
  </symbol>
  <symbol id="cc-i-clock" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="8.25" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 12V7.5M12 12l3 2.25"/>
  </symbol>
  <symbol id="cc-i-calendar" viewBox="0 0 24 24">
    <rect x="3.25" y="5" width="17.5" height="15.75" rx="2.25" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3.25 9.5h17.5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M8 3v3.25M16 3v3.25"/>
  </symbol>
  <symbol id="cc-i-sun" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M12 2.5v2.25M12 19.25v2.25M4.42 4.42l1.6 1.6M18.98 18.98l-1.6-1.6M2.5 12h2.25M19.25 12h2.25M4.42 19.58l1.6-1.6M18.98 5.02l-1.6 1.6"/>
  </symbol>
  <symbol id="cc-i-moon" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
  </symbol>
  <symbol id="cc-i-coffee" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M18 8h1a4 4 0 0 1 0 8h-1"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/>
    <line x1="6" y1="1" x2="6" y2="4" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="10" y1="1" x2="10" y2="4" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="14" y1="1" x2="14" y2="4" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  </symbol>
  <symbol id="cc-i-spark" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 3c0 4.5-4.5 9-9 9 4.5 0 9 4.5 9 9 0-4.5 4.5-9 9-9-4.5 0-9-4.5-9-9Z"/>
  </symbol>
  <symbol id="cc-i-list" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M9.5 6h11M9.5 12h11M9.5 18h11"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m3 6 1.5 1.5L7 5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m3 12 1.5 1.5L7 11"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m3 18 1.5 1.5L7 17"/>
  </symbol>
  <symbol id="cc-i-monitor" viewBox="0 0 24 24">
    <rect x="2.75" y="4" width="18.5" height="12.5" rx="1.75" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
      d="M9.5 20.5h5M12 16.5v4"/>
  </symbol>
  <symbol id="cc-i-keyboard" viewBox="0 0 24 24">
    <rect x="2.75" y="6" width="18.5" height="12" rx="1.75" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
      d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M6 12.75h.01M9.5 12.75h.01M13 12.75h.01M16.5 12.75h.01M8 15.75h8"/>
  </symbol>
  <symbol id="cc-i-timer" viewBox="0 0 24 24">
    <circle cx="12" cy="13.5" r="7.75" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M10 2.5h4"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M12 13.5 15 10.5"/>
  </symbol>
  <symbol id="cc-i-stopwatch" viewBox="0 0 24 24">
    <circle cx="12" cy="13.5" r="7.75" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M10 2.5h4"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M12 13.5V9.4"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M14.6 10.4l-1.5 1.5"/>
  </symbol>
  <symbol id="cc-i-lotus" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
      d="M12 19.5c-3.7 0-6.6-2.2-8.6-5.5 3.3.1 5.7-1.2 8.6-4 2.9 2.8 5.3 4.1 8.6 4-2 3.3-4.9 5.5-8.6 5.5Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
      d="M12 10c-1.9-2-2.8-4.2-2.6-6.4 1.2.8 2 .8 2.6.8s1.4 0 2.6-.8c.2 2.2-.7 4.4-2.6 6.4Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
      d="M4.6 12.5c-1.9-1.6-2.7-3.7-2.4-6.2 1.6 1.3 2.9 1.6 4.3 1.6M19.4 12.5c1.9-1.6 2.7-3.7 2.4-6.2-1.6 1.3-2.9 1.6-4.3 1.6"/>
  </symbol>
  <symbol id="cc-i-back" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"
      d="M15 18l-6-6 6-6"/>
  </symbol>
  <symbol id="cc-i-next" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"
      d="M9 18l6-6-6-6"/>
  </symbol>
  <symbol id="cc-i-play" viewBox="0 0 24 24">
    <path fill="currentColor" d="M7 4v16l13-8-13-8Z"/>
  </symbol>
  <symbol id="cc-i-stop" viewBox="0 0 24 24">
    <rect x="5" y="5" width="14" height="14" fill="currentColor" rx="2"/>
  </symbol>
  <symbol id="cc-i-pause" viewBox="0 0 24 24">
    <rect x="6" y="4" width="4" height="16" fill="currentColor" rx="1.5"/>
    <rect x="14" y="4" width="4" height="16" fill="currentColor" rx="1.5"/>
  </symbol>
  <symbol id="cc-i-shuffle" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M16 3h5v5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M4 20 21 3"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M16 21h5v-5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M15 15l6 6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M4 4l5 5"/>
  </symbol>
  <symbol id="cc-i-flag" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6 21V4"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6 5h10l-1.5 3L16 11H6"/>
  </symbol>
  <symbol id="cc-i-tag" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/>
    <circle cx="7" cy="7" r="1.5" fill="currentColor"/>
  </symbol>
  <symbol id="cc-i-copy" viewBox="0 0 24 24">
    <rect x="9" y="9" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/>
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"
      d="M7 15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1"/>
  </symbol>
  <symbol id="cc-i-pencil" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
      d="M16.7 3.8a2.2 2.2 0 0 1 3.1 3.1L7.5 19.2 3 20.5 4.3 16Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
      d="M14.5 6 18 9.5"/>
  </symbol>
  <symbol id="cc-i-bookmark" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
      d="M18.5 21 12 16.2 5.5 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2Z"/>
  </symbol>
  <symbol id="cc-i-trash" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
      d="M4 7h16"/>
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"
      d="M10 11v6M14 11v6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
      d="M6 7l1 14h10l1-14"/>
    <path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"
      d="M9 7V4h6v3"/>
  </symbol>
  <symbol id="cc-i-folder" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>
  </symbol>
  <symbol id="cc-i-bell" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M10 21a2 2 0 0 0 4 0"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M18 16V11a6 6 0 1 0-12 0v5l-2 2h16l-2-2Z"/>
  </symbol>
  <symbol id="cc-i-snooze" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M10 21a2 2 0 0 0 4 0"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M18 16V11a6 6 0 1 0-12 0v5l-2 2h16l-2-2Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M10 8.5h4.5L10 12h4.5"/>
  </symbol>
  <symbol id="cc-i-volume-low" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M11 5 6 9H3v6h3l5 4V5Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>
  </symbol>
  <symbol id="cc-i-volume-high" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M11 5 6 9H3v6h3l5 4V5Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M15.5 8.5a5 5 0 0 1 0 7"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M18 6.5a8 8 0 0 1 0 11"/>
  </symbol>
  <symbol id="cc-i-volume-x" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M11 5 6 9H3v6h3l5 4V5Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="m16 9 5 5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="m21 9-5 5"/>
  </symbol>
  <symbol id="cc-i-flame" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 1-1 3-3 4-1-2-1-4-1-7-4 3-6 7-6 10 0 4 3 7 6 7Z"/>
  </symbol>
  <symbol id="cc-i-trees" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M10 14 7 10l3-4 3 4-3 4Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M17 15 14 11l3-4 3 4-3 4Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M10 14v8M17 15v7"/>
  </symbol>
  <symbol id="cc-i-stars" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
      d="M12 3l1.2 3.6L17 8l-3.8 1.4L12 13l-1.2-3.6L7 8l3.8-1.4L12 3Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
      d="M19 12l.7 2.1L22 15l-2.3.9L19 18l-.7-2.1L16 15l2.3-.9L19 12Z"/>
  </symbol>
  <symbol id="cc-i-waves" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 17c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 13c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2"/>
  </symbol>
  <symbol id="cc-i-cloud-rain" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M7 18a4 4 0 1 1 .8-7.9A5 5 0 0 1 18 10a3 3 0 0 1 0 6H7Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M10 20l-1 2M14 20l-1 2M18 20l-1 2"/>
  </symbol>
  <symbol id="cc-i-compact" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M4 14h6v6"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M3 21l7-7"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M20 10h-6V4"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M21 3l-7 7"/>
  </symbol>
  <symbol id="cc-i-home" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 11 12 3l9 8v10a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 21V11Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M9 22v-7h6v7"/>
  </symbol>
  <symbol id="cc-i-planet" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
      d="M4.5 8c3.5-1.5 12-1.5 15 0s2 7.5-1.5 9-11.5 1-15-1-3-6.5 1.5-8Z"/>
  </symbol>
  <symbol id="cc-i-power" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
      d="M12 2v10"/>
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
      d="M18.36 6.64a9 9 0 1 1-12.73 0"/>
  </symbol>
  <symbol id="cc-i-eye" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/>
    <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-eye-off" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>
    <line x1="2" y1="2" x2="22" y2="22" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  </symbol>
  <symbol id="cc-i-rotate-ccw" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M3 3v5h5"/>
  </symbol>
  <symbol id="cc-i-help" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5"/>
    <path fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"
      d="M12 17h.01"/>
  </symbol>
  <symbol id="cc-i-faq" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 0-2 2z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M8 9.2a2.4 2.4 0 0 1 4.7.7c0 1.6-2.4 2-2.4 3.3"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M10.3 15.6v.1"/>
  </symbol>
  <symbol id="cc-i-changelog" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M7 9h10M7 13h7"/>
  </symbol>
  <symbol id="cc-i-globe" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M3 12h18"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75"
      d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18z"/>
  </symbol>
  <symbol id="cc-i-heart" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
  </symbol>
  <symbol id="cc-i-download" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 3v12"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m7 11 5 5 5-5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M4 20h16"/>
  </symbol>
  <!-- Suite notice arrow: a plain stem and head, no baseline, so it reads as "a newer
       version is behind this control" rather than as a file download. -->
  <symbol id="cc-i-arrow-down" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
      d="M12 5v14"/>
    <path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
      d="m5 12 7 7 7-7"/>
  </symbol>
  <symbol id="cc-i-check" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m5 13 4 4L19 7"/>
  </symbol>
  <symbol id="cc-i-refresh" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M21 3v5h-5"/>
  </symbol>
  <symbol id="cc-i-info" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M12 11v5.5"/>
    <path fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round"
      d="M12 7.25h.01"/>
  </symbol>
  <symbol id="cc-i-scissors" viewBox="0 0 24 24">
    <circle cx="6" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <line x1="20" y1="4" x2="8.12" y2="15.88" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="14.47" y1="14.48" x2="20" y2="20" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
    <line x1="8.12" y1="8.12" x2="12" y2="12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  </symbol>
  <symbol id="cc-i-clipboard" viewBox="0 0 24 24">
    <rect x="5" y="4" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" d="M9 2h6v3H9z"/>
  </symbol>
  <symbol id="cc-i-select-all" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-dasharray="2 2.5" d="M3 3h18v18H3z"/>
    <rect x="7" y="7" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-shield" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
  </symbol>
  <symbol id="cc-i-enter" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M20 4v7a3 3 0 0 1-3 3H4m0 0l5-5m-5 5l5 5"/>
  </symbol>
  <symbol id="cc-i-book" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6 2v20"/>
  </symbol>
  <symbol id="cc-i-user" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/>
    <circle cx="12" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
  </symbol>
  <symbol id="cc-i-message-square" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </symbol>
  <symbol id="cc-i-mic" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>
  </symbol>
  <symbol id="cc-i-upload" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 15V3"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m7 8 5-5 5 5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M4 20h16"/>
  </symbol>
  <symbol id="cc-i-database" viewBox="0 0 24 24">
    <ellipse cx="12" cy="5" rx="9" ry="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
      d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>
  </symbol>
  <symbol id="cc-i-cake" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8M4 16s2-1.5 4 0 4 0 4 0 2-1.5 4 0 4 0 4 0M2 21h20M12 4v4M12 2a1 1 0 0 1 1 1c0 .6-.4 1-1 1s-1-.4-1-1a1 1 0 0 1 1-1Z"/>
  </symbol>
  <symbol id="cc-i-phone" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z"/>
  </symbol>
  <symbol id="cc-i-star" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/>
  </symbol>
  <symbol id="cc-i-cash" viewBox="0 0 24 24">
    <rect x="2" y="6" width="20" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" d="M6 12h.01M18 12h.01"/>
  </symbol>
  <symbol id="cc-i-alert" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3ZM12 9v4M12 17h.01"/>
  </symbol>
  <symbol id="cc-i-briefcase" viewBox="0 0 24 24">
    <rect x="2" y="7" width="20" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 12h20M12 12v3"/>
  </symbol>
  <symbol id="cc-i-pill" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7ZM8.5 8.5l7 7"/>
  </symbol>
  <symbol id="cc-i-dumbbell" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12M9 10v4M15 10v4"/>
  </symbol>
  <symbol id="cc-i-utensils" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M18 2v20M21 2v6a3 3 0 0 1-3 3M18 5h3M6 2v5a3 3 0 0 0 6 0V2M9 7v15"/>
  </symbol>
  <symbol id="cc-i-plane" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z"/>
  </symbol>
  <symbol id="cc-i-gift" viewBox="0 0 24 24">
    <rect x="3" y="8" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M12 8v13M3 13h18M12 8H7.5a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8ZM12 8h4.5a2.5 2.5 0 0 0 0-5C13 3 12 8 12 8Z"/>
  </symbol>
  <symbol id="cc-i-music" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M9 18V5l12-2v13M9 9l12-2"/>
    <circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <circle cx="18" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="1.75"/>
  </symbol>
  <symbol id="cc-i-laptop" viewBox="0 0 24 24">
    <rect x="4" y="4" width="16" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M2 19h20M9 16v3M15 16v3"/>
  </symbol>
  <symbol id="cc-i-search" viewBox="0 0 24 24">
    <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.75"/>
    <path d="m16 16 4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  </symbol>
  <symbol id="cc-i-trophy" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
      d="M8 21h8M12 17v4M6 4h12v4a6 6 0 0 1-12 0V4ZM6 6H3a2 2 0 0 0-2 2v1a4 4 0 0 0 4 4h1M18 6h3a2 2 0 0 1 2 2v1a4 4 0 0 1-4 4h-1"/>
  </symbol>
</svg>
        `;
        document.body.appendChild(wrap);
    }

    function icoNameToSymbol(name) {
        const k = String(name || "").trim();
        if (!k) return null;
        return `#cc-i-${k}`;
    }

    function replaceIcons(root = document) {
        ensureStyle();
        ensureSprite();
        root.querySelectorAll("[data-ico]").forEach((el) => {
            const name = el.getAttribute("data-ico");
            const symId = icoNameToSymbol(name)?.replace("#", "");
            if (!symId) return;
            const symbol = document.getElementById(symId);
            if (!symbol) return;

            const size = el.getAttribute("data-ico-size"); // optional numeric px
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("class", "cc-ico");
            svg.setAttribute("aria-hidden", "true");
            const vb = symbol.getAttribute("viewBox");
            if (vb) svg.setAttribute("viewBox", vb);
            if (size) {
                svg.style.width = `${size}px`;
                svg.style.height = `${size}px`;
            }

            // Clone every child node from the symbol so the icon is fully
            // independent and can be styled by the page (gradients, glow, etc.).
            symbol.childNodes.forEach((node) => {
                svg.appendChild(node.cloneNode(true));
            });

            el.replaceChildren(svg);
            el.removeAttribute("data-ico");
            el.removeAttribute("data-ico-size");
        });
    }

    function init() {
        replaceIcons();
    }

    window.ccIcons = {
        init,
        replaceIcons,
        inject: replaceIcons,
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
})();

