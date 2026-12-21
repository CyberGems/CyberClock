/* Localized settings discovery. Results reveal the original controls. */
(function () {
    "use strict";
    function normalize(value) {
        return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    }
    function search(entries, query) {
        const terms = normalize(query).split(" ").filter(Boolean);
        if (!terms.length) return [];
        return entries.map((entry, order) => {
            const label = normalize(entry.label);
            const text = normalize([entry.label, entry.description, entry.section, entry.tabLabel, entry.extra].join(" "));
            return { entry, order, score: terms.reduce((sum, term) => sum + (label.startsWith(term) ? 4 : label.includes(term) ? 2 : 0), 0), matches: terms.every(term => text.includes(term)) };
        }).filter(item => item.matches).sort((a, b) => b.score - a.score || a.order - b.order).map(item => item.entry);
    }
    function create({ root, t, selectTab, onQueryChange = () => {} }) {
        const input = root.querySelector("#s-search-input");
        const clear = root.querySelector("#s-search-clear");
        const results = root.querySelector("#s-search-results");
        const list = root.querySelector("#s-search-list");
        const count = root.querySelector("#s-search-count");
        const content = root.querySelector(".s-content");
        let highlighted = null;
        let addedTabIndex = false;
        let highlightTimer;
        function removeHighlight() {
            clearTimeout(highlightTimer);
            if (highlighted) {
                highlighted.classList.remove("settings-search-target");
                if (addedTabIndex) highlighted.removeAttribute("tabindex");
            }
            highlighted = null;
            addedTabIndex = false;
        }
        function available(node, panel) {
            for (let el = node; el && el !== panel; el = el.parentElement) {
                if (el.hidden || el.style.display === "none") return false;
            }
            return true;
        }
        function localizedText(node) {
            return node ? (node.dataset.i18n ? t(node.dataset.i18n) : node.textContent.trim()) : "";
        }
        function entries() {
            const found = [];
            for (const panel of root.querySelectorAll(".s-panel")) {
                const tab = panel.id.replace(/^stab-/, "");
                const tabLabel = root.querySelector(`[data-stab="${tab}"]`).textContent.trim();
                const targets = Array.from(panel.querySelectorAll(".s-row, .s-alarm-row"));
                for (const section of panel.querySelectorAll(".s-sec")) {
                    if (!section.querySelector(".s-row, .s-alarm-row")) targets.push(section);
                }
                for (const target of targets) {
                    if (!available(target, panel)) continue;
                    const section = target.closest(".s-sec");
                    const labelNode = target.querySelector(".s-lbl") || target.querySelector(".s-page-t") || target.querySelector(".s-sec-t");
                    if (!labelNode) continue;
                    const label = labelNode.dataset.i18n ? localizedText(labelNode)
                        : localizedText(labelNode.querySelector("[data-i18n]")) || Array.from(labelNode.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim();
                    if (!label) continue;
                    const description = localizedText(target.querySelector(".s-lbl small[data-i18n], .s-desc[data-i18n]"));
                    // Catalog text only: do not index input values, filenames or paths.
                    const textKeys = Array.from(target.querySelectorAll("[data-i18n]")).map(el => el.dataset.i18n);
                    const attributeKeys = Array.from(target.querySelectorAll("[data-i18n-attr]")).flatMap(el => el.dataset.i18nAttr.split(",").map(pair => pair.split(":").slice(1).join(":").trim()).filter(Boolean));
                    const extra = [...textKeys, ...attributeKeys].map(key => t(key)).join(" ");
                    found.push({ target, tab, tabLabel, label, description, section: localizedText(section?.querySelector(".s-page-t, .s-sec-t")), extra });
                }
            }
            return found;
        }
        function reveal(entry) {
            selectTab(entry.tab);
            reset();
            highlighted = entry.target;
            addedTabIndex = !highlighted.hasAttribute("tabindex");
            if (addedTabIndex) highlighted.tabIndex = -1;
            highlighted.classList.add("settings-search-target");
            highlighted.scrollIntoView({ block: "center", behavior: "auto" });
            highlighted.focus({ preventScroll: true });
            highlightTimer = setTimeout(removeHighlight, 3000);
        }
        function render() {
            const active = !!normalize(input.value);
            root.classList.toggle("has-settings-query", active);
            results.hidden = !active;
            clear.hidden = !input.value;
            list.replaceChildren();
            if (!active) {
                count.textContent = "";
                onQueryChange();
                return;
            }
            removeHighlight();
            const matches = search(entries(), input.value);
            count.textContent = t(matches.length ? "settings.search.count" : "settings.search.none", { count: matches.length });
            const groups = new Map();
            for (const entry of matches) {
                let group = groups.get(entry.tab);
                if (!group) {
                    group = document.createElement("section");
                    group.className = "s-search-group";
                    const heading = document.createElement("h3");
                    heading.textContent = entry.tabLabel;
                    group.append(heading);
                    groups.set(entry.tab, group);
                    list.append(group);
                }
                const button = document.createElement("button");
                button.type = "button";
                button.className = "s-search-result";
                const label = document.createElement("span");
                label.className = "s-search-result-label";
                label.textContent = entry.label;
                const detail = document.createElement("span");
                detail.className = "s-search-result-detail";
                detail.textContent = [entry.section, entry.description].filter(Boolean).join(" · ");
                button.append(label, detail);
                button.addEventListener("click", () => reveal(entry));
                group.append(button);
            }
            content.scrollTop = 0;
            onQueryChange();
        }
        function reset() {
            input.value = "";
            removeHighlight();
            render();
        }
        function focus() { input.focus(); input.select(); }
        input.addEventListener("input", render);
        clear.addEventListener("click", () => { reset(); focus(); });
        root.addEventListener("keydown", event => {
            if (event.defaultPrevented || event.isComposing) return;
            if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
                event.preventDefault(); event.stopPropagation(); focus(); return;
            }
            if (event.key === "Escape" && input.value) {
                event.preventDefault(); event.stopPropagation(); reset(); focus(); return;
            }
            const buttons = Array.from(list.querySelectorAll(".s-search-result"));
            const index = buttons.indexOf(event.target.closest?.(".s-search-result"));
            if (event.target === input && event.key === "Enter" && buttons.length) {
                event.preventDefault(); event.stopPropagation(); buttons[0].click();
            } else if ((event.target === input || index >= 0) && ["ArrowDown", "ArrowUp"].includes(event.key) && buttons.length) {
                event.preventDefault(); event.stopPropagation();
                const next = index < 0 ? (event.key === "ArrowDown" ? 0 : buttons.length - 1) : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
                buttons[next].focus();
            }
        });
        return { reset, focus, refresh: render };
    }
    window.CCSettingsSearch = { normalize, search, create };
})();
