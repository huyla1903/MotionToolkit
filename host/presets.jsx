/*
@title        Presets (host)
@about        Applies common effect preset stacks to every layer in the active composition.
              Ported from Presets_v5.5.1.jsx.
*/

(function (MT) {
    var U = MT.util;
    var P = MT.presets = {};

    var PRESETS = {
        colorCorrection: {
            label: "Color Correction",
            effects: [
                "ADBE CurvesCustom",
                "ADBE Easy Levels2",
                "ADBE Exposure2",
                "ADBE HUE SATURATION"
            ]
        },
        compositing3D: {
            label: "3D Compositing",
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
                "Keylight 906",
                "ADBE KeyCleaner",
                "ADBE Spill2"
            ]
        }
    };

    function applyEffectsToComp(comp, effectNames) {
        var skippedEffects = [];
        var layerCount = 0;

        for (var layerIndex = 1; layerIndex <= comp.numLayers; layerIndex++) {
            var effects = comp.layer(layerIndex).property("ADBE Effect Parade");
            if (!effects) {
                continue;
            }

            layerCount++;
            for (var effectIndex = 0; effectIndex < effectNames.length; effectIndex++) {
                var effectName = effectNames[effectIndex];

                try {
                    effects.addProperty(effectName);
                } catch (e) {
                    if (!U.isInArray(effectName, skippedEffects)) {
                        skippedEffects[skippedEffects.length] = effectName;
                    }
                }
            }
        }

        return { layerCount: layerCount, skippedEffects: skippedEffects };
    }

    P.apply = function (presetKey) {
        var preset = PRESETS[presetKey];
        if (!preset) {
            return U.fail("Unknown preset: " + presetKey);
        }

        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        app.beginUndoGroup("Apply " + preset.label);
        var result = applyEffectsToComp(comp, preset.effects);
        app.endUndoGroup();

        var message = preset.label + " applied to " + result.layerCount + " layer(s).";
        if (result.skippedEffects.length > 0) {
            return U.warn(message + "\n\nSome effects could not be applied in this After Effects version:\n" +
                result.skippedEffects.join("\n"));
        }

        return U.ok(message);
    };
})($.global.MT);
