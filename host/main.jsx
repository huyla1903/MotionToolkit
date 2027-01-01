/*
@title        MotionToolkit host
@version      0.12.0
@author       La Gia Huy
@since        2026-10-30
@updated      2027-01-01
@engine       ExtendScript (ECMA-262 3rd ed)
@target       After Effects 2022 (22.0)+
@about        Entry point loaded by the MotionToolkit CEP panel. Loads every tool module
              and exposes MT.run(command, args), which returns a JSON result string.
              The panel sets $.global.MT_HOST_ROOT before evaluating this file.
*/

$.global.MT = {};

(function (MT) {
    var MODULES = [
        "util.jsx",
        "expression.jsx",
        "safeGuide.jsx",
        "newComp.jsx",
        "adapt.jsx",
        "findReplaceExpressions.jsx",
        "cleanup.jsx",
        "presets.jsx",
        "replaceItems.jsx",
        "reset.jsx",
        "renamer.jsx",
        "copyStyle.jsx",
        "textMorph.jsx",
        "composer.jsx",
        "render.jsx"
    ];

    var root = String($.global.MT_HOST_ROOT);

    for (var i = 0; i < MODULES.length; i++) {
        var file = File(root + "/" + MODULES[i]);
        if (!file.exists) {
            throw new Error("MotionToolkit module not found: " + file.fsName);
        }
        $.evalFile(file);
    }

    MT.ping = function () {
        return MT.util.ok("After Effects " + app.version);
    };

    // Resolves a dotted command such as "expression.fitToComp" and calls it with args.
    MT.run = function (command, args) {
        var U = MT.util;
        var parts = String(command).split(".");
        var context = MT;
        var target = MT;

        for (var i = 0; i < parts.length; i++) {
            context = target;
            target = target ? target[parts[i]] : null;
        }

        if (typeof target !== "function") {
            return U.toJSON(U.fail("Unknown command: " + command));
        }

        try {
            var result = target.apply(context, args || []);
            return U.toJSON(result === undefined ? U.ok("Done.") : result);
        } catch (e) {
            // Close any undo group left open by the failed command.
            try {
                app.endUndoGroup();
            } catch (ignore) {
            }
            return U.toJSON(U.fail(e.toString() + (e.line ? " (line " + e.line + ")" : "")));
        }
    };
})($.global.MT);
