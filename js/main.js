/*
@title        MotionToolkit panel
@author       La Gia Huy
@since        2026-10-30
@updated      2026-11-10
@about        MotionToolkit panel logic. Every tool action calls MT.run(command, args) in
              After Effects and shows the returned { ok, warn, message, data } in the status bar.
*/
(function () {
    "use strict";

    var STORAGE_KEY = "motiontoolkit.ui";
    var statusEl = document.getElementById("status");
    var statusClose = document.getElementById("status-close");
    var uiState = loadState();

    // ---------------------------------------------------------------- helpers

    function $(id) {
        return document.getElementById(id);
    }

    function loadState() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
        } catch (e) {
            return {};
        }
    }

    function saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(uiState));
        } catch (e) {
            // Storage unavailable; state just won't persist.
        }
    }

    function setStatus(message, kind) {
        statusEl.textContent = message || "";
        statusEl.className = "status" + (kind ? " is-" + kind : "");
        statusClose.hidden = !message || kind === "busy";
    }

    function each(selector, root, fn) {
        Array.prototype.forEach.call((root || document).querySelectorAll(selector), fn);
    }

    var LS = String.fromCharCode(0x2028);
    var LINE_SEPARATORS = new RegExp("[" + LS + String.fromCharCode(0x2029) + "]", "g");

    // JSON is valid ExtendScript literal syntax, except U+2028/2029 which ES3 treats as line breaks.
    function toLiteral(value) {
        return JSON.stringify(value).replace(LINE_SEPARATORS, function (ch) {
            return ch === LS ? "\\u2028" : "\\u2029";
        });
    }

    function callHost(command, args) {
        var script = "MT.run(" + toLiteral(command) + "," + toLiteral(args || []) + ")";
        return CEP.evalScript(script).then(function (raw) {
            try {
                return JSON.parse(raw);
            } catch (e) {
                return { ok: false, message: raw || "No response from After Effects." };
            }
        });
    }

    // Runs a host command from a button: disables it while busy and reports the result.
    function run(button, command, args) {
        if (!CEP.isAvailable()) {
            setStatus("Not running inside After Effects.", "error");
            return Promise.resolve({ ok: false });
        }

        button.disabled = true;
        setStatus("Working", "busy");

        return callHost(command, args).then(function (res) {
            button.disabled = false;
            setStatus(res.message || (res.ok ? "Done." : "Failed."), res.ok ? (res.warn ? "warn" : "ok") : "error");
            return res;
        });
    }

    // ---------------------------------------------------------------- boot

    function loadHost() {
        if (!CEP.isAvailable()) {
            setStatus("Open this panel from After Effects: Window > Extensions > MotionToolkit.", "warn");
            return;
        }

        var hostRoot = CEP.getExtensionPath() + "/host";
        var script =
            "(function(){try{" +
            "$.global.MT_HOST_ROOT=" + toLiteral(hostRoot) + ";" +
            "$.evalFile(File(MT_HOST_ROOT+'/main.jsx'));" +
            "return 'ok';" +
            "}catch(e){return 'Host load error: '+e.toString()+(e.line?' (line '+e.line+')':'');}})()";

        CEP.evalScript(script).then(function (result) {
            if (result === "ok") {
                setStatus("Ready.", "ok");
            } else {
                setStatus(result || "Could not load the ExtendScript host.", "error");
            }
        });
    }

    // The manifest's ExtensionBundleVersion is the single source of truth for the version.
    function showVersion() {
        var manifest = CEP.readTextFile(CEP.getExtensionPath() + "/CSXS/manifest.xml");
        var match = manifest && manifest.match(/ExtensionBundleVersion="([^"]+)"/);
        if (match) {
            $("version").textContent = "v" + match[1];
        }
    }

    function applyTheme() {
        var skin = CEP.getSkin();
        if (!skin || !skin.panelBackgroundColor) {
            return;
        }

        var c = skin.panelBackgroundColor.color;
        var r = Math.round(c.red);
        var g = Math.round(c.green);
        var b = Math.round(c.blue);
        var luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

        document.documentElement.style.setProperty("--bg", "rgb(" + r + "," + g + "," + b + ")");
        document.documentElement.setAttribute("data-theme", luminance > 0.55 ? "light" : "dark");
    }

    // ---------------------------------------------------------------- navigation

    // One button per value in `list` (attribute `attr`); clicking or arrow keys select one.
    // onShow(value) draws the matching content. Starts on `initial`, or the first button.
    function bindTablist(list, attr, initial, onShow) {
        var buttons = Array.prototype.slice.call(list.querySelectorAll("[" + attr + "]"));
        var count = list.querySelector(".count");

        function show(value, focus) {
            buttons.forEach(function (btn, i) {
                var active = btn.getAttribute(attr) === value;
                btn.classList.toggle("is-active", active);
                btn.setAttribute("aria-selected", active ? "true" : "false");
                btn.tabIndex = active ? 0 : -1;
                if (active) {
                    if (focus) {
                        btn.focus();
                    }
                    if (count) {
                        count.textContent = (i + 1) + "/" + buttons.length;
                    }
                }
            });
            onShow(value);
        }

        buttons.forEach(function (btn) {
            btn.addEventListener("click", function () {
                show(btn.getAttribute(attr));
            });
        });

        list.addEventListener("keydown", function (e) {
            var keys = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
            var current = buttons.indexOf(document.activeElement);
            var next;
            if (current < 0) {
                return;
            }
            if (keys[e.key]) {
                next = (current + keys[e.key] + buttons.length) % buttons.length;
            } else if (e.key === "Home") {
                next = 0;
            } else if (e.key === "End") {
                next = buttons.length - 1;
            } else {
                return;
            }
            e.preventDefault();
            show(buttons[next].getAttribute(attr), true);
        });

        var valid = buttons.some(function (btn) {
            return btn.getAttribute(attr) === initial;
        });
        if (buttons.length) {
            show(valid ? initial : buttons[0].getAttribute(attr));
        }
    }

    // Shows the element in `panels` whose `attr` matches value, hides the rest.
    function showPanel(panels, attr, value) {
        Array.prototype.forEach.call(panels, function (panel) {
            panel.classList.toggle("is-active", panel.getAttribute(attr) === value);
        });
    }

    function initTabs() {
        var panels = document.querySelectorAll(".tab-panel");
        bindTablist(document.querySelector(".rail"), "data-tab", uiState.tab, function (tab) {
            showPanel(panels, "data-tab", tab);
            uiState.tab = tab;
            saveState();
        });
    }

    // Pill sub-tabs inside a tab (Find: Expressions / Names).
    function initSubTabs() {
        var sub = uiState.sub || {};
        each(".tab-panel", null, function (tabPanel) {
            var list = tabPanel.querySelector(".segments");
            var tab = tabPanel.getAttribute("data-tab");
            var panels = tabPanel.querySelectorAll(".sub-panel");
            if (!list || !panels.length) {
                return;
            }
            bindTablist(list, "data-sub", sub[tab], function (value) {
                showPanel(panels, "data-sub", value);
                sub[tab] = value;
                uiState.sub = sub;
                saveState();
            });
        });
    }

    // Section titles with a .fold button fold their section; remembered per section.
    function initFolds() {
        var folded = uiState.folded || {};
        each(".section[data-section]", null, function (section) {
            var key = section.getAttribute("data-section");
            var btn = section.querySelector(".fold");

            function apply() {
                section.classList.toggle("is-folded", !!folded[key]);
                btn.setAttribute("aria-expanded", folded[key] ? "false" : "true");
                btn.title = (folded[key] ? "Unfold " : "Fold ") + btn.textContent;
            }

            btn.addEventListener("click", function () {
                folded[key] = !folded[key];
                uiState.folded = folded;
                saveState();
                apply();
            });
            apply();
        });
    }

    // Plain buttons: data-cmd="module.fn" with optional data-args='[...]'.
    function initCommandButtons() {
        Array.prototype.forEach.call(document.querySelectorAll("button[data-cmd]"), function (btn) {
            btn.addEventListener("click", function () {
                var args = btn.hasAttribute("data-args") ? JSON.parse(btn.getAttribute("data-args")) : [];
                run(btn, btn.getAttribute("data-cmd"), args);
            });
        });
    }

    // Comp tab: Adapt. Settings are remembered; notes from the run go to the output box.
    function initAdapt() {
        var sizeBoxes = Array.prototype.slice.call(document.querySelectorAll(".ad-size"));
        var custom = $("ad-custom");
        var swap = $("ad-swap");
        var breaks = $("ad-breaks");
        var margin = $("ad-margin");
        var safe = $("ad-safe");
        var scale916 = $("ad-scale916");
        var output = $("ad-output");
        var saved = uiState.adapt || {};

        sizeBoxes.forEach(function (box) {
            var key = box.getAttribute("data-size");
            box.checked = saved.sizes ? saved.sizes.indexOf(key) >= 0 : true;
        });
        custom.value = saved.custom || "";
        swap.checked = saved.swap !== false;
        breaks.checked = saved.keepBreaks !== false;
        margin.value = saved.margin !== undefined ? saved.margin : 10;
        safe.checked = saved.safeZone !== false;
        scale916.value = saved.textScale916 !== undefined ? saved.textScale916 : 90;

        function store() {
            uiState.adapt = {
                sizes: sizeBoxes.filter(function (b) { return b.checked; }).map(function (b) { return b.getAttribute("data-size"); }),
                custom: custom.value,
                swap: swap.checked,
                keepBreaks: breaks.checked,
                margin: margin.value,
                safeZone: safe.checked,
                textScale916: scale916.value
            };
            saveState();
        }

        [custom, swap, breaks, margin, safe, scale916].concat(sizeBoxes).forEach(function (el) {
            el.addEventListener("change", store);
        });

        $("ad-run").addEventListener("click", function () {
            var sizes = [];
            var seen = {};
            var re = /(\d+)\s*[xX*]\s*(\d+)/g;
            var m;

            function add(w, h) {
                var key = w + "x" + h;
                if (!seen[key]) {
                    seen[key] = true;
                    sizes.push([w, h]);
                }
            }

            sizeBoxes.forEach(function (box) {
                if (box.checked) {
                    var parts = box.getAttribute("data-size").split("x");
                    add(Number(parts[0]), Number(parts[1]));
                }
            });
            while ((m = re.exec(custom.value)) !== null) {
                add(Number(m[1]), Number(m[2]));
            }
            if (!sizes.length) {
                setStatus("Tick a size or type a custom size (e.g. 1200x628).", "error");
                return;
            }

            store();
            output.hidden = true;
            run(this, "adapt.run", [sizes, {
                swap: swap.checked,
                keepBreaks: breaks.checked,
                margin: margin.value === "" ? 10 : Number(margin.value),
                safeZone: safe.checked,
                textScale916: scale916.value === "" ? 90 : Number(scale916.value)
            }]).then(function (res) {
                var lines = res.data && res.data.lines ? res.data.lines : [];
                output.textContent = lines.join("\n");
                output.hidden = lines.length === 0;
            });
        });
    }

    function initFindReplace() {
        var findInput = $("fr-find");
        var replaceInput = $("fr-replace");
        var removeBox = $("fr-remove");
        var errorsOnlyBox = $("fr-errors-only");

        function updateMode() {
            var remove = removeBox.checked;
            findInput.disabled = remove;
            replaceInput.disabled = remove;
            errorsOnlyBox.disabled = !remove;
            errorsOnlyBox.parentNode.classList.toggle("disabled", !remove);
        }

        removeBox.addEventListener("change", updateMode);
        updateMode();

        Array.prototype.forEach.call(document.querySelectorAll(".fr-btn"), function (btn) {
            btn.addEventListener("click", function () {
                run(btn, "findReplaceExpressions.run", [
                    btn.getAttribute("data-scope"),
                    findInput.value,
                    replaceInput.value,
                    removeBox.checked,
                    errorsOnlyBox.checked
                ]);
            });
        });
    }

    // Destructive action: first click arms the button, second click within 4s runs it.
    function initCleanup() {
        var btn = $("cleanup-reduce");
        var keepBox = $("cleanup-keep");
        var label = btn.textContent;
        var timer = null;

        keepBox.checked = uiState.cleanupKeepSelection === true;
        keepBox.addEventListener("change", function () {
            uiState.cleanupKeepSelection = keepBox.checked;
            saveState();
        });

        $("cleanup-organize").addEventListener("click", function () {
            run(this, "cleanup.run", [false, keepBox.checked]);
        });

        function disarm() {
            clearTimeout(timer);
            timer = null;
            btn.classList.remove("is-armed");
            btn.textContent = label;
        }

        btn.addEventListener("click", function () {
            if (!timer) {
                btn.classList.add("is-armed");
                btn.textContent = "Click again to confirm";
                setStatus("Click again within 4s to remove every unselected Project item.", "warn");
                timer = setTimeout(disarm, 4000);
                return;
            }
            disarm();
            run(btn, "cleanup.run", [true, keepBox.checked]);
        });
    }

    function initReplaceItems() {
        var originalLabel = $("ri-original");

        $("ri-set").addEventListener("click", function () {
            run(this, "replaceItems.setOriginal").then(function (res) {
                originalLabel.textContent = res.ok && res.data ? res.data.name : "none";
            });
        });
    }

    function initRenamer() {
        var findBox = $("rn-find");
        var replaceBox = $("rn-replace");
        var matchCase = $("rn-case");
        var output = $("rn-output");

        findBox.value = uiState.renamerFind || "";
        replaceBox.value = uiState.renamerReplace || "";
        findBox.addEventListener("input", function () {
            uiState.renamerFind = findBox.value;
            saveState();
        });
        replaceBox.addEventListener("input", function () {
            uiState.renamerReplace = replaceBox.value;
            saveState();
        });

        $("rn-preview").addEventListener("click", function () {
            run(this, "renamer.preview", [findBox.value, replaceBox.value, matchCase.checked]).then(function (res) {
                output.hidden = !(res.ok && res.data);
                output.textContent = res.ok && res.data ? res.data.lines.join("\n") : "";
            });
        });

        $("rn-rename").addEventListener("click", function () {
            run(this, "renamer.rename", [findBox.value, replaceBox.value, matchCase.checked]).then(function (res) {
                if (res.ok) {
                    output.hidden = true;
                }
            });
        });
    }

    // ---------------------------------------------------------------- start

    statusClose.addEventListener("click", function () {
        setStatus("");
    });

    applyTheme();
    CEP.onThemeChange(applyTheme);
    showVersion();
    initTabs();
    initSubTabs();
    initFolds();
    initCommandButtons();
    initAdapt();
    initFindReplace();
    initCleanup();
    initReplaceItems();
    initRenamer();
    loadHost();
})();
