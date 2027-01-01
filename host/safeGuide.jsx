/*
@title        Safe guide (host)
@author       La Gia Huy
@since        2027-01-01
@updated      2027-01-01
@about        Draws a safe zone as one locked guide shape layer (guide layers do not render):
              a white frame over the unsafe area with the safe zone cut out. Used by New comp
              and Adapt.
*/

(function (MT) {
    var G = MT.safeGuide = {};

    // Layer comment of the guides made by New comp. Adapt removes them from the sizes it makes,
    // because a zone only fits the format it was drawn for.
    G.TEMPLATE_TAG = "newcomp:guide";

    // spec: { name, comment, opacity (percent), points ([[x, y], ...] as fractions of the
    // frame, clockwise), note (one line for the expression comment) }.
    // Drawn in comp coordinates by expressions, so it follows comp size changes.
    G.add = function (comp, spec) {
        var layer, group, items, frame, zone, fill, tr, points, i;

        layer = comp.layers.addShape();
        layer.name = spec.name;

        group = layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
        group.name = "Unsafe area";
        items = group.property("ADBE Vectors Group");

        frame = items.addProperty("ADBE Vector Shape - Rect");
        frame.name = "Frame";
        frame.property("ADBE Vector Rect Size").expression = "[thisComp.width, thisComp.height];";
        frame.property("ADBE Vector Rect Position").expression = "[thisComp.width / 2, thisComp.height / 2];";

        points = [];
        for (i = 0; i < spec.points.length; i++) {
            points[i] = "[W * " + round6(spec.points[i][0]) + ", H * " + round6(spec.points[i][1]) + "]";
        }

        zone = items.addProperty("ADBE Vector Shape - Group");
        zone.name = "Safe zone";
        zone.property("ADBE Vector Shape").expression = [
            "// " + String(spec.note).replace(/[\r\n]+/g, " "),
            "var W = thisComp.width, H = thisComp.height;",
            "createPath([" + points.join(", ") + "], [], [], true);"
        ].join("\n");

        fill = items.addProperty("ADBE Vector Graphic - Fill");
        fill.property("ADBE Vector Fill Color").setValue([1, 1, 1]);
        fill.property("ADBE Vector Fill Rule").setValue(2); // even-odd: the safe zone is a hole

        tr = layer.property("ADBE Transform Group");
        tr.property("ADBE Anchor Point").setValue([0, 0]);
        tr.property("ADBE Position").expression = "[0, 0];";
        tr.property("ADBE Opacity").setValue(spec.opacity);

        layer.guideLayer = true;
        layer.comment = spec.comment;
        layer.locked = true;
        return layer;
    };

    // Removes the New comp guides from a comp. Returns how many were removed.
    G.removeTemplateGuides = function (comp) {
        var removed = 0, k, layer;
        for (k = comp.numLayers; k >= 1; k--) {
            layer = comp.layer(k);
            if (layer.guideLayer && layer.comment === G.TEMPLATE_TAG) {
                layer.locked = false;
                layer.remove();
                removed++;
            }
        }
        return removed;
    };

    function round6(v) {
        return Math.round(v * 1000000) / 1000000;
    }
})($.global.MT);
