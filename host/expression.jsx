/*
@title        Expression (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-11-13
@about        Expression helpers for text, footage fitting and auto scale (comp duplication moved to adapt.jsx).
              Ported from Expression_v0.5.5.jsx. Auto Scale switches to the 3D rig (ported from
              AutoScale3D_v0.1.0.jsx) when the comp has 3D layers, cameras or lights.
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

    function findAutoScaleLayer(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.name === "Auto Scale" && layer.parent === null) {
                return layer;
            }
        }
        return null;
    }

    // A comp-sized guide shape whose scale follows the comp size (cover = max, contain = min).
    function createAutoScaleLayer(comp, method) {
        var scaleLayer = comp.layers.addShape();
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
        return scaleLayer;
    }

    // Adds an "Auto Scale" guide layer sized to the comp's current resolution and parents
    // every unparented layer to it. With reuseExisting, an existing top-level Auto Scale layer is used instead.
    function addAutoScaleLayer(comp, method, reuseExisting) {
        var scaleLayer = reuseExisting ? findAutoScaleLayer(comp) : null;
        var created = false;

        if (!scaleLayer) {
            scaleLayer = createAutoScaleLayer(comp, method);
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

    // For other host modules (not a panel command): Adaptive Footage on a given layer,
    // centred and scaled to cover its comp.
    E.applyAdaptiveFootage = function (layer) {
        setTransformExpression(layer, "Anchor Point", EXPR_CENTER_ANCHOR);
        setTransformExpression(layer, "Position", EXPR_CENTER_POS);
        setTransformExpression(layer, "Scale", buildScaleExpression("max"));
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

        if (has3DContent(comp)) {
            return autoScale3D(comp, method);
        }

        app.beginUndoGroup("Auto Scale");
        var result = addAutoScaleLayer(comp, method, false);
        app.endUndoGroup();

        return U.ok("Auto Scale (" + method + ") added. Layers parented: " + result.parented);
    };

    // ---- Auto Scale for comps with 3D layers (ported from AutoScale3D_v0.1.0.jsx) ----

    // Cameras and lights always act in 3D; text with per-character 3D is 3D for the camera too.
    function is3D(layer) {
        if (layer instanceof CameraLayer || layer instanceof LightLayer) {
            return true;
        }
        try {
            if (layer.threeDLayer) {
                return true;
            }
        } catch (e) {
        }
        return (layer instanceof TextLayer) && layer.threeDPerChar === true;
    }

    function has3DContent(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (is3D(comp.layer(i))) {
                return true;
            }
        }
        return false;
    }

    // AE's view without a camera is a 50mm lens on 36mm film: zoom = width * 50 / 36,
    // looking at the comp centre from -zoom on Z.
    function addDefaultCamera(comp) {
        var center = [comp.width / 2, comp.height / 2];
        var cam = comp.layers.addCamera("Auto Scale Camera", center);
        var zoom = comp.width * 50 / 36;
        var xf = cam.property("Transform");

        cam.property("ADBE Camera Options Group").property("ADBE Camera Zoom").setValue(zoom);
        xf.property("Point of Interest").setValue([center[0], center[1], 0]);
        xf.property("Position").setValue([center[0], center[1], -zoom]);
        return cam;
    }

    // Multiplies the camera Zoom by the rig scale: that scales the rendered 3D image around the
    // comp centre by the same factor, with the same perspective, so 3D lines up with the 2D layers.
    // Returns false when Zoom already has another expression.
    function scaleCameraZoom(cam, rig) {
        var zoomProp = cam.property("ADBE Camera Options Group").property("ADBE Camera Zoom");
        var expr = "value * " + rigScaleRef(rig) + ";";

        if (zoomProp.expression === expr) {
            return true;
        }
        if (zoomProp.expression !== "") {
            return false;
        }
        zoomProp.expression = expr;
        return true;
    }

    function rigScaleRef(rig) {
        return "thisComp.layer(\"" + escapeExpressionString(rig.name) + "\").transform.scale[0] / 100";
    }

    // 2D layers go on the rig, 3D layers, cameras and lights stay off it (so depth is not
    // distorted) and camera Zoom follows the rig scale. An existing top-level rig is reused.
    function autoScale3D(comp, method) {
        var rig, created, cameras, has3DLayers, addedCamera, parented, unparented, skipped, layer, i;
        var notes = [];

        app.beginUndoGroup("Auto Scale 3D");

        rig = findAutoScaleLayer(comp);
        created = !rig;
        if (created) {
            rig = createAutoScaleLayer(comp, method);
        }

        cameras = [];
        has3DLayers = false;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (layer instanceof CameraLayer) {
                cameras[cameras.length] = layer;
            } else if (layer !== rig && is3D(layer)) {
                has3DLayers = true;
            }
        }

        addedCamera = false;
        if (has3DLayers && cameras.length === 0) {
            cameras[0] = addDefaultCamera(comp);
            addedCamera = true;
        }

        parented = 0;
        unparented = 0;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (layer === rig) {
                continue;
            }
            if (is3D(layer)) {
                if (layer.parent === rig) {
                    layer.parent = null;
                    unparented++;
                }
            } else if (layer.parent === null) {
                layer.parent = rig;
                parented++;
            }
        }

        skipped = [];
        for (i = 0; i < cameras.length; i++) {
            if (!scaleCameraZoom(cameras[i], rig)) {
                skipped[skipped.length] = cameras[i].name;
            }
        }

        app.endUndoGroup();

        if (!created) {
            notes[notes.length] = "Reused the existing Auto Scale layer (its Max/Min is kept).";
        }
        if (addedCamera) {
            notes[notes.length] = "Added \"Auto Scale Camera\" matching the default view.";
        }
        if (unparented > 0) {
            notes[notes.length] = unparented + " 3D layer(s) taken off the rig.";
        }

        if (skipped.length > 0) {
            return U.warn("Auto Scale 3D (" + method + "): " + parented + " 2D layer(s) parented. " +
                "These cameras already have a Zoom expression and were not scaled: " + skipped.join(", ") +
                ". Add \" * " + rigScaleRef(rig) + "\" to the end of it.\n" + notes.join("\n"));
        }

        return U.ok("Auto Scale 3D (" + method + "): " + parented + " 2D layer(s) parented, " +
            (cameras.length - skipped.length) + " camera(s) scaled." + (notes.length ? "\n" + notes.join("\n") : ""));
    }
})($.global.MT);
