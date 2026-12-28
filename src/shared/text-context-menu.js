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

    // Undo/redo history kept per field. WebView2's deprecated execCommand
    // history is unreliable, so edits go through setRangeText (inputs) or
    // Range operations (contenteditable) and this stack provides the menu's
    // Undo/Redo commands. Native Ctrl+Z still works for typed changes.
    const history = new WeakMap();
    let applyingEdit = false;

    function fieldState(field) {
        let state = history.get(field);
        if (!state) {
            state = { undo: [], redo: [] };
            history.set(field, state);
        }
        return state;
    }

    function isTextControl(field) {
        return typeof field.selectionStart === "number" && typeof field.setRangeText === "function";
    }

    function readSnapshot(field) {
        if (isTextControl(field)) {
            return {
                value: field.value,
                start: field.selectionStart,
                end: field.selectionEnd,
            };
        }
        return { html: field.innerHTML };
    }

    function sameSnapshot(a, b) {
        if (!a || !b) return false;
        if (a.value !== b.value || a.start !== b.start || a.end !== b.end) return false;
        return a.html === b.html;
    }

    function pushHistory(field, previous) {
        const state = fieldState(field);
        if (sameSnapshot(state.undo[state.undo.length - 1], previous)) {
            state.redo.length = 0;
            return;
        }
        state.undo.push(previous);
        if (state.undo.length > 100) state.undo.shift();
        state.redo.length = 0;
    }

    function dispatchInput(field) {
        field.dispatchEvent(new Event("input", { bubbles: true }));
    }

    function restoreSnapshot(field, snapshot) {
        applyingEdit = true;
        try {
            field.focus();
            if (isTextControl(field)) {
                field.value = snapshot.value;
                const start = Math.max(0, Math.min(snapshot.start ?? field.value.length, field.value.length));
                const end = Math.max(start, Math.min(snapshot.end ?? start, field.value.length));
                field.setSelectionRange(start, end);
            } else if (typeof snapshot.html === "string") {
                field.innerHTML = snapshot.html;
                const selection = window.getSelection();
                if (selection) {
                    const range = document.createRange();
                    range.selectNodeContents(field);
                    range.collapse(false);
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
            }
            dispatchInput(field);
        } finally {
            applyingEdit = false;
        }
    }

    function replaceRange(field, replacement, start, end, previous) {
        const before = previous || readSnapshot(field);
        applyingEdit = true;
        try {
            field.focus();
            if (isTextControl(field)) {
                let value = String(replacement ?? "");
                if (field.maxLength >= 0) {
                    const room = field.maxLength - field.value.length + (end - start);
                    value = value.slice(0, Math.max(0, room));
                }
                field.setRangeText(value, start, end, "end");
                dispatchInput(field);
            } else if (document.activeElement === field || field.contains(document.activeElement)) {
                const selection = window.getSelection();
                const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
                if (range && field.contains(range.commonAncestorContainer)) {
                    range.deleteContents();
                    if (replacement) {
                        const node = document.createTextNode(String(replacement));
                        range.insertNode(node);
                        range.setStartAfter(node);
                        range.collapse(true);
                        selection.removeAllRanges();
                        selection.addRange(range);
                    }
                }
                dispatchInput(field);
            }
        } finally {
            applyingEdit = false;
        }
        pushHistory(field, before);
    }

    // Native edits (typing, Backspace, browser paste) are recorded before
    // they mutate the field so the menu can undo them too.
    document.addEventListener("beforeinput", (event) => {
        if (applyingEdit) return;
        const field = event.target && event.target.closest ? event.target.closest(selector) : null;
        if (!field || field.disabled || field.readOnly) return;
        if (event.inputType === "historyUndo" || event.inputType === "historyRedo") return;
        pushHistory(field, readSnapshot(field));
    }, true);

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
        if (isTextControl(field)) {
            return field.value.slice(field.selectionStart, field.selectionEnd);
        }
        const selected = window.getSelection();
        return field.contains(selected?.anchorNode) ? selected.toString() : "";
    }

    function openMenu(field, x, y) {
        hide();
        target = field;
        field.focus();
        window.ccI18n.apply(menu);
        const selected = selection(field);
        const canCopy = field.type !== "password" && !!selected;
        const writable = !field.readOnly && !field.disabled;
        const hasValue = !!(field.value ?? field.textContent);
        const state = fieldState(field);
        const buttonState = {
            undo: writable && state.undo.length > 0,
            redo: writable && state.redo.length > 0,
            cut: writable && canCopy,
            copy: canCopy,
            // Clipboard readability is unknown until readText resolves; keep
            // Paste available unless the clipboard is known to be empty, and
            // an unreadable clipboard (permission denied) stays unknown.
            paste: writable,
            selectAll: hasValue,
            delete: writable && !!selected,
        };
        for (const [command, button] of buttons) button.disabled = !buttonState[command];
        menu.showPopover();
        menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + "px";
        menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + "px";
        const request = opening;
        if (writable && navigator.clipboard?.readText) {
            navigator.clipboard.readText().then(value => {
                if (request === opening) buttons.get("paste").disabled = !value;
            }).catch(() => { /* Unknown clipboard: leave Paste enabled. */ });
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
            const before = readSnapshot(field);
            const selected = selection(field);
            const start = isTextControl(field) ? field.selectionStart : null;
            const end = isTextControl(field) ? field.selectionEnd : null;
            hide();
            field.focus();

            if (command === "paste") {
                try {
                    const value = await navigator.clipboard.readText();
                    if (document.activeElement === field && value) {
                        if (isTextControl(field)) {
                            replaceRange(field, value, start, end, before);
                        } else {
                            replaceRange(field, value, 0, 0, before);
                        }
                    }
                } catch (_) { /* Clipboard unreadable: no-op. */ }
                return;
            }
            if (command === "copy" || command === "cut") {
                try {
                    await navigator.clipboard.writeText(selected);
                    if (command === "cut" && document.activeElement === field) {
                        const unchanged = isTextControl(field)
                            ? field.selectionStart === start && field.selectionEnd === end && selection(field) === selected
                            : selection(field) === selected;
                        if (unchanged) {
                            if (isTextControl(field)) replaceRange(field, "", start, end, before);
                            else replaceRange(field, "", 0, 0, before);
                        }
                    }
                } catch (_) { /* Clipboard denied: leave the field untouched. */ }
                return;
            }
            if (command === "selectAll") {
                if (isTextControl(field)) {
                    field.focus();
                    field.select();
                } else {
                    const selection = window.getSelection();
                    const range = document.createRange();
                    range.selectNodeContents(field);
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
                return;
            }
            if (command === "delete") {
                if (isTextControl(field)) replaceRange(field, "", start, end, before);
                else replaceRange(field, "", 0, 0, before);
                return;
            }
            if (command === "undo" || command === "redo") {
                const state = fieldState(field);
                const source = command === "undo" ? state.undo : state.redo;
                const destination = command === "undo" ? state.redo : state.undo;
                const snapshot = source.pop();
                if (!snapshot) return;
                destination.push(readSnapshot(field));
                restoreSnapshot(field, snapshot);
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
