/*
@title        Composer By Language (host)
@author       La Gia Huy
@since        2026-11-13
@updated      2026-11-13
@about        Sets the text engine, line composer and paragraph direction of text layers to suit
              the language of their text (AE 2024+):
              - South Asian (Indic, Thai, Lao, Khmer, Myanmar, Tibetan): South Asian and Middle
                Eastern engine
              - Middle Eastern (Arabic, Hebrew, Syriac): same engine, right-to-left
              - Latin, East Asian: engine left as it is (AE scripting cannot switch a layer back to
                the Latin and East Asian engine; the other engine also lays out Latin and CJK text)
              All groups use the Every-line Composer. Works on the selected text layers, or on every
              text layer in the active comp when none are selected. Keyframed Source Text is
              updated per keyframe, and Source Text expressions are kept. Reports a per-language
              summary when it finishes.
              Ported from setComposerByLanguage_v0.2.0.jsx.
*/

(function (MT) {
    var U = MT.util;
    var C = MT.composer = {};

    // Unicode ranges as numbers, so this file stays plain ASCII (AE reads .jsx files without a
    // BOM in the system codepage, which garbles literal non-Latin characters).
    // Middle Eastern wins over the others, so a mixed Arabic/English line is Middle Eastern.
    // CJK punctuation (U+3000-303F) and full-width forms are left out so they do not decide
    // the language on their own.
    var RANGES_MIDDLE_EASTERN = [
        [0x0590, 0x05FF], // Hebrew
        [0x0600, 0x06FF], // Arabic
        [0x0700, 0x074F], // Syriac
        [0x0750, 0x077F], // Arabic Supplement
        [0x08A0, 0x08FF], // Arabic Extended-A
        [0xFB1D, 0xFDFF], // Hebrew and Arabic presentation forms
        [0xFE70, 0xFEFF]  // Arabic presentation forms B
    ];
    var RANGES_SOUTH_ASIAN = [
        [0x0900, 0x0DFF], // Devanagari to Sinhala
        [0x0E00, 0x0EFF], // Thai, Lao
        [0x0F00, 0x0FFF], // Tibetan
        [0x1000, 0x109F], // Myanmar
        [0x1780, 0x17FF]  // Khmer
    ];
    var RANGES_EAST_ASIAN = [
        [0x1100, 0x11FF], // Hangul Jamo
        [0x3040, 0x30FF], // Hiragana, Katakana
        [0x3130, 0x318F], // Hangul Compatibility Jamo
        [0x3400, 0x4DBF], // CJK Extension A
        [0x4E00, 0x9FFF], // CJK Unified Ideographs
        [0xAC00, 0xD7AF], // Hangul Syllables
        [0xF900, 0xFAFF]  // CJK Compatibility Ideographs
    ];

    // needsUniversal: switch to the South Asian and Middle Eastern engine. Groups without it keep
    // their current engine, because AE refuses to set LATIN_CJK_ENGINE from a script.
    var GROUPS = {
        latin: { key: "latin", label: "Latin", needsUniversal: false, rtl: false },
        eastAsian: { key: "eastAsian", label: "East Asian", needsUniversal: false, rtl: false },
        southAsian: { key: "southAsian", label: "South Asian", needsUniversal: true, rtl: false },
        middleEastern: { key: "middleEastern", label: "Middle Eastern (RTL)", needsUniversal: true, rtl: true }
    };
    var GROUP_ORDER = ["middleEastern", "southAsian", "eastAsian", "latin"];

    function inRanges(code, ranges) {
        for (var j = 0; j < ranges.length; j++) {
            if (code >= ranges[j][0] && code <= ranges[j][1]) {
                return true;
            }
        }
        return false;
    }

    function detectGroup(text) {
        var s = String(text);
        var sawSouthAsian = false;
        var sawEastAsian = false;
        var j, code;

        for (j = 0; j < s.length; j++) {
            code = s.charCodeAt(j);
            if (inRanges(code, RANGES_MIDDLE_EASTERN)) {
                return GROUPS.middleEastern;
            }
            if (inRanges(code, RANGES_SOUTH_ASIAN)) {
                sawSouthAsian = true;
            } else if (inRanges(code, RANGES_EAST_ASIAN)) {
                sawEastAsian = true;
            }
        }

        if (sawSouthAsian) {
            return GROUPS.southAsian;
        }
        if (sawEastAsian) {
            return GROUPS.eastAsian;
        }
        return GROUPS.latin;
    }

    function hasText(textDoc) {
        return textDoc && textDoc.text && textDoc.text.length > 0;
    }

    function wantedDirection(textDoc) {
        return detectGroup(textDoc.text).rtl
            ? ParagraphDirection.DIRECTION_RIGHT_TO_LEFT
            : ParagraphDirection.DIRECTION_LEFT_TO_RIGHT;
    }

    // Returns true when the TextDocument was changed and needs saving.
    function applyLayout(textDoc) {
        var group, changed = false;

        if (!hasText(textDoc)) {
            return false;
        }

        group = detectGroup(textDoc.text);
        if (group.needsUniversal && textDoc.composerEngine !== ComposerEngine.UNIVERSAL_TYPE_ENGINE) {
            textDoc.composerEngine = ComposerEngine.UNIVERSAL_TYPE_ENGINE;
            changed = true;
        }
        if (textDoc.everyLineComposer !== true) {
            textDoc.everyLineComposer = true;
            changed = true;
        }

        return changed;
    }

    function applyDirection(textDoc) {
        var wanted;

        if (!hasText(textDoc)) {
            return false;
        }

        wanted = wantedDirection(textDoc);
        if (textDoc.direction === wanted) {
            return false;
        }
        textDoc.direction = wanted;
        return true;
    }

    function updateKey(textProp, keyIndex, applyFn) {
        var textDoc = textProp.keyValue(keyIndex);
        if (applyFn(textDoc)) {
            textProp.setValueAtKey(keyIndex, textDoc);
            return true;
        }
        return false;
    }

    // Uses the pre-expression value, so a Source Text expression is not baked into the layer.
    function updateStatic(textProp, time, applyFn) {
        var textDoc = textProp.valueAtTime(time, true);
        if (applyFn(textDoc)) {
            textProp.setValue(textDoc);
            return true;
        }
        return false;
    }

    function checkDirection(layer, textDoc, failures, where) {
        if (hasText(textDoc) && textDoc.direction !== wantedDirection(textDoc)) {
            failures[failures.length] = layer.name + where +
                ": text direction did not change. Set it in the Paragraph panel.";
        }
    }

    // Engine/composer and direction are saved in two separate passes: in AE 26.5, a direction
    // change made together with the composer settings did not stick, while on its own it does.
    // Returns { group, changed }.
    function processLayer(layer, time, canSetDirection, failures) {
        var textProp = layer.property("Source Text");
        var wasLocked = layer.locked;
        var changed = false;
        var group = null;
        var doc, k;

        try {
            if (wasLocked) {
                layer.locked = false;
            }

            if (textProp.numKeys > 0) {
                group = detectGroup(textProp.keyValue(1).text);
                for (k = 1; k <= textProp.numKeys; k++) {
                    changed = updateKey(textProp, k, applyLayout) || changed;
                    if (canSetDirection) {
                        changed = updateKey(textProp, k, applyDirection) || changed;
                        checkDirection(layer, textProp.keyValue(k), failures, " (keyframe " + k + ")");
                    }
                }
            } else {
                doc = textProp.valueAtTime(time, true);
                group = detectGroup(doc.text);
                changed = updateStatic(textProp, time, applyLayout) || changed;
                if (canSetDirection) {
                    changed = updateStatic(textProp, time, applyDirection) || changed;
                    checkDirection(layer, textProp.valueAtTime(time, true), failures, "");
                }
            }
        } catch (e) {
            failures[failures.length] = layer.name + ": " + e.toString();
        } finally {
            if (wasLocked) {
                layer.locked = true;
            }
        }

        return { group: group, changed: changed };
    }

    C.run = function () {
        var comp, selected, all, layers, canSetDirection, failures, counts, changedCount, result,
            parts, scope, message, i, layer;

        if (typeof ComposerEngine === "undefined") {
            return U.fail("Composer by language needs After Effects 2024 (24.0) or newer: older versions " +
                "do not let scripts change the text engine or composer.");
        }

        comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        selected = [];
        all = [];
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (layer instanceof TextLayer) {
                all[all.length] = layer;
                if (layer.selected) {
                    selected[selected.length] = layer;
                }
            }
        }
        layers = selected.length > 0 ? selected : all;
        if (layers.length === 0) {
            return U.fail("No text layers in \"" + comp.name + "\".");
        }
        scope = selected.length > 0 ? "selected" : "all";

        canSetDirection = false;
        try {
            canSetDirection = (ParagraphDirection.DIRECTION_RIGHT_TO_LEFT !== undefined);
        } catch (dirErr) {
        }

        failures = [];
        counts = {};
        changedCount = 0;

        app.beginUndoGroup("Composer By Language");
        try {
            for (i = 0; i < layers.length; i++) {
                result = processLayer(layers[i], comp.time, canSetDirection, failures);
                if (result.group) {
                    counts[result.group.key] = (counts[result.group.key] || 0) + 1;
                }
                if (result.changed) {
                    changedCount++;
                }
            }
        } finally {
            app.endUndoGroup();
        }

        parts = [];
        for (i = 0; i < GROUP_ORDER.length; i++) {
            if (counts[GROUP_ORDER[i]]) {
                parts[parts.length] = counts[GROUP_ORDER[i]] + " " + GROUPS[GROUP_ORDER[i]].label;
            }
        }

        message = "Composer by language done on " + layers.length + " " + scope + " text layer(s) in \"" +
            comp.name + "\": " + changedCount + " updated, " + (layers.length - changedCount) +
            " already set.\n" + parts.join(", ") + ".";

        if (failures.length > 0) {
            return U.warn(message + "\nNot updated, check their Source Text and run again:\n" + failures.join("\n"));
        }
        return U.ok(message);
    };
})($.global.MT);
