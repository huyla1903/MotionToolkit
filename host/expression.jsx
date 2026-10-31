/*
@title        Expression (host)
@about        Expression helpers for text, footage fitting, auto scale, and comp duplication.
              Ported from Expression_v5.5.6.jsx.
*/

(function (MT) {
    var U = MT.util;
    var E = MT.expression = {};

    var EXPR_CENTER_POS = [
        "var w = thisComp.width;",
        "var h = thisComp.height;",
        "[w / 2, h / 2];"
    ].join("\n");

    var EXPR_CENTER_ANCHOR = [
        "var r = thisLayer.sourceRectAtTime(time, false);",
        "[r.left + r.width / 2, r.top + r.height / 2];"
    ].join("\n");

    var EXPR_AVOID_ANCHOR = "[0, 0];";

    // Anchor stays on the first baseline. Places the x-height middle (half of an "a", estimated
    // as 0.25 x font size above the baseline) on the comp centre: the middle line for an odd line
    // count, the block centre for an even one. Horizontally centres the text width.
    // Lines are counted from the text height (one line's glyphs span ~0.5-1.1 x font size, each
    // extra line adds one leading), so lines wrapped in box text are included.
    var EXPR_AVOID_POS = [
        "var s = text.sourceText.style;",
        "var fs = s.fontSize;",
        "var lead = s.autoLeading ? fs * 1.2 : s.leading;",
        "var r = sourceRectAtTime(time, false);",
        "var lines = Math.max(1, Math.round((r.height - fs * 0.8) / lead) + 1);",
        "var midY = (lines - 1) * lead / 2 - fs * 0.25;",
        "var x = thisComp.width / 2 - (r.left + r.width / 2) * scale[0] / 100;",
        "var y = thisComp.height / 2 - midY * scale[1] / 100;",
        "[x, y];"
    ].join("\n");

    var EXPR_FIT_SCALE = [
        "var r = sourceRectAtTime(time, false);",
        "var wChange = thisComp.width / r.width * 100;",
        "var hChange = thisComp.height / r.height * 100;",
        "[wChange, hChange];"
    ].join("\n");

    function buildScaleExpression(method) {
        return [
            "var r = sourceRectAtTime(time, false);",
            "var ratioChange = Math." + method + "(thisComp.width / r.width, thisComp.height / r.height);",
            "var scaleAuto = 100 * ratioChange;",
            "[scaleAuto, scaleAuto];"
        ].join("\n");
    }

    function getSelectedTextLayers(comp) {
        var layers = [];
        var selected = comp.selectedLayers;

        for (var i = 0; i < selected.length; i++) {
            if (selected[i] instanceof TextLayer) {
                layers[layers.length] = selected[i];
            }
        }

        return layers;
    }

    function getFirstSelectedLayer(comp, textOnly) {
        if (!comp.selectedLayers || comp.selectedLayers.length === 0) {
            return null;
        }

        var layer = comp.selectedLayers[0];
        if (textOnly && !(layer instanceof TextLayer)) {
            return null;
        }

        return layer;
    }

    function setTransformExpression(layer, propName, expressionText) {
        try {
            layer.property("Transform").property(propName).expression = expressionText;
        } catch (e) {
        }
    }

    function escapeExpressionString(value) {
        return String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
    }

    function selectLayers(comp, layers) {
        for (var i = 1; i <= comp.numLayers; i++) {
            comp.layer(i).selected = false;
        }

        for (var j = 0; j < layers.length; j++) {
            layers[j].selected = true;
        }
    }

    function greatestCommonDivisor(a, b) {
        while (b) {
            var t = b;
            b = a % b;
            a = t;
        }
        return a;
    }

    function isDigit(ch) {
        return ch >= "0" && ch <= "9";
    }

    // Renames "AxB" tokens (x, :, or "by" separators) only when they describe the original comp:
    // its exact resolution (1920x1080) or its aspect ratio (16x9, 16:9). Other numbers in the
    // name are left alone. Each token keeps its separator style. Appends the resolution otherwise.
    function buildDuplicateCompName(originalComp, width, height) {
        var name = String(originalComp.name);
        var oldW = originalComp.width;
        var oldH = originalComp.height;
        var oldAspect = oldW / oldH;
        var divisor = greatestCommonDivisor(width, height);
        var ratioW = width / divisor;
        var ratioH = height / divisor;
        var tokenPattern = /([0-9]+)(\s*(?:[xX:]|by|BY|By)\s*)([0-9]+)/g;
        var result = "";
        var lastEnd = 0;
        var found = false;
        var match;

        while ((match = tokenPattern.exec(name)) !== null) {
            var start = match.index;
            var end = start + match[0].length;
            var a = parseInt(match[1], 10);
            var b = parseInt(match[3], 10);
            var replacement = null;

            if (start > 0 && isDigit(name.charAt(start - 1))) {
                continue;
            }

            if (a === oldW && b === oldH) {
                replacement = width + match[2] + height;
            } else if (a > 0 && b > 0 && a < 100 && b < 100 &&
                    Math.abs(a / b - oldAspect) / oldAspect < 0.01) {
                replacement = ratioW + match[2] + ratioH;
            }

            if (replacement !== null) {
                result += name.substring(lastEnd, start) + replacement;
                lastEnd = end;
                found = true;
            }
        }

        if (found) {
            return result + name.substring(lastEnd);
        }

        return name.replace(/[\s_\-]+$/, "") + " " + width + "x" + height;
    }

    function findAutoScaleLayer(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.name === "Auto Scale" && layer.parent === null) {
                return layer;
            }
        }
        return null;
    }

    // Adds an "Auto Scale" guide layer sized to the comp's current resolution and parents
    // every unparented layer to it. With reuseExisting, an existing top-level Auto Scale layer is used instead.
    function addAutoScaleLayer(comp, method, reuseExisting) {
        var scaleLayer = reuseExisting ? findAutoScaleLayer(comp) : null;
        var created = false;

        if (!scaleLayer) {
            scaleLayer = comp.layers.addShape();
            scaleLayer.name = "Auto Scale";
            scaleLayer.guideLayer = true;
            scaleLayer.property("Transform").property("Opacity").setValue(0);

            var rectGroup = scaleLayer.property("Contents").addProperty("ADBE Vector Group");
            rectGroup.name = "Background";

            var rectPath = rectGroup.property("Contents").addProperty("ADBE Vector Shape - Rect");
            rectPath.property("Size").setValue([comp.width, comp.height]);

            var fill = rectGroup.property("Contents").addProperty("ADBE Vector Graphic - Fill");
            fill.property("Color").setValue([1, 1, 1]);

            setTransformExpression(scaleLayer, "Anchor Point", EXPR_CENTER_ANCHOR);
            setTransformExpression(scaleLayer, "Scale", buildScaleExpression(method));
            setTransformExpression(scaleLayer, "Position", EXPR_CENTER_POS);
            created = true;
        }

        var parented = 0;
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.parent === null && layer !== scaleLayer) {
                layer.parent = scaleLayer;
                parented++;
            }
        }

        return { layer: scaleLayer, created: created, parented: parented };
    }

    function getSelectedProjectComp() {
        if (!app.project || app.project.selection.length === 0 || !(app.project.selection[0] instanceof CompItem)) {
            return null;
        }

        return app.project.selection[0];
    }

    // Applies the anchor/position/scale expression set used by Fit To Comp and Adaptive Footage.
    function applyToFirstLayer(undoName, scaleExpression) {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        var layer = getFirstSelectedLayer(comp, false);
        if (!layer) {
            return U.fail("Select a layer.");
        }

        app.beginUndoGroup(undoName);
        setTransformExpression(layer, "Anchor Point", EXPR_CENTER_ANCHOR);
        setTransformExpression(layer, "Position", EXPR_CENTER_POS);
        setTransformExpression(layer, "Scale", scaleExpression);
        app.endUndoGroup();

        return U.ok(undoName + " applied to \"" + layer.name + "\".");
    }

    E.linkTextSource = function () {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        var textLayers = getSelectedTextLayers(comp);
        if (textLayers.length === 0) {
            return U.fail("Select one or more text layers.");
        }

        app.beginUndoGroup("Add Text Reference Expression");
        for (var i = 0; i < textLayers.length; i++) {
            var layer = textLayers[i];
            layer.property("Source Text").expression =
                'comp("' + escapeExpressionString(comp.name) + '").layer("' +
                escapeExpressionString(layer.name) + '").text.sourceText;';
        }
        app.endUndoGroup();

        return U.ok("Linked Source Text on " + textLayers.length + " layer(s).");
    };

    E.centerTextAnchor = function () {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        var textLayers = getSelectedTextLayers(comp);
        if (textLayers.length === 0) {
            return U.fail("Select one or more text layers.");
        }

        app.beginUndoGroup("Center Text Anchor");
        for (var i = 0; i < textLayers.length; i++) {
            setTransformExpression(textLayers[i], "Anchor Point", EXPR_CENTER_ANCHOR);
            setTransformExpression(textLayers[i], "Position", EXPR_CENTER_POS);
        }
        selectLayers(comp, textLayers);
        app.endUndoGroup();

        return U.ok("Center Text Anchor done.\nText layers processed: " + textLayers.length);
    };

    E.avoidDescenders = function () {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        var layer = getFirstSelectedLayer(comp, true);
        if (!layer) {
            return U.fail("Select a text layer.");
        }

        app.beginUndoGroup("Avoid Ascenders/Descenders");
        setTransformExpression(layer, "Anchor Point", EXPR_AVOID_ANCHOR);
        setTransformExpression(layer, "Position", EXPR_AVOID_POS);
        app.endUndoGroup();

        return U.ok("Avoid Text Descenders applied to \"" + layer.name + "\".");
    };

    E.fitToComp = function () {
        return applyToFirstLayer("Fit To Comp", EXPR_FIT_SCALE);
    };

    E.adaptiveFootage = function () {
        return applyToFirstLayer("Adaptive Footage", buildScaleExpression("max"));
    };

    // For other host modules (not a panel command): applies the Anchor Point and Position
    // expressions used by Fit To Comp and Adaptive Footage, keeping the layer centred in the comp.
    E.setCentered = function (layer) {
        setTransformExpression(layer, "Anchor Point", EXPR_CENTER_ANCHOR);
        setTransformExpression(layer, "Position", EXPR_CENTER_POS);
    };

    E.autoScale = function (method) {
        if (method !== "max" && method !== "min") {
            return U.fail("Unknown scale method: " + method);
        }

        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        app.beginUndoGroup("Auto Scale");
        var result = addAutoScaleLayer(comp, method, false);
        app.endUndoGroup();

        return U.ok("Auto Scale (" + method + ") added. Layers parented: " + result.parented);
    };

    E.getSelectedCompSize = function () {
        var comp = getSelectedProjectComp();
        if (!comp) {
            return U.fail("Select a composition in the Project panel.");
        }

        return U.ok("\"" + comp.name + "\" is " + comp.width + "x" + comp.height + ".", {
            name: comp.name,
            width: comp.width,
            height: comp.height
        });
    };

    E.duplicateComp = function (width, height, method) {
        var original = getSelectedProjectComp();
        if (!original) {
            return U.fail("Select a composition in the Project panel.");
        }

        if (method !== "max" && method !== "min") {
            return U.fail("Unknown scale method: " + method);
        }

        var newW = parseInt(width, 10);
        var newH = parseInt(height, 10);
        if (isNaN(newW) || isNaN(newH) || newW < 4 || newH < 4 || newW > 30000 || newH > 30000) {
            return U.fail("Invalid width/height (allowed range 4-30000).");
        }

        app.beginUndoGroup("Duplicate Comp");
        var dup = original.duplicate();
        dup.name = buildDuplicateCompName(original, newW, newH);
        // Build the Auto Scale rig at the original size, then resize so it rescales the content.
        var result = addAutoScaleLayer(dup, method, true);
        dup.width = newW;
        dup.height = newH;
        app.endUndoGroup();

        return U.ok("Created \"" + dup.name + "\" with Auto Scale (" +
            (result.created ? method : "existing") + "). Layers parented: " + result.parented);
    };
})($.global.MT);
