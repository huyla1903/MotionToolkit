/*
@title        Presets (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-10-30
@about        Applies common effect preset stacks to the selected layers of the active composition
              (all layers when nothing is selected), or to a new adjustment shape layer.
              Ported from Presets_v0.5.5.jsx.
*/

(function (MT) {
    var U = MT.util;
    var P = MT.presets = {};

    // Each effect is a match name, or { name, params } where each param is
    // { match, value } or { type: "color", value } (first color property of the effect).
    // percent: true scales the value when the property's range is 0-255 instead of 0-100.
    // adjustment: true puts the stack on a new adjustment shape layer instead of on each layer.
    var PRESETS = {
        colorCorrection: {
            label: "Color Correction",
            adjustment: true,
            effects: [
                "ADBE CurvesCustom",
                "ADBE Easy Levels2",
                "ADBE Exposure2",
                "ADBE HUE SATURATION"
            ]
        },
        compositing3D: {
            label: "Matte & Edge Cleanup",
            effects: [
                "ADBE Linear Color Key2",
                "CC RepeTile",
                "ADBE Simple Choker",
                "ADBE Channel Blur"
            ]
        },
        greenScreen: {
            label: "Green Screen Keying",
            effects: [
                {
                    name: "Keylight 906",
                    params: [
                        { type: "color", value: [0, 0.694, 0.251, 1] }  // Screen Colour: chroma green
                    ]
                },
                "ADBE KeyCleaner",
                "ADBE Spill2"
            ]
        },
        dropShadow: {
            label: "Drop Shadow",
            effects: [
                {
                    name: "ADBE Drop Shadow",
                    params: [
                        { match: "ADBE Drop Shadow-0001", value: [0, 0, 0, 1] },  // Shadow Color
                        { match: "ADBE Drop Shadow-0002", value: 40, percent: true },  // Opacity
                        { match: "ADBE Drop Shadow-0003", value: 135 },  // Direction
                        { match: "ADBE Drop Shadow-0004", value: 10 },  // Distance
                        { match: "ADBE Drop Shadow-0005", value: 30 }  // Softness
                    ]
                }
            ]
        }
    };

    function addUnique(value, values) {
        if (!U.isInArray(value, values)) {
            values[values.length] = value;
        }
    }

    function findParam(effect, param) {
        var i;
        var prop;

        if (param.match) {
            return effect.property(param.match);
        }

        for (i = 1; i <= effect.numProperties; i++) {
            prop = effect.property(i);
            if (prop.propertyType === PropertyType.PROPERTY &&
                    prop.propertyValueType === PropertyValueType.COLOR) {
                return prop;
            }
        }

        return null;
    }

    function setParam(effect, param) {
        var prop = findParam(effect, param);
        var value = param.value;

        if (!prop) {
            return false;
        }

        if (param.percent && prop.hasMax && prop.maxValue > 100) {
            value = value * prop.maxValue / 100;
        }

        try {
            prop.setValue(value);
        } catch (e) {
            return false;
        }

        return true;
    }

    // Adds the preset's effects to one layer. Collects failures into the result arrays.
    function applyEffects(layer, effectSpecs, result) {
        var effects = layer.property("ADBE Effect Parade");
        var spec;
        var name;
        var effect;
        var i;
        var j;

        for (i = 0; i < effectSpecs.length; i++) {
            spec = effectSpecs[i];
            name = (typeof spec === "string") ? spec : spec.name;

            try {
                effect = effects.addProperty(name);
            } catch (e) {
                addUnique(name, result.skippedEffects);
                continue;
            }

            if (typeof spec !== "string" && spec.params) {
                for (j = 0; j < spec.params.length; j++) {
                    if (!setParam(effect, spec.params[j])) {
                        addUnique(name + " > " + (spec.params[j].match || spec.params[j].type),
                            result.skippedParams);
                    }
                }
            }
        }
    }

    // Selected layers, or all layers when nothing is selected. Skips locked layers and
    // layers without effects (cameras, lights).
    function getTargetLayers(comp, result) {
        var source = [];
        var targets = [];
        var layer;
        var i;

        if (comp.selectedLayers.length > 0) {
            source = comp.selectedLayers;
        } else {
            for (i = 1; i <= comp.numLayers; i++) {
                source[source.length] = comp.layer(i);
            }
        }

        for (i = 0; i < source.length; i++) {
            layer = source[i];
            if (!layer.property("ADBE Effect Parade")) {
                continue;
            }
            if (layer.locked) {
                result.lockedCount++;
                continue;
            }
            targets[targets.length] = layer;
        }

        return targets;
    }

    // Full-frame shape layer with Adjustment Layer on, placed above the topmost selected
    // layer (or at the top of the comp when nothing is selected). The rectangle size follows
    // the comp size by expression and the layer stays centred, so it keeps covering the frame
    // when the comp is resized while Scale stays at 100%.
    function addAdjustmentShape(comp, name) {
        var selected = comp.selectedLayers;
        var topLayer = null;
        var layer;
        var vectors;
        var rect;
        var i;

        for (i = 0; i < selected.length; i++) {
            if (!topLayer || selected[i].index < topLayer.index) {
                topLayer = selected[i];
            }
        }

        layer = comp.layers.addShape();
        layer.name = name;

        vectors = layer.property("ADBE Root Vectors Group")
            .addProperty("ADBE Vector Group")
            .property("ADBE Vectors Group");
        rect = vectors.addProperty("ADBE Vector Shape - Rect");
        rect.property("ADBE Vector Rect Size").setValue([comp.width, comp.height]);
        rect.property("ADBE Vector Rect Size").expression = "[thisComp.width, thisComp.height];";
        vectors.addProperty("ADBE Vector Graphic - Fill");

        layer.adjustmentLayer = true;
        MT.expression.setCentered(layer);

        if (topLayer) {
            layer.moveBefore(topLayer);
        }

        return layer;
    }

    P.apply = function (presetKey) {
        var preset = PRESETS[presetKey];
        var comp;
        var layers;
        var message;
        var notes = [];
        var result = { skippedEffects: [], skippedParams: [], lockedCount: 0 };
        var i;

        if (!preset) {
            return U.fail("Unknown preset: " + presetKey);
        }

        comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        app.beginUndoGroup("Apply " + preset.label);

        if (preset.adjustment) {
            applyEffects(addAdjustmentShape(comp, preset.label), preset.effects, result);
            message = preset.label + " added as an adjustment layer.";
        } else {
            layers = getTargetLayers(comp, result);
            for (i = 0; i < layers.length; i++) {
                applyEffects(layers[i], preset.effects, result);
            }
            message = preset.label + " applied to " + layers.length + " layer(s).";
        }

        app.endUndoGroup();

        if (result.lockedCount > 0) {
            notes[notes.length] = result.lockedCount + " locked layer(s) were skipped. Unlock them to include them.";
        }
        if (result.skippedEffects.length > 0) {
            notes[notes.length] = "Some effects could not be applied in this After Effects version:\n" +
                result.skippedEffects.join("\n");
        }
        if (result.skippedParams.length > 0) {
            notes[notes.length] = "Some default values could not be set; the effect was added with its own defaults:\n" +
                result.skippedParams.join("\n");
        }

        if (notes.length > 0) {
            return U.warn(message + "\n\n" + notes.join("\n\n"));
        }

        return U.ok(message);
    };
})($.global.MT);
