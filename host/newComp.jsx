/*
@title        New comp (host)
@author       La Gia Huy
@since        2027-01-01
@updated      2027-01-01
@about        Creates comps from the panel's format templates (js/templates.js): size, length
              (fixed, or that of the footage selected in the Project panel) and the format's
              safe zone as a locked guide shape layer at 25% opacity over the unsafe area.
*/

(function (MT) {
    var U = MT.util;
    var N = MT.newComp = {};

    var GUIDE_OPACITY = 25;
    var MAX_SECONDS = 10800; // After Effects' limit: 3 hours

    // formats: [{ token, format, label, w, h, zone ([[x, y], ...] in px of w x h), source }].
    // options: { seconds (number, or "footage"), fps, name (optional start of the comp names) }.
    N.run = function (formats, options) {
        var fps, seconds, item, frames, prefix, created, first, comp, f, i, k, points, layer;

        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }
        if (!formats || formats.length === 0) {
            return U.fail("Tick at least one format.");
        }

        fps = Number(options.fps);
        if (isNaN(fps) || fps < 1 || fps > 99) {
            return U.fail("Frame rate must be a number from 1 to 99.");
        }

        item = null;
        if (options.seconds === "footage") {
            item = longestSelectedItem();
            if (!item) {
                return U.fail("Select footage with a duration in the Project panel (stills have none), or choose a fixed length.");
            }
            seconds = item.duration;
            if (item.frameRate >= 1 && item.frameRate <= 99) {
                fps = item.frameRate; // audio-only footage has none
            }
        } else {
            seconds = Number(options.seconds);
        }
        if (isNaN(seconds) || seconds <= 0 || seconds > MAX_SECONDS) {
            return U.fail("Length must be more than 0 and at most " + MAX_SECONDS + " seconds.");
        }
        frames = Math.max(1, Math.round(seconds * fps));

        prefix = String(options.name || "").replace(/^\s+|[\s_\-]+$/g, "");
        created = [];
        first = null;

        app.beginUndoGroup("New Comp From Template");
        for (i = 0; i < formats.length; i++) {
            f = formats[i];
            comp = app.project.items.addComp(
                freeName((prefix ? prefix + "_" : "") + f.token + "_" + f.format + "_" + secondsLabel(seconds)),
                f.w, f.h, 1, Math.min(frames / fps, MAX_SECONDS), fps);

            points = [];
            for (k = 0; k < f.zone.length; k++) {
                points[k] = [f.zone[k][0] / f.w, f.zone[k][1] / f.h];
            }
            layer = MT.safeGuide.add(comp, {
                name: "Safe zone " + f.label + " " + f.format + " (guide)",
                comment: MT.safeGuide.TEMPLATE_TAG,
                opacity: GUIDE_OPACITY,
                points: points,
                note: f.label + " " + f.format + " safe zone. Source: " + f.source
            });
            // Auto Scale leaves layers with this marker alone; the guide follows the comp by itself.
            layer.locked = false;
            layer.property("ADBE Marker").setValueAtTime(0, new MarkerValue("Bypass"));
            layer.selected = false;
            layer.locked = true;

            created[created.length] = comp.name;
            first = first || comp;
        }
        app.endUndoGroup();

        first.openInViewer();
        return U.ok("Created " + created.length + " comp(s)" +
            (item ? " with the length of \"" + item.name + "\"" : "") + ": " + created.join(", ") + ".",
            { created: created });
    };

    // Footage or comps selected in the Project panel; the longest when several are selected.
    function longestSelectedItem() {
        var sel = app.project.selection, best = null, i;
        for (i = 0; i < sel.length; i++) {
            if ((sel[i] instanceof FootageItem || sel[i] instanceof CompItem) && sel[i].duration > 0 &&
                    (!best || sel[i].duration > best.duration)) {
                best = sel[i];
            }
        }
        return best;
    }

    function secondsLabel(seconds) {
        return Math.max(0.1, Math.round(seconds * 10) / 10) + "s";
    }

    // Adds _v2, _v3, ... when the project already has an item with that name.
    function freeName(name) {
        var used = {}, n = 2, k;
        for (k = 1; k <= app.project.numItems; k++) {
            used["n:" + app.project.item(k).name] = true;
        }
        if (!used["n:" + name]) {
            return name;
        }
        while (used["n:" + name + "_v" + n]) {
            n++;
        }
        return name + "_v" + n;
    }
})($.global.MT);
