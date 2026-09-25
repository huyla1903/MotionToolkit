/*
@title        Reset (host)
@about        Resets common comp and layer settings. Ported from Reset_v5.5.1.jsx.
*/

(function (MT) {
    var U = MT.util;
    var R = MT.reset = {};

    var FONT_SIZE = 100;
    var FILL_COLOR = [1, 1, 1];
    var STROKE_COLOR = [0, 0, 0];
    var STROKE_WIDTH = 0;
    var FONT_NAME = "NotoSans-Regular";
    var SCALE_MULTIPLIER = 1;

    R.timecodes = function () {
        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        var count = 0;
        app.beginUndoGroup("Comp Timecodes to 0");
        for (var i = 1; i <= app.project.numItems; i++) {
            if (app.project.item(i) instanceof CompItem) {
                app.project.item(i).displayStartTime = 0;
                count++;
            }
        }
        app.endUndoGroup();

        return U.ok("Start timecode reset on " + count + " comp(s).");
    };

    R.textStyle = function () {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        var count = 0;
        app.beginUndoGroup("Normalize Text Style");
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer instanceof TextLayer) {
                var textProp = layer.property("Source Text");
                var textDoc = textProp.value;

                textDoc.fontSize = FONT_SIZE;
                textDoc.fillColor = FILL_COLOR;
                textDoc.strokeColor = STROKE_COLOR;
                textDoc.strokeWidth = STROKE_WIDTH;
                textDoc.font = FONT_NAME;
                textDoc.strokeOverFill = true;
                textDoc.applyStroke = true;
                textDoc.applyFill = true;
                textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
                textDoc.tracking = 0;

                textProp.setValue(textDoc);
                layer.property("Anchor Point").expression = "[0, 0];";
                count++;
            }
        }
        app.endUndoGroup();

        return U.ok("Text style normalized on " + count + " layer(s).");
    };

    R.scale = function () {
        var comp = U.getActiveComp();
        if (!comp) {
            return U.fail(U.MSG_NO_COMP);
        }

        app.beginUndoGroup("Scale all layers x " + SCALE_MULTIPLIER);
        for (var i = 1; i <= comp.numLayers; i++) {
            var scaleProp = comp.layer(i).property("Scale");
            if (scaleProp.canSetExpression && scaleProp.expressionEnabled) {
                scaleProp.expression = "";
            }
            scaleProp.setValue([100 * SCALE_MULTIPLIER, 100 * SCALE_MULTIPLIER]);
        }
        app.endUndoGroup();

        return U.ok("Scale reset on " + comp.numLayers + " layer(s).");
    };
})($.global.MT);
