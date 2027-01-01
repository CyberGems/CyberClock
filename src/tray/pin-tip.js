(function () {
  "use strict";

  const invoke = window.__TAURI__?.core?.invoke;
  const listen = window.__TAURI__?.event?.listen;

  const titleEl = document.getElementById("tip-title");
  const bodyEl = document.getElementById("tip-body");
  const closeBtn = document.getElementById("tip-close");
  const checkRowEl = document.getElementById("tip-check-row");
  const dontShowInput = document.getElementById("tip-dont-show");
  const dontShowLabelEl = document.getElementById("tip-dont-show-label");
  const gotItBtn = document.getElementById("tip-got-it");
  const settingsBtn = document.getElementById("tip-settings");
  const gotItLabelEl = document.getElementById("tip-got-it-label");
  const settingsLabelEl = document.getElementById("tip-settings-label");
  const cardEl = document.querySelector(".card");
  const stageEl = document.querySelector(".tray-pin-anim-stage");

  /** Transparent bleed around the card in pin-tip.css; the window height is
      the card height plus this bleed on both sides. */
  const SHELL_PADDING = 44;
  const STAGE_ICON_SRC = "../assets/images/icon.png";

  /** Hold the choreography until the app icon is decoded, then let it start
      from the top so the first run never shows an empty source cell. */
  function warmAnimationIcon() {
    if (!stageEl) return;
    let settled = false;
    const markReady = () => {
      if (settled) return;
      settled = true;
      stageEl.classList.add("is-ready");
    };
    if (typeof Image === "undefined") {
      markReady();
      return;
    }
    const probe = new Image();
    probe.onload = markReady;
    probe.onerror = markReady;
    probe.src = STAGE_ICON_SRC;
    if (typeof probe.decode === "function") {
      probe.decode().then(markReady).catch(markReady);
    }
    setTimeout(markReady, 1500);
  }

  let isAutomatic = true;

  function tr(key, fallback) {
    return window.ccI18n ? window.ccI18n.t(key) : fallback;
  }

  /** Keep the accent hue, darkening only as far as white foreground ink requires. */
  function withReadableWhiteText(r, g, b) {
    const channels = [r, g, b];
    let darkest = "";
    for (let step = 100; step >= 0; step--) {
      const rgb = channels.map((channel) => Math.round((channel * step) / 100));
      const linear = rgb.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
      darkest = `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
      if (1.05 / (luminance + 0.05) >= 4.5) {
        return darkest;
      }
    }
    return darkest;
  }

  function applyPrimaryFill() {
    const raw = getComputedStyle(document.body).getPropertyValue("--rgb-accent").trim();
    const parts = raw.split(/[\s,]+/).filter(Boolean).map(Number);
    if (parts.length !== 3 || !parts.every((n) => Number.isFinite(n))) return;
    document.documentElement.style.setProperty(
      "--pin-primary-fill",
      withReadableWhiteText(parts[0], parts[1], parts[2])
    );
  }

  function renderBody(text) {
    if (!bodyEl) return;
    bodyEl.replaceChildren();
    const marker = "(^)";
    const idx = text.indexOf(marker);
    if (idx === -1) {
      bodyEl.textContent = text;
      return;
    }
    const before = text.slice(0, idx).replace(/\s+$/, "");
    const after = text.slice(idx + marker.length);
    const spaceIdx = before.lastIndexOf(" ");
    const leadText = spaceIdx === -1 ? "" : before.slice(0, spaceIdx + 1);
    const wordWithCaret = spaceIdx === -1 ? before : before.slice(spaceIdx + 1);

    if (leadText) bodyEl.appendChild(document.createTextNode(leadText));

    const group = document.createElement("span");
    group.className = "caret-group";
    if (wordWithCaret) group.appendChild(document.createTextNode(wordWithCaret));

    const badge = document.createElement("span");
    badge.className = "caret-badge";
    badge.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M3 7.5 6 4.5l3 3");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    badge.appendChild(svg);
    group.appendChild(badge);
    bodyEl.appendChild(group);

    if (after) bodyEl.appendChild(document.createTextNode(after));
  }

  function measureAndResize() {
    if (!invoke || !cardEl) return;
    requestAnimationFrame(() => {
      const height = Math.ceil(cardEl.getBoundingClientRect().height) + SHELL_PADDING * 2;
      if (height > 0) {
        invoke("resize_tray_pin_tip", { height }).catch(() => {});
      }
    });
  }

  function applyState(state, markReady) {
    const s = state || {};
    if (markReady) document.body.classList.add("pin-ready");
    if (window.CCTint) {
      window.CCTint.apply(s.theme);
      window.CCTint.applyUiScale?.(s.uiScale);
    }
    applyPrimaryFill();
    if (window.ccI18n) {
      window.ccI18n.setLang(s.language || "auto");
    }
    isAutomatic = s.automatic !== false;

    if (titleEl) {
      titleEl.textContent = tr("tray.pinTip.title", "Keep CyberClock visible in the tray");
    }
    renderBody(
      tr(
        "tray.pinTip.body",
        "Windows may hide new tray icons behind the overflow (^). Drag CyberClock onto the taskbar, or pin it in Windows Settings."
      )
    );
    if (dontShowLabelEl) {
      dontShowLabelEl.textContent = tr("tray.pinTip.dontShow", "Don't show again");
    }
    if (gotItLabelEl) {
      gotItLabelEl.textContent = tr("tray.pinTip.gotIt", "Got it");
    }
    if (settingsLabelEl) {
      settingsLabelEl.textContent = tr("tray.pinTip.openSettings", "Open Windows Settings");
    }
    if (closeBtn) {
      closeBtn.setAttribute("aria-label", tr("tray.pinTip.close", "Close"));
    }
    if (checkRowEl) {
      checkRowEl.hidden = !isAutomatic;
    }
    if (dontShowInput) {
      dontShowInput.checked = isAutomatic;
    }

    measureAndResize();
  }

  function readDontShow() {
    return Boolean(isAutomatic && dontShowInput && dontShowInput.checked);
  }

  function dismiss() {
    if (invoke) {
      invoke("dismiss_tray_pin_tip", { dontShow: readDontShow() }).catch(() => {});
    }
  }

  function openSettings() {
    if (invoke) {
      invoke("open_tray_pin_settings", { dontShow: readDontShow() }).catch(() => {});
    }
  }

  warmAnimationIcon();

  if (gotItBtn) gotItBtn.addEventListener("click", dismiss);
  if (closeBtn) closeBtn.addEventListener("click", dismiss);
  if (settingsBtn) settingsBtn.addEventListener("click", openSettings);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
    }
  });

  if (listen) {
    listen("tray-pin-tip-state", (event) => applyState(event.payload, true)).catch(() => {});
  }

  if (invoke) {
    invoke("get_tray_pin_tip_state")
      .then((state) => applyState(state, true))
      .catch(() => applyState({}, true));
  } else {
    applyState({}, true);
  }
})();
