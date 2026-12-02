/*
@title        Expression (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-12-02
@about        Expression helpers for text, footage fitting and auto scale (comp duplication moved to adapt.jsx).
              Ported from Expression_v0.5.5.jsx. Auto Scale switches to the 3D rig (ported from
              AutoScale3D_v0.1.0.jsx) when the comp has 3D layers, cameras or lights. The 3D rig
              parents cameras, 3D layers and lights to an "Auto Scale 3D" null that follows the
              comp centre, so they stay together when the comp size changes. Parenting keeps
              Separate Dimensions positions (AE places those layers from the stale combined value).
              A comp without a camera gets one from Create Camera from 3D View (keeps a default
              camera moved in the viewer), checked against a 3D layer's on-screen position.
              Layers with a "Bypass" layer marker are not parented and do not count as 3D content.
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

    // ---- Parenting that keeps Separate Dimensions positions ----
    // Setting .parent by script on a layer whose Position has Separate Dimensions positions it
    // from the stale combined Position value, so the layer jumps (seen in AE 27.0). setParent
    // snapshots X/Y/Z Position (static value or keyframes) before the change and rewrites them
    // in the new parent's space. Parents here (rig, 3D null) have no rotation.

    function readVec(prop, t) {
        try {
            return prop ? prop.valueAtTime(t, false) : null;
        } catch (e) {
            return null;
        }
    }

    function parentSpace(parent, t) {
        var xf;
        if (!parent) {
            return null;
        }
        xf = parent.property("ADBE Transform Group");
        return {
            pos: readVec(xf.property("ADBE Position"), t),
            anc: readVec(xf.property("ADBE Anchor Point"), t),
            sc: readVec(xf.property("ADBE Scale"), t)
        };
    }

    function comp3(arr, d, fallback) {
        return (arr && arr.length > d) ? arr[d] : fallback;
    }

    function toWorld(v, space, d) {
        if (!space) {
            return v;
        }
        return comp3(space.pos, d, 0) + (v - comp3(space.anc, d, 0)) * comp3(space.sc, d, 100) / 100;
    }

    function toLocal(w, space, d) {
        var s;
        if (!space) {
            return w;
        }
        s = comp3(space.sc, d, 100);
        if (s === 0) {
            s = 100;
        }
        return comp3(space.anc, d, 0) + (w - comp3(space.pos, d, 0)) * 100 / s;
    }

    function separatedPosition(layer) {
        var pos;
        try {
            pos = layer.property("ADBE Transform Group").property("ADBE Position");
            return (pos && pos.dimensionsSeparated) ? pos : null;
        } catch (e) {
            return null;
        }
    }

    function snapshotDims(layer) {
        var xf = layer.property("ADBE Transform Group"), dims = [], d, prop, k, keys, n;
        n = (layer.threeDLayer || layer instanceof CameraLayer || layer instanceof LightLayer) ? 3 : 2;
        for (d = 0; d < n; d++) {
            prop = xf.property("ADBE Position_" + d);
            keys = [];
            for (k = 1; k <= prop.numKeys; k++) {
                keys[keys.length] = {
                    time: prop.keyTime(k),
                    value: prop.keyValue(k),
                    inType: prop.keyInInterpolationType(k),
                    outType: prop.keyOutInterpolationType(k),
                    inEase: prop.keyInTemporalEase(k),
                    outEase: prop.keyOutTemporalEase(k)
                };
            }
            dims[d] = { value: prop.value, keys: keys };
        }
        return dims;
    }

    function restoreDims(layer, dims, from, to) {
        var xf = layer.property("ADBE Transform Group"), pos, d, prop, k, key, idx, nv;

        pos = xf.property("ADBE Position");
        if (!pos.dimensionsSeparated) {
            pos.dimensionsSeparated = true;
        }
        for (d = 0; d < dims.length; d++) {
            prop = xf.property("ADBE Position_" + d);
            if (prop.numKeys === dims[d].keys.length && prop.numKeys > 0) {
                for (k = 1; k <= prop.numKeys; k++) {
                    nv = toLocal(toWorld(dims[d].keys[k - 1].value, from, d), to, d);
                    prop.setValueAtKey(k, nv);
                }
            } else if (dims[d].keys.length > 0) {
                while (prop.numKeys > 0) {
                    prop.removeKey(1);
                }
                for (k = 0; k < dims[d].keys.length; k++) {
                    key = dims[d].keys[k];
                    nv = toLocal(toWorld(key.value, from, d), to, d);
                    prop.setValueAtTime(key.time, nv);
                    idx = prop.nearestKeyIndex(key.time);
                    try {
                        prop.setTemporalEaseAtKey(idx, key.inEase, key.outEase);
                        prop.setInterpolationTypeAtKey(idx, key.inType, key.outType);
                    } catch (e) {
                    }
                }
            } else {
                while (prop.numKeys > 0) {
                    prop.removeKey(1);
                }
                prop.setValue(toLocal(toWorld(dims[d].value, from, d), to, d));
            }
        }
    }

    function setParent(layer, parent) {
        var t, dims, from, to;
        if (!separatedPosition(layer)) {
            layer.parent = parent;
            return;
        }
        t = layer.containingComp.time;
        dims = snapshotDims(layer);
        from = parentSpace(layer.parent, t);
        to = parentSpace(parent, t);
        layer.parent = parent;
        restoreDims(layer, dims, from, to);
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
        var bypassed = 0;
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.parent === null && layer !== scaleLayer) {
                if (U.isBypassed(layer)) {
                    bypassed++;
                    continue;
                }
                setParent(layer, scaleLayer);
                parented++;
            }
        }

        return { layer: scaleLayer, created: created, parented: parented, bypassed: bypassed };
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

        return U.ok("Auto Scale (" + method + ") added. Layers parented: " + result.parented +
            (result.bypassed > 0 ? "\n" + result.bypassed + " layer(s) with a \"Bypass\" marker left alone." : ""));
    };

    // ---- Auto Scale for comps with 3D layers (ported from AutoScale3D_v0.1.0.jsx) ----

    // Cameras and lights always act in 3D; text with per-character 3D is 3D for the camera too.
    // Match names too: in AE 26+ some layer types stopped passing instanceof (TextLayer vs AVLayer).
    function isCamera(layer) {
        return layer instanceof CameraLayer || layer.matchName === "ADBE Camera Layer";
    }

    function is3D(layer) {
        if (isCamera(layer) || layer instanceof LightLayer || layer.matchName === "ADBE Light Layer") {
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

    // Layers with a "Bypass" marker do not count.
    function has3DContent(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (is3D(comp.layer(i)) && !U.isBypassed(comp.layer(i))) {
                return true;
            }
        }
        return false;
    }

    // AE's view without a camera is a 50mm lens on 36mm film: zoom = width * 50 / 36,
    // looking straight at the comp centre from -zoom on Z, without depth of field.
    // addCamera takes the last Camera Settings used in AE (One-Node type, depth of field), so
    // force a two-node camera before setting the Point of Interest (hidden on one-node cameras).
    function addDefaultCamera(comp) {
        var center = [comp.width / 2, comp.height / 2];
        var cam = comp.layers.addCamera("Auto Scale Camera", center);
        var zoom = comp.width * 50 / 36;
        var xf = cam.property("ADBE Transform Group");
        var opts = cam.property("ADBE Camera Options Group");
        var names = ["ADBE Orientation", "ADBE Rotate X", "ADBE Rotate Y", "ADBE Rotate Z"];
        var i, prop;

        cam.autoOrient = AutoOrientType.CAMERA_OR_POINT_OF_INTEREST;
        opts.property("ADBE Camera Zoom").setValue(zoom);
        try {
            opts.property("ADBE Camera Depth of Field").setValue(0);
        } catch (e) {
        }
        for (i = 0; i < names.length; i++) {
            prop = xf.property(names[i]);
            if (prop) {
                prop.setValue(names[i] === "ADBE Orientation" ? [0, 0, 0] : 0);
            }
        }
        xf.property("ADBE Anchor Point").setValue([center[0], center[1], 0]); // Point of Interest
        xf.property("ADBE Position").setValue([center[0], center[1], -zoom]);
        return cam;
    }

    // Where a layer's anchor point lands on screen (comp pixels), read through toComp() on a
    // temporary null, so it includes the comp's current view (camera or default camera).
    function screenPos(comp, layer) {
        var probe, pt, value;
        probe = comp.layers.addNull();
        try {
            pt = probe.property("ADBE Effect Parade").addProperty("ADBE Point Control").property(1);
            pt.expression = "var L = thisComp.layer(" + layer.index + "); L.toComp(L.anchorPoint);";
            value = pt.valueAtTime(comp.time, false);
        } catch (e) {
            value = null;
        }
        probe.remove();
        return value;
    }

    function samePos(a, b) {
        return !!a && !!b && Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1;
    }

    // First visual 3D layer (not a camera or light), used to check that adding a camera
    // does not change the view.
    function firstVisual3D(comp) {
        var i, layer;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (!isCamera(layer) && !(layer instanceof LightLayer) && layer.matchName !== "ADBE Light Layer" &&
                    is3D(layer) && !U.isBypassed(layer)) {
                return layer;
            }
        }
        return null;
    }

    // Layer > Camera > Create Camera from 3D View (AE 2024+): a camera that matches the comp's
    // default camera, including any orbit/pan/dolly done in the viewer. Null when unavailable.
    function cameraFromView(comp) {
        var id = app.findMenuCommandId("Create Camera from 3D View"), n, i;
        if (!id) {
            return null;
        }
        n = comp.numLayers;
        try {
            comp.openInViewer();
            app.executeCommand(id);
        } catch (e) {
            return null;
        }
        if (comp.numLayers === n) {
            return null;
        }
        for (i = 1; i <= comp.numLayers; i++) {
            if (isCamera(comp.layer(i))) {
                comp.layer(i).name = "Auto Scale Camera";
                return comp.layer(i);
            }
        }
        return null;
    }

    // Adds a camera that keeps the current view: first from the 3D view, then the standard
    // default camera. Each is checked against a 3D layer's on-screen position and removed if
    // the layer moved. Returns null when neither matches.
    function addMatchingCamera(comp) {
        var ref = firstVisual3D(comp), before, cam;

        before = ref ? screenPos(comp, ref) : null;
        cam = cameraFromView(comp);
        if (cam && before && !samePos(before, screenPos(comp, ref))) {
            cam.remove();
            cam = null;
        }
        if (!cam) {
            cam = addDefaultCamera(comp);
            if (before && !samePos(before, screenPos(comp, ref))) {
                cam.remove();
                cam = null;
            }
        }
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

    var ANCHOR_3D_NAME = "Auto Scale 3D";

    function findAnchor3D(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.name === ANCHOR_3D_NAME && layer.parent === null && layer.nullLayer) {
                return layer;
            }
        }
        return null;
    }

    // 3D null that holds the camera(s), 3D layers and lights together. Its position follows the
    // comp centre by expression (like the 2D rig), so a comp size change cannot move the camera
    // and the 3D layers by different amounts. Identity transform at the size it is created at.
    function createAnchor3D(comp) {
        var anchor = comp.layers.addNull();
        var xf = anchor.property("Transform");

        anchor.name = ANCHOR_3D_NAME;
        anchor.threeDLayer = true;
        xf.property("Anchor Point").setValue([comp.width / 2, comp.height / 2, 0]);
        xf.property("Position").setValue([comp.width / 2, comp.height / 2, 0]);
        xf.property("Position").expression = "[thisComp.width / 2, thisComp.height / 2, 0];";
        return anchor;
    }

    // 2D layers go on the rig. 3D layers, cameras and lights stay off it (so depth is not
    // distorted) and go on a 3D null that follows the comp centre; camera Zoom follows the rig
    // scale. An existing top-level rig and 3D null are reused.
    function autoScale3D(comp, method) {
        var rig, created, anchor3D, cameras, has3DLayers, addedCamera, parented, unparented, held, skipped, bypassed, layer, i;
        var notes = [];

        app.beginUndoGroup("Auto Scale 3D");

        cameras = [];
        has3DLayers = false;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (U.isBypassed(layer)) {
                continue;
            }
            if (isCamera(layer)) {
                cameras[cameras.length] = layer;
            } else if (is3D(layer)) {
                has3DLayers = true;
            }
        }

        // Camera first, before the rig, so a failed match leaves the comp unchanged.
        addedCamera = false;
        if (has3DLayers && cameras.length === 0) {
            cameras[0] = addMatchingCamera(comp);
            if (!cameras[0]) {
                app.endUndoGroup();
                return U.fail("Auto Scale 3D needs a camera that matches the current view, and none could be added " +
                    "without moving the 3D layers. Add one with Layer > Camera > Create Camera from 3D View " +
                    "(with the comp viewer on Active Camera), then run Auto Scale again.");
            }
            addedCamera = true;
        }

        rig = findAutoScaleLayer(comp);
        created = !rig;
        if (created) {
            rig = createAutoScaleLayer(comp, method);
        }

        anchor3D = findAnchor3D(comp);
        if (!anchor3D) {
            anchor3D = createAnchor3D(comp);
        }

        parented = 0;
        unparented = 0;
        held = 0;
        bypassed = 0;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (layer === rig || layer === anchor3D) {
                continue;
            }
            if (U.isBypassed(layer)) {
                bypassed++;
                continue;
            }
            if (is3D(layer)) {
                if (layer.parent === rig) {
                    setParent(layer, null);
                    unparented++;
                }
                if (layer.parent === null) {
                    setParent(layer, anchor3D);
                    held++;
                }
            } else if (layer.parent === null) {
                setParent(layer, rig);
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
            notes[notes.length] = "Added \"Auto Scale Camera\" matching the current 3D view.";
        }
        if (unparented > 0) {
            notes[notes.length] = unparented + " 3D layer(s) taken off the rig.";
        }
        if (held > 0) {
            notes[notes.length] = held + " 3D layer(s)/camera(s)/light(s) parented to \"" + ANCHOR_3D_NAME + "\".";
        }
        if (bypassed > 0) {
            notes[notes.length] = bypassed + " layer(s) with a \"Bypass\" marker left alone.";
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
