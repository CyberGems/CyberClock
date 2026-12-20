(function () {
    const commands = [
        ["undo", "rotate-ccw", "Ctrl+Z"],
        ["redo", "rotate-ccw", "Ctrl+Y"],
        ["cut", "scissors", "Ctrl+X"],
        ["copy", "copy", "Ctrl+C"],
        ["paste", "clipboard", "Ctrl+V"],
        ["selectAll", "select-all", "Ctrl+A"],
        ["delete", "trash", "Del"],
    ];
    const selector = 'input:is([type="text"], [type="search"], [type="password"], [type="email"], [type="url"], [type="tel"], [type="number"], [type="date"], [type="time"], [type="datetime-local"], [type="month"], [type="week"], :not([type])), textarea, [contenteditable]:not([contenteditable="false"])';
    const menu = document.createElement("div");
    menu.className = "text-context-menu";
    menu.popover = "manual";
    menu.setAttribute("role", "menu");
    let target = null;
    let opening = 0;

    const buttons = new Map(commands.map(([command, icon, shortcut]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.dataset.command = command;
        button.innerHTML = `<span data-ico="${icon}" data-ico-size="14" aria-hidden="true"></span>
            <span data-i18n="ctx.${command}"></span><kbd aria-hidden="true">${shortcut}</kbd>`;
        menu.append(button);
        return [command, button];
    }));
    document.body.append(menu);
    window.ccIcons.replaceIcons(menu);

    function enabledButtons() {
        return [...buttons.values()].filter(button => !button.disabled);
    }

    function hide(restoreFocus) {
        opening++;
        if (menu.matches(":popover-open")) menu.hidePopover();
        const field = target;
        target = null;
        if (restoreFocus === true && field && field.isConnected) field.focus();
    }

    function selection(field) {
        if (typeof field.selectionStart === "number") {
            return field.value.slice(field.selectionStart, field.selectionEnd);
        }
        const selected = window.getSelection();
        return field.contains(selected?.anchorNode) ? selected.toString() : "";
    }

    function insert(field, value) {
        if (field.maxLength >= 0 && typeof field.selectionStart === "number") {
            const room = field.maxLength - field.value.length + field.selectionEnd - field.selectionStart;
            value = value.slice(0, Math.max(0, room));
        }
        if (value) document.execCommand("insertText", false, value);
    }

    function openMenu(field, x, y) {
        hide();
        target = field;
        field.focus();
        window.ccI18n.apply(menu);
        const selected = selection(field);
        const canCopy = field.type !== "password" && !!selected;
        const writable = !field.readOnly;
        const hasValue = !!(field.value ?? field.textContent);
        const state = {
            undo: writable && document.queryCommandEnabled("undo"),
            redo: writable && document.queryCommandEnabled("redo"),
            cut: writable && canCopy,
            copy: canCopy,
            paste: false,
            selectAll: hasValue,
            delete: writable && !!selected,
        };
        for (const [command, button] of buttons) button.disabled = !state[command];
        menu.showPopover();
        menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + "px";
        menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + "px";
        const request = opening;
        if (writable && navigator.clipboard) {
            navigator.clipboard.readText().then(value => {
                if (request === opening) buttons.get("paste").disabled = !value;
            }).catch(() => {});
        }
        enabledButtons()[0]?.focus();
    }

    menu.addEventListener("pointerdown", event => event.preventDefault());
    document.addEventListener("contextmenu", event => {
        if (menu.contains(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        const field = event.target.closest(selector);
        if (!field || field.disabled) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        openMenu(field, event.clientX, event.clientY);
    }, true);

    for (const [command, button] of buttons) {
        button.addEventListener("click", async () => {
            const field = target;
            if (!field || button.disabled) return;
            const selected = selection(field);
            const start = field.selectionStart;
            const end = field.selectionEnd;
            hide();
            field.focus();
            if (command === "paste") {
                try {
                    const value = await navigator.clipboard.readText();
                    if (document.activeElement === field) insert(field, value);
                } catch (_) {}
            } else if (command === "copy" || command === "cut") {
                try {
                    await navigator.clipboard.writeText(selected);
                    if (command === "cut" && document.activeElement === field
                        && field.selectionStart === start && field.selectionEnd === end && selection(field) === selected) {
                        document.execCommand("delete");
                    }
                } catch (_) {}
            } else {
                document.execCommand(command);
            }
        });
    }

    document.addEventListener("pointerdown", event => {
        if (target && !menu.contains(event.target)) hide();
    }, true);

    // Keyboard access: Shift+F10 or the Menu key opens the same field menu at
    // the field's bounds; arrows/Home/End move between enabled commands;
    // Escape or Tab closes it and returns focus to the field.
    document.addEventListener("keydown", event => {
        if (target) {
            if (event.key === "Escape" || event.key === "Tab") {
                event.preventDefault();
                event.stopImmediatePropagation();
                hide(true);
                return;
            }
            const nav = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" }[event.key];
            if (nav === undefined) return;
            const list = enabledButtons();
            if (!list.length) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const current = list.indexOf(document.activeElement);
            const next = nav === "first" ? 0
                : nav === "last" ? list.length - 1
                : (current < 0 ? 0 : (current + nav + list.length) % list.length);
            list[next].focus();
            return;
        }
        if (!window.ccContextMenuKey || !window.ccContextMenuKey.isContextMenuKey(event)) return;
        const field = event.target.closest?.(selector);
        if (!field || field.disabled) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const point = window.ccContextMenuKey.anchorPoint(field);
        openMenu(field, point.x, point.y);
    }, true);

    window.addEventListener("blur", () => hide());
})();
