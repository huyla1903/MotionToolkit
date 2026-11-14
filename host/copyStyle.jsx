/*
@title        Copy Text Style (host)
@author       La Gia Huy
@since        2026-11-13
@updated      2026-11-13
@about        Copies the text style of a reference text layer to the selected text layers, optionally
              with its text, or links their text to it by expression.
              Ported from ApplyTextStylePanel_v0.1.2.jsx. The reference is remembered by comp id and
              layer name, so it stays valid between panel clicks, and is read again on every apply.
*/

(function (MT) {
    var U = MT.util;
    var C = MT.copyStyle = {};

    var STYLE_PROPS = [
        "font", "fontSize", "tracking", "horizontalScale", "verticalScale", "baselineShift",
        "fauxBold", "fauxItalic", "justification", "spaceAfter", "spaceBefore", "startIndent",
        "endIndent", "firstLineIndent", "leading", "autoLeading"
    ];

    var reference = null;

    function findCompById(id) {
        for (var i = 1; i <= app.project.numItems; i++) {
            if (app.project.item(i).id === id && app.project.item(i) instanceof CompItem) {
                return app.project.item(i);
            }
        }
        return null;
    }

    // The layer at the remembered index if it still has the name, else the first text layer
    // with that name.
    function resolveReference() {
        var comp, layer, i;

        if (!reference || !app.project) {
            return null;
        }
        comp = findCompById(reference.compId);
        if (!comp) {
            return null;
        }
        if (reference.index <= comp.numLayers) {
            layer = comp.layer(reference.index);
            if (layer instanceof TextLayer && layer.name === reference.layerName) {
                return layer;
            }
        }
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            if (layer instanceof TextLayer && layer.name === reference.layerName) {
                return layer;
            }
        }
        return null;
    }

    function safeSet(doc, prop, value) {
        try {
            if (value !== undefined && value !== null) {
                doc[prop] = value;
            }
        } catch (e) {
        }
    }

    function copyTextProperties(targetDoc, refDoc) {
        var i;

        // Fill and stroke first: their colours can only be set while they are switched on.
        safeSet(targetDoc, "applyFill", refDoc.applyFill);
        if (refDoc.applyFill) {
            safeSet(targetDoc, "fillColor", refDoc.fillColor);
        }
        safeSet(targetDoc, "applyStroke", refDoc.applyStroke);
        if (refDoc.applyStroke) {
            safeSet(targetDoc, "strokeColor", refDoc.strokeColor);
            safeSet(targetDoc, "strokeWidth", refDoc.strokeWidth);
            safeSet(targetDoc, "strokeOverFill", refDoc.strokeOverFill);
        }
        for (i = 0; i < STYLE_PROPS.length; i++) {
            safeSet(targetDoc, STYLE_PROPS[i], refDoc[STYLE_PROPS[i]]);
        }
    }

    function escapeExpressionString(value) {
        return String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
    }

    C.setReference = function () {
        var comp = U.getActiveComp();
        var selected, layer, i;

        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        selected = comp.selectedLayers;
        layer = null;
        for (i = 0; i < selected.length; i++) {
            if (selected[i] instanceof TextLayer) {
                layer = selected[i];
                break;
            }
        }
        if (!layer) {
            return U.fail("Select the text layer whose style you want to copy, then click Set reference.");
        }

        reference = { compId: comp.id, index: layer.index, layerName: layer.name };
        return U.ok("Reference: \"" + layer.name + "\" in \"" + comp.name + "\".",
            { name: layer.name, comp: comp.name });
    };

    // copyContent: also copy the reference text. linkContent: link Source Text to the reference.
    C.apply = function (copyContent, linkContent) {
        var refLayer = resolveReference();
        var comp, targets, refDoc, expr, errors, applied, layer, textProp, doc, i;

        if (!refLayer) {
            return U.fail(reference
                ? "The reference layer \"" + reference.layerName + "\" was renamed or deleted. Select it and click Set reference again."
                : "Select a reference text layer and click Set reference first.");
        }

        comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        targets = [];
        for (i = 0; i < comp.selectedLayers.length; i++) {
            if (comp.selectedLayers[i] instanceof TextLayer && comp.selectedLayers[i] !== refLayer) {
                targets[targets.length] = comp.selectedLayers[i];
            }
        }
        if (targets.length === 0) {
            return U.fail("Select the text layers to restyle (the reference layer itself is skipped).");
        }

        refDoc = refLayer.property("Source Text").value;
        expr = 'comp("' + escapeExpressionString(refLayer.containingComp.name) + '").layer("' +
            escapeExpressionString(refLayer.name) + '").text.sourceText';
        errors = [];
        applied = 0;

        app.beginUndoGroup("Copy Text Style");
        for (i = 0; i < targets.length; i++) {
            layer = targets[i];
            try {
                textProp = layer.property("Source Text");
                doc = textProp.value;
                if (copyContent) {
                    safeSet(doc, "text", refDoc.text);
                }
                copyTextProperties(doc, refDoc);
                if (textProp.numKeys > 0) {
                    textProp.setValueAtTime(comp.time, doc);
                } else {
                    textProp.setValue(doc);
                }
                if (linkContent) {
                    textProp.expression = expr;
                }
                applied++;
            } catch (e) {
                errors[errors.length] = layer.name + ": " + e.toString();
            }
        }
        app.endUndoGroup();

        if (errors.length > 0) {
            return U.warn("Style copied to " + applied + " of " + targets.length + " layer(s). Failed:\n" +
                errors.join("\n"));
        }
        return U.ok("Style of \"" + refLayer.name + "\" copied to " + applied + " layer(s)." +
            (linkContent ? " Text linked to the reference." : (copyContent ? " Text copied too." : "")));
    };
})($.global.MT);
