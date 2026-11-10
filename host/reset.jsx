/*
@title        Reset (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-10-30
@about        Resets common comp and layer settings. Ported from Reset_v0.5.5.jsx.
*/

(function (MT) {
    var U = MT.util;
    var R = MT.reset = {};

    var SCALE_MULTIPLIER = 1;

    // Evaluated on a temporary 3D Point Control: how far the layer content moves (in the
    // parent's space) when the anchor point goes from its current value to [0, 0, 0].
    var EXPR_ANCHOR_SHIFT = [
        "var a = thisLayer.transform.anchorPoint;",
        "var p = [a[0], a[1], a.length > 2 ? a[2] : 0];",
        "var o = [0, 0, 0];",
        "hasParent ? parent.fromWorld(toWorld(p)) - parent.fromWorld(toWorld(o)) : toWorld(p) - toWorld(o);"
    ].join("\n");

    // Comps selected in the Project panel, or every comp in the project when none is selected.
    R.timecodes = function () {
        var comps = [];
        var selection;
        var i;

        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        selection = app.project.selection;
        for (i = 0; i < selection.length; i++) {
            if (selection[i] instanceof CompItem) {
                comps[comps.length] = selection[i];
            }
        }

        if (comps.length === 0) {
            for (i = 1; i <= app.project.numItems; i++) {
                if (app.project.item(i) instanceof CompItem) {
                    comps[comps.length] = app.project.item(i);
                }
            }
        }

        app.beginUndoGroup("Comp Timecodes to 0");
        for (i = 0; i < comps.length; i++) {
            comps[i].displayStartTime = 0;
        }
        app.endUndoGroup();

        return U.ok("Start timecode reset on " + comps.length + " comp(s).");
    };

    // Text settings that only some AE versions can set from a script (most need AE 2024 / 24.0).
    // Each one is tried separately; the label is reported when it fails.
    var OPTIONAL_TEXT_SETTINGS = [
        { label: "Auto leading", apply: function (doc) { doc.autoLeading = true; } },
        // V/A kerning 0 instead of Metrics/Optical.
        { label: "Kerning 0", apply: function (doc) { doc.autoKernType = AutoKernType.NO_AUTO_KERN; } },
        { label: "Faux Bold off", apply: function (doc) { doc.fauxBold = false; } },
        { label: "Faux Italic off", apply: function (doc) { doc.fauxItalic = false; } },
        // All Caps / Small Caps off.
        { label: "Caps off", apply: function (doc) { doc.fontCapsOption = FontCapsOption.FONT_NORMAL_CAPS; } },
        // Superscript / Subscript off.
        { label: "Superscript/subscript off",
            apply: function (doc) { doc.fontBaselineOption = FontBaselineOption.FONT_NORMAL_BASELINE; } },
        { label: "Ligatures off", apply: function (doc) { doc.ligature = false; } },
        // Hindi Digits off.
        { label: "Hindi digits off", apply: function (doc) { doc.digitSet = DigitSet.DEFAULT_DIGITS; } },
        { label: "Left to right text direction",
            apply: function (doc) { doc.direction = ParagraphDirection.DIRECTION_LEFT_TO_RIGHT; } }
    ];

    // Font, font size and fill are kept; stroke is turned off. Settings this AE version cannot
    // set are added to `unsupported`.
    function styleTextDocument(textDoc, unsupported) {
        var setting;

        textDoc.applyStroke = false;
        textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
        textDoc.tracking = 0;

        for (var i = 0; i < OPTIONAL_TEXT_SETTINGS.length; i++) {
            setting = OPTIONAL_TEXT_SETTINGS[i];
            try {
                setting.apply(textDoc);
            } catch (e) {
                if (!U.isInArray(setting.label, unsupported)) {
                    unsupported[unsupported.length] = setting.label;
                }
            }
        }

        return textDoc;
    }

    // Styles the text at every Source Text keyframe, or the static value.
    function styleSourceText(layer, unsupported) {
        var textProp = layer.property("ADBE Text Properties").property("ADBE Text Document");
        var k;

        if (textProp.numKeys > 0) {
            for (k = 1; k <= textProp.numKeys; k++) {
                textProp.setValueAtKey(k, styleTextDocument(textProp.keyValue(k), unsupported));
            }
        } else {
            textProp.setValue(styleTextDocument(textProp.value, unsupported));
        }
    }

    function subtractShift(value, shift, dimension) {
        var result = [];

        if (dimension >= 0) {
            return value - shift[dimension];
        }

        for (var j = 0; j < value.length; j++) {
            result[j] = value[j] - shift[j];
        }

        return result;
    }

    // Moves a position property (or one separated dimension of it) against the anchor shift,
    // per keyframe when animated, so the layer content stays where it is.
    function shiftPosition(prop, shiftProp, dimension, time) {
        var k;

        if (prop.numKeys > 0) {
            for (k = 1; k <= prop.numKeys; k++) {
                prop.setValueAtKey(k, subtractShift(prop.keyValue(k),
                    shiftProp.valueAtTime(prop.keyTime(k), false), dimension));
            }
        } else {
            prop.setValue(subtractShift(prop.value, shiftProp.valueAtTime(time, false), dimension));
        }
    }

    // Sets the anchor point to [0, 0] (removing any anchor expression) and compensates Position,
    // so the layer keeps its place in the comp. Returns false when the anchor is keyframed.
    function zeroAnchorKeepPlace(layer) {
        var transform = layer.property("ADBE Transform Group");
        var anchorProp = transform.property("ADBE Anchor Point");
        var positionProp = transform.property("ADBE Position");
        var time = layer.containingComp.time;
        var helper;
        var shiftProp;
        var dims;
        var d;

        if (anchorProp.numKeys > 0) {
            return false;
        }

        helper = layer.property("ADBE Effect Parade").addProperty("ADBE Point3D Control");
        try {
            shiftProp = helper.property(1);
            shiftProp.expression = EXPR_ANCHOR_SHIFT;

            if (positionProp.dimensionsSeparated) {
                dims = layer.threeDLayer ? 3 : 2;
                for (d = 0; d < dims; d++) {
                    shiftPosition(transform.property("ADBE Position_" + d), shiftProp, d, time);
                }
            } else {
                shiftPosition(positionProp, shiftProp, -1, time);
            }
        } finally {
            helper.remove();
        }

        if (anchorProp.expression !== "") {
            anchorProp.expression = "";
        }
        anchorProp.setValue(layer.threeDLayer ? [0, 0, 0] : [0, 0]);

        return true;
    }

    // Selected text layers only. Keeps font, size and fill; turns stroke, faux bold/italic, caps,
    // superscript/subscript, ligatures and Hindi digits off; sets left-to-right, centre alignment,
    // auto leading, kerning 0, tracking 0, and anchor [0, 0] without moving the layer.
    R.textStyle = function () {
        var comp = U.getActiveComp();
        var selected;
        var layer;
        var count = 0;
        var unsupported = [];
        var anchorKeyframed = [];
        var anchorFailed = [];
        var notes = [];
        var message;
        var i;

        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        selected = comp.selectedLayers;
        if (selected.length === 0) {
            return U.warn("Select the text layers to normalize.");
        }

        app.beginUndoGroup("Normalize Text Style");
        for (i = 0; i < selected.length; i++) {
            layer = selected[i];
            if (!(layer instanceof TextLayer)) {
                continue;
            }

            styleSourceText(layer, unsupported);

            try {
                if (!zeroAnchorKeepPlace(layer)) {
                    anchorKeyframed[anchorKeyframed.length] = layer.name;
                }
            } catch (e) {
                anchorFailed[anchorFailed.length] = layer.name;
            }

            count++;
        }
        app.endUndoGroup();

        if (count === 0) {
            return U.warn("None of the selected layers is a text layer.");
        }

        message = "Text style normalized on " + count + " layer(s).";
        if (anchorKeyframed.length > 0) {
            notes[notes.length] = "Anchor left as is because it has keyframes:\n" + anchorKeyframed.join("\n");
        }
        if (anchorFailed.length > 0) {
            notes[notes.length] = "Anchor could not be moved to [0, 0]:\n" + anchorFailed.join("\n");
        }
        if (unsupported.length > 0) {
            notes[notes.length] = "Not available in this After Effects version (most need AE 2024 or newer):\n" +
                unsupported.join("\n");
        }

        if (notes.length > 0) {
            return U.warn(message + "\n\n" + notes.join("\n\n"));
        }

        return U.ok(message);
    };

    // Selected layers only. Layers with Scale keyframes are skipped rather than losing their animation.
    R.scale = function () {
        var comp = U.getActiveComp();
        var layers;
        var layer;
        var scaleProp;
        var value;
        var count = 0;
        var keyframed = [];
        var i;

        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        layers = comp.selectedLayers;
        if (layers.length === 0) {
            return U.warn("Select the layers to reset to Scale 100%.");
        }

        value = 100 * SCALE_MULTIPLIER;

        app.beginUndoGroup("Scale selected layers x " + SCALE_MULTIPLIER);
        for (i = 0; i < layers.length; i++) {
            layer = layers[i];
            scaleProp = layer.property("ADBE Transform Group").property("ADBE Scale");
            if (!scaleProp) {
                continue;  // cameras and lights have no Scale
            }
            if (scaleProp.numKeys > 0) {
                keyframed[keyframed.length] = layer.name;
                continue;
            }
            if (scaleProp.canSetExpression && scaleProp.expression !== "") {
                scaleProp.expression = "";
            }
            scaleProp.setValue(layer.threeDLayer ? [value, value, value] : [value, value]);
            count++;
        }
        app.endUndoGroup();

        if (keyframed.length > 0) {
            return U.warn("Scale reset on " + count + " layer(s).\n\nSkipped because Scale has keyframes:\n" +
                keyframed.join("\n"));
        }

        return U.ok("Scale reset on " + count + " layer(s).");
    };
})($.global.MT);
