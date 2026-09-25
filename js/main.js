/*
 * MotionToolkit panel logic. Every tool action calls MT.run(command, args) in
 * After Effects and shows the returned { ok, warn, message, data } in the status bar.
 */
(function () {
    "use strict";

    var STORAGE_KEY = "motiontoolkit.ui";
    var statusEl = document.getElementById("status");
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
        setStatus("Working…", "busy");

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

    // ---------------------------------------------------------------- sections

    function initSections() {
        var open = uiState.open || { expression: true };

        Array.prototype.forEach.call(document.querySelectorAll("details.tool"), function (el) {
            var key = el.getAttribute("data-tool");
            el.open = !!open[key];
            el.addEventListener("toggle", function () {
                open[key] = el.open;
                uiState.open = open;
                saveState();
            });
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

    function initClientEssentials() {
        var select = $("client-select");
        var buttons = $("client-buttons");
        var clients = (window.MT_CONFIG && window.MT_CONFIG.clients) || {};

        select.appendChild(new Option("Choose client…", ""));
        Object.keys(clients).forEach(function (name) {
            select.appendChild(new Option(name, name));
        });

        function render(name) {
            buttons.innerHTML = "";
            (clients[name] || []).forEach(function (entry) {
                var btn = document.createElement("button");
                btn.textContent = entry.label;
                btn.title = entry.path;
                btn.addEventListener("click", function () {
                    run(btn, "clientEssentials.openFolder", [entry.path]);
                });
                buttons.appendChild(btn);
            });
        }

        select.addEventListener("change", function () {
            uiState.client = select.value;
            saveState();
            render(select.value);
        });

        if (uiState.client && clients[uiState.client]) {
            select.value = uiState.client;
            render(uiState.client);
        }
    }

    function initDuplicateComp() {
        var widthInput = $("dup-width");
        var heightInput = $("dup-height");

        $("dup-get").addEventListener("click", function () {
            run(this, "expression.getSelectedCompSize").then(function (res) {
                if (res.ok && res.data) {
                    widthInput.value = res.data.width;
                    heightInput.value = res.data.height;
                }
            });
        });

        Array.prototype.forEach.call(document.querySelectorAll(".dup-run"), function (btn) {
            btn.addEventListener("click", function () {
                if (!widthInput.value || !heightInput.value) {
                    setStatus("Enter a width and height (↻ reads them from the selected comp).", "error");
                    return;
                }
                run(this, "expression.duplicateComp", [
                    Number(widthInput.value),
                    Number(heightInput.value),
                    btn.getAttribute("data-method")
                ]);
            });
        });
    }

    function initFindReplace() {
        var findInput = $("fr-find");
        var replaceInput = $("fr-replace");
        var removeBox = $("fr-remove");

        function updateMode() {
            var remove = removeBox.checked;
            findInput.disabled = remove;
            replaceInput.disabled = remove;
        }

        removeBox.addEventListener("change", updateMode);
        updateMode();

        Array.prototype.forEach.call(document.querySelectorAll(".fr-btn"), function (btn) {
            btn.addEventListener("click", function () {
                run(btn, "findReplaceExpressions.run", [
                    btn.getAttribute("data-scope"),
                    findInput.value,
                    replaceInput.value,
                    removeBox.checked
                ]);
            });
        });
    }

    // Destructive action: first click arms the button, second click within 4s runs it.
    function initOcd() {
        var btn = $("ocd-reduce");
        var label = btn.textContent;
        var timer = null;

        function disarm() {
            clearTimeout(timer);
            timer = null;
            btn.classList.remove("is-armed");
            btn.textContent = label;
        }

        btn.addEventListener("click", function () {
            if (!timer) {
                btn.classList.add("is-armed");
                btn.textContent = "Click again to remove unselected items";
                timer = setTimeout(disarm, 4000);
                return;
            }
            disarm();
            run(btn, "ocd.run", [true]);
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

    statusEl.addEventListener("click", function () {
        setStatus("");
    });

    applyTheme();
    CEP.onThemeChange(applyTheme);
    showVersion();
    initSections();
    initCommandButtons();
    initClientEssentials();
    initDuplicateComp();
    initFindReplace();
    initOcd();
    initReplaceItems();
    initRenamer();
    loadHost();
})();
